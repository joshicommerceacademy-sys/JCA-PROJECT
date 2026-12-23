// Reads multiple-choice questions out of a text-based PDF.
//
// Understands the usual layouts:
//   numbering   1.  1)  Q1.  Q.1  Q 1)  Question 1:
//   options     A) A. (A) a) (a)  - or (1) (2) (3) (4)  - one per line or all on one line
//   answers     "Ans: B"  "Answer - (c)"  "Correct Answer: D"  a ✓ / * after the right option,
//               or an "Answer Key" list at the end ("1-A 2-C 3-B", "1. B")
//   extras      "Explanation: ..." / "Solution: ..." after the answer
// Anything it cannot read with confidence is returned with an `issues` list so the admin can fix it in
// the preview before importing - nothing is saved here.

const { looksGarbled, fixDevanagari, normalizeMarathiMarkers, repairOcrLines, createOcr } = require("./devanagari");

const MAX_PAGES = 400;
// Pages whose Marathi text is broken in the PDF are read with OCR (slow): at most this many pages per import.
const OCR_MAX_PAGES = 80;

// ---- tables ---------------------------------------------------------------------------------------
// Rows whose pieces sit in separate columns (trial balance, balance sheet, ledger, data tables) are turned into
// "| a | b | c |" lines; the exam page draws those as a real table. Option lines ("A) x   B) y") and answer-key lines
// are never treated as tables.
const OPTION_CELL = /^\(?[A-Da-d1-4][.):]\)?\s/;
const KEY_CELL = /^\d{1,4}\s*[-–.):]?\s*\(?[A-Da-d]\)?$/;
const isNumeric = (s) => /^[\s(₹$€£\-–+.,\d)/%]+(?:Dr|Cr)?\.?$/i.test(s) && /\d/.test(s);
function tablesFromRows(rows) {
    const tabular = rows.map((r) => {
        if (r.cells.length < 2) return false;
        if (r.cells.filter((c) => OPTION_CELL.test(c.s)).length >= Math.ceil(r.cells.length / 2)) return false;
        if (r.cells.every((c) => KEY_CELL.test(c.s))) return false;
        return true;
    });
    const result = new Map();
    let i = 0;
    while (i < rows.length) {
        if (!tabular[i]) { i++; continue; }
        let j = i;
        // A single-cell row between two table rows (a heading inside the table, an empty-amount row) stays in the table.
        while (j + 1 < rows.length && (tabular[j + 1] || (rows[j + 1].cells.length === 1 && tabular[j + 2] && !/[?:]$/.test(rows[j + 1].text)))) j++;
        const run = rows.slice(i, j + 1);
        if (run.filter((r, k) => tabular[i + k]).length < 2) { i = j + 1; continue; }
        // Column anchors: the centres of the cells of the rows that have the most cells.
        const k = Math.max(...run.map((r) => r.cells.length));
        const full = run.filter((r) => r.cells.length === k);
        const anchors = Array.from({ length: k }, (_, c) => {
            const xs = full.map((r) => r.cells[c].x + r.cells[c].w / 2).sort((a, b) => a - b);
            return xs[Math.floor(xs.length / 2)];
        });
        const out = run.map((r) => {
            const cells = Array(k).fill("");
            let minCol = 0;
            for (const c of r.cells) {
                const cx = c.x + c.w / 2;
                let best = minCol;
                for (let a = minCol; a < k; a++) if (Math.abs(anchors[a] - cx) < Math.abs(anchors[best] - cx)) best = a;
                cells[best] = cells[best] ? `${cells[best]} ${c.s}` : c.s;
                minCol = best + 1 < k ? best + 1 : best;
            }
            return cells;
        });
        const esc = (c) => String(c).replace(/\|/g, "/");
        const lines = out.map((cells) => `| ${cells.map(esc).join(" | ")} |`);
        const header = !out[0].some((c) => isNumeric(c)) && out.length > 1;
        if (header) lines.splice(1, 0, `| ${out[0].map(() => "---").join(" | ")} |`);
        run.forEach((_r, idx) => result.set(i + idx, idx === 0 ? lines : null));
        i = j + 1;
    }
    return result;
}

