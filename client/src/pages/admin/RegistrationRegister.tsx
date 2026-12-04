import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { toast } from "sonner"
import { Search, Link2, Mail, MailCheck, MailWarning } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { RegistrationRecord } from "@/api/types"
import { formatDate, formatDateTime } from "@/lib/formatDate"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

// Reports > Registration: the permanent register of every candidate who has a registration number - the number, name,
// Gmail ID, mobile number and date of birth - with the exams each one has applied for. "Link to exam" applies a
// registered candidate to a different exam directly, using their saved details.
export default function RegistrationRegister() {
  const queryClient = useQueryClient()
  const [search, setSearch] = React.useState("")
  const [debounced, setDebounced] = React.useState("")
  React.useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const { data: rows, isLoading, isError, error } = useQuery({
    queryKey: ["registrations", debounced],
    queryFn: () => adminApi.registrations.list(debounced),
  })

  const resend = useMutation({
    mutationFn: (id: number) => adminApi.registrations.resendEmail(id),
    onSuccess: (r: any) => { toast.success(r?.data?.message || "Registration number emailed."); queryClient.invalidateQueries({ queryKey: ["registrations"] }) },
    onError: (e) => { toast.error(getErrorMessage(e)); queryClient.invalidateQueries({ queryKey: ["registrations"] }) },
  })

  const [linking, setLinking] = React.useState<RegistrationRecord | null>(null)

  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">Registration Numbers</h2>
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative max-w-sm flex-1 min-w-56">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search registration number, name, Gmail ID or mobile" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <p className="text-sm text-muted-foreground">{rows ? `${rows.length} registration number${rows.length === 1 ? "" : "s"}` : ""}</p>
      </div>

      <Card>
        <CardContent className="overflow-x-auto p-0">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Registration No.</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Gmail ID</TableHead>
                <TableHead>Mobile</TableHead>
                <TableHead>Date of birth</TableHead>
                <TableHead>Registered on</TableHead>
                <TableHead>Number emailed</TableHead>
                <TableHead>Exams</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading && <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">Loading…</TableCell></TableRow>}
              {isError && <TableRow><TableCell colSpan={9} className="py-8 text-center text-destructive">{getErrorMessage(error)}</TableCell></TableRow>}
              {rows && rows.length === 0 && (
                <TableRow><TableCell colSpan={9} className="py-8 text-center text-muted-foreground">{debounced ? "No registered candidate matches this search." : "No registration numbers yet."}</TableCell></TableRow>
              )}
              {rows?.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-mono font-semibold">{r.registration_number}</TableCell>
                  <TableCell className="font-medium">{r.full_name}</TableCell>
                  <TableCell className="break-all text-sm">{r.email}</TableCell>
                  <TableCell className="text-sm">{r.phone}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{formatDate(r.dob)}</TableCell>
                  <TableCell className="whitespace-nowrap text-sm">{formatDateTime(r.created_at)}</TableCell>
                  <TableCell className="text-sm">
                    {r.email_sent_at ? (
                      <span className="inline-flex items-center gap-1 text-success" title={formatDateTime(r.email_sent_at)}><MailCheck className="size-4" /> Sent</span>
                    ) : r.email_error ? (
                      <span className="inline-flex items-center gap-1 text-destructive" title={r.email_error}><MailWarning className="size-4" /> Failed</span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </TableCell>
                  <TableCell className="min-w-44">
                    {r.applications.length === 0 ? <span className="text-sm text-muted-foreground">None</span> : (
                      <div className="flex flex-wrap gap-1">
                        {r.applications.map((a) => <Badge key={a.studentId} variant="outline" title={`${a.applicationId || ""} · ${a.status}`}>{a.examName || "Exam"}</Badge>)}
                      </div>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap text-right">
                    <Button size="sm" variant="outline" onClick={() => setLinking(r)}><Link2 className="size-4" /> Link to exam</Button>{" "}
                    <Button size="sm" variant="ghost" title="Email the registration number again" disabled={resend.isPending && resend.variables === r.id} onClick={() => resend.mutate(r.id)}>
                      <Mail className="size-4" />
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <LinkToExamDialog record={linking} onClose={() => setLinking(null)} />
    </div>
  )
}

function LinkToExamDialog({ record, onClose }: { record: RegistrationRecord | null; onClose: () => void }) {
  const queryClient = useQueryClient()
  const [examId, setExamId] = React.useState("")
  const [centreId, setCentreId] = React.useState("")
  const [rollNumber, setRollNumber] = React.useState("")
  const { data: exams } = useQuery({ queryKey: ["registered-exams"], queryFn: () => adminApi.registeredExams.list(), enabled: !!record })
  const { data: centres } = useQuery({ queryKey: ["centres"], queryFn: () => adminApi.centres.list(), enabled: !!record })

  React.useEffect(() => { if (record) { setExamId(""); setCentreId(""); setRollNumber("") } }, [record])

  const appliedIds = new Set((record?.applications || []).map((a) => a.registeredExamId))
  const available = (exams || []).filter((e) => !appliedIds.has(e.id))
  const chosen = available.find((e) => String(e.id) === examId)

  const link = useMutation({
    mutationFn: () => adminApi.registrations.linkToExam(record!.id, {
      registeredExamId: Number(examId), centreId: centreId ? Number(centreId) : undefined, rollNumber: rollNumber.trim() || undefined,
    }),
    onSuccess: () => {
      toast.success(`${record?.full_name} is now linked to ${chosen?.name}. Verify the application under Reports > Registrations.`)
      queryClient.invalidateQueries({ queryKey: ["registrations"] })
      queryClient.invalidateQueries({ queryKey: ["registered-exams"] })
      queryClient.invalidateQueries({ queryKey: ["students"] })
      onClose()
    },
    onError: (e) => toast.error(getErrorMessage(e)),
  })

  return (
    <Dialog open={!!record} onOpenChange={(o) => { if (!o) onClose() }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Link to a different exam</DialogTitle>
          <DialogDescription>
            {record ? `${record.full_name} (${record.registration_number}) will be applied to the exam you choose, using the saved name, Gmail ID, mobile number, date of birth, photo and signature.` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <Label>Exam</Label>
            <Select value={examId} onValueChange={setExamId}>
              <SelectTrigger><SelectValue placeholder={available.length ? "Select exam" : "Already linked to every exam"} /></SelectTrigger>
              <SelectContent>{available.map((e) => <SelectItem key={e.id} value={String(e.id)}>{e.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label>Exam centre <span className="text-xs text-muted-foreground">(optional - the candidate's usual centre is used if left empty)</span></Label>
            <Select value={centreId} onValueChange={setCentreId}>
              <SelectTrigger><SelectValue placeholder="Same as before" /></SelectTrigger>
              <SelectContent>{(centres || []).map((c) => <SelectItem key={c.id} value={String(c.id)}>{c.name}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          {chosen?.roll_number_field && (
            <div className="flex flex-col gap-1.5"><Label>Roll number *</Label><Input value={rollNumber} onChange={(e) => setRollNumber(e.target.value)} maxLength={40} /></div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          <Button disabled={!examId || link.isPending || (!!chosen?.roll_number_field && !rollNumber.trim())} onClick={() => link.mutate()}>
            {link.isPending ? "Linking…" : "Link to exam"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
