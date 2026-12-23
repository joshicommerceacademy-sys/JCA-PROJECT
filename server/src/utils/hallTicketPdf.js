const fs = require("fs");

// Centre Information (heading, name and address) is drawn at 150% of the normal size.
const CENTRE_INFO_SCALE = 1.5;
// Fixed size (not tied to the instructions): the name and address stay 13.5 pt however much the other text shrinks to fit.
const CENTRE_TEXT_SIZE = 9 * CENTRE_INFO_SCALE;
const path = require("path");
const PDFDocument = require("pdfkit");
const QRCode = require("qrcode");
const { formatDobPassword } = require("./idGenerators");
const { studentLoginLink } = require("./links");
const { loadImageBuffer } = require("./studentFiles");
const { fmtDate } = require("./dateFormat");

const LOGO_PATH = path.join(__dirname, "..", "assets", "jca-logo.png");

function resolveUploadPath(url) {
    if (!url) return null;
    const filePath = path.join(__dirname, "..", "..", url.replace(/^\//, ""));
    return fs.existsSync(filePath) ? filePath : null;
}

function addMinutes(timeStr, minutes) {
    const [h, m] = timeStr.split(":").map(Number);
    const total = h * 60 + m + minutes;
    const endH = Math.floor((total % (24 * 60)) / 60);
    const endM = total % 60;
    return `${String(endH).padStart(2, "0")}:${String(endM).padStart(2, "0")}`;
}

const TICKET_INSTRUCTIONS = [
    "Carry this hall ticket along with a valid original photo ID to the examination centre.",
    "Report to the centre at least 30 minutes before the reporting time printed above.",
    "Occupy only the seat number allotted to you.",
    "Mobile phones and electronic devices are not allowed inside the examination hall.",
    "This is a computer-generated document; the candidate signature must be signed in person at the centre.",
];

function loginSteps(link) {
    return [
        `Go to the student login page: ${link}`,
        "On the \"Select Exam\" screen, choose your exam from the list — the exam password fills in automatically.",
        "On the next screen, select your Roll Number and enter your exam login password (printed at the bottom of this hall ticket, or given to you by the centre), then click Login.",
        "Wait for the scheduled exam time, read the on-screen instructions, and click Start Exam.",
    ];
}

async function buildHallTicketPdf(ticket) {
    const password = formatDobPassword(ticket.dob);
    const qrPayload = JSON.stringify({
        hallTicket: ticket.hall_ticket_number,
        roll: ticket.roll_number,
        examId: ticket.exam_id,
    });
    const qrDataUrl = await QRCode.toDataURL(qrPayload, { margin: 0, width: 300 });
    const qrImage = Buffer.from(qrDataUrl.split(",")[1], "base64");
    // The logo chosen for this exam is the only logo on the hall ticket (header + faint background copy);
    // the academy logo is used only when the exam has no logo of its own.
    let logoBuffer = null;
    try { logoBuffer = await loadImageBuffer(ticket.exam_logo_url); } catch (_e) { /* use the default */ }
    if (!logoBuffer && fs.existsSync(LOGO_PATH)) logoBuffer = fs.readFileSync(LOGO_PATH);
    const photoBuffer = await loadImageBuffer(ticket.photo_url);
    const signatureBuffer = await loadImageBuffer(ticket.signature_url);

    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({
            size: "A4",
            margin: 40,
            userPassword: password,
            ownerPassword: password,
            permissions: { printing: "highResolution", modifying: false, copying: false, annotating: false },
        });

        const buffers = [];
        doc.on("data", (chunk) => buffers.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", reject);

        // Faint exam-logo watermark behind all content (drawn first so everything sits on top).
        if (logoBuffer) {
            try {
                const wmSize = doc.page.width - 140;
                doc.save();
                doc.opacity(0.07);
                doc.image(logoBuffer, 70, (doc.page.height - wmSize) / 2, { fit: [wmSize, wmSize], align: "center", valign: "center" });
                doc.restore();
            } catch (_e) { doc.restore(); }
        }

        doc.rect(40, 40, doc.page.width - 80, doc.page.height - 80).stroke("#cccccc");

        // The same exam logo, top-left of the header.
        if (logoBuffer) {
            try { doc.image(logoBuffer, 60, 56, { fit: [80, 56], align: "center", valign: "center" }); } catch (_e) { /* unreadable image */ }
        }

        // Header: academy name, the registered exam name, then the document title (kept clear of the logo on the left).
        const headX = 150, headW = doc.page.width - 210;
        doc.fillColor("#000000").fontSize(18).font("Helvetica-Bold").text("Joshi's Commerce Academy", headX, 60, { width: headW, align: "center", lineBreak: false });
        doc.fontSize(13).font("Helvetica-Bold").fillColor("#1a1a1a").text(String(ticket.registered_exam_name || ticket.exam_name || ""), headX, 84, { width: headW, align: "center", lineBreak: false, ellipsis: true });
        doc.fontSize(11).font("Helvetica").fillColor("#555555").text("Examination Hall Ticket", headX, 102, { width: headW, align: "center", lineBreak: false });
        doc.fillColor("#000000");
        doc.moveTo(60, 120).lineTo(doc.page.width - 60, 120).stroke("#cccccc");

        const labelX = 70;
        const valueX = 190;
        let y = 145;
        const rowGap = 20;

        const endTime = addMinutes(ticket.start_time, ticket.duration_minutes);
        // Exam date & time come first, then who the ticket is for. Centre name/address are shown
        // as their own block just above "Instructions" (see below), not mixed in here.
        const rows = [
            ["Exam Date", fmtDate(ticket.exam_date)],
            ["Time", `${ticket.start_time.slice(0, 5)} – ${endTime} (${ticket.duration_minutes} min)`],
            ["Student Name", ticket.student_name],
            ["Roll Number", ticket.roll_number],
            ["Standard", ticket.standard_name || "—"],
            ["Exam", ticket.exam_name],
            ["Hall Ticket No.", ticket.hall_ticket_number],
        ];

        // The photo box starts at x = page width - 190 (405): keep every value left of it.
        const valueWidth = doc.page.width - 190 - 14 - valueX;
        doc.fontSize(11);
        for (const [label, value] of rows) {
            // City's value (city + full address) can run to multiple lines, unlike every other
            // row here — advance by the value's actual rendered height (never less than the
            // usual rowGap) so a long value never overlaps the row below it.
            const valueHeight = doc.heightOfString(String(value), { width: valueWidth });
            doc.font("Helvetica-Bold").text(label, labelX, y, { width: valueX - labelX - 6 });
            doc.font("Helvetica").text(String(value), valueX, y, { width: valueWidth });
            y += Math.max(rowGap, valueHeight + 6);
        }

        y += 4;
        const warningWidth = doc.page.width - 190 - labelX - 20;
        const warningText =
            "IMPORTANT: Verify that the Exam Centre and City above are correct before you travel. " +
            "Contact Joshi's Commerce Academy immediately if this hall ticket shows the wrong centre.";
        doc.fontSize(9).font("Helvetica-Bold").fillColor("#b91c1c").text(warningText, labelX, y, { width: warningWidth });
        y += doc.heightOfString(warningText, { width: warningWidth }) + 6;
        doc.fillColor("#000000");

        const photoBoxX = doc.page.width - 190;
        const photoBoxY = 145;
        const photoSize = 110;
        const photoPath = photoBuffer;
        // Only draw the box (border + image) when a photo actually exists. When it doesn't, nothing
        // is drawn here at all - no empty "No Photo" placeholder box.
        if (photoPath) {
            doc.rect(photoBoxX, photoBoxY, photoSize, photoSize).stroke("#999999");
            doc.image(photoPath, photoBoxX + 2, photoBoxY + 2, { width: photoSize - 4, height: photoSize - 4 });
        }

        const sigBoxX = photoBoxX;
        const sigBoxY = photoBoxY + photoSize + 8;
        const sigWidth = photoSize;
        const sigHeight = 55;
        const signaturePath = signatureBuffer;
        // Same rule for the signature: only drawn (box + image) when a signature exists.
        if (signaturePath) {
            doc.rect(sigBoxX, sigBoxY, sigWidth, sigHeight).stroke("#999999");
            doc.image(signaturePath, sigBoxX + 2, sigBoxY + 2, { fit: [sigWidth - 4, sigHeight - 4], align: "center", valign: "center" });
        }

        const qrSize = 90;
        const qrX = photoBoxX + (photoSize - qrSize) / 2;
        const qrY = sigBoxY + sigHeight + 8;
        doc.image(qrImage, qrX, qrY, { width: qrSize, height: qrSize });
        doc.fontSize(8).fillColor("#999999").text("Scan for check-in", qrX - 15, qrY + qrSize + 4, {
            width: qrSize + 30,
            align: "center",
        });
        doc.fillColor("#000000");

        // Never start the lower part beside the photo / signature / QR column.
        y = Math.max(y + 10, qrY + qrSize + 16);

        const textW = doc.page.width - 140;
        const loginLink = studentLoginLink(ticket.exam_id);
        const instructionLines = TICKET_INSTRUCTIONS.map((t) => `•  ${t}`);
        const stepLines = loginSteps(loginLink).map((t, i) => `${i + 1}.  ${t}`);
        const signatureLineY = doc.page.height - 130;
        const centreName = ticket.centre_name || "—";
        const centreAddress = ticket.centre_city ? `${ticket.centre_city}, ${ticket.centre_address || ""}`.replace(/,\s*$/, "") : (ticket.centre_address || "—");
        // The Centre Information block is fixed (large). The instructions and login steps take the largest text size
        // (9 pt down to 6.5 pt) for which everything - measured exactly as it is drawn below - still fits above the
        // signature lines.
        doc.fontSize(CENTRE_TEXT_SIZE).font("Helvetica-Bold");
        const centreNameH = doc.heightOfString(centreName, { width: textW });
        doc.font("Helvetica");
        const centreHeight = 14 + (11 * CENTRE_INFO_SCALE + 6) + centreNameH + 2 + doc.heightOfString(centreAddress, { width: textW }) + 10;
        const heightAt = (size) => {
            doc.fontSize(size).font("Helvetica");
            const sum = (lines) => lines.reduce((t, line) => t + doc.heightOfString(line, { width: textW }) + 3, 0);
            return centreHeight + (14 + 18 + sum(instructionLines)) + 10 + (14 + 18 + sum(stepLines));
        };
        let bodySize = 9;
        while (bodySize > 6.5 && y + heightAt(bodySize) > signatureLineY - 8) bodySize -= 0.5;

        // Centre Information: its own block, right above Instructions - centre name, then the
        // address on the line below it.
        doc.moveTo(60, y).lineTo(doc.page.width - 60, y).stroke("#cccccc");
        y += 14;
        doc.fontSize(11 * CENTRE_INFO_SCALE).font("Helvetica-Bold").fillColor("#000000").text("Centre Information", labelX, y);
        y += 11 * CENTRE_INFO_SCALE + 6;
        // The centre name and address are printed 50% larger than the instructions so the candidate can read where to go.
        doc.fontSize(CENTRE_TEXT_SIZE).font("Helvetica-Bold").text(centreName, labelX, y, { width: textW });
        y += doc.heightOfString(centreName, { width: textW }) + 2;
        doc.fontSize(CENTRE_TEXT_SIZE).font("Helvetica").fillColor("#333333").text(centreAddress, labelX, y, { width: textW });
        y += doc.heightOfString(centreAddress, { width: textW }) + 10;
        doc.fillColor("#000000");

        doc.moveTo(60, y).lineTo(doc.page.width - 60, y).stroke("#cccccc");
        y += 14;
        doc.fontSize(11).font("Helvetica-Bold").text("Instructions", labelX, y);
        y += 18;
        doc.fontSize(bodySize).font("Helvetica");
        for (const line of instructionLines) {
            doc.text(line, labelX, y, { width: textW });
            y += doc.heightOfString(line, { width: textW }) + 3;
        }

        y += 10;
        doc.moveTo(60, y).lineTo(doc.page.width - 60, y).stroke("#cccccc");
        y += 14;
        doc.fontSize(11).font("Helvetica-Bold").text("How to Login for the Exam", labelX, y);
        y += 18;
        doc.fontSize(bodySize).font("Helvetica");
        for (const line of stepLines) {
            doc.text(line, labelX, y, { width: textW });
            y += doc.heightOfString(line, { width: textW }) + 3;
        }

        const signatureY = signatureLineY;
        const signatureWidth = 200;
        doc.moveTo(labelX, signatureY).lineTo(labelX + signatureWidth, signatureY).stroke("#000000");
        doc.fontSize(9).fillColor("#555555").text("Candidate Signature", labelX, signatureY + 4);

        const invigilatorX = doc.page.width - 60 - signatureWidth;
        doc.moveTo(invigilatorX, signatureY).lineTo(invigilatorX + signatureWidth, signatureY).stroke("#000000");
        doc.fontSize(9).fillColor("#555555").text("Invigilator Signature", invigilatorX, signatureY + 4);
        doc.fillColor("#000000");

        // Exam login password: printed for "system" and "date of birth" modes (not for an admin-created one).
        const mode = ticket.password_mode || "dob";
        if (mode === "system" || mode === "dob") {
            // A password the admin set by hand (stored on the ticket) wins over the date of birth.
            const examPassword = mode === "system" ? ticket.exam_password : ticket.exam_password || formatDobPassword(ticket.dob);
            if (examPassword) {
                doc.fontSize(11).font("Helvetica-Bold").fillColor("#000000").text(
                    `Exam Login Password: ${examPassword}`,
                    labelX, doc.page.height - 112, { width: doc.page.width - 120, align: "center" }
                );
            }
        }

        if (mode === "roll") {
            doc.fontSize(11).font("Helvetica-Bold").fillColor("#000000").text(
                "Exam Login Password: Your Roll Number",
                labelX, doc.page.height - 112, { width: doc.page.width - 120, align: "center" }
            );
        }

        const footerY = doc.page.height - 90;
        doc.moveTo(60, footerY).lineTo(doc.page.width - 60, footerY).stroke("#cccccc");
        doc.fontSize(8).fillColor("#555555").text(
            "The attached PDF is password-protected with your date of birth (DDMMYYYY).  © Joshi's Commerce Academy",
            60,
            footerY + 10,
            { width: doc.page.width - 120, align: "center" }
        );

        doc.end();
    });
}

module.exports = { buildHallTicketPdf };
