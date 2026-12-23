const express = require("express");
const { query } = require("../db/pool");
const { asyncHandler, ApiError } = require("../utils/asyncHandler");
const { submitAttempt } = require("../utils/submitAttempt");
const { requireStudent } = require("../middleware/auth");
const { getExamWindow } = require("../utils/examWindow");
const { shuffle } = require("../utils/shuffle");
const { buildSubjectBreakdown } = require("../utils/subjectBreakdown");
const { mergeAnswers } = require("../utils/attemptSync");
const { captureIp } = require("../utils/clientIp");
const { getSeatIndex, pickDisjointSet, orderWithDistinctFirst } = require("../utils/attemptQuestions");
const { logAnswers } = require("../utils/answerLog");
const { logExamEvent } = require("../utils/eventLog");
const { notify } = require("../utils/notify");
const { settleInterruption } = require("../utils/attemptTimer");

// Restart Exam stopped this candidate's exam on the spot; nothing more is accepted until an admin
// grants Reappear (which clears the stop).
function assertNotForceStopped(attempt) {
    if (attempt && attempt.status === "in_progress" && attempt.force_stopped_at) {
        throw new ApiError(409, "This exam was stopped by the invigilator.", "ATTEMPT_STOPPED");
    }
}
const { getSettings } = require("../utils/settings");

const router = express.Router();
router.use(requireStudent);

// Interrupted exams: if this candidate's device was silent for a while (power cut, closed lid, lost internet) the
// silent time is added back to the deadline BEFORE anything else refreshes "last seen", so the timer is paused
// for the whole interruption and the candidate gets back exactly the time that was left (utils/attemptTimer.js).
router.use(async (req, _res, next) => {
    try {
        await settleInterruption(req.student.id);
    } catch (error) {
        console.error("[TIMER] could not settle interruption:", error.message);
    }
    next();
});

// When an exam hides the provisional result, the score must not reach the browser at all
// (hiding it only in the UI would still leave it readable in the network response).
function withVisibility(row, exam) {
    const show = exam.show_provisional_result;
    if (show !== false) return { ...row, show_provisional_result: show };
    const hidden = { ...row, show_provisional_result: false };
    for (const k of ["correct_count", "wrong_count", "unanswered_count", "marks_obtained", "total_marks", "percentage", "result_status"]) hidden[k] = null;
    return hidden;
}

// This candidate's personal question set and order.
//  - Normal sections (the exam asks the whole bank, or the admin chose the questions): the same questions for everyone,
//    but each candidate starts with a DIFFERENT first question and gets the rest in a different shuffled order.
//  - A random-drawn section whose bank holds more questions than the exam asks ("Asked" in the question bank pull):
//    every candidate gets their OWN set of questions scattered over the whole bank (not a consecutive stretch) and no
//    question of one candidate is given to another candidate. Bank of 500, exam asks 100, 5 candidates: five different
//    sets of 100, nothing in common. The 6th candidate starts a new round with a fresh shuffle of the bank.
//    Each candidate's set is then put in a random order, with a different first question.
// The candidate's number is the seat when the exam uses seat numbers, otherwise the order in which the candidates
// (of the same language) started the exam. Section boundaries never move, only the questions within each subject.
async function buildQuestionOrder(exam, student, language, attemptId) {
    let sectionRows = await query(
        "SELECT id, bank_id, question_count, manual_pick, language FROM exam_sections WHERE exam_id = $1 ORDER BY ordinal",
        [exam.id]
    );
    // Multiple Language exam: only the sections in the candidate's chosen language are theirs.
    if (exam.multi_language_enabled && language) {
        sectionRows = sectionRows.filter((r) => r.language === language);
    }
    const order = [];
    if (sectionRows.length) {
        let index = exam.seat_number_required ? await getSeatIndex(student, exam.id) : null;
        if (index === null) {
            // Place in the order in which this exam was started (candidates of the same language share one bank).
            const [arrival] = await query(
                "SELECT COUNT(*)::int AS n FROM exam_attempts WHERE exam_id = $1 AND id < $2 AND language IS NOT DISTINCT FROM $3",
                [exam.id, attemptId || 0, exam.multi_language_enabled ? (language || null) : null]
            );
            index = arrival ? arrival.n : 0;
        }
        for (const section of sectionRows) {
            const qs = await query(
                "SELECT question_id FROM exam_questions WHERE section_id = $1 ORDER BY ordinal",
                [section.id]
            );
            let ids = qs.map((q) => q.question_id);
            const seedText = `exam${exam.id}:section${section.id}`;
            if (!section.manual_pick && section.question_count > 0) {
                const pool = await query(
                    "SELECT id FROM questions WHERE bank_id = $1 AND status = 'published' ORDER BY id",
                    [section.bank_id]
                );
                if (pool.length > section.question_count) {
                    ids = pickDisjointSet(pool.map((q) => q.id), section.question_count, index, seedText);
                }
            }
            order.push(...orderWithDistinctFirst(ids, index, seedText, shuffle));
        }
    } else {
        // Legacy exam scheduled before subject sections existed.
        const qs = await query(
            "SELECT question_id FROM exam_questions WHERE exam_id = $1 ORDER BY ordinal",
            [exam.id]
        );
        order.push(...shuffle(qs.map((q) => q.question_id)));
    }
    return order;
}

