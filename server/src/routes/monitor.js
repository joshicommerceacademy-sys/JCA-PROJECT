const express = require("express");
const { query } = require("../db/pool");
const { asyncHandler, ApiError } = require("../utils/asyncHandler");
const { requireAdmin } = require("../middleware/auth");
const { deskLogins } = require("../utils/deskUser");
const { logExamEvent } = require("../utils/eventLog");
const { buildDeskReportPdf } = require("../utils/deskReportPdf");
const { grantReappear } = require("../utils/grantReappear");
const { formatHms } = require("../utils/attemptTimer");

const router = express.Router();
router.use(requireAdmin);

router.get(
    "/",
    asyncHandler(async (req, res) => {
        const { examId } = req.query;
        if (!examId) throw new ApiError(400, "examId is required.");

        const [exam] = await query(
            `SELECT e.*, (SELECT COUNT(*) FROM exam_questions eq WHERE eq.exam_id = e.id) AS question_count_actual
             FROM exams e WHERE e.id = $1`,
            [examId]
        );
        if (!exam) throw new ApiError(404, "Exam not found.");

        const candidates = await query(
            `SELECT st.id, st.roll_number, st.full_name, st.gender, c.name AS centre_name, s.name AS standard_name,
                    st.checked_in_at, ea.started_at, ea.ends_at, ea.status AS attempt_status,
                    ea.submitted_at, ea.submit_reason, COALESCE(ea.ip_address, st.last_ip) AS ip_address, ht.seat_number,
                    GREATEST(ea.last_seen_at, (SELECT MAX(a.answered_at) FROM exam_attempt_answers a WHERE a.attempt_id = ea.id)) AS last_activity_at,
                    EXISTS (SELECT 1 FROM reappear_requests rr WHERE rr.student_id = st.id AND rr.exam_id = st.exam_id AND rr.status = 'pending') AS has_reappear,
                    (SELECT rr.remaining_minutes FROM reappear_requests rr WHERE rr.student_id = st.id AND rr.exam_id = st.exam_id AND rr.status = 'pending' ORDER BY rr.id DESC LIMIT 1) AS reappear_minutes,
                    (SELECT COALESCE(rr.remaining_seconds, rr.remaining_minutes * 60) FROM reappear_requests rr WHERE rr.student_id = st.id AND rr.exam_id = st.exam_id AND rr.status = 'pending' ORDER BY rr.id DESC LIMIT 1) AS reappear_seconds,
                    ea.force_stopped_at,
                    -- Live Monitor: the device reports every 5 s. Internet = a recent report; Active = recent mouse / keyboard / touch.
                    (ea.status = 'in_progress' AND ea.last_seen_at > now() - interval '20 seconds') AS internet_on,
                    (ea.status = 'in_progress' AND ea.last_mouse_at > now() - interval '15 seconds') AS mouse_active,
                    CASE WHEN ea.force_stopped_at IS NOT NULL THEN GREATEST(1, CEIL(EXTRACT(EPOCH FROM (ea.ends_at - ea.force_stopped_at)) / 60))::int END AS frozen_minutes,
                    CASE WHEN ea.force_stopped_at IS NOT NULL THEN GREATEST(1, ROUND(EXTRACT(EPOCH FROM (ea.ends_at - ea.force_stopped_at)))::int) END AS frozen_seconds,
                    ea.paused_seconds, ea.interruption_count, ea.last_seen_at AS attempt_last_seen_at,
                    (SELECT COUNT(*) FROM exam_attempt_answers a WHERE a.attempt_id = ea.id) AS answered_count,
                    -- The candidate's own paper: the language they chose and how many questions THEY have (not every language's).
                    ea.language AS attempt_language,
                    COALESCE(array_length(ea.question_order, 1), ea.total_questions) AS question_total
             FROM students st
             LEFT JOIN centres c ON c.id = st.centre_id
             LEFT JOIN standards s ON s.id = st.standard_id
             LEFT JOIN exam_attempts ea ON ea.student_id = st.id AND ea.exam_id = st.exam_id
             LEFT JOIN hall_tickets ht ON ht.student_id = st.id AND ht.exam_id = st.exam_id
             WHERE st.status = 'allowed' AND st.exam_id = $1
             ORDER BY st.roll_number`,
            [examId]
        );

        const centres = await query(
            `SELECT c.name, c.code, c.city, c.address,
                    COALESCE((SELECT SUM(l.capacity) FROM centre_labs l WHERE l.centre_id = c.id), 0)::int AS capacity
             FROM centres c
             WHERE c.id IN (SELECT centre_id FROM exam_centres WHERE exam_id = $1 UNION SELECT $2::int)
             ORDER BY c.name`,
            [examId, exam.centre_id]
        );

        const [firstStart] = await query(
            "SELECT MIN(started_at) AS first_started_at FROM exam_attempts WHERE exam_id = $1",
            [examId]
        );

        // Question bank(s) the questions were pulled from, and how many questions of each are in this exam.
        const questionBanks = await query(
            `SELECT es.subject_label AS label, qb.name AS bank_name, es.language,
                    (SELECT COUNT(*)::int FROM exam_questions eq WHERE eq.section_id = es.id) AS used,
                    -- Questions of this bank that candidates were really given (a question two candidates got counts once).
                    (SELECT COUNT(DISTINCT qid)::int
                       FROM exam_attempts ea, unnest(ea.question_order) AS qid
                      WHERE ea.exam_id = es.exam_id
                        AND qid IN (SELECT id FROM questions WHERE bank_id = es.bank_id)) AS given
             FROM exam_sections es JOIN question_banks qb ON qb.id = es.bank_id
             WHERE es.exam_id = $1 ORDER BY es.ordinal`,
            [examId]
        );
        // How many questions ONE candidate gets. A Multiple Language exam holds the questions of every language, but a
        // candidate takes the paper in a single language, so it is the size of one language's paper (not the sum of all).
        const perLanguage = await query(
            `SELECT es.language, COUNT(eq.id)::int AS n
               FROM exam_sections es LEFT JOIN exam_questions eq ON eq.section_id = es.id
              WHERE es.exam_id = $1 GROUP BY es.language ORDER BY MIN(es.ordinal)`,
            [examId]
        );
        const allQuestions = Number(exam.question_count_actual) || 0;
        const questionCountByLanguage = perLanguage.map((r) => ({ language: r.language, count: r.n }));
        const questionCountPerCandidate = exam.multi_language_enabled && perLanguage.length
            ? Math.max(...perLanguage.map((r) => r.n))
            : allQuestions;
        const examLanguages = [...new Set(perLanguage.map((r) => r.language).filter(Boolean))];
        // Distinct questions actually used by all candidates together: if two candidates both got the same question it counts once.
        const [{ n: usedDistinct }] = await query(
            "SELECT COUNT(DISTINCT qid)::int AS n FROM exam_attempts ea, unnest(ea.question_order) AS qid WHERE ea.exam_id = $1",
            [examId]
        );
        const [{ n: attemptCount }] = await query("SELECT COUNT(*)::int AS n FROM exam_attempts WHERE exam_id = $1", [examId]);
        const [{ n: inProgress }] = await query("SELECT COUNT(*)::int AS n FROM exam_attempts WHERE exam_id = $1 AND status = 'in_progress'", [examId]);

        res.json({
            status: "success",
            data: {
                centres,
                questionBanks,
                exam: {
                    questionsPulledAt: exam.questions_pulled_at || exam.created_at,
                    attemptCount,
                    questionsUsedTotal: usedDistinct,
                    questionsPullStartedAt: exam.questions_pull_started_at || exam.created_at,
                    questionsPullCompletedAt: exam.questions_pull_completed_at || exam.questions_pulled_at || exam.created_at,
                    questionsPullDurationMs: Number(exam.questions_pull_duration_ms || 0),
                    resultsPulledAt: exam.results_pulled_at || null,
                    resultsPullStartedAt: exam.results_pull_started_at || null,
                    resultsPullCompletedAt: exam.results_pull_completed_at || exam.results_pulled_at || null,
                    resultsPullDurationMs: Number(exam.results_pull_duration_ms || 0),
                    inProgressCount: inProgress,
                    id: exam.id,
                    name: exam.name,
                    examDate: exam.exam_date,
                    startTime: exam.start_time,
                    durationMinutes: exam.duration_minutes,
                    questionCount: questionCountPerCandidate,
                    questionCountByLanguage,
                    multiLanguage: !!exam.multi_language_enabled,
                    examLanguages,
                    status: exam.status,
                    startedAt: exam.started_at,
                    stoppedAt: exam.stopped_at,
                    firstCandidateStartedAt: firstStart?.first_started_at || null,
                },
                candidates,
            },
        });
    })
);

