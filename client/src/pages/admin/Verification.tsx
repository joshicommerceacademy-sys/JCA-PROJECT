import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { useNavigate } from "react-router-dom"
import { formatDate } from "@/lib/formatDate"
import { LogOut, Menu, Search, UserCheck, RotateCcw, Users, Ban, CheckCheck, UserMinus, X, User } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { Exam, Student } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent } from "@/components/ui/card"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { CameraCapture } from "@/components/CameraCapture"
import jcaBadge from "@/assets/jca-badge.png"
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog"

type View = "desk" | "reappear" | "data"

const VIEW_TITLES: Record<View, string> = {
  desk: "Verification Desk",
  reappear: "Reappear",
  data: "Candidate Data",
}

// Verification Desk for one exam. The three-line menu (top left) switches between:
//  - Verification Desk: every candidate of this exam; Allow / Disallow only.
//  - Reappear: mark an interrupted candidate to reappear (shows just the word "Reappear").
//  - Candidate Data: this exam's candidates and their details.
// Everything shown here belongs to this exam only.
export default function Verification({ exam, onExit, operator, slotId, onSelectSlot }: { exam: Exam; onExit: () => void; operator?: string; slotId?: string | null; onSelectSlot?: (id: string) => void }) {
  const queryClient = useQueryClient()
  // A desk session starts on a blank page showing only the menu button; the admin page starts on the desk list.
  const [viewState, setView] = React.useState<View | null>(operator ? null : "desk")
  const [pendingView, setPendingView] = React.useState<View | null>(null)
  const view: View = viewState ?? "desk"
  const blank = viewState === null
  const [searchText, setSearchText] = React.useState("")
  const [cameraFor, setCameraFor] = React.useState<Student | null>(null)
  const [closedPopup, setClosedPopup] = React.useState(false)
  const [notOpenMessage, setNotOpenMessage] = React.useState<string | null>(null)
  const navigate = useNavigate()
  const [disallowFor, setDisallowFor] = React.useState<Student | null>(null)
  const [reason, setReason] = React.useState("")
  // Verification Desk: the candidate chosen from "Select Roll Number" (or opened from the search), and the seat
  // given to a candidate in this session (shown at once, before the list refreshes).
  const [selectedId, setSelectedId] = React.useState<number | null>(null)
  const [rollQuery, setRollQuery] = React.useState("")
  const [seatInfo, setSeatInfo] = React.useState<Record<number, { seat: string | null; lab: string | null }>>({})

  const seating = !!exam.seat_number_required
  const livePhoto = !!exam.live_photo_capture
  const needle = searchText.trim().toLowerCase()

  const { data: roster, isLoading } = useQuery({
    queryKey: ["desk-roster", exam.id, slotId ?? null],
    queryFn: () => adminApi.students.list(slotId ? { slotId } : undefined),
    refetchInterval: 15000,
  })

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["desk-roster"] })
  }

  const { data: labData } = useQuery({
    queryKey: ["desk-labs", exam.id],
    queryFn: () => adminApi.students.deskLabs(exam.id),
    enabled: seating,
    refetchInterval: 15000,
  })
  const [labChoice, setLabChoice] = React.useState("")
  const [cameraLab, setCameraLab] = React.useState<number | undefined>(undefined)
  const [centreChoice, setCentreChoice] = React.useState("")

  const allowMutation = useMutation({
    mutationFn: async ({ student, photo, labId }: { student: Student; photo?: Blob; labId?: number }) => {
      if (photo) await adminApi.students.uploadLivePhoto(student.id, photo)
      return { student, result: await adminApi.students.deskAllow(student.id, labId) }
    },
    onSuccess: ({ student, result }) => {
      refresh()
      setCameraFor(null)
      if (seating) setSeatInfo((prev) => ({ ...prev, [student.id]: { seat: result.seatNumber, lab: result.labName } }))
      toast.success(`${student.full_name} allowed`)
    },
    onError: (error) => {
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code
      if (code === "DESK_NOT_OPEN") {
        setCameraFor(null)
        setNotOpenMessage(getErrorMessage(error))
      } else if (code === "DESK_CLOSED") {
        setCameraFor(null)
        setClosedPopup(true)
        refresh()
      } else toast.error(getErrorMessage(error))
    },
  })
  const disallowMutation = useMutation({
    mutationFn: ({ id, why }: { id: number; why: string }) => adminApi.students.deskDisallow(id, why),
    onSuccess: () => { refresh(); setDisallowFor(null); setReason(""); setSelectedId(null); toast.success("Disallowed") },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  // Verify All / Revoke All act on the whole batch that is open on this desk.
  const [bulkAction, setBulkAction] = React.useState<"verify" | "revoke" | null>(null)
  const bulkMutation = useMutation({
    mutationFn: async (action: "verify" | "revoke") => {
      const target = slotId ? Number(slotId) : exam.id
      return action === "verify"
        ? { action, ...(await adminApi.students.deskVerifyAll(target)) }
        : { action, ...(await adminApi.students.deskRevokeAll(target)) }
    },
    onSuccess: (r) => {
      refresh()
      setBulkAction(null)
      if (r.action === "verify") {
        const failed = "failed" in r ? r.failed : []
        toast.success(`${"allowed" in r ? r.allowed : 0} candidate(s) verified${failed.length ? `, ${failed.length} could not be allowed (${failed[0].error})` : ""}`)
      } else toast.success(`${"revoked" in r ? r.revoked : 0} candidate(s) revoked and marked Absent`)
    },
    onError: (error) => {
      setBulkAction(null)
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code
      if (code === "DESK_NOT_OPEN") setNotOpenMessage(getErrorMessage(error))
      else if (code === "DESK_CLOSED") setClosedPopup(true)
      else toast.error(getErrorMessage(error))
    },
  })
  function askBulk(action: "verify" | "revoke") {
    if (needsBatch) { toast.error("Select a batch first (open Candidate Verification)."); return }
    setBulkAction(action)
  }

  const reappearMutation = useMutation({
    mutationFn: (id: number) => adminApi.students.deskReappear(id),
    onSuccess: () => refresh(),
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  function handleAllow(student: Student, labId?: number) {
    if (activeSlot?.desk_state === "not_open") {
      const t = activeSlot.desk_opens_at ? new Date(activeSlot.desk_opens_at).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : ""
      setNotOpenMessage(`Verification desk is not open yet. It opens at ${t}.`)
      return
    }
    if (exam.desk_closed || activeSlot?.desk_state === "closed") { setClosedPopup(true); return }
    if (livePhoto) { setCameraFor(student); setCameraLab(labId) }
    else allowMutation.mutate({ student, labId })
  }

  const all = roster || []
  const matches = (c: Student) =>
    !needle ||
    c.full_name.toLowerCase().includes(needle) ||
    (c.roll_number || "").toLowerCase().includes(needle) ||
    (c.application_id || "").toLowerCase().includes(needle)
  const list = all.filter(matches)
  // "Select Roll Number" only holds candidates still waiting for a decision; once Allowed or Disallowed their
  // roll number leaves it. What is typed in the box filters it by roll number or name.
  const rollNeedle = rollQuery.trim().toLowerCase()
  const rollList = all
    .filter((c) => !c.exam_access_allowed && !c.disallow_reason)
    .filter((c) => !rollNeedle || (c.roll_number || "").toLowerCase().includes(rollNeedle) || c.full_name.toLowerCase().includes(rollNeedle))
    .sort((a, b) => (a.roll_number || "").localeCompare(b.roll_number || "", undefined, { numeric: true }))
  const selected = all.find((c) => c.id === selectedId) || null
  const selectedWaiting = !!selected && !selected.exam_access_allowed && !selected.disallow_reason
  React.useEffect(() => {
    setCentreChoice(selected?.centre_id ? String(selected.centre_id) : "")
    setLabChoice("")
  }, [selectedId])
  const selectedSeat = selected ? (seatInfo[selected.id]?.seat || (selected.exam_access_allowed ? selected.seat_number : null) || null) : null
  const selectedLab = selected ? seatInfo[selected.id]?.lab || selected.seat_lab_name || null : null
  const allowedCount = all.filter((c) => c.exam_access_allowed).length
  const disallowedCount = all.filter((c) => !c.exam_access_allowed && !!c.disallow_reason).length
  const waitingCount = all.length - allowedCount - disallowedCount
  const genderCounts = all.reduce(
    (acc, c) => {
      const g = String(c.gender || "").toLowerCase()
      if (g === "male") acc.male += 1
      else if (g === "female") acc.female += 1
      else acc.other += 1
      return acc
    },
    { male: 0, female: 0, other: 0 }
  )

  const menuItems: { id: View; label: string; icon: React.ReactNode }[] = operator
    ? [
        { id: "desk", label: "Candidate Verification", icon: <UserCheck className="size-4" /> },
        { id: "data", label: "Candidate Data", icon: <Users className="size-4" /> },
        { id: "reappear", label: "Reappear", icon: <RotateCcw className="size-4" /> },
      ]
    : [
        { id: "desk", label: "Verification Desk", icon: <UserCheck className="size-4" /> },
        { id: "reappear", label: "Reappear", icon: <RotateCcw className="size-4" /> },
        { id: "data", label: "Candidate Data", icon: <Users className="size-4" /> },
      ]
  // The batch is asked for once per sign-in: the first menu choice opens the batch list, after
  // that the chosen batch is shown and never asked again.
  const needsBatch = !!operator && !slotId && !!exam.slots?.length
  function choose(id: View) {
    setSearchText("")
    if (needsBatch) setPendingView(id)
    else setView(id)
  }
  function pickBatch(id: number) {
    localStorage.setItem("jca_desk_slot", String(id))
    onSelectSlot?.(String(id))
    setView(pendingView ?? "desk")
    setPendingView(null)
  }
  const activeSlot = exam.slots?.find((s) => String(s.id) === String(slotId))
  const deskClosed = activeSlot ? activeSlot.desk_state === "closed" : !!exam.desk_closed
  const deskNotOpen = activeSlot?.desk_state === "not_open"

  // Search by roll number or name: matches any candidate of this exam; Enter opens the first match.
  const searchMatches = rollNeedle
    ? all.filter((c) => (c.roll_number || "").toLowerCase().includes(rollNeedle) || c.full_name.toLowerCase().includes(rollNeedle)).slice(0, 30)
    : []
  function openCandidate(id: number) {
    setSelectedId(id)
    setRollQuery("")
    if (blank) choose("desk")
  }
  // Select Roll Number and Search sit side by side at fixed widths, so nothing moves when a search or a choice is made.
  const rollPicker = (
    <div className="flex w-full max-w-2xl flex-col gap-2 sm:flex-row sm:items-start sm:gap-3">
      <div className="w-full min-w-0 sm:flex-1">
        <Select
          value={selectedWaiting && selectedId ? String(selectedId) : undefined}
          onValueChange={(v) => openCandidate(Number(v))}
        >
          <SelectTrigger className="h-14 w-full text-base sm:text-lg">
            <SelectValue placeholder="Select Roll Number" />
          </SelectTrigger>
          <SelectContent className="max-h-[60vh]">
            {isLoading && <div className="p-3 text-sm text-muted-foreground">Loading…</div>}
            {!isLoading && rollList.length === 0 && (
              <div className="p-3 text-sm text-muted-foreground">
                {all.length ? "Everyone has been dealt with. See Reappear and Candidate Data." : "No candidates for this exam yet."}
              </div>
            )}
            {rollList.map((c) => (
              <SelectItem key={c.id} value={String(c.id)} className="text-base">
                <span className="font-mono">{c.roll_number || "—"}</span>
                <span className="ml-3">{c.full_name}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="relative w-full min-w-0 sm:flex-1">
        <div className="relative h-14">
          <Search className="absolute left-3 top-1/2 size-5 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="h-14 w-full pl-10 text-base sm:text-lg"
            placeholder="Search by Roll Number"
            value={rollQuery}
            onChange={(e) => setRollQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && searchMatches[0]) openCandidate(searchMatches[0].id)
              if (e.key === "Escape") setRollQuery("")
            }}
          />
        </div>
        {rollNeedle && (
          <div className="absolute left-0 right-0 top-16 z-50 flex max-h-72 flex-col divide-y overflow-y-auto rounded-md border bg-background shadow-lg">
            {searchMatches.length === 0 && <p className="p-3 text-sm text-muted-foreground">No candidate matches.</p>}
            {searchMatches.map((c) => (
              <button key={c.id} type="button" onClick={() => openCandidate(c.id)} className="flex items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/60">
                <span className="w-24 shrink-0 font-mono text-sm">{c.roll_number || "—"}</span>
                <span className="text-sm font-medium">{c.full_name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="icon" aria-label="Menu"><Menu className="size-5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              {menuItems.map((m) => (
                <DropdownMenuItem key={m.id} onClick={() => choose(m.id)}>
                  {m.icon} {m.label}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => askBulk("verify")}><CheckCheck className="size-4" /> Verify All</DropdownMenuItem>
              <DropdownMenuItem onClick={() => askBulk("revoke")}><UserMinus className="size-4" /> Revoke All</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={onExit}>
                <LogOut className="size-4" /> Log out
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold sm:text-base">{exam.name}</p>
            {operator && <p className="truncate text-xs text-muted-foreground">Operator: {operator}</p>}
          </div>
          {blank ? null : view === "desk" && !selected ? (
          <div>
            <p className="text-lg font-semibold">{exam.name}</p>
            <p className="text-sm text-muted-foreground">
              {operator ? `Operator: ${operator}` : ""}
              {operator ? " · " : ""}
              Batch: {formatDate((activeSlot || exam).exam_date)} · {String((activeSlot || exam).start_time).slice(0, 5)}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <span className="rounded-full bg-success/15 px-3 py-1 text-sm font-semibold text-success">Allowed {allowedCount}</span>
              <span className="rounded-full bg-warning/25 px-3 py-1 text-sm font-semibold text-warning-foreground">Waiting {waitingCount}</span>
              <span className="rounded-full bg-destructive/10 px-3 py-1 text-sm font-semibold text-destructive">Disallowed {disallowedCount}</span>
            </div>
          </div>
          ) : (
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{VIEW_TITLES[view]}</h1>
            <p className="text-sm text-muted-foreground">
              {exam.name}{exam.desk_centre ? ` · ${exam.desk_centre.name} (${exam.desk_centre.code})` : ""}{activeSlot ? ` · ${formatDate(activeSlot.exam_date)} ${String(activeSlot.start_time).slice(0, 5)}` : ""} · {allowedCount} of {all.length} allowed{deskClosed ? " · Desk closed" : deskNotOpen ? " · Desk not open yet" : ""}
              {operator ? ` · Operator: ${operator}` : ""}
            </p>
          </div>
          )}
        </div>
      </div>

      {!blank && view !== "desk" && <div className="relative">
        <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="pl-8" placeholder="Search by name, roll number or application ID…" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
      </div>}

      {view === "desk" && !selected && (
        blank ? (
          <div className="flex min-h-[70vh] items-center justify-center">
            <img
              src={exam.logo_url || jcaBadge}
              alt={exam.logo_url ? `${exam.name} logo` : "Joshi's Commerce Academy logo"}
              className="h-24 w-auto max-w-[70%] object-contain sm:h-28"
            />
          </div>
        ) : (
          <div className="flex flex-col items-start gap-4">{rollPicker}</div>
        )
      )}

      {!blank && view === "desk" && selected && (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-end gap-3">
            {seating && selectedWaiting && (
              <div className="flex w-48 flex-col gap-1.5">
                <Label>Select Center</Label>
                <Select value={centreChoice || undefined} onValueChange={(v) => { setCentreChoice(v); setLabChoice("") }}>
                  <SelectTrigger className="h-14 w-full text-base"><SelectValue placeholder="Select center" /></SelectTrigger>
                  <SelectContent>
                    {(labData?.centres || []).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            {seating && selectedWaiting && (
              <div className="flex w-48 flex-col gap-1.5">
                <Label>Select Lab Number</Label>
                <Select value={labChoice || undefined} onValueChange={setLabChoice}>
                  <SelectTrigger className="h-14 w-full text-base"><SelectValue placeholder="Select lab number" /></SelectTrigger>
                  <SelectContent>
                    {(labData?.centres.find((c) => String(c.id) === centreChoice)?.labs || [])
                      .filter((l) => l.free > 0)
                      .map((l) => <SelectItem key={l.id} value={String(l.id)}>{l.name} · {l.free} free</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div>{rollPicker}</div>
          </div>
            <Card className="min-h-[calc(100vh-14rem)]">
              <CardContent className="grid gap-8 p-6 lg:grid-cols-[20rem_1fr]">
                <div className="flex flex-col gap-4">
                  {selected.photo_url
                    ? <img src={selected.photo_url} alt={`${selected.full_name} photo`} className="h-80 w-64 rounded-lg border object-cover shadow-md ring-2 ring-primary/20" />
                    : <BlankPlaceholder kind="photo" />}
                  {selected.signature_url
                    ? <img src={selected.signature_url} alt={`${selected.full_name} signature`} className="h-20 w-64 rounded border bg-white object-contain" />
                    : <BlankPlaceholder kind="signature" />}
                </div>

                <div className="flex flex-col gap-6">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-3xl font-semibold leading-tight">{selected.full_name}</p>
                      <p className="font-mono text-lg text-muted-foreground">{selected.roll_number || "—"}</p>
                    </div>
                    <Button size="icon" variant="ghost" aria-label="Close" onClick={() => setSelectedId(null)}><X className="size-4" /></Button>
                  </div>

                  <div className="grid gap-3 text-base sm:grid-cols-2">
                    {seating ? (<>
                      <p><span className="text-muted-foreground">Seat Allocated:</span> <span className="font-mono text-xl font-semibold">{selectedSeat || "Not allocated yet"}</span></p>
                      <p><span className="text-muted-foreground">Lab Number:</span> <span className="text-xl font-semibold">{selectedLab || "Not allocated yet"}</span></p>
                    </>) : <p className="text-sm font-medium text-muted-foreground">Seating Arrangement: Disabled</p>}
                  </div>

                  {selectedWaiting && (
                    <div className="rounded-lg border-l-4 border-warning bg-warning/15 px-4 py-3 font-semibold">Waiting for verification</div>
                  )}
                  {!selectedWaiting && !selected.exam_access_allowed && selected.disallow_reason && (
                    <div className="rounded-lg border-l-4 border-destructive bg-destructive/10 px-4 py-3 text-destructive">
                      <p className="font-semibold">Disallowed</p>
                      <p className="text-sm">{selected.disallow_reason}</p>
                    </div>
                  )}
                  {!selectedWaiting && selected.exam_access_allowed && (
                    <div className="rounded-lg border-l-4 border-success bg-success/10 px-4 py-3 font-semibold text-success">Allowed for exam</div>
                  )}

                  {selectedWaiting && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button size="lg" className="min-w-36 bg-success text-success-foreground hover:bg-success/90" disabled={allowMutation.isPending || (seating && !labChoice)} onClick={() => handleAllow(selected, labChoice ? Number(labChoice) : undefined)}>Allow</Button>
                      <Button size="lg" variant="outline" className="min-w-36 border-destructive text-destructive hover:bg-destructive/10" onClick={() => { setReason(""); setDisallowFor(selected) }}>Disallow</Button>
                      {(deskClosed || selected.marked_absent) && <Badge variant="destructive">Absent</Badge>}
                    </div>
                  )}
                </div>
              </CardContent>
            </Card>
        </div>
      )}

      {!blank && view === "reappear" && (
        <Card>
          <CardContent className="flex flex-col divide-y p-0">
            {isLoading && <p className="p-4 text-sm text-muted-foreground">Loading…</p>}
            {!isLoading && list.filter((c) => c.exam_access_allowed).length === 0 && (
              <p className="p-4 text-sm text-muted-foreground">No allowed candidates{needle ? " match your search" : " yet"}.</p>
            )}
            {list.filter((c) => c.exam_access_allowed).map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="w-20 font-mono text-xs text-muted-foreground">{s.roll_number || "—"}</span>
                  <span className="font-medium">{s.full_name}</span>
                  {s.has_reappear && <Badge variant="warning">Reappear</Badge>}
                </div>
                {!s.has_reappear && (
                  <Button size="sm" variant="outline" disabled={reappearMutation.isPending} onClick={() => reappearMutation.mutate(s.id)}>Reappear</Button>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {!blank && view === "data" && (
        <div className="flex flex-col gap-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              { label: "Male", value: genderCounts.male },
              { label: "Female", value: genderCounts.female },
              { label: "Others", value: genderCounts.other },
              { label: "Total scheduled", value: all.length },
            ].map((c) => (
              <Card key={c.label}><CardContent className="pt-2">
                <p className="text-2xl font-semibold">{c.value}</p>
                <p className="text-xs text-muted-foreground">{c.label}</p>
              </CardContent></Card>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card p-4">
            <div>
              <p className="font-medium">{exam.name}</p>
              <p className="text-sm text-muted-foreground">{exam.exam_date ? formatDate(exam.exam_date) : ""}</p>
            </div>
            <div className="ml-auto flex flex-wrap gap-2">
              {(exam.slots && exam.slots.length ? exam.slots : [{ id: exam.id, exam_date: exam.exam_date, start_time: exam.start_time }]).map((slot) => (
                <Button key={slot.id} className="flex-col font-mono text-base leading-tight" title="Open candidate data" onClick={() => navigate(`/desk/candidates?slot=${slot.id}`)}>
                  <span>{String(slot.start_time || "").slice(0, 5) || "—"}</span>
                  {exam.slots && exam.slots.length > 1 && <span className="text-[10px] font-normal opacity-80">{slot.exam_date ? formatDate(slot.exam_date) : ""}</span>}
                </Button>
              ))}
            </div>
          </div>
        </div>
      )}

      <CameraCapture
        open={!!cameraFor}
        title={cameraFor ? `Live photo — ${cameraFor.full_name}` : "Live photo"}
        busy={allowMutation.isPending}
        onCancel={() => setCameraFor(null)}
        onCaptured={(blob) => cameraFor && allowMutation.mutate({ student: cameraFor, photo: blob, labId: cameraLab })}
        onSkip={() => cameraFor && allowMutation.mutate({ student: cameraFor })}
      />

      <Dialog open={!!disallowFor} onOpenChange={(o) => !o && setDisallowFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Disallow {disallowFor?.full_name}?</DialogTitle>
            <DialogDescription>Give the reason. The candidate will not be allowed for this exam.</DialogDescription>
          </DialogHeader>
          <Input autoFocus placeholder="Reason" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDisallowFor(null)}>Cancel</Button>
            <Button variant="destructive" disabled={!reason.trim() || disallowMutation.isPending} onClick={() => disallowFor && disallowMutation.mutate({ id: disallowFor.id, why: reason.trim() })}>
              Disallow
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!bulkAction} onOpenChange={(o) => !o && setBulkAction(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{bulkAction === "verify" ? "Verify all candidates?" : "Revoke all candidates?"}</DialogTitle>
            <DialogDescription>
              {bulkAction === "verify"
                ? "Every candidate of this batch still waiting at the desk is allowed for the exam (seats are assigned if Seating Arrangement is on). Candidates you disallowed are skipped."
                : "Every allowed candidate of this batch who has not logged in is revoked and marked Absent. Candidates who have selected a roll number, logged in or started are left as they are."}
            </DialogDescription>
          </DialogHeader>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setBulkAction(null)}>Cancel</Button>
            <Button
              variant={bulkAction === "revoke" ? "destructive" : "default"}
              disabled={bulkMutation.isPending}
              onClick={() => bulkAction && bulkMutation.mutate(bulkAction)}
            >
              {bulkMutation.isPending ? "Please wait..." : bulkAction === "verify" ? "Verify All" : "Revoke All"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!notOpenMessage} onOpenChange={(o) => !o && setNotOpenMessage(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader className="items-center text-center">
            <div className="mb-2 flex size-12 items-center justify-center rounded-xl bg-warning/15 text-warning-foreground">
              <Ban className="size-6" />
            </div>
            <DialogTitle>Verification desk is not open yet</DialogTitle>
            <DialogDescription>{notOpenMessage}</DialogDescription>
          </DialogHeader>
          <Button onClick={() => setNotOpenMessage(null)}>OK</Button>
        </DialogContent>
      </Dialog>

      <Dialog open={closedPopup} onOpenChange={setClosedPopup}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader className="items-center text-center">
            <div className="mb-2 flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
              <Ban className="size-6" />
            </div>
            <DialogTitle>Verification desk is closed</DialogTitle>
            <DialogDescription>This candidate cannot be allowed for the exam and is marked Absent.</DialogDescription>
          </DialogHeader>
          <Button onClick={() => setClosedPopup(false)}>OK</Button>
        </DialogContent>
      </Dialog>

      <Dialog open={!!pendingView} onOpenChange={(o) => !o && setPendingView(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Select Batch</DialogTitle>
            <DialogDescription>Choose the batch whose verification is starting. This is asked only once.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            {(exam.slots || []).map((slot) => (
              <Button key={slot.id} variant="outline" className="justify-between" onClick={() => pickBatch(slot.id)}>
                <span>{formatDate(slot.exam_date)}</span><span className="font-mono">{String(slot.start_time).slice(0, 5)}</span>
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Shown when a candidate has no photo or no signature: a blank frame in the same space.
function BlankPlaceholder({ kind }: { kind: "photo" | "signature" }) {
  if (kind === "photo") {
    return (
      <div className="flex h-80 w-64 items-center justify-center rounded-lg border bg-muted/40">
        <User className="size-28 text-muted-foreground/40" />
      </div>
    )
  }
  return <div className="h-20 w-64 rounded border bg-muted/30" />
}