// Groups this candidate's questions into { id, label, questions } sections, in their personal order
// within each section (and by exam_sections.ordinal across sections). A question belongs to the section
// of the exam's frozen set it came from, or - for a seat-wise block - the section built from its bank.
async function buildSectionedQuestions(examId, questionOrder) {
    const questionRows = await query(
        `SELECT q.id, q.bank_id, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d, q.marks
         FROM questions q WHERE q.id = ANY($1::int[])`,
        [questionOrder]
    );
    const questionById = new Map(questionRows.map((q) => [q.id, q]));
    const frozen = await query("SELECT question_id, section_id FROM exam_questions WHERE exam_id = $1", [examId]);
    const frozenSection = new Map(frozen.map((r) => [r.question_id, r.section_id]));

    const sectionRows = await query(
        "SELECT id, bank_id, subject_label FROM exam_sections WHERE exam_id = $1 ORDER BY ordinal",
        [examId]
    );
    const sectionLabelById = new Map(sectionRows.map((s) => [s.id, s.subject_label]));
    const sectionByBank = new Map();
    for (const s of sectionRows) if (!sectionByBank.has(s.bank_id)) sectionByBank.set(s.bank_id, s.id);

    const sectionsMap = new Map(); // sectionId (or 0 for legacy/no-section) -> { id, label, questions }
    for (const questionId of questionOrder) {
        const q = questionById.get(questionId);
        if (!q) continue; // defensive: question removed after the attempt started
        const sectionId = frozenSection.get(q.id) || sectionByBank.get(q.bank_id) || 0;
        if (!sectionsMap.has(sectionId)) {
            sectionsMap.set(sectionId, {
                id: sectionId,
                label: sectionId ? sectionLabelById.get(sectionId) : "General",
                questions: [],
            });
        }
        sectionsMap.get(sectionId).questions.push({
            id: q.id, question_text: q.question_text, option_a: q.option_a, option_b: q.option_b,
            option_c: q.option_c, option_d: q.option_d, marks: q.marks,
        });
    }

    const orderedIds = [...sectionRows.map((s) => s.id), 0];
    return orderedIds.filter((id) => sectionsMap.has(id)).map((id) => sectionsMap.get(id));
}

async function loadStudentAndExam(studentId) {
    const [student] = await query(
        `SELECT st.*, c.name AS centre_name, c.code AS centre_code, s.name AS standard_name
         FROM students st
         LEFT JOIN centres c ON c.id = st.centre_id
         LEFT JOIN standards s ON s.id = st.standard_id
         WHERE st.id = $1`,
        [studentId]
    );
    if (!student) throw new ApiError(404, "Student not found.");
    if (!student.exam_id) throw new ApiError(400, "No exam assigned.");

    const [exam] = await query("SELECT * FROM exams WHERE id = $1", [student.exam_id]);
    if (!exam) throw new ApiError(404, "Exam not found.");

    return { student, exam };
}

// Instructions / pre-exam summary
// The candidate re-enters the exam password (set by the admin on the Exam Schedule page) on the
// instructions page before the exam summary is shown.
router.post(
    "/verify-exam-password",
    asyncHandler(async (req, res) => {
        const { exam } = await loadStudentAndExam(req.student.id);
        const password = String(req.body.password || "").trim();
        if (!password) throw new ApiError(400, "Please enter the exam password.");
        if (!exam.access_password || password !== exam.access_password) {
            throw new ApiError(401, "Incorrect exam password.");
        }
        res.json({ status: "success", data: { ok: true } });
    })
);

