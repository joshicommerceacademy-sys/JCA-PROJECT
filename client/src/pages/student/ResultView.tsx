import * as React from "react"
import { Link, useLocation, useNavigate, useParams } from "react-router-dom"
import { ArrowLeft } from "lucide-react"
import { api, getErrorMessage } from "@/api/client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LinkClosed, usePublicLinkStatus } from "@/components/student/LinkClosed"

// Result lookup: the candidate enters the roll number here, and the result opens on its own page
// (/results/:examId/candidate?roll=...) rather than appearing under the form.
export default function ResultView() {
  const linkStatus = usePublicLinkStatus()
  const { examId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const [examName, setExamName] = React.useState<string>((location.state as { name?: string } | null)?.name || "")
  const [rollNumber, setRollNumber] = React.useState("")
  const [checking, setChecking] = React.useState(false)
  const [error, setError] = React.useState("")

  React.useEffect(() => {
    if (examName) return
    api.get("/public/result-exams").then((r) => {
      const found = (r.data.data || []).find((x: { id: number; name: string }) => String(x.id) === examId)
      if (found) setExamName(found.name)
    }).catch(() => {})
  }, [examId, examName])

  // Confirms the roll number has a result, then opens the candidate's result page.
  async function showResult(e: React.FormEvent) {
    e.preventDefault()
    setError("")
    setChecking(true)
    const roll = rollNumber.trim()
    try {
      await api.post("/public/result", { examId, rollNumber: roll })
      navigate(`/results/${examId}/candidate?roll=${encodeURIComponent(roll)}`, { state: { name: examName } })
    } catch (err) {
      setError(getErrorMessage(err))
    } finally {
      setChecking(false)
    }
  }

  if (linkStatus && !linkStatus.resultEnabled) {
    return <LinkClosed title="Results are not available" message={linkStatus.resultMessage} />
  }

  return (
    <div className="flex min-h-svh flex-col items-center bg-background p-4">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <Link to="/results" className="mb-2 flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> All exams</Link>
          <CardTitle className="text-2xl">{examName || "Exam"}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form onSubmit={showResult} className="flex flex-col gap-3">
            <Label htmlFor="roll">Roll Number</Label>
            <Input id="roll" value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} placeholder="e.g. A12345" autoComplete="off" />
            <Button type="submit" disabled={checking || !rollNumber.trim()}>{checking ? "Loading..." : "Show Result"}</Button>
          </form>
          {error && <p className="text-sm text-destructive">{error}</p>}
        </CardContent>
      </Card>
    </div>
  )
}