// ---- pictures (graphs, charts, diagrams) ------------------------------------------------------------
const MAX_FIGURE_BYTES = 450 * 1024;
function crc32(buf) {
    let c, crc = 0xffffffff;
    for (let n = 0; n < buf.length; n++) {
        c = (crc ^ buf[n]) & 0xff;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        crc = (crc >>> 8) ^ c;
    }
    return (crc ^ 0xffffffff) >>> 0;
}
function encodePng(width, height, rgb) {
    const zlib = require("zlib");
    const raw = Buffer.alloc((width * 3 + 1) * height);
    for (let y = 0; y < height; y++) {
        raw[y * (width * 3 + 1)] = 0;
        rgb.copy ? rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3) : Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1);
    }
    const chunk = (type, data) => {
        const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
        const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
        const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
        return Buffer.concat([len, td, crc]);
    };
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 2;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
function toRgb(img) {
    const { width, height, data, kind } = img;
    if (!data || !width || !height) return null;
    const out = Buffer.alloc(width * height * 3);
    if (kind === 2 || data.length === width * height * 3) { Buffer.from(data.buffer, data.byteOffset, width * height * 3).copy(out); return out; }
    if (kind === 3 || data.length === width * height * 4) {
        for (let i = 0, o = 0; i < width * height; i++, o += 3) {
            const a = data[i * 4 + 3] / 255;   // transparent areas become white
            out[o] = Math.round(data[i * 4] * a + 255 * (1 - a)); out[o + 1] = Math.round(data[i * 4 + 1] * a + 255 * (1 - a)); out[o + 2] = Math.round(data[i * 4 + 2] * a + 255 * (1 - a));
        }
        return out;
    }
    if (kind === 1) {   // 1 bit per pixel
        const stride = Math.ceil(width / 8);
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
            const v = (data[y * stride + (x >> 3)] >> (7 - (x & 7))) & 1 ? 255 : 0;
            const o = (y * width + x) * 3; out[o] = out[o + 1] = out[o + 2] = v;
        }
        return out;
    }
    return null;
}
async function extractFigures(pdfjs, page) {
    const { OPS } = pdfjs;
    const ops = await page.getOperatorList();
    const stack = [];
    let ctm = [1, 0, 0, 1, 0, 0];
    const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3], m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
    const found = [];
    for (let i = 0; i < ops.fnArray.length; i++) {
        const fn = ops.fnArray[i], args = ops.argsArray[i];
        if (fn === OPS.save) stack.push(ctm.slice());
        else if (fn === OPS.restore) ctm = stack.pop() || [1, 0, 0, 1, 0, 0];
        else if (fn === OPS.transform) ctm = mul(ctm, args);
        else if (fn === OPS.paintImageXObject) found.push({ name: args[0], w: Math.abs(ctm[0]) || Math.abs(ctm[2]), h: Math.abs(ctm[3]) || Math.abs(ctm[1]), top: ctm[5] + Math.max(ctm[3], 0) });
    }
    const figs = [];
    for (const f of found) {
        // Tiny pictures are bullets / lines / logos, not figures.
        if (f.w < 60 || f.h < 40) continue;
        try {
            const img = await new Promise((resolve, reject) => {
                const t = setTimeout(() => reject(new Error("timeout")), 4000);
                page.objs.get(f.name, (o) => { clearTimeout(t); resolve(o); });
            });
            const rgb = img && toRgb(img);
            if (!rgb) { figs.push({ top: f.top, line: null }); continue; }
            const png = encodePng(img.width, img.height, rgb);
            figs.push({ top: f.top, line: png.length <= MAX_FIGURE_BYTES ? `![figure](data:image/png;base64,${png.toString("base64")})` : null });
        } catch (_e) { figs.push({ top: f.top, line: null }); }
    }
    return figs;
}