// Restart Exam: stops one candidate's running exam on the spot. The candidate's device is sent back to
// the login page and they cannot get back in - nothing else happens automatically. The clock is
// paused at the time that was left; the admin then grants Reappear from the Reappear page (which is
// where the candidate shows up) when the candidate may continue.
router.post(
    "/restart",
    asyncHandler(async (req, res) => {
        const { studentId } = req.body;
        const [student] = await query("SELECT id, exam_id, roll_number, full_name, last_ip FROM students WHERE id = $1", [studentId]);
        if (!student || !student.exam_id) throw new ApiError(404, "Candidate not found.");
        const [attempt] = await query(
            "SELECT status, force_stopped_at FROM exam_attempts WHERE student_id = $1 AND exam_id = $2",
            [student.id, student.exam_id]
        );
        if (!attempt || attempt.status !== "in_progress") {
            throw new ApiError(400, "This candidate's exam is not running, so there is nothing to restart.");
        }
        if (attempt.force_stopped_at) throw new ApiError(409, "This candidate's exam is already stopped. Grant Reappear from the Reappear page.");
        await query("UPDATE exam_attempts SET force_stopped_at = now() WHERE student_id = $1 AND exam_id = $2", [student.id, student.exam_id]);
        await query("UPDATE students SET pending_command = 'restart', pending_command_at = now() WHERE id = $1", [student.id]);
        await logExamEvent({ examId: student.exam_id, studentId: student.id, type: "exam_restarted", detail: "Exam stopped on the spot by admin (Restart Exam); time paused, waiting for Reappear", ip: student.last_ip });
        res.json({ status: "success", message: `${student.full_name}'s exam was stopped. Grant Reappear from the Reappear page when they may continue.` });
    })
);

