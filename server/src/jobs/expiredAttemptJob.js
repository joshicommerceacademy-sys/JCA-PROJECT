const cron = require("node-cron");
const { query } = require("../db/pool");
const { submitAttempt } = require("../utils/submitAttempt");
const { SYNC_GRACE_MINUTES } = require("../utils/attemptSync");
const { INTERRUPTION_AFTER_SECONDS } = require("../utils/attemptTimer");

// Safety net for dropped connections: a candidate whose device went offline keeps working, and
// submits (with all locally-held answers) as soon as it is back online. If it never comes back,
// this job finalises the attempt from the answers already saved on the server once the sync
// window after the deadline has passed - so every started exam always ends up with a result.
async function finaliseExpiredAttempts() {
    const rows = await query(
        `SELECT ea.* FROM exam_attempts ea
         WHERE ea.status = 'in_progress'
           AND ea.force_stopped_at IS NULL
           -- A candidate whose device is silent (power cut, closed lid, lost internet) has a PAUSED clock: the silent time is
           -- added back to the deadline when they return (utils/attemptTimer.js), so the deadline alone no longer says the
           -- exam is over. An attempt is finalised only when
           AND (
                 -- the device has been silent for longer than the sync window (the candidate is not coming back), or
                 ea.last_seen_at < now() - ($1 || ' minutes')::interval
                 -- an older attempt that never reported at all is long past its deadline, or
              OR (ea.last_seen_at IS NULL AND ea.ends_at < now() - ($1 || ' minutes')::interval)
                 -- the device is still reporting but is far past the deadline.
              OR (ea.last_seen_at >= now() - ($2 || ' seconds')::interval AND ea.ends_at < now() - ($1 || ' minutes')::interval)
               )
           -- a restarted / reappear-pending candidate's time is paused until they log back in
           AND NOT EXISTS (SELECT 1 FROM reappear_requests rr WHERE rr.student_id = ea.student_id AND rr.exam_id = ea.exam_id AND rr.status = 'pending')`,
        [String(SYNC_GRACE_MINUTES), String(INTERRUPTION_AFTER_SECONDS)]
    );
    for (const attempt of rows) {
        try {
            const [exam] = await query("SELECT * FROM exams WHERE id = $1", [attempt.exam_id]);
            if (!exam) continue;
            await submitAttempt(attempt, exam, "timeout");
            console.log(`[SWEEP] Finalised expired attempt ${attempt.id} (exam ${attempt.exam_id}).`);
        } catch (error) {
            console.error(`[SWEEP] Could not finalise attempt ${attempt.id}:`, error.message);
        }
    }
}

function scheduleExpiredAttemptJob() {
    cron.schedule("* * * * *", () => {
        finaliseExpiredAttempts().catch((error) => console.error("[SWEEP] failed:", error.message));
    });
}

module.exports = { scheduleExpiredAttemptJob, finaliseExpiredAttempts };