// A gap between two text pieces is a space when it is wider than ~30% of a letter. Devanagari glyphs are drawn one by one
// with small gaps inside a word, so for them a gap must be about a fifth of the font size to count as a space.
const DEV_RE = /[\u0900-\u097F]/;
function spaceGap(charW, item) {
    if (DEV_RE.test(item.s) && item.size) return Math.max(charW * 0.3, item.size * 0.2);
    return charW * 0.3;
}

// ---- 1. PDF -> text lines ---------------------------------------------------------------------
async function extractLines(buffer) {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await pdfjs.getDocument({
        data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false, disableFontFace: true, verbosity: 0,
    }).promise;
    if (doc.numPages > MAX_PAGES) throw Object.assign(new Error(`The PDF has ${doc.numPages} pages; the limit is ${MAX_PAGES}.`), { status: 400 });

    const pages = [];
    let figureCount = 0, figureSkipped = 0;
    // Marathi pages whose PDF text is broken are read with OCR. ocr: undefined = not needed yet, null = not available.
    let ocr;
    let garbledPages = 0, ocrPages = 0, ocrSkipped = 0;
    const ocrState = { last: null, inQuestion: false };
    for (let p = 1; p <= doc.numPages; p++) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        // Group text pieces into visual lines by their vertical position.
        const rows = [];
        for (const it of content.items) {
            if (!it.str || !it.str.trim()) { if (it.str === " " && rows.length) rows[rows.length - 1].lastSpace = true; continue; }
            const x = it.transform[4], y = it.transform[5];
            let row = rows.find((r) => Math.abs(r.y - y) <= 3);
            if (!row) { row = { y, items: [] }; rows.push(row); }
            row.items.push({ x, w: it.width || 0, s: it.str, size: Math.abs(it.height) || Math.abs(it.transform[3]) || 0 });
        }
        rows.sort((a, b) => b.y - a.y);
        for (const r of rows) {
            r.items.sort((a, b) => a.x - b.x);
            // Words of one cell are close together; a wide gap starts the next cell (table column).
            const cells = [];
            let prevEnd = null;
            let text = "";
            for (const it of r.items) {
                const gap = prevEnd === null ? 0 : it.x - prevEnd;
                const charW = it.w && it.s.length ? it.w / it.s.length : 4;
                if (prevEnd !== null && gap > Math.max(11, charW * 2.4)) cells.push({ x: it.x, w: it.w, s: it.s });
                else if (!cells.length) cells.push({ x: it.x, w: it.w, s: it.s });
                else {
                    const c = cells[cells.length - 1];
                    if (gap > spaceGap(charW, it) && !c.s.endsWith(" ") && !it.s.startsWith(" ")) c.s += " ";
                    c.s += it.s;
                    c.w = it.x + it.w - c.x;
                }
                if (prevEnd !== null && gap > spaceGap(charW, it) && !text.endsWith(" ") && !it.s.startsWith(" ")) text += " ";
                text += it.s;
                prevEnd = it.x + it.w;
            }
            r.cells = cells.map((c) => ({ x: c.x, w: c.w, s: c.s.replace(/\s+/g, " ").trim() })).filter((c) => c.s);
            r.text = text.replace(/\s+/g, " ").trim();
        }
        let lines = [];
        let readByOcr = false;
        if (looksGarbled(rows.map((r) => r.text).join("\n"))) {
            garbledPages += 1;
            if (ocrPages < OCR_MAX_PAGES) {
                if (ocr === undefined) ocr = await createOcr();
                if (ocr) {
                    try {
                        const read = await ocr.readPage(doc, page);
                        const fixed = repairOcrLines(read.map((l) => l.text), ocrState);
                        lines = read.map((l, i) => ({ y: l.y, s: fixed[i] })).filter((l) => l.s);
                        readByOcr = true;
                        ocrPages += 1;
                    } catch (error) {
                        console.error("[PDF IMPORT] OCR failed on page", p, error.message);
                    }
                }
            } else ocrSkipped += 1;
        }
        if (!readByOcr) {
            const tableLines = tablesFromRows(rows);   // Map<rowIndex, string[] | null>
            rows.forEach((r, i) => {
                if (tableLines.has(i)) {
                    const t = tableLines.get(i);
                    if (t) for (const l of t) lines.push({ y: r.y, s: fixDevanagari(l) });
                    return;
                }
                if (r.text) lines.push({ y: r.y, s: fixDevanagari(r.text) });
            });
        }
        // Pictures (graphs, charts, diagrams) are placed between the lines by their position on the page.
        try {
            const figs = await extractFigures(pdfjs, page);
            for (const f of figs) {
                if (f.line) { figureCount += 1; lines.push({ y: f.top, s: f.line }); } else figureSkipped += 1;
            }
            lines.sort((a, b) => b.y - a.y);
        } catch (_e) { /* a picture that cannot be read is simply left out */ }
        pages.push(lines.map((l) => l.s).filter(Boolean));
    }
    if (ocr) await ocr.close();
    await doc.destroy();

    // Drop running headers / footers (same text on most pages) and bare page numbers.
    const norm = (l) => l.replace(/\d+/g, "#").toLowerCase();
    const freq = new Map();
    for (const lines of pages) for (const l of new Set(lines.map(norm))) freq.set(l, (freq.get(l) || 0) + 1);
    // "Answer: B" / "उत्तर: C" / option lines repeat on nearly every page and sit at page edges, but they are question
    // content and must never be dropped as a running header (that lost the answer of the last question of a page).
    const isContent = (l) => /^\s*(?:ans(?:wer)?|correct|key|(?:योग्य\s*|बरोबर\s*|अचूक\s*)?उत्तर|explanation|स्पष्टीकरण)(?=[\s:\-–=.]|$)/i.test(l) || /^\s*\(?[A-Da-d][).]\s/.test(l);
    const repeated = (l) => pages.length >= 3 && l.length < 90 && !isContent(l) && (freq.get(norm(l)) || 0) >= Math.max(3, Math.ceil(pages.length * 0.6));
    const out = [];
    for (const lines of pages) {
        lines.forEach((l, i) => {
            const edge = i < 2 || i >= lines.length - 2;
            if (edge && /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i.test(l)) return;
            if (edge && repeated(l)) return;
            out.push(l);
        });
    }
    return { lines: out, pageCount: pages.length, figureCount, figureSkipped, garbledPages, ocrPages, ocrSkipped, ocrUnavailable: garbledPages > 0 && ocr === null };
}

