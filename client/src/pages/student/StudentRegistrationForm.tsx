import * as React from "react"
import { LinkClosed, usePublicLinkStatus } from "@/components/student/LinkClosed"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, UserPlus } from "lucide-react"
import { toast } from "sonner"
import { api, getErrorMessage } from "@/api/client"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type Exam = { id: number; name: string; registration_number_required: boolean; roll_number_field: boolean }
type Centre = { id: number; name: string; city: string | null }
type Found = {
  fullName: string; email: string; phone: string; dob: string; gender: string; address: string; centreId: number | null
  photoUrl: string | null; signatureUrl: string | null; rollNumber: string; alreadyApplied: boolean
}
const emptyForm = { fullName: "", email: "", phone: "", dob: "", gender: "", address: "", centreId: "", registrationNumber: "", rollNumber: "" }

// One exam's registration form. If the exam asks for a Registration number and the candidate types one that is
// already saved (from an earlier registration), their full details open at once and the form fills itself.
// A new registration number is saved with this registration and stays theirs for every exam they apply for.
export default function StudentRegistrationForm() {
  const { examId } = useParams()
  const linkStatus = usePublicLinkStatus()
  const navigate = useNavigate()
  const [exam, setExam] = React.useState<Exam | null | undefined>(undefined)
  const [centres, setCentres] = React.useState<Centre[]>([])
  const [submitting, setSubmitting] = React.useState(false)
  const [form, setForm] = React.useState(emptyForm)
  const [photo, setPhoto] = React.useState<File | null>(null)
  const [signature, setSignature] = React.useState<File | null>(null)
  const [found, setFound] = React.useState<Found | null>(null)
  const [looking, setLooking] = React.useState(false)
  // First-time candidate: no registration number yet, so the system issues one and emails it.
  const [isNew, setIsNew] = React.useState(false)

  React.useEffect(() => {
    api.get("/public/centres").then((r) => setCentres(r.data.data || [])).catch(() => setCentres([]))
    api.get(`/public/exams/${examId}`).then((r) => setExam(r.data.data)).catch(() => setExam(null))
  }, [examId])

  // Look the registration number up once the candidate stops typing.
  React.useEffect(() => {
    const number = form.registrationNumber.trim()
    if (!exam?.registration_number_required || isNew || number.length < 3) { setFound(null); return }
    const timer = setTimeout(async () => {
      setLooking(true)
      try {
        const r = await api.get(`/public/registration-number/${encodeURIComponent(number)}`, { params: { registeredExamId: exam.id } })
        const data = r.data.data as Found | null
        setFound(data)
        if (data) {
          setForm((f) => ({
            ...f,
            fullName: data.fullName || f.fullName, email: data.email || f.email, phone: data.phone || f.phone, dob: data.dob || f.dob,
            gender: data.gender || f.gender, address: data.address || f.address, centreId: data.centreId ? String(data.centreId) : f.centreId,
            rollNumber: data.rollNumber || f.rollNumber,
          }))
        }
      } catch (err) {
        setFound(null)
        toast.error(getErrorMessage(err))
      } finally {
        setLooking(false)
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [form.registrationNumber, exam, isNew])

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!exam) return
    setSubmitting(true)
    const fd = new FormData()
    Object.entries(form).forEach(([k, v]) => fd.append(k, v))
    if (isNew) { fd.set("registrationNumber", ""); fd.append("newRegistration", "true") }
    fd.append("registeredExamId", String(exam.id))
    if (photo) fd.append("photo", photo)
    if (signature) fd.append("signature", signature)
    try {
      const r = await api.post("/public/registration", fd)
      navigate("/student/track", { state: { applicationId: r.data.data.application_id as string, justRegistered: true } })
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setSubmitting(false)
    }
  }

  if (linkStatus && !linkStatus.registrationEnabled) {
    return <LinkClosed title="Registration is closed" message={linkStatus.registrationMessage} />
  }

  const set = (key: keyof typeof emptyForm) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value })

  return (
    <div className="min-h-svh bg-background px-4 py-8">
      <div className="mx-auto flex max-w-3xl flex-col gap-6">
        <Button asChild variant="ghost" className="self-start"><Link to="/student/register"><ArrowLeft className="size-4" /> All exams</Link></Button>

        {exam === null && (
          <Card><CardContent className="p-6 text-sm text-muted-foreground">This exam is not open for registration.</CardContent></Card>
        )}

        {exam && (
          <Card className="shadow-md">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-2xl"><UserPlus className="size-6 text-primary" /> {exam.name}</CardTitle>
              <CardDescription>Registration form. Your details will be reviewed by the academy.</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="grid grid-cols-1 gap-4 sm:grid-cols-2" onSubmit={submit}>
                {exam.registration_number_required && (
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <Label>Registration Number {isNew ? "" : "*"}</Label>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        className="min-w-0 flex-1"
                        value={isNew ? "" : form.registrationNumber}
                        onChange={set("registrationNumber")}
                        required={!isNew}
                        disabled={isNew}
                        maxLength={40}
                        placeholder={isNew ? "A registration number will be issued to you" : "Type your registration number"}
                      />
                      <Button
                        type="button"
                        variant={isNew ? "default" : "outline"}
                        aria-pressed={isNew}
                        onClick={() => { setIsNew(!isNew); setFound(null); if (!isNew) setForm({ ...form, registrationNumber: "" }) }}
                      >
                        {isNew ? "✓ New registration" : "New registration"}
                      </Button>
                    </div>
                    {isNew && <p className="text-xs text-muted-foreground">First time here? Fill the form below. Your registration number will be emailed to you after you submit; use it for every future exam.</p>}
                    {!isNew && looking && <p className="text-xs text-muted-foreground">Looking up your details…</p>}
                    {!isNew && !looking && found && !found.alreadyApplied && <p className="text-xs text-green-600">Your saved details were found and filled in below. Check them and submit.</p>}
                    {!isNew && !looking && found?.alreadyApplied && <p className="text-xs text-destructive">This registration number has already applied for this exam.</p>}
                    {!isNew && !looking && !found && form.registrationNumber.trim().length >= 3 && <p className="text-xs text-muted-foreground">New registration number: it will be saved with this registration.</p>}
                  </div>
                )}
                {exam.roll_number_field && (
                  <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Roll Number *</Label><Input value={form.rollNumber} onChange={set("rollNumber")} required maxLength={40} /></div>
                )}

                {found && (
                  <div className="flex flex-wrap items-end gap-4 rounded-lg border bg-muted/30 p-3 sm:col-span-2">
                    {found.photoUrl && <img src={found.photoUrl} alt="Saved photo" className="h-24 w-auto max-w-20 rounded border object-cover" />}
                    {found.signatureUrl && <img src={found.signatureUrl} alt="Saved signature" className="h-12 w-auto max-w-36 rounded border bg-white object-fill" />}
                    <p className="text-xs text-muted-foreground">Your saved photo and signature are used unless you upload new ones below.</p>
                  </div>
                )}

                <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Full Name *</Label><Input value={form.fullName} onChange={set("fullName")} required /></div>
                <div className="flex flex-col gap-1.5"><Label>Email *</Label><Input type="email" value={form.email} onChange={set("email")} required /></div>
                <div className="flex flex-col gap-1.5"><Label>Phone Number *</Label><Input type="tel" value={form.phone} onChange={set("phone")} required /></div>
                <div className="flex flex-col gap-1.5"><Label>Date of Birth *</Label><Input type="date" value={form.dob} onChange={set("dob")} required /></div>
                <div className="flex flex-col gap-1.5">
                  <Label>Gender</Label>
                  <Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}>
                    <SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger>
                    <SelectContent><SelectItem value="male">Male</SelectItem><SelectItem value="female">Female</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Address</Label><Input value={form.address} onChange={set("address")} /></div>
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label>Preferred Centre *</Label>
                  <Select value={form.centreId} onValueChange={(v) => setForm({ ...form, centreId: v })}>
                    <SelectTrigger><SelectValue placeholder="Select centre" /></SelectTrigger>
                    <SelectContent>{centres.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}{c.city ? ` — ${c.city}` : ""}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                <div className="flex flex-col gap-1.5"><Label>Photo (JPG/PNG/WEBP, max 5 MB)</Label><Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></div>
                <div className="flex flex-col gap-1.5"><Label>Signature (JPG/PNG/WEBP, max 5 MB)</Label><Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setSignature(e.target.files?.[0] || null)} /></div>
                <div className="sm:col-span-2">
                  <Button className="w-full" type="submit" disabled={submitting || !form.centreId || !!found?.alreadyApplied}>
                    {submitting ? "Submitting..." : "Submit Registration"}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground sm:col-span-2">Your application stays pending until the academy verifies it. Your hall ticket is available after verification.</p>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
