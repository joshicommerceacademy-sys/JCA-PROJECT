const { query } = require("../db/pool");
const { generateHallTickets } = require("./hallTicketGenerator");
const { sendHallTicketEmail } = require("./hallTicketMail");
const { releaseSeat } = require("./seats");
const { logExamEvent } = require("./eventLog");

// A candidate who sat an EARLIER schedule of the same exam (it was deleted, or is over) joins the NEW schedule as a
// fresh candidate: everything about the old sitting is cleared so they go through the Verification Desk again - a new
// roll number (by the new schedule's rule), the desk "Allow" taken back, login / roll-number selection / check-in cleared
// and the old seat released. Returns the new hall ticket, or null if it could not be issued (then the candidate is put
// back exactly as before).
async function moveToNewSchedule(student, target) {
    const [before] = await query(
        `SELECT roll_number, exam_access_allowed, exam_access_allowed_at, disallow_reason, marked_absent, login_at, login_claimed_at,
                login_session_id, checked_in_at, pending_command, password_custom
         FROM students WHERE id = $1`,
        [student.id]
    );
    await query(
        `UPDATE students SET roll_number = NULL, exam_access_allowed = false, exam_access_allowed_at = NULL, disallow_reason = NULL,
                marked_absent = false, login_at = NULL, login_claimed_at = NULL, login_session_id = NULL, checked_in_at = NULL,
                pending_command = NULL, password_custom = false, updated_at = now()
         WHERE id = $1`,
        [student.id]
    );
    if (student.exam_id) await releaseSeat(student.id, student.exam_id);

    const { created } = await generateHallTickets({ studentIds: [student.id], standardId: target.standard_id, examId: target.id });
    if (!created.length) {
        await query(
            `UPDATE students SET roll_number = $2, exam_access_allowed = $3, exam_access_allowed_at = $4, disallow_reason = $5, marked_absent = $6,
                    login_at = $7, login_claimed_at = $8, login_session_id = $9, checked_in_at = $10, pending_command = $11, password_custom = $12
             WHERE id = $1`,
            [student.id, before.roll_number, before.exam_access_allowed, before.exam_access_allowed_at, before.disallow_reason, before.marked_absent,
             before.login_at, before.login_claimed_at, before.login_session_id, before.checked_in_at, before.pending_command, before.password_custom]
        );
        return null;
    }
    await logExamEvent({
        examId: target.id, studentId: student.id, type: "rescheduled",
        detail: `Joined a new schedule of this exam: new roll number ${created[0].rollNumber}; must be allowed again at the desk`,
    });
    return created[0];
}

// Automatic batch allocation: every candidate registered for an exam who has no batch yet is placed
// in the batch (date/time slot) that currently has the fewest candidates, so the batches fill evenly.
// A hall ticket is issued for the chosen batch, and candidates who are already verified get their
// ticket PDF emailed automatically (in the background, one after another).
//
// newSlotIds (given when the admin has just scheduled the exam): if every EARLIER schedule of this exam is over
// (stopped, completed or past its date), this is the exam being held again. Then every candidate of the exam -
// including those who sat the earlier one - is moved into the new schedule with a new roll number and has to be
// allowed again at the desk. If an earlier batch is still to come, nobody is moved (batches of one exam).
async function autoAssignSlots(registeredExamId, { newSlotIds = [] } = {}) {
    if (!registeredExamId) return { assigned: 0 };
    const slots = await query(
        `SELECT id, standard_id, (stopped_at IS NOT NULL OR status = 'completed' OR exam_date < CURRENT_DATE) AS finished
         FROM exams WHERE registered_exam_id = $1 AND status != 'cancelled' ORDER BY exam_date, start_time, id`,
        [registeredExamId]
    );
    if (!slots.length) return { assigned: 0 };

    const fresh = new Set(newSlotIds.map(Number));
    const oldSlots = slots.filter((s) => !fresh.has(s.id));
    const reExam = fresh.size > 0 && oldSlots.length > 0 && oldSlots.every((s) => s.finished);
    // Where candidates may be placed: the new schedule when the exam is being held again, otherwise any batch
    // that is not over yet (falling back to every batch when all are over).
    const open = slots.filter((s) => !s.finished);
    const targets = reExam ? slots.filter((s) => fresh.has(s.id) && !s.finished) : open.length ? open : slots;
    if (!targets.length) return { assigned: 0 };

    const unassigned = await query(
        `SELECT id, status, exam_id,
                (roll_number IS NOT NULL OR exam_access_allowed OR login_at IS NOT NULL OR login_claimed_at IS NOT NULL) AS had_earlier_sitting
         FROM students WHERE registered_exam_id = $1 AND exam_id IS NULL ORDER BY id`,
        [registeredExamId]
    );
    const toMove = reExam
        ? await query(
            "SELECT id, status, exam_id FROM students WHERE registered_exam_id = $1 AND exam_id = ANY($2::int[]) ORDER BY id",
            [registeredExamId, oldSlots.map((s) => s.id)]
        )
        : [];
    const candidates = [...unassigned, ...toMove];
    if (!candidates.length) return { assigned: 0 };

    const counts = new Map();
    for (const slot of targets) {
        const [row] = await query("SELECT COUNT(*)::int AS n FROM students WHERE exam_id = $1", [slot.id]);
        counts.set(slot.id, row.n);
    }

    const toEmail = [];
    let assigned = 0;
    for (const student of candidates) {
        const target = [...targets].sort((a, b) => counts.get(a.id) - counts.get(b.id))[0];
        let ticket = null;
        if (student.exam_id || student.had_earlier_sitting) {
            ticket = await moveToNewSchedule(student, target);
        } else {
            const { created } = await generateHallTickets({ studentIds: [student.id], standardId: target.standard_id, examId: target.id });
            ticket = created[0] || null;
        }
        if (ticket) {
            counts.set(target.id, counts.get(target.id) + 1);
            assigned += 1;
            if (student.status === "allowed") toEmail.push(ticket.hallTicketId);
        }
    }

    if (toEmail.length) {
        (async () => {
            for (const ticketId of toEmail) {
                try { await sendHallTicketEmail(ticketId); }
                catch (error) { console.error("Hall ticket email failed:", error.message); }
            }
        })();
    }
    return { assigned };
}

module.exports = { autoAssignSlots };
