import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Link, useNavigate, useSearchParams } from "react-router-dom"
import {
  Users, PlayCircle, CheckCircle2, Flag, Radio, Search, ArrowUp, ArrowDown, ArrowUpDown, OctagonAlert, RotateCcw,
} from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { AppSettings, Exam, MonitorCandidate, MonitorData } from "@/api/types"
import { getLiveWindowState, type LiveWindowState } from "@/lib/examWindow"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import { formatDuration as formatHms, formatExamSchedule } from "@/lib/formatDate"

const FLAGGED_REASONS = new Set(["tab_switch", "devtools", "fullscreen_exit"])
const WINDOW_PRIORITY: Record<LiveWindowState, number> = { live: 0, upcoming: 1, ended: 2 }

type StatusFilter = "all" | "not_started" | "in_progress" | "stopped" | "submitted" | "flagged"
type SortKey = "roll_number" | "progress" | "time_left"

// Time left, always HH:MM:SS
function formatDuration(ms: number) {
  return formatHms(Math.max(0, Math.floor(ms / 1000)))
}

// A running exam whose device has gone silent (lost internet, power cut...) is OFFLINE: its clock keeps running in real time
// (the offline time is never added back) and its answers are held on the device until it reconnects. After 2 hours of silence
// the attempt counts as abandoned (needs reappear).
const INTERRUPTED_AFTER_MS = 30_000
const ABANDONED_AFTER_MS = 120 * 60_000
function isInterrupted(c: MonitorCandidate, now: number) {
  if (c.attempt_status !== "in_progress" || c.force_stopped_at || c.has_reappear || !c.attempt_last_seen_at) return false
  const silent = now - new Date(c.attempt_last_seen_at).getTime()
  return silent > INTERRUPTED_AFTER_MS && silent < ABANDONED_AFTER_MS
}

// "stopped" = the attempt was live (in_progress) but its window fully elapsed without ever
// reaching a proper submission — abandoned mid-exam (crash, power failure, lost connection...).
// These are exactly the candidates the Reappear page picks up.
function statusOf(c: MonitorCandidate, now: number) {
  if (c.attempt_status === "submitted") return "submitted" as const
  if (c.attempt_status === "in_progress") {
    if (isInterrupted(c, now)) return "in_progress" as const
    if (c.ends_at && new Date(c.ends_at).getTime() <= now) return "stopped" as const
    // Restarted from Restart Exam (stopped on the spot) or Reappear granted but not yet back in.
    if (c.force_stopped_at || c.has_reappear) return "stopped" as const
    return "in_progress" as const
  }
  return "not_started" as const
}

function isFlagged(c: MonitorCandidate) {
  return !!c.submit_reason && FLAGGED_REASONS.has(c.submit_reason)
}

function windowBadge(state: LiveWindowState) {
  if (state === "live") return <Badge variant="destructive">LIVE</Badge>
  if (state === "upcoming") return <Badge variant="outline">Upcoming</Badge>
  return <Badge variant="secondary">Ended</Badge>
}

function SortButton({
  label, active, dir, onClick,
}: { label: string; active: boolean; dir: "asc" | "desc"; onClick: () => void }) {
  const Icon = active ? (dir === "asc" ? ArrowUp : ArrowDown) : ArrowUpDown
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1 text-xs font-medium transition-colors",
        active ? "text-foreground" : "text-muted-foreground hover:text-foreground"
      )}
    >
      {label} <Icon className="size-3.5" />
    </button>
  )
}