// Restart Exam for a FLAGGED submit: the candidate's exam was auto-submitted by the security rules
// (tab switch / left full screen / developer tools). While the exam has not been stopped by the admin
// the attempt is re-opened exactly where it ended: saved answers are kept, the clock is frozen at the
// moment of the submit, and the candidate is put on Reappear straight away (their roll number shows on
// the login list again and they continue with the time they had left).
const FLAG_REASONS = ["tab_switch", "devtools", "fullscreen_exit"];
router.post(
    "/restart-flagged",
    asyncHandler(async (req, res) => {
        const { studentId } = req.body;
        const [student] = await query("SELECT id, exam_id, roll_number, full_name, last_ip FROM students WHERE id = $1", [studentId]);
        if (!student || !student.exam_id) throw new ApiError(404, "Candidate not found.");

        const [exam] = await query("SELECT id, stopped_at FROM exams WHERE id = $1", [student.exam_id]);
        if (!exam) throw new ApiError(404, "Exam not found.");
        if (exam.stopped_at) throw new ApiError(409, "This exam has already been stopped, so it can no longer be restarted.");

        const [attempt] = await query("SELECT * FROM exam_attempts WHERE student_id = $1 AND exam_id = $2", [student.id, student.exam_id]);
        if (!attempt || attempt.status !== "submitted" || !FLAG_REASONS.includes(attempt.submit_reason)) {
            throw new ApiError(400, "Only a candidate whose exam was submitted by a security flag can be restarted here.");
        }
        const [pending] = await query(
            "SELECT id FROM reappear_requests WHERE student_id = $1 AND exam_id = $2 AND status = 'pending'",
            [student.id, student.exam_id]
        );
        if (pending) throw new ApiError(409, "This candidate already has a pending reappear.");

        // Re-open the attempt. force_stopped_at = the moment of the flagged submit, so grantReappear
        // works out the time that was left at that moment. The guard on status makes a double click harmless.
        const [reopened] = await query(
            `UPDATE exam_attempts SET status = 'in_progress', force_stopped_at = submitted_at, submitted_at = NULL, submit_reason = NULL,
                    total_questions = NULL, correct_count = NULL, wrong_count = NULL, unanswered_count = NULL,
                    marks_obtained = NULL, total_marks = NULL, percentage = NULL, result_status = NULL, result_sent_at = NULL
             WHERE id = $1 AND status = 'submitted' RETURNING id`,
            [attempt.id]
        );
        if (!reopened) throw new ApiError(409, "This candidate's exam was already restarted.");

        let grant;
        try {
            grant = await grantReappear(student.id, student.exam_id, "Restart Exam (flagged submit)");
        } catch (error) {
            // Put the attempt back exactly as it was if the reappear could not be recorded.
            await query(
                `UPDATE exam_attempts SET status = 'submitted', submitted_at = $2, submit_reason = $3, force_stopped_at = NULL,
                        total_questions = $4, correct_count = $5, wrong_count = $6, unanswered_count = $7,
                        marks_obtained = $8, total_marks = $9, percentage = $10, result_status = $11, result_sent_at = $12
                 WHERE id = $1`,
                [attempt.id, attempt.submitted_at, attempt.submit_reason, attempt.total_questions, attempt.correct_count,
                 attempt.wrong_count, attempt.unanswered_count, attempt.marks_obtained, attempt.total_marks,
                 attempt.percentage, attempt.result_status, attempt.result_sent_at]
            );
            throw error;
        }
        // The old marks are void; they are worked out again when the candidate submits the second time.
        await query("UPDATE exam_attempt_answers SET is_correct = NULL, marks_obtained = NULL WHERE attempt_id = $1", [attempt.id]);

        // The candidate's device (still on the "submitted" screen) goes back to the roll-number login page.
        await query("UPDATE students SET pending_command = 'restart', pending_command_at = now() WHERE id = $1", [student.id]);
        await logExamEvent({
            examId: student.exam_id, studentId: student.id, type: "flag_restart",
            detail: `Exam re-opened after flagged submit (${attempt.submit_reason}); ${formatHms(grant.remainingSeconds)} left`, ip: student.last_ip,
        });
        res.json({
            status: "success",
            message: `${student.full_name}'s exam was restarted. They can select their roll number again and continue with ${formatHms(grant.remainingSeconds)} left.`,
            data: { remainingMinutes: grant.remainingMinutes, remainingSeconds: grant.remainingSeconds },
        });
    })
);

