const { query } = require("../db/pool");

// Adds one entry to the admin notification bell. Never throws (a notification must never break the real action).
// dedupeMinutes: skip it when the same candidate already has the same notification in the last N minutes
// (e.g. a candidate switching tabs five times in a minute is one notification, not five).
async function notify({ type, title, message = null, studentId = null, examId = null, studentName = null, rollNumber = null, dedupeMinutes = 0 }) {
    try {
        if (dedupeMinutes > 0) {
            const [dup] = await query(
                `SELECT id FROM admin_notifications
                 WHERE type = $1 AND student_id IS NOT DISTINCT FROM $2 AND title = $3 AND created_at > now() - make_interval(mins => $4::int) LIMIT 1`,
                [type, studentId, title, dedupeMinutes]
            );
            if (dup) return;
        }
        await query(
            `INSERT INTO admin_notifications (type, title, message, student_id, exam_id, student_name, roll_number)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [type, title, message, studentId, examId, studentName, rollNumber]
        );
    } catch (error) {
        console.error("[NOTIFY] could not save:", error.message);
    }
}

module.exports = { notify };
