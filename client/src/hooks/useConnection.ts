import * as React from "react"
import axios from "axios"

// Is the server reachable? The browser's own online/offline events are not enough (Wi-Fi connected but no internet
// looks "online"), so every real request outcome is also fed in: reportSuccess() / reportFailure(). The red indicator on
// the exam page uses this, and reconnect() makes one real attempt to reach the server.
export function useConnection() {
  const [online, setOnline] = React.useState(typeof navigator === "undefined" ? true : navigator.onLine)
  const [reconnecting, setReconnecting] = React.useState(false)
  const failures = React.useRef(0)
  // Once the connection is marked lost it stays that way until the candidate clicks the red indicator (reconnect()).
  // Nothing reconnects by itself - background successes / the browser's "online" event no longer flip it back.
  const lostRef = React.useRef(false)

  const reportSuccess = React.useCallback(() => { failures.current = 0; if (!lostRef.current) setOnline(true) }, [])
  const reportFailure = React.useCallback(() => {
    failures.current += 1
    // two failed reports in a row (about 10 seconds) = the connection is really gone
    if (failures.current >= 2 || !navigator.onLine) { lostRef.current = true; setOnline(false) }
  }, [])

  // Tries to reach the server right now. Returns true when it answered.
  const reconnect = React.useCallback(async () => {
    setReconnecting(true)
    try {
      await axios.get("/api/health", { timeout: 8000, params: { t: Date.now() } })
      failures.current = 0
      lostRef.current = false
      setOnline(true)
      return true
    } catch {
      lostRef.current = true
      setOnline(false)
      return false
    } finally {
      setReconnecting(false)
    }
  }, [reportSuccess])

  // Only the browser's "offline" event is listened to. There is no automatic reconnect: the candidate clicks the red indicator.
  React.useEffect(() => {
    const off = () => { lostRef.current = true; setOnline(false) }
    window.addEventListener("offline", off)
    return () => window.removeEventListener("offline", off)
  }, [])

  return { online, reconnecting, reconnect, reportSuccess, reportFailure }
}
