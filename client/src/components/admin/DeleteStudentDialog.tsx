import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { Student } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

// Delete Student: first the exam is chosen (the exam's candidates are listed), then one or more candidates
// are ticked and deleted. This is the only place students can be deleted from.
export default function DeleteStudentDialog({
  open, onOpenChange, defaultExamId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  defaultExamId?: number | null
}) {
  const queryClient = useQueryClient()
  const [examId, setExamId] = React.useState("")
  const [search, setSearch] = React.useState("")
  const [picked, setPicked] = React.useState<number[]>([])
  const [confirming, setConfirming] = React.useState(false)

  React.useEffect(() => {
    if (open) { setExamId(defaultExamId ? String(defaultExamId) : ""); setSearch(""); setPicked([]); setConfirming(false) }
  }, [open, defaultExamId])

  const { data: exams } = useQuery({ queryKey: ["registered-exams"], queryFn: () => adminApi.registeredExams.list(), enabled: open })
  const { data: students, isLoading } = useQuery<Student[]>({
    queryKey: ["students", { registeredExamId: Number(examId) }],
    queryFn: () => adminApi.students.list({ registeredExamId: examId }),
    enabled: open && !!examId,
  })

  const needle = search.trim().toLowerCase()
  const list = (students || []).filter(
    (s) => !needle || s.full_name.toLowerCase().includes(needle) || (s.application_id || "").toLowerCase().includes(needle) || (s.roll_number || "").toLowerCase().includes(needle)
  )
  const toggle = (id: number) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
  const allShownPicked = list.length > 0 && list.every((s) => picked.includes(s.id))

  const deleteMutation = useMutation({
    mutationFn: async () => {
      const results = await Promise.allSettled(picked.map((id) => adminApi.students.remove(id)))
      const failed = results.filter((r) => r.status === "rejected") as PromiseRejectedResult[]
      return { deleted: results.length - failed.length, failed: failed.length, firstError: failed[0]?.reason }
    },
    onSuccess: (r) => {
      queryClient.invalidateQueries({ queryKey: ["students"] })
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      queryClient.invalidateQueries({ queryKey: ["hall-tickets"] })
      queryClient.invalidateQueries({ queryKey: ["results"] })
      if (r.failed) toast.error(`${r.deleted} deleted, ${r.failed} failed: ${getErrorMessage(r.firstError)}`)
      else toast.success(`${r.deleted} student${r.deleted === 1 ? "" : "s"} deleted`)
      setPicked([]); setConfirming(false)
      if (!r.failed) onOpenChange(false)
    },
    onError: (e) => { toast.error(getErrorMessage(e)); setConfirming(false) },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Delete Student</DialogTitle>
          <DialogDescription>Select the exam, then tick the candidates to delete.</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>Exam name</Label>
            <Select value={examId} onValueChange={(v) => { setExamId(v); setPicked([]); setConfirming(false) }}>
              <SelectTrigger className="w-full"><SelectValue placeholder="Select exam" /></SelectTrigger>
              <SelectContent>
                {(exams || []).map((e) => <SelectItem key={e.id} value={String(e.id)}>{e.name} ({e.student_count})</SelectItem>)}
              </SelectContent>
            </Select>
          </div>

          {examId && (
            <div className="flex flex-col gap-2">
              <Input placeholder="Search name, application ID or roll number..." value={search} onChange={(e) => setSearch(e.target.value)} />
              <div className="max-h-72 overflow-y-auto rounded-md border">
                <label className="flex cursor-pointer items-center gap-2 border-b bg-muted/40 px-3 py-2 text-sm font-medium">
                  <Checkbox
                    checked={allShownPicked}
                    onCheckedChange={(c) => setPicked(c ? Array.from(new Set([...picked, ...list.map((s) => s.id)])) : picked.filter((id) => !list.some((s) => s.id === id)))}
                  />
                  Select all ({list.length})
                </label>
                {isLoading && <p className="px-3 py-3 text-sm text-muted-foreground">Loading...</p>}
                {!isLoading && list.length === 0 && <p className="px-3 py-3 text-sm text-muted-foreground">No candidates found.</p>}
                {list.map((s) => (
                  <label key={s.id} className="flex cursor-pointer items-center gap-2 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-muted/40">
                    <Checkbox checked={picked.includes(s.id)} onCheckedChange={() => toggle(s.id)} />
                    <span className="flex-1">
                      <span className="font-medium">{s.full_name}</span>
                      <span className="block text-xs text-muted-foreground">{s.application_id || s.email}{s.roll_number ? ` · ${s.roll_number}` : ""}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
          )}

          {confirming && (
            <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              Delete {picked.length} candidate{picked.length === 1 ? "" : "s"} permanently? Their registration, hall ticket and exam results will be removed. This cannot be undone.
            </p>
          )}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => (confirming ? setConfirming(false) : onOpenChange(false))}>{confirming ? "Back" : "Cancel"}</Button>
          {confirming ? (
            <Button type="button" variant="destructive" disabled={deleteMutation.isPending} onClick={() => deleteMutation.mutate()}>
              {deleteMutation.isPending ? "Deleting..." : "Yes, delete"}
            </Button>
          ) : (
            <Button type="button" variant="destructive" disabled={!picked.length} onClick={() => setConfirming(true)}>Delete ({picked.length})</Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
