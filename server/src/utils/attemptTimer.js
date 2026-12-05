const { query } = require("../db/pool");
const { logExamEvent } = require("./eventLog");

// ---------------------------------------------------------------------------------------------------
// Lost connection: the exam clock NEVER stops. The candidate's countdown runs in real time on the device
// (and on the server's deadline), so when the network comes back the candidate gets only the time that is
// really left - the offline period is NOT added back to the deadline.
//
// The exam page reports to the server every 5 seconds. When more than INTERRUPTION_AFTER_SECONDS pass
// without a report the gap is only RECORDED (event log + interruption_count) for the admin; ends_at and
// paused_seconds are left untouched. It runs BEFORE anything refreshes last_seen_at
// (routes/studentExam.js does it in a middleware for every candidate request); one conditional UPDATE, so
// concurrent requests never record the same gap twice.
// ---------------------------------------------------------------------------------------------------
const INTERRUPTION_AFTER_SECONDS = Number(process.env.INTERRUPTION_AFTER_SECONDS || 30);

// Records the silent period of this candidate's running attempt, if there was one. Returns { paused: 0 } always
// (nothing is added back to the deadline).
async function settleInterruption(studentId) {
    const [row] = await query(
        `UPDATE exam_attempts ea
            SET interruption_count = ea.interruption_count + 1,
                last_seen_at = now()
          FROM (SELECT id, ROUND(EXTRACT(EPOCH FROM (now() - last_seen_at)))::int AS gap FROM exam_attempts
                 WHERE student_id = $1 AND status = 'in_progress') g
          WHERE ea.id = g.id
            AND ea.force_stopped_at IS NULL
            AND ea.last_seen_at IS NOT NULL
            AND ea.last_seen_at < now() - ($2 || ' seconds')::interval
            AND NOT EXISTS (SELECT 1 FROM reappear_requests rr WHERE rr.student_id = ea.student_id AND rr.exam_id = ea.exam_id AND rr.status = 'pending')
        RETURNING ea.exam_id, ea.id, g.gap`,
        [studentId, String(INTERRUPTION_AFTER_SECONDS)]
    );
    if (!row) return { paused: 0 };
    logExamEvent({
        examId: row.exam_id, studentId, type: "exam_interrupted",
        detail: `Connection lost for ${formatHms(row.gap)} (HH:MM:SS) - exam kept running, time not added back`,
    }).catch(() => {});
    return { paused: 0 };
}

function formatHms(totalSeconds) {
    const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    return [h, m, s % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

module.exports = { INTERRUPTION_AFTER_SECONDS, settleInterruption, formatHms };
