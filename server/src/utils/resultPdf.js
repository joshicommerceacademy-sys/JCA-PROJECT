const { parseQuestionBlocks } = require("./questionText");
const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const { loadImageBuffer } = require("./studentFiles");
const { fmtDateTime } = require("./dateFormat");

function resolvePhotoPath(photoUrl) {
    if (!photoUrl) return null;
    const filePath = path.join(__dirname, "..", "..", photoUrl.replace(/^\//, ""));
    return fs.existsSync(filePath) ? filePath : null;
}

const DEFAULT_LOGO = path.join(__dirname, "..", "assets", "jca-logo.png");

// Exam logo (falls back to the academy logo) used as a faint background watermark.
async function loadWatermark(result) {
    try {
        const buf = await loadImageBuffer(result.exam_logo_url);
        if (buf) return buf;
    } catch (_e) { /* fall through to default */ }
    return fs.existsSync(DEFAULT_LOGO) ? fs.readFileSync(DEFAULT_LOGO) : null;
}

function drawWatermark(doc, logo) {
    const { width, height } = doc.page;
    doc.save();
    try {
        if (logo) {
            const size = 300;
            doc.opacity(0.08);
            doc.image(logo, (width - size) / 2, (height - size) / 2 - 40, { fit: [size, size], align: "center", valign: "center" });
        }
        doc.opacity(0.1).fillColor("#000000").font("Helvetica-Bold").fontSize(14)
            .text("© Joshi's Commerce Academy - Copyright Protected", 0, height / 2 + 140, { width, align: "center", lineBreak: false });
    } catch (_e) { /* an unsupported logo format must not break the PDF */ }
    doc.restore();
}

// ---- Answer Sheet drawing helpers ---------------------------------------------------------------------------------
// Marathi / Hindi need a font that has the Devanagari letters (Helvetica has none): Noto Sans Devanagari (SIL OFL), which
// also contains the Latin letters, digits and signs, is used for any text that contains Devanagari. English text keeps
// Helvetica. Tables are drawn as real tables and pictures (graphs, pie charts, diagrams) as pictures.
const FONT_DIR = path.join(__dirname, "..", "assets", "fonts");
const DEVA_REGULAR = path.join(FONT_DIR, "NotoSansDevanagari-Regular.ttf");
const DEVA_BOLD = path.join(FONT_DIR, "NotoSansDevanagari-Bold.ttf");
const HAS_DEVA_FONT = fs.existsSync(DEVA_REGULAR) && fs.existsSync(DEVA_BOLD);
const DEVANAGARI = /[\u0900-\u097F]/;
const fontFor = (text, bold) => (HAS_DEVA_FONT && DEVANAGARI.test(text) ? (bold ? "Deva-Bold" : "Deva") : (bold ? "Helvetica-Bold" : "Helvetica"));

async function loadQuestionImage(src) {
    try {
        const buffer = await loadImageBuffer(src);   // data: URI, stored file or /api/files path
        return buffer && buffer.length ? buffer : null;
    } catch (_e) { return null; }
}

// Splits every question into blocks and loads the pictures up front (loading is asynchronous, drawing is not).
async function prepareQuestion(answer) {
    const blocks = parseQuestionBlocks(answer.question_text);
    for (const block of blocks) {
        if (block.kind === "image") block.buffer = await loadQuestionImage(block.src);
    }
    return blocks;
}

const TABLE_FONT_SIZE = 8.5;
const TABLE_PAD = 4;
function layoutTable(doc, rows, maxWidth) {
    const cols = Math.max(...rows.map((r) => r.length));
    const natural = Array.from({ length: cols }, (_, c) => {
        let w = 0;
        rows.forEach((r, ri) => {
            const cell = String(r[c] ?? "");
            doc.font(fontFor(cell, ri === 0)).fontSize(TABLE_FONT_SIZE);
            w = Math.max(w, doc.widthOfString(cell));
        });
        return w + 2 * TABLE_PAD + 2;
    });
    const total = natural.reduce((a, b) => a + b, 0);
    const widths = total > maxWidth ? natural.map((w) => Math.max(28, (w * maxWidth) / total)) : natural;
    const heights = rows.map((r, ri) => {
        let h = 0;
        for (let c = 0; c < cols; c++) {
            const cell = String(r[c] ?? "");
            doc.font(fontFor(cell, ri === 0)).fontSize(TABLE_FONT_SIZE);
            h = Math.max(h, doc.heightOfString(cell, { width: widths[c] - 2 * TABLE_PAD }));
        }
        return h + 2 * TABLE_PAD;
    });
    return { widths, heights, total: heights.reduce((a, b) => a + b, 0) };
}

function drawTableRow(doc, row, ri, x, y, widths, height, header) {
    let cx = x;
    widths.forEach((w, c) => {
        const cell = String(row[c] ?? "");
        if (header) doc.save().rect(cx, y, w, height).fill("#e8ecf3").restore();
        doc.rect(cx, y, w, height).lineWidth(0.5).stroke("#666666");
        doc.fillColor("#000000").font(fontFor(cell, header)).fontSize(TABLE_FONT_SIZE).text(cell, cx + TABLE_PAD, y + TABLE_PAD, { width: w - 2 * TABLE_PAD });
        cx += w;
    });
}

function imageSize(doc, buffer, maxWidth, maxHeight) {
    try {
        const img = doc.openImage(buffer);
        const scale = Math.min(maxWidth / img.width, maxHeight / img.height, 1);
        return { width: img.width * scale, height: img.height * scale };
    } catch (_e) { return null; }   // an unsupported picture format must not break the PDF
}

async function buildResultPdf(result, answers = [], options = {}) {
    const photoBuffer = await loadImageBuffer(result.photo_url);
    const watermark = await loadWatermark(result);
    const preparedQuestions = await Promise.all(answers.map(prepareQuestion));
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: "A4", margin: 40 });
        if (HAS_DEVA_FONT) { doc.registerFont("Deva", DEVA_REGULAR); doc.registerFont("Deva-Bold", DEVA_BOLD); }

        const buffers = [];
        doc.on("data", (chunk) => buffers.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", reject);
        doc.on("pageAdded", () => drawWatermark(doc, watermark));
        drawWatermark(doc, watermark);

        doc.rect(40, 40, doc.page.width - 80, doc.page.height - 80).stroke("#cccccc");

        doc.fontSize(18).font("Helvetica-Bold").text("Joshi's Commerce Academy", 0, 70, { align: "center" });
        doc.fontSize(13).font("Helvetica").fillColor("#555555").text("Examination Result", { align: "center" });
        doc.fillColor("#000000");
        doc.moveTo(60, 120).lineTo(doc.page.width - 60, 120).stroke("#cccccc");

        const labelX = 70;
        const valueX = 220;
        let y = 145;
        const rowGap = 22;

        const rows = [
            ["Student Name", result.student_name],
            ["Roll Number", result.roll_number],
            ["Standard", result.standard_name || "—"],
            ["Centre", result.centre_name || "—"],
            ["Exam", result.exam_name],
            ...(options.hideTimes ? [] : [["Submitted On", fmtDateTime(result.submitted_at)]]),
        ];

        doc.fontSize(11);
        for (const [label, value] of rows) {
            doc.font("Helvetica-Bold").text(label, labelX, y, { width: 140 });
            doc.font("Helvetica").text(String(value), valueX, y, { width: 220 });
            y += rowGap;
        }

        const photoBoxX = doc.page.width - 190;
        const photoBoxY = 145;
        const photoSize = 110;
        const photoPath = photoBuffer;
        doc.rect(photoBoxX, photoBoxY, photoSize, photoSize).stroke("#999999");
        if (photoPath) {
            doc.image(photoPath, photoBoxX + 2, photoBoxY + 2, { width: photoSize - 4, height: photoSize - 4 });
        } else {
            doc.fontSize(10).fillColor("#999999").text("No Photo", photoBoxX, photoBoxY + photoSize / 2 - 5, {
                width: photoSize,
                align: "center",
            });
            doc.fillColor("#000000");
        }

        y += 16;
        doc.moveTo(60, y).lineTo(doc.page.width - 60, y).stroke("#cccccc");
        y += 24;

        const boxWidth = 130;
        const boxGap = 16;
        const stats = [
            ["Correct", result.correct_count],
            ["Wrong", result.wrong_count],
            ["Unanswered", result.unanswered_count],
        ];
        stats.forEach(([label, value], i) => {
            const boxX = labelX + i * (boxWidth + boxGap);
            doc.rect(boxX, y, boxWidth, 60).stroke("#cccccc");
            doc.fontSize(18).font("Helvetica-Bold").text(String(value), boxX, y + 12, { width: boxWidth, align: "center" });
            doc.fontSize(9).font("Helvetica").fillColor("#555555").text(label, boxX, y + 38, { width: boxWidth, align: "center" });
            doc.fillColor("#000000");
        });
        y += 90;

        doc.fontSize(11);
        const summaryRows = [
            ["Marks Obtained", `${result.marks_obtained} / ${result.total_marks}`],
            ["Percentage", `${result.percentage}%`],
            ["Result", result.result_status === "passed" ? "PASSED" : "FAILED"],
        ];
        for (const [label, value] of summaryRows) {
            doc.font("Helvetica-Bold").text(label, labelX, y, { width: 160 });
            doc.font(label === "Result" ? "Helvetica-Bold" : "Helvetica")
                .fillColor(label === "Result" ? (result.result_status === "passed" ? "#15803d" : "#b91c1c") : "#000000")
                .text(String(value), valueX, y, { width: 220 });
            doc.fillColor("#000000");
            y += rowGap;
        }

        const footerY = doc.page.height - 90;
        doc.moveTo(60, footerY).lineTo(doc.page.width - 60, footerY).stroke("#cccccc");
        doc.fontSize(8).fillColor("#555555").text(
            "This is a computer-generated result document.",
            60,
            footerY + 10,
            { width: doc.page.width - 120, align: "center" }
        );
        doc.fillColor("#000000");

        if (answers.length) {
            const contentWidth = doc.page.width - 120;
            const pageBottom = doc.page.height - 100;
            const newAnswerPage = () => {
                doc.addPage();
                doc.rect(40, 40, doc.page.width - 80, doc.page.height - 80).stroke("#cccccc");
                return 60;
            };

            doc.addPage();
            doc.rect(40, 40, doc.page.width - 80, doc.page.height - 80).stroke("#cccccc");
            doc.fontSize(14).font("Helvetica-Bold").text("Answer Sheet", 60, 60);
            doc.fontSize(9).font("Helvetica").fillColor("#555555").text(
                `${result.student_name} (${result.roll_number}) — ${result.exam_name}`,
                60,
                80
            );
            doc.fillColor("#000000");

            let ay = 110;
            const maxImageWidth = Math.min(contentWidth * 0.8, 340);
            const maxImageHeight = 240;
            const usable = pageBottom - 60;
            answers.forEach((a, i) => {
                // ---- measure: every part of the question as a drawing step with its height
                const steps = [];
                const blocks = preparedQuestions[i];
                const number = `${i + 1}. `;
                let numbered = false;
                const addText = (text, bold, size, x, width, color) => {
                    doc.font(fontFor(text, bold)).fontSize(size);
                    steps.push({ type: "text", text, bold, size, x, width, color, h: doc.heightOfString(text, { width }) });
                };
                if (!blocks.length || blocks[0].kind !== "text") { addText(`${i + 1}.`, true, 10, 60, contentWidth, "#000000"); numbered = true; }
                blocks.forEach((block) => {
                    if (block.kind === "text") {
                        addText(numbered ? block.text : number + block.text, true, 10, 60, contentWidth, "#000000"); numbered = true;
                    } else if (block.kind === "table") {
                        const t = layoutTable(doc, block.rows, contentWidth - 12);
                        steps.push({ type: "table", rows: block.rows, ...t, h: t.total + 6 });
                    } else if (block.kind === "image") {
                        const size = block.buffer ? imageSize(doc, block.buffer, maxImageWidth, maxImageHeight) : null;
                        if (size) steps.push({ type: "image", buffer: block.buffer, ...size, h: size.height + 6 });
                        else addText("[Figure]", false, 9, 72, contentWidth - 12, "#555555");
                    }
                });
                [["A", a.option_a], ["B", a.option_b], ["C", a.option_c], ["D", a.option_d]].forEach(([key, text]) => {
                    const isCorrectOpt = a.correct_answer === key;
                    const isSelected = a.selected_option === key;
                    const tag = isCorrectOpt ? "[Correct] " : isSelected ? "[Your Answer] " : "";
                    addText(`${tag}${key}. ${text ?? ""}`, false, 9, 72, contentWidth - 12, isCorrectOpt ? "#15803d" : isSelected ? "#b91c1c" : "#000000");
                });
                const statusText = a.selected_option
                    ? a.is_correct
                        ? `Correct (+${a.marks_obtained} mark${Number(a.marks_obtained) === 1 ? "" : "s"})`
                        : `Wrong (${a.marks_obtained} / ${a.question_marks} marks)`
                    : `Not Answered (0 / ${a.question_marks} marks)`;
                doc.font("Helvetica").fontSize(8);
                steps.push({ type: "text", text: statusText, bold: false, size: 8, x: 60, width: contentWidth, color: "#555555", h: doc.heightOfString(statusText, { width: contentWidth }), plain: true });

                // ---- keep a question in one piece when it fits on a page, otherwise let it flow over pages
                const gaps = steps.map((s2) => (s2.type === "text" ? 3 : 0));
                const total = steps.reduce((sum, s2, k) => sum + s2.h + gaps[k], 0) + 14;
                if (total <= usable && ay + total > pageBottom) ay = newAnswerPage();

                steps.forEach((step, k) => {
                    if (step.type === "text") {
                        if (ay + step.h > pageBottom) ay = newAnswerPage();
                        doc.font(step.plain ? "Helvetica" : fontFor(step.text, step.bold)).fontSize(step.size).fillColor(step.color)
                            .text(step.text, step.x, ay, { width: step.width });
                        ay += step.h + gaps[k];
                    } else if (step.type === "image") {
                        if (ay + step.h > pageBottom) ay = newAnswerPage();
                        doc.image(step.buffer, 72, ay, { width: step.width, height: step.height });
                        ay += step.h;
                    } else {
                        step.rows.forEach((row, ri) => {
                            if (ay + step.heights[ri] > pageBottom) ay = newAnswerPage();
                            drawTableRow(doc, row, ri, 72, ay, step.widths, step.heights[ri], ri === 0 && step.rows.length > 1);
                            ay += step.heights[ri];
                        });
                        ay += 6;
                    }
                });
                doc.fillColor("#000000");
                ay += 14;
            });
        }

        doc.end();
    });
}

module.exports = { buildResultPdf };
