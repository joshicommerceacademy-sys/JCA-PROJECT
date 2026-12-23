// A question may contain a table written as lines like  | Item | Qty |  with a  |---|---|  separator line.
// The exam page draws it as a real table; PDFs get this plain-text version: one line per row, cells joined with " | ".
function plainQuestionText(text) {
    return String(text || "")
        .split(/\r?\n/)
        .map((line) => (/^\s*!\[[^\]]*\]\((data:image\/[a-z]+;base64,[A-Za-z0-9+/=]+|https?:[^)\s]+)\)\s*$/.test(line) ? "[Figure]" : line))
        .filter((line) => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) || !line.includes("|"))
        .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split("|").map((c) => c.trim()).join("  |  ") : line))
        .join("\n");
}

// Splits a question's stored text into blocks for drawing: plain text, real tables and pictures.
//   { kind: "text",  text }
//   { kind: "table", rows: [[cell, ...], ...] }      first row = header
//   { kind: "image", src }                           src = data: URI, /uploads path or http(s) URL
// A table kept flattened on one line ("Table: Sales South: Q1=1, Q2=2 | West: ...") is rebuilt into rows first.
const { expandInlineTable } = require("./pdfQuestionParser");
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
function parseQuestionBlocks(text) {
    const lines = String(text || "").split(/\r?\n/).flatMap((l) => expandInlineTable(l) || [l]);
    const blocks = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        const image = /^\s*!\[[^\]]*\]\(([^)\s]+)\)\s*$/.exec(line);
        if (image) { blocks.push({ kind: "image", src: image[1] }); i++; continue; }
        if (TABLE_ROW.test(line)) {
            const rows = [];
            while (i < lines.length && TABLE_ROW.test(lines[i])) {
                if (!(TABLE_SEPARATOR.test(lines[i]) && lines[i].includes("|"))) rows.push(lines[i].trim().slice(1, -1).split("|").map((c) => c.trim()));
                i++;
            }
            if (rows.length) blocks.push({ kind: "table", rows });
            continue;
        }
        const para = [];
        while (i < lines.length && !TABLE_ROW.test(lines[i]) && !/^\s*!\[[^\]]*\]\(/.test(lines[i])) { if (lines[i].trim()) para.push(lines[i]); i++; }
        if (para.length) blocks.push({ kind: "text", text: para.join("\n") });
    }
    return blocks;
}

module.exports = { plainQuestionText, parseQuestionBlocks };
