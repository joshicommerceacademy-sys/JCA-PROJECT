import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { useNavigate } from "react-router-dom"
import { formatDate, formatExamSchedule } from "@/lib/formatDate"
import { LogOut, Menu, Search, UserCheck, RotateCcw, Users, Ban, CheckCheck, UserMinus, User } from "lucide-react"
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
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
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
  // Disallow straight from the candidate's row: a reason is picked from the list under the Disallow button.
  const DISALLOW_REASONS = ["Photo does not match", "ID proof not available", "Wrong exam / batch", "Late arrival", "Not eligible", "Other"]
  const [rowReasons, setRowReasons] = React.useState<Record<number, { reason: string; other: string }>>({})
  const [allowedPopup, setAllowedPopup] = React.useState<{ name: string; seat?: string | null; lab?: string | null } | null>(null)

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
      setAllowedPopup({ name: student.full_name, seat: seating ? result.seatNumber : null, lab: seating ? result.labName : null })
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
    onSuccess: () => { refresh(); setDisallowFor(null); setReason(""); toast.success("Disallowed") },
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
  const rollList = all
    .filter((c) => !c.exam_access_allowed && !c.disallow_reason)
    .sort((a, b) => (a.roll_number || "").localeCompare(b.roll_number || "", undefined, { numeric: true }))
  // With one centre only, it is selected for the operator.
  React.useEffect(() => {
    const centres = labData?.centres || []
    if (seating && centres.length === 1 && !centreChoice) setCentreChoice(String(centres[0].id))
  }, [seating, labData, centreChoice])
  const allowedCount = all.filter((c) => c.exam_access_allowed).length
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

  function closeAllowedPopup() {
    setAllowedPopup(null)
  }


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
            {/* Desk: the exam name sits once, next to the menu button, with the operator and the batch under it. */}
            {(operator || (view === "desk" && !blank)) && (
              <p className="truncate text-xs text-muted-foreground">
                {operator ? `Operator: ${operator}` : ""}
                {view === "desk" && !blank ? `${operator ? " · " : ""}Batch: ${formatExamSchedule((activeSlot || exam).exam_date, (activeSlot || exam).start_time)}` : ""}
              </p>
            )}
          </div>
          {blank || view === "desk" ? null : (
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

      {view === "desk" && blank && (
        <div className="flex min-h-[70vh] items-center justify-center">
          <img
            src={exam.logo_url || jcaBadge}
            alt={exam.logo_url ? `${exam.name} logo` : "Joshi's Commerce Academy logo"}
            className="h-24 w-auto max-w-[70%] object-contain sm:h-28"
          />
        </div>
      )}

      {!blank && view === "desk" && (
        <div className="flex flex-col gap-4">
          {seating && rollList.length > 0 && (
            <div className="flex flex-wrap items-end gap-3">
              <div className="flex w-48 flex-col gap-1.5">
                <Label>Select Center</Label>
                <Select value={centreChoice || undefined} onValueChange={(v) => { setCentreChoice(v); setLabChoice("") }}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select center" /></SelectTrigger>
                  <SelectContent>
                    {(labData?.centres || []).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex w-48 flex-col gap-1.5">
                <Label>Select Lab Number</Label>
                <Select value={labChoice || undefined} onValueChange={setLabChoice}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select lab number" /></SelectTrigger>
                  <SelectContent>
                    {(labData?.centres.find((c) => String(c.id) === centreChoice)?.labs || [])
                      .filter((l) => l.free > 0)
                      .map((l) => <SelectItem key={l.id} value={String(l.id)}>{l.name} · {l.free} free</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {/* Everyone of this batch still waiting to be allowed, one under another: name on one line, Allow and Disallow in front of it. */}
          <Card>
            <CardContent className="flex flex-col divide-y p-0">
              {isLoading && <p className="p-4 text-sm text-muted-foreground">Loading…</p>}
              {!isLoading && rollList.length === 0 && (
                <p className="p-4 text-sm text-muted-foreground">
                  {all.length ? "Nobody is waiting to be allowed." : "No candidates for this exam yet."}
                </p>
              )}
              {rollList.map((c) => {
                const rr = rowReasons[c.id] || { reason: "", other: "" }
                return (
                  <div key={c.id} className="flex flex-wrap items-start justify-between gap-3 p-3 sm:px-4">
                    {/* Photo and signature, only when "Show candidate photo and signature" is on for this exam (Exam Schedule). */}
                    {exam.show_photo_signature && (
                      <div className="flex shrink-0 items-center gap-2">
                        {c.photo_url
                          ? <img src={c.photo_url} alt={`${c.full_name} photo`} className="h-20 w-16 rounded border object-cover" />
                          : <div className="flex h-20 w-16 items-center justify-center rounded border bg-muted/40"><User className="size-8 text-muted-foreground/40" /></div>}
                        {c.signature_url
                          ? <img src={c.signature_url} alt={`${c.full_name} signature`} className="h-12 w-28 rounded border bg-white object-contain" />
                          : <div className="h-12 w-28 rounded border bg-muted/30" />}
                      </div>
                    )}
                    <p className="min-w-0 flex-1 truncate pt-2 text-lg font-semibold" title={c.full_name}>{c.full_name}</p>
                    <div className="flex items-start gap-3">
                      <Button
                        size="lg" className="min-w-32 bg-success text-success-foreground hover:bg-success/90"
                        disabled={allowMutation.isPending || (seating && !labChoice)}
                        onClick={() => handleAllow(c, labChoice ? Number(labChoice) : undefined)}
                      >Allow</Button>
                      <div className="flex w-52 flex-col gap-2">
                        <Button
                          size="lg" variant="outline" className="w-full border-destructive text-destructive hover:bg-destructive/10"
                          disabled={disallowMutation.isPending}
                          onClick={() => {
                            const why = rr.reason === "Other" ? rr.other.trim() : rr.reason
                            if (!why) { toast.error("Select a reason first."); return }
                            disallowMutation.mutate({ id: c.id, why })
                          }}
                        >Disallow</Button>
                        <Select value={rr.reason || undefined} onValueChange={(v) => setRowReasons((prev) => ({ ...prev, [c.id]: { reason: v, other: prev[c.id]?.other || "" } }))}>
                          <SelectTrigger className="w-full"><SelectValue placeholder="Select reason" /></SelectTrigger>
                          <SelectContent>{DISALLOW_REASONS.map((r) => <SelectItem key={r} value={r}>{r}</SelectItem>)}</SelectContent>
                        </Select>
                        {rr.reason === "Other" && (
                          <Input placeholder="Type the reason" value={rr.other} onChange={(e) => setRowReasons((prev) => ({ ...prev, [c.id]: { reason: "Other", other: e.target.value } }))} />
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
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

      <Dialog open={!!allowedPopup} onOpenChange={(o) => { if (!o) closeAllowedPopup() }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-success">Candidate allowed successfully</DialogTitle>
            <DialogDescription>{allowedPopup?.name} is allowed for the exam.</DialogDescription>
            {/* The allocated seat number; when there is none, only the label "Seat No:" is shown. */}
            <p className="text-lg font-semibold text-foreground">
              Seat No:{allowedPopup?.seat ? ` ${allowedPopup.seat}` : ""}
              {allowedPopup?.seat && allowedPopup.lab ? <span className="ml-3 text-sm font-normal text-muted-foreground">{allowedPopup.lab}</span> : null}
            </p>
          </DialogHeader>
          <DialogFooter><Button autoFocus onClick={closeAllowedPopup}>OK</Button></DialogFooter>
        </DialogContent>
      </Dialog>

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
