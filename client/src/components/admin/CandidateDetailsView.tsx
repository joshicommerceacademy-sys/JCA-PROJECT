import { useQuery } from "@tanstack/react-query"
import { useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, ShieldAlert, ShieldCheck } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { formatDateTimeWithSeconds } from "@/lib/formatDate"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

function Row({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 last:border-b-0">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium">{value || "—"}</span>
    </div>
  )
}

const SUBMIT_REASON: Record<string, string> = {
  manual: "Submitted by candidate",
  timeout: "Time over (auto-submitted)",
  tab_switch: "Flagged - tab switch",
  fullscreen_exit: "Flagged - left full screen",
  devtools: "Flagged - developer tools",
  admin_stop: "Stopped by admin",
}

// One candidate's exam day on one page: timeline, reappears, last activity, answers given, suspicious activity.
// Attendance opens it as is; the Live Monitor opens it with `live`, which adds the live Active / Idle status, the
// internet connection (green Active / red Deactive), IP address, seat number and the submit reason, refreshed every 5 s.
export default function CandidateDetailsView({ live = false }: { live?: boolean }) {
  const { studentId } = useParams()
  const id = Number(studentId)
  const navigate = useNavigate()
  const { data, isLoading, isError } = useQuery({
    queryKey: ["attendance-details", id],
    queryFn: () => adminApi.attendance.details(id),
    enabled: Number.isFinite(id),
    refetchInterval: live ? 5_000 : 10_000,
  })
  const fmt = (t: string | null | undefined) => (t ? formatDateTimeWithSeconds(t) : null)
  const flagged = data?.suspicious.some((e) => e.event_type === "suspicious_flagged")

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

      {data && (
        <>
          {live && (
            <Card>
              <CardHeader><CardTitle className="text-base">Live status</CardTitle></CardHeader>
              <CardContent className="flex flex-wrap items-center gap-x-8 gap-y-3">
                {data.attempt_status === "in_progress" ? (
                  <>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-muted-foreground">Activity</span>
                      {data.internet_on ? (data.mouse_active ? <Badge variant="success">Active</Badge> : <Badge variant="warning">Idle</Badge>) : <span>—</span>}
                    </div>
                    <div className="flex items-center gap-2 text-sm">
                      <span className="text-muted-foreground">Internet</span>
                      {data.internet_on ? (
                        <span className="inline-flex items-center gap-1.5 font-medium text-green-600"><span className="size-2.5 rounded-full bg-green-500 shadow-[0_0_0_3px_rgba(34,197,94,0.25)]" />Active</span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-medium text-red-600"><span className="size-2.5 rounded-full bg-red-500 shadow-[0_0_0_3px_rgba(239,68,68,0.25)]" />Deactive</span>
                      )}
                    </div>
                  </>
                ) : (
                  <p className="text-sm text-muted-foreground">{data.attempt_status === "submitted" ? "The exam is submitted." : "The exam has not been started."}</p>
                )}
              </CardContent>
            </Card>
          )}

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
              <Row label="Last activity (last click)" value={fmt(data.last_activity)} />
              <Row label="Submitted" value={fmt(data.submitted_at)} />
              {live && <Row label="Submit reason" value={data.submit_reason ? SUBMIT_REASON[data.submit_reason] || data.submit_reason : null} />}
              {live && <Row label="Device" value={data.device_info} />}
              {live && <Row label="Device IP (mobile / laptop network)" value={data.local_ip || (data.device_info ? "Hidden by the browser" : null)} />}
              {live && <Row label="Internet IP (public)" value={data.ip_address} />}
              {live && <Row label="Seat number" value={data.seat_number} />}
              <Row label="Answers given" value={data.attempt_status ? `${data.answered_count} of ${data.total_questions ?? "—"} questions` : null} />
            </CardContent>
          </Card>

          <Card className={data.suspicious.length ? "border-destructive/40" : undefined}>
            <CardHeader className="flex-row items-center justify-between gap-3">
              <CardTitle className="flex items-center gap-2 text-base">
                {data.suspicious.length ? <ShieldAlert className="size-4 text-destructive" /> : <ShieldCheck className="size-4 text-green-600" />}
                Suspicious activity
              </CardTitle>
              <Badge variant={data.suspicious.length ? "destructive" : "success"}>{data.suspicious.length ? (flagged ? "Yes · exam auto-submitted" : "Yes · warning shown") : "None"}</Badge>
            </CardHeader>
            <CardContent>
              {data.suspicious.length === 0 && <p className="text-sm text-muted-foreground">No suspicious activity was recorded for this candidate.</p>}
              {data.suspicious.map((e) => (
                <div key={e.id} className="flex flex-wrap items-center justify-between gap-2 border-b py-2.5 last:border-b-0">
                  <span className="text-sm">{e.detail || (e.event_type === "suspicious_flagged" ? "Exam auto-submitted" : "Warning shown")}</span>
                  <span className="text-sm font-medium text-muted-foreground">{fmt(e.occurred_at)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
