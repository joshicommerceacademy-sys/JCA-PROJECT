import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { toast } from "sonner"
import { AlertTriangle, ListChecks } from "lucide-react"
import { studentApi } from "@/api/studentApi"
import { getErrorMessage } from "@/api/client"
import { useDisableCopy } from "@/hooks/useDisableCopy"
import { initServerClock, serverNow } from "@/lib/serverClock"
import { getExamWindow } from "@/lib/examWindow"
import { formatDate, formatDuration } from "@/lib/formatDate"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog"
import { useBlockBack } from "@/hooks/useBlockBack"
import { SelectionBanner, saveSelection } from "@/components/student/SelectionBanner"
import { getChosenLanguage } from "@/lib/examLanguage"

export default function StudentExamSummary() {
  useDisableCopy()
  const navigate = useNavigate()
  const chosenLanguage = getChosenLanguage()
  const { data, isLoading, error } = useQuery({
    queryKey: ["student-instructions", chosenLanguage],
    queryFn: () => studentApi.instructions(chosenLanguage),
  })
  const [starting, setStarting] = React.useState(false)
  const [earlyError, setEarlyError] = React.useState<string | null>(null)
  const [resumeConfirm, setResumeConfirm] = React.useState(false)

  useBlockBack()
  React.useEffect(() => {
    initServerClock()
  }, [])
  // A Multiple Language exam must not show the whole paper: go and choose the language first.
  React.useEffect(() => {
    if (data && data.multiLanguageEnabled && !data.resuming && !chosenLanguage) {
      navigate("/student/language", { replace: true, state: { passwordVerified: true } })
    }
  }, [data, chosenLanguage, navigate])
  React.useEffect(() => {
    if (data) saveSelection({ examName: data.exam.name, logoUrl: data.exam.logoUrl ?? null, rollNumber: data.student.rollNumber })
  }, [data])

  async function enterFullscreenAndStart() {
    try {
      await document.documentElement.requestFullscreen?.()
    } catch {
      // fall through — checked below via document.fullscreenElement
    }
    // Some phone browsers (e.g. iPhone Safari) have no Fullscreen API at all - do not block them.
    const fullscreenSupported = typeof document.documentElement.requestFullscreen === "function"
    if (fullscreenSupported && !document.fullscreenElement) {
      toast.error("Fullscreen is required to start the exam. Please allow fullscreen and try again.")
      setStarting(false)
      return
    }
    navigate("/student/exam")
  }

  async function handleStart() {
    if (!data) return
    setStarting(true)

    if (data.resuming && !resumeConfirm) {
      // The exam was already initiated for this candidate — tell them before continuing.
      setResumeConfirm(true)
      setStarting(false)
      return
    }
    if (data.resuming) {
      setResumeConfirm(false)
      await enterFullscreenAndStart()
      return
    }

    const { start: startDateTime } = getExamWindow({
      exam_date: data.exam.examDate,
      start_time: data.exam.startTime,
      duration_minutes: data.exam.durationMinutes,
    })
    if (serverNow() < startDateTime.getTime()) {
      setEarlyError(
        `This exam hasn't started yet. It is scheduled to begin on ${formatDate(data.exam.examDate)} at ${data.exam.startTime}.`
      )
      setStarting(false)
      return
    }

    await enterFullscreenAndStart()
  }

  if (isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <Skeleton className="h-96 w-full max-w-2xl" />
      </div>
    )
  }

  if (error || !data) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-4 text-center">
        <AlertTriangle className="size-10 text-destructive" />
        <p className="font-medium">{getErrorMessage(error)}</p>
        <Button onClick={() => navigate("/student/login")}>Back to Login</Button>
      </div>
    )
  }

  return (
    <div className="flex min-h-svh flex-col bg-background select-none no-callout"><SelectionBanner />
      <div className="flex flex-col items-center gap-6 bg-background p-4 py-10">
        <Card className="w-full max-w-2xl">
          <CardHeader>
            <CardTitle className="text-2xl">{data.exam.name}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 rounded-lg border bg-muted/30 p-4 text-sm">
              <div>
                <p className="text-muted-foreground">Candidate</p>
                <p className="font-medium">{data.student.fullName}</p>
              </div>
              {/* The language the paper is in: the chosen one, or - when the exam has no language choice - the exam's language */}
              {(data.languageLabel || data.language) && (
                <div>
                  <p className="text-muted-foreground">Language</p>
                  <p className="font-medium">{data.languageLabel || data.language}</p>
                </div>
              )}
              <div className="flex items-center gap-2">
                <ListChecks className="size-4 text-primary" />
                <div>
                  <p className="text-muted-foreground">Total Questions</p>
                  <p className="font-medium">{data.totalQuestions}</p>
                </div>
              </div>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-semibold">Subject-wise Breakdown</h3>
              <div className="overflow-hidden rounded-lg border">
                {data.sections.map((s, i) => (
                  <div
                    key={s.label + i}
                    className="flex items-center justify-between border-b px-4 py-2 text-sm last:border-b-0 odd:bg-muted/20"
                  >
                    <span>{s.label}</span>
                    <span className="font-medium">{s.questionCount} question{s.questionCount === 1 ? "" : "s"}</span>
                  </div>
                ))}
                {data.sections.length === 0 && (
                  <div className="px-4 py-3 text-sm text-muted-foreground">No subject sections for this exam.</div>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-1 items-center justify-center bg-background p-6">
        <Button size="lg" onClick={handleStart} disabled={starting}>
          {data.resuming ? "Resume Exam" : "Start Exam"}
        </Button>
      </div>

      <Dialog open={resumeConfirm} onOpenChange={setResumeConfirm}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-destructive" /> Exam Already Started
            </DialogTitle>
            <DialogDescription>
              This exam has already been started for you. Your {data.answeredCount ?? 0} saved answer(s) are kept and you have {formatDuration(data.remainingSeconds)} left. Continue to resume it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setResumeConfirm(false)}>Cancel</Button>
            <Button onClick={handleStart}>Resume Exam</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!earlyError} onOpenChange={(open) => !open && setEarlyError(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="size-5 text-destructive" /> Exam Not Started Yet
            </DialogTitle>
            <DialogDescription>{earlyError}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button onClick={() => setEarlyError(null)}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
