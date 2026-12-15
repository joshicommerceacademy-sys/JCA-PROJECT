const express = require("express");
const { query } = require("../db/pool");
const { asyncHandler, ApiError } = require("../utils/asyncHandler");
const { requireAdmin } = require("../middleware/auth");
const { buildResultPdf } = require("../utils/resultPdf");
const { buildAllCandidatesResultPdf } = require("../utils/allCandidatesResultPdf");
const { sendMail, sendMailBatch } = require("../utils/mailer");
const { assertConfirmPassword } = require("../utils/emailGate");
const { buildSubjectBreakdown } = require("../utils/subjectBreakdown");
const { regradeAttempt } = require("../utils/submitAttempt");
const { getAttemptQuestionIds } = require("../utils/attemptQuestions");
const { logExamEvent } = require("../utils/eventLog");

const router = express.Router();
router.use(requireAdmin);

const SELECT_RESULT = `
    SELECT ea.*, st.roll_number, st.full_name AS student_name, st.email, st.centre_id, c.name AS centre_name,
           st.standard_id, s.name AS standard_name, st.photo_url, e.name AS exam_name, e.logo_url AS exam_logo_url, e.exam_date, e.start_time
    FROM exam_attempts ea
    JOIN students st ON st.id = ea.student_id
    JOIN exams e ON e.id = ea.exam_id
    LEFT JOIN centres c ON c.id = st.centre_id
    LEFT JOIN standards s ON s.id = st.standard_id
    WHERE ea.status = 'submitted'
`;

async function loadAnswers(attemptId) {
    return query(
        `SELECT eaa.*, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d,
                q.correct_answer, q.marks AS question_marks
         FROM exam_attempt_answers eaa
         JOIN questions q ON q.id = eaa.question_id
         WHERE eaa.attempt_id = $1
         ORDER BY q.id`,
        [attemptId]
    );
}

// Deliberately minimal: the body only ever states the percentage. The full breakdown
// (per-question correctness, per-subject marks) stays inside the attached PDF, which the
// student has to actually open rather than see at a glance in their inbox.
function resultEmailHtml({ studentName, examName, percentage }) {
    return `
        <p>Dear ${studentName},</p>
        <p>Your result for <strong>${examName}</strong> has been declared.</p>
        <p><strong>Percentage: ${percentage}%</strong></p>
        <p>Your full result and answer sheet are attached as a PDF.</p>
        <p>Joshi's Commerce Academy</p>
    `;
}

// Shared by the results list and the "PDF for all candidates" download below, so both use exactly
// the same filters (exam, centre, pass/fail, search) that the admin has applied on the Results page.
function buildResultFilters(reqQuery) {
    const { examId, examIds, centreId, resultStatus, search } = reqQuery;
    const clauses = [];
    const params = [];

    if (examId) {
        params.push(examId);
        clauses.push(`ea.exam_id = $${params.length}`);
    }
    if (examIds) {
        const ids = String(examIds).split(",").map(Number).filter(Number.isFinite);
        params.push(ids);
        clauses.push(`ea.exam_id = ANY($${params.length}::int[])`);
    }
    if (centreId) {
        params.push(centreId);
        clauses.push(`st.centre_id = $${params.length}`);
    }
    if (resultStatus) {
        params.push(resultStatus);
        clauses.push(`ea.result_status = $${params.length}`);
    }
    if (search) {
        params.push(`%${search}%`);
        clauses.push(`(st.full_name ILIKE $${params.length} OR st.roll_number ILIKE $${params.length})`);
    }

    return { extra: clauses.length ? `AND ${clauses.join(" AND ")}` : "", params };
}

router.get(
    "/",
    asyncHandler(async (req, res) => {
        const { extra, params } = buildResultFilters(req.query);
        const results = await query(
            `${SELECT_RESULT} ${extra} ORDER BY ea.submitted_at DESC`,
            params
        );
        res.json({ status: "success", data: results });
    })
);