// ---- 2. text lines -> questions -----------------------------------------------------------------
// Question numbers may be written with Devanagari digits (१. २.) and Marathi words (प्र. १ / प्रश्न १).
const DIGIT = "[\\d\\u0966-\\u096F]";
const Q_START = new RegExp(`^\\s*(?:(?:Q(?:uestion)?|प्र(?:श्न)?)\\s*\\.?\\s*)?(${DIGIT}{1,4})\\s*[.)\\]:\\-–]\\s*(\\S.*)$`, "i");
const Q_START_BARE = new RegExp(`^\\s*(?:Q(?:uestion)?|प्र(?:श्न)?)\\s*\\.?\\s*(${DIGIT}{1,4})\\s+(\\S.*)$`, "i");
const toNumber = (str) => Number(String(str).replace(/[\u0966-\u096F]/g, (d) => d.charCodeAt(0) - 0x0966));
const OPTION_RE = /(?<![A-Za-z0-9])(?:\(([A-Da-d])\)|([A-Da-d])[.):]|([A-D])\s+[-–]\s)\s*/g;
const NUM_OPTION_RE = /(?<![A-Za-z0-9])\(([1-4])\)\s*/g;
// "Ans: B"  "Answer - (c)"  "उत्तर: B"  "योग्य उत्तर: ब"
const ANSWER_RE = /(?:^|\s)(?:Ans(?:wer)?|Correct(?:\s*(?:Answer|Option|Ans))?|Key|(?:योग्य\s*|बरोबर\s*|अचूक\s*)?उत्तर)\s*[:\-–=.]*\s*\(?\s*([A-Da-d1-4अबकड\u0967-\u096A])\s*\)?(?=\s|$|[.,;)])/i;
const EXPL_RE = /(?:^|\s)(?:Explanation|Solution|Sol\.?|Rationale|स्पष्टीकरण|स्पष्टिकरण|उकल)\s*[:\-–]\s*/i;
const KEY_HEADING = /^\s*(?:answer\s*key|answers?|answer\s*sheet|answer\s*keys?|key|ans\.?\s*key|उत्तर\s*सूची|उत्तरे|उत्तर\s*तालिका)\s*[:\-–]?\s*$/i;
const KEY_PAIR = /(\d{1,4})\s*[.)\-–:=]?\s*\(?\s*([A-Da-d])\s*\)?(?=\s|$|[,;])/g;
const LETTER = { 1: "A", 2: "B", 3: "C", 4: "D", "अ": "A", "ब": "B", "क": "C", "ड": "D", "\u0967": "A", "\u0968": "B", "\u0969": "C", "\u096A": "D" };

