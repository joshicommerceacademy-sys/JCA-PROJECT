import * as React from "react"
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom"
import { ArrowLeft, FileDown } from "lucide-react"
import { api, getErrorMessage } from "@/api/client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { LinkClosed, usePublicLinkStatus } from "@/components/student/LinkClosed"

interface PublicResult {
  studentName: string
  rollNumber: string
  examName: string
  marksObtained: number
  totalMarks: number
  percentage: number
  resultStatus: "passed" | "failed"
  pdfAvailable: boolean
}

// Reads the real message out of a blob-typed error response.
async function blobErrorMessage(err: unknown): Promise<string> {
  let msg = getErrorMessage(err)
  const data = (err as { response?: { data?: Blob } }).response?.data
  if (data instanceof Blob) {
    try { msg = JSON.parse(await data.text()).message || msg } catch { /* keep default */ }
  }
  return msg
}

// The candidate's result on its own page: /results/:examId/candidate?roll=<roll number>.
// Opened after the roll number is entered on the exam's result page.
export default function ResultCandidate() {
  const linkStatus = usePublicLinkStatus()
  const { examId } = useParams()
  const [params] = useSearchParams()
  const location = useLocation()
  const rollNumber = (params.get("roll") || "").trim()
  const examName = (location.state as { name?: string } | null)?.name || ""

  const [loading, setLoading] = React.useState(true)
  const [downloading, setDownloading] = React.useState(false)
  const [error, setError] = React.useState("")
  const [result, setResult] = React.useState<PublicResult | null>(null)

  React.useEffect(() => {
    if (!rollNumber) {
      setError("No roll number was given.")
      setLoading(false)
      return
    }
    let stopped = false
    setLoading(true)
    setError("")
    api.post("/public/result", { examId, rollNumber })
      .then((res) => { if (!stopped) setResult(res.data.data as PublicResult) })
      .catch((err) => { if (!stopped) setError(getErrorMessage(err)) })
      .finally(() => { if (!stopped) setLoading(false) })
    return () => { stopped = true }
  }, [examId, rollNumber])

  // Only when the admin enabled the PDF and the candidate asks for it.
  async function downloadPdf() {
    if (!result) return
    setError("")
    setDownloading(true)
    try {
      const res = await api.post("/public/result-pdf", { examId, rollNumber: result.rollNumber }, { responseType: "blob" })
      const url = URL.createObjectURL(new Blob([res.data], { type: "application/pdf" }))
      const link = document.createElement("a")
      link.href = url
      link.download = `Result-${result.rollNumber}.pdf`
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      setError(await blobErrorMessage(err))
    } finally {
      setDownloading(false)
    }
  }

  if (linkStatus && !linkStatus.resultEnabled) {
    return <LinkClosed title="Results are not available" message={linkStatus.resultMessage} />
  }

  const passed = result?.resultStatus === "passed"

  return (
    <div className="flex min-h-svh flex-col items-center bg-background p-4">
      <Card className="w-full max-w-xl">
        <CardHeader>
          <Link to={`/results/${examId}`} className="mb-2 flex w-fit items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-4" /> Check another roll number
          </Link>
          <CardTitle className="text-2xl">{result?.examName || examName || "Result"}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {loading && <p className="py-8 text-center text-sm text-muted-foreground">Loading result...</p>}
          {!loading && error && <p className="text-sm text-destructive">{error}</p>}

          {result && (
            <div className="flex flex-col gap-4 rounded-lg border bg-muted/20 p-4">
              <div>
                <p className="text-lg font-semibold leading-tight">{result.studentName}</p>
                <p className="text-sm text-muted-foreground">
                  Roll number <span className="font-mono font-medium text-foreground">{result.rollNumber}</span>
                </p>
              </div>

              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-lg border bg-background p-3">
                  <p className="text-2xl font-semibold">{result.marksObtained}</p>
                  <p className="text-xs text-muted-foreground">Marks Obtained</p>
                </div>
                <div className="rounded-lg border bg-background p-3">
                  <p className="text-2xl font-semibold">{result.totalMarks}</p>
                  <p className="text-xs text-muted-foreground">Total Marks</p>
                </div>
                <div className="flex flex-col items-center justify-center gap-1 rounded-lg border bg-background p-3">
                  <Badge variant={passed ? "success" : "destructive"} className="text-sm uppercase">{passed ? "Pass" : "Fail"}</Badge>
                  <p className="text-xs text-muted-foreground">Result</p>
                </div>
              </div>
              <p className="text-center text-sm text-muted-foreground">Percentage: <span className="font-medium text-foreground">{result.percentage}%</span></p>

              {result.pdfAvailable && (
                <Button variant="outline" onClick={downloadPdf} disabled={downloading}>
                  <FileDown className="size-4" /> {downloading ? "Preparing PDF..." : "Download PDF"}
                </Button>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
