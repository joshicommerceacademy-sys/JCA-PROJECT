import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { OctagonX, CheckCircle2 } from "lucide-react"
import { formatDate } from "@/lib/formatDate"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { ProcessingIndicator, useVisiblePending } from "@/components/ui/processing-indicator"

// Full-page, password-protected "Stop Exam": only the exam name and the stop password.
// The password is generated when the exam is started and shown on the Exam Schedule page.
export default function StopExam() {
  const { examId = "" } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [password, setPassword] = React.useState("")
  const [stopping, setStopping] = React.useState(false)
  const [done, setDone] = React.useState(false)
  const [processInfo, setProcessInfo] = React.useState<any>(null)
  const processing = useVisiblePending(stopping)

  const { data: exams } = useQuery({ queryKey: ["exams"], queryFn: () => adminApi.exams.list() })
  const exam = exams?.find((e) => String(e.id) === examId)
  // When the exam runs in several batches, show which batch this stop applies to.
  const hasBatches = !!exam && (exams || []).filter((e) => (e.registered_exam_id != null ? e.registered_exam_id === exam.registered_exam_id : e.name === exam.name)).length > 1

  async function stop(e: React.FormEvent) {
    e.preventDefault()
    setStopping(true)
    try {
      await adminApi.exams.stop(Number(examId), password.trim())
      const details = await adminApi.monitor.get(examId)
      setProcessInfo(details.exam)
      queryClient.invalidateQueries({ queryKey: ["exams"] })
      queryClient.invalidateQueries({ queryKey: ["monitor", examId] })
      setDone(true)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setStopping(false)
    }
  }

  return (
    <div className="flex min-h-svh flex-col items-center justify-center gap-6 bg-background px-4">
      <h1 className="text-center text-3xl font-bold tracking-wide text-primary">{exam?.name || ""}</h1>
      {hasBatches && exam && (
        <p className="-mt-3 text-sm text-muted-foreground">Batch: {formatDate(exam.exam_date)} · {String(exam.start_time).slice(0, 5)}</p>
      )}
      {done ? (
        <div className="flex w-full max-w-sm flex-col items-center gap-4 text-center">
          <CheckCircle2 className="size-12 text-success" />
          <p className="text-lg font-semibold">Stop Exam Batch Successful</p>
          <div className="w-full rounded-lg border p-4 text-left text-sm">
            <p className="mb-2 font-semibold">Question bank pull</p>
            <p><span className="text-muted-foreground">Start:</span> {processInfo?.questionsPullStartedAt ? new Date(processInfo.questionsPullStartedAt).toLocaleString() : "—"}</p>
            <p><span className="text-muted-foreground">End:</span> {processInfo?.questionsPullCompletedAt ? new Date(processInfo.questionsPullCompletedAt).toLocaleString() : "—"}</p>
            <p><span className="text-muted-foreground">Time taken:</span> {processInfo?.questionsPullDurationMs != null ? `${(Number(processInfo.questionsPullDurationMs) / 60000).toFixed(2)} minutes` : "—"}</p>
            <div className="my-3 border-t" />
            <p className="mb-2 font-semibold">Result pull</p>
            <p><span className="text-muted-foreground">Start:</span> {processInfo?.resultsPullStartedAt ? new Date(processInfo.resultsPullStartedAt).toLocaleString() : "—"}</p>
            <p><span className="text-muted-foreground">End:</span> {processInfo?.resultsPullCompletedAt ? new Date(processInfo.resultsPullCompletedAt).toLocaleString() : "—"}</p>
            <p><span className="text-muted-foreground">Time taken:</span> {processInfo?.resultsPullDurationMs != null ? `${(Number(processInfo.resultsPullDurationMs) / 60000).toFixed(2)} minutes` : "—"}</p>
            <div className="my-3 border-t" />
            <p><span className="text-muted-foreground">Questions used (all students):</span> <span className="font-semibold">{processInfo?.questionsUsedTotal ?? "—"}</span></p>
          </div>
          <Button onClick={() => navigate("/admin/dashboard", { replace: true })}>Back to Dashboard</Button>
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
        <ProcessingIndicator active={processing} />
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
