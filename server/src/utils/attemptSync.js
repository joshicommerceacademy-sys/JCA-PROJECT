const { query } = require("../db/pool");
const { getAttemptQuestionIds } = require("./attemptQuestions");
const { logAnswers } = require("./answerLog");

// How long after an attempt's deadline the server still waits for a device that lost its
// connection to report its locally-held answers before it finalises the attempt from whatever
// has already been saved. Env-configurable.
const SYNC_GRACE_MINUTES = Number(process.env.OFFLINE_SYNC_GRACE_MINUTES || 120);

function syncDeadline(attempt) {
    return new Date(new Date(attempt.ends_at).getTime() + SYNC_GRACE_MINUTES * 60000);
}

// Merges a { questionId: "A".."D" | null } map into the attempt's saved answers (null = "Clear Response": the saved
// answer is removed). Only accepted while the
// attempt is still in progress and inside the sync window - so a device that was offline when its
// timer hit zero can still deliver the answers it recorded before the deadline. Unknown question
// ids and invalid options are ignored. Returns how many answers were stored.
async function mergeAnswers(attempt, exam, answers, { onlyMissing = false } = {}) {
    if (!answers || typeof answers !== "object") return 0;
    if (attempt.status !== "in_progress" || exam.stopped_at) return 0;
    if (new Date() > syncDeadline(attempt)) return 0;

    if (onlyMissing) {
        // Late answers from an older offline session: keep whatever the server already has, add only what is missing.
        const have = await query("SELECT question_id FROM exam_attempt_answers WHERE attempt_id = $1", [attempt.id]);
        const haveIds = new Set(have.map((r) => String(r.question_id)));
        answers = Object.fromEntries(Object.entries(answers).filter(([qid, opt]) => opt && !haveIds.has(String(qid))));
    }
    const validIds = new Set(await getAttemptQuestionIds(attempt));
    const ids = [];
    const options = [];
    const clearIds = [];
    for (const [qid, option] of Object.entries(answers)) {
        const id = Number(qid);
        if (!validIds.has(id)) continue;
        if (option === null) { clearIds.push(id); continue; }
        if (!["A", "B", "C", "D"].includes(option)) continue;
        ids.push(id);
        options.push(option);
    }
    if (clearIds.length) {
        await query("DELETE FROM exam_attempt_answers WHERE attempt_id = $1 AND question_id = ANY($2::int[])", [attempt.id, clearIds]);
    }
    if (!ids.length) return clearIds.length;

    const before = await query(
        "SELECT question_id, selected_option FROM exam_attempt_answers WHERE attempt_id = $1 AND question_id = ANY($2::int[])",
        [attempt.id, ids]
    );
    const prev = new Map(before.map((r) => [r.question_id, r.selected_option]));
    await logAnswers(attempt, ids.map((id, i) => ({ questionId: id, option: options[i], previous: prev.get(id) })), true);

    await query(
        `INSERT INTO exam_attempt_answers (attempt_id, question_id, selected_option, answered_at)
         SELECT $1, t.qid, t.opt, now() FROM unnest($2::int[], $3::text[]) AS t(qid, opt)
         ON CONFLICT (attempt_id, question_id)
         DO UPDATE SET selected_option = EXCLUDED.selected_option, answered_at = now()`,
        [attempt.id, ids, options]
    );
    return ids.length + clearIds.length;
}

module.exports = { SYNC_GRACE_MINUTES, syncDeadline, mergeAnswers };
