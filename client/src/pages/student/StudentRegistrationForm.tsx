import * as React from "react"
import { LinkClosed, usePublicLinkStatus } from "@/components/student/LinkClosed"
import { Link, useNavigate, useParams } from "react-router-dom"
import { ArrowLeft, UserPlus, BadgeCheck } from "lucide-react"
import { formatDate } from "@/lib/formatDate"
import { toast } from "sonner"
import { api, getErrorMessage } from "@/api/client"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

type Exam = { id: number; name: string; registration_number_required: boolean; roll_number_field: boolean; photo_field: boolean; signature_field: boolean; gender_field: boolean; address_field: boolean }
type Centre = { id: number; name: string; city: string | null }
// A saved registration number answers with these four details only (nothing else about the candidate leaves the server).
type Found = { registrationNumber: string; fullName: string; email: string; phone: string; dob: string; alreadyApplied: boolean }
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
  // Is the typed mobile number / Gmail ID already registered (under a registration number)? Checked as they type.
  const [contactTaken, setContactTaken] = React.useState<null | "phone" | "email">(null)
  const [resending, setResending] = React.useState(false)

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
          setForm((f) => ({ ...f, fullName: data.fullName, email: data.email, phone: data.phone, dob: data.dob }))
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

  // First-time candidates (no saved number): warn as soon as the mobile number or Gmail ID is already registered.
  React.useEffect(() => {
    setContactTaken(null)
    if (!exam?.registration_number_required || found) return
    const phoneDigits = form.phone.replace(/\D/g, "")
    const email = form.email.trim()
    if (phoneDigits.length < 10 && !/^\S+@\S+\.\S+$/.test(email)) return
    const timer = setTimeout(async () => {
      try {
        const r = await api.post("/public/registration-check", {
          email: /^\S+@\S+\.\S+$/.test(email) ? email : "", phone: phoneDigits.length >= 10 ? form.phone : "", registrationNumber: form.registrationNumber.trim(),
        })
        setContactTaken(r.data.data.registered ? r.data.data.field : null)
      } catch { setContactTaken(null) }
    }, 600)
    return () => clearTimeout(timer)
  }, [form.phone, form.email, form.registrationNumber, exam, found])

  async function resendNumber() {
    setResending(true)
    try {
      const r = await api.post("/public/registration-number/resend", { email: form.email, phone: form.phone })
      toast.success(r.data.message)
    } catch (err) {
      toast.error(getErrorMessage(err))
    } finally {
      setResending(false)
    }
  }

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
      navigate("/student/track", {
        state: {
          applicationId: r.data.data.application_id as string, justRegistered: true,
          registrationNumber: (r.data.data.registration_number as string | null) || undefined, newRegistration: !!r.data.data.new_registration,
        },
      })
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
                    {!isNew && !looking && !found && form.registrationNumber.trim().length >= 3 && <p className="text-xs text-muted-foreground">This registration number is not saved yet: fill in your details below and it will be saved with them.</p>}
                  </div>
                )}
                {exam.roll_number_field && (
                  <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Roll Number *</Label><Input value={form.rollNumber} onChange={set("rollNumber")} required maxLength={40} /></div>
                )}

                {found && (
                  <div className="grid grid-cols-1 gap-3 rounded-lg border bg-muted/30 p-4 text-sm sm:col-span-2 sm:grid-cols-2">
                    <p className="flex items-center gap-2 font-semibold sm:col-span-2"><BadgeCheck className="size-4 text-green-600" /> Registered candidate</p>
                    <div><p className="text-xs text-muted-foreground">Name</p><p className="font-medium">{found.fullName}</p></div>
                    <div><p className="text-xs text-muted-foreground">Mobile number</p><p className="font-medium">{found.phone}</p></div>
                    <div><p className="text-xs text-muted-foreground">Gmail ID</p><p className="break-all font-medium">{found.email}</p></div>
                    <div><p className="text-xs text-muted-foreground">Date of birth</p><p className="font-medium">{formatDate(found.dob)}</p></div>
                  </div>
                )}

                {!found && (<>
                <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Full Name *</Label><Input value={form.fullName} onChange={set("fullName")} required /></div>
                <div className="flex flex-col gap-1.5"><Label>Gmail ID *</Label><Input type="email" value={form.email} onChange={set("email")} required /></div>
                <div className="flex flex-col gap-1.5"><Label>Mobile Number *</Label><Input type="tel" value={form.phone} onChange={set("phone")} required /></div>
                {contactTaken && exam.registration_number_required && (
                  <div className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive sm:col-span-2">
                    <p className="font-medium">
                      This {contactTaken === "phone" ? "mobile number" : "Gmail ID"} is already registered. Type your registration number above to continue
                      {" "}- you do not need to register again.
                    </p>
                    <div>
                      <Button type="button" size="sm" variant="outline" disabled={resending} onClick={resendNumber}>
                        {resending ? "Sending…" : "Email me my registration number"}
                      </Button>
                    </div>
                  </div>
                )}
                <div className="flex flex-col gap-1.5"><Label>Date of Birth *</Label><Input type="date" value={form.dob} onChange={set("dob")} required /></div>
                {exam.gender_field && <div className="flex flex-col gap-1.5">
                  <Label>Gender</Label>
                  <Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}>
                    <SelectTrigger><SelectValue placeholder="Select gender" /></SelectTrigger>
                    <SelectContent><SelectItem value="male">Male</SelectItem><SelectItem value="female">Female</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                  </Select>
                </div>}
                {exam.address_field && <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Address</Label><Input value={form.address} onChange={set("address")} /></div>}
                </>)}
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label>Preferred Centre *</Label>
                  <Select value={form.centreId} onValueChange={(v) => setForm({ ...form, centreId: v })}>
                    <SelectTrigger><SelectValue placeholder="Select centre" /></SelectTrigger>
                    <SelectContent>{centres.map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}{c.city ? ` — ${c.city}` : ""}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
                {exam.photo_field && <div className="flex flex-col gap-1.5"><Label>Photo (JPG/PNG/WEBP, max 5 MB)</Label><Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] || null)} /></div>}
                {exam.signature_field && <div className="flex flex-col gap-1.5"><Label>Signature (JPG/PNG/WEBP, max 5 MB)</Label><Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setSignature(e.target.files?.[0] || null)} /></div>}
                <div className="sm:col-span-2">
                  <Button className="w-full" type="submit" disabled={submitting || !form.centreId || !!found?.alreadyApplied || (!!contactTaken && exam.registration_number_required)}>
                    {submitting ? "Submitting..." : "Submit Registration"}
                  </Button>
                </div>
              </form>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  )
}
