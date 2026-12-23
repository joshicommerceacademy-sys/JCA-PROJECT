import * as React from "react"
import { useNavigate } from "react-router-dom"
import axios from "axios"
import { AlertTriangle, Clock, CheckCircle2, WifiOff, RefreshCw, Maximize, ChevronDown } from "lucide-react"
import { studentApi, type AttemptStart, type AttemptResult } from "@/api/studentApi"
import { describeDevice, getDeviceIp } from "@/lib/deviceInfo"
import { getErrorMessage } from "@/api/client"
import { useStudentAuth } from "@/context/StudentAuthContext"
import { useDisableCopy } from "@/hooks/useDisableCopy"
import { initServerClock, serverNow, syncServerClock } from "@/lib/serverClock"
import { Button } from "@/components/ui/button"
import { useBlockBack } from "@/hooks/useBlockBack"
import { Card } from "@/components/ui/card"
import { readSelection, saveSelection } from "@/components/student/SelectionBanner"
import { useConnection } from "@/hooks/useConnection"
import { setAfterLogoutPath } from "@/lib/afterLogout"
import { toast } from "sonner"
import { formatDuration } from "@/lib/formatDate"
import { cn } from "@/lib/utils"
import { ExamBrand } from "@/components/student/ExamBrand"
import ExamCalculator from "@/components/student/ExamCalculator"
import { QuestionText } from "@/components/QuestionText"
import { savePendingSubmit, clearPendingSubmit, setActiveAttempt } from "@/lib/pendingSubmit"
import { getChosenLanguage, clearChosenLanguage } from "@/lib/examLanguage"

const OPTIONS = ["A", "B", "C", "D"] as const

// Everything the device knows about this attempt is mirrored to localStorage, so answers recorded
// while the connection is down are never lost and can still be delivered once it returns.
interface LocalExamState {
  answers: Record<number, string>
  pending: number[]
}
const localKey = (attemptId: number) => `jca_exam_local_${attemptId}`
function readLocal(attemptId: number): LocalExamState | null {
  try {
    const raw = localStorage.getItem(localKey(attemptId))
    return raw ? (JSON.parse(raw) as LocalExamState) : null
  } catch {
    return null
  }
}
function writeLocal(attemptId: number, state: LocalExamState) {
  try { localStorage.setItem(localKey(attemptId), JSON.stringify(state)) } catch { /* storage full / blocked */ }
}
function clearLocal(attemptId: number) {
  try { localStorage.removeItem(localKey(attemptId)) } catch { /* ignore */ }
}

// A request that never got an answer from the server (connection lost) or hit a server fault -
// worth retrying. Anything else is a definite answer from the server.
function isRetryable(error: unknown) {
  if (!axios.isAxiosError(error)) return false
  if (!error.response) return true
  return error.response.status >= 500 || error.response.status === 429
}

const formatTime = formatDuration