const clean = (s) => String(s || "").replace(/(\w)-\s*\n\s*([a-z])/g, "$1$2").replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ").trim();

// Finds the four option markers (A..D in order) in a block; prefers the last complete A-B-C-D run so
// "(A) ... (B) ..." inside the question text itself is not mistaken for the options.
function findOptions(text) {
    const tryRegex = (re, toLetter) => {
        const marks = [];
        re.lastIndex = 0;
        let m;
        while ((m = re.exec(text))) marks.push({ letter: toLetter(m), start: m.index, end: m.index + m[0].length });
        for (let i = marks.length - 1; i >= 0; i--) {
            if (marks[i].letter !== "A") continue;
            const seq = [marks[i]];
            for (const want of ["B", "C", "D"]) {
                const next = marks.find((x) => x.start > seq[seq.length - 1].start && x.letter === want);
                if (!next) break;
                seq.push(next);
            }
            if (seq.length === 4) return seq;
        }
        return null;
    };
    return (
        tryRegex(OPTION_RE, (m) => (m[1] || m[2] || m[3]).toUpperCase()) ||
        tryRegex(NUM_OPTION_RE, (m) => LETTER[m[1]])
    );
}

const FIGURE_LINE = /^!\[figure\]\(data:image\/png;base64,[A-Za-z0-9+/=]+\)$/;
// A line that starts a new point inside a long ("brief") question: (i) (ii) i. - bullet, Statement / Assertion / Reason, Given / Required.
const POINT_LINE = /^\s*(?:\((?:i{1,3}|iv|v|vi{0,3}|ix|x)\)|(?:i{1,3}|iv|v|vi{0,3}|ix|x)[.)]\s|[-•▪●■◆]\s|Statement\s*(?:I|II|1|2)\b|Assertion\b|Reason\b|Given\b|Required\b|From the following\b|Following\b)/i;
const SLOT = (n) => `\u0001${n}\u0001`;