// One combined PDF for every candidate matching the current filters (same ones as the list above):
// roll number, name, exam, centre, marks obtained / total and Pass / Fail, plus a passed/failed
// count at the end. Used by the "Create PDF for All Candidates" button on the Results page.
router.get(
    "/pdf-all",
    asyncHandler(async (req, res) => {
        const { extra, params } = buildResultFilters(req.query);
        const results = await query(
            `${SELECT_RESULT} ${extra} ORDER BY st.roll_number ASC`,
            params
        );
        if (!results.length) throw new ApiError(404, "No results match the selected filters.");

        const pdfBuffer = await buildAllCandidatesResultPdf(results);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="All-Candidates-Results.pdf"`);
        res.send(pdfBuffer);
    })
);

router.get(
    "/:id",
    asyncHandler(async (req, res) => {
        const [result] = await query(`${SELECT_RESULT} AND ea.id = $1`, [req.params.id]);
        if (!result) throw new ApiError(404, "Result not found.");

        const answers = await loadAnswers(req.params.id);
        const subjects = await buildSubjectBreakdown(result.id, result.exam_id);

        res.json({ status: "success", data: { ...result, answers, subjects } });
    })
);

// Reports > Results > edit answers: every question of this candidate's paper (in the order they saw
// it) with the option they selected and the correct answer, so an admin can correct a selection.
router.get(
    "/:id/edit",
    asyncHandler(async (req, res) => {
        const [result] = await query(`${SELECT_RESULT} AND ea.id = $1`, [req.params.id]);
        if (!result) throw new ApiError(404, "Result not found.");

        const questionIds = await getAttemptQuestionIds(result);
        const rows = await query(
            `SELECT q.id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d, q.correct_answer, q.marks,
                    eaa.selected_option
             FROM questions q
             LEFT JOIN exam_attempt_answers eaa ON eaa.attempt_id = $1 AND eaa.question_id = q.id
             WHERE q.id = ANY($2::int[])`,
            [result.id, questionIds]
        );
        const byId = new Map(rows.map((r) => [r.id, r]));
        const questions = questionIds.filter((id) => byId.has(id)).map((id, i) => ({ ...byId.get(id), number: i + 1 }));

        res.json({ status: "success", data: { result, questions } });
    })
);

// Saves the admin's corrected selections and re-scores the result. Body: { answers: { "<questionId>": "A".."D" | null } }
// (null clears the selection = unanswered). Only questions of this candidate's paper are accepted.
router.put(
    "/:id/answers",
    asyncHandler(async (req, res) => {
        const [result] = await query(`${SELECT_RESULT} AND ea.id = $1`, [req.params.id]);
        if (!result) throw new ApiError(404, "Result not found.");

        const incoming = req.body && typeof req.body.answers === "object" && req.body.answers ? req.body.answers : null;
        if (!incoming) throw new ApiError(400, "answers is required.");

        const valid = new Set(await getAttemptQuestionIds(result));
        const setIds = [];
        const setOptions = [];
        const clearIds = [];
        for (const [qid, option] of Object.entries(incoming)) {
            const id = Number(qid);
            if (!valid.has(id)) continue;
            if (option === null || option === "") clearIds.push(id);
            else if (["A", "B", "C", "D"].includes(option)) {
                setIds.push(id);
                setOptions.push(option);
            }
        }
        if (!setIds.length && !clearIds.length) throw new ApiError(400, "No valid answer changes were sent.");

        if (setIds.length) {
            await query(
                `INSERT INTO exam_attempt_answers (attempt_id, question_id, selected_option, answered_at)
                 SELECT $1, t.qid, t.opt, now() FROM unnest($2::int[], $3::text[]) AS t(qid, opt)
                 ON CONFLICT (attempt_id, question_id)
                 DO UPDATE SET selected_option = EXCLUDED.selected_option`,
                [result.id, setIds, setOptions]
            );
        }
        if (clearIds.length) {
            await query("DELETE FROM exam_attempt_answers WHERE attempt_id = $1 AND question_id = ANY($2::int[])", [result.id, clearIds]);
        }

        const updated = await regradeAttempt(result.id);
        await logExamEvent({
            examId: result.exam_id,
            studentId: result.student_id,
            type: "result_edited",
            detail: `Admin corrected ${setIds.length + clearIds.length} answer(s); new score ${updated.marks_obtained}/${updated.total_marks}`,
        });

        res.json({ status: "success", message: "Answers saved and result recalculated.", data: updated });
    })
);

router.get(
    "/:id/pdf",
    asyncHandler(async (req, res) => {
        const [result] = await query(`${SELECT_RESULT} AND ea.id = $1`, [req.params.id]);
        if (!result) throw new ApiError(404, "Result not found.");

        const answers = await loadAnswers(req.params.id);
        const pdfBuffer = await buildResultPdf(result, answers);
        res.setHeader("Content-Type", "application/pdf");
        res.setHeader("Content-Disposition", `attachment; filename="Result-${result.roll_number}.pdf"`);
        res.send(pdfBuffer);
    })
);

router.post(
    "/:id/send",
    asyncHandler(async (req, res) => {
        await assertConfirmPassword(req, req.body.confirmPassword);

        const [result] = await query(`${SELECT_RESULT} AND ea.id = $1`, [req.params.id]);
        if (!result) throw new ApiError(404, "Result not found.");

        const answers = await loadAnswers(req.params.id);
        const pdfBuffer = await buildResultPdf(result, answers);

        await sendMail({
            to: result.email,
            subject: `Result Declared — ${result.exam_name}`,
            html: resultEmailHtml({
                studentName: result.student_name,
                examName: result.exam_name,
                percentage: result.percentage,
            }),
            attachments: [{ filename: `Result-${result.roll_number}.pdf`, content: pdfBuffer }],
            type: "result_notification",
        });
        await query("UPDATE exam_attempts SET result_sent_at = now() WHERE id = $1", [result.id]);

        res.json({ status: "success", message: "Result emailed." });
    })
);

router.post(
    "/bulk-send",
    asyncHandler(async (req, res) => {
        await assertConfirmPassword(req, req.body.confirmPassword);

        const { resultIds } = req.body;
        if (!Array.isArray(resultIds) || resultIds.length === 0) {
            throw new ApiError(400, "resultIds must be a non-empty array.");
        }

        const results = await query(`${SELECT_RESULT} AND ea.id = ANY($1::int[])`, [resultIds]);

        const { succeeded, failed } = await sendMailBatch(results, async (result) => {
            const answers = await loadAnswers(result.id);
            const pdfBuffer = await buildResultPdf(result, answers);
            await sendMail({
                to: result.email,
                subject: `Result Declared — ${result.exam_name}`,
                html: resultEmailHtml({
                    studentName: result.student_name,
                    examName: result.exam_name,
                    percentage: result.percentage,
                    resultStatus: result.result_status,
                }),
                attachments: [{ filename: `Result-${result.roll_number}.pdf`, content: pdfBuffer }],
                type: "result_notification",
            });
            await query("UPDATE exam_attempts SET result_sent_at = now() WHERE id = $1", [result.id]);
        });

        res.json({
            status: "success",
            message: `Sent ${succeeded.length}/${results.length} result email(s).`,
            data: {
                sentCount: succeeded.length,
                failedCount: failed.length,
                failed: failed.map(({ item, error }) => ({
                    resultId: item.id,
                    studentName: item.student_name,
                    email: item.email,
                    error,
                })),
            },
        });
    })
);

// Release / withhold an exam's results on the public Results page. Applies to every batch of the
// exam in one go (the Results page groups batches under one exam name).
//   enabled     - candidates can look their result up (marks, total marks, pass / fail)
//   includePdf  - also offer "Download PDF" (all questions with the candidate's answers)
router.post(
    "/exam-visibility",
    asyncHandler(async (req, res) => {
        const { examIds, enabled, includePdf } = req.body;
        if (!Array.isArray(examIds) || examIds.length === 0) {
            throw new ApiError(400, "examIds must be a non-empty array.");
        }
        const ids = examIds.map(Number).filter(Number.isFinite);
        const on = enabled === true;
        const pdf = on && includePdf === true;
        const updated = await query(
            `UPDATE exams SET result_enabled = $2, result_pdf_enabled = $3, updated_at = now()
             WHERE id = ANY($1::int[]) RETURNING id`,
            [ids, on, pdf]
        );
        if (!updated.length) throw new ApiError(404, "Exam not found.");
        res.json({
            status: "success",
            message: on ? "Result enabled for candidates." : "Result disabled.",
            data: { examIds: updated.map((r) => r.id), enabled: on, includePdf: pdf },
        });
    })
);

router.delete(
    "/:id",
    asyncHandler(async (req, res) => {
        const result = await query("DELETE FROM exam_attempts WHERE id = $1 RETURNING id", [req.params.id]);
        if (!result.length) throw new ApiError(404, "Result not found.");
        res.json({ status: "success", message: "Result deleted." });
    })
);

module.exports = router;
