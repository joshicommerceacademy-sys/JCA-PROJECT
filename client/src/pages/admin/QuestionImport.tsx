import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { FileUp, Search, Table2, Image as ImageIcon, ChevronDown, ChevronUp, CheckCircle2 } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import type { Question, QuestionBank } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { QuestionText, hasTable, questionPreview } from "@/components/QuestionText"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"
import PdfQuestionImport from "@/components/admin/PdfQuestionImport"

// Question Import: one page to (1) browse every question already in the bank - each one shown as a
// single line, click it to open the full question exactly as a candidate would see it, table / graph /
// balance sheet included - and (2) bring new questions in from a PDF into a chosen bank.
export default function QuestionImport() {
  const [bankId, setBankId] = React.useState<string>("all")
  const [search, setSearch] = React.useState("")
  const [debouncedSearch, setDebouncedSearch] = React.useState("")
  const [openId, setOpenId] = React.useState<number | null>(null)
  const [importOpen, setImportOpen] = React.useState(false)
  const [importBankId, setImportBankId] = React.useState<string>("")

  React.useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const { data: banks } = useQuery<QuestionBank[]>({
    queryKey: ["question-banks"],
    queryFn: () => adminApi.questionBanks.list(),
  })

  const { data: questions, isLoading, refetch } = useQuery<Question[]>({
    queryKey: ["questions", { bankId, search: debouncedSearch }],
    queryFn: () =>
      adminApi.questions.list({
        ...(bankId !== "all" ? { bankId } : {}),
        ...(debouncedSearch ? { search: debouncedSearch } : {}),
      }),
  })

  const list = questions || []

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Question Import</h1>
          <p className="text-sm text-muted-foreground">Every question in the bank, in one place. Click a question to see it exactly as it will appear on screen - tables, graphs and balance sheets included.</p>
        </div>
        <Button onClick={() => { setImportBankId(bankId !== "all" ? bankId : ""); setImportOpen(true) }}>
          <FileUp className="size-4" /> Import from PDF
        </Button>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="text-base">All Questions {list.length > 0 && <span className="font-normal text-muted-foreground">({list.length})</span>}</CardTitle>
          <div className="flex flex-wrap gap-2">
            <div className="relative w-56">
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search question text..." className="pl-8" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <Select value={bankId} onValueChange={setBankId}>
              <SelectTrigger className="w-56"><SelectValue placeholder="Question bank" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All question banks</SelectItem>
                {(banks || []).map((b) => (
                  <SelectItem key={b.id} value={String(b.id)}>{b.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          {isLoading && <p className="py-6 text-center text-sm text-muted-foreground">Loading questions...</p>}
          {!isLoading && list.length === 0 && (
            <p className="py-6 text-center text-sm text-muted-foreground">No questions found. Try a different bank or search, or import a PDF.</p>
          )}
          {list.map((q, i) => {
            const open = openId === q.id
            const rich = hasTable(q.question_text)
            return (
              <div key={q.id} className="rounded-lg border">
                <button
                  type="button"
                  onClick={() => setOpenId(open ? null : q.id)}
                  className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/40"
                >
                  <span className="w-8 shrink-0 font-mono text-xs text-muted-foreground">{i + 1}.</span>
                  <span className="min-w-0 flex-1 truncate text-sm">{questionPreview(q.question_text) || "(empty question)"}</span>
                  {rich && (
                    <Badge variant="outline" className="shrink-0 gap-1 text-xs">
                      {q.question_text.includes("![") ? <ImageIcon className="size-3" /> : <Table2 className="size-3" />}
                      {q.question_text.includes("![") ? "Figure" : "Table"}
                    </Badge>
                  )}
                  <Badge variant="outline" className="shrink-0 text-xs">{q.bank_name}</Badge>
                  <Badge variant="outline" className="shrink-0 text-xs">{q.marks} mark{q.marks === 1 ? "" : "s"}</Badge>
                  {open ? <ChevronUp className="size-4 shrink-0 text-muted-foreground" /> : <ChevronDown className="size-4 shrink-0 text-muted-foreground" />}
                </button>

                {open && (
                  <div className="border-t bg-muted/20 p-4">
                    <QuestionText text={q.question_text} className="mb-3 text-sm" />
                    <div className="grid gap-2 sm:grid-cols-2">
                      {([["A", q.option_a], ["B", q.option_b], ["C", q.option_c], ["D", q.option_d]] as const).map(([letter, text]) => (
                        <div
                          key={letter}
                          className={`flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm ${q.correct_answer === letter ? "border-success/50 bg-success/10" : ""}`}
                        >
                          <span className="font-mono text-xs text-muted-foreground">{letter}</span>
                          <span className="flex-1">{text}</span>
                          {q.correct_answer === letter && <CheckCircle2 className="size-4 shrink-0 text-success" />}
                        </div>
                      ))}
                    </div>
                    {q.explanation && (
                      <p className="mt-3 text-sm text-muted-foreground"><span className="font-medium text-foreground">Explanation: </span>{q.explanation}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-muted-foreground">
                      <span>Bank: {q.bank_name}</span>
                      {q.subject && <span>· Subject: {q.subject}</span>}
                      <span>· Standard: {q.standard_name}</span>
                      <span>· Difficulty: {q.difficulty}</span>
                      <span>· Status: {q.status}</span>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </CardContent>
      </Card>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Import questions from a PDF</DialogTitle>
            <DialogDescription>Choose the question bank these questions should be added to, then upload the PDF.</DialogDescription>
          </DialogHeader>
          <div className="mb-3">
            <Select value={importBankId} onValueChange={setImportBankId}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Select a question bank" /></SelectTrigger>
              <SelectContent>
                {(banks || []).map((b) => (
                  <SelectItem key={b.id} value={String(b.id)}>{b.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {importBankId
            ? <PdfQuestionImport bankId={Number(importBankId)} onDone={() => { setImportOpen(false); refetch() }} />
            : <p className="text-sm text-muted-foreground">Select a question bank above to continue.</p>}
        </DialogContent>
      </Dialog>
    </div>
  )
}
