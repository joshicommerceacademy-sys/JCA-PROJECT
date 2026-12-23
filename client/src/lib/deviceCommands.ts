import { api } from "@/api/client"
import { agentRestart } from "@/lib/deviceInfo"

// Wipes everything the app keeps on this device for an exam: saved answers, a held-back submit,
// the sign-in. The login-session id is kept (it only identifies the browser, not exam data).
export function wipeExamData() {
  try {
    const drop: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && (k.startsWith("jca_exam_local_") || k === "jca_pending_submit" || k === "jca_student_token" || k === "jca_student_user")) drop.push(k)
    }
    drop.forEach((k) => localStorage.removeItem(k))
    sessionStorage.clear()
  } catch { /* storage unavailable */ }
}

let running = false
let restarting = false   // the computer is being restarted by the agent: stop everything else

// The heartbeat also tells the server whether the candidate used the mouse / keyboard / screen since the
// last beat: Attendance then shows the candidate as Active (using the device) or Idle (connected, not moving).
let lastActivityAt = 0
// A real click / key press / touch (not mere mouse movement): this is what "Last activity" is based on.
let lastClickAt = 0
let lastClickReportedAt = 0
if (typeof window !== "undefined") {
  const mark = () => { lastActivityAt = Date.now() }
  for (const type of ["mousemove", "mousedown", "keydown", "touchstart", "wheel"]) {
    window.addEventListener(type, mark, { passive: true })
  }
  const markClick = () => { lastClickAt = Date.now() }
  for (const type of ["mousedown", "keydown", "touchstart"]) {
    window.addEventListener(type, markClick, { passive: true })
  }
}

// While a candidate is signed in the app asks the server every few seconds whether the admin sent a
// command to this device:
//   restart         (Live Monitor > Restart Exam)  - the exam was stopped on the spot
//   device_restart  (Settings > Device Restart)    - restart the device and delete its exam data
// Either way the device is cleaned and reloaded onto the roll-number login page of that exam.
export async function checkDeviceCommand(): Promise<void> {
  if (running || restarting || !localStorage.getItem("jca_student_token")) return
  running = true
  try {
    const beatAt = Date.now()
    const params: Record<string, number> = {}
    if (beatAt - lastActivityAt < 6000) params.active = 1
    if (lastClickAt > lastClickReportedAt) params.clicked = 1
    const res = await api.get("/student/heartbeat", { params: Object.keys(params).length ? params : undefined })
    if (params.clicked) lastClickReportedAt = beatAt
    const { command, examId, agentKey } = res.data?.data || {}
    if (command === "restart" || command === "device_restart") {
      wipeExamData()
      // Restart Device: when the Device Agent is installed on this computer the WHOLE computer restarts. Without the
      // agent (or on a phone / tablet) a web page cannot do that, so only the page is reset to the login screen.
      if (command === "device_restart" && agentKey && (await agentRestart(agentKey))) {
        restarting = true
        document.body.innerHTML = '<div style="display:flex;min-height:100vh;align-items:center;justify-content:center;font:600 22px system-ui;text-align:center;padding:24px">This computer is restarting. Please wait...</div>'
        return
      }
      window.location.replace(examId ? `/student/login/roll?examId=${examId}` : "/student/login")
    }
  } catch {
    // offline or server busy - the exam carries on, try again next time
  } finally {
    running = false
  }
}