// Some PDFs flatten a table into one line, e.g.
//   "Table: Sales (Rs lakh) South: Q1=153, Q2=183 | West: Q1=199, Q2=64 | Central: Q1=29, Q2=96 Which row has ...?"
// Each "Label: key=value, key=value" segment is one row. Turn that into a real markdown table
// (caption above it, anything after the last row below it) so the exam page and the preview draw
// a table instead of a sentence. Returns the replacement lines, or null when the line isn't this shape.
const INLINE_PAIR = /([A-Za-z][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:,\d{3})*(?:\.\d+)?)/g;
function expandInlineTable(line) {
    if (!/\s\|\s/.test(line)) return null;
    const segments = line.replace(/^\s*table\s*:\s*/i, "").split(/\s+\|\s+/);
    if (segments.length < 2) return null;
    const rows = [];
    let caption = "", trailing = "";
    segments.forEach((seg, idx) => {
        // A row segment looks like "Label: key=value, key=value". The last segment may also carry the question stem after its values.
        const colon = seg.indexOf(":");
        if (colon < 0) return;
        let label = seg.slice(0, colon).trim();
        const body = seg.slice(colon + 1);
        const pairs = [...body.matchAll(INLINE_PAIR)];
        if (!pairs.length) return;
        if (idx === 0) {
            // The first segment also starts with the caption: the row label is the trailing run of capitalised words.
            const m = label.match(/((?:[A-Z][\w&().-]*\s*)+)$/);
            if (!m) return;
            caption = label.slice(0, label.length - m[1].length).trim();
            label = m[1].trim();
        }
        const lastPair = pairs[pairs.length - 1];
        const after = body.slice(lastPair.index + lastPair[0].length).trim();
        if (idx === segments.length - 1 && after) trailing = after;
        rows.push({ label, pairs: pairs.map((x) => [x[1], x[2]]) });
    });
    if (rows.length < 2 || rows.length !== segments.length) return null;
    const keys = [];
    rows.forEach((r) => r.pairs.forEach(([k]) => { if (!keys.includes(k)) keys.push(k); }));
    const table = [
        `| ${["Row", ...keys].join(" | ")} |`,
        `|${Array(keys.length + 1).fill("---").join("|")}|`,
        ...rows.map((r) => `| ${[r.label, ...keys.map((k) => (r.pairs.find(([kk]) => kk === k) || [null, "—"])[1])].join(" | ")} |`),
    ];
    return [caption, ...table, trailing].filter((x) => x !== "");
}

// Question text: normal lines are joined into paragraphs, each point of a long question and each table / figure
// stays on its own line(s).
function cleanStem(text, slots) {
    const out = [];
    let para = [];
    const flush = () => { if (para.length) { out.push(clean(para.join(" "))); para = []; } };
    for (const line of String(text).split("\n")) {
        const slot = line.trim().match(/^\u0001(\d+)\u0001$/);
        if (slot) { flush(); out.push(slots[Number(slot[1])]); continue; }
        if (POINT_LINE.test(line)) flush();
        para.push(line);
    }
    flush();
    return out.filter(Boolean).join("\n");
}