export default function StudentExam() {
  useBlockBack()
  const navigate = useNavigate()
  const { logout } = useStudentAuth()
  const [attempt, setAttempt] = React.useState<AttemptStart | null>(null)
  useDisableCopy(attempt ? attempt.security.disableCopyEnabled : true)
  const maxWarnings = attempt?.security.maxWarnings ?? 1
  const [loadError, setLoadError] = React.useState<string | null>(null)
  const [answers, setAnswers] = React.useState<Record<number, string>>({})
  const [visited, setVisited] = React.useState<Set<number>>(new Set())
  // Which subject section is open, and which question index within each section was
  // last viewed (so switching subjects and coming back doesn't reset your place).
  const [activeSection, setActiveSection] = React.useState(0)
  const [positions, setPositions] = React.useState<number[]>([])
  const [remaining, setRemaining] = React.useState(0)
  const [clockNow, setClockNow] = React.useState(Date.now())
  // False until the countdown has ticked once, so "Done Exam" can never show before the timer is running.
  const [timerReady, setTimerReady] = React.useState(false)
  const [submitting, setSubmitting] = React.useState(false)
  const [view, setView] = React.useState<"exam" | "confirm" | "thankyou">("exam")
  // True while the finished exam is held on this device waiting for the connection to come back.
  const [submitPending, setSubmitPending] = React.useState(false)

  // After the Thank You message, send the candidate back to the Roll Number Selection page of the same exam, ready for the
  // next candidate (the exam and its logo stay selected; the previous roll number is forgotten).
  const goToRollSelection = React.useCallback(() => {
    // The button click is allowed to (re)enter fullscreen, so the next page is fullscreen as well.
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {})
    const examId = attemptRef.current?.exam.id ?? readSelection().examId
    clearChosenLanguage()
    saveSelection({ rollNumber: undefined })
    const target = examId ? `/student/login/roll?examId=${examId}` : "/student/login"
    // Signing out empties the session, and the protected route would then send the candidate to the Select Exam page.
    // Remember where to go, so the Roll Number Selection page wins.
    setAfterLogoutPath(target)
    logout()
    navigate(target, { replace: true })
  }, [logout, navigate])
  // (No automatic redirect: the candidate stays on the Thank You page until they click the button.)
  const [, setResult] = React.useState<AttemptResult | null>(null)
  const [showResumeScreen, setShowResumeScreen] = React.useState(false)
  const tabHideCount = React.useRef(0)
  const fullscreenExitCount = React.useRef(0)
  const submittingRef = React.useRef(false)
  // Connection: the red indicator in the header shows when the server cannot be reached; clicking it tries to reconnect.
  const conn = useConnection()
  const isOnline = conn.online
  // While the connection is down the countdown is frozen (the server pauses the exam clock too, and adds the lost time back).
  const isOnlineRef = React.useRef(true)
  isOnlineRef.current = isOnline
  const manualSync = React.useRef(false)
  const syncNowRef = React.useRef<() => void>(() => {})
  const attemptRef = React.useRef<AttemptStart | null>(null)
  const [pendingIds, setPendingIds] = React.useState<Set<number>>(new Set())
  const answersRef = React.useRef<Record<number, string>>({})
  const pendingRef = React.useRef<Set<number>>(new Set())
  const flushingRef = React.useRef(false)
  const deliveringRef = React.useRef(false)
  const attemptIdRef = React.useRef<number | null>(null)
  const submitReasonRef = React.useRef("manual")
  // The question the candidate is on (1-based, across sections): sent with suspicious-activity reports.
  // Phones: the 200-number question palette is folded away so the question itself is on top; the button below opens it.
  const [paletteOpen, setPaletteOpen] = React.useState(false)
  const mainRef = React.useRef<HTMLElement | null>(null)
  const currentQuestionRef = React.useRef(0)
  const submitQuestionRef = React.useRef(0)

  React.useEffect(() => {
    initServerClock()
    studentApi
      .startAttempt(getChosenLanguage())
      .then((data) => {
        attemptIdRef.current = data.attemptId
        setAttempt(data)
        // Answers this device recorded earlier (e.g. while offline) win over what the server has.
        const local = readLocal(data.attemptId)
        const merged = { ...(data.answers as unknown as Record<number, string>), ...(local?.answers || {}) }
        const stillPending = new Set<number>(local?.pending || [])
        // An answer cleared on this device that the server did not hear about yet stays cleared.
        for (const id of local?.pending || []) {
          if (!(local?.answers || {})[id]) delete merged[id]
        }
        for (const [id, option] of Object.entries(merged)) {
          if ((data.answers as unknown as Record<number, string>)[Number(id)] !== option) stillPending.add(Number(id))
        }
        answersRef.current = merged
        pendingRef.current = stillPending
        setPendingIds(new Set(stillPending))
        setAnswers(merged)
        setPositions(new Array(data.sections.length).fill(0))
        if (data.sections[0]?.questions[0]) setVisited(new Set([data.sections[0].questions[0].id]))
      })
      .catch((error) => setLoadError(getErrorMessage(error)))
  }, [])

  // Network resilience. The exam keeps running with no connection: every answer is kept on this
  // device, queued, and pushed to the server (in one batch) as soon as the connection is back. The
  // final submit also carries every answer, so nothing recorded offline is lost.
  React.useEffect(() => {
    answersRef.current = answers
  }, [answers])

  React.useEffect(() => { attemptRef.current = attempt }, [attempt])

  // Mirror answers + queue to localStorage.
  React.useEffect(() => {
    if (!attempt) return
    writeLocal(attempt.attemptId, { answers, pending: [...pendingIds] })
  }, [attempt, answers, pendingIds])

  const markPending = React.useCallback((questionId: number) => {
    pendingRef.current.add(questionId)
    setPendingIds(new Set(pendingRef.current))
  }, [])

  const flushPending = React.useCallback(async () => {
    if (flushingRef.current || pendingRef.current.size === 0) return
    flushingRef.current = true
    // null = the answer was cleared on this device (Clear Response)
    const sent: Record<number, string | null> = {}
    for (const id of pendingRef.current) sent[id] = answersRef.current[id] ?? null
    try {
      await studentApi.syncAnswers(sent)
      // Only clear entries that were not changed again while the request was in flight.
      for (const [id, option] of Object.entries(sent)) {
        if ((answersRef.current[Number(id)] ?? null) === option) pendingRef.current.delete(Number(id))
      }
      setPendingIds(new Set(pendingRef.current))
    } catch {
      // still offline (or the server is busy) - the next pass retries
    } finally {
      flushingRef.current = false
    }
  }, [])

  // Offline: the exam keeps running (answers are saved on this device). Back online (after the click): fetch the server's deadline and push queued answers.
  React.useEffect(() => {
    if (!isOnline) return
    syncNowRef.current()
    flushPending()
  }, [isOnline, flushPending])

  // The moment the device is back online: push the queued answers at once (and fetch the server's deadline).
  React.useEffect(() => {
    const onBack = () => { syncNowRef.current(); flushPending() }
    window.addEventListener("online", onBack)
    return () => window.removeEventListener("online", onBack)
  }, [flushPending])

  React.useEffect(() => {
    if (!attempt) return
    setActiveAttempt(attempt.attemptId)
    return () => setActiveAttempt(null)
  }, [attempt])

  React.useEffect(() => {
    // Queued answers are synced automatically in the background as soon as the network works again (the red indicator
    // is a separate, manual reconnect for the timer). Nothing is lost: they stay on this device until the server has them.
    if (pendingIds.size === 0) return
    const interval = setInterval(flushPending, 5000)
    return () => clearInterval(interval)
  }, [pendingIds.size, flushPending])

  // Sends the final submit (with every answer held on this device). If the connection is down the
  // finished exam stays on this device and delivery is retried until it goes through - the exam is
  // complete for the candidate either way.
  // Every answer on this device, plus null for the ones cleared here that the server has not been told about yet.
  const answersWithClears = React.useCallback(() => {
    const all: Record<number, string | null> = { ...answersRef.current }
    for (const id of pendingRef.current) if (!answersRef.current[id]) all[id] = null
    return all
  }, [])

  const deliverSubmit = React.useCallback(async () => {
    if (deliveringRef.current) return
    deliveringRef.current = true
    try {
      const data = await studentApi.submitAttempt(submitReasonRef.current, answersWithClears(), submitQuestionRef.current || undefined)
      if (attemptIdRef.current) clearLocal(attemptIdRef.current)
      clearPendingSubmit()
      // (Stays in fullscreen: the Thank You page and the Roll Number Selection page after it are fullscreen too.)
      setResult(data)
      setSubmitPending(false)
      setView("thankyou")
    } catch (error) {
      setView("thankyou")
      // Retryable: stay on the "waiting for connection" screen and keep trying. Anything else is a
      // definite answer (e.g. the session ended) - the server finalises the attempt on its own.
      const retry = isRetryable(error)
      setSubmitPending(retry)
      if (!retry) clearPendingSubmit()
      if (retry && attemptIdRef.current) {
        // Survives closing / reloading the page: delivered later by the app-level retry (see App.tsx).
        savePendingSubmit({
          token: localStorage.getItem("jca_student_token") || "",
          reason: submitReasonRef.current,
          answers: answersWithClears(),
          attemptId: attemptIdRef.current,
          offlineAt: new Date(serverNow()).toISOString(),
        })
      }
    } finally {
      deliveringRef.current = false
    }
  }, [])

  const submit = React.useCallback(
    async (reason: string) => {
      if (submittingRef.current) return
      submittingRef.current = true
      setSubmitting(true)
      submitReasonRef.current = reason
      submitQuestionRef.current = currentQuestionRef.current
      // Write-ahead: the finished exam is stored on this device BEFORE the first send. If the connection hangs, the
      // window is closed or the power goes, the app still delivers it (with every answer) the moment the device is
      // online again. It is removed only after the server has confirmed it.
      if (attemptIdRef.current) {
        savePendingSubmit({
          token: localStorage.getItem("jca_student_token") || "",
          reason,
          answers: answersWithClears(),
          attemptId: attemptIdRef.current,
          offlineAt: new Date(serverNow()).toISOString(),
        })
      }
      await deliverSubmit()
    },
    [deliverSubmit]
  )

  React.useEffect(() => {
    if (!submitPending) return
    const interval = setInterval(deliverSubmit, 4000)
    window.addEventListener("online", deliverSubmit)
    return () => {
      clearInterval(interval)
      window.removeEventListener("online", deliverSubmit)
    }
  }, [submitPending, deliverSubmit])

  const submitDelayMs = Math.max(0, Number(attempt?.exam.submitButtonAfterMinutes || 0)) * 60_000
  // Done Exam appears only after THIS candidate has really spent the set time on the exam (e.g. 175 of 180 minutes),
  // whatever time the batch started: the smaller of (time since their own start) and (duration - time left), so a late
  // login or a Reappear never makes it appear early. Never before the countdown is running.
  const sinceStartMs = attempt ? clockNow - new Date(attempt.startedAt).getTime() : 0
  const usedMs = attempt ? Math.min(sinceStartMs, attempt.exam.durationMinutes * 60_000 - remaining * 1000) : 0
  const manualSubmitAllowed = !!attempt && timerReady && (submitDelayMs <= 0 || usedMs >= submitDelayMs || remaining <= 0)

  // Timer
  React.useEffect(() => {
    if (!attempt) return
    const endsAt = new Date(attempt.endsAt).getTime()
    const tick = () => {
      const secs = Math.max(0, Math.round((endsAt - serverNow()) / 1000))
      setRemaining(secs)
      setTimerReady(true)
      setClockNow(serverNow())
      if (secs <= 0) submit("timeout")
    }
    tick()
    const interval = setInterval(tick, 1000)
    return () => clearInterval(interval)
  }, [attempt, submit])

  // Timer sync: every 5 seconds the server's deadline and clock are fetched again, so the countdown
  // always shows the real time left (also after a reappear or restart).
  React.useEffect(() => {
    if (!attempt) return
    let stopped = false
    const sync = async () => {
      // Offline: no background attempts - only the click on the red indicator reconnects.
      if (!isOnlineRef.current && !manualSync.current) return
      manualSync.current = false
      const sentAt = Date.now()
      try {
        const t = await studentApi.timer()
        if (stopped) return
        syncServerClock(t.now, sentAt, Date.now())
        setAttempt((prev) =>
          prev && Math.abs(new Date(prev.endsAt).getTime() - new Date(t.endsAt).getTime()) > 1000 ? { ...prev, endsAt: t.endsAt } : prev
        )
        conn.reportSuccess()
      } catch {
        // No answer: after two misses in a row the red indicator appears and the countdown freezes.
        conn.reportFailure()
      }
    }
    syncNowRef.current = () => { if (!stopped) { manualSync.current = true; sync() } }
    sync()
    const id = setInterval(sync, 5000)
    return () => { stopped = true; clearInterval(id) }
  }, [attempt?.attemptId])

  // Tells the server which device the exam is being taken on (once per attempt).
  const deviceReportedFor = React.useRef<number | null>(null)
  React.useEffect(() => {
    if (!attempt || deviceReportedFor.current === attempt.attemptId) return
    deviceReportedFor.current = attempt.attemptId
    Promise.all([describeDevice(), getDeviceIp()]).then(([device, localIp]) => studentApi.reportDevice(device, localIp)).catch(() => {})
  }, [attempt])

  // (The screen is kept awake by ProtectedStudentRoute for the whole signed-in session - see hooks/useKeepAwake.ts.)

  // Anti-cheat: tab switching. Offenses up to maxWarnings (Settings page, default 1): kick
  // the candidate to a dedicated full-screen "resume" interstitial they must click through
  // (re-entering fullscreen) to continue — the exam timer keeps running the whole time. The
  // offense after that auto-submits. maxWarnings = 0 means the very first switch auto-submits.
  React.useEffect(() => {
    function handleVisibility() {
      if (document.hidden && attempt && !submittingRef.current) {
        tabHideCount.current += 1
        if (tabHideCount.current <= maxWarnings) {
          studentApi.reportSecurityEvent("tab_switch", currentQuestionRef.current || undefined)
          setShowResumeScreen(true)
        } else {
          submit("tab_switch")
        }
      }
    }
    document.addEventListener("visibilitychange", handleVisibility)
    return () => document.removeEventListener("visibilitychange", handleVisibility)
  }, [attempt, submit, maxWarnings])

  // Anti-cheat: exiting fullscreen without switching tabs (e.g. pressing Escape). Guarded
  // against document.hidden / showResumeScreen so a tab switch - which also exits fullscreen
  // in most browsers - is only counted once, by the tab-switch handler above. Same
  // maxWarnings threshold as the tab-switch handler. The candidate just gets the plain
  // "return to fullscreen" screen - no counts or warnings are shown.
  React.useEffect(() => {
    function handleFullscreenChange() {
      if (!document.fullscreenElement && attempt && view !== "thankyou" && !submittingRef.current && !document.hidden && !showResumeScreen) {
        fullscreenExitCount.current += 1
        if (fullscreenExitCount.current <= maxWarnings) {
          studentApi.reportSecurityEvent("fullscreen_exit", currentQuestionRef.current || undefined)
          setShowResumeScreen(true)
        } else {
          submit("fullscreen_exit")
        }
      }
    }
    document.addEventListener("fullscreenchange", handleFullscreenChange)
    return () => document.removeEventListener("fullscreenchange", handleFullscreenChange)
  }, [attempt, submit, showResumeScreen, maxWarnings, view])

  // Thank You page: make sure it is fullscreen (a timed-out / forced submit may have left fullscreen; browsers may ask for a click first).
  React.useEffect(() => {
    if (view === "thankyou" && !document.fullscreenElement) document.documentElement.requestFullscreen?.().catch(() => {})
  }, [view])

  function handleResumeFromTabSwitch() {
    setShowResumeScreen(false)
    document.documentElement.requestFullscreen?.().catch(() => {})
  }

  // Anti-cheat: right-click + devtools shortcuts
  React.useEffect(() => {
    function handleContextMenu(e: MouseEvent) {
      e.preventDefault()
    }
    function handleKeyDown(e: KeyboardEvent) {
      const isDevtoolsShortcut =
        e.key === "F12" ||
        (e.ctrlKey && e.shiftKey && e.key === "I") ||
        (e.ctrlKey && (e.key === "u" || e.key === "s"))
      if (isDevtoolsShortcut) {
        e.preventDefault()
        if (attempt && !submittingRef.current) submit("devtools")
        return
      }
      // Block the keyboard shortcuts for reloading the page (F5, Ctrl/Cmd+R, Ctrl+Shift+R) and
      // for navigating back/forward (Alt+Left/Right, Backspace outside a text field). This cannot
      // stop the browser's own reload/back buttons or menu - no website can - but it removes the
      // accidental, most common ways a candidate reloads mid-exam.
      const isReloadShortcut =
        e.key === "F5" ||
        ((e.ctrlKey || e.metaKey) && (e.key === "r" || e.key === "R")) ||
        ((e.altKey) && (e.key === "ArrowLeft" || e.key === "ArrowRight"))
      if (isReloadShortcut) {
        e.preventDefault()
        toast.error("Reload is disabled during the exam.")
      }
    }
    document.addEventListener("contextmenu", handleContextMenu)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("contextmenu", handleContextMenu)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [attempt, submit])

  // Warn before the browser's own reload/close controls are used (the one thing a page can still do -
  // it cannot silently block them). If a reload does happen anyway, fullscreen is lost by the browser
  // itself; the effect below asks to return to it as a normal resume, not as a counted violation.
  React.useEffect(() => {
    function handleBeforeUnload(e: BeforeUnloadEvent) {
      if (!attempt || submittingRef.current || view === "thankyou") return
      e.preventDefault()
      e.returnValue = ""
    }
    window.addEventListener("beforeunload", handleBeforeUnload)
    return () => window.removeEventListener("beforeunload", handleBeforeUnload)
  }, [attempt, view])

  // If the exam page is opened or reloaded and the browser isn't in fullscreen (a reload always
  // drops fullscreen - that is enforced by the browser, not this site), show the plain "Resume in
  // Fullscreen" screen once, without counting it as a fullscreen-exit offense.
  React.useEffect(() => {
    if (attempt && view === "exam" && !document.fullscreenElement && !showResumeScreen) {
      setShowResumeScreen(true)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt, view])

  function selectAnswer(questionId: number, option: string) {
    answersRef.current = { ...answersRef.current, [questionId]: option }
    setAnswers((prev) => ({ ...prev, [questionId]: option }))
    studentApi.saveAnswer(questionId, option).catch((error) => {
      if (axios.isAxiosError(error) && error.response?.data?.code === "ATTEMPT_CLOSED") {
        // The exam was ended (e.g. stopped by the administrator) - nothing more can be saved.
        setView("thankyou")
        return
      }
      // No connection (or a server hiccup): keep the answer on this device and queue it - the
      // periodic flush, the `online` event and the final submit all deliver it.
      markPending(questionId)
    })
  }

  // "Clear Response": the selected option of this question is removed, as if it had never been answered.
  function clearAnswer(questionId: number) {
    if (!answersRef.current[questionId]) return
    const rest = { ...answersRef.current }
    delete rest[questionId]
    answersRef.current = rest
    setAnswers((prev) => {
      const next = { ...prev }
      delete next[questionId]
      return next
    })
    studentApi.clearAnswer(questionId).catch((error) => {
      if (axios.isAxiosError(error) && error.response?.data?.code === "ATTEMPT_CLOSED") {
        setView("thankyou")
        return
      }
      // No connection: remembered on this device and delivered with the next sync / the final submit.
      markPending(questionId)
    })
  }

  // Click on the red indicator: try to reach the server right now.
  async function handleReconnect() {
    const ok = await conn.reconnect()
    if (ok) {
      toast.success("Connected again. Your saved answers are synced.")
      syncNowRef.current()
      flushPending()
    } else {
      toast.error("Still no connection. Check your Wi-Fi / network cable and try again.")
    }
  }

  function goTo(sectionIndex: number, questionIndex: number) {
    if (!attempt) return
    setActiveSection(sectionIndex)
    setPositions((prev) => {
      const next = [...prev]
      next[sectionIndex] = questionIndex
      return next
    })
    const questionId = attempt.sections[sectionIndex].questions[questionIndex]?.id
    if (questionId) setVisited((prev) => new Set(prev).add(questionId))
  }

  if (loadError) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-3 p-4 text-center">
        <AlertTriangle className="size-10 text-destructive" />
        <p className="font-medium">{loadError}</p>
        <Button onClick={() => { logout(); navigate("/student/login") }}>Back to Login</Button>
      </div>
    )
  }

  if (!attempt || positions.length === 0) {
    return <div className="flex min-h-svh items-center justify-center text-muted-foreground">Loading exam...</div>
  }

  const sections = attempt.sections
  const flatQuestions = sections.flatMap((s) => s.questions)
  const totalQuestions = flatQuestions.length
  const answeredCount = Object.keys(answers).length
  const activeSectionData = sections[activeSection]
  const currentIndex = positions[activeSection]
  const question = activeSectionData.questions[currentIndex]
  currentQuestionRef.current = sections.slice(0, activeSection).reduce((n, s) => n + s.questions.length, 0) + (currentIndex ?? 0) + 1
  const isLastQuestionInSection = currentIndex === activeSectionData.questions.length - 1
  const isLastSection = activeSection === sections.length - 1
  const isVeryLast = isLastQuestionInSection && isLastSection
  const isVeryFirst = activeSection === 0 && currentIndex === 0

  function goPrevious() {
    if (currentIndex > 0) {
      goTo(activeSection, currentIndex - 1)
    } else if (activeSection > 0) {
      goTo(activeSection - 1, sections[activeSection - 1].questions.length - 1)
    }
  }

  function goNext() {
    if (currentIndex < activeSectionData.questions.length - 1) {
      goTo(activeSection, currentIndex + 1)
    } else if (activeSection < sections.length - 1) {
      goTo(activeSection + 1, 0)
    }
  }

  if (showResumeScreen) {
    return (
      <div className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background p-4 text-center select-none no-callout">
        <div className="flex size-16 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertTriangle className="size-8" />
        </div>
        <h1 className="text-2xl font-semibold">You Left the Exam</h1>
        <p className="max-w-md text-muted-foreground">
          Click below to return to fullscreen and continue your exam.
        </p>
        <div className="mt-2 flex items-center gap-2 rounded-lg border px-4 py-2 font-sans text-base font-semibold tabular-nums" lang="en" style={{ fontFeatureSettings: '"zero" 0' }}>
          <Clock className="size-4" /> {formatTime(remaining)}
        </div>
        <Button onClick={handleResumeFromTabSwitch}>
          <Maximize className="size-4" /> Resume in Fullscreen
        </Button>
      </div>
    )
  }

  if (view === "thankyou") {
    return (
      <div className="flex min-h-svh flex-col bg-background select-none no-callout">
        {attempt && <ExamBrand name={attempt.exam.name} logoUrl={attempt.exam.logoUrl} />}
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-4 text-center">
        <div className="flex size-16 items-center justify-center rounded-full bg-success/10 text-success">
          <CheckCircle2 className="size-8" />
        </div>
        <h1 className="text-2xl font-semibold">Your exam has been submitted successfully.</h1>

        <Button size="lg" onClick={goToRollSelection}>Thank you</Button>
        </div>
      </div>
    )
  }

  if (view === "confirm") {
    return (
      <div className="flex min-h-svh flex-col bg-background p-0 text-center select-none no-callout">
        {attempt && <ExamBrand name={attempt.exam.name} logoUrl={attempt.exam.logoUrl} />}
        <div className="flex flex-1 flex-col items-center justify-center gap-4 p-4">
        <AlertTriangle className="size-14 text-warning-foreground" />
        <h1 className="text-2xl font-semibold">Final Warning</h1>
        <div className="w-full max-w-lg overflow-hidden rounded-lg border bg-card text-left">
          <table className="w-full text-sm">
            <thead className="bg-muted/60">
              <tr>
                <th className="px-3 py-2 text-left font-semibold">Subject</th>
                <th className="px-3 py-2 text-right font-semibold">Answered questions</th>
                <th className="px-3 py-2 text-right font-semibold">Total questions</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((sec) => (
                <tr key={sec.label} className="border-t">
                  <td className="px-3 py-2">{sec.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sec.questions.filter((q) => answers[q.id]).length}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{sec.questions.length}</td>
                </tr>
              ))}
              {sections.length > 1 && (
                <tr className="border-t bg-muted/40 font-semibold">
                  <td className="px-3 py-2">Total</td>
                  <td className="px-3 py-2 text-right tabular-nums">{answeredCount}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{totalQuestions}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-2 flex gap-3">
          <Button variant="outline" onClick={() => setView("exam")}>Return to Exam</Button>
          <Button disabled={submitting || !manualSubmitAllowed} onClick={() => submit("manual")}>
            {submitting ? "Submitting..." : "Submit"}
          </Button>
        </div>
        </div>
      </div>
    )
  }

  return (
    <div className="flex h-svh flex-col overflow-hidden bg-muted/30 select-none no-callout">
      <ExamBrand name={attempt.exam.name} logoUrl={attempt.exam.logoUrl} />
      {attempt.exam.calculatorAllowed && <ExamCalculator />}
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b bg-background px-3 py-2 sm:px-6 [@media(max-height:500px)]:gap-y-0 [@media(max-height:500px)]:py-1">
        <div className="flex min-w-0 max-w-full items-center gap-3 sm:gap-4">
          {attempt.exam.showPhotoSignature && (
            <div className="flex shrink-0 items-center gap-2 sm:gap-3 [@media(max-height:500px)]:hidden">
              {attempt.student.photoUrl && (
                <img src={attempt.student.photoUrl} alt="Candidate photo" className="h-14 w-auto max-w-[64px] rounded border object-cover sm:h-[78px] sm:max-w-[90px]" />
              )}
              {attempt.student.signatureUrl && (
                <img src={attempt.student.signatureUrl} alt="Candidate signature" className="h-10 w-auto max-w-[110px] rounded border bg-white object-fill sm:h-14 sm:max-w-[180px]" />
              )}
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate text-sm leading-tight">
              <span className="mr-1 font-normal text-muted-foreground">Name:</span>
              <span className="font-semibold">{attempt.student.fullName}</span>
            </p>
            <p className="font-mono text-xs leading-tight">
              <span className="mr-1 font-sans font-normal text-muted-foreground">Roll No:</span>
              {attempt.student.rollNumber}
            </p>
          </div>
        </div>
        <div className="flex w-full items-center justify-between gap-2 sm:mr-[10%] sm:w-auto sm:justify-end sm:gap-8">
        <div
          className={cn(
            "flex items-center gap-1.5 rounded-xl border-2 bg-transparent px-3 py-1 font-sans text-xl font-extrabold tabular-nums transition-colors sm:px-5 sm:text-3xl [@media(max-height:500px)]:py-0 [@media(max-height:500px)]:text-xl",
            remaining <= 60
              ? "animate-pulse border-destructive text-destructive"
              : remaining <= 300
                ? "border-warning text-warning"
                : "border-primary text-primary"
          )}
        >
          <Clock className="size-5 sm:size-7" /> {formatTime(remaining)}
        </div>
        {/* Display only the seat number; never expose the seating-disabled status on the exam page. */}
        <div className="flex min-w-0 items-center justify-center gap-2 rounded-xl border-2 border-primary bg-transparent px-2 py-1 text-primary sm:px-5">
          <span className="whitespace-nowrap text-xs font-semibold sm:text-lg">Seat No:</span>
          {attempt.student.seatNumber && (
            <span className="font-mono text-lg font-extrabold tabular-nums sm:text-3xl">{attempt.student.seatNumber}</span>
          )}
        </div>
        </div>
        {!isOnline && (
          <button
            type="button"
            onClick={handleReconnect}
            disabled={conn.reconnecting}
            title="No connection - click to reconnect"
            className="flex shrink-0 items-center gap-1.5 rounded-full bg-destructive px-3 py-1.5 text-xs font-semibold text-white shadow animate-pulse hover:opacity-90 disabled:animate-none"
          >
            {conn.reconnecting ? <RefreshCw className="size-4 animate-spin" /> : <WifiOff className="size-4" />}
            {conn.reconnecting ? "Reconnecting…" : "Offline - click to reconnect"}
          </button>
        )}
      </header>

      <div className={cn("flex flex-1 flex-col gap-3 overflow-y-auto p-3 pb-10 sm:flex-row sm:gap-4 sm:overflow-hidden sm:p-4 sm:pb-4")}>
        <aside className="order-2 flex w-full shrink-0 flex-col sm:order-none sm:w-56 sm:overflow-hidden lg:w-64">
          <Card className="flex flex-col p-3 sm:h-full sm:overflow-hidden sm:p-4">
            {/* Everything above the grid - section tabs and the Answered/Not Answered/Visited key -
                stays fixed in place; only the numbered question grid below scrolls. */}
            <button
              type="button"
              onClick={() => setPaletteOpen((v) => !v)}
              aria-expanded={paletteOpen}
              className="flex w-full items-center justify-between gap-2 text-sm font-semibold sm:hidden"
            >
              <span>
                Question Palette{" "}
                <span className="font-normal text-muted-foreground">
                  · {sections.reduce((n, sec) => n + sec.questions.filter((q) => answers[q.id]).length, 0)}/{sections.reduce((n, sec) => n + sec.questions.length, 0)} answered
                </span>
              </span>
              <ChevronDown className={cn("size-4 shrink-0 transition-transform", paletteOpen && "rotate-180")} />
            </button>
            <div className={cn("mt-3 flex-col sm:mt-0 sm:flex sm:min-h-0 sm:flex-1", paletteOpen ? "flex" : "hidden")}>
            <div className="shrink-0">
              {sections.length > 1 && (
                <>
                  <div className="flex gap-1 overflow-x-auto sm:flex-col">
                    {sections.map((s, i) => (
                      <button
                        key={s.id}
                        onClick={() => goTo(i, positions[i])}
                        className={cn(
                          "shrink-0 rounded-md px-3 py-2 text-left text-sm transition-colors",
                          i === activeSection ? "bg-primary font-medium text-primary-foreground" : "text-muted-foreground hover:bg-muted"
                        )}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                  <div className="my-3 border-t" />
                </>
              )}

              {(() => {
                const qs = activeSectionData.questions
                const attempted = qs.filter((q) => answers[q.id]).length
                const visitedOnly = qs.filter((q, i) => !answers[q.id] && i !== currentIndex && visited.has(q.id)).length
                const notAnswered = qs.length - attempted
                return (
                  <div className="mb-3 flex flex-col gap-1.5 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-success" />Answered <b className="tabular-nums text-foreground">({attempted})</b></span>
                    <span className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full border" />Not Answered <b className="tabular-nums text-foreground">({notAnswered})</b></span>
                    <span className="flex items-center gap-1.5"><span className="inline-block size-2.5 rounded-full bg-warning" />Visited <b className="tabular-nums text-foreground">({visitedOnly})</b></span>
                  </div>
                )
              })()}

              <p className="mb-2 text-sm font-semibold">{activeSectionData.label} Questions</p>
            </div>

            <div className="flex-1 sm:overflow-y-auto sm:pr-1">
            <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-5">
              {activeSectionData.questions.map((q, i) => {
                const state = i === currentIndex ? "current" : answers[q.id] ? "answered" : visited.has(q.id) ? "visited" : "untouched"
                return (
                  <button
                    key={q.id}
                    onClick={() => { goTo(activeSection, i); setPaletteOpen(false); requestAnimationFrame(() => mainRef.current?.scrollIntoView({ block: "start" })) }}
                    className={cn(
                      "flex size-9 items-center justify-center rounded-md border text-xs font-medium transition-colors",
                      state === "current" && "bg-primary text-primary-foreground border-primary",
                      state === "answered" && "bg-success/15 text-success border-success/40",
                      state === "visited" && "bg-warning/15 text-warning-foreground border-warning/40",
                      state === "untouched" && "bg-background text-muted-foreground"
                    )}
                  >
                    {i + 1}
                  </button>
                )
              })}
            </div>
            </div>
            </div>
          </Card>
        </aside>

        <main ref={mainRef} className="order-1 flex-1 sm:order-none sm:overflow-y-auto sm:no-scrollbar">
          <Card className="flex flex-col p-4 sm:p-5">
            {/* Q.<n> and "Multiple Choice Questions": bold, 10% larger than the regular text-sm
                (0.875rem) it replaced, i.e. ~0.9625rem, left-aligned (not centered), no divider line. */}
            <div className="mb-3 flex items-center gap-3 text-left text-[0.9625rem] font-bold text-muted-foreground">
              <span>Q.{currentQuestionRef.current}</span>
              <span>Multiple Choice Questions</span>
              {/* This question's marks, on the right side of the same line: "Mark 1" */}
              <span className="ml-auto whitespace-nowrap">Mark {Number(question.marks ?? 1)}</span>
            </div>
            <QuestionText text={question.question_text} className="mb-4 text-base font-medium" />
            <div className="flex flex-col gap-2">
              {OPTIONS.map((opt) => {
                const text = question[`option_${opt.toLowerCase()}` as keyof typeof question] as string
                const selected = answers[question.id] === opt
                return (
                  <button
                    key={opt}
                    onClick={() => selectAnswer(question.id, opt)}
                    className={cn(
                      "flex items-center gap-3 rounded-lg border px-4 py-2.5 text-left text-sm transition-colors",
                      selected ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50"
                    )}
                  >
                    <span className={cn(
                      "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
                      selected && "bg-primary text-primary-foreground border-primary"
                    )}>
                      {opt}
                    </span>
                    {text}
                  </button>
                )
              })}
            </div>

            <div className="mt-4 flex justify-between">
              <div className="flex flex-wrap gap-2">
                {!isVeryFirst && <Button onClick={goPrevious}>Previous</Button>}
                <Button onClick={() => clearAnswer(question.id)}>Clear Response</Button>
              </div>
              {isVeryLast ? (
                manualSubmitAllowed ? (
                  <Button onClick={() => setView("confirm")}>Done Exam</Button>
                ) : null
              ) : (
                <Button onClick={goNext}>Next</Button>
              )}
            </div>
          </Card>
        </main>
      </div>
    </div>
  )
}
