import { useQuery } from "@tanstack/react-query"
import { useNavigate, useParams } from "react-router-dom"
import { ArrowLeft } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatDate, formatDateTime, formatDurationMinutes } from "@/lib/formatDate"

const yesNo = (v: unknown) => (v ? <Badge className="bg-success text-success-foreground">Yes</Badge> : <Badge variant="outline">No</Badge>)

// Everything about one scheduled exam, with the scheduled candidates by gender and centre.
export default function ExamDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { data: exam, isLoading } = useQuery({ queryKey: ["exam", id], queryFn: () => adminApi.exams.get(Number(id)) })
  const { data: summary } = useQuery({ queryKey: ["exam-candidates", id], queryFn: () => adminApi.exams.candidateSummary(Number(id)) })

  const rows: [string, React.ReactNode][] = exam ? [
    ["Exam name", exam.name],
    ["Exam date", formatDate(exam.exam_date)],
    ["Start time", exam.start_time],
    ["Duration (HH:MM:SS)", <span className="font-sans tabular-nums">{formatDurationMinutes(exam.duration_minutes)}</span>],
    ["Done Exam button appears after", exam.submit_button_after_minutes ? <span className="font-sans tabular-nums">{formatDurationMinutes(exam.submit_button_after_minutes)} (from each candidate's own start)</span> : "Immediately"],
    ["Exam logo", exam.logo_url ? <img src={exam.logo_url} alt="Exam logo" className="h-12 rounded border object-contain" /> : "Not set"],
    ["Show photo & signature", yesNo(exam.show_photo_signature)],
    ["Standard", (exam as any).standard_name || "—"],
    ["Centre", (exam as any).centre_name || "—"],
    ["Status", (exam as any).status ? String((exam as any).status) : "—"],
    ["Started", (exam as any).started_at ? formatDateTime((exam as any).started_at) : "Not started"],
  ] : []

  return (
    <div className="flex flex-col gap-4">
      <div><Button variant="outline" size="sm" onClick={() => navigate("/admin/exams/schedule")}><ArrowLeft className="size-4" /> Back</Button></div>
      {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {exam && (
        <>
          <h1 className="text-2xl font-bold">{exam.name}</h1>
          <Card>
            <CardHeader><CardTitle className="text-base">Exam details</CardTitle></CardHeader>
            <CardContent>
              <dl className="grid grid-cols-1 gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
                {rows.map(([k, v]) => (<div key={k} className="flex flex-col gap-0.5 border-b pb-2"><dt className="text-xs text-muted-foreground">{k}</dt><dd className="font-medium">{v}</dd></div>))}
              </dl>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle className="text-base">Scheduled candidates</CardTitle></CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                {[["Total", summary?.total], ["Male", summary?.male], ["Female", summary?.female], ["Others", summary?.other]].map(([k, v]) => (
                  <div key={String(k)} className="rounded-lg border p-3 text-center"><p className="text-xs text-muted-foreground">{k} candidates</p><p className="text-2xl font-bold tabular-nums">{v ?? "—"}</p></div>
                ))}
              </div>
              <Table>
                <TableHeader><TableRow><TableHead>Centre</TableHead><TableHead className="text-right">Male</TableHead><TableHead className="text-right">Female</TableHead><TableHead className="text-right">Others</TableHead><TableHead className="text-right">Total</TableHead></TableRow></TableHeader>
                <TableBody>
                  {!summary?.centres.length && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No candidates scheduled yet.</TableCell></TableRow>}
                  {summary?.centres.map((c) => (
                    <TableRow key={c.centre_name}><TableCell>{c.centre_name}</TableCell><TableCell className="text-right">{c.male}</TableCell><TableCell className="text-right">{c.female}</TableCell><TableCell className="text-right">{c.other}</TableCell><TableCell className="text-right font-semibold">{c.total}</TableCell></TableRow>
                  ))}
                  {summary && summary.centres.length > 0 && (
                    <TableRow className="bg-muted/40 font-semibold"><TableCell>Total candidates</TableCell><TableCell className="text-right">{summary.male}</TableCell><TableCell className="text-right">{summary.female}</TableCell><TableCell className="text-right">{summary.other}</TableCell><TableCell className="text-right">{summary.total}</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  )
}