router.get(
    "/instructions",
    asyncHandler(async (req, res) => {
        const { student, exam } = await loadStudentAndExam(req.student.id);
        const [{ count: totalQuestions }] = await query(
            "SELECT COUNT(*) FROM exam_questions WHERE exam_id = $1",
            [exam.id]
        );

        // A student resuming after a reappear (or just re-opening this page mid-exam) already
        // has a live attempt with its own deadline — the instructions page must show *that*
        // remaining time, not the exam's nominal duration, or it reads as if the timer reset.
        const [attempt] = await query(
            "SELECT ends_at, language, array_length(question_order, 1) AS paper_size, (SELECT COUNT(*) FROM exam_attempt_answers a WHERE a.attempt_id = exam_attempts.id) AS answered_count FROM exam_attempts WHERE student_id = $1 AND exam_id = $2 AND status = 'in_progress'",
            [student.id, exam.id]
        );
        const resuming = !!attempt;
        // Exact time left (seconds): the interruption, if any, has already been added back by the middleware above.
        const remainingSeconds = resuming
            ? Math.max(0, Math.round((new Date(attempt.ends_at).getTime() - Date.now()) / 1000))
            : null;
        const remainingMinutes = resuming ? Math.ceil(remainingSeconds / 60) : null;

        // Subject-wise breakdown of the exam's fixed question set, for the pre-exam summary
        // page — shown before the attempt exists, so this comes from exam_sections (the
        // scheduled question set), not from buildSubjectBreakdown (which needs an attempt).
        const languageRows = await query(
            "SELECT DISTINCT language FROM exam_sections WHERE exam_id = $1 ORDER BY language",
            [exam.id]
        );
        const languages = languageRows.map((r) => r.language);
        // Multiple Language applies only when the admin enabled it for this exam (Schedule Exam / Edit Exam).
        const isMultiLanguage = !!exam.multi_language_enabled;
        const requestedLanguage = typeof req.query.language === "string" ? req.query.language : null;
        // A candidate who already has an attempt (resuming after a Reappear, or re-opening this page) keeps the language they
        // chose the first time, so the page shows the same paper as before and never every language's subjects.
        const languageFilter = isMultiLanguage ? (attempt?.language || requestedLanguage || null) : null;
        const sectionRows = await query(
            `SELECT subject_label, question_count FROM exam_sections
             WHERE exam_id = $1 AND ($2::text IS NULL OR language = $2) ORDER BY ordinal`,
            [exam.id, languageFilter]
        );

        res.json({
            status: "success",
            data: {
                student: {
                    rollNumber: student.roll_number,
                    fullName: student.full_name,
                    photoUrl: student.photo_url,
                    centreName: student.centre_name,
                    standardName: student.standard_name,
                },
                exam: {
                    id: exam.id,
                    name: exam.name,
                    examDate: exam.exam_date,
                    startTime: exam.start_time,
                    durationMinutes: exam.duration_minutes,
                    logoUrl: exam.logo_url || null,
                    submitButtonAfterMinutes: Number(exam.submit_button_after_minutes || 0),
                    compensateLateLogin: exam.compensate_late_login !== false,
                },
                sections: sectionRows.map((s) => ({ label: s.subject_label, questionCount: s.question_count })),
                totalQuestions: resuming && attempt.paper_size
                    ? Number(attempt.paper_size)                     // the candidate's own paper, exactly
                    : languageFilter
                        ? sectionRows.reduce((n, s) => n + Number(s.question_count), 0)
                        : Number(totalQuestions),
                multiLanguageEnabled: isMultiLanguage,
                languages,
                language: languageFilter,
                // What the Start Exam page shows as "Language": the chosen one, or - when the exam has no language choice - the
                // language the exam is written in.
                languageLabel: isMultiLanguage ? languageFilter : (languages.join(" / ") || null),
                resuming,
                remainingMinutes,
                remainingSeconds,
                answeredCount: resuming ? Number(attempt.answered_count) : null,
            },
        });
    })
);