export default function LiveMonitor() {
  const queryClient = useQueryClient()
  const { data: exams } = useQuery<Exam[]>({
    queryKey: ["exams"],
    queryFn: () => adminApi.exams.list(),
  })
  const { data: settings } = useQuery<AppSettings>({
    queryKey: ["settings"],
    queryFn: () => adminApi.settings.get(),
  })
  const showIpColumn = !!settings?.ip_capture_enabled
  const navigate = useNavigate()
  // The selected exam lives in the URL (?exam=12), so Back from a candidate's page returns to the same exam.
  const [searchParams] = useSearchParams()
  const [now, setNow] = React.useState(() => Date.now())
  const [search, setSearch] = React.useState("")
  const [statusFilter, setStatusFilter] = React.useState<StatusFilter>("all")
  const [sortKey, setSortKey] = React.useState<SortKey>("roll_number")
  const [sortDir, setSortDir] = React.useState<"asc" | "desc">("asc")

  React.useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(interval)
  }, [])

  const sortedExams = React.useMemo(() => {
    if (!exams) return [] as (Exam & { windowState: LiveWindowState })[]
    return exams
      .map((e) => ({ ...e, windowState: getLiveWindowState(e, now) }))
      .sort((a, b) => WINDOW_PRIORITY[a.windowState] - WINDOW_PRIORITY[b.windowState])
    // Re-sorting every tick would reorder the dropdown under the admin's cursor — only
    // recompute when the exam list itself changes, not on every `now` tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exams])

  // The monitor shows ONE exam: the one that is currently active (live first, then the next upcoming, then the latest ended).
  // A link from another page that names an exam (?exam=12) is still honoured, so Back from a candidate returns to it.
  const examId = searchParams.get("exam") || searchParams.get("examId") || (sortedExams[0] ? String(sortedExams[0].id) : "")

  const { data, isLoading } = useQuery<MonitorData>({
    queryKey: ["monitor", examId],
    queryFn: () => adminApi.monitor.get(examId),
    enabled: !!examId,
    refetchInterval: 5000,
    refetchIntervalInBackground: true,
  })

  // Quick action: grant a reappear right from the Stopped row, instead of making the admin
  // leave this page and re-find the same candidate on the Reappear page. Reuses the same
  // endpoint — the backend still auto-detects the correct remaining time server-side.
  const grantReappearMutation = useMutation({
    mutationFn: ({ studentId }: { studentId: number; name: string }) =>
      adminApi.reappear.create({ studentId, examId: Number(examId) }),
    onSuccess: (result, { name }) => {
      queryClient.invalidateQueries({ queryKey: ["monitor", examId] })
      toast.success(`Reappear granted for ${name} — ${formatHms(result.remainingSeconds ?? result.remainingMinutes * 60)} remaining`)
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  function grantReappear(c: MonitorCandidate) {
    if (!confirm(`Grant reappear for ${c.full_name} (${c.roll_number})? They'll be able to log back in and resume with their remaining time.`)) return
    grantReappearMutation.mutate({ studentId: c.id, name: c.full_name })
  }

  // Real-time alerts: diff each poll against the previous one and toast on genuinely new
  // events (a candidate just got flagged, or one just went from in-progress to stopped) —
  // not on every poll, and not when switching exams.
  const prevStatesRef = React.useRef<Map<number, { flagged: boolean; stopped: boolean }> | null>(null)
  const prevExamIdRef = React.useRef<string>("")
  React.useEffect(() => {
    if (!data) return
    const isFirstLoadForThisExam = prevExamIdRef.current !== examId
    prevExamIdRef.current = examId
    const prevStates = isFirstLoadForThisExam ? null : prevStatesRef.current
    const nextStates = new Map<number, { flagged: boolean; stopped: boolean }>()

    for (const c of data.candidates) {
      const flagged = isFlagged(c)
      const stopped = statusOf(c, Date.now()) === "stopped"
      nextStates.set(c.id, { flagged, stopped })

      if (prevStates) {
        const prev = prevStates.get(c.id)
        if (flagged && !prev?.flagged) {
          toast.warning(`${c.full_name} (${c.roll_number}) flagged: ${c.submit_reason?.replace("_", " ")}`)
        }
        if (stopped && !prev?.stopped) {
          toast.error(`${c.full_name} (${c.roll_number}) stopped without submitting — needs reappear.`)
        }
      }
    }
    prevStatesRef.current = nextStates
  }, [data, examId])

  const list = data?.candidates || []
  const notStarted = list.filter((c) => statusOf(c, now) === "not_started").length
  const inProgress = list.filter((c) => statusOf(c, now) === "in_progress").length
  const stopped = list.filter((c) => statusOf(c, now) === "stopped").length
  const submitted = list.filter((c) => statusOf(c, now) === "submitted").length
  const flagged = list.filter(isFlagged).length

  const visible = React.useMemo(() => {
    const q = search.trim().toLowerCase()
    let rows = list.filter((c) => {
      if (q && !c.roll_number.toLowerCase().includes(q) && !c.full_name.toLowerCase().includes(q)) return false
      if (statusFilter === "flagged") return isFlagged(c)
      if (statusFilter !== "all") return statusOf(c, now) === statusFilter
      return true
    })

    const remaining = (c: MonitorCandidate) => (c.ends_at ? new Date(c.ends_at).getTime() - now : -Infinity)
    rows = [...rows].sort((a, b) => {
      let cmp = 0
      if (sortKey === "roll_number") cmp = a.roll_number.localeCompare(b.roll_number)
      else if (sortKey === "progress") cmp = a.answered_count - b.answered_count
      else cmp = remaining(a) - remaining(b)
      return sortDir === "asc" ? cmp : -cmp
    })
    return rows
  }, [list, search, statusFilter, sortKey, sortDir, now])

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"))
    } else {
      setSortKey(key)
      setSortDir("asc")
    }
  }

  const selectedExam = sortedExams.find((e) => String(e.id) === examId)

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Radio className="size-5 text-destructive" />
          Live Exam Monitor
        </h1>
        <p className="text-sm text-muted-foreground">
          Real-time view of every allowed candidate for this exam — refreshes every few seconds
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {selectedExam && <p className="text-lg font-semibold">{selectedExam.name}</p>}
        {selectedExam && windowBadge(selectedExam.windowState)}
        {!selectedExam && <p className="text-sm text-muted-foreground">No exam is scheduled yet.</p>}
        {selectedExam && (
          <div className="rounded-md border bg-muted/30 px-3 py-2 text-sm">
            <span className="text-muted-foreground">Scheduled exam time: </span>
            <span className="font-semibold">{formatExamSchedule(selectedExam.exam_date, selectedExam.start_time)}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:gap-4 sm:grid-cols-3 lg:grid-cols-5">
        <Card><CardContent className="flex items-center gap-2 px-3 pt-2 sm:gap-3 sm:px-6">
          <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary"><Users className="size-5" /></div>
          <div><p className="text-xl font-semibold">{list.length}</p><p className="text-xs text-muted-foreground">Total Candidates</p></div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-2 px-3 pt-2 sm:gap-3 sm:px-6">
          <div className="flex size-10 items-center justify-center rounded-lg bg-warning/15 text-warning-foreground"><PlayCircle className="size-5" /></div>
          <div><p className="text-xl font-semibold">{inProgress}</p><p className="text-xs text-muted-foreground">In Progress</p></div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-2 px-3 pt-2 sm:gap-3 sm:px-6">
          <div className="flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive"><OctagonAlert className="size-5" /></div>
          <div><p className="text-xl font-semibold">{stopped}</p><p className="text-xs text-muted-foreground">Stopped (needs reappear)</p></div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-2 px-3 pt-2 sm:gap-3 sm:px-6">
          <div className="flex size-10 items-center justify-center rounded-lg bg-success/10 text-success"><CheckCircle2 className="size-5" /></div>
          <div><p className="text-xl font-semibold">{submitted}</p><p className="text-xs text-muted-foreground">Submitted</p></div>
        </CardContent></Card>
        <Card><CardContent className="flex items-center gap-2 px-3 pt-2 sm:gap-3 sm:px-6">
          <div className="flex size-10 items-center justify-center rounded-lg bg-destructive/10 text-destructive"><Flag className="size-5" /></div>
          <div><p className="text-xl font-semibold">{flagged}</p><p className="text-xs text-muted-foreground">Flagged (auto-submitted)</p></div>
        </CardContent></Card>
      </div>

      <Card>
        <CardHeader className="flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
          <CardTitle className="text-base shrink-0">
            Candidates{notStarted > 0 ? ` · ${notStarted} not started yet` : ""}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="destructive" className="h-8" onClick={() => navigate(`/admin/restart-exam?examId=${examId}`)}>
              <RotateCcw className="size-3.5" /> Restart Exam
            </Button>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search roll no / name"
                className="h-8 w-48 pl-8 text-sm"
              />
            </div>
            {([
              ["all", "All"],
              ["not_started", "Not Started"],
              ["in_progress", "In Progress"],
              ["stopped", "Stopped"],
              ["submitted", "Submitted"],
              ["flagged", "Flagged"],
            ] as [StatusFilter, string][]).map(([key, label]) => (
              <Button
                key={key}
                size="sm"
                variant={statusFilter === key ? "default" : "outline"}
                className="h-8"
                onClick={() => setStatusFilter(key)}
              >
                {label}
              </Button>
            ))}
          </div>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead><SortButton label="Roll No" active={sortKey === "roll_number"} dir={sortDir} onClick={() => toggleSort("roll_number")} /></TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Centre</TableHead>
                <TableHead>Language</TableHead>
                <TableHead>Status</TableHead>
                <TableHead><SortButton label="Progress" active={sortKey === "progress"} dir={sortDir} onClick={() => toggleSort("progress")} /></TableHead>
                <TableHead><SortButton label="Time Left" active={sortKey === "time_left"} dir={sortDir} onClick={() => toggleSort("time_left")} /></TableHead>
                <TableHead>Flag</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead>Internet</TableHead>
                {showIpColumn && <TableHead>IP Address</TableHead>}
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow><TableCell colSpan={showIpColumn ? 12 : 11} className="text-center text-muted-foreground">Loading...</TableCell></TableRow>
              )}
              {!isLoading && list.length === 0 && (
                <TableRow><TableCell colSpan={showIpColumn ? 12 : 11} className="text-center text-muted-foreground">No allowed candidates for this exam yet.</TableCell></TableRow>
              )}
              {!isLoading && list.length > 0 && visible.length === 0 && (
                <TableRow><TableCell colSpan={showIpColumn ? 12 : 11} className="text-center text-muted-foreground">No candidates match this search/filter.</TableCell></TableRow>
              )}
              {visible.map((c) => {
                const status = statusOf(c, now)
                // The candidate's OWN paper (one language), not every language's questions added together.
                const totalQuestions = c.question_total ?? data?.exam.questionCount ?? 0
                const remainingMs = c.ends_at ? new Date(c.ends_at).getTime() - now : null
                return (
                  <TableRow key={c.id}>
                    <TableCell className="font-mono text-xs">{c.roll_number}</TableCell>
                    <TableCell className="font-medium">
                      {/* Plain-looking on purpose: clicking the name opens the candidate's live details page. */}
                      <Link to={`/admin/live-monitor/${c.id}`} className="cursor-default text-inherit no-underline hover:no-underline">{c.full_name}</Link>
                    </TableCell>
                    <TableCell>{c.centre_name || "—"}</TableCell>
                    {/* Multiple Language exam: the language the candidate chose; otherwise the language the exam is in. */}
                    <TableCell>{data?.exam.multiLanguage ? (c.attempt_language || "—") : ((data?.exam.examLanguages || []).join(" / ") || "—")}</TableCell>
                    <TableCell>
                      {status === "submitted" && <Badge variant="success">Submitted</Badge>}
                      {status === "in_progress" && <Badge variant="warning">In Progress</Badge>}
                      {status === "stopped" && <Badge variant="destructive"><OctagonAlert /> Stopped</Badge>}
                      {status === "not_started" && <Badge variant="outline">Not Started</Badge>}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {status === "not_started" ? "—" : `${c.answered_count} / ${totalQuestions}`}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {status === "in_progress" && isInterrupted(c, now) && c.ends_at && c.attempt_last_seen_at
                        // Offline: the clock keeps running (real time left), flagged as offline.
                        ? <span className="text-amber-600">{formatDuration(new Date(c.ends_at).getTime() - now)} · offline</span>
                        : status === "in_progress" && remainingMs !== null
                        ? formatDuration(remainingMs)
                        : status === "stopped" && (c.force_stopped_at || c.has_reappear)
                          // Restarted: the clock is paused at the time that was left.
                          ? <span className="text-amber-600">{c.frozen_seconds != null || c.reappear_seconds != null ? formatHms(c.frozen_seconds ?? c.reappear_seconds ?? 0) : "—"} · paused</span>
                          : status === "stopped"
                          ? <span className="text-destructive">needs reappear</span>
                          : "—"}
                    </TableCell>
                    <TableCell>
                      {isFlagged(c) ? (
                        <Badge variant="destructive">
                          <Flag /> {c.submit_reason!.replace("_", " ")}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                    {/* Activity: using the mouse / keyboard / screen right now (Active) or connected but not touching it (Idle). */}
                    <TableCell>
                      {status === "in_progress" && c.internet_on
                        ? (c.mouse_active ? <Badge variant="success">Active</Badge> : <Badge variant="warning">Idle</Badge>)
                        : "—"}
                    </TableCell>
                    {/* Internet: green + Active while the candidate's device is reporting, red + Deactive when it is not. */}
                    <TableCell>
                      {status === "in_progress" ? (
                        c.internet_on ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-green-600"><span className="size-2.5 rounded-full bg-green-500 shadow-[0_0_0_3px_rgba(34,197,94,0.25)]" />Active</span>
                        ) : (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600"><span className="size-2.5 rounded-full bg-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.25)]" />Deactive{c.attempt_last_seen_at ? ` · offline ${formatHms(Math.max(0, Math.floor((now - new Date(c.attempt_last_seen_at).getTime()) / 1000)))}` : ""}</span>
                        )
                      ) : "—"}
                    </TableCell>
                    {showIpColumn && (
                      <TableCell className="font-mono text-xs text-muted-foreground">{c.ip_address || "—"}</TableCell>
                    )}
                    <TableCell className="text-right">
                      {status === "stopped" && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={grantReappearMutation.isPending}
                          onClick={() => grantReappear(c)}
                        >
                          <RotateCcw className="size-3.5" /> Grant Reappear
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
