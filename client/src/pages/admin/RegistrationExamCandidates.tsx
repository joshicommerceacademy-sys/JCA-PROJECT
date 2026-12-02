import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useParams } from "react-router-dom"
import { toast } from "sonner"
import { ArrowLeft, FilePenLine, KeyRound, Menu, ShieldCheck, Trash2, DownloadCloud } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { Student } from "@/api/types"
import ChangeCandidatePasswordDialog from "@/components/admin/ChangeCandidatePasswordDialog"
import DeleteStudentDialog from "@/components/admin/DeleteStudentDialog"
import EditFormDialog from "@/components/admin/EditFormDialog"
import StudentDetailsDialog from "@/components/admin/StudentDetailsDialog"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { PhotoFallback } from "@/components/ui/media-placeholder"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

// Reports > Registrations > (exam): the candidates registered for that one exam, and nothing else.
// The only menu entry is "Change Candidate Password".
export default function RegistrationExamCandidates() {
  const { registeredExamId } = useParams()
  const examId = Number(registeredExamId)
  const [passwordOpen, setPasswordOpen] = React.useState(false)
  const [deleteOpen, setDeleteOpen] = React.useState(false)
  const [editFormOpen, setEditFormOpen] = React.useState(false)
  // Clicking a candidate's name opens their full registration details in a pop-up.
  const [detailStudent, setDetailStudent] = React.useState<Student | null>(null)
  const [passwordStudent, setPasswordStudent] = React.useState<Student | null>(null)

  const { data: registered } = useQuery({ queryKey: ["registered-exams"], queryFn: () => adminApi.registeredExams.list() })
  const { data: students, isLoading, isError } = useQuery<Student[]>({
    queryKey: ["students", { registeredExamId: examId }],
    queryFn: () => adminApi.students.list({ registeredExamId: String(examId) }),
    enabled: Number.isFinite(examId),
  })

  const reg = registered?.find((r) => r.id === examId)
  const list = students || []
  const pending = list.filter((x) => x.status === "pending")

  // Verifying approves the registration, issues the hall ticket and emails it when the exam is already scheduled.
  const queryClient = useQueryClient()
  const verifyMutation = useMutation({
    mutationFn: (ids: number[]) => adminApi.students.verify(ids),
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["students"] })
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      queryClient.invalidateQueries({ queryKey: ["hall-tickets"] })
      const failed = r.emailFailed.length ? ` ${r.emailFailed.length} email(s) failed.` : ""
      toast.success(`Verified ${r.verified}.${r.ticketsIssued ? ` ${r.ticketsIssued} hall ticket(s) issued.` : ""}${r.emailed ? ` ${r.emailed} email(s) sent.` : ""}${failed}`)
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const pullCandidateMutation = useMutation({
    mutationFn: (studentId: number) => adminApi.students.assignSlot(studentId, Number(reg?.scheduled_exam_id)),
    onSuccess: (_d, studentId) => {
      queryClient.invalidateQueries({ queryKey: ["students"] })
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      queryClient.invalidateQueries({ queryKey: ["hall-tickets"] })
      toast.success("Candidate data pulled and linked to the scheduled exam.")
      // After a pull, show the candidate's full registration data.
      const st = list.find((x) => x.id === studentId)
      if (st) setDetailStudent(st)
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  // When the exam is scheduled, every candidate of this registration is pulled automatically.
  const autoPulled = React.useRef<Set<number>>(new Set())
  const scheduledId = reg?.scheduled_exam_id ?? null
  React.useEffect(() => {
    if (!scheduledId || !students) return
    const todo = students.filter((st) => st.exam_id !== scheduledId && !autoPulled.current.has(st.id))
    if (todo.length === 0) return
    todo.forEach((st) => autoPulled.current.add(st.id))
    ;(async () => {
      let pulled = 0
      for (const st of todo) {
        try { await adminApi.students.assignSlot(st.id, scheduledId); pulled += 1 } catch { /* left for manual pull */ }
      }
      queryClient.invalidateQueries({ queryKey: ["students"] })
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      queryClient.invalidateQueries({ queryKey: ["hall-tickets"] })
      if (pulled) toast.success(`${pulled} candidate(s) pulled into the scheduled exam.`)
    })()
  }, [students, scheduledId, queryClient])

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="icon" variant="outline" title="Menu"><Menu className="size-5" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-60">
              <DropdownMenuItem onClick={() => { setPasswordStudent(null); setPasswordOpen(true) }}>
                <KeyRound className="size-4" /> Change Candidate Password
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => setEditFormOpen(true)}>
                <FilePenLine className="size-4" /> Edit Form
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                <Trash2 className="size-4" /> Delete Student
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <h1 className="text-2xl font-semibold tracking-tight">{reg?.name || "Registrations"}</h1>
        </div>
        <Button asChild variant="outline"><Link to="/admin/reports?tab=registrations"><ArrowLeft className="size-4" /> Back</Link></Button>
      </div>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            Candidates <span className="inline-flex min-w-8 justify-center rounded-md bg-primary px-2.5 py-0.5 text-sm font-semibold text-primary-foreground">{list.length}</span>
          </CardTitle>
          <Button size="sm" disabled={!pending.length || verifyMutation.isPending} onClick={() => verifyMutation.mutate(pending.map((x) => x.id))}>
            <ShieldCheck className="size-4" /> Verify All ({pending.length})
          </Button>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Candidate</TableHead>
                  <TableHead>Application ID</TableHead>
                  <TableHead>Roll No.</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Centre</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading && <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">Loading...</TableCell></TableRow>}
                {isError && <TableRow><TableCell colSpan={7} className="text-center text-destructive">Could not load the candidates.</TableCell></TableRow>}
                {!isLoading && !isError && list.length === 0 && (
                  <TableRow><TableCell colSpan={7} className="text-center text-muted-foreground">No candidates registered for this exam yet.</TableCell></TableRow>
                )}
                {list.map((s) => (
                  <TableRow key={s.id}>
                    <TableCell>
                      <div className="flex items-center gap-2 text-left">
                        <Avatar className="size-8">
                          {s.photo_url && <AvatarImage src={s.photo_url} />}
                          <AvatarFallback className="p-0"><PhotoFallback /></AvatarFallback>
                        </Avatar>
                        <div>
                          <button type="button" onClick={() => setDetailStudent(s)} className="text-left font-medium leading-tight text-primary hover:underline" title="View full registration details">{s.full_name}</button>
                          <p className="text-xs leading-tight text-muted-foreground">{s.email}</p>
                          {reg?.scheduled_exam_id && (
                            <Button type="button" size="sm" variant="outline" className="mt-1 h-6 px-2 text-[11px]"
                              disabled={pullCandidateMutation.isPending}
                              onClick={() => pullCandidateMutation.mutate(s.id)}>
                              <DownloadCloud className="mr-1 size-3" /> Pull Candidate Data
                            </Button>
                          )}
                        </div>
                      </div>
                    </TableCell>
                    <TableCell className="font-mono text-xs">{s.application_id || "—"}</TableCell>
                    <TableCell className="font-mono text-xs">{s.roll_number || "—"}</TableCell>
                    <TableCell>{s.phone || "—"}</TableCell>
                    <TableCell>{s.centre_name || "—"}</TableCell>
                    <TableCell><Badge variant={s.status === "allowed" ? "success" : "warning"}>{s.status === "allowed" ? "Verified" : "Not verified"}</Badge></TableCell>
                    <TableCell className="text-right">
                      {s.status !== "allowed" && (
                        <Button size="sm" variant="outline" disabled={verifyMutation.isPending} onClick={() => verifyMutation.mutate([s.id])}>Verify</Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <StudentDetailsDialog
        student={detailStudent}
        open={!!detailStudent}
        onOpenChange={(o) => !o && setDetailStudent(null)}
        onChangePassword={(st) => { setDetailStudent(null); setPasswordStudent(st); setPasswordOpen(true) }}
      />
      <EditFormDialog open={editFormOpen} onOpenChange={setEditFormOpen} students={list} regExam={reg} />
      <DeleteStudentDialog open={deleteOpen} onOpenChange={setDeleteOpen} defaultExamId={Number.isFinite(examId) ? examId : null} />
      <ChangeCandidatePasswordDialog
        open={passwordOpen}
        onOpenChange={(o) => { setPasswordOpen(o); if (!o) setPasswordStudent(null) }}
        students={list}
        preselected={passwordStudent}
      />
    </div>
  )
}