// Verification Desk status of every exam: Logged in (signed in, nobody verified yet), Active (signed in
// and verifying) or Inactive (never signed in, or not seen for 30 minutes).
async function deskStatuses(exams) {
    const centreRows = await query("SELECT ec.exam_id, c.id, c.name, c.code FROM exam_centres ec JOIN centres c ON c.id = ec.centre_id ORDER BY c.name");
    const sessions = await query("SELECT exam_id, user_id, last_login_at, last_seen_at FROM desk_sessions");
    const allowedAt = await query("SELECT exam_id, MAX(exam_access_allowed_at) AS at FROM students WHERE exam_id IS NOT NULL GROUP BY exam_id");
    const disallowAt = await query("SELECT exam_id, MAX(occurred_at) AS at FROM exam_event_log WHERE event_type = 'desk_disallowed' GROUP BY exam_id");
    const ACTIVE_MS = 30 * 60 * 1000;
    return exams.map((e) => {
        const group = exams.filter((x) => x.id === e.id || (e.registered_exam_id && x.registered_exam_id === e.registered_exam_id)).map((x) => x.id);
        const lastAction = [...allowedAt, ...disallowAt]
            .filter((r) => group.includes(r.exam_id) && r.at)
            .reduce((m, r) => (!m || new Date(r.at) > m ? new Date(r.at) : m), null);
        const logins = deskLogins(e, centreRows.filter((r) => r.exam_id === e.id)).map((l) => {
            const mine = sessions.filter((x) => group.includes(x.exam_id) && x.user_id === l.userId);
            const lastSeen = mine.reduce((m, x) => (!m || new Date(x.last_seen_at) > m ? new Date(x.last_seen_at) : m), null);
            const lastLogin = mine.reduce((m, x) => (!m || new Date(x.last_login_at) > m ? new Date(x.last_login_at) : m), null);
            const fresh = !!lastSeen && Date.now() - lastSeen.getTime() < ACTIVE_MS;
            const verifying = !!lastAction && !!lastLogin && lastAction >= lastLogin;
            const status = !fresh ? "inactive" : verifying ? "active" : "logged_in";
            return { userId: l.userId, centreName: l.centreName, status, lastLoginAt: lastLogin, lastSeenAt: lastSeen };
        });
        const status = logins.some((l) => l.status === "active") ? "active" : logins.some((l) => l.status === "logged_in") ? "logged_in" : "inactive";
        return { exam: e, logins, status, centres: centreRows.filter((r) => r.exam_id === e.id).map((r) => r.name) };
    });
}