// Create-or-resume the authoritative attempt, and return the frozen question set (no answers).
router.post(
    "/attempt/start",
    asyncHandler(async (req, res) => {
        const { student, exam } = await loadStudentAndExam(req.student.id);

        let [attempt] = await query(
            "SELECT * FROM exam_attempts WHERE student_id = $1 AND exam_id = $2",
            [student.id, exam.id]
        );

        // Multiple Language exam: the candidate must pick one of the languages offered. A
        // resumed attempt keeps the language it was started in.
        // An attempt that was started before the switch went on keeps its single paper (no language).
        let language = attempt?.language || null;
        if (exam.multi_language_enabled && !attempt) {
            const offered = (await query("SELECT DISTINCT language FROM exam_sections WHERE exam_id = $1", [exam.id])).map((r) => r.language);
            language = String(req.body?.language || "").trim() || null;
            if (!language || !offered.includes(language)) {
                throw new ApiError(400, "Please choose one of the exam languages.");
            }
        }

        if (attempt?.status === "submitted") {
            throw new ApiError(403, "You have already submitted this exam.");
        }
        if (exam.stopped_at) {
            throw new ApiError(403, "This exam has been stopped by the administrator.");
        }
        assertNotForceStopped(attempt);

        if (!attempt) {
            const { start, examEnd, graceEnd } = getExamWindow(exam);
            const now = new Date();
            if (now < start) {
                throw new ApiError(403, `This exam hasn't started yet. It starts at ${start.toLocaleString()}.`);
            }
            // compensate_late_login (default on): a candidate who logs in during the grace
            // period still gets the full duration counted from *this* moment, so logging in
            // a few minutes late (within the permitted grace window) never costs them exam
            // time. Turned off, everyone shares the same fixed deadline (start + duration)
            // regardless of when they actually logged in.
            const tooLateCutoff = exam.compensate_late_login ? graceEnd : examEnd;
            if (now >= tooLateCutoff) {
                throw new ApiError(403, "This exam has already ended.");
            }
            const endsAt = exam.compensate_late_login
                ? new Date(now.getTime() + exam.duration_minutes * 60000)
                : examEnd;

            // ON CONFLICT DO NOTHING guards against a race where two concurrent start
            // requests (e.g. an accidental double-click) both see no existing attempt;
            // the loser falls through to re-fetch the winner's row instead of crashing.
            const [created] = await query(
                `INSERT INTO exam_attempts (student_id, exam_id, started_at, ends_at, language)
                 VALUES ($1, $2, now(), $3, $4)
                 ON CONFLICT (student_id, exam_id) DO NOTHING
                 RETURNING *`,
                [student.id, exam.id, endsAt, language]
            );
            if (created) {
                attempt = created;
            } else {
                [attempt] = await query(
                    "SELECT * FROM exam_attempts WHERE student_id = $1 AND exam_id = $2",
                    [student.id, exam.id]
                );
            }
        }

        if (!attempt.question_order) {
            const order = await buildQuestionOrder(exam, student, attempt.language || language, attempt.id);
            await query("UPDATE exam_attempts SET question_order = $1 WHERE id = $2", [order, attempt.id]);
            attempt.question_order = order;
        }

        // Always record the device's real network address on every start/resume so it stays
        // current if the candidate reconnects from another network mid-exam. req.ip resolves the
        // real client address via X-Forwarded-For (app.set("trust proxy", true) in index.js);
        // the IPv4-mapped IPv6 prefix is stripped so admins see a plain address.
        const settings = await getSettings();
        await captureIp(req, student.id, attempt.id);
        await query("UPDATE exam_attempts SET last_seen_at = now() WHERE id = $1", [attempt.id]);
        const [seatRow] = await query(
            "SELECT seat_number FROM hall_tickets WHERE student_id = $1 AND exam_id = $2 ORDER BY id DESC LIMIT 1",
            [student.id, exam.id]
        );

        const sections = await buildSectionedQuestions(exam.id, attempt.question_order);

        const savedAnswers = await query(
            "SELECT question_id, selected_option FROM exam_attempt_answers WHERE attempt_id = $1",
            [attempt.id]
        );

        res.json({
            status: "success",
            data: {
                attemptId: attempt.id,
                language: attempt.language || null,
                startedAt: attempt.started_at,
                endsAt: attempt.ends_at,
                exam: { id: exam.id, name: exam.name, seatingEnabled: !!exam.seat_number_required, durationMinutes: exam.duration_minutes, logoUrl: exam.logo_url, showPhotoSignature: !!exam.show_photo_signature, calculatorAllowed: !!exam.calculator_allowed, submitButtonAfterMinutes: Number(exam.submit_button_after_minutes || 0) },
                student: {
                    rollNumber: student.roll_number,
                    seatNumber: exam.seat_number_required ? seatRow?.seat_number || null : null,
                    fullName: student.full_name,
                    photoUrl: student.photo_url,
                    signatureUrl: student.signature_url || null,
                    centreName: student.centre_name,
                    centreCode: student.centre_code,
                },
                sections,
                answers: Object.fromEntries(savedAnswers.map((a) => [a.question_id, a.selected_option])),
                security: {
                    maxWarnings: settings.max_security_warnings,
                    disableCopyEnabled: settings.disable_copy_enabled,
                },
            },
        });
    })
);

