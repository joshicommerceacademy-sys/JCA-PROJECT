import * as React from "react"
import { LinkClosed, usePublicLinkStatus } from "@/components/student/LinkClosed"
import { Link } from "react-router-dom"
import { ArrowLeft, UserPlus } from "lucide-react"
import { api } from "@/api/client"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"

type Exam = { id: number; name: string }

// Student Exam Registration: the registered exam names are listed here. Clicking an exam name opens that exam's
// own registration form (StudentRegistrationForm).
export default function StudentRegistration() {
  const linkStatus = usePublicLinkStatus()
  const [exams, setExams] = React.useState<Exam[] | null>(null)
  React.useEffect(() => {
    api.get("/public/exams").then((r) => setExams(r.data.data || [])).catch(() => setExams([]))
  }, [])

  if (linkStatus && !linkStatus.registrationEnabled) {
    return <LinkClosed title="Registration is closed" message={linkStatus.registrationMessage} />
  }

  return (
    <div className="min-h-svh bg-background px-4 py-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <Button asChild variant="ghost" className="self-start"><Link to="/"><ArrowLeft className="size-4" /> Back to Home</Link></Button>

        <Card className="shadow-md">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-2xl"><UserPlus className="size-6 text-primary" /> Student Exam Registration</CardTitle>
            <CardDescription>Click the exam you are registering for to open its registration form.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {exams === null && <p className="text-sm text-muted-foreground">Loading...</p>}
            {exams && exams.length === 0 && <p className="text-sm text-muted-foreground">No exams are currently available for registration.</p>}
            {exams?.map((x) => (
              <Button key={x.id} asChild variant="outline" className="h-auto justify-start px-4 py-3 text-left text-base font-medium">
                <Link to={`/student/register/${x.id}`}>{x.name}</Link>
              </Button>
            ))}
          </CardContent>
        </Card>

        <p className="text-center text-sm text-muted-foreground">Already registered? <Link to="/student/track" className="underline hover:text-foreground">Track your application</Link></p>
      </div>
    </div>
  )
}
