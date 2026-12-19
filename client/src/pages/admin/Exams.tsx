import { ProcessingIndicator, useVisiblePending } from "@/components/ui/processing-indicator"
import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Link, useNavigate } from "react-router-dom"
import { ArrowLeft, Plus, Trash2, CalendarClock, Download, PlayCircle, Copy, Pencil, Library, ScrollText } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import { formatDate, formatDateTime, formatDateTimeWithSeconds, formatDurationMinutes, formatDurationMsWithSeconds } from "@/lib/formatDate"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Switch } from "@/components/ui/switch"
import type { RegisteredExam } from "@/api/types"
import { questionPreview } from "@/components/QuestionText"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@/components/ui/table"
import {
  Dialog, DialogDescription, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog"
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select"

const emptyForm = {
  name: "", registeredExamId: "", standardId: "", centreId: "", centreIds: [] as string[], examDate: "", startTime: "",
  durationMinutes: "60", passingMarks: "40", notes: "",
  loginWindowMinutes: "30", gracePeriodMinutes: "25", submitButtonAfterMinutes: "0", showProvisionalResult: true,
  compensateLateLogin: true, negativeMarking: false, seatNumberRequired: false, showPhotoSignature: false, calculatorAllowed: false, livePhotoCapture: false, verificationCloseMinutes: "", verificationOpenMinutes: "", passwordMode: "dob", ownPassword: "", rollNumberSource: "auto",
}

type SectionForm = { bankId: string; mode: "random" | "manual"; questionCount: string; questionIds: number[]; language: string }
const emptySection: SectionForm = { bankId: "", mode: "random", questionCount: "10", questionIds: [], language: "" }

// Two separate pages share this component: "registered" (register exam names) and "schedule" (schedule exams).
export default function Exams({ view = "schedule" }: { view?: "registered" | "schedule" }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: exams, isLoading } = useQuery({ queryKey: ["exams"], queryFn: () => adminApi.exams.list() })
  const { data: standards } = useQuery({ queryKey: ["standards"], queryFn: () => adminApi.standards.list() })
  const { data: centres } = useQuery({ queryKey: ["centres"], queryFn: () => adminApi.centres.list() })
  const { data: banks } = useQuery({ queryKey: ["question-banks"], queryFn: () => adminApi.questionBanks.list() })
  const { data: registered } = useQuery({ queryKey: ["registered-exams"], queryFn: () => adminApi.registeredExams.list() })
  const [open, setOpen] = React.useState(false)
  const [extraSlots, setExtraSlots] = React.useState<{ examDate: string; startTime: string }[]>([])
  const [newRegName, setNewRegName] = React.useState("")
  const [addRegOpen, setAddRegOpen] = React.useState(false)
  const [bankExam, setBankExam] = React.useState<any>(null)
  const [bankSections, setBankSections] = React.useState<SectionForm[]>([{ ...emptySection }])
  const [pullDone, setPullDone] = React.useState(false)
  const [form, setForm] = React.useState(emptyForm)
  const [sections, setSections] = React.useState<SectionForm[]>([])
  const [logoFile, setLogoFile] = React.useState<File | null>(null)
  const [editingExam, setEditingExam] = React.useState<any>(null)
  const [editForm, setEditForm] = React.useState({ name: "", centreIds: [] as string[], examDate: "", startTime: "", durationMinutes: "60", passingMarks: "", notes: "", seatNumberRequired: false, showPhotoSignature: false, livePhotoCapture: false, calculatorAllowed: false, rollNumberSource: "auto", verificationCloseMinutes: "", verificationOpenMinutes: "", passwordMode: "dob", ownPassword: "" })

  const [createMultiLanguage, setCreateMultiLanguage] = React.useState(false)
  const [editMultiLanguage, setEditMultiLanguage] = React.useState(false)

  const sectionsIncomplete = sections.some((s) =>
    !s.bankId || (createMultiLanguage && !s.language) || (s.mode === "random" ? !s.questionCount : s.questionIds.length === 0)
  )

  const createMutation = useMutation({
    mutationFn: async () => {
      const exam = await adminApi.exams.create({
        ...form,
        centreId: form.centreIds[0] || form.centreId,
        centreIds: form.centreIds.length ? form.centreIds.map(Number) : (form.centreId ? [Number(form.centreId)] : []),
        slots: extraSlots.filter((s) => s.examDate && s.startTime),
        durationMinutes: Number(form.durationMinutes),
        passingMarks: Number(form.passingMarks),
        loginWindowMinutes: Number(form.loginWindowMinutes),
        gracePeriodMinutes: Number(form.gracePeriodMinutes),
        submitButtonAfterMinutes: Number(form.submitButtonAfterMinutes),
        sections: sections.map((s) =>
          s.mode === "manual"
            ? { bankId: Number(s.bankId), questionIds: s.questionIds, language: s.language || undefined }
            : { bankId: Number(s.bankId), questionCount: Number(s.questionCount), language: s.language || undefined }
        ),
      })
      if (createMultiLanguage) await adminApi.exams.setMultiLanguage(exam.id, true)
      // A logo is optional and uploaded as a separate step right after creation succeeds —
      // if this upload fails, the exam itself was still created successfully.
      if (logoFile) {
        try {
          await adminApi.exams.uploadLogo(exam.id, logoFile)
        } catch (error) {
          toast.error(`Exam scheduled, but the logo upload failed: ${getErrorMessage(error)}`)
        }
      }
      return exam
    },
    onSuccess: (_data, _vars) => {
      queryClient.invalidateQueries({ queryKey: ["exams"] })
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      queryClient.invalidateQueries({ queryKey: ["students"] })
      queryClient.invalidateQueries({ queryKey: ["hall-tickets"] })
      toast.success("Exam scheduled")
      setOpen(false)
      setForm(emptyForm)
      setSections([])
      setCreateMultiLanguage(false)
      setExtraSlots([])
      setLogoFile(null)
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  const registerMutation = useMutation({
    mutationFn: () => adminApi.registeredExams.create(newRegName.trim()),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      toast.success("Exam registered")
      setNewRegName("")
      setAddRegOpen(false)
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const unregisterMutation = useMutation({
    mutationFn: (id: number) => adminApi.registeredExams.remove(id),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["registered-exams"] }); toast.success("Registered exam removed") },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const bankMutation = useMutation({
    mutationFn: () => adminApi.exams.setSections(bankExam.id, bankSections.map((s) =>
      s.mode === "manual"
        ? { bankId: Number(s.bankId), questionIds: s.questionIds, language: s.language || undefined }
        : { bankId: Number(s.bankId), questionCount: Number(s.questionCount), language: s.language || undefined }
    )),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["exams"] })
      toast.success(bankExam?.multi_language_enabled ? "Question bank added" : "Question bank linked")
      setPullDone(true)
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const bankIncomplete = bankSections.some((s) =>
    !s.bankId || (!!bankExam?.multi_language_enabled && !s.language) || (s.mode === "random" ? !s.questionCount : s.questionIds.length === 0)
  )
  const scheduledRegIds = new Set((exams || []).map((e) => e.registered_exam_id).filter(Boolean))
  const unscheduledRegistered = (registered || []).filter((r) => !scheduledRegIds.has(r.id))
  const selectedRegistered = registered?.find((r) => String(r.id) === form.registeredExamId)

  const bankProcessing = useVisiblePending(bankMutation.isPending)
  const { data: pull } = useQuery({
    queryKey: ["pull-progress", bankExam?.id],
    queryFn: () => adminApi.exams.pullProgress(bankExam.id),
    enabled: !!bankExam && (bankMutation.isPending || pullDone),
    refetchInterval: bankMutation.isPending ? 500 : false,
  })
  function closeBank() {
    setBankExam(null)
    setBankSections([{ ...emptySection }])
    setPullDone(false)
  }
  const editMutation = useMutation({
    mutationFn: async () => {
      const result = await adminApi.exams.update(editingExam.id, { ...editForm, centreId: editForm.centreIds[0], centreIds: editForm.centreIds.map(Number), durationMinutes: Number(editForm.durationMinutes) })
      if (editMultiLanguage !== !!editingExam.multi_language_enabled) await adminApi.exams.setMultiLanguage(editingExam.id, editMultiLanguage)
      return result
    },
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ["exams"] }); toast.success("Exam details and centres updated"); setEditingExam(null) },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  function openEdit(exam: any) {
    setEditingExam(exam)
    setEditMultiLanguage(!!exam.multi_language_enabled)
    setEditForm({
      name: exam.name || "",
      centreIds: centres?.filter(c => (exam.centre_name || "").split(" / ").includes(c.name)).map(c => String(c.id)) || (exam.centre_id ? [String(exam.centre_id)] : []),
      examDate: String(exam.exam_date || "").slice(0, 10), startTime: String(exam.start_time || "").slice(0, 5),
      durationMinutes: String(exam.duration_minutes || 60), passingMarks: exam.passing_marks != null ? String(exam.passing_marks) : "", notes: exam.notes || "", seatNumberRequired: !!exam.seat_number_required, calculatorAllowed: !!exam.calculator_allowed, showPhotoSignature: !!exam.show_photo_signature, livePhotoCapture: !!exam.live_photo_capture, verificationCloseMinutes: exam.verification_close_minutes === null || exam.verification_close_minutes === undefined ? "" : String(exam.verification_close_minutes), verificationOpenMinutes: exam.verification_open_minutes === null || exam.verification_open_minutes === undefined ? "" : String(exam.verification_open_minutes),
      passwordMode: exam.password_mode || "dob", ownPassword: exam.own_password || "", rollNumberSource: exam.roll_number_source || "auto",
    })
  }

  const deleteMutation = useMutation({
    mutationFn: (id: number) => adminApi.exams.remove(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["exams"] })
      toast.success("Exam deleted")
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  const startMutation = useMutation({
    mutationFn: (id: number) => adminApi.exams.start(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["exams"] })
      toast.success("Exam started — students can now log in")
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  function copyPassword(password: string) {
    navigator.clipboard.writeText(password)
    toast.success("Password copied")
  }

  // An exam that runs in several batches opens a pop-up listing every batch with its scheduled
  // candidates and a Download button; a single-batch exam downloads straight away.
  const [sheetBatches, setSheetBatches] = React.useState<any[] | null>(null)
  function openAttendanceSheet(exam: any) {
    const siblings = (exams || [])
      .filter((x: any) => (exam.registered_exam_id != null ? x.registered_exam_id === exam.registered_exam_id : x.name === exam.name))
      .sort((x: any, y: any) => `${String(x.exam_date).slice(0, 10)} ${x.start_time}`.localeCompare(`${String(y.exam_date).slice(0, 10)} ${y.start_time}`))
    if (siblings.length > 1) setSheetBatches(siblings)
    else downloadAttendanceSheet(exam.id, exam.name)
  }

  // Activity Log PDF (after the batch is stopped): generated for this download only, never stored.
  // Complete (time-wise), candidate-wise, or one candidate.
  const [activityExam, setActivityExam] = React.useState<any | null>(null)
  const [activityStudent, setActivityStudent] = React.useState("")
  const { data: activityStudents } = useQuery({
    queryKey: ["activity-students", activityExam?.id],
    queryFn: () => adminApi.students.list({ examId: String(activityExam.id) }),
    enabled: !!activityExam,
  })
  async function downloadActivityLog(opts: { mode?: "all" | "candidates"; studentId?: number }) {
    if (!activityExam) return
    try {
      const res = await adminApi.exams.downloadActivityLog(activityExam.id, opts)
      const url = URL.createObjectURL(res.data as Blob)
      const a = document.createElement("a")
      a.href = url
      const kind = opts.studentId ? "candidate" : opts.mode === "candidates" ? "candidate-wise" : "complete"
      a.download = `activity-log-${kind}-${String(activityExam.name).replace(/\s+/g, "-")}-${String(activityExam.start_time).slice(0, 5).replace(":", "")}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      toast.error(await blobMessage(error))
    }
  }

  async function downloadAttendanceSheet(id: number, name: string, batchTime?: string) {
    try {
      const res = await adminApi.exams.downloadAttendanceSheet(id)
      const url = URL.createObjectURL(res.data as Blob)
      const a = document.createElement("a")
      a.href = url
      a.download = `attendance-${name.replace(/\s+/g, "-")}${batchTime ? `-${batchTime.replace(":", "")}` : ""}.pdf`
      a.click()
      URL.revokeObjectURL(url)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Button variant="outline" size="sm" onClick={() => navigate("/admin/exams")}><ArrowLeft className="size-4" /> Back</Button>
      </div>
      {view === "registered" && (
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Registered Exams</CardTitle>
          <Button size="sm" onClick={() => setAddRegOpen(true)}><Plus className="size-4" /> Add Exam Name</Button>
        </CardHeader>
        <CardContent className="flex flex-col">
          {(registered || []).length === 0 && <p className="text-sm text-muted-foreground">No exams registered yet. Click "Add Exam Name" to add one.</p>}
          {registered?.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-3 last:border-b-0">
              <div className="flex flex-wrap items-center gap-3">
                <Link to={`/admin/exams/registered/${r.id}`} className="font-semibold text-primary underline-offset-4 hover:underline">{r.name}</Link>
                <span className="text-xs text-muted-foreground">{r.student_count} student{r.student_count === 1 ? "" : "s"}</span>
                {r.scheduled_exam_id ? <Badge variant="secondary" className="text-[10px]">Scheduled</Badge> : null}
              </div>
              <button type="button" title="Remove" className="text-destructive" onClick={() => { if (confirm(`Remove registered exam "${r.name}"?`)) unregisterMutation.mutate(r.id) }}>
                <Trash2 className="size-4" />
              </button>
            </div>
          ))}
        </CardContent>
      </Card>
      )}
      <Dialog open={addRegOpen} onOpenChange={setAddRegOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader><DialogTitle>Add Exam Name</DialogTitle></DialogHeader>
          <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (newRegName.trim()) registerMutation.mutate() }}>
            <Input autoFocus placeholder="e.g. JCA Entrance" value={newRegName} onChange={(e) => setNewRegName(e.target.value)} />
            <p className="text-xs text-muted-foreground">After adding, click the exam name to choose which fields its registration form shows.</p>
            <DialogFooter><Button type="submit" disabled={!newRegName.trim() || registerMutation.isPending}>{registerMutation.isPending ? "Adding..." : "Add Exam Name"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {view === "schedule" && (<>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Exam Schedule</h1>
        </div>
        <Button onClick={() => setOpen(true)}>
          <Plus /> Schedule Exam
        </Button>
      </div>

      <Card>
        <CardHeader><CardTitle className="text-base">All Exams</CardTitle></CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Exam</TableHead>
                <TableHead>Standard</TableHead>
                <TableHead>Centre</TableHead>
                <TableHead>Date &amp; Time</TableHead>
                <TableHead>Duration</TableHead>
                <TableHead>Questions</TableHead>
                <TableHead>Question Bank</TableHead>
                <TableHead>Candidates</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Access</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && (
                <TableRow><TableCell colSpan={11} className="text-center text-muted-foreground">Loading...</TableCell></TableRow>
              )}
              {!isLoading && (exams || []).length === 0 && (
                <TableRow><TableCell colSpan={11} className="text-center text-muted-foreground">No exams scheduled yet.</TableCell></TableRow>
              )}
              {exams?.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="font-medium">
                    <Link to={`/admin/exams/schedule/${e.id}`} className="rounded bg-primary/10 px-1.5 py-0.5 font-semibold text-primary underline-offset-4 hover:underline" title="Open exam details">{e.name}</Link>
                    {e.desk_logins?.length ? e.desk_logins.map((d) => (
                      <div key={d.userId} className="text-[10px] font-normal text-muted-foreground">
                        Desk ID: {d.userId}{d.centreId ? ` (${d.centreName})` : ""}
                      </div>
                    )) : e.desk_user_id && <div className="text-[10px] font-normal text-muted-foreground">Desk ID: {e.desk_user_id}</div>}
                    {e.negative_marking && (
                      <Badge variant="outline" className="ml-2 text-[10px]" title="Negative marking: -25% of a question's marks per wrong answer">−ve</Badge>
                    )}
                    {e.logo_url && (
                      <img src={e.logo_url} alt="" className="ml-2 inline-block size-4 rounded-sm align-middle" title="Custom exam logo set" />
                    )}
                  </TableCell>
                  <TableCell>{e.standard_name}</TableCell>
                  <TableCell>{e.centre_name}</TableCell>
                  <TableCell>{formatDate(e.exam_date)} · {e.start_time}</TableCell>
                  <TableCell className="font-mono">{formatDurationMinutes(e.duration_minutes)}</TableCell>
                  <TableCell>{e.question_count_actual}</TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <span
                        className={`inline-block size-3 rounded-full ${Number(e.question_count_actual) > 0 ? "bg-green-500" : "bg-red-500"}`}
                        title={Number(e.question_count_actual) > 0 ? "Question bank active" : "No question bank linked"}
                      />
                      <Button variant="outline" size="icon" className="border-primary/40 text-primary hover:bg-primary/10 hover:text-primary" title="Add / change question bank" onClick={() => { setBankExam(e); setBankSections([{ ...emptySection }]) }}>
                        <Library className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-col items-start gap-1">
                      <button type="button" onClick={() => e.registered_exam_id ? navigate(`/admin/reports/registrations/${e.registered_exam_id}`) : toast.error("This exam is not linked to registration records.")} className="inline-flex min-w-8 justify-center rounded-md bg-primary px-2.5 py-0.5 text-sm font-semibold text-primary-foreground hover:opacity-85" title="Open registration records and sync candidates">{e.pulled_count ?? e.candidate_count}</button>
                      {e.registered_exam_id && <span className="text-[10px] font-medium text-success">{Number(e.pulled_count ?? 0) > 0 ? "Successful" : "Pending sync"}</span>}
                    </div>
                  </TableCell>
                  <TableCell>
                    {/* Automatic: Upcoming -> Running (after Start Exam) -> Completed (after Stop Exam). */}
                    {e.status === "cancelled" ? (
                      <Badge variant="destructive">Cancelled</Badge>
                    ) : e.stopped_at ? (
                      <Badge variant="secondary">Completed</Badge>
                    ) : e.started_at ? (
                      <Badge variant="success">Running</Badge>
                    ) : (
                      <Badge variant="outline">Upcoming</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    {e.started_at ? (
                      <div className="flex flex-col gap-0.5">
                        <button
                          type="button"
                          onClick={() => e.access_password && copyPassword(e.access_password)}
                          className="flex items-center gap-1 font-mono text-xs underline decoration-dotted underline-offset-2 hover:text-primary"
                          title="Copy password"
                        >
                          {e.access_password} <Copy className="size-3" />
                        </button>
                        {e.stop_password && !e.stopped_at && (
                          <button
                            type="button"
                            onClick={() => copyPassword(e.stop_password!)}
                            className="flex items-center gap-1 font-mono text-[11px] text-destructive underline decoration-dotted underline-offset-2"
                            title="Stop exam password - click to copy"
                          >
                            Stop pwd: {e.stop_password} <Copy className="size-3" />
                          </button>
                        )}
                        <span className="text-[10px] text-muted-foreground">
                          Started {formatDateTime(e.started_at)}{e.stopped_at ? ` · Stopped ${formatDateTime(e.stopped_at)}` : ""}
                        </span>
                      </div>
                    ) : (
                      <Button size="sm" className="bg-success text-success-foreground hover:bg-success/90" onClick={() => startMutation.mutate(e.id)} disabled={startMutation.isPending}>
                        <PlayCircle className="size-3.5" /> Start Batch
                      </Button>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    <Button variant="ghost" size="icon" title="Edit exam and centres" onClick={() => openEdit(e)}><Pencil className="size-4" /></Button>
                    <Button variant="ghost" size="icon" title="Download attendance sheet" onClick={() => openAttendanceSheet(e)}>
                      <Download className="size-4" />
                    </Button>
                    {e.stopped_at && (
                      <Button variant="ghost" size="icon" title="Download activity log PDF" onClick={() => { setActivityStudent(""); setActivityExam(e) }}>
                        <ScrollText className="size-4" />
                      </Button>
                    )}
                    <Button variant="ghost" size="icon" onClick={() => { if (confirm(`Delete exam "${e.name}"?`)) deleteMutation.mutate(e.id) }}>
                      <Trash2 className="size-4 text-destructive" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
      </>)}

      <Dialog open={!!activityExam} onOpenChange={(o) => !o && setActivityExam(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Activity Log</DialogTitle>
            <DialogDescription>
              {activityExam?.name} · {String(activityExam?.start_time || "").slice(0, 5)}. Every activity with date, time, candidate name, roll number
              and each answer selected. The PDF is generated now and is not saved anywhere.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <Button onClick={() => downloadActivityLog({ mode: "all" })}><ScrollText className="size-4" /> Complete log - one PDF (time-wise)</Button>
            <Button variant="outline" onClick={() => downloadActivityLog({ mode: "candidates" })}><ScrollText className="size-4" /> Candidate-wise - one PDF</Button>
            <div className="flex flex-col gap-2 rounded-lg border p-3">
              <Label>One candidate</Label>
              <Select value={activityStudent} onValueChange={setActivityStudent}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Select candidate" /></SelectTrigger>
                <SelectContent>
                  {(activityStudents || []).map((st) => (
                    <SelectItem key={st.id} value={String(st.id)}>{st.full_name} — {st.roll_number || st.email}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button variant="outline" disabled={!activityStudent} onClick={() => downloadActivityLog({ studentId: Number(activityStudent) })}>
                <Download className="size-4" /> Download this candidate's log
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={!!sheetBatches} onOpenChange={(o) => !o && setSheetBatches(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Attendance sheets - {sheetBatches?.[0]?.name}</DialogTitle>
          </DialogHeader>
          <div className="overflow-hidden rounded-lg border">
            <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b bg-muted/40 px-3 py-2 text-xs font-semibold text-muted-foreground">
              <span>Batch (date &amp; time)</span><span>Candidates</span><span />
            </div>
            {(sheetBatches || []).map((b) => (
              <div key={b.id} className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b px-3 py-2 text-sm last:border-b-0">
                <span>{formatDate(b.exam_date)} · <span className="font-mono">{String(b.start_time).slice(0, 5)}</span></span>
                <span className="text-center font-medium">{b.candidate_count ?? 0}</span>
                <Button size="sm" onClick={() => downloadAttendanceSheet(b.id, b.name, String(b.start_time).slice(0, 5))}>
                  <Download className="size-3.5" /> Download
                </Button>
              </div>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><CalendarClock className="size-5" /> Schedule New Exam</DialogTitle>
          </DialogHeader>
          <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); createMutation.mutate() }}>
            <div className="flex items-start gap-2 sm:col-span-2">
              <Switch id="showPhotoSignature" checked={form.showPhotoSignature} onCheckedChange={(c) => setForm({ ...form, showPhotoSignature: c })} />
              <Label htmlFor="showPhotoSignature" className="flex flex-col items-start gap-0.5 font-normal">
                <span>Show candidate photo and signature on the exam page</span>
              </Label>
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Select Exam</Label>
              <Select
                value={form.registeredExamId}
                onValueChange={(v) => {
                  const r = registered?.find((x) => String(x.id) === v)
                  const prev = registered?.find((x) => String(x.id) === form.registeredExamId)
                  // Fill the display name from the selection unless the admin already typed their own.
                  const keepTyped = form.name.trim() && form.name !== (prev?.name || "")
                  setForm({ ...form, registeredExamId: v, name: keepTyped ? form.name : r?.name || "" })
                }}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder={unscheduledRegistered.length ? "Select a registered exam" : "No unscheduled registered exams"} /></SelectTrigger>
                <SelectContent>
                  {unscheduledRegistered.map((r) => <SelectItem key={r.id} value={String(r.id)}>{r.name}</SelectItem>)}
                </SelectContent>
              </Select>
              {selectedRegistered && (
                <p className="text-sm font-medium text-primary">{selectedRegistered.student_count} student{selectedRegistered.student_count === 1 ? "" : "s"} registered for this exam</p>
              )}
              <Label className="mt-2">Exam Name</Label>
              <Input
                placeholder="Exam name"
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Standard (optional)</Label>
              <Select value={form.standardId} onValueChange={(v) => setForm({ ...form, standardId: v })}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Select standard" /></SelectTrigger>
                <SelectContent>
                  {standards?.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <Label>Exam Centres (select one or more)</Label>
              <div className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
                {centres?.map((c) => {
                  const checked = form.centreIds.includes(String(c.id)) || (!form.centreIds.length && form.centreId === String(c.id))
                  return <label key={c.id} className="flex items-center gap-2 text-sm">
                    <Checkbox checked={checked} onCheckedChange={(v) => {
                      const next = v ? [...new Set([...form.centreIds, String(c.id)])] : form.centreIds.filter((id) => id !== String(c.id))
                      setForm({ ...form, centreIds: next, centreId: next[0] || "" })
                    }} />
                    <span>{c.name}{c.city ? ` — ${c.city}` : ""}</span>
                  </label>
                })}
              </div>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Exam Date</Label>
              <Input type="date" value={form.examDate} onChange={(e) => setForm({ ...form, examDate: e.target.value })} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Start Time</Label>
              <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} required />
            </div>
            <div className="flex flex-col gap-2 sm:col-span-2">
              <div className="flex items-center justify-between">
                <Label>More dates &amp; times <span className="font-normal text-muted-foreground">(same password, desk ID and questions)</span></Label>
                <Button type="button" size="sm" variant="outline" onClick={() => setExtraSlots((prev) => [...prev, { examDate: "", startTime: "" }])}>
                  <Plus /> Add date &amp; time
                </Button>
              </div>
              {extraSlots.map((slot, i) => (
                <div key={i} className="flex items-end gap-2">
                  <Input type="date" value={slot.examDate} onChange={(e) => setExtraSlots((prev) => prev.map((s, idx) => (idx === i ? { ...s, examDate: e.target.value } : s)))} required />
                  <Input type="time" value={slot.startTime} onChange={(e) => setExtraSlots((prev) => prev.map((s, idx) => (idx === i ? { ...s, startTime: e.target.value } : s)))} required />
                  <Button type="button" variant="ghost" size="icon" onClick={() => setExtraSlots((prev) => prev.filter((_, idx) => idx !== i))}><Trash2 className="size-4 text-destructive" /></Button>
                </div>
              ))}
                          </div>
            <div className="flex flex-col gap-1.5">
              <Label>Duration (minutes)</Label>
              <Input type="number" min={5} max={300} value={form.durationMinutes} onChange={(e) => setForm({ ...form, durationMinutes: e.target.value })} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Passing Marks</Label>
              <Input type="number" min={0} step="0.01" value={form.passingMarks} onChange={(e) => setForm({ ...form, passingMarks: e.target.value })} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Login Window (minutes before start)</Label>
              <Input type="number" min={0} max={180} value={form.loginWindowMinutes} onChange={(e) => setForm({ ...form, loginWindowMinutes: e.target.value })} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Grace Period (minutes after start)</Label>
              <Input type="number" min={0} max={180} value={form.gracePeriodMinutes} onChange={(e) => setForm({ ...form, gracePeriodMinutes: e.target.value })} required />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Show Submit Button After (minutes of each candidate's own exam time)</Label>
              <Input type="number" min={0} max={300} value={form.submitButtonAfterMinutes} onChange={(e) => setForm({ ...form, submitButtonAfterMinutes: e.target.value })} required />
            </div>
            <div className="flex items-center gap-2 sm:col-span-2">
              <Switch
                id="showProvisionalResult"
                checked={form.showProvisionalResult}
                onCheckedChange={(c) => setForm({ ...form, showProvisionalResult: c })}
              />
              <Label htmlFor="showProvisionalResult" className="font-normal">
                Show provisional result to students immediately after they submit
              </Label>
            </div>
            <div className="flex items-start gap-2 sm:col-span-2">
              <Switch
                id="compensateLateLogin"
                checked={form.compensateLateLogin}
                onCheckedChange={(c) => setForm({ ...form, compensateLateLogin: c })}
              />
              <Label htmlFor="compensateLateLogin" className="flex flex-col items-start gap-0.5 font-normal">
                <span>Grant full duration to candidates who log in during the grace period</span>
                <span className="text-xs text-muted-foreground">
                  On: a candidate who logs in a few minutes late (within the grace period) still gets the
                  full duration, counted from their actual login. Off: everyone shares the same fixed
                  deadline (start time + duration), so logging in late costs them time.
                </span>
              </Label>
            </div>
            <div className="flex items-start gap-2 sm:col-span-2">
              <Switch
                id="negativeMarking"
                checked={form.negativeMarking}
                onCheckedChange={(c) => setForm({ ...form, negativeMarking: c })}
              />
              <Label htmlFor="negativeMarking" className="flex flex-col items-start gap-0.5 font-normal">
                <span>Enable negative marking</span>
                <span className="text-xs text-muted-foreground">
                  Each wrong answer deducts 25% of that question's own marks — 1 mark → -0.25,
                  2 marks → -0.50, 3 marks → -0.75, 4 marks → -1.00 — worked out automatically
                  from each question's marks, no separate setup needed.
                </span>
              </Label>
            </div>
            <div className="flex items-start gap-2 sm:col-span-2">
              <Switch id="seatNumberRequired" checked={form.seatNumberRequired} onCheckedChange={(c) => setForm({ ...form, seatNumberRequired: c })} />
              <Label htmlFor="seatNumberRequired" className="flex flex-col items-start gap-0.5 font-normal">
                <span>Seating Arrangement</span>
              </Label>
            </div>
            <div className="flex items-start gap-2 sm:col-span-2">
              <Switch id="livePhotoCapture" checked={form.livePhotoCapture} onCheckedChange={(c) => setForm({ ...form, livePhotoCapture: c })} />
              <Label htmlFor="livePhotoCapture" className="flex flex-col items-start gap-0.5 font-normal">
                <span>Live Photo Capture</span>
              </Label>
            </div>
            <div className="flex items-start gap-2 sm:col-span-2">
              <Switch id="calculatorAllowed" checked={form.calculatorAllowed} onCheckedChange={(c) => setForm({ ...form, calculatorAllowed: c })} />
              <Label htmlFor="calculatorAllowed" className="flex flex-col items-start gap-0.5 font-normal">
                <span>Calculator</span>
              </Label>
            </div>
            <RollNumberSourceField idPrefix="create" value={form.rollNumberSource} reg={selectedRegistered} onChange={(v) => setForm({ ...form, rollNumberSource: v })} />
            <PasswordModeField idPrefix="create" mode={form.passwordMode} own={form.ownPassword} onChange={(m, o) => setForm({ ...form, passwordMode: m, ownPassword: o })} />
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Open Verification Desk before exam start (minutes)</Label>
              <Input type="number" min={0} max={600} placeholder="Leave empty to open from the start" value={form.verificationOpenMinutes} onChange={(e) => setForm({ ...form, verificationOpenMinutes: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Close Verification Desk after exam start (minutes)</Label>
              <Input type="number" min={0} max={600} placeholder="Leave empty to keep it open" value={form.verificationCloseMinutes} onChange={(e) => setForm({ ...form, verificationCloseMinutes: e.target.value })} />
            </div>
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Exam Logo (optional)</Label>
              <Input
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={(e) => setLogoFile(e.target.files?.[0] || null)}
              />
              <p className="text-xs text-muted-foreground">
                Shown next to the exam name on the student exam page. If not set, the academy's default logo is used.
              </p>
            </div>
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3 sm:col-span-2">
              <div>
                <p className="text-sm font-medium">Multiple Language</p>
                <p className="text-xs text-muted-foreground">Enabled: candidates choose a language after the exam password and get only that language's questions. Disabled: a normal single-language exam.</p>
              </div>
              <Button type="button" size="sm" variant={createMultiLanguage ? "default" : "outline"} onClick={() => { setCreateMultiLanguage((v) => !v); setSections([]) }}>
                {createMultiLanguage ? "Enabled" : "Disabled"}
              </Button>
            </div>
            <SectionsEditor key={String(createMultiLanguage)} sections={sections} setSections={setSections} banks={banks} allowNone multiLanguage={createMultiLanguage} />
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label>Notes</Label>
              <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <p className="text-xs text-muted-foreground sm:col-span-2">
              Questions are chosen randomly from each subject's published question bank, and frozen for this exam.
              The login window and grace period control when students are allowed to log in: from
              (start time − login window) up to (start time + grace period).
            </p>
            <DialogFooter className="sm:col-span-2">
              <Button type="submit" disabled={createMutation.isPending || sectionsIncomplete || !form.name.trim()}>
                {createMutation.isPending ? "Scheduling..." : "Schedule Exam"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!bankExam} onOpenChange={(v) => !v && !bankMutation.isPending && closeBank()}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader><DialogTitle>Question Bank — {bankExam?.name}</DialogTitle></DialogHeader>
          <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={(e) => { e.preventDefault(); bankMutation.mutate() }}>
            <SectionsEditor key={`${bankExam?.id}-${bankExam?.multi_language_enabled ? 1 : 0}`} sections={bankSections} setSections={setBankSections} banks={banks} multiLanguage={!!bankExam?.multi_language_enabled} />
            {(bankMutation.isPending || pullDone) && pull && pull.sections.length > 0 && (() => {
              const done = pull.sections.filter((x) => x.status === "done").length
              const percent = Math.round((done / pull.sections.length) * 100)
              return (
                <div className="sm:col-span-2 rounded-lg border p-3 text-sm">
                  <div className="mb-2 flex items-center justify-between font-semibold">
                    <span>Question bank pull</span>
                    <span>{percent}%</span>
                  </div>
                  <div className="mb-3 h-2 w-full overflow-hidden rounded bg-muted">
                    <div className="h-2 rounded bg-success transition-all" style={{ width: `${percent}%` }} />
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {pull.sections.map((x) => {
                      const bank = banks?.find((b) => b.id === x.bankId)
                      return (
                        <li key={x.ordinal} className="flex items-center justify-between gap-2">
                          <span>{x.ordinal}. {bank?.name || `Bank ${x.bankId}`}{bankExam?.multi_language_enabled && bank?.language ? ` (${bank.language})` : ""}</span>
                          {x.status === "running" && <span className="font-medium text-success">Running</span>}
                          {x.status === "pending" && <span className="text-muted-foreground">Pending</span>}
                          {x.status === "done" && <span className="font-medium">Done · {x.pulled} questions</span>}
                        </li>
                      )
                    })}
                  </ul>
                  {pull.state === "done" && (
                    <div className="mt-3 border-t pt-2">
                      <p><span className="text-muted-foreground">Start:</span> {pull.startedAt ? formatDateTimeWithSeconds(pull.startedAt) : "—"}</p>
                      <p><span className="text-muted-foreground">End:</span> {pull.completedAt ? formatDateTimeWithSeconds(pull.completedAt) : "—"}</p>
                      <p><span className="text-muted-foreground">Time taken:</span> {pull.durationMs != null ? formatDurationMsWithSeconds(pull.durationMs) : "—"}</p>
                    </div>
                  )}
                </div>
              )
            })()}
            <DialogFooter className="sm:col-span-2 sm:items-center sm:justify-between">
              <ProcessingIndicator active={bankProcessing} />
              {pullDone ? (
                <Button type="button" onClick={closeBank}>Close</Button>
              ) : (
                <Button type="submit" disabled={bankMutation.isPending || bankIncomplete}>{bankMutation.isPending ? "Processing..." : bankExam?.multi_language_enabled ? "Add Question Bank" : "Link Question Bank"}</Button>
              )}
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={!!editingExam} onOpenChange={(v) => !v && setEditingExam(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader><DialogTitle>Edit Exam / Add Centres</DialogTitle></DialogHeader>
          <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); editMutation.mutate() }}>
            <div className="grid gap-1"><Label>Exam Name</Label><Input value={editForm.name} onChange={e => setEditForm({ ...editForm, name: e.target.value })} required /></div>
            <div className="grid gap-2"><Label>Centres (select one or more)</Label>
              <div className="max-h-36 overflow-y-auto rounded-md border p-3 grid gap-2">
                {centres?.map(c => <label key={c.id} className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={editForm.centreIds.includes(String(c.id))} onChange={e => setEditForm({ ...editForm, centreIds: e.target.checked ? [...editForm.centreIds, String(c.id)] : editForm.centreIds.filter(id => id !== String(c.id)) })} />{c.name}</label>)}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-1"><Label>Date</Label><Input type="date" value={editForm.examDate} onChange={e => setEditForm({ ...editForm, examDate: e.target.value })} required /></div>
              <div className="grid gap-1"><Label>Start Time</Label><Input type="time" value={editForm.startTime} onChange={e => setEditForm({ ...editForm, startTime: e.target.value })} required /></div>
            </div>
            <div className="grid gap-1"><Label>Duration (minutes)</Label><Input type="number" min="1" value={editForm.durationMinutes} onChange={e => setEditForm({ ...editForm, durationMinutes: e.target.value })} required /></div>
            <div className="grid gap-1">
              <Label>Passing Marks</Label>
              <Input type="number" min="0" step="0.01" placeholder={editingExam?.passing_percentage ? `Empty = ${editingExam.passing_percentage}% pass mark` : "Empty = unchanged"} value={editForm.passingMarks} onChange={e => setEditForm({ ...editForm, passingMarks: e.target.value })} />
            </div>
            <div className="grid gap-1"><Label>Open Verification Desk before exam start (minutes)</Label><Input type="number" min="0" max="600" placeholder="Empty = open from the start" value={editForm.verificationOpenMinutes} onChange={e => setEditForm({ ...editForm, verificationOpenMinutes: e.target.value })} /></div>
            <div className="grid gap-1"><Label>Close Verification Desk after exam start (minutes)</Label><Input type="number" min="0" max="600" placeholder="Empty = stays open" value={editForm.verificationCloseMinutes} onChange={e => setEditForm({ ...editForm, verificationCloseMinutes: e.target.value })} /></div>
            <div className="flex items-center gap-2"><Switch id="editSeat" checked={editForm.seatNumberRequired} onCheckedChange={(c) => setEditForm({ ...editForm, seatNumberRequired: c })} /><Label htmlFor="editSeat" className="font-normal">Seating Arrangement</Label></div>
            <div className="flex items-center gap-2"><Switch id="editLive" checked={editForm.livePhotoCapture} onCheckedChange={(c) => setEditForm({ ...editForm, livePhotoCapture: c })} /><Label htmlFor="editLive" className="font-normal">Live Photo Capture</Label></div>
            <div className="flex items-center gap-2"><Switch id="editCalc" checked={editForm.calculatorAllowed} onCheckedChange={(c) => setEditForm({ ...editForm, calculatorAllowed: c })} /><Label htmlFor="editCalc" className="font-normal">Calculator on the exam page</Label></div>
            <RollNumberSourceField idPrefix="edit" value={editForm.rollNumberSource} reg={registered?.find((r) => r.id === editingExam?.registered_exam_id)} onChange={(v) => setEditForm({ ...editForm, rollNumberSource: v })} />
            <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
              <div>
                <p className="text-sm font-medium">Multiple Language</p>
                <p className="text-xs text-muted-foreground">After changing this, add the question banks again (Library icon).</p>
              </div>
              <Button type="button" size="sm" variant={editMultiLanguage ? "default" : "outline"} onClick={() => setEditMultiLanguage((v) => !v)}>
                {editMultiLanguage ? "Enabled" : "Disabled"}
              </Button>
            </div>
            <PasswordModeField idPrefix="edit" mode={editForm.passwordMode} own={editForm.ownPassword} onChange={(m, o) => setEditForm({ ...editForm, passwordMode: m, ownPassword: o })} />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={editForm.showPhotoSignature} onChange={e => setEditForm({ ...editForm, showPhotoSignature: e.target.checked })} />Show candidate photo and signature on the exam page</label>
            <div className="grid gap-1"><Label>Notes</Label><Textarea value={editForm.notes} onChange={e => setEditForm({ ...editForm, notes: e.target.value })} /></div>
            <DialogFooter><Button type="button" variant="outline" onClick={() => setEditingExam(null)}>Cancel</Button><Button type="submit" disabled={editMutation.isPending || !editForm.centreIds.length}>{editMutation.isPending ? "Saving..." : "Save Changes"}</Button></DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// Reads the message out of a blob-typed error response.
async function blobMessage(err: unknown): Promise<string> {
  let msg = getErrorMessage(err)
  const data = (err as { response?: { data?: Blob } }).response?.data
  if (data instanceof Blob) {
    try { msg = JSON.parse(await data.text()).message || msg } catch { /* keep default */ }
  }
  return msg
}

// How candidates log in to this exam: own password (admin types it), system-generated (e.g. ABCD12J) or date of birth.
// How the roll number of this exam's candidates is decided. "Registration number" and "Roll number entered by the
// candidate" only work when that field is switched on for the exam (Exam Schedule > Registered Exam).
function RollNumberSourceField({
  value, onChange, reg, idPrefix,
}: {
  value: string
  onChange: (value: string) => void
  reg?: RegisteredExam
  idPrefix: string
}) {
  const options = [
    { value: "auto", title: "System generated", hint: "A new roll number is given to every candidate automatically.", enabled: true },
    { value: "registration", title: "Registration number", hint: reg?.registration_number_required ? "The registration number the candidate typed on the registration form becomes their roll number." : "Switch on \"Registration number\" for this exam under Registered Exam first.", enabled: !!reg?.registration_number_required },
    { value: "entered", title: "Roll number entered by the candidate", hint: reg?.roll_number_field ? "The roll number the candidate typed on the registration form is used." : "Switch on \"Roll number\" for this exam under Registered Exam first.", enabled: !!reg?.roll_number_field },
  ]
  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <Label>Roll number</Label>
      <div className="flex flex-col gap-2">
        {options.map((o) => (
          <label key={o.value} htmlFor={`${idPrefix}-roll-${o.value}`} className={`flex items-start gap-2 rounded-lg border p-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5 ${o.enabled ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
            <input id={`${idPrefix}-roll-${o.value}`} type="radio" name={`${idPrefix}-rollsource`} className="mt-1 accent-primary" disabled={!o.enabled} checked={value === o.value} onChange={() => onChange(o.value)} />
            <span className="flex flex-col"><span className="font-medium">{o.title}</span><span className="text-xs text-muted-foreground">{o.hint}</span></span>
          </label>
        ))}
      </div>
    </div>
  )
}

function PasswordModeField({
  mode, own, onChange, idPrefix,
}: {
  mode: string
  own: string
  onChange: (mode: string, own: string) => void
  idPrefix: string
}) {
  const options = [
    { value: "dob", title: "Date of birth", hint: "Password = candidate's date of birth (DDMMYYYY). Printed on the hall ticket." },
    { value: "system", title: "System generated", hint: "A random code in capitals (e.g. ABCD12J) is made for every candidate. Printed on the hall ticket." },
    { value: "roll", title: "Roll number", hint: "Password = the candidate's roll number. Not printed on the hall ticket." },
    { value: "own", title: "Own password", hint: "You choose one password for the whole exam. It is not printed on the hall ticket." },
  ]
  return (
    <div className="flex flex-col gap-2 sm:col-span-2">
      <Label>Exam login password</Label>
      <div className="flex flex-col gap-2">
        {options.map((o) => (
          <label key={o.value} htmlFor={`${idPrefix}-${o.value}`} className="flex cursor-pointer items-start gap-2 rounded-lg border p-2.5 text-sm has-[:checked]:border-primary has-[:checked]:bg-primary/5">
            <input id={`${idPrefix}-${o.value}`} type="radio" name={`${idPrefix}-pwmode`} className="mt-1 accent-primary" checked={mode === o.value} onChange={() => onChange(o.value, own)} />
            <span className="flex flex-col"><span className="font-medium">{o.title}</span><span className="text-xs text-muted-foreground">{o.hint}</span></span>
          </label>
        ))}
      </div>
      {mode === "own" && (
        <Input placeholder="Type the password for this exam" value={own} onChange={(e) => onChange(mode, e.target.value)} minLength={4} maxLength={40} required />
      )}
    </div>
  )
}

// The exam's question banks, arranged by language: "Number of Languages" (1-8) blocks, each with "Number of Subjects"
// (1-4) subjects whose banks come from that block's language. The flat list is language-major
// (language 1: subjects 1..S, then language 2: subjects 1..S ...), which is what the server stores.
const MAX_LANGUAGES = 8
function SectionsEditor({
  sections, setSections, banks, allowNone, multiLanguage,
}: {
  sections: SectionForm[]
  setSections: React.Dispatch<React.SetStateAction<SectionForm[]>>
  banks: any[] | undefined
  allowNone?: boolean
  // Off: the classic form (subjects and their question banks, no languages). On: languages, each with its own subjects.
  multiLanguage?: boolean
}) {
  const [langCount, setLangCount] = React.useState(1)
  const [subjectCount, setSubjectCount] = React.useState(sections.length)
  // Languages the question banks are written in.
  const knownLanguages = Array.from(new Set([...(banks || []).map((b: any) => b.language || "English"), "English"]))

  // Rebuilds the flat list for a new number of languages / subjects, keeping what was already filled in.
  function resize(nextLangs: number, nextSubjects: number) {
    setSections((prev) => {
      const next: SectionForm[] = []
      for (let li = 0; li < nextLangs; li++) {
        const lang = subjectCount > 0 && li < langCount ? prev[li * subjectCount]?.language || "" : ""
        for (let si = 0; si < nextSubjects; si++) {
          const old = li < langCount && si < subjectCount ? prev[li * subjectCount + si] : undefined
          next.push(old ? { ...old, language: lang || old.language } : { ...emptySection, language: lang })
        }
      }
      return next
    })
    setLangCount(nextLangs)
    setSubjectCount(nextSubjects)
  }
  const patch = (i: number, change: Partial<SectionForm>) => setSections((prev) => prev.map((s, idx) => (idx === i ? { ...s, ...change } : s)))
  const blockLanguage = (li: number) => sections[li * subjectCount]?.language || ""
  function setBlockLanguage(li: number, language: string) {
    setSections((prev) => prev.map((s, idx) => (Math.floor(idx / subjectCount) === li ? { ...s, language, bankId: "", questionIds: [] } : s)))
  }

  return (
    <>
      <div className="flex flex-col gap-1.5">
        <Label>Number of Subjects{multiLanguage && langCount > 1 ? " (per language)" : ""}</Label>
        <Select value={String(subjectCount)} onValueChange={(v) => resize(langCount, Number(v))}>
          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(allowNone ? [0, 1, 2, 3, 4] : [1, 2, 3, 4]).map((n) => <SelectItem key={n} value={String(n)}>{n === 0 ? "None - add question bank later" : n}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {multiLanguage ? (
      <div className="flex flex-col gap-1.5">
        <Label>Number of Languages</Label>
        <Select value={String(langCount)} onValueChange={(v) => resize(Number(v), subjectCount)}>
          <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {Array.from({ length: MAX_LANGUAGES }, (_, n) => n + 1).map((n) => <SelectItem key={n} value={String(n)}>{n}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      ) : <div className="hidden sm:block" />}
      {subjectCount > 0 && Array.from({ length: langCount }, (_, li) => {
        const language = blockLanguage(li)
        const usedElsewhere = new Set(Array.from({ length: langCount }, (_, k) => k).filter((k) => k !== li).map(blockLanguage).filter(Boolean))
        return (
          <React.Fragment key={li}>
            {multiLanguage && <div className="flex flex-col gap-1.5 border-t pt-3 sm:col-span-2">
              <Label>Language {li + 1} — Select Language</Label>
              <Select value={language} onValueChange={(v) => setBlockLanguage(li, v)}>
                <SelectTrigger className="w-full sm:w-1/2"><SelectValue placeholder="Select language" /></SelectTrigger>
                <SelectContent>
                  {knownLanguages.filter((l) => !usedElsewhere.has(l)).map((l) => <SelectItem key={l} value={l}>{l}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>}
            {Array.from({ length: subjectCount }, (_, si) => {
              const i = li * subjectCount + si
              const section = sections[i]
              if (!section) return null
              const label = multiLanguage && langCount > 1 ? `${language || `Language ${li + 1}`} · Subject ${si + 1}` : `Subject ${si + 1}`
              return (
                <React.Fragment key={si}>
                  <div className="flex flex-col gap-1.5">
                    <Label>{label} — Question Bank</Label>
                    <Select
                      disabled={!!multiLanguage && !language}
                      value={section.bankId}
                      onValueChange={(v) => {
                        const bank = banks?.find((b) => String(b.id) === v)
                        // By default the whole bank is linked.
                        patch(i, { bankId: v, language: (multiLanguage && language) || bank?.language || "English", questionIds: [], mode: "random", questionCount: String(bank?.question_count ?? section.questionCount) })
                      }}
                    >
                      <SelectTrigger className="w-full"><SelectValue placeholder={multiLanguage && !language ? "Select language first" : "Select question bank"} /></SelectTrigger>
                      <SelectContent>
                        {(multiLanguage && language ? banks?.filter((b) => (b.language || "English") === language) : banks)?.map((b) => (
                          <SelectItem key={b.id} value={String(b.id)}>
                            {b.name} — {b.subject || "No subject"} ({b.question_count} published)
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <Label>Questions from this subject</Label>
                      <div className="flex gap-1">
                        <Button type="button" size="sm" variant={section.mode === "random" ? "default" : "outline"} onClick={() => patch(i, { mode: "random" })}>
                          Random count
                        </Button>
                        <Button type="button" size="sm" variant={section.mode === "manual" ? "default" : "outline"} onClick={() => patch(i, { mode: "manual" })}>
                          Choose specific
                        </Button>
                      </div>
                    </div>
                    {section.mode === "random" ? (
                      <>
                        <Input type="number" min={1} max={5000} value={section.questionCount} onChange={(e) => patch(i, { questionCount: e.target.value })} required />
                        <p className="text-xs text-muted-foreground">
                          Linked: {bankSizeOf(banks, section.bankId)} · Asked: {section.questionCount || 0}
                        </p>
                      </>
                    ) : (
                      <SectionQuestionPicker bankId={section.bankId} selected={section.questionIds} onChange={(ids) => patch(i, { questionIds: ids })} />
                    )}
                  </div>
                </React.Fragment>
              )
            })}
          </React.Fragment>
        )
      })}
    </>
  )
}

function bankSizeOf(banks: any[] | undefined, bankId: string) {
  const bank = banks?.find((b) => String(b.id) === bankId)
  return bank ? bank.question_count : 0
}

function SectionQuestionPicker({
  bankId, selected, onChange,
}: {
  bankId: string
  selected: number[]
  onChange: (ids: number[]) => void
}) {
  const { data: bankQuestions, isLoading } = useQuery({
    queryKey: ["questions", { bankId, status: "published" }],
    queryFn: () => adminApi.questions.list({ bankId, status: "published" }),
    enabled: !!bankId,
  })

  if (!bankId) {
    return <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">Pick a question bank first.</p>
  }

  function toggle(id: number, checked: boolean) {
    onChange(checked ? [...selected, id] : selected.filter((qid) => qid !== id))
  }

  return (
    <div className="flex flex-col gap-1.5">
      <div className="max-h-56 overflow-y-auto rounded-md border">
        {isLoading && <p className="p-3 text-sm text-muted-foreground">Loading questions...</p>}
                {bankQuestions?.map((q) => (
          <label key={q.id} className="flex items-start gap-2 border-b p-2 text-sm last:border-b-0 hover:bg-muted/50">
            <Checkbox
              className="mt-0.5"
              checked={selected.includes(q.id)}
              onCheckedChange={(c) => toggle(q.id, !!c)}
            />
            <span className="flex-1">
              {questionPreview(q.question_text)} <span className="text-xs text-muted-foreground">({q.marks} mark{q.marks === 1 ? "" : "s"})</span>
            </span>
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">{selected.length} question{selected.length === 1 ? "" : "s"} selected</p>
    </div>


  )
}
