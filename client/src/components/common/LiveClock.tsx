import * as React from "react"
import { CalendarDays, Clock3 } from "lucide-react"

// Ticking "now" - re-renders the caller every second (or every `ms`).
export function useNow(ms = 1000) {
  const [now, setNow] = React.useState(() => new Date())
  React.useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms)
    return () => clearInterval(id)
  }, [ms])
  return now
}

export const formatClockDate = (d: Date) => d.toLocaleDateString("en-GB", { weekday: "short", day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" })
export const formatClockTime = (d: Date) => d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })

// Today's date and the live time, for the Dashboard.
export function LiveClock() {
  const now = useNow()
  return (
    <div className="flex items-center gap-4 rounded-lg border bg-card px-4 py-2 text-sm">
      <span className="flex items-center gap-1.5 text-muted-foreground"><CalendarDays className="size-4" />{formatClockDate(now)}</span>
      <span className="flex items-center gap-1.5 font-mono text-base font-semibold tabular-nums"><Clock3 className="size-4 text-primary" />{formatClockTime(now)}</span>
    </div>
  )
}
