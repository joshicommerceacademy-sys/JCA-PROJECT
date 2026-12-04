import * as React from "react"
import { useQuery } from "@tanstack/react-query"
import { useSearchParams } from "react-router-dom"
import { FileBarChart, Users, UserCheck, Ticket, ClipboardCheck, BarChart3, Trophy, Monitor, Menu, KeyRound } from "lucide-react"
import { adminApi } from "@/api/adminApi"
import RegistrationsByExam from "@/pages/admin/RegistrationsByExam"
import RegistrationRegister from "@/pages/admin/RegistrationRegister"
import HallTickets from "@/pages/admin/HallTickets"
import Attendance from "@/pages/admin/Attendance"
import Analytics from "@/pages/admin/Analytics"
import Results from "@/pages/admin/Results"
import VerificationDeskReport from "@/pages/admin/VerificationDeskReport"
import CentreCandidateReports from "@/pages/admin/CentreCandidateReports"
import ChangeCandidatePasswordDialog from "@/components/admin/ChangeCandidatePasswordDialog"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"

const reportTabs = [
  { id: "registrations", label: "Registrations", icon: Users },
  { id: "registration", label: "Registration Numbers", icon: UserCheck },
  { id: "halltickets", label: "Hall Tickets", icon: Ticket },
  { id: "attendance", label: "Attendance", icon: ClipboardCheck },
  { id: "analytics", label: "Analytics", icon: BarChart3 },
  { id: "results", label: "Results", icon: Trophy },
  { id: "verification", label: "Verification Desk", icon: Monitor },
  { id: "centres", label: "Centre Candidate Summary", icon: Users },
] as const

type ReportTab = (typeof reportTabs)[number]["id"]

// Opens blank: only the three-line menu is shown. Everything (Registrations, Hall Tickets, Attendance, ...
// and Change Candidate Password) is picked from that menu.
export default function Reports() {
  // The open report lives in the URL (?tab=registrations) so Back from a sub-page returns to the same report.
  const [params, setParams] = useSearchParams()
  const tabParam = params.get("tab")
  const tab: ReportTab | null = reportTabs.some((t) => t.id === tabParam) ? (tabParam as ReportTab) : null
  const setTab = (id: ReportTab) => setParams({ tab: id }, { replace: true })
  const [passwordOpen, setPasswordOpen] = React.useState(false)
  const { data: students } = useQuery({
    queryKey: ["students", "all-for-password"],
    queryFn: () => adminApi.students.list(),
    enabled: passwordOpen,
  })
  const current = reportTabs.find((t) => t.id === tab)

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="outline" title="Menu"><Menu className="size-5" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-60">
            {reportTabs.map(({ id, label, icon: Icon }) => (
              <DropdownMenuItem key={id} onClick={() => setTab(id)}>
                <Icon className="size-4" /> {label}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => setPasswordOpen(true)}>
              <KeyRound className="size-4" /> Change Candidate Password
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <FileBarChart className="size-6 text-primary" /> Reports{current ? <span className="text-muted-foreground"> / {current.label}</span> : null}
        </h1>
      </div>

      {tab === "registrations" && <RegistrationsByExam />}
      {tab === "registration" && <RegistrationRegister />}
      {tab === "halltickets" && <HallTickets />}
      {tab === "attendance" && <Attendance />}
      {tab === "analytics" && <Analytics />}
      {tab === "results" && <Results />}
      {tab === "verification" && <VerificationDeskReport />}
      {tab === "centres" && <CentreCandidateReports />}

      <ChangeCandidatePasswordDialog open={passwordOpen} onOpenChange={setPasswordOpen} students={students || []} preselected={null} />
    </div>
  )
}
