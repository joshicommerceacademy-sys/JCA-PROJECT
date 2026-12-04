// One date format everywhere in the app: DD-MM-YYYY (the same as the PDFs and e-mails the server makes), with times in
// Indian Standard Time. To change the separator for the whole app, change DATE_SEPARATOR.
export const DATE_SEPARATOR = "-"

const TIME_ZONE = "Asia/Kolkata"

function isCalendarDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}(?:$|T00:00:00(?:\.\d+)?Z?$)/.test(value)
}

function partsIST(d: Date, withTime: boolean, withSeconds: boolean) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", year: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", ...(withSeconds ? { second: "2-digit" } : {}), hour12: true } : {}),
  }).formatToParts(d)
  const get = (type: string) => parts.find((p) => p.type === type)?.value || ""
  return get
}

// A calendar date ("2026-12-03", or an exam_date / date of birth) or a moment in time -> "03-12-2026".
export function formatDate(value: string | Date | null | undefined): string {
  if (!value) return "—"
  if (typeof value === "string" && isCalendarDate(value)) {
    const [year, month, day] = value.slice(0, 10).split("-")
    return [day, month, year].join(DATE_SEPARATOR)
  }
  const d = typeof value === "string" ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return "—"
  const get = partsIST(d, false, false)
  return [get("day"), get("month"), get("year")].join(DATE_SEPARATOR)
}

// "03-12-2026 02:15 pm"
export function formatDateTime(value: string | Date | null | undefined): string {
  return formatMoment(value, false)
}

// "03-12-2026 02:15:30 pm"
export function formatDateTimeWithSeconds(value: string | Date | null | undefined): string {
  return formatMoment(value, true)
}

function formatMoment(value: string | Date | null | undefined, withSeconds: boolean): string {
  if (!value) return "—"
  const d = typeof value === "string" ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return "—"
  const get = partsIST(d, true, withSeconds)
  const time = `${get("hour")}:${get("minute")}${withSeconds ? `:${get("second")}` : ""} ${get("dayPeriod").toLowerCase()}`
  return `${[get("day"), get("month"), get("year")].join(DATE_SEPARATOR)} ${time}`
}

// "02:15:30 pm" (time only, IST)
export function formatTimeWithSeconds(value: string | Date | null | undefined): string {
  if (!value) return "—"
  const d = typeof value === "string" ? new Date(value) : value
  if (Number.isNaN(d.getTime())) return "—"
  const get = partsIST(d, true, true)
  return `${get("hour")}:${get("minute")}:${get("second")} ${get("dayPeriod").toLowerCase()}`
}

// A scheduled exam: its date (a calendar date) and start time ("HH:MM[:SS]") -> "03-12-2026 02:15 pm"
export function formatExamSchedule(examDate: string | Date, startTime: string): string {
  const date = formatDate(typeof examDate === "string" ? examDate.slice(0, 10) : examDate)
  const [hh = "0", mm = "00"] = String(startTime || "").split(":")
  const h = Number(hh)
  const period = h >= 12 ? "pm" : "am"
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${date} ${String(h12).padStart(2, "0")}:${mm.slice(0, 2)} ${period}`
}

// Durations are always shown as HH:MM:SS (never as a total number of minutes).
export function formatDuration(totalSeconds: number | null | undefined): string {
  if (totalSeconds === null || totalSeconds === undefined || Number.isNaN(Number(totalSeconds))) return "—"
  const s = Math.max(0, Math.round(Number(totalSeconds)))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return [h, m, s % 60].map((n) => String(n).padStart(2, "0")).join(":")
}
export const formatDurationMs = (ms: number | null | undefined) => (ms === null || ms === undefined ? "—" : formatDuration(Number(ms) / 1000))
// "00:00:12 (12.34 seconds)" - for the question bank / result pull times, which are only a few seconds long
export function formatDurationMsWithSeconds(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(Number(ms))) return "—"
  const seconds = Number(ms) / 1000
  return `${formatDuration(seconds)} (${seconds.toFixed(2)} seconds)`
}
export const formatDurationMinutes = (minutes: number | null | undefined) => (minutes === null || minutes === undefined ? "—" : formatDuration(Number(minutes) * 60))
