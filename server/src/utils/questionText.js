// A question may contain a table written as lines like  | Item | Qty |  with a  |---|---|  separator line.
// The exam page draws it as a real table; PDFs get this plain-text version: one line per row, cells joined with " | ".
function plainQuestionText(text) {
    return String(text || "")
        .split(/\r?\n/)
        .filter((line) => !/^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line) || !line.includes("|"))
        .map((line) => (/^\s*\|.*\|\s*$/.test(line) ? line.trim().slice(1, -1).split("|").map((c) => c.trim()).join("  |  ") : line))
        .join("\n");
}

module.exports = { plainQuestionText };
