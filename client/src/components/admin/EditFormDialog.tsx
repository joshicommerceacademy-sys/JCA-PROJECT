import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { ArrowLeft, Pencil, Search } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { RegisteredExam, Student } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

// Reports > Registrations > (exam) > menu > Edit Form: the exam's candidates by name, each with an Edit button that
// opens that candidate's registration form to correct.
export default function EditFormDialog({
  open, onOpenChange, students, regExam,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  students: Student[]
  regExam?: RegisteredExam
}) {
  const queryClient = useQueryClient()
  const { data: centres } = useQuery({ queryKey: ["centres"], queryFn: () => adminApi.centres.list(), enabled: open })
  const [search, setSearch] = React.useState("")
  const [editing, setEditing] = React.useState<Student | null>(null)
  const [form, setForm] = React.useState({ fullName: "", email: "", phone: "", dob: "", gender: "", address: "", centreId: "", registrationNumber: "", rollNumber: "" })
  const [photo, setPhoto] = React.useState<File | null>(null)
  const [signature, setSignature] = React.useState<File | null>(null)

  React.useEffect(() => { if (open) { setSearch(""); setEditing(null) } }, [open])

  function startEdit(s: Student) {
    setEditing(s)
    setPhoto(null)
    setSignature(null)
    setForm({
      fullName: s.full_name || "", email: s.email || "", phone: s.phone || "", dob: s.dob ? String(s.dob).slice(0, 10) : "",
      gender: s.gender || "", address: s.address || "", centreId: s.centre_id ? String(s.centre_id) : "",
      registrationNumber: s.registration_number || "", rollNumber: s.entered_roll_number || "",
    })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const fd = new FormData()
      fd.append("fullName", form.fullName)
      fd.append("email", form.email)
      fd.append("phone", form.phone)
      if (form.dob) fd.append("dob", form.dob)
      fd.append("gender", form.gender)
      fd.append("address", form.address)
      fd.append("centreId", form.centreId)
      if (regExam?.registration_number_required) fd.append("registrationNumber", form.registrationNumber)
      if (regExam?.roll_number_field) fd.append("enteredRollNumber", form.rollNumber)
      if (photo) fd.append("photo", photo)
      if (signature) fd.append("signature", signature)
      return adminApi.students.update(editing!.id, fd)
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["students"] })
      toast.success("Registration form updated")
      setEditing(null)
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  const needle = search.trim().toLowerCase()
  const list = students.filter((s) => !needle || s.full_name.toLowerCase().includes(needle) || (s.registration_number || "").toLowerCase().includes(needle) || (s.application_id || "").toLowerCase().includes(needle))
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [key]: e.target.value })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {!editing ? (
          <>
            <DialogHeader>
              <DialogTitle>Edit Form</DialogTitle>
              <DialogDescription>Choose a candidate to edit their registration form.</DialogDescription>
            </DialogHeader>
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Search name, registration number or application ID…" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="flex max-h-[55vh] flex-col divide-y overflow-y-auto rounded-md border">
              {list.length === 0 && <p className="p-3 text-sm text-muted-foreground">No candidates found.</p>}
              {list.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 px-3 py-2">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{s.full_name}</p>
                    <p className="truncate text-xs text-muted-foreground">{[s.application_id, s.registration_number].filter(Boolean).join(" · ")}</p>
                  </div>
                  <Button size="sm" variant="outline" onClick={() => startEdit(s)}><Pencil className="size-3.5" /> Edit</Button>
                </div>
              ))}
            </div>
          </>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); saveMutation.mutate() }} className="flex flex-col gap-4">
            <DialogHeader>
              <DialogTitle>Edit {editing.full_name}</DialogTitle>
              <DialogDescription>{regExam?.name}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-4 sm:grid-cols-2">
              {regExam?.registration_number_required && (
                <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Registration Number</Label><Input value={form.registrationNumber} onChange={set("registrationNumber")} maxLength={40} /></div>
              )}
              {regExam?.roll_number_field && (
                <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Roll Number</Label><Input value={form.rollNumber} onChange={set("rollNumber")} maxLength={40} /></div>
              )}
              <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Full Name *</Label><Input value={form.fullName} onChange={set("fullName")} required /></div>
              <div className="flex flex-col gap-1.5"><Label>Email</Label><Input type="email" value={form.email} onChange={set("email")} /></div>
              <div className="flex flex-col gap-1.5"><Label>Phone Number</Label><Input type="tel" value={form.phone} onChange={set("phone")} /></div>
              <div className="flex flex-col gap-1.5"><Label>Date of Birth</Label><Input type="date" value={form.dob} onChange={set("dob")} /></div>
              <div className="flex flex-col gap-1.5">
                <Label>Gender</Label>
                <Select value={form.gender} onValueChange={(v) => setForm({ ...form, gender: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select gender" /></SelectTrigger>
                  <SelectContent><SelectItem value="male">Male</SelectItem><SelectItem value="female">Female</SelectItem><SelectItem value="other">Other</SelectItem></SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5 sm:col-span-2"><Label>Address</Label><Input value={form.address} onChange={set("address")} /></div>
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label>Centre *</Label>
                <Select value={form.centreId} onValueChange={(v) => setForm({ ...form, centreId: v })}>
                  <SelectTrigger className="w-full"><SelectValue placeholder="Select centre" /></SelectTrigger>
                  <SelectContent>{(centres || []).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}{c.city ? ` — ${c.city}` : ""}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Photo (leave empty to keep)</Label>
                {editing.photo_url && <img src={editing.photo_url} alt="Photo" className="h-20 w-auto max-w-20 rounded border object-cover" />}
                <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setPhoto(e.target.files?.[0] || null)} />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Signature (leave empty to keep)</Label>
                {editing.signature_url && <img src={editing.signature_url} alt="Signature" className="h-12 w-auto max-w-36 rounded border bg-white object-fill" />}
                <Input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => setSignature(e.target.files?.[0] || null)} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setEditing(null)}><ArrowLeft className="size-4" /> Back to list</Button>
              <Button type="submit" disabled={saveMutation.isPending || !form.fullName.trim() || !form.centreId}>{saveMutation.isPending ? "Saving..." : "Save"}</Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
