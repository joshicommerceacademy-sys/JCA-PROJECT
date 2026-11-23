import { useQuery } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { adminApi } from "@/api/adminApi"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

// Reports > Registrations: only the registered exam names are listed here. Clicking one opens that exam's
// candidates on their own page (RegistrationExamCandidates) - nothing is shown below on this page.
export default function RegistrationsByExam() {
  const navigate = useNavigate()
  const { data: registered, isLoading } = useQuery({ queryKey: ["registered-exams"], queryFn: () => adminApi.registeredExams.list() })

  return (
    <Card>
      <CardHeader><CardTitle className="text-base">Select Exam</CardTitle></CardHeader>
      <CardContent className="flex flex-wrap gap-2">
        {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
        {!isLoading && (registered || []).length === 0 && (
          <p className="text-sm text-muted-foreground">No exams registered yet. Register one on the Exam Schedule page.</p>
        )}
        {registered?.map((r) => (
          <Button key={r.id} size="sm" variant="outline" onClick={() => navigate(`/admin/reports/registrations/${r.id}`)}>
            {r.name} <span className="opacity-70">({r.student_count})</span>
          </Button>
        ))}
      </CardContent>
    </Card>
  )
}
