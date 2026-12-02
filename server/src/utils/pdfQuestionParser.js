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

const MAX_PAGES = 400;

// ---- 1. PDF -> text lines ---------------------------------------------------------------------
async function extractLines(buffer) {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const doc = await pdfjs.getDocument({
        data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false, disableFontFace: true, verbosity: 0,
    }).promise;
    if (doc.numPages > MAX_PAGES) throw Object.assign(new Error(`The PDF has ${doc.numPages} pages; the limit is ${MAX_PAGES}.`), { status: 400 });

    const pages = [];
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
            row.items.push({ x, w: it.width || 0, s: it.str });
        }
        rows.sort((a, b) => b.y - a.y);
        const lines = rows.map((r) => {
            r.items.sort((a, b) => a.x - b.x);
            let out = "";
            let prevEnd = null;
            for (const it of r.items) {
                if (prevEnd !== null) {
                    const gap = it.x - prevEnd;
                    const charW = it.w && it.s.length ? it.w / it.s.length : 4;
                    if (gap > charW * 0.3 && !out.endsWith(" ") && !it.s.startsWith(" ")) out += " ";
                }
                out += it.s;
                prevEnd = it.x + it.w;
            }
            return out.replace(/\s+/g, " ").trim();
        }).filter(Boolean);
        pages.push(lines);
    }
    await doc.destroy();

    // Drop running headers / footers (same text on most pages) and bare page numbers.
    const norm = (l) => l.replace(/\d+/g, "#").toLowerCase();
    const freq = new Map();
    for (const lines of pages) for (const l of new Set(lines.map(norm))) freq.set(l, (freq.get(l) || 0) + 1);
    const repeated = (l) => pages.length >= 3 && l.length < 90 && (freq.get(norm(l)) || 0) >= Math.max(3, Math.ceil(pages.length * 0.6));
    const out = [];
    for (const lines of pages) {
        lines.forEach((l, i) => {
            const edge = i < 2 || i >= lines.length - 2;
            if (edge && /^(page\s*)?\d{1,4}(\s*(of|\/)\s*\d{1,4})?$/i.test(l)) return;
            if (edge && repeated(l)) return;
            out.push(l);
        });
    }
    return { lines: out, pageCount: pages.length };
}

// ---- 2. text lines -> questions -----------------------------------------------------------------
const Q_START = /^\s*(?:Q(?:uestion)?\s*\.?\s*)?(\d{1,4})\s*[.)\]:\-–]\s*(\S.*)$/i;
const Q_START_BARE = /^\s*Q(?:uestion)?\s*\.?\s*(\d{1,4})\s+(\S.*)$/i;
const OPTION_RE = /(?<![A-Za-z0-9])(?:\(([A-Da-d])\)|([A-Da-d])[.):]|([A-D])\s+[-–]\s)\s*/g;
const NUM_OPTION_RE = /(?<![A-Za-z0-9])\(([1-4])\)\s*/g;
const ANSWER_RE = /(?:^|\s)(?:Ans(?:wer)?|Correct(?:\s*(?:Answer|Option|Ans))?|Key)\s*[:\-–=.]*\s*\(?\s*([A-Da-d1-4])\s*\)?(?=\s|$|[.,;)])/i;
const EXPL_RE = /(?:^|\s)(?:Explanation|Solution|Sol\.?|Rationale)\s*[:\-–]\s*/i;
const KEY_HEADING = /^\s*(?:answer\s*key|answers?|answer\s*sheet|answer\s*keys?|key|ans\.?\s*key)\s*[:\-–]?\s*$/i;
const KEY_PAIR = /(\d{1,4})\s*[.)\-–:=]?\s*\(?\s*([A-Da-d])\s*\)?(?=\s|$|[,;])/g;
const LETTER = { 1: "A", 2: "B", 3: "C", 4: "D" };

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

function parseBlock(number, raw, keyMap) {
    const issues = [];
    const text = raw.join("\n");
    const seq = findOptions(text);
    let questionText = text, options = { A: "", B: "", C: "", D: "" }, answer = null, explanation = "";

    if (!seq) {
        issues.push("Options A-D were not found.");
        questionText = clean(text);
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
    questionText = clean(questionText).replace(/\s*\[\s*\d+\s*marks?\s*\]\s*$/i, "");

    if (!answer && keyMap && keyMap.has(number)) answer = keyMap.get(number);
    if (!questionText) issues.push("Question text is empty.");
    for (const L of ["A", "B", "C", "D"]) if (seq && !options[L]) issues.push(`Option ${L} is empty.`);
    if (!answer) issues.push("Correct answer not found - choose it before importing.");

    return {
        number, questionText, optionA: options.A, optionB: options.B, optionC: options.C, optionD: options.D,
        correctAnswer: answer, explanation, issues,
    };
}

function parseQuestions(allLines) {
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
            const n = Number(m[1]);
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
    const { lines, pageCount } = await extractLines(buffer);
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
    return { questions, warnings, pageCount, stats: { total: questions.length, ready, needAttention: questions.length - ready } };
}

module.exports = { parsePdfQuestions, parseQuestions };