router.put(
    "/attempt/answer",
    asyncHandler(async (req, res) => {
        const { questionId, selectedOption } = req.body;
        if (!questionId || !["A", "B", "C", "D"].includes(selectedOption)) {
            throw new ApiError(400, "questionId and a valid selectedOption (A-D) are required.");
        }

        const [attempt] = await query(
            "SELECT * FROM exam_attempts WHERE student_id = $1 AND status = 'in_progress' ORDER BY id DESC LIMIT 1",
            [req.student.id]
        );
        if (!attempt) throw new ApiError(409, "This exam has ended.", "ATTEMPT_CLOSED");
        assertNotForceStopped(attempt);
        if (new Date() >= new Date(attempt.ends_at)) {
            throw new ApiError(403, "Time is up for this exam.");
        }

        const [before] = await query(
            "SELECT selected_option FROM exam_attempt_answers WHERE attempt_id = $1 AND question_id = $2",
            [attempt.id, questionId]
        );
        await logAnswers(attempt, [{ questionId: Number(questionId), option: selectedOption, previous: before?.selected_option }]);

        await query(
            `INSERT INTO exam_attempt_answers (attempt_id, question_id, selected_option, answered_at)
             VALUES ($1, $2, $3, now())
             ON CONFLICT (attempt_id, question_id)
             DO UPDATE SET selected_option = EXCLUDED.selected_option, answered_at = now()`,
            [attempt.id, questionId, selectedOption]
        );

        res.json({ status: "success" });
    })
);

// "Clear Response": removes the selected option of one question, as if it had never been answered.
router.delete(
    "/attempt/answer/:questionId",
    asyncHandler(async (req, res) => {
        const questionId = Number(req.params.questionId);
        if (!Number.isInteger(questionId) || questionId <= 0) throw new ApiError(400, "A valid question is required.");

        const [attempt] = await query(
            "SELECT * FROM exam_attempts WHERE student_id = $1 AND status = 'in_progress' ORDER BY id DESC LIMIT 1",
            [req.student.id]
        );
        if (!attempt) throw new ApiError(409, "This exam has ended.", "ATTEMPT_CLOSED");
        assertNotForceStopped(attempt);
        if (new Date() >= new Date(attempt.ends_at)) throw new ApiError(403, "Time is up for this exam.");

        const removed = await query(
            "DELETE FROM exam_attempt_answers WHERE attempt_id = $1 AND question_id = $2 RETURNING selected_option",
            [attempt.id, questionId]
        );
        if (removed.length) {
            const order = Array.isArray(attempt.question_order) ? attempt.question_order : [];
            const no = order.indexOf(questionId) + 1;
            logExamEvent({
                examId: attempt.exam_id, studentId: attempt.student_id, type: "answer_cleared",
                detail: `Answer cleared${no ? ` on Question ${no}` : ""} (was ${removed[0].selected_option})`,
            }).catch(() => {});
        }
        res.json({ status: "success", data: { cleared: removed.length > 0 } });
    })
);

// Timer sync (every 5 seconds from the exam page): the authoritative deadline and the server clock,
// so the on-screen countdown always matches the real deadline (also after a reappear / restart).
router.get(
    "/attempt/timer",
    asyncHandler(async (req, res) => {
        // Asking for the timer is itself a sign of life: the device is reporting, so the clock is running.
        const [attempt] = await query(
            `UPDATE exam_attempts SET last_seen_at = CASE WHEN status = 'in_progress' AND force_stopped_at IS NULL THEN now() ELSE last_seen_at END
              WHERE id = (SELECT id FROM exam_attempts WHERE student_id = $1 ORDER BY id DESC LIMIT 1)
          RETURNING ends_at, status, paused_seconds`,
            [req.student.id]
        );
        if (!attempt) throw new ApiError(404, "No exam attempt found.");
        res.json({
            status: "success",
            data: { endsAt: attempt.ends_at, now: new Date().toISOString(), attemptStatus: attempt.status, pausedSeconds: Number(attempt.paused_seconds || 0) },
        });
    })
);

