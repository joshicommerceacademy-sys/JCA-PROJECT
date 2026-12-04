import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { OctagonX, CheckCircle2 } from "lucide-react"
import { formatDateTimeWithSeconds, formatDurationMsWithSeconds, formatExamSchedule } from "@/lib/formatDate"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ProcessingIndicator } from "@/components/ui/processing-indicator"

// Full-page, password-protected "Stop Exam": only the exam name and the stop password.
// The password is generated when the exam is started and shown on the Exam Schedule page.
export default function StopExam() {
  const { examId = "" } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [password, setPassword] = React.useState("")
  const [stopping, setStopping] = React.useState(false)
  // "form" = password; "result" = the stop page that opens right after the password is submitted. The Result pull part of it
  // shows "processing" until the pull is complete (never for less than MIN_RESULT_PULL_MS), then its dates, times and time taken.
  const [view, setView] = React.useState<"form" | "result">("form")
  const [resultReady, setResultReady] = React.useState(false)
  const [processInfo, setProcessInfo] = React.useState<any>(null)
  const MIN_RESULT_PULL_MS = 5000

  const { data: exams } = useQuery({ queryKey: ["exams"], queryFn: () => adminApi.exams.list() })
  const exam = exams?.find((e) => String(e.id) === examId)
  // When the exam runs in several batches, show which batch this stop applies to.
  const hasBatches = !!exam && (exams || []).filter((e) => (e.registered_exam_id != null ? e.registered_exam_id === exam.registered_exam_id : e.name === exam.name)).length > 1

  async function stop(e: React.FormEvent) {
    e.preventDefault()
    setStopping(true)
    setResultReady(false)
    // The result page opens at once. The question bank pull (done when the batch started) is shown straight away.
    setView("result")
    let finished = false
    adminApi.monitor.get(examId).then((d) => { if (!finished) setProcessInfo(d.exam) }).catch(() => {})
    const startedAt = Date.now()
    try {
      await adminApi.exams.stop(Number(examId), password.trim())
      const details = await adminApi.monitor.get(examId)
      const wait = MIN_RESULT_PULL_MS - (Date.now() - startedAt)
      if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait))
      finished = true
      setProcessInfo(details.exam)
      queryClient.invalidateQueries({ queryKey: ["exams"] })
      queryClient.invalidateQueries({ queryKey: ["monitor", examId] })
      setResultReady(true)
    } catch (error) {
      // e.g. a wrong password: back to the password box.
      finished = true
      setView("form")
      toast.error(getErrorMessage(error))
    } finally {
      setStopping(false)
    }
  }

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-4">
      <h1 className="text-center text-3xl font-bold tracking-wide text-primary">{exam?.name || ""}</h1>
      {hasBatches && exam && (
        <p className="-mt-3 text-sm text-muted-foreground">Batch: {formatExamSchedule(exam.exam_date, exam.start_time)}</p>
      )}
      {view === "result" ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
          {resultReady && <CheckCircle2 className="size-12 text-success" />}
          <p className="text-lg font-semibold">{resultReady ? "Stop Exam Batch Successful" : "Stopping exam batch…"}</p>
          <div className="w-full rounded-lg border p-4 text-left text-sm">
            <p className="mb-2 font-semibold">Question bank pull</p>
            <p><span className="text-muted-foreground">Start:</span> {processInfo?.questionsPullStartedAt ? formatDateTimeWithSeconds(processInfo.questionsPullStartedAt) : "—"}</p>
            <p><span className="text-muted-foreground">End:</span> {processInfo?.questionsPullCompletedAt ? formatDateTimeWithSeconds(processInfo.questionsPullCompletedAt) : "—"}</p>
            <p><span className="text-muted-foreground">Time taken:</span> {processInfo?.questionsPullDurationMs != null ? formatDurationMsWithSeconds(Number(processInfo.questionsPullDurationMs)) : "—"}</p>
            <div className="my-3 border-t" />
            <p className="mb-2 font-semibold">Result pull</p>
            {resultReady ? (<>
              <p><span className="text-muted-foreground">Start:</span> {processInfo?.resultsPullStartedAt ? formatDateTimeWithSeconds(processInfo.resultsPullStartedAt) : "—"}</p>
              <p><span className="text-muted-foreground">End:</span> {processInfo?.resultsPullCompletedAt ? formatDateTimeWithSeconds(processInfo.resultsPullCompletedAt) : "—"}</p>
              <p><span className="text-muted-foreground">Time taken:</span> {processInfo?.resultsPullDurationMs != null ? formatDurationMsWithSeconds(Number(processInfo.resultsPullDurationMs)) : "—"}</p>
              <div className="my-3 border-t" />
              <p><span className="text-muted-foreground">Questions used (all students):</span> <span className="font-semibold">{processInfo?.questionsUsedTotal ?? "—"}</span></p>
            </>) : (
              <ProcessingIndicator active label="Result pull processing…" />
            )}
          </div>
          {resultReady && <Button onClick={() => navigate("/admin/dashboard", { replace: true })}>Back to Dashboard</Button>}
        </div>
      ) : (
      <form className="flex w-full max-w-sm flex-col gap-4" onSubmit={stop}>
        <Input
          autoFocus
          type="password"
          inputMode="numeric"
          autoComplete="off"
          placeholder="Stop exam password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <Button type="submit" variant="destructive" disabled={stopping || !password.trim()}>
          <OctagonX className="size-4" /> {stopping ? "Processing..." : "Stop Exam Batch"}
        </Button>
        <button type="button" onClick={() => navigate(-1)} className="text-center text-sm text-muted-foreground underline hover:text-foreground">
          Cancel
        </button>
      </form>
      )}
    </div>
  )
}
