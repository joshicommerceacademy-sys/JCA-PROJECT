const express = require("express");
const { query } = require("../db/pool");
const { asyncHandler, ApiError } = require("../utils/asyncHandler");
const { uploadStudentFiles } = require("../middleware/upload");
const { saveStudentUploads } = require("../utils/studentFiles");
const registrations = require("../utils/registrations");
const { nextRegistrationNumber } = require("../utils/idGenerators");
const { SELECT_TICKET_JOIN } = require("../utils/hallTicketMail");
const { buildHallTicketPdf } = require("../utils/hallTicketPdf");
const { buildResultPdf } = require("../utils/resultPdf");

const router = express.Router();

// Settings > "Student registration link" / "Result link". When switched off, the public pages show
// that the service is not running and the API refuses the request.
const { getSettings } = require("../utils/settings");
const REGISTRATION_OFF = "Exam registration is not going on right now. If you have any problem, please contact Joshi Commerce Academy.";
const RESULT_OFF = "Results are not available right now. If you have any problem, please contact Joshi Commerce Academy.";
async function requireRegistrationOn(_req, _res, next) {
    try {
        const settings = await getSettings();
        if (settings.registration_link_enabled === false) throw new ApiError(403, REGISTRATION_OFF, "LINK_DISABLED");
        next();
    } catch (error) { next(error); }
}
async function requireResultOn(_req, _res, next) {
    try {
        const settings = await getSettings();
        if (settings.result_link_enabled === false) throw new ApiError(403, RESULT_OFF, "LINK_DISABLED");
        next();
    } catch (error) { next(error); }
}
router.get("/link-status", asyncHandler(async (_req, res) => {
    const settings = await getSettings();
    res.json({
        status: "success",
        data: {
            registrationEnabled: settings.registration_link_enabled !== false,
            resultEnabled: settings.result_link_enabled !== false,
            registrationMessage: REGISTRATION_OFF,
            resultMessage: RESULT_OFF,
        },
    });
}));

router.get("/centres", asyncHandler(async (_req, res) => {
    const centres = await query("SELECT id, name, city FROM centres WHERE status = 'active' ORDER BY name");
    res.json({ status: "success", data: centres });
}));

// Exam names an admin has registered - the "Select Exam" list on the student registration page.
router.get("/exams", requireRegistrationOn, asyncHandler(async (_req, res) => {
    const exams = await query("SELECT id, name, registration_number_required, roll_number_field, photo_field, signature_field, gender_field, address_field FROM registered_exams ORDER BY name");
    res.json({ status: "success", data: exams });
}));

// One exam's registration form (the page opened by clicking the exam name).
router.get("/exams/:id", requireRegistrationOn, asyncHandler(async (req, res) => {
    const [exam] = await query("SELECT id, name, registration_number_required, roll_number_field, photo_field, signature_field, gender_field, address_field FROM registered_exams WHERE id = $1", [req.params.id]);
    if (!exam) throw new ApiError(404, "This exam is not open for registration.");
    res.json({ status: "success", data: exam });
}));

