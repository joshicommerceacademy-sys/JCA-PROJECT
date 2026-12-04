const { query } = require("../db/pool");
const { logExamEvent } = require("./eventLog");

// ---------------------------------------------------------------------------------------------------
// Interrupted exams: the clock stops while the candidate's device is not reporting.
//
// The exam page reports to the server every 5 seconds (heartbeat / timer sync). When more than
// INTERRUPTION_AFTER_SECONDS pass without a report - power cut, closed lid, lost internet, closed
// browser - the exam is considered interrupted. The moment the device is heard from again the whole
// silent period is added back to the attempt's deadline, so the candidate continues with exactly the
// time that was left when the connection broke.
//
// The extension is ONE conditional UPDATE, so heartbeat, timer sync, answer saving and resume can all
// call it at the same time without ever adding the same gap twice. It must run BEFORE anything
// refreshes last_seen_at (routes/studentExam.js does it in a middleware for every candidate request).
// ---------------------------------------------------------------------------------------------------
const INTERRUPTION_AFTER_SECONDS = Number(process.env.INTERRUPTION_AFTER_SECONDS || 30);

// Adds back the silent period of this candidate's running attempt, if there was one.
// Returns { paused } = seconds added back (0 when the exam was not interrupted).
async function settleInterruption(studentId) {
    const [row] = await query(
        `UPDATE exam_attempts ea
            SET ends_at = ea.ends_at + (now() - ea.last_seen_at),
                paused_seconds = ea.paused_seconds + ROUND(EXTRACT(EPOCH FROM (now() - ea.last_seen_at)))::int,
                interruption_count = ea.interruption_count + 1,
                last_seen_at = now()
          FROM (SELECT id, ROUND(EXTRACT(EPOCH FROM (now() - last_seen_at)))::int AS gap FROM exam_attempts
                 WHERE student_id = $1 AND status = 'in_progress') g
          WHERE ea.id = g.id
            AND ea.force_stopped_at IS NULL
            AND ea.last_seen_at IS NOT NULL
            AND ea.last_seen_at < now() - ($2 || ' seconds')::interval
            -- a pending reappear already carries its own paused time (applied when the candidate logs in again)
            AND NOT EXISTS (SELECT 1 FROM reappear_requests rr WHERE rr.student_id = ea.student_id AND rr.exam_id = ea.exam_id AND rr.status = 'pending')
        RETURNING ea.exam_id, ea.id, g.gap`,
        [studentId, String(INTERRUPTION_AFTER_SECONDS)]
    );
    if (!row) return { paused: 0 };
    logExamEvent({
        examId: row.exam_id, studentId, type: "exam_interrupted",
        detail: `Connection lost - timer paused for ${formatHms(row.gap)} (HH:MM:SS) and added back`,
    }).catch(() => {});
    return { paused: Number(row.gap) };
}

function formatHms(totalSeconds) {
    const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return [h, m, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

module.exports = { INTERRUPTION_AFTER_SECONDS, settleInterruption, formatHms };
