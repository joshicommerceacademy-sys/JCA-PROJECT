const { query } = require("../db/pool");
const { getAttemptQuestionIds } = require("./attemptQuestions");

// Grades one attempt from the answers saved so far. Shared by the candidate's submit, by Stop Exam,
// by the expired-attempt sweeper and by the admin's "edit answers" on the Results page, so every
// path scores a candidate in exactly the same way.
async function gradeAttempt(attempt, exam) {
    // Scored against the questions this candidate was actually given (seat-wise sets differ per candidate).
    const questionIds = await getAttemptQuestionIds(attempt);
    const questions = await query(
        "SELECT id, correct_answer, marks FROM questions WHERE id = ANY($1::int[])",
        [questionIds]
    );
    const answers = await query(
        "SELECT question_id, selected_option FROM exam_attempt_answers WHERE attempt_id = $1",
        [attempt.id]
    );
    const answerMap = new Map(answers.map((a) => [a.question_id, a.selected_option]));

    let correct = 0;
    let wrong = 0;
    let unanswered = 0;
    let marksObtained = 0;
    let totalMarks = 0;
    const graded = [];

    for (const q of questions) {
        totalMarks += q.marks;
        const selected = answerMap.get(q.id);
        if (!selected) {
            unanswered += 1;
            continue;
        }
        const isCorrect = selected === q.correct_answer;
        // Negative marking (when enabled for this exam) deducts a fixed 25% of the
        // question's own marks for a wrong answer.
        const obtained = isCorrect ? q.marks : exam.negative_marking ? -(q.marks * 0.25) : 0;
        if (isCorrect) correct += 1;
        else wrong += 1;
        marksObtained += obtained;
        graded.push({ id: q.id, isCorrect, obtained });
    }

    const percentage = totalMarks > 0 ? Number(((marksObtained / totalMarks) * 100).toFixed(2)) : 0;
    // Pass mark: the exam's Passing Marks when it has them (any number, not limited to 100), otherwise the old
    // Passing Percentage. Below the pass mark the result is "failed".
    const hasPassingMarks = exam.passing_marks !== null && exam.passing_marks !== undefined && exam.passing_marks !== "";
    const passed = hasPassingMarks
        ? marksObtained + 1e-9 >= Number(exam.passing_marks)
        : percentage >= Number(exam.passing_percentage);
    const resultStatus = passed ? "passed" : "failed";

    return {
        totalQuestions: questions.length, correct, wrong, unanswered,
        marksObtained, totalMarks, percentage, resultStatus, graded,
    };
}

async function writeQuestionMarks(attemptId, graded) {
    for (const g of graded) {
        await query(
            `UPDATE exam_attempt_answers SET is_correct = $1, marks_obtained = $2
             WHERE attempt_id = $3 AND question_id = $4`,
            [g.isCorrect, g.obtained, attemptId, g.id]
        );
    }
}

// Scores and closes one in-progress attempt. Used by a candidate's own submit, by the admin's
// "Stop Exam" (which ends every running attempt at once) and by the expired-attempt sweeper.
//
// Idempotent: the final UPDATE only matches a still-in-progress row, so two racing callers (e.g.
// the candidate's device reconnecting at the same moment the sweeper fires) can never score
// twice or overwrite each other - the loser simply gets the already-submitted row back.
async function submitAttempt(attempt, exam, submitReason) {
    const g = await gradeAttempt(attempt, exam);

    const [updated] = await query(
        `UPDATE exam_attempts SET status = 'submitted', submitted_at = now(), submit_reason = $1,
            total_questions = $2, correct_count = $3, wrong_count = $4, unanswered_count = $5,
            marks_obtained = $6, total_marks = $7, percentage = $8, result_status = $9
         WHERE id = $10 AND status = 'in_progress' RETURNING *`,
        [submitReason, g.totalQuestions, g.correct, g.wrong, g.unanswered, g.marksObtained, g.totalMarks, g.percentage, g.resultStatus, attempt.id]
    );
    if (!updated) {
        const [existing] = await query("SELECT * FROM exam_attempts WHERE id = $1", [attempt.id]);
        return existing;
    }

    // Per-question marks are written only by the caller that actually closed the attempt.
    await writeQuestionMarks(attempt.id, g.graded);
    return updated;
}

// Re-scores an ALREADY SUBMITTED attempt after the admin changed some of its answers (Reports >
// Results > edit answers). Status, submit time and submit reason stay as they were; only the marks change.
async function regradeAttempt(attemptId) {
    const [attempt] = await query("SELECT * FROM exam_attempts WHERE id = $1", [attemptId]);
    if (!attempt) return null;
    const [exam] = await query("SELECT * FROM exams WHERE id = $1", [attempt.exam_id]);
    if (!exam) return null;
    const g = await gradeAttempt(attempt, exam);

    const [updated] = await query(
        `UPDATE exam_attempts SET total_questions = $1, correct_count = $2, wrong_count = $3, unanswered_count = $4,
            marks_obtained = $5, total_marks = $6, percentage = $7, result_status = $8
         WHERE id = $9 RETURNING *`,
        [g.totalQuestions, g.correct, g.wrong, g.unanswered, g.marksObtained, g.totalMarks, g.percentage, g.resultStatus, attempt.id]
    );
    await writeQuestionMarks(attempt.id, g.graded);
    return updated;
}

module.exports = { submitAttempt, regradeAttempt, gradeAttempt };
