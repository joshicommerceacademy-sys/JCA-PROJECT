const express = require("express");
const { query } = require("../db/pool");
const { asyncHandler, ApiError } = require("../utils/asyncHandler");
const { requireAdmin } = require("../middleware/auth");
const registrations = require("../utils/registrations");

// Reports > Registration: the permanent register of candidates (registration number, name, Gmail ID, mobile number,
// date of birth) and the exams each one has applied for. Entries are never deleted from here.
const router = express.Router();
router.use(requireAdmin);

const SELECT_ROW = `
    SELECT r.id, r.registration_number, r.full_name, r.email, r.phone, r.dob, r.number_issued_by,
           r.email_sent_at, r.email_error, r.created_at,
           COALESCE((
               SELECT json_agg(json_build_object(
                          'studentId', st.id, 'registeredExamId', st.registered_exam_id, 'examName', re.name,
                          'applicationId', st.application_id, 'status', st.status, 'appliedAt', st.created_at
                      ) ORDER BY st.id)
               FROM students st LEFT JOIN registered_exams re ON re.id = st.registered_exam_id
               WHERE lower(st.registration_number) = lower(r.registration_number)
           ), '[]'::json) AS applications
    FROM registrations r
`;

router.get(
    "/",
    asyncHandler(async (req, res) => {
        const q = String(req.query.q || "").trim();
        const where = [];
        const params = [];
        if (q) {
            params.push(`%${q}%`);
            where.push(`(r.registration_number ILIKE $1 OR r.full_name ILIKE $1 OR r.email ILIKE $1 OR r.phone ILIKE $1)`);
        }
        const rows = await query(`${SELECT_ROW} ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY r.created_at DESC, r.id DESC LIMIT 2000`, params);
        res.json({ status: "success", data: rows });
    })
);

// Link a registered candidate directly to a different exam: the candidate's saved details (and earlier photo and
// signature) are used to make their application for that exam, ready to be verified like any other registration.
router.post(
    "/:id/link-exam",
    asyncHandler(async (req, res) => {
        const [registration] = await query("SELECT * FROM registrations WHERE id = $1", [req.params.id]);
        if (!registration) throw new ApiError(404, "Registration not found.");
        const { registeredExamId, centreId, rollNumber } = req.body || {};
        if (!registeredExamId) throw new ApiError(400, "Select the exam to link this candidate to.");
        const [regExam] = await query("SELECT id, name, registration_number_required, roll_number_field FROM registered_exams WHERE id = $1", [registeredExamId]);
        if (!regExam) throw new ApiError(404, "That exam was not found.");

        // The centre: the one chosen here, else the one of the candidate's latest application, else the one they registered with.
        let centre = Number(centreId) || null;
        if (!centre) {
            const [latest] = await query("SELECT centre_id FROM students WHERE lower(registration_number) = lower($1) AND centre_id IS NOT NULL ORDER BY id DESC LIMIT 1", [registration.registration_number]);
            centre = latest?.centre_id || registration.centre_id || null;
        }
        if (!centre) throw new ApiError(400, "Select an exam centre for this candidate.");

        const student = await registrations.applyToExam({
            registration, regExam, centreId: centre, enteredRoll: rollNumber,
            notifyText: `${registration.full_name} was linked to ${regExam.name} by the academy`,
        });
        res.status(201).json({ status: "success", message: `${registration.full_name} is now linked to ${regExam.name}.`, data: { studentId: student.id, applicationId: student.application_id, registeredExamId: regExam.id } });
    })
);

// Send the registration number to the candidate's Gmail ID again.
router.post(
    "/:id/resend-email",
    asyncHandler(async (req, res) => {
        const [registration] = await query("SELECT * FROM registrations WHERE id = $1", [req.params.id]);
        if (!registration) throw new ApiError(404, "Registration not found.");
        const result = await registrations.emailRegistrationNumber(registration);
        if (!result.sent) throw new ApiError(502, `The email could not be sent: ${result.error}`);
        res.json({ status: "success", message: `Registration number emailed to ${registration.email}.` });
    })
);

module.exports = router;
