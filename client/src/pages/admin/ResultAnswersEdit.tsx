import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate, useParams } from "react-router-dom"
import { toast } from "sonner"
import { ArrowLeft, Check, Save, Undo2 } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { ResultEditQuestion } from "@/api/types"
import { QuestionText } from "@/components/QuestionText"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { cn } from "@/lib/utils"

type Option = "A" | "B" | "C" | "D"
const OPTIONS: Option[] = ["A", "B", "C", "D"]

function optionText(q: ResultEditQuestion, o: Option) {
  return o === "A" ? q.option_a : o === "B" ? q.option_b : o === "C" ? q.option_c : q.option_d
}

// Reports > Results > candidate: every question with the option the candidate selected. The admin can pick any
// other option (or clear it); saving re-scores the candidate's result.
export default function ResultAnswersEdit() {
  const { attemptId } = useParams()
  const id = Number(attemptId)
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["result-edit", id],
    queryFn: () => adminApi.results.getEdit(id),
    enabled: Number.isFinite(id),
    refetchOnWindowFocus: false,
  })

  // Only the corrected questions are kept here: questionId -> new option (null = cleared).
  const [draft, setDraft] = React.useState<Record<number, Option | null>>({})
  React.useEffect(() => { setDraft({}) }, [data])

  const saveMutation = useMutation({
    mutationFn: () => adminApi.results.saveAnswers(id, draft),
    onSuccess: (updated) => {
      toast.success(`Saved. New score: ${updated.marks_obtained} / ${updated.total_marks} (${updated.percentage}%)`)
      queryClient.invalidateQueries({ queryKey: ["result-edit", id] })
      queryClient.invalidateQueries({ queryKey: ["results"] })
      queryClient.invalidateQueries({ queryKey: ["result-detail"] })
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const questions = data?.questions || []
  const result = data?.result
  const current = (q: ResultEditQuestion): Option | null => (q.id in draft ? draft[q.id] : q.selected_option)
  const changedCount = Object.keys(draft).length

  function choose(q: ResultEditQuestion, option: Option | null) {
    setDraft((prev) => {
      const next = { ...prev }
      if (option === q.selected_option) delete next[q.id]
      else next[q.id] = option
      return next
    })
  }

  if (isError) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-destructive">{getErrorMessage(error)}</p>
        <Button variant="outline" className="w-fit" onClick={() => navigate(-1)}><ArrowLeft className="size-4" /> Back</Button>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-5 pb-20">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{result?.student_name || "Candidate"}</h1>
          <p className="text-sm text-muted-foreground">
            {result ? `${result.exam_name} · Score ${result.marks_obtained} / ${result.total_marks} (${result.percentage}%)` : "Loading..."}
          </p>
        </div>
        <Button variant="outline" onClick={() => navigate(-1)}><ArrowLeft className="size-4" /> Back</Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}

      <div className="flex flex-col gap-3">
        {questions.map((q) => {
          const picked = current(q)
          const edited = q.id in draft
          return (
            <Card key={q.id} className={cn(edited && "border-primary/60")}>
              <CardContent className="flex flex-col gap-3 pt-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex gap-1.5 text-sm font-medium"><span className="text-muted-foreground">Q{q.number}.</span><QuestionText text={q.question_text} /></div>
                  <div className="flex shrink-0 items-center gap-1.5">
                    <Badge variant="outline">{q.marks} mark{q.marks === 1 ? "" : "s"}</Badge>
                    {edited && <Badge>Edited</Badge>}
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {OPTIONS.map((o) => {
                    const isPicked = picked === o
                    const isKey = q.correct_answer === o
                    return (
                      <button
                        key={o}
                        type="button"
                        role="radio"
                        aria-checked={isPicked}
                        onClick={() => choose(q, o)}
                        className={cn(
                          "flex items-start gap-2 rounded-lg border p-2.5 text-left text-sm transition-colors hover:bg-muted/60",
                          isPicked && "border-primary bg-primary/10",
                          !isPicked && isKey && "border-success/60"
                        )}
                      >
                        <span className={cn("mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-xs font-semibold", isPicked && "border-primary bg-primary text-primary-foreground")}>
                          {isPicked ? <Check className="size-3" /> : o}
                        </span>
                        <span className="flex-1">{optionText(q, o)}</span>
                        {isKey && <Badge variant="success" className="shrink-0">Correct answer</Badge>}
                      </button>
                    )
                  })}
                </div>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>
                    Candidate selected: <strong>{q.selected_option || "Not answered"}</strong>
                    {edited && <> · now: <strong>{picked || "Not answered"}</strong></>}
                  </span>
                  <span className="flex gap-1">
                    {picked && <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => choose(q, null)}>Clear</Button>}
                    {edited && <Button type="button" variant="ghost" size="sm" className="h-6 px-2 text-xs" onClick={() => setDraft((p) => { const n = { ...p }; delete n[q.id]; return n })}><Undo2 className="size-3" /> Undo</Button>}
                  </span>
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-3 border-t bg-background/95 px-4 pb-6 pt-3 backdrop-blur lg:left-64">
        <span className="text-sm text-muted-foreground">{changedCount ? `${changedCount} answer(s) changed` : "No changes yet"}</span>
        <div className="flex gap-2">
          <Button variant="outline" disabled={!changedCount || saveMutation.isPending} onClick={() => setDraft({})}>Reset</Button>
          <Button disabled={!changedCount || saveMutation.isPending} onClick={() => saveMutation.mutate()}>
            <Save className="size-4" /> {saveMutation.isPending ? "Saving..." : "Save & Recalculate"}
          </Button>
        </div>
      </div>
    </div>
  )
}
