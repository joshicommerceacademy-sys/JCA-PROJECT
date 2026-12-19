import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { Languages } from "lucide-react"
import { studentApi } from "@/api/studentApi"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { setChosenLanguage } from "@/lib/examLanguage"
import { useBlockBack } from "@/hooks/useBlockBack"
import { saveSelection } from "@/components/student/SelectionBanner"

// Shown after the exam password on a multi-language exam: the candidate picks the language of the
// paper. Only the languages this exam offers are listed. A single-language exam goes straight on.
export default function StudentLanguage() {
  const navigate = useNavigate()
  const { data, isLoading } = useQuery({ queryKey: ["student-instructions"], queryFn: () => studentApi.instructions() })
  const [picked, setPicked] = React.useState<string | null>(null)

  useBlockBack()
  React.useEffect(() => {
    if (data) saveSelection({ examName: data.exam.name, logoUrl: data.exam.logoUrl ?? null, rollNumber: data.student.rollNumber })
  }, [data])

  React.useEffect(() => {
    if (data && (!data.multiLanguageEnabled || data.resuming)) {
      navigate("/student/exam-summary", { replace: true, state: { passwordVerified: true } })
    }
  }, [data, navigate])

  function next() {
    if (!picked) return
    setChosenLanguage(picked)
    navigate("/student/exam-summary", { state: { passwordVerified: true, language: picked } })
  }

  if (isLoading || !data) {
    return (
      <div className="flex min-h-svh items-center justify-center p-4">
        <Skeleton className="h-80 w-full max-w-xl" />
      </div>
    )
  }

  return (
    <div className="flex min-h-svh flex-col items-center gap-4 bg-background p-4">
      <Card className="w-full max-w-xl">
        <CardHeader className="gap-3">
          {/* Only the roll number is shown at the top of the page */}
          <div className="rounded-lg border bg-muted/30 px-4 py-3 text-center">
            <p className="text-xs text-muted-foreground">Roll Number</p>
            <p className="font-mono text-lg font-semibold">{data.student.rollNumber}</p>
          </div>
          <CardTitle className="flex items-center gap-2 text-xl">
            <Languages className="size-5" /> Choose your exam language
          </CardTitle>
          <CardDescription>
            Select the language in which you want to attempt {data.exam.name}. Your paper will be shown in this language only.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>Select Language</Label>
            {/* Click the arrow: the available languages are listed one below the other */}
            <Select value={picked ?? ""} onValueChange={setPicked}>
              <SelectTrigger className="h-12 w-full text-base"><SelectValue placeholder="Select language" /></SelectTrigger>
              <SelectContent>
                {(data.languages || []).map((lang) => <SelectItem key={lang} value={lang} className="py-2.5 text-base">{lang}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <Button size="lg" disabled={!picked} onClick={next}>Next</Button>
        </CardContent>
      </Card>
    </div>
  )
}