// Heartbeat (every few seconds while a candidate is signed in): records "last activity" and the
// device address, and hands back a pending admin command for this device:
//   restart         - the exam was stopped on the spot from Live Monitor > Restart Exam
//   device_restart  - Settings > Device Restart: also wipe the exam data held on the device
router.get(
    "/heartbeat",
    asyncHandler(async (req, res) => {
        await captureIp(req, req.student.id);
        // ?active=1 means the candidate used the mouse / keyboard / screen since the previous beat.
        await query(
            `UPDATE exam_attempts SET last_seen_at = now(), last_mouse_at = CASE WHEN $2 THEN now() ELSE last_mouse_at END,
                    last_click_at = CASE WHEN $3 THEN now() ELSE last_click_at END
             WHERE student_id = $1 AND status = 'in_progress'`,
            [req.student.id, req.query.active === "1", req.query.clicked === "1"]
        );
        const [row] = await query("SELECT pending_command, exam_id FROM students WHERE id = $1", [req.student.id]);
        // A full device restart (the whole computer, not just the page) is done by the small Device Agent installed on
        // the exam computers. It only obeys requests carrying the shared key, which is handed out here, and only while a
        // restart command is waiting for this very device.
        const command = row?.pending_command || null;
        const agentKey = command === "device_restart" ? (process.env.DEVICE_AGENT_KEY || null) : null;
        res.json({ status: "success", data: { command, examId: row?.exam_id || null, agentKey } });
    })
);

// Bulk answer sync: a device that lost its connection keeps every answer locally and pushes them
// all here once it is back online (and again inside /attempt/submit). Accepted while the attempt is
// still open, including a short window after the deadline for a device that was offline when its
// timer ran out (see utils/attemptSync.js).
router.put(
    "/attempt/answers",
    asyncHandler(async (req, res) => {
        const [attempt] = await query(
            "SELECT * FROM exam_attempts WHERE student_id = $1 ORDER BY id DESC LIMIT 1",
            [req.student.id]
        );
        if (!attempt || attempt.status !== "in_progress") {
            throw new ApiError(409, "This exam has ended.", "ATTEMPT_CLOSED");
        }
        assertNotForceStopped(attempt);
        const [exam] = await query("SELECT * FROM exams WHERE id = $1", [attempt.exam_id]);
        const stored = await mergeAnswers(attempt, exam, req.body.answers);
        res.json({ status: "success", data: { stored } });
    })
);

// Suspicious activity (tab switch / left full screen / developer tools). Every warning and every flagged
// auto-submit is recorded for the candidate's Attendance page and shown in the Dashboard notification bell
// with the candidate's name and roll number.
const SUSPICIOUS_LABEL = {
    tab_switch: "Switched tab / left the exam window",
    fullscreen_exit: "Exited full screen",
    devtools: "Tried to open developer tools",
};
async function recordSuspicious(studentId, reason, flagged, questionNumber) {
    if (!SUSPICIOUS_LABEL[reason]) return;
    const [st] = await query("SELECT id, full_name, roll_number, exam_id FROM students WHERE id = $1", [studentId]);
    if (!st) return;
    const q = Number(questionNumber);
    const label = SUSPICIOUS_LABEL[reason] + (Number.isInteger(q) && q > 0 ? ` (on Question ${q})` : "");
    await logExamEvent({
        examId: st.exam_id, studentId: st.id, type: flagged ? "suspicious_flagged" : "suspicious_warning",
        detail: flagged ? `${label} - exam auto-submitted` : `${label} - warning shown`,
    });
    await notify({
        type: "suspicious", title: "Suspicious activity", examId: st.exam_id, studentId: st.id,
        studentName: st.full_name, rollNumber: st.roll_number,
        message: flagged ? `${label} - exam auto-submitted` : `${label} - warning shown`,
        dedupeMinutes: flagged ? 0 : 1,
    });
}

