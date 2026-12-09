import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, Lock } from "lucide-react"
import { toast } from "sonner"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Switch } from "@/components/ui/switch"

type Flags = { registrationNumber?: boolean; rollNumber?: boolean; photo?: boolean; signature?: boolean; gender?: boolean; address?: boolean }

// One registered exam: which fields its student registration form shows. Switch on = the field appears on the form.
export default function RegisteredExamDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: exam, isLoading } = useQuery({ queryKey: ["registered-exam", id], queryFn: () => adminApi.registeredExams.get(Number(id)) })

  const update = useMutation({
    mutationFn: (flags: Flags) => adminApi.registeredExams.update(Number(id), flags),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["registered-exam", id] })
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      toast.success("Registration form updated")
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  // Fields that can be switched on / off.
  const optional: { label: string; hint: string; key: keyof Flags; on: boolean | undefined }[] = exam ? [
    { label: "Registration number", hint: "Candidate types the registration number they were given (new candidates get one by email).", key: "registrationNumber", on: exam.registration_number_required },
    { label: "Roll number", hint: "Candidate types their own roll number.", key: "rollNumber", on: exam.roll_number_field },
    { label: "Gender", hint: "Male / Female / Other.", key: "gender", on: exam.gender_field },
    { label: "Address", hint: "Postal address of the candidate.", key: "address", on: exam.address_field },
    { label: "Photo", hint: "Candidate uploads a passport-size photo.", key: "photo", on: exam.photo_field },
    { label: "Signature", hint: "Candidate uploads a signature image.", key: "signature", on: exam.signature_field },
  ] : []
  // Always on: the system needs them for the hall ticket, e-mails and the candidate's login.
  const required = ["Full name", "Gmail ID", "Mobile number", "Date of birth", "Preferred centre"]

  return (
    <div className="flex flex-col gap-4">
      <div><Button variant="outline" size="sm" onClick={() => navigate("/admin/exams/registered")}><ArrowLeft className="size-4" /> Back</Button></div>
      {isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {exam && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold">{exam.name}</h1>
            <Badge variant="secondary">{exam.student_count} registered</Badge>
            {exam.scheduled_exam_id ? <Badge variant="outline">Scheduled</Badge> : null}
          </div>
          <Card>
            <CardHeader><CardTitle className="text-base">Student registration form fields</CardTitle></CardHeader>
            <CardContent className="flex flex-col divide-y">
              {required.map((label) => (
                <div key={label} className="flex items-center justify-between gap-4 py-3">
                  <div><p className="font-medium">{label}</p><p className="text-xs text-muted-foreground">Always asked on the form.</p></div>
                  <span className="flex items-center gap-1 text-xs text-muted-foreground"><Lock className="size-3.5" /> Required</span>
                </div>
              ))}
              {optional.map((f) => (
                <div key={f.key} className="flex items-center justify-between gap-4 py-3">
                  <div><p className="font-medium">{f.label}</p><p className="text-xs text-muted-foreground">{f.hint}</p></div>
                  <label className="flex items-center gap-2 text-sm">
                    <Switch checked={!!f.on} disabled={update.isPending} onCheckedChange={(c) => update.mutate({ [f.key]: c })} />
                    {f.on ? "Enabled" : "Disabled"}
                  </label>
                </div>
              ))}
            </CardContent>
          </Card>
          <p className="text-xs text-muted-foreground">Enabled fields appear on this exam's student registration form. <Link className="underline" to="/admin/exams/schedule">Exam Schedule</Link></p>
        </>
      )}
    </div>
  )
}