// Registration number look-up: a candidate who types a registration number that is already saved gets back ONLY
// their name, mobile number, Gmail ID and date of birth, so the form shows them (nothing else about the candidate
// leaves the server). Limited per IP so numbers cannot be guessed in bulk.
const lookupHits = new Map();
function limitHits(map, req, max, message) {
    const ip = req.ip || "unknown";
    const now = Date.now();
    const recent = (map.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (recent.length >= max) throw new ApiError(429, message);
    recent.push(now);
    map.set(ip, recent);
}
router.get("/registration-number/:number", requireRegistrationOn, asyncHandler(async (req, res) => {
    limitHits(lookupHits, req, 30, "Too many look-ups. Please wait a few minutes and try again.");

    const number = String(req.params.number || "").trim();
    if (number.length < 2) return res.json({ status: "success", data: null });
    const row = await registrations.findByNumber(number);
    let alreadyApplied = false;
    if (row && req.query.registeredExamId) {
        const [dup] = await query(
            "SELECT id FROM students WHERE lower(registration_number) = lower($1) AND registered_exam_id = $2",
            [number, Number(req.query.registeredExamId)]
        );
        alreadyApplied = !!dup;
    }
    res.json({
        status: "success",
        data: row ? {
            registrationNumber: row.registration_number, fullName: row.full_name, email: row.email, phone: row.phone,
            dob: row.dob ? String(row.dob).slice(0, 10) : "", alreadyApplied,
        } : null,
    });
}));

// "Is this mobile number / Gmail ID already registered?" - asked by the form as the candidate fills it in, so a
// candidate who already has a registration number is told at once instead of getting a second one.
const checkHits = new Map();
router.post("/registration-check", requireRegistrationOn, asyncHandler(async (req, res) => {
    limitHits(checkHits, req, 60, "Too many checks. Please wait a few minutes and try again.");
    const { email, phone, registrationNumber } = req.body || {};
    const own = registrationNumber ? await registrations.findByNumber(registrationNumber) : null;
    const match = await registrations.findByContact({ email, phone, exceptId: own ? own.id : null });
    res.json({ status: "success", data: match ? { registered: true, field: match.field } : { registered: false } });
}));

// A candidate who forgot the registration number gets it emailed to the Gmail ID it was registered with (never shown
// on screen, so nobody can read another person's number by typing their mobile number).
const resendHits = new Map();
router.post("/registration-number/resend", requireRegistrationOn, asyncHandler(async (req, res) => {
    limitHits(resendHits, req, 5, "Too many requests. Please wait a few minutes and try again.");
    const { email, phone } = req.body || {};
    if (!String(email || "").trim() && !String(phone || "").trim()) throw new ApiError(400, "Enter your mobile number or Gmail ID.");
    const match = await registrations.findByContact({ email, phone });
    if (match) await registrations.emailRegistrationNumber(match.row);
    // The same answer whether or not it was found.
    res.json({ status: "success", message: "If this mobile number or Gmail ID is registered, the registration number has been emailed to the registered Gmail ID." });
}));

// Exam names (same as the registration form) whose results the admin has enabled.
router.get("/result-exams", requireResultOn, asyncHandler(async (_req, res) => {
    const exams = await query(
        `SELECT re.id, re.name, bool_or(e.result_pdf_enabled) AS pdf_enabled
         FROM registered_exams re
         JOIN exams e ON e.registered_exam_id = re.id AND e.result_enabled = true
         WHERE EXISTS (SELECT 1 FROM exam_attempts ea WHERE ea.exam_id = e.id AND ea.status = 'submitted')
         GROUP BY re.id, re.name
         ORDER BY re.name`
    );
    res.json({ status: "success", data: exams.map((x) => ({ id: x.id, name: x.name, pdfEnabled: !!x.pdf_enabled })) });
}));

// The candidate's submitted attempt for an exam whose results are enabled.
async function findEnabledResult(examId, rollNumber) {
    if (!examId || !rollNumber || !String(rollNumber).trim()) throw new ApiError(400, "Enter your roll number.");
    const [result] = await query(
        `SELECT ea.*, st.roll_number, st.full_name AS student_name, st.photo_url, c.name AS centre_name,
                s.name AS standard_name, e.name AS exam_name, e.logo_url AS exam_logo_url,
                e.result_pdf_enabled
         FROM exam_attempts ea
         JOIN students st ON st.id = ea.student_id
         JOIN exams e ON e.id = ea.exam_id
         LEFT JOIN centres c ON c.id = st.centre_id
         LEFT JOIN standards s ON s.id = st.standard_id
         WHERE ea.status = 'submitted' AND e.result_enabled = true
           AND e.registered_exam_id = $1 AND upper(st.roll_number) = upper($2)
         ORDER BY ea.submitted_at DESC LIMIT 1`,
        [examId, String(rollNumber).trim()]
    );
    if (!result) throw new ApiError(404, "No result found for this roll number. It may not be enabled yet.");
    return result;
}

// Result summary shown first: marks obtained, total marks and pass / fail. The PDF is never sent
// here - the candidate has to ask for it with the Download PDF button (when the admin allowed it).
router.post("/result", requireResultOn, asyncHandler(async (req, res) => {
    const { examId, rollNumber } = req.body || {};
    const r = await findEnabledResult(examId, rollNumber);
    res.json({
        status: "success",
        data: {
            studentName: r.student_name,
            rollNumber: r.roll_number,
            examName: r.exam_name,
            marksObtained: Number(r.marks_obtained),
            totalMarks: Number(r.total_marks),
            percentage: Number(r.percentage),
            resultStatus: r.result_status,
            pdfAvailable: !!r.result_pdf_enabled,
        },
    });
}));

// Candidate result PDF (name, all questions and the answers they selected; no login/submit times).
// Only served when the admin enabled the result *and* chose to include the PDF.
router.post("/result-pdf", requireResultOn, asyncHandler(async (req, res) => {
    const { examId, rollNumber } = req.body || {};
    const result = await findEnabledResult(examId, rollNumber);
    if (!result.result_pdf_enabled) throw new ApiError(403, "The result PDF is not available for this exam.");
    const answers = await query(
        `SELECT eaa.*, q.question_text, q.option_a, q.option_b, q.option_c, q.option_d,
                q.correct_answer, q.marks AS question_marks
         FROM exam_attempt_answers eaa JOIN questions q ON q.id = eaa.question_id
         WHERE eaa.attempt_id = $1 ORDER BY q.id`,
        [result.id]
    );
    const pdf = await buildResultPdf(result, answers, { hideTimes: true });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="Result-${result.roll_number}.pdf"`);
    res.send(pdf);
}));

router.post("/registration", requireRegistrationOn, uploadStudentFiles, asyncHandler(async (req, res) => {
    const { fullName, email, phone, dob, gender, address, centreId, registeredExamId, registrationNumber, rollNumber, newRegistration } = req.body;
    if (!centreId || !registeredExamId) throw new ApiError(400, "Exam and centre are required.");
    const [regExam] = await query("SELECT id, name, registration_number_required, roll_number_field, photo_field, signature_field, gender_field, address_field FROM registered_exams WHERE id = $1", [registeredExamId]);
    if (!regExam) throw new ApiError(400, "Please select a valid exam.");
    const enteredRoll = regExam.roll_number_field ? String(rollNumber || "").trim().slice(0, 40) : "";
    if (regExam.roll_number_field && !enteredRoll) throw new ApiError(400, "Roll number is required.");

    // ---- Exam WITHOUT a registration number: the original single application ----
    if (!regExam.registration_number_required) {
        if (!fullName || !email || !phone || !dob) throw new ApiError(400, "Full name, email, phone, date of birth and centre are required.");
        const [existing] = await query("SELECT id FROM students WHERE lower(email) = lower($1) AND registered_exam_id = $2", [email.trim(), regExam.id]);
        if (existing) throw new ApiError(409, "This email has already applied for this exam. You can use the same email to apply for a different exam.");
        const student = await registrations.applyToExam({
            registration: { registration_number: "", full_name: fullName.trim(), email: email.trim().toLowerCase(), phone: phone.trim(), dob, gender: gender || null, address: address || null },
            regExam, centreId, enteredRoll, saveUploads: (id) => saveStudentUploads(id, req.files),
        });
        return res.status(201).json({ status: "success", message: "Registration submitted. The academy will verify your registration.", data: { ...student, registration_number: null } });
    }

    // ---- Exam WITH a registration number ----
    const isNew = newRegistration === true || newRegistration === "true";
    const typedNumber = String(registrationNumber || "").trim().slice(0, 40);
    if (!isNew && !typedNumber) throw new ApiError(400, "Registration number is required.");

    let registration = isNew ? null : await registrations.findByNumber(typedNumber);
    let createdNow = false;
    if (!registration) {
        // A first-time candidate (new number issued by the system, or a number typed for the first time): the name, Gmail ID,
        // mobile number and date of birth are saved permanently with it.
        if (!fullName || !email || !phone || !dob) throw new ApiError(400, "Full name, Gmail ID, mobile number and date of birth are required.");
        // Already registered under a registration number? Say so instead of making another one.
        const match = await registrations.findByContact({ email, phone });
        if (match) throw registrations.alreadyRegisteredError(match);
        registration = await registrations.createRegistration({
            registrationNumber: isNew ? await nextRegistrationNumber() : typedNumber,
            fullName: fullName.trim(), email, phone, dob, gender, address, centreId, issuedBy: isNew ? "system" : "typed",
        });
        createdNow = true;
    }

    let student;
    try {
        student = await registrations.applyToExam({
            registration, regExam, centreId, enteredRoll,
            saveUploads: (id) => saveStudentUploads(id, req.files),
        });
    } catch (error) {
        // A brand-new registration whose application failed (e.g. no such centre) must not leave a stray number behind.
        if (createdNow) await query("DELETE FROM registrations WHERE id = $1", [registration.id]).catch(() => {});
        throw error;
    }

    // A NEW candidate gets their registration number by email, in the background: a mail problem never fails the registration.
    // Returning candidates already have their number, so they get nothing.
    if (createdNow) registrations.emailRegistrationNumber(registration, { examName: regExam.name, applicationId: student.application_id });

    res.status(201).json({
        status: "success",
        message: "Registration submitted. The academy will verify your registration.",
        data: { ...student, registration_number: registration.registration_number, new_registration: createdNow },
    });
}));

// "Track Your Application": status by application ID, and the hall ticket PDF once verified.
// "Find my tracking number": the candidate gives the mobile number or Gmail they registered with and gets back their
// name and tracking (application) number(s) - nothing else. Limited per IP so numbers cannot be guessed in bulk.
const findHits = new Map();
router.post("/find-application", asyncHandler(async (req, res) => {
    const ip = req.ip || "unknown";
    const now = Date.now();
    const recent = (findHits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
    if (recent.length >= 10) throw new ApiError(429, "Too many searches. Please wait a few minutes and try again.");
    recent.push(now);
    findHits.set(ip, recent);

    const raw = String((req.body && req.body.contact) || "").trim();
    if (!raw) throw new ApiError(400, "Enter your mobile number or Gmail ID.");
    let rows;
    if (raw.includes("@")) {
        rows = await query(
            "SELECT full_name, application_id FROM students WHERE lower(email) = lower($1) AND application_id IS NOT NULL ORDER BY id DESC LIMIT 10",
            [raw]
        );
    } else {
        const digits = raw.replace(/\D/g, "");
        if (digits.length < 10) throw new ApiError(400, "Enter a valid 10-digit mobile number or a Gmail ID.");
        rows = await query(
            `SELECT full_name, application_id FROM students
             WHERE right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = $1 AND application_id IS NOT NULL
             ORDER BY id DESC LIMIT 10`,
            [digits.slice(-10)]
        );
    }
    res.json({ status: "success", data: rows.map((r) => ({ fullName: r.full_name, applicationId: r.application_id })) });
}));

router.get("/track/:applicationId", asyncHandler(async (req, res) => {
    const id = String(req.params.applicationId || "").trim().toUpperCase();
    const [row] = await query(
        `SELECT st.full_name, st.status, st.created_at, st.verified_at, re.name AS exam_name,
                (SELECT ht.id FROM hall_tickets ht WHERE ht.student_id = st.id AND ht.status = 'generated' ORDER BY ht.id DESC LIMIT 1) AS hall_ticket_id,
                (SELECT ht.created_at FROM hall_tickets ht WHERE ht.student_id = st.id AND ht.status = 'generated' ORDER BY ht.id DESC LIMIT 1) AS hall_ticket_at
         FROM students st LEFT JOIN registered_exams re ON re.id = st.registered_exam_id
         WHERE st.application_id = $1`,
        [id]
    );
    if (!row) throw new ApiError(404, "No application found with this ID.");
    res.json({
        status: "success",
        data: {
            applicationId: id,
            fullName: row.full_name,
            examName: row.exam_name,
            verified: row.status === "allowed",
            hallTicketReady: row.status === "allowed" && !!row.hall_ticket_id,
            submittedAt: row.created_at,
            approvedAt: row.status === "allowed" ? row.verified_at : null,
            // Shown only once the application is verified; a ticket that already exists before that stays hidden.
            // The time is never earlier than the approval, so the stages always read in order.
            hallTicketGeneratedAt: row.status === "allowed" && row.hall_ticket_id
                ? (row.verified_at && new Date(row.verified_at) > new Date(row.hall_ticket_at) ? row.verified_at : row.hall_ticket_at)
                : null,
        },
    });
}));

// The same DOB-password-protected PDF that is emailed. Only for verified applications.
router.get("/hall-ticket/:applicationId", asyncHandler(async (req, res) => {
    const id = String(req.params.applicationId || "").trim().toUpperCase();
    const [ticket] = await query(
        `${SELECT_TICKET_JOIN} WHERE ht.status = 'generated' AND st.status = 'allowed' AND st.application_id = $1 ORDER BY ht.id DESC LIMIT 1`,
        [id]
    );
    if (!ticket) throw new ApiError(404, "Hall ticket is not available yet. It is issued once your application is verified and the exam is scheduled.");
    const pdf = await buildHallTicketPdf(ticket);
    res.set("Content-Type", "application/pdf");
    res.set("Content-Disposition", `attachment; filename="${ticket.hall_ticket_number}.pdf"`);
    res.send(pdf);
}));

module.exports = router;
