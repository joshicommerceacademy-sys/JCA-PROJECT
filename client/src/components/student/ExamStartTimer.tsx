import * as React from "react"
import { serverNow } from "@/lib/serverClock"
import { getExamWindow } from "@/lib/examWindow"
import { formatDuration } from "@/lib/formatDate"

// The exam's total duration is never shown to candidates. This cell shows only a live countdown:
// to the start time (shown the whole time before the exam begins), then "Started"; for a
// candidate resuming an attempt it shows their remaining time instead.
export function ExamStartTimer({
  examDate, startTime, resuming, remainingSeconds,
}: {
  examDate: string
  startTime: string
  resuming?: boolean
  remainingSeconds?: number | null
}) {
  const [now, setNow] = React.useState(() => serverNow())
  React.useEffect(() => {
    const id = setInterval(() => setNow(serverNow()), 1000)
    return () => clearInterval(id)
  }, [])

  if (resuming) {
    return (
      <div>
        <p className="text-muted-foreground">Time Remaining</p>
        <p className="font-medium">{formatDuration(remainingSeconds)} left</p>
      </div>
    )
  }

  const { start } = getExamWindow({ exam_date: examDate, start_time: startTime, duration_minutes: 0 })
  const diff = start.getTime() - now
  if (diff <= 0) {
    return (
      <div>
        <p className="text-muted-foreground">Exam</p>
        <p className="font-medium text-success">Started</p>
      </div>
    )
  }
  return (
    <div>
      <p className="text-muted-foreground">Exam starts in</p>
      <p className="font-mono font-medium">{formatDuration(Math.ceil(diff / 1000))}</p>
    </div>
  )
}
