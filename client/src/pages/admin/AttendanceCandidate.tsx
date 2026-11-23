import { useQuery } from "@tanstack/react-query"
import { useNavigate, useParams } from "react-router-dom"
import { ArrowLeft } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { formatDateTimeWithSeconds } from "@/lib/formatDate"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

const STATUS = {
  active: { label: "Active", variant: "success" as const, hint: "Connected and using the mouse" },
  idle: { label: "Idle", variant: "warning" as const, hint: "Connected, but the mouse is not moving" },
  offline: { label: "Not connected", variant: "destructive" as const, hint: "The device has stopped reporting (internet or computer off)" },
  submitted: { label: "Submitted", variant: "secondary" as const, hint: "The exam is finished" },
  not_started: { label: "Not started", variant: "outline" as const, hint: "The exam has not been started" },
}

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 last:border-b-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium">{value || "—"}</span>
    </div>
  )
}

// Attendance > (candidate name): the candidate's exam day on one page. It refreshes every 5 seconds so the
// connection status (Active / Idle / Not connected) is live.
export default function AttendanceCandidate() {
  const { studentId } = useParams()
  const id = Number(studentId)
  const navigate = useNavigate()
  const { data, isLoading, isError } = useQuery({
    queryKey: ["attendance-details", id],
    queryFn: () => adminApi.attendance.details(id),
    enabled: Number.isFinite(id),
    refetchInterval: 5000,
  })
  const fmt = (t: string | null | undefined) => (t ? formatDateTimeWithSeconds(t) : null)
  const status = data ? STATUS[data.connection_status] : null

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{data?.full_name || "Candidate"}</h1>
          <p className="text-sm text-muted-foreground">{data ? `${data.exam_name || ""}${data.roll_number ? ` · Roll No. ${data.roll_number}` : ""}` : "Loading..."}</p>
        </div>
        <Button variant="outline" onClick={() => navigate(-1)}><ArrowLeft className="size-4" /> Back</Button>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {isError && <p className="text-sm text-destructive">Could not load this candidate.</p>}

      {data && status && (
        <>
          <Card>
            <CardHeader className="flex-row items-center justify-between gap-3">
              <CardTitle className="text-base">Connection</CardTitle>
              <Badge variant={status.variant}>{status.label}</Badge>
            </CardHeader>
            <CardContent><p className="text-sm text-muted-foreground">{status.hint}</p></CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="text-base">Exam timeline</CardTitle></CardHeader>
            <CardContent>
              <Row label="Roll number selected" value={fmt(data.roll_selected_at)} />
              <Row label="Logged in" value={fmt(data.login_at)} />
              <Row label="Exam started" value={fmt(data.started_at)} />
              {data.reappears.map((r, i) => (
                <div key={r.id}>
                  <Row label={`Reappear ${data.reappears.length > 1 ? i + 1 : ""}`.trim()} value={fmt(r.created_at)} />
                  {r.completed_at && <Row label={`Resumed after reappear${data.reappears.length > 1 ? ` ${i + 1}` : ""}`} value={fmt(r.completed_at)} />}
                </div>
              ))}
              {data.reappears.length === 0 && <Row label="Reappear" value="Not given" />}
              <Row label="Last activity" value={fmt(data.last_activity)} />
              <Row label="Submitted" value={fmt(data.submitted_at)} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