function parseBlock(number, rawIn, keyMap) {
    const issues = [];
    // Table rows and pictures are lifted out first (so their text cannot be mistaken for options) and put back in place.
    const slots = [];
    const raw = [];
    for (let i = 0; i < rawIn.length; i++) {
        const t = rawIn[i].trim();
        if (/^\|.*\|$/.test(t)) {
            const rows = [];
            while (i < rawIn.length && /^\|.*\|$/.test(rawIn[i].trim())) rows.push(rawIn[i++].trim());
            i--;
            slots.push(rows.join("\n")); raw.push(SLOT(slots.length - 1));
        } else if (FIGURE_LINE.test(t)) {
            slots.push(t); raw.push(SLOT(slots.length - 1));
        } else raw.push(rawIn[i]);
    }
    let text = raw.join("\n");
    let seq = findOptions(text);
    // A long "Table: ... South: Q1=1, Q2=2 | West: ..." line is wrapped over several lines in a PDF, so it is
    // looked for in the whole question stem (everything before option A), not one line at a time.
    {
        const stemEnd = seq ? seq[0].start : text.length;
        const stem = text.slice(0, stemEnd);
        let rebuilt = null;
        if (!stem.includes("\u0001")) {
            const expanded = expandInlineTable(stem.replace(/\s+/g, " ").trim());
            if (expanded) {
                slots.push(expanded.join("\n"));
                rebuilt = SLOT(slots.length - 1) + "\n";
            }
        }
        if (rebuilt === null) {
            // Not wrapped: the table may be one whole line among other lines of the stem.
            let changed = false;
            const lines = stem.split("\n").map((l) => {
                if (l.includes("\u0001")) return l;
                const expanded = expandInlineTable(l);
                if (!expanded) return l;
                slots.push(expanded.join("\n")); changed = true;
                return SLOT(slots.length - 1);
            });
            if (changed) rebuilt = lines.join("\n") + (stem.endsWith("\n") ? "" : "\n");
        }
        if (rebuilt !== null) {
            text = rebuilt + text.slice(stemEnd);
            seq = findOptions(text);
        }
    }
    let questionText = text, options = { A: "", B: "", C: "", D: "" }, answer = null, explanation = "";

    if (!seq) {
        issues.push("Options A-D were not found.");
        questionText = text;
    } else {
        questionText = text.slice(0, seq[0].start);
        const parts = seq.map((s, i) => text.slice(s.end, i < 3 ? seq[i + 1].start : text.length));
        // The answer / explanation lines follow option D.
        let dText = parts[3];
        const am = ANSWER_RE.exec(dText);
        if (am) {
            const a = am[1].toUpperCase();
            answer = LETTER[a] || a;
            const after = dText.slice(am.index + am[0].length);
            dText = dText.slice(0, am.index);
            const em = EXPL_RE.exec(after);
            if (em) explanation = clean(after.slice(em.index + em[0].length));
        } else {
            const em = EXPL_RE.exec(dText);
            if (em) { explanation = clean(dText.slice(em.index + em[0].length)); dText = dText.slice(0, em.index); }
        }
        parts[3] = dText;
        ["A", "B", "C", "D"].forEach((L, i) => {
            let t = parts[i];
            // A tick / star / "(correct)" right after an option marks it as the right one.
            if (/(?:[✓✔✅☑*]|\(\s*correct\s*\))\s*$/i.test(t.trim())) {
                answer = answer || L;
                t = t.trim().replace(/(?:[✓✔✅☑*]|\(\s*correct\s*\))\s*$/i, "");
            }
            options[L] = clean(t);
        });
        // Answer line sitting in front of the options ("Ans: B" printed above) - rare but handled.
        if (!answer) {
            const qa = ANSWER_RE.exec(questionText);
            if (qa) { const a = qa[1].toUpperCase(); answer = LETTER[a] || a; questionText = questionText.slice(0, qa.index); }
        }
    }
    // Tables / pictures that ended up inside an option belong to the question.
    const strays = [];
    for (const L of ["A", "B", "C", "D"]) {
        options[L] = options[L].replace(/\u0001(\d+)\u0001/g, (_m, n) => { strays.push(SLOT(Number(n))); return ""; }).trim();
    }
    if (strays.length) questionText = `${questionText}\n${strays.join("\n")}`;
    questionText = cleanStem(questionText, slots).replace(/\s*\[\s*\d+\s*marks?\s*\]\s*$/i, "");

    if (!answer && keyMap && keyMap.has(number)) answer = keyMap.get(number);
    if (!questionText) issues.push("Question text is empty.");
    for (const L of ["A", "B", "C", "D"]) if (seq && !options[L]) issues.push(`Option ${L} is empty.`);
    if (!answer) issues.push("Correct answer not found - choose it before importing.");

    return {
        number, questionText, optionA: options.A, optionB: options.B, optionC: options.C, optionD: options.D,
        correctAnswer: answer, explanation, issues,
    };
}

