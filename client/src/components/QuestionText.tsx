import * as React from "react"

// A question can hold a table. It is written in the question text as lines like
//     | Item | Qty |
//     | ---  | --- |
//     | Pen  | 2   |
// (the Insert table button in the Question Bank writes it for you). This draws such lines as a real table and
// everything else as normal text, so the same question text works in the bank, the exam page and the result pages.

export type QuestionBlock =
  | { kind: "text"; text: string }
  | { kind: "table"; rows: string[][]; header: boolean }
  | { kind: "image"; src: string }

const isRow = (line: string) => /^\s*\|.*\|\s*$/.test(line)
const isSeparator = (line: string) => line.includes("|") && /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line)
// A picture / graph is one line:  ![figure](data:image/png;base64,....)  (or an https link)
const IMAGE_LINE = /^\s*!\[[^\]]*\]\((data:image\/[a-z+.-]+;base64,[A-Za-z0-9+/=]+|https?:[^)\s]+)\)\s*$/i
const cellsOf = (line: string) => line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim())

// Older imports (and some PDFs) keep a table flattened on one line:
//   "Table: Sales (Rs lakh) South: Q1=153, Q2=183 | West: Q1=199, Q2=64 Which row has the highest Q2?"
// Each "Label: key=value, key=value" piece is a row. Returns the markdown lines of a real table (caption above,
// any question text after the last row below), or null when the line is not of this shape.
const INLINE_PAIR = /([A-Za-z][A-Za-z0-9_]*)\s*=\s*(-?\d+(?:,\d{3})*(?:\.\d+)?)/g
export function expandInlineTable(line: string): string[] | null {
  if (!/\s\|\s/.test(line) || isRow(line)) return null
  const segments = line.replace(/^\s*table\s*:\s*/i, "").split(/\s+\|\s+/)
  if (segments.length < 2) return null
  const rows: { label: string; pairs: [string, string][] }[] = []
  let caption = ""
  let trailing = ""
  let ok = true
  segments.forEach((seg, idx) => {
    const colon = seg.indexOf(":")
    if (colon < 0) { ok = false; return }
    let label = seg.slice(0, colon).trim()
    const body = seg.slice(colon + 1)
    const pairs = [...body.matchAll(INLINE_PAIR)]
    if (!pairs.length) { ok = false; return }
    if (idx === 0) {
      const m = label.match(/((?:[A-Z][\w&().-]*\s*)+)$/)
      if (!m) { ok = false; return }
      caption = label.slice(0, label.length - m[1].length).trim()
      label = m[1].trim()
    }
    const last = pairs[pairs.length - 1]
    const after = body.slice((last.index ?? 0) + last[0].length).trim()
    if (idx === segments.length - 1 && after) trailing = after
    rows.push({ label, pairs: pairs.map((x) => [x[1], x[2]] as [string, string]) })
  })
  if (!ok || rows.length < 2 || rows.length !== segments.length) return null
  const keys: string[] = []
  rows.forEach((r) => r.pairs.forEach(([k]) => { if (!keys.includes(k)) keys.push(k) }))
  return [
    caption,
    `| ${["Row", ...keys].join(" | ")} |`,
    `|${Array(keys.length + 1).fill("---").join("|")}|`,
    ...rows.map((r) => `| ${[r.label, ...keys.map((k) => r.pairs.find(([kk]) => kk === k)?.[1] ?? "—")].join(" | ")} |`),
    trailing,
  ].filter((x) => x !== "")
}

export function parseQuestionText(text: string): QuestionBlock[] {
  const lines = String(text || "")
    .split(/\r?\n/)
    .flatMap((l) => expandInlineTable(l) ?? [l])
  const blocks: QuestionBlock[] = []
  let buffer: string[] = []
  const flush = () => {
    if (buffer.length) {
      blocks.push({ kind: "text", text: buffer.join("\n") })
      buffer = []
    }
  }
  let i = 0
  while (i < lines.length) {
    if (isRow(lines[i])) {
      const rows: string[][] = []
      let header = false
      while (i < lines.length && (isRow(lines[i]) || isSeparator(lines[i]))) {
        if (isSeparator(lines[i])) {
          if (rows.length === 1) header = true
        } else {
          rows.push(cellsOf(lines[i]))
        }
        i += 1
      }
      flush()
      blocks.push({ kind: "table", rows, header })
      continue
    }
    const img = IMAGE_LINE.exec(lines[i])
    if (img) {
      flush()
      blocks.push({ kind: "image", src: img[1] })
      i += 1
      continue
    }
    buffer.push(lines[i])
    i += 1
  }
  flush()
  return blocks
}

// One-line version for lists and pickers: a table shows as [table].
export function questionPreview(text: string): string {
  return parseQuestionText(text)
    .map((b) => (b.kind === "table" ? "[table]" : b.kind === "image" ? "[figure]" : b.text.replace(/\s+/g, " ").trim()))
    .filter(Boolean)
    .join(" ")
}

// True when the question has a table or a picture, so a drawn preview is worth showing next to the text box.
export function hasTable(text: string): boolean {
  return parseQuestionText(text).some((b) => b.kind === "table" || b.kind === "image")
}

export function QuestionText({ text, className }: { text: string; className?: string }) {
  const blocks = React.useMemo(() => parseQuestionText(text), [text])
  return (
    <div className={className}>
      {blocks.map((block, index) =>
        block.kind === "text" ? (
          <p key={index} className="whitespace-pre-line">{block.text}</p>
        ) : block.kind === "image" ? (
          <img key={index} src={block.src} alt="Figure" className="my-2 max-h-[420px] max-w-full rounded border bg-white object-contain" />
        ) : (
          <div key={index} className="my-2 max-w-full overflow-x-auto">
            <table className="border-collapse text-sm font-normal">
              <tbody>
                {block.rows.map((row, r) => (
                  <tr key={r}>
                    {row.map((cell, c) =>
                      block.header && r === 0 ? (
                        <th key={c} className="border border-border bg-muted px-3 py-1.5 text-left font-semibold">{cell}</th>
                      ) : (
                        <td key={c} className="border border-border px-3 py-1.5">{cell}</td>
                      )
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </div>
  )
}
