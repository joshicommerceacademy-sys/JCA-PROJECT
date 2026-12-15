const fs = require("fs");
const path = require("path");
const PDFDocument = require("pdfkit");
const { fmtDateTime } = require("./dateFormat");

const DEFAULT_LOGO = path.join(__dirname, "..", "assets", "jca-logo.png");

// One PDF listing every candidate passed in (whatever filters the admin had applied on the
// Results page), each row showing their marks and whether they passed or failed - so the whole
// batch can be reviewed or filed without opening each candidate's own result PDF.
async function buildAllCandidatesResultPdf(results, { title } = {}) {
    return new Promise((resolve, reject) => {
        const doc = new PDFDocument({ size: "A4", margin: 40, layout: "landscape" });
        const buffers = [];
        doc.on("data", (chunk) => buffers.push(chunk));
        doc.on("end", () => resolve(Buffer.concat(buffers)));
        doc.on("error", reject);

        const pageWidth = doc.page.width;

        function drawHeader() {
            if (fs.existsSync(DEFAULT_LOGO)) {
                try { doc.image(DEFAULT_LOGO, 40, 30, { fit: [50, 36] }); } catch (_e) { /* unreadable image */ }
            }
            doc.fillColor("#000000").fontSize(16).font("Helvetica-Bold")
                .text("Joshi's Commerce Academy", 100, 34, { width: pageWidth - 180, align: "center", lineBreak: false });
            doc.fontSize(11).font("Helvetica").fillColor("#555555")
                .text(title || "Results - All Candidates", 100, 54, { width: pageWidth - 180, align: "center", lineBreak: false });
            doc.fillColor("#000000");
            doc.moveTo(40, 76).lineTo(pageWidth - 40, 76).stroke("#cccccc");
        }

        const columns = [
            { key: "sr", label: "Sr.", width: 32, align: "left" },
            { key: "roll_number", label: "Roll No.", width: 70, align: "left" },
            { key: "student_name", label: "Student Name", width: 160, align: "left" },
            { key: "exam_name", label: "Exam", width: 140, align: "left" },
            { key: "centre_name", label: "Centre", width: 110, align: "left" },
            { key: "marks", label: "Marks Obtained", width: 90, align: "right" },
            { key: "total_marks", label: "Total Marks", width: 80, align: "right" },
            { key: "percentage", label: "Percentage", width: 70, align: "right" },
            { key: "status", label: "Result", width: 70, align: "center" },
        ];
        const tableWidth = columns.reduce((s, c) => s + c.width, 0);
        const tableX = 40 + (pageWidth - 80 - tableWidth) / 2;

        function drawTableHeader(y) {
            doc.fontSize(9).font("Helvetica-Bold");
            let x = tableX;
            doc.rect(tableX, y, tableWidth, 20).fill("#f3f4f6");
            doc.fillColor("#000000");
            for (const col of columns) {
                doc.text(col.label, x + 4, y + 6, { width: col.width - 8, align: col.align, lineBreak: false });
                x += col.width;
            }
            doc.moveTo(tableX, y + 20).lineTo(tableX + tableWidth, y + 20).stroke("#999999");
            return y + 20;
        }

        let passCount = 0;
        let failCount = 0;

        drawHeader();
        let y = drawTableHeader(96);
        const rowHeight = 18;
        const bottomLimit = doc.page.height - 50;

        results.forEach((r, i) => {
            if (y + rowHeight > bottomLimit) {
                doc.addPage({ size: "A4", margin: 40, layout: "landscape" });
                drawHeader();
                y = drawTableHeader(96);
            }
            const passed = r.result_status === "passed";
            if (passed) passCount += 1; else if (r.result_status === "failed") failCount += 1;

            if (i % 2 === 1) {
                doc.rect(tableX, y, tableWidth, rowHeight).fill("#fafafa");
                doc.fillColor("#000000");
            }

            const row = {
                sr: String(i + 1),
                roll_number: r.roll_number || "—",
                student_name: r.student_name || "—",
                exam_name: r.exam_name || "—",
                centre_name: r.centre_name || "—",
                marks: r.marks_obtained != null ? String(r.marks_obtained) : "—",
                total_marks: r.total_marks != null ? String(r.total_marks) : "—",
                percentage: r.percentage != null ? `${r.percentage}%` : "—",
                status: r.result_status ? (passed ? "Pass" : "Fail") : "—",
            };

            doc.fontSize(9).font("Helvetica");
            let x = tableX;
            for (const col of columns) {
                if (col.key === "status") {
                    doc.font("Helvetica-Bold").fillColor(passed ? "#15803d" : r.result_status === "failed" ? "#b91c1c" : "#555555");
                } else {
                    doc.font("Helvetica").fillColor("#000000");
                }
                doc.text(row[col.key], x + 4, y + 5, { width: col.width - 8, align: col.align, lineBreak: false, ellipsis: true });
                x += col.width;
            }
            doc.fillColor("#000000");
            y += rowHeight;
        });

        doc.moveTo(tableX, y).lineTo(tableX + tableWidth, y).stroke("#999999");
        y += 14;
        doc.fontSize(10).font("Helvetica-Bold").text(
            `Total Candidates: ${results.length}   |   Passed: ${passCount}   |   Failed: ${failCount}`,
            tableX, y, { width: tableWidth, align: "left" }
        );

        doc.fontSize(8).font("Helvetica").fillColor("#777777").text(
            `Generated on ${fmtDateTime(new Date())} - Joshi's Commerce Academy`,
            40, doc.page.height - 36, { width: pageWidth - 80, align: "center" }
        );

        doc.end();
    });
}

module.exports = { buildAllCandidatesResultPdf };
