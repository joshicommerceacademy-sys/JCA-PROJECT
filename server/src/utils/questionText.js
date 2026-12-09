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

module.exports = { plainQuestionText };
