import * as React from "react"
import { useNavigate, useParams } from "react-router-dom"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { ArrowLeft } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import { formatDate, formatDateTime } from "@/lib/formatDate"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

function DeskStatus({ status }: { status: "not_started" | "active" | "inactive" }) {
  if (status === "active") return <Badge variant="success">Active</Badge>
  if (status === "inactive") return <Badge variant="outline">Inactive</Badge>
  return <Badge variant="outline">Not started</Badge>
}

// Reports > Verification Desk > one exam: every candidate with Allow / Disallow.
export default function VerificationDeskExam() {
  const { examId = "" } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [busy, setBusy] = React.useState(false)
  const { data, isLoading } = useQuery({
    queryKey: ["desk-exam", examId],
    queryFn: () => adminApi.monitor.deskExam(Number(examId)),
    refetchInterval: 15000,
  })

  function refresh() {
    queryClient.invalidateQueries({ queryKey: ["desk-exam", examId] })
    queryClient.invalidateQueries({ queryKey: ["desk-report"] })
  }

  async function allow(id: number) {
    try { await adminApi.students.allowExam(id); refresh() } catch (error) { toast.error(getErrorMessage(error)) }
  }

  async function disallow(id: number) {
    const reason = window.prompt("Reason for disallowing this candidate?")
    if (!reason || !reason.trim()) return
    try { await adminApi.students.deskDisallow(id, reason.trim()); refresh() } catch (error) { toast.error(getErrorMessage(error)) }
  }

  async function allowAll() {
    const pending = (data?.students || []).filter((s) => s.verified && !s.allowed && !s.disallowReason)
    if (pending.length === 0) return
    setBusy(true)
    let failed = 0
    for (const s of pending) {
      try { await adminApi.students.allowExam(s.id) } catch { failed += 1 }
    }
    setBusy(false)
    refresh()
    if (failed) toast.error(`${failed} candidate(s) could not be allowed.`)
    else toast.success(`${pending.length} candidate(s) allowed.`)
  }

  const exam = data?.exam
  const pendingCount = (data?.students || []).filter((s) => s.verified && !s.allowed && !s.disallowReason).length

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="outline" size="sm" onClick={() => navigate("/admin/reports")}><ArrowLeft className="size-4" /> Back</Button>
          <h2 className="text-xl font-semibold">{exam?.name || "Verification Desk"}</h2>
        </div>
        <Button onClick={allowAll} disabled={busy || pendingCount === 0}>
          {busy ? "Allowing..." : `Allow all (${pendingCount})`}
        </Button>
      </div>

      <Card>
        <CardContent className="grid gap-4 pt-4 sm:grid-cols-3 text-sm">
          <div>
            <p className="text-muted-foreground">Desk first opened</p>
            <p className="font-medium">{data?.firstOpenedAt ? formatDateTime(data.firstOpenedAt) : "Not opened yet"}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Desk status</p>
            <div className="mt-1">{data && <DeskStatus status={data.status} />}</div>
          </div>
          <div>
            <p className="text-muted-foreground">Exam date &amp; time</p>
            <p className="font-medium">{exam ? `${formatDate(exam.examDate)} · ${String(exam.startTime).slice(0, 5)}` : "—"}</p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base">Desk log in / log out</CardTitle></CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow><TableHead>User ID</TableHead><TableHead>Event</TableHead><TableHead>Time</TableHead></TableRow>
              </TableHeader>
              <TableBody>
                {data && data.events.length === 0 && <TableRow><TableCell colSpan={3} className="text-center text-muted-foreground">No log in yet.</TableCell></TableRow>}
                {(data?.events || []).map((e, i) => (
                  <TableRow key={i}>
                    <TableCell className="font-mono text-sm">{e.userId}</TableCell>
                    <TableCell>{e.event === "login" ? "Log in" : "Log out"}</TableCell>
                    <TableCell className="text-sm">{formatDateTime(e.occurredAt)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="pt-4">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Roll No.</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead>Centre</TableHead>
                  <TableHead>Exam access</TableHead>
                  <TableHead className="text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Loading...</TableCell></TableRow>}
                {!isLoading && (data?.students || []).length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No candidates for this exam.</TableCell></TableRow>}
                {(data?.students || []).map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="font-mono text-sm">{s.rollNumber || "—"}</TableCell>
                    <TableCell>{s.fullName}</TableCell>
                    <TableCell className="text-sm">{s.centreName || "—"}</TableCell>
                    <TableCell>
                      {s.allowed ? <Badge variant="success">Allowed</Badge>
                        : s.disallowReason ? <Badge variant="destructive">Disallowed</Badge>
                        : <Badge variant="outline">Pending</Badge>}
                    </TableCell>
                    <TableCell className="text-right">
                      {!s.verified ? (
                        <span className="text-xs text-muted-foreground">Not verified</span>
                      ) : s.allowed ? (
                        <Button size="sm" variant="outline" onClick={() => disallow(s.id)}>Disallow</Button>
                      ) : (
                        <Button size="sm" onClick={() => allow(s.id)}>Allow</Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
