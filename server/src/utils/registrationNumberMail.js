const { sendMail } = require("./mailer");

const esc = (v) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Sent once, to a NEW candidate (a registration number nobody has used before), right after they register.
// It tells them the registration number that is now saved for them for every exam they apply for in future.
async function sendRegistrationNumberEmail({ to, fullName, registrationNumber, examName, applicationId }) {
    const html = `
        <div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:auto;color:#222">
            <h2 style="margin:0 0 12px">Joshi's Commerce Academy</h2>
            <p>Dear ${esc(fullName)},</p>
            <p>${examName ? `Thank you for registering for <strong>${esc(examName)}</strong>.` : "Here is your registration number."}</p>
            <p>Your registration number is:</p>
            <p style="font-size:24px;font-weight:bold;letter-spacing:1px;margin:8px 0;padding:10px 14px;background:#f4f4f5;border-radius:8px;display:inline-block">${esc(registrationNumber)}</p>
            <p>It is saved for you permanently together with your name, mobile number, Gmail ID and date of birth. Use the same registration number whenever you apply for another exam and your details will be filled in for you.</p>
            ${applicationId ? `<p>Your application ID for this exam is <strong>${esc(applicationId)}</strong>. You can use it to track your application.</p>` : ""}
            ${examName ? `<p style="color:#666;font-size:13px">Your hall ticket will be emailed once the academy has verified your registration.</p>` : ""}
        </div>`;
    await sendMail({ to, subject: examName ? `Your registration number - ${examName}` : "Your registration number", html, type: "registration_number" });
}

module.exports = { sendRegistrationNumberEmail };
