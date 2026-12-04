const bcrypt = require("bcryptjs");
const { query } = require("../db/pool");
const { ApiError } = require("./asyncHandler");
const { formatDobPassword, nextApplicationId } = require("./idGenerators");
const { copyStudentFiles } = require("./studentFiles");
const { autoAssignSlots } = require("./slots");
const { notify } = require("./notify");
const { sendRegistrationNumberEmail } = require("./registrationNumberMail");

// The permanent candidate register (table `registrations`): one row per registration number holding the number,
// name, Gmail ID, mobile number and date of birth. Exam applications are rows of `students` that carry the same number.

// Mobile numbers are compared on their last 10 digits, so "+91 98765 43210" and "9876543210" are the same number.
const phoneKey = (phone) => String(phone || "").replace(/\D/g, "").slice(-10);
const cleanEmail = (email) => String(email || "").trim().toLowerCase();

async function findByNumber(number) {
    const clean = String(number || "").trim();
    if (!clean) return null;
    const [row] = await query("SELECT * FROM registrations WHERE lower(registration_number) = lower($1)", [clean]);
    return row || null;
}

// Is this Gmail ID or mobile number already registered (under any registration number, or under `exceptId`'s own)?
// Returns { field: "email" | "phone", row } or null. Both are reported by the first match, mobile number first.
async function findByContact({ email, phone, exceptId = null }) {
    const key = phoneKey(phone);
    if (key.length === 10) {
        const [row] = await query(
            `SELECT * FROM registrations WHERE right(regexp_replace(coalesce(phone, ''), '\\D', '', 'g'), 10) = $1 AND ($2::int IS NULL OR id <> $2) ORDER BY id LIMIT 1`,
            [key, exceptId]
        );
        if (row) return { field: "phone", row };
    }
    const mail = cleanEmail(email);
    if (mail) {
        const [row] = await query("SELECT * FROM registrations WHERE lower(email) = $1 AND ($2::int IS NULL OR id <> $2) ORDER BY id LIMIT 1", [mail, exceptId]);
        if (row) return { field: "email", row };
    }
    return null;
}

const ALREADY_REGISTERED_CODE = "ALREADY_REGISTERED";
function alreadyRegisteredError(match) {
    const what = match.field === "phone" ? "mobile number" : "Gmail ID";
    return new ApiError(
        409,
        `This ${what} is already registered. Enter your registration number to continue. If you have forgotten it, use "Email me my registration number" and it will be sent to your registered Gmail ID.`,
        ALREADY_REGISTERED_CODE
    );
}

// Creates the permanent record. A concurrent insert of the same number (unique index) is reported as a clean 409.
async function createRegistration({ registrationNumber, fullName, email, phone, dob, gender, address, centreId, issuedBy }) {
    try {
        const [row] = await query(
            `INSERT INTO registrations (registration_number, full_name, email, phone, dob, gender, address, centre_id, number_issued_by)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
            [registrationNumber, fullName, cleanEmail(email), String(phone).trim(), dob || null, gender || null, address || null, centreId || null, issuedBy]
        );
        return row;
    } catch (error) {
        if (error.code === "23505") throw new ApiError(409, "This registration number is already saved. Please try again.", "REGISTRATION_NUMBER_TAKEN");
        throw error;
    }
}

// Emails the registration number and remembers whether it went out (shown in Reports > Registration).
async function emailRegistrationNumber(registration, { examName, applicationId } = {}) {
    try {
        await sendRegistrationNumberEmail({
            to: registration.email, fullName: registration.full_name, registrationNumber: registration.registration_number,
            examName: examName || null, applicationId: applicationId || null,
        });
        await query("UPDATE registrations SET email_sent_at = now(), email_error = NULL WHERE id = $1", [registration.id]);
        return { sent: true };
    } catch (error) {
        console.error("Registration number email failed:", error.message);
        await query("UPDATE registrations SET email_error = $2 WHERE id = $1", [registration.id, String(error.message).slice(0, 300)]).catch(() => {});
        return { sent: false, error: error.message };
    }
}

// An application of a registered candidate for one registered exam (a `students` row, pending verification).
// Used by the public registration form and by Reports > Registration > Link to exam.
//   files = the uploaded { photo, signature } of the form (public form only); otherwise the candidate's earlier
//   photo and signature are copied from their latest application.
async function applyToExam({ registration, regExam, centreId, enteredRoll, saveUploads, notifyText }) {
    // (An exam whose form has no registration number passes an empty one: only the Gmail ID is checked then.)
    const regNo = String(registration.registration_number || "").trim() || null;
    const [sameNo] = regNo ? await query(
        "SELECT id FROM students WHERE lower(registration_number) = lower($1) AND registered_exam_id = $2",
        [regNo, regExam.id]
    ) : [];
    if (sameNo) throw new ApiError(409, "This registration number has already applied for this exam.", "ALREADY_APPLIED");
    const [sameMail] = await query("SELECT id FROM students WHERE lower(email) = lower($1) AND registered_exam_id = $2", [registration.email, regExam.id]);
    if (sameMail) throw new ApiError(409, "This Gmail ID has already applied for this exam.", "ALREADY_APPLIED");
    if (regExam.roll_number_field && !String(enteredRoll || "").trim()) throw new ApiError(400, "Roll number is required.");
    const [centre] = await query("SELECT id FROM centres WHERE id = $1 AND status = 'active'", [centreId]);
    if (!centre) throw new ApiError(400, "Please select an active exam centre.");
    if (!registration.dob) throw new ApiError(400, "This candidate has no date of birth saved, so an exam password cannot be made.");

    const applicationId = await nextApplicationId();
    const passwordHash = await bcrypt.hash(formatDobPassword(registration.dob), 10);
    const roll = regExam.roll_number_field ? String(enteredRoll || "").trim().slice(0, 40) : null;
    const [student] = await query(
        `INSERT INTO students (roll_number, full_name, email, phone, dob, gender, address, centre_id, photo_url, signature_url, password_hash, status, registered_exam_id, application_id, registration_number, entered_roll_number)
         VALUES (NULL, $1, $2, $3, $4, $5, $6, $7, NULL, NULL, $8, 'pending', $9, $10, $11, $12)
         RETURNING id, full_name, email, status, created_at, application_id`,
        [registration.full_name, registration.email, registration.phone, registration.dob, registration.gender, registration.address, centre.id, passwordHash, regExam.id, applicationId, regNo, roll]
    );
    if (saveUploads) await saveUploads(student.id);
    // Keep the photo / signature saved with the candidate's earlier application unless new ones were uploaded.
    const [earlier] = regNo ? await query("SELECT id FROM students WHERE lower(registration_number) = lower($1) AND id <> $2 ORDER BY id DESC LIMIT 1", [regNo, student.id]) : [];
    if (earlier) await copyStudentFiles(earlier.id, student.id);

    notify({
        type: "registration", title: "New registration", message: notifyText || `${registration.full_name} applied for ${regExam.name}`,
        studentId: student.id, studentName: registration.full_name,
    });
    autoAssignSlots(regExam.id).catch((error) => console.error("Auto batch allocation failed:", error.message));
    return student;
}

module.exports = { phoneKey, cleanEmail, findByNumber, findByContact, alreadyRegisteredError, createRegistration, emailRegistrationNumber, applyToExam, ALREADY_REGISTERED_CODE };
