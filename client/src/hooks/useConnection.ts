import * as React from "react"
import axios from "axios"

// Is the server reachable? The browser's own online/offline events are not enough (Wi-Fi connected but no internet
// looks "online"), so every real request outcome is also fed in: reportSuccess() / reportFailure(). The red indicator on
// the exam page uses this, and reconnect() makes one real attempt to reach the server.
export function useConnection() {
  const [online, setOnline] = React.useState(typeof navigator === "undefined" ? true : navigator.onLine)
  const [reconnecting, setReconnecting] = React.useState(false)
  const failures = React.useRef(0)

  const reportSuccess = React.useCallback(() => { failures.current = 0; setOnline(true) }, [])
  const reportFailure = React.useCallback(() => {
    failures.current += 1
    // two failed reports in a row (about 10 seconds) = the connection is really gone
    if (failures.current >= 2 || !navigator.onLine) setOnline(false)
  }, [])

  // Tries to reach the server right now. Returns true when it answered.
  const reconnect = React.useCallback(async () => {
    setReconnecting(true)
    try {
      await axios.get("/api/health", { timeout: 8000, params: { t: Date.now() } })
      reportSuccess()
      return true
    } catch {
      setOnline(false)
      return false
    } finally {
      setReconnecting(false)
    }
  }, [reportSuccess])

  React.useEffect(() => {
    const on = () => { reconnect() }
    const off = () => setOnline(false)
    window.addEventListener("online", on)
    window.addEventListener("offline", off)
    return () => { window.removeEventListener("online", on); window.removeEventListener("offline", off) }
  }, [reconnect])

  // While offline, keep trying quietly every 5 seconds.
  React.useEffect(() => {
    if (online) return
    const id = setInterval(() => { reconnect() }, 5000)
    return () => clearInterval(id)
  }, [online, reconnect])

  return { online, reconnecting, reconnect, reportSuccess, reportFailure }
}
