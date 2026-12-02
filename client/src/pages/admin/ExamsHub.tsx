import { useNavigate } from "react-router-dom"
import { CalendarClock, ClipboardList } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

// Exam Schedule: two options, each opens its own page.
export default function ExamsHub() {
  const navigate = useNavigate()
  const options = [
    { title: "Registered Exam", icon: ClipboardList, to: "/admin/exams/registered" },
    { title: "Exam Schedule", icon: CalendarClock, to: "/admin/exams/schedule" },
  ]
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold tracking-tight">Exam Schedule</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {options.map((o) => (
          <button key={o.to} type="button" onClick={() => navigate(o.to)} className="text-left">
            <Card className="h-full transition-colors hover:bg-muted/50">
              <CardHeader>
                <div className="flex size-10 items-center justify-center rounded-lg bg-primary/10 text-primary"><o.icon className="size-5" /></div>
                <CardTitle className="text-base">{o.title}</CardTitle>
              </CardHeader>
              <CardContent />
            </Card>
          </button>
        ))}
      </div>
    </div>
  )
}
