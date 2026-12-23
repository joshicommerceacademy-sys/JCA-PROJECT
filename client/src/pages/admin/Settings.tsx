import * as React from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useSearchParams } from "react-router-dom"
import { toast } from "sonner"
import { Settings as SettingsIcon, Hash, Mail, KeyRound, Ban, Link2, Smartphone, ArrowLeft, RotateCw } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import { getErrorMessage } from "@/api/client"
import type { AppSettings } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog"

// Settings > Device Restart. Exam names first; opening one lists only that exam's candidates with the
// device (Laptop / Mobile) and its IP address: the device's own LAN address when the page / Device Agent could read it,
// otherwise the address the server sees (network IP). Restart Device is enabled once an address is known.
const hasAgent = (c: { device_info: string | null }) => !!c.device_info && c.device_info.includes("Device Agent")

function DeviceRestart() {
  const [exam, setExam] = React.useState<{ id: number; name: string } | null>(null)
  const [target, setTarget] = React.useState<{ id: number; full_name: string; roll_number: string; last_ip: string | null; local_ip: string | null; device_info: string | null } | null>(null)
  const queryClient = useQueryClient()
  const { data: exams } = useQuery({ queryKey: ["device-exams"], queryFn: () => adminApi.settings.deviceExams() })
  const { data: devices, isLoading } = useQuery({
    queryKey: ["devices", exam?.id],
    queryFn: () => adminApi.settings.devices(exam!.id),
    enabled: !!exam,
    refetchInterval: 10000,
  })
  const restart = useMutation({
    mutationFn: (id: number) => adminApi.settings.restartDevice(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["devices", exam?.id] })
      toast.success("Restart sent to the device")
      setTarget(null)
    },
    onError: (error) => { toast.error(getErrorMessage(error)); setTarget(null) },
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Smartphone className="size-4" /> Device Restart</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {!exam ? (
          <>
            {(exams || []).length === 0 && <p className="text-sm text-muted-foreground">No exams scheduled.</p>}
            <div className="grid gap-2 sm:grid-cols-2">
              {(exams || []).map((e) => (
                <button key={e.key} type="button" onClick={() => setExam({ id: e.id, name: e.name })} className="rounded-lg border p-3 text-left text-sm font-medium transition-colors hover:bg-muted/50">
                  {e.name}
                </button>
              ))}
            </div>
          </>
        ) : (
          <>
            <div className="flex items-center justify-between gap-2">
              <p className="font-medium">{exam.name}</p>
              <Button size="sm" variant="outline" onClick={() => setExam(null)}><ArrowLeft className="size-3.5" /> All exams</Button>
            </div>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Candidate Name</TableHead>
                    <TableHead>Roll No</TableHead>
                    <TableHead>Device</TableHead>
                    <TableHead>IP Address</TableHead>
                    <TableHead className="text-right">Restart Device</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {isLoading && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">Loading...</TableCell></TableRow>}
                  {!isLoading && (devices?.candidates || []).length === 0 && <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No candidates for this exam.</TableCell></TableRow>}
                  {(devices?.candidates || []).map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.full_name}</TableCell>
                      <TableCell className="font-mono">{c.roll_number}</TableCell>
                      <TableCell className="text-sm">
                        {c.device_info ? (
                          <div className="flex flex-col gap-1">
                            <span>{c.device_info.split(" · ").slice(0, 2).join(" · ")}</span>
                            {hasAgent(c) ? <Badge variant="success" className="w-fit">Full restart</Badge> : <Badge variant="outline" className="w-fit">Page restart only</Badge>}
                          </div>
                        ) : <span className="text-muted-foreground">Not captured</span>}
                      </TableCell>
                      <TableCell className="font-mono text-sm">
                        {c.local_ip || c.last_ip ? (
                          <div className="flex flex-col">
                            <span>{c.local_ip || c.last_ip}</span>
                            <span className="font-sans text-xs text-muted-foreground">{c.local_ip ? "Device (LAN) IP" : "Network IP"}</span>
                          </div>
                        ) : <span className="font-sans text-muted-foreground">Not captured</span>}
                      </TableCell>
                      <TableCell className="text-right">
                        {c.pending_command === "device_restart"
                          ? <Badge variant="warning">Restart sent</Badge>
                          : <Button size="sm" variant="outline" disabled={!c.local_ip && !c.last_ip} onClick={() => setTarget(c)}><RotateCw className="size-3.5" /> Restart Device</Button>}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        )}
      </CardContent>

      <Dialog open={!!target} onOpenChange={(o) => !o && setTarget(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Restart device of {target?.full_name}?</DialogTitle>
            <DialogDescription>
              {target?.roll_number} · {target?.local_ip || target?.last_ip}. The exam data stored on that device is deleted.
              {target && hasAgent(target)
                ? " This computer has the Device Agent, so the whole computer restarts."
                : " Without the Device Agent only the exam page restarts (a website cannot restart a phone or a computer by itself - see device-agent/README.md)."}
              {" "}A running exam is stopped (clock paused); grant Reappear from the Reappear page when the candidate may continue.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTarget(null)}>Cancel</Button>
            <Button disabled={restart.isPending} onClick={() => target && restart.mutate(target.id)}>{restart.isPending ? "Sending..." : "Restart Device"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}

function ToggleRow({
  id, checked, disabled, onCheckedChange, title,
}: {
  id: string
  checked: boolean
  disabled?: boolean
  onCheckedChange: (checked: boolean) => void
  title: string
  description?: string
}) {
  return (
    <div className="flex items-start gap-2">
      <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onCheckedChange} />
      <Label htmlFor={id} className="flex flex-col items-start gap-0.5 font-normal">
        <span className="font-medium text-foreground">{title}</span>
      </Label>
    </div>
  )
}

// Settings > Email: the Gmail connection used for hall ticket and registration number emails. When Google
// cancels the permission ("Token has been expired or revoked") press Reconnect Gmail - the new permission is
// saved by the system itself, nothing has to be changed on Render.
function GmailCard() {
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({ queryKey: ["gmail-status"], queryFn: () => adminApi.gmail.status(), refetchInterval: 30_000, retry: 2, refetchOnWindowFocus: true })

  React.useEffect(() => {
    if (params.get("gmail") === "connected") {
      toast.success("Gmail connected. Emails will be sent again.")
      queryClient.invalidateQueries({ queryKey: ["gmail-status"] })
      params.delete("gmail")
      setParams(params, { replace: true })
    }
  }, [params, setParams, queryClient])

  const connect = useMutation({
    mutationFn: () => adminApi.gmail.authUrl(),
    onSuccess: (url) => { window.location.href = url },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const test = useMutation({
    mutationFn: () => adminApi.gmail.test(),
    onSuccess: (r) => { toast.success(r.message); queryClient.invalidateQueries({ queryKey: ["gmail-status"] }) },
    onError: (error) => { toast.error(getErrorMessage(error)); queryClient.invalidateQueries({ queryKey: ["gmail-status"] }) },
  })

  const canConnect = !!data && !data.missing.length
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base"><Mail className="size-4" /> Email (Gmail)</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Status</span>
          {isLoading ? <span>Checking…</span>
            // The status could not be read at all (server / network problem): that is NOT the same as "not connected".
            : isError && !data ? <Badge variant="warning">Status unavailable</Badge>
            : data?.needsReconnect ? <Badge variant="destructive">Connection expired - reconnect</Badge>
            : data?.configured ? <Badge variant="success">Connected</Badge> : <Badge variant="warning">Not connected</Badge>}
          {data?.sender && <span className="text-muted-foreground">· sends from {data.sender}</span>}
        </div>
        {isError && !data && (
          <p className="text-sm text-muted-foreground">
            Could not read the Gmail status ({getErrorMessage(error)}). Your connection may still be fine.{" "}
            <button type="button" className="underline" onClick={() => refetch()} disabled={isFetching}>{isFetching ? "Checking…" : "Check again"}</button>
          </p>
        )}
        {data?.configured && !data.needsReconnect && data.verified === null && data.verifyError && (
          <p className="text-sm text-muted-foreground">Connected. Google could not be reached just now to double-check it ({data.verifyError}).</p>
        )}
        {data?.needsReconnect && data.lastError && <p className="text-sm text-destructive">{data.lastError}</p>}
        {data && data.missing.length > 0 && (
          <p className="text-sm text-muted-foreground">
            Add these in Render (Environment) first: <span className="font-mono">{data.missing.join(", ")}</span>.
            {data.missing.includes("GOOGLE_REDIRECT_URI") && " GOOGLE_REDIRECT_URI is https://YOUR-SITE/api/email/google/callback and must also be listed under Authorized redirect URIs in Google Cloud."}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Button disabled={!canConnect || connect.isPending} onClick={() => connect.mutate()}>
            {data?.configured && !data.needsReconnect ? "Reconnect Gmail" : "Connect Gmail"}
          </Button>
          <Button variant="outline" disabled={!data?.configured || test.isPending} onClick={() => test.mutate()}>{test.isPending ? "Sending…" : "Send test email"}</Button>
        </div>
      </CardContent>
    </Card>
  )
}

export default function Settings() {
  const queryClient = useQueryClient()
  const { data: settings, isLoading } = useQuery<AppSettings>({
    queryKey: ["settings"],
    queryFn: () => adminApi.settings.get(),
  })

  const updateMutation = useMutation({
    mutationFn: adminApi.settings.update,
    onSuccess: (data) => {
      queryClient.setQueryData(["settings"], data)
      toast.success("Settings updated")
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  const [passwordForm, setPasswordForm] = React.useState({ currentPassword: "", newPassword: "", confirmNewPassword: "" })
  const passwordMutation = useMutation({
    mutationFn: () => adminApi.settings.changePassword(passwordForm),
    onSuccess: () => {
      toast.success("Password updated — use your new password next time you log in.")
      setPasswordForm({ currentPassword: "", newPassword: "", confirmNewPassword: "" })
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  const passwordsMismatch =
    passwordForm.newPassword.length > 0 &&
    passwordForm.confirmNewPassword.length > 0 &&
    passwordForm.newPassword !== passwordForm.confirmNewPassword

  function submitPasswordChange(e: React.FormEvent) {
    e.preventDefault()
    if (passwordForm.newPassword !== passwordForm.confirmNewPassword) {
      toast.error("New password and confirmation do not match.")
      return
    }
    passwordMutation.mutate()
  }

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <SettingsIcon className="size-5" /> Settings
        </h1>
      </div>

      <GmailCard />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Hash className="size-4" /> Exam Security</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ToggleRow
            id="ip-capture-enabled"
            checked={!!settings?.ip_capture_enabled}
            disabled={isLoading || updateMutation.isPending}
            onCheckedChange={(checked) => updateMutation.mutate({ ip_capture_enabled: checked })}
            title="Capture student IP address"
          />
          <ToggleRow
            id="disable-copy-enabled"
            checked={!!settings?.disable_copy_enabled}
            disabled={isLoading || updateMutation.isPending}
            onCheckedChange={(checked) => updateMutation.mutate({ disable_copy_enabled: checked })}
            title="Block copy, right-click and drag-out during exams"
          />
          <div className="flex items-start gap-2">
            <div className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
              <Hash className="size-3.5 text-muted-foreground" />
            </div>
            <div className="flex flex-1 flex-col gap-1.5">
              <Label htmlFor="max-security-warnings" className="font-medium">Tab-switch / fullscreen-exit warnings before auto-submit</Label>
              <Input
                id="max-security-warnings"
                type="number"
                min={0}
                max={10}
                className="w-24"
                disabled={isLoading || updateMutation.isPending}
                defaultValue={settings?.max_security_warnings ?? 1}
                key={settings?.max_security_warnings}
                onBlur={(e) => {
                  const n = Number(e.target.value)
                  if (Number.isInteger(n) && n >= 0 && n !== settings?.max_security_warnings) {
                    updateMutation.mutate({ max_security_warnings: n })
                  }
                }}
              />
            </div>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Link2 className="size-4" /> Public Links</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <ToggleRow
            id="registration-link-enabled"
            checked={settings?.registration_link_enabled !== false}
            disabled={isLoading || updateMutation.isPending}
            onCheckedChange={(checked) => updateMutation.mutate({ registration_link_enabled: checked })}
            title="Student registration link"
          />
          <ToggleRow
            id="result-link-enabled"
            checked={settings?.result_link_enabled !== false}
            disabled={isLoading || updateMutation.isPending}
            onCheckedChange={(checked) => updateMutation.mutate({ result_link_enabled: checked })}
            title="Result link"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Ban className="size-4" /> Access Control</CardTitle>
        </CardHeader>
        <CardContent>
          <ToggleRow
            id="student-login-enabled"
            checked={!!settings?.student_login_enabled}
            disabled={isLoading || updateMutation.isPending}
            onCheckedChange={(checked) => updateMutation.mutate({ student_login_enabled: checked })}
            title="Allow student login"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><Mail className="size-4" /> Notifications</CardTitle>
        </CardHeader>
        <CardContent>
          <ToggleRow
            id="registration-alert-enabled"
            checked={!!settings?.registration_alert_enabled}
            disabled={isLoading || updateMutation.isPending}
            onCheckedChange={(checked) => updateMutation.mutate({ registration_alert_enabled: checked })}
            title="Email admins on new student registration"
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base"><KeyRound className="size-4" /> Change Password</CardTitle>
        </CardHeader>
        <CardContent>
          <form className="flex max-w-sm flex-col gap-4" onSubmit={submitPasswordChange}>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="current-password">Current Password</Label>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={passwordForm.currentPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, currentPassword: e.target.value })}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-password">New Password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                minLength={6}
                value={passwordForm.newPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, newPassword: e.target.value })}
                required
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="confirm-new-password">Confirm New Password</Label>
              <Input
                id="confirm-new-password"
                type="password"
                autoComplete="new-password"
                minLength={6}
                value={passwordForm.confirmNewPassword}
                onChange={(e) => setPasswordForm({ ...passwordForm, confirmNewPassword: e.target.value })}
                required
              />
              {passwordsMismatch && <p className="text-xs text-destructive">Passwords do not match.</p>}
            </div>
            <Button type="submit" className="w-fit" disabled={passwordMutation.isPending || passwordsMismatch}>
              {passwordMutation.isPending ? "Updating..." : "Update Password"}
            </Button>
          </form>
        </CardContent>
      </Card>

      <DeviceRestart />
    </div>
  )
}
