// Marathi / Hindi (Devanagari) helpers for the PDF question import.
//
// Why this exists: a PDF made by a word processor or browser stores shaped glyphs (half letters, conjuncts, the
// i-matra drawn before its letter ...). Many of those glyphs carry no Unicode value, so copying the text out of the PDF
// gives broken Marathi ("मिहन्या", control characters, Latin letters in the middle of a word). The text cannot be
// recovered from the PDF text layer, but it can be read from the page picture: a page whose text looks broken is
// drawn to an image and read with OCR (Marathi + English). Pages that read cleanly never go through OCR.

const path = require("path");

const DEVANAGARI = /[\u0900-\u097F]/;
// Characters that never belong in real Marathi text: control codes, private-use glyph slots, the replacement character,
// Latin-Extended letters and the middle dot that PDF fonts use for glyphs they cannot name.
const SUSPECT = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF\uFFFD\u0180-\u024F\u00B7\u0192]/;
// The i-matra (ि) is drawn before its letter, so a PDF often yields it at the start of a word: "िकती" for "किती".
const WORD_START_IMATRA = /(^|[\s(\[{"'\u201C\u2018])\u093F/;

const countMatches = (s, re) => (String(s).match(re) || []).length;

// True when the text of a page contains Devanagari that was clearly not read correctly.
function looksGarbled(text) {
    const s = String(text || "");
    if (countMatches(s, /[\u0900-\u097F]/g) < 3) return false;
    return SUSPECT.test(s) || WORD_START_IMATRA.test(s);
}

// Best effort for text that could not be OCR-ed: drop the junk characters and put a word-initial ि after its letter.
function fixDevanagari(text) {
    let s = String(text || "");
    if (!DEVANAGARI.test(s)) return s;
    s = s.normalize("NFC").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "");
    return s.replace(
        /(^|[\s(\[{"'\u201C\u2018])\u093F((?:[\u0915-\u0939\u0958-\u095F]\u094D)*[\u0915-\u0939\u0958-\u095F])/g,
        "$1$2\u093F"
    );
}

// Marathi option letters अ) ब) क) ड) at the start of a line -> A) B) C) D)
const MARATHI_OPTION = { "अ": "A", "ब": "B", "क": "C", "ड": "D" };
function normalizeMarathiMarkers(line) {
    return String(line).replace(/^(\s*)\(?([अबकड])[).]\s*(?=\S)/, (_m, sp, ch) => `${sp}${MARATHI_OPTION[ch]}) `);
}

// OCR reads the ASCII parts of a page less reliably than the Marathi: B comes out as 8, C / D as 0 or 9, A as &, "=" as "-".
// The layout of a question tells what the marker must be: the lines right after the question are A, B, C, D in order, so
// inside an option list a short marker such as "0)" or "&)" is relabelled by its position, not by what OCR guessed.
// state.last = last option letter of the current question (kept across pages by the caller); null = not in options.
function repairOcrLines(lines, state = { last: null, inQuestion: false }) {
    const out = [];
    const NEXT = { A: "B", B: "C", C: "D" };
    const QUESTION_START = /^(?:Q(?:uestion)?|प्र(?:श्न)?)?\s*\.?\s*[\d\u0966-\u096F]{1,4}\s*[.)\]:]\s*\S/i;
    const MARKER = /^\(?(\S{1,2}?)\s*[).]\s*(.*)$/;
    for (const raw of lines) {
        let line = String(raw).replace(/\s+/g, " ").trim();
        if (!line) continue;
        const marker = MARKER.exec(line);
        const midOptions = state.last !== null && state.last !== "D";
        if (midOptions && marker) {
            // B, C or D: whatever short marker OCR produced, it is the next letter.
            state.last = NEXT[state.last];
            line = `${state.last}) ${marker[2].replace(/^[)\s]+/, "")}`;
        } else if (QUESTION_START.test(line)) {
            state.last = null;
            state.inQuestion = true;
        } else if (state.inQuestion && state.last === null && marker && /^[Aa4@&]$/.test(marker[1])) {
            // First option of the question.
            state.last = "A";
            line = `A) ${marker[2].replace(/^[)\s]+/, "")}`;
        } else if (state.last === "D") {
            state.last = null; // the option list is over
        }
        // Answer line:  उत्तर: 8  ->  उत्तर: B
        line = line.replace(/^((?:योग्य |बरोबर |अचूक )?उत्तर|Ans(?:wer)?)\s*[:\-–=]\s*\(?\s*([A-Da-d8])\s*\)?\s*\.?$/i, (_m, key, ch) => `${key}: ${ch === "8" ? "B" : ch.toUpperCase()}`);
        // Several  name-number  pairs on one line (a data list) are "name=number" pairs.
        const pairs = line.match(/[\p{L}\p{M}]-\d+(?:[.,]\d+)?/gu) || [];
        if (pairs.length >= 2) line = line.replace(/([\p{L}\p{M}])\s?-\s?(\d)/gu, "$1=$2");
        out.push(line);
    }
    return out;
}

// ---- OCR of one page ---------------------------------------------------------------------------------------------
const MAX_PIXEL_WIDTH = 2000;
let ocrUnavailableReason = null;

// Returns { readPage(page), close() } or null when OCR cannot be used on this server (the import then keeps the PDF text).
async function createOcr() {
    if (ocrUnavailableReason) return null;
    let createWorker;
    try {
        ({ createWorker } = require("tesseract.js"));
        require("@napi-rs/canvas");
    } catch (error) {
        ocrUnavailableReason = error.message;
        console.error("[PDF IMPORT] OCR is not available:", error.message);
        return null;
    }
    let worker;
    try {
        worker = await createWorker(["mar", "eng"], 1, {
            langPath: path.join(__dirname, "..", "ocr"),
            gzip: true,
            cacheMethod: "none",
        });
    } catch (error) {
        ocrUnavailableReason = error.message;
        console.error("[PDF IMPORT] OCR could not start:", error.message);
        return null;
    }
    return {
        // Draws the page and reads it. Lines come back with their height on the page (PDF units, from the bottom).
        async readPage(doc, page) {
            const base = page.getViewport({ scale: 1 });
            const scale = Math.min(2.5, MAX_PIXEL_WIDTH / base.width);
            const viewport = page.getViewport({ scale });
            const canvas = doc.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
            await page.render({ canvasContext: canvas.context, viewport }).promise;
            const png = canvas.canvas.toBuffer("image/png");
            doc.canvasFactory.destroy(canvas);
            const { data } = await worker.recognize(png, {}, { blocks: true });
            const lines = (data.blocks || []).flatMap((b) => (b.paragraphs || []).flatMap((p) => p.lines || []));
            const pageHeight = viewport.height / scale;
            return lines
                .map((l) => ({ text: String(l.text || "").replace(/\s+/g, " ").trim(), y: pageHeight - l.bbox.y1 / scale }))
                .filter((l) => l.text)
                .sort((a, b) => b.y - a.y);
        },
        async close() {
            try { await worker.terminate(); } catch (_e) { /* ignore */ }
        },
    };
}

module.exports = { looksGarbled, fixDevanagari, normalizeMarathiMarkers, repairOcrLines, createOcr, DEVANAGARI };