// Reports > Verification Desk: one row per exam with the desk's status.
router.get(
    "/desk-report",
    asyncHandler(async (_req, res) => {
        const exams = await query("SELECT * FROM exams WHERE status != 'cancelled' ORDER BY exam_date DESC, start_time DESC");
        const rows = (await deskStatuses(exams)).map(({ exam: e, logins, status }) => ({
            examId: e.id, name: e.name, examDate: e.exam_date, startTime: e.start_time, stopped: !!e.stopped_at, logins, status,
        }));
        res.json({ status: "success", data: { exams: rows } });
    })
);

// One exam's Verification Desk page: first sign-in, status, every login / logout, and the candidates
// with their exam access (Allow / Disallow).
router.get(
    "/desk-exam",
    asyncHandler(async (req, res) => {
        const examId = Number(req.query.examId);
        const [exam] = await query("SELECT id, name, exam_date, start_time FROM exams WHERE id = $1", [examId]);
        if (!exam) throw new ApiError(404, "Exam not found.");
        const events = await query(
            "SELECT user_id, event, occurred_at FROM desk_login_events WHERE exam_id = $1 ORDER BY occurred_at DESC",
            [examId]
        );
        const [seen] = await query("SELECT MAX(last_seen_at) AS last_seen FROM desk_sessions WHERE exam_id = $1", [examId]);
        const logins = events.filter((e) => e.event === "login");
        const firstOpened = logins.length ? logins[logins.length - 1].occurred_at : null;
        const latest = events[0];
        const fresh = !!seen?.last_seen && Date.now() - new Date(seen.last_seen).getTime() < 30 * 60 * 1000;
        // Not started until the first sign-in; after that Active only while signed in and seen recently.
        const status = !firstOpened ? "not_started" : latest?.event === "login" && fresh ? "active" : "inactive";
        const students = await query(
            `SELECT st.id, st.roll_number, st.full_name, st.status, st.exam_access_allowed, st.exam_access_allowed_at,
                    st.disallow_reason, c.name AS centre_name
             FROM students st LEFT JOIN centres c ON c.id = st.centre_id
             WHERE st.exam_id = $1 ORDER BY st.roll_number`,
            [examId]
        );
        res.json({
            status: "success",
            data: {
                exam: { id: exam.id, name: exam.name, examDate: exam.exam_date, startTime: exam.start_time },
                status,
                firstOpenedAt: firstOpened,
                events: events.map((e) => ({ userId: e.user_id, event: e.event, occurredAt: e.occurred_at })),
                students: students.map((st) => ({
                    id: st.id,
                    rollNumber: st.roll_number,
                    fullName: st.full_name,
                    centreName: st.centre_name,
                    verified: st.status === "allowed",
                    allowed: !!st.exam_access_allowed,
                    allowedAt: st.exam_access_allowed_at,
                    disallowReason: st.disallow_reason,
                })),
            },
        });
    })
);

// Clicking an exam name downloads its Verification Desk report (PDF, built on the fly).
router.get(
    "/desk-report-pdf",
    asyncHandler(async (req, res) => {
        const examId = Number(req.query.examId);
        const exams = await query("SELECT * FROM exams WHERE status != 'cancelled'");
        const item = (await deskStatuses(exams)).find((x) => x.exam.id === examId);
        if (!item) throw new ApiError(404, "Exam not found.");
        const students = await query(
            `SELECT st.id, st.roll_number, st.full_name, st.exam_access_allowed, st.exam_access_allowed_at, st.disallow_reason, st.marked_absent,
                    ht.seat_number, l.name AS lab_name
             FROM students st
             LEFT JOIN hall_tickets ht ON ht.student_id = st.id AND ht.exam_id = st.exam_id AND ht.status = 'generated'
             LEFT JOIN centre_labs l ON l.id = ht.seat_lab_id
             WHERE st.exam_id = $1 ORDER BY st.roll_number`,
            [examId]
        );
        const allowed = students.filter((s) => s.exam_access_allowed);
        const disallowed = students.filter((s) => !s.exam_access_allowed && s.disallow_reason);
        const absent = students.filter((s) => s.marked_absent && !s.exam_access_allowed).length;
        const counts = {
            total: students.length, allowed: allowed.length, disallowed: disallowed.length, absent,
            waiting: students.length - allowed.length - disallowed.length - absent,
        };
        const pdf = await buildDeskReportPdf({ exam: item.exam, venue: item.centres.join(" / "), logins: item.logins, allowed, disallowed, counts });
        res.set("Content-Type", "application/pdf");
        res.set("Content-Disposition", `attachment; filename="verification-desk-report-${examId}.pdf"`);
        res.set("Cache-Control", "no-store");
        res.send(pdf);
    })
);

module.exports = router;
