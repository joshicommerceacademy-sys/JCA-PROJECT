import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { KeyRound } from "lucide-react"
import { formatDate, formatDateTime } from "@/lib/formatDate"
import type { Student } from "@/api/types"

function Field({ label, value }: { label: string; value?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      <span className="break-words text-sm font-medium">{value || <span className="font-normal text-muted-foreground">—</span>}</span>
    </div>
  )
}

// The whole registration form of one candidate, exactly as it was filled in, plus what the academy added
// afterwards (application id, roll number, batch, status).
export default function StudentDetailsDialog({
  student, open, onOpenChange, onChangePassword,
}: {
  student: Student | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onChangePassword?: (s: Student) => void
}) {
  const s = student
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{s?.full_name || "Registration"}</DialogTitle>
          <DialogDescription>Registration form details</DialogDescription>
        </DialogHeader>
        {s && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-wrap items-start gap-4">
              <div className="flex flex-col items-center gap-1">
                {s.photo_url
                  ? <img src={s.photo_url} alt="Photo" className="h-32 w-auto max-w-28 rounded-md border object-cover" />
                  : <div className="flex h-32 w-24 items-center justify-center rounded-md border text-xs text-muted-foreground">No photo</div>}
                <span className="text-xs text-muted-foreground">Photo</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                {s.signature_url
                  ? <img src={s.signature_url} alt="Signature" className="h-16 w-auto max-w-48 rounded-md border bg-white object-contain" />
                  : <div className="flex h-16 w-40 items-center justify-center rounded-md border text-xs text-muted-foreground">No signature</div>}
                <span className="text-xs text-muted-foreground">Signature</span>
              </div>
              <div className="ml-auto">
                <Badge variant={s.status === "allowed" ? "success" : "warning"}>{s.status === "allowed" ? "Verified" : "Not verified"}</Badge>
              </div>
            </div>

            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              <Field label="Full name" value={s.full_name} />
              <Field label="Email" value={s.email} />
              <Field label="Phone" value={s.phone} />
              <Field label="Date of birth" value={s.dob ? formatDate(s.dob) : ""} />
              <Field label="Gender" value={s.gender} />
              <Field label="Centre" value={s.centre_name} />
              <Field label="Exam registered for" value={s.registered_exam_name || s.exam_name} />
              <Field label="Standard" value={s.standard_name} />
              <div className="sm:col-span-2"><Field label="Address" value={s.address} /></div>
            </div>

            <div className="grid gap-x-6 gap-y-3 rounded-lg border bg-muted/30 p-3 sm:grid-cols-2">
              <Field label="Application ID" value={s.application_id && <span className="font-mono">{s.application_id}</span>} />
              {s.registration_number && <Field label="Registration number" value={<span className="font-mono">{s.registration_number}</span>} />}
              {s.entered_roll_number && <Field label="Roll number entered on form" value={<span className="font-mono">{s.entered_roll_number}</span>} />}
              <Field label="Roll number" value={s.roll_number && <span className="font-mono">{s.roll_number}</span>} />
              <Field label="Student code" value={s.student_code && <span className="font-mono">{s.student_code}</span>} />
              {/* Shown once the hall ticket is ready; "-" while the exam is not scheduled. */}
              <Field label="Exam password" value={<span className="font-mono">{s.exam_password || "-"}</span>} />
              <Field label="Batch / exam slot" value={s.exam_name} />
              <Field label="Registered on" value={s.created_at ? formatDateTime(s.created_at) : ""} />
              <Field label="Verified at desk" value={s.exam_access_allowed_at ? formatDateTime(s.exam_access_allowed_at) : ""} />
            </div>

            {onChangePassword && (
              <div className="flex justify-end">
                <Button variant="outline" size="sm" onClick={() => onChangePassword(s)}><KeyRound className="size-4" /> Change exam password</Button>
              </div>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}
