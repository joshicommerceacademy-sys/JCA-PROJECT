import * as React from "react"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { FileUp, AlertTriangle, CheckCircle2 } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { QuestionText, hasTable } from "@/components/QuestionText"
import { Checkbox } from "@/components/ui/checkbox"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"

type Letter = "A" | "B" | "C" | "D"
interface Row {
  number: number
  questionText: string
  optionA: string
  optionB: string
  optionC: string
  optionD: string
  correctAnswer: Letter | null
  explanation: string
  issues: string[]
  include: boolean
}

// Marathi / Hindi text that a PDF did not store correctly shows up as control characters or Latin letters inside
// Devanagari words. Such a question is not importable until the text has been corrected here.
const GARBLED = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uE000-\uF8FF\uFFFD]|[\u0900-\u097F][\u0180-\u024F\u00B7\u0192]|[\u0180-\u024F\u00B7\u0192][\u0900-\u097F]/
const isGarbled = (r: Row) => GARBLED.test([r.questionText, r.optionA, r.optionB, r.optionC, r.optionD].join("\n"))

const isReady = (r: Row) =>
  !!r.questionText.trim() && !!r.optionA.trim() && !!r.optionB.trim() && !!r.optionC.trim() && !!r.optionD.trim() && !!r.correctAnswer && !isGarbled(r)