function parseQuestions(rawLines) {
    const allLines = rawLines.map(normalizeMarathiMarkers);
    // Answer-key section at the end ("Answer Key" followed by 1-A 2-C ...).
    let lines = allLines;
    let keyMap = null;
    for (let i = allLines.length - 1; i >= 0; i--) {
        if (!KEY_HEADING.test(allLines[i])) continue;
        const tail = allLines.slice(i + 1).join(" ");
        const pairs = [...tail.matchAll(KEY_PAIR)];
        const leftover = tail.replace(KEY_PAIR, "").replace(/[\s,;.:\-–()]/g, "");
        if (pairs.length >= 3 && leftover.length <= pairs.length) {
            keyMap = new Map(pairs.map((m) => [Number(m[1]), m[2].toUpperCase()]));
            lines = allLines.slice(0, i);
        }
        break;
    }

    // Split into numbered blocks.
    const blocks = [];
    let cur = null;
    let last = 0;
    for (const line of lines) {
        const m = Q_START.exec(line) || Q_START_BARE.exec(line);
        if (m) {
            const n = toNumber(m[1]);
            const curComplete = cur && !!findOptions(cur.lines.join("\n"));
            const isNext = n === last + 1 || (!cur && n <= 3) || (curComplete && n > last && n <= last + 5);
            if (isNext) {
                cur = { number: n, lines: [m[2]] };
                blocks.push(cur);
                last = n;
                continue;
            }
        }
        if (cur) cur.lines.push(line);
    }

    const questions = blocks.map((b) => parseBlock(b.number, b.lines, keyMap));
    const warnings = [];
    if (keyMap) warnings.push(`Answers were read from the Answer Key at the end (${keyMap.size} entries).`);
    return { questions, warnings };
}

async function parsePdfQuestions(buffer) {
    const { lines, pageCount, figureCount, figureSkipped, garbledPages, ocrPages, ocrSkipped, ocrUnavailable } = await extractLines(buffer);
    if (lines.join(" ").replace(/\s/g, "").length < 20) {
        throw Object.assign(
            new Error("This PDF has no selectable text (it looks like a scanned image). Please upload a text-based PDF, or export it from Word/Google Docs as PDF."),
            { status: 422 }
        );
    }
    const { questions, warnings } = parseQuestions(lines);
    if (!questions.length) {
        throw Object.assign(
            new Error("No questions were found. Questions should be numbered (1. / Q1.) with options A) B) C) D) - see the format help."),
            { status: 422 }
        );
    }
    const ready = questions.filter((q) => !q.issues.length).length;
    if (ocrPages) warnings.push(`${ocrPages} page(s) have Marathi/Hindi text that cannot be copied out of the PDF correctly, so they were read from the page picture (OCR). Please check the Marathi text, the option letters and the answers in the preview.`);
    if (ocrSkipped) warnings.push(`${ocrSkipped} more page(s) with unreadable Marathi text were not read (limit: ${OCR_MAX_PAGES} pages per import). Import the PDF in parts.`);
    if (ocrUnavailable) warnings.push(`${garbledPages} page(s) have Marathi text that the PDF does not store correctly, and OCR is not available on this server. Export the PDF again from Word / Google Docs with a Unicode font (Mangal, Nirmala UI, Noto Sans Devanagari) or correct the text in the preview.`);
    if (figureCount) warnings.push(`${figureCount} picture(s) / graph(s) were read from the PDF and attached to their questions.`);
    if (figureSkipped) warnings.push(`${figureSkipped} picture(s) could not be read or were too large - add them to those questions by hand.`);
    const tableCount = questions.filter((q) => /(^|\n)\|.*\|/.test(q.questionText)).length;
    if (tableCount) warnings.push(`${tableCount} question(s) contain a table (trial balance, balance sheet, data table) - check them in the preview.`);
    return { questions, warnings, pageCount, stats: { total: questions.length, ready, needAttention: questions.length - ready } };
}

module.exports = { parsePdfQuestions, parseQuestions, expandInlineTable };
