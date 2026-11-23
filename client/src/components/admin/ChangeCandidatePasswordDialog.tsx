import * as React from "react"
import { useMutation } from "@tanstack/react-query"
import { toast } from "sonner"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { Student } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

// Sets a new exam password for a candidate. The old password is not needed.
export default function ChangeCandidatePasswordDialog({
  open, onOpenChange, students, preselected,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  students: Student[]
  preselected?: Student | null
}) {
  const [studentId, setStudentId] = React.useState("")
  const [password, setPassword] = React.useState("")
  const [confirm, setConfirm] = React.useState("")

  React.useEffect(() => {
    if (open) { setStudentId(preselected ? String(preselected.id) : ""); setPassword(""); setConfirm("") }
  }, [open, preselected])

  const mutation = useMutation({
    mutationFn: () => adminApi.students.changePassword(Number(studentId), password),
    onSuccess: () => { toast.success("Candidate's exam password changed"); onOpenChange(false) },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const mismatch = confirm.length > 0 && confirm !== password
  const valid = !!studentId && password.trim().length >= 4 && password === confirm

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Change Candidate Password</DialogTitle>
          <DialogDescription>Set a new exam password for a candidate. The old password is not needed.</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={(e) => { e.preventDefault(); if (valid) mutation.mutate() }}>
          <div className="flex flex-col gap-1.5">
            <Label>Candidate</Label>
            <Select value={studentId} onValueChange={setStudentId}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Select candidate" /></SelectTrigger>
              <SelectContent>
                {students.map((s) => (
                  <SelectItem key={s.id} value={String(s.id)}>{s.full_name} — {s.roll_number || s.application_id || s.email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-new">New password</Label>
            <Input id="cp-new" value={password} onChange={(e) => setPassword(e.target.value)} minLength={4} maxLength={40} autoComplete="off" />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cp-confirm">Confirm new password</Label>
            <Input id="cp-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            {mismatch && <p className="text-xs text-destructive">Passwords do not match.</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={!valid || mutation.isPending}>{mutation.isPending ? "Saving..." : "Change Password"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
