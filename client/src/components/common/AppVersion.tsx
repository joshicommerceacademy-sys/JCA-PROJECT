import * as React from "react"
import { useLocation } from "react-router-dom"
import { RefreshCw } from "lucide-react"
import { formatClockDate, formatClockTime, useNow } from "@/components/common/LiveClock"
import { getDeviceIp } from "@/lib/deviceInfo"

// The version this browser is running (set from client/package.json at build time).
const CURRENT_VERSION = __APP_VERSION__

// Shows the version at the bottom-right of every page and, when a newer version has been uploaded to the
// server, an "Update" button. Nothing is ever reloaded by itself: the candidate or admin presses Update
// when it suits them (the button is hidden on the live exam screen so nobody refreshes in the middle of a paper).
export function AppVersion() {
  const { pathname } = useLocation()
  const [latest, setLatest] = React.useState<string | null>(null)
  // The version the server had when this page was opened. A person who has just opened the site never sees
  // the Update button: it only appears when a NEWER version is uploaded while the page is already open.
  const baseline = React.useRef<string | null>(null)
  const [updating, setUpdating] = React.useState(false)

  React.useEffect(() => {
    let stopped = false
    async function check() {
      try {
        const res = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" })
        if (!res.ok) return
        const data = await res.json()
        if (stopped || typeof data?.version !== "string") return
        if (baseline.current === null) baseline.current = data.version
        setLatest(data.version)
      } catch {
        // offline or not built yet - try again later
      }
    }
    check()
    const timer = setInterval(check, 120_000)
    const onVisible = () => { if (document.visibilityState === "visible") check() }
    document.addEventListener("visibilitychange", onVisible)
    return () => { stopped = true; clearInterval(timer); document.removeEventListener("visibilitychange", onVisible) }
  }, [])

  async function update() {
    setUpdating(true)
    try {
      if ("caches" in window) {
        const keys = await caches.keys()
        await Promise.all(keys.map((k) => caches.delete(k)))
      }
    } catch {
      // ignore - the reload below fetches the fresh page anyway
    }
    window.location.reload()
  }

  // Candidate exam pages show today's date and the version in the corner. Up to and including the
  // instructions page the live time is shown as well; the pages after it (summary, exam, result) have no time.
  const onExamPages = pathname.startsWith("/student/login") || ["/student/instructions", "/student/exam-summary", "/student/exam", "/student/result"].includes(pathname)
  const showTime = pathname.startsWith("/student/login") || pathname === "/student/instructions"
  const now = useNow(showTime ? 1000 : 60_000)
  const corner = onExamPages
    ? [formatClockDate(now), showTime ? formatClockTime(now) : null, `v${CURRENT_VERSION}`].filter(Boolean).join(" · ")
    : `v${CURRENT_VERSION}`

  const hasUpdate = !!latest && baseline.current !== null && latest !== baseline.current && latest !== CURRENT_VERSION
  const onLiveExam = pathname === "/student/exam"

  // On the candidate's own exam pages (login through result), show that device's local IP and
  // screen resolution on the same corner line, on the left - so a device can be identified from
  // what shows on screen, e.g. if the admin needs to match it against a monitoring report.
  const [deviceIp, setDeviceIp] = React.useState<string | null>(null)
  React.useEffect(() => {
    if (!onExamPages) return
    let stopped = false
    getDeviceIp().then((ip) => { if (!stopped) setDeviceIp(ip) })
    return () => { stopped = true }
  }, [onExamPages])
  const deviceInfo = onExamPages
    ? [`IP: ${deviceIp || "unavailable"}`, `Size: ${window.screen.width}×${window.screen.height}`].join(" · ")
    : null

  return (
    <>
      {hasUpdate && !onLiveExam && (
        <div className="fixed bottom-8 left-1/2 z-[60] flex max-w-[92vw] -translate-x-1/2 items-center gap-3 rounded-xl border bg-background px-4 py-2.5 shadow-lg">
          <span className="text-sm">New update available <strong>(v{latest})</strong></span>
          <button
            type="button"
            onClick={update}
            disabled={updating}
            className="inline-flex items-center gap-1.5 rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground hover:opacity-90 disabled:opacity-60"
          >
            <RefreshCw className={updating ? "size-3.5 animate-spin" : "size-3.5"} /> {updating ? "Updating..." : "Update"}
          </button>
        </div>
      )}
      {deviceInfo && (
        <div
          className="pointer-events-none fixed left-2 z-[70] hidden max-w-[60vw] select-none truncate sm:block [@media(max-height:500px)]:!hidden rounded-md border bg-background/90 px-2 py-0.5 text-[11px] font-medium text-foreground/70 shadow-sm backdrop-blur"
          style={{ bottom: "max(0.25rem, env(safe-area-inset-bottom))" }}
          aria-label="Device info"
        >
          {deviceInfo}
        </div>
      )}
      <div
        className="pointer-events-none fixed right-2 z-[70] max-w-[96vw] select-none truncate rounded-md border bg-background/70 px-2 py-0.5 text-[10px] sm:bg-background/90 sm:text-[11px] [@media(max-height:500px)]:hidden font-medium text-foreground/70 shadow-sm backdrop-blur"
        style={{ bottom: "max(0.25rem, env(safe-area-inset-bottom))" }}
        aria-label="Version"
      >
        {corner}
      </div>
    </>
  )
}