// The candidate's own device (model / OS / browser) and its local network IP when the browser exposes it.
router.post(
    "/attempt/device",
    asyncHandler(async (req, res) => {
        const device = String((req.body && req.body.device) || "").replace(/[\r\n]+/g, " ").trim().slice(0, 200) || null;
        const rawIp = String((req.body && req.body.localIp) || "").trim();
        const localIp = /^[0-9a-fA-F:.]{3,45}$/.test(rawIp) ? rawIp : null;
        await query("UPDATE exam_attempts SET device_info = $2, local_ip = $3 WHERE student_id = $1 AND status = 'in_progress'", [req.student.id, device, localIp]);
        res.json({ status: "success" });
    })
);

router.post(
    "/attempt/security-event",
    asyncHandler(async (req, res) => {
        await recordSuspicious(req.student.id, req.body && req.body.reason, false, req.body && req.body.questionNumber);
        res.json({ status: "success" });
    })
);

router.post(
    "/attempt/submit",
    asyncHandler(async (req, res) => {
        const { reason, answers, offlineAt } = req.body;
        const validReasons = ["manual", "timeout", "tab_switch", "devtools", "fullscreen_exit"];
        const submitReason = validReasons.includes(reason) ? reason : "manual";

        const [attempt] = await query(
            "SELECT * FROM exam_attempts WHERE student_id = $1 ORDER BY id DESC LIMIT 1",
            [req.student.id]
        );
        if (!attempt) throw new ApiError(400, "No active exam attempt to submit.");

        const [exam] = await query("SELECT * FROM exams WHERE id = $1", [attempt.exam_id]);

        // Idempotent: a device that was offline may retry its submit after the exam was already
        // finalised (admin stop, sweeper, or an earlier request whose response was lost). Hand back
        // the stored result instead of an error so the candidate's screen can finish cleanly.
        if (attempt.status === "submitted") {
            return res.json({ status: "success", data: withVisibility(attempt, exam) });
        }
        assertNotForceStopped(attempt);

        // An exam that was submitted offline and then re-opened with Reappear must NOT be finished by the old, late
        // offline submit: its answers are only added where the server has none, and the exam keeps running.
        const offlineMs = offlineAt ? new Date(offlineAt).getTime() : NaN;
        if (Number.isFinite(offlineMs)) {
            const [reopened] = await query(
                `SELECT 1 FROM reappear_requests
                  WHERE student_id = $1 AND exam_id = $2
                    AND (status = 'pending' OR completed_at > $3::timestamptz OR created_at > $3::timestamptz) LIMIT 1`,
                [attempt.student_id, attempt.exam_id, new Date(offlineMs).toISOString()]
            );
            if (reopened) {
                await mergeAnswers(attempt, exam, answers, { onlyMissing: true });
                return res.json({ status: "success", data: { ...attempt, reopened: true } });
            }
        }

        // Every answer the device holds locally goes in with the submit, so nothing recorded
        // while offline is lost.
        await mergeAnswers(attempt, exam, answers);
        const updated = await submitAttempt(attempt, exam, submitReason);
        if (["tab_switch", "devtools", "fullscreen_exit"].includes(submitReason)) {
            recordSuspicious(req.student.id, submitReason, true, req.body && req.body.questionNumber).catch((error) => console.error("[SUSPICIOUS]", error.message));
        }

        // Result emails are deliberately not sent here - the admin sends them manually (with a
        // full answer-sheet PDF attached) from the Results page once results are ready to release.
        res.json({ status: "success", data: withVisibility(updated, exam) });
    })
);

router.get(
    "/result",
    asyncHandler(async (req, res) => {
        const [attempt] = await query(
            `SELECT ea.*, e.name AS exam_name, e.show_provisional_result FROM exam_attempts ea
             JOIN exams e ON e.id = ea.exam_id
             WHERE ea.student_id = $1 AND ea.status = 'submitted'
             ORDER BY ea.submitted_at DESC LIMIT 1`,
            [req.student.id]
        );
        if (!attempt) throw new ApiError(404, "No submitted result found.");
        const subjects = await buildSubjectBreakdown(attempt.id, attempt.exam_id);
        res.json({ status: "success", data: { ...withVisibility(attempt, attempt), subjects: attempt.show_provisional_result === false ? [] : subjects } });
    })
);

module.exports = router;