// Upload a text-based PDF -> the questions found in it are shown for review (edit the text, pick a missing
// answer, untick what you do not want) -> Import adds them to the question bank. The PDF is not stored.
export default function PdfQuestionImport({ bankId, onDone }: { bankId: number; onDone: () => void }) {
  const queryClient = useQueryClient()
  const [rows, setRows] = React.useState<Row[]>([])
  const [warnings, setWarnings] = React.useState<string[]>([])
  const [fileName, setFileName] = React.useState("")
  const [marks, setMarks] = React.useState("2")
  const inputRef = React.useRef<HTMLInputElement>(null)

  const parse = useMutation({
    mutationFn: (file: File) => adminApi.questions.parsePdf(file),
    onSuccess: (data) => {
      setRows(data.questions.map((q) => ({ ...q, correctAnswer: q.correctAnswer as Letter | null, include: true })))
      setWarnings(data.warnings)
      toast.success(`${data.stats.total} question(s) found${data.stats.needAttention ? `, ${data.stats.needAttention} need a look` : ""}`)
    },
    onError: (error) => { setRows([]); toast.error(getErrorMessage(error)) },
  })

  const importMutation = useMutation({
    mutationFn: () =>
      adminApi.questions.bulkImport(
        bankId,
        rows.filter((r) => r.include && isReady(r)).map((r) => ({
          questionText: r.questionText, optionA: r.optionA, optionB: r.optionB, optionC: r.optionC, optionD: r.optionD,
          correctAnswer: r.correctAnswer, marks: Number(marks) || 2, explanation: r.explanation,
        }))
      ),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ["questions"] })
      queryClient.invalidateQueries({ queryKey: ["question-banks"] })
      toast.success(`Imported ${result.createdCount} question(s)${result.skipped.length ? `, skipped ${result.skipped.length} (${result.skipped[0].reason})` : ""}`)
      onDone()
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  function update(i: number, patch: Partial<Row>) {
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, ...patch } : r)))
  }
  const selected = rows.filter((r) => r.include)
  const importable = selected.filter(isReady)

  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-lg border border-dashed p-4 text-sm">
        <p className="mb-2 text-muted-foreground">
          Upload a PDF with numbered questions (<span className="font-mono">1.</span>, <span className="font-mono">Q1.</span>, <span className="font-mono">प्र. १</span>) and options
          <span className="font-mono"> A) B) C) D)</span> (or <span className="font-mono">(a) (b) (c) (d)</span>, <span className="font-mono">(1)-(4)</span>, <span className="font-mono">अ) ब) क) ड)</span>).
          The correct answer is read from lines like <span className="font-mono">Answer: B</span> / <span className="font-mono">उत्तर: B</span>, a tick after the option, or an
          <span className="font-mono"> Answer Key</span> at the end. Marathi and English both work. A PDF that stores Marathi badly is read from the page
          picture (this takes a few seconds per page) - always check the Marathi in the list below before importing. Scanned (image-only) PDFs cannot be read.
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) { setFileName(f.name); parse.mutate(f) }
            e.target.value = ""
          }}
        />
        <Button type="button" variant="outline" disabled={parse.isPending} onClick={() => inputRef.current?.click()}>
          <FileUp className="size-4" /> {parse.isPending ? "Reading PDF..." : fileName ? "Choose another PDF" : "Choose PDF"}
        </Button>
        {fileName && <span className="ml-3 text-muted-foreground">{fileName}</span>}
      </div>

      {warnings.map((w) => <p key={w} className="text-xs text-muted-foreground">{w}</p>)}

      {rows.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm">
              <span className="font-medium">{importable.length}</span> of {rows.length} ready to import
              {selected.length > importable.length && <span className="text-destructive"> · {selected.length - importable.length} ticked but incomplete</span>}
            </p>
            <div className="flex items-center gap-2">
              <Label htmlFor="pdf-marks" className="text-xs">Marks per question</Label>
              <Input id="pdf-marks" type="number" min={1} className="h-8 w-16" value={marks} onChange={(e) => setMarks(e.target.value)} />
            </div>
          </div>

          <div className="flex flex-col gap-3">
            {rows.map((r, i) => (
              <div key={i} className={`rounded-lg border p-3 ${isReady(r) ? "" : "border-destructive/50 bg-destructive/5"}`}>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  <Checkbox checked={r.include} onCheckedChange={(c) => update(i, { include: !!c })} />
                  <Badge variant="outline">Q{r.number}</Badge>
                  {isReady(r)
                    ? <span className="flex items-center gap-1 text-xs text-green-600"><CheckCircle2 className="size-3.5" /> Ready</span>
                    : <span className="flex items-center gap-1 text-xs text-destructive"><AlertTriangle className="size-3.5" /> {isGarbled(r) ? "Marathi text was not read correctly - correct it here" : r.issues[0] || "Fill in the missing fields"}</span>}
                </div>
                <Textarea rows={2} value={r.questionText} onChange={(e) => update(i, { questionText: e.target.value })} className="mb-2 text-sm" />
                {hasTable(r.questionText) && (
                  <div className="mb-2 rounded-md border bg-muted/30 p-2"><QuestionText text={r.questionText} className="text-sm" /></div>
                )}
                <div className="grid gap-2 sm:grid-cols-2">
                  {(["A", "B", "C", "D"] as Letter[]).map((L) => {
                    const key = `option${L}` as "optionA" | "optionB" | "optionC" | "optionD"
                    return (
                      <label key={L} className={`flex items-center gap-2 rounded-md border px-2 py-1 text-sm ${r.correctAnswer === L ? "border-green-500 bg-green-500/10" : ""}`}>
                        <input type="radio" name={`ans-${i}`} className="accent-primary" checked={r.correctAnswer === L} onChange={() => update(i, { correctAnswer: L })} title="Mark as correct answer" />
                        <span className="font-mono text-xs text-muted-foreground">{L}</span>
                        <Input value={r[key]} onChange={(e) => update(i, { [key]: e.target.value } as Partial<Row>)} className="h-7 border-0 bg-transparent px-1 shadow-none focus-visible:ring-0" />
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end">
            <Button type="button" disabled={importMutation.isPending || importable.length === 0} onClick={() => importMutation.mutate()}>
              {importMutation.isPending ? "Importing..." : `Import ${importable.length} question(s)`}
            </Button>
          </div>
        </>
      )}
    </div>
  )
}
