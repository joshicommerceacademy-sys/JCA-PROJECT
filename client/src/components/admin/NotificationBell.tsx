import * as React from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"
import { useNavigate } from "react-router-dom"
import { Bell, CalendarClock, MailWarning, ShieldAlert, UserPlus } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import type { AdminNotification } from "@/api/types"
import { formatDateTime } from "@/lib/formatDate"
import { cn } from "@/lib/utils"
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

const ICON = { registration: UserPlus, exam: CalendarClock, suspicious: ShieldAlert, email: MailWarning }
const TONE = {
  registration: "bg-primary/10 text-primary",
  exam: "bg-sky-500/10 text-sky-600",
  suspicious: "bg-destructive/10 text-destructive",
  email: "bg-amber-500/10 text-amber-600",
}

// The Dashboard bell: new registrations, exam started / stopped / scheduled and suspicious activity
// (with the candidate's name and roll number). The red number is how many are waiting; once the list has been
// seen they are deleted.
export function NotificationBell() {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [open, setOpen] = React.useState(false)
  const { data } = useQuery({
    queryKey: ["admin-notifications"],
    queryFn: () => adminApi.notifications.list(),
    refetchInterval: 15_000,
    refetchOnWindowFocus: true,
  })
  const unread = data?.unread ?? 0
  const items = data?.items ?? []

  // Seen = deleted: the notifications shown are removed when the list is closed (they stay readable while it is open).
  async function handleOpenChange(next: boolean) {
    setOpen(next)
    if (!next && items.length > 0) {
      try { await adminApi.notifications.seen(items.map((n) => n.id)) } catch { /* retried on the next close */ }
      queryClient.invalidateQueries({ queryKey: ["admin-notifications"] })
    }
  }

  function openItem(n: AdminNotification) {
    setOpen(false)
    adminApi.notifications.seen(items.map((x) => x.id)).finally(() => queryClient.invalidateQueries({ queryKey: ["admin-notifications"] }))
    if (n.type === "suspicious" && n.student_id) navigate(`/admin/attendance/${n.student_id}`)
    else if (n.type === "registration") navigate("/admin/reports?tab=registrations")
    else if (n.type === "email") navigate("/admin/settings")
  }

  return (
    <DropdownMenu open={open} onOpenChange={handleOpenChange}>
      <DropdownMenuTrigger asChild>
        <button type="button" className="relative flex size-10 items-center justify-center rounded-lg border bg-card hover:bg-muted" aria-label="Notifications">
          <Bell className="size-5" />
          {unread > 0 && (
            <span className="absolute -right-1.5 -top-1.5 flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] font-semibold leading-5 text-white">
              {unread > 99 ? "99+" : unread}
            </span>
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-[min(92vw,24rem)] p-0">
        <div className="border-b px-4 py-2.5 text-sm font-semibold">Notifications</div>
        <div className="max-h-[70vh] overflow-y-auto">
          {items.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">No notifications yet.</p>}
          {items.map((n) => {
            const Icon = ICON[n.type] || Bell
            return (
              <button
                key={n.id}
                type="button"
                onClick={() => openItem(n)}
                className={cn("flex w-full items-start gap-3 border-b px-4 py-3 text-left last:border-b-0 hover:bg-muted/60", !n.read_at && "bg-primary/5")}
              >
                <span className={cn("mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full", TONE[n.type])}><Icon className="size-4" /></span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-medium leading-tight">{n.title}</span>
                  {n.type === "suspicious" && (n.student_name || n.roll_number) && (
                    <span className="block text-sm font-semibold text-destructive">{n.student_name}{n.roll_number ? ` · Roll No. ${n.roll_number}` : ""}</span>
                  )}
                  {n.message && <span className="block text-xs text-muted-foreground">{n.message}</span>}
                  <span className="mt-0.5 block text-[11px] text-muted-foreground">{formatDateTime(n.created_at)}</span>
                </span>
                {!n.read_at && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-primary" />}
              </button>
            )
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
