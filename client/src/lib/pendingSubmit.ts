import axios from "axios"

// A finished exam whose submit could not reach the server (no internet, or an internet that hangs). It is stored on the
// device together with the candidate's login token, so it is delivered automatically as soon as the computer is online
// again - even if the exam window was closed, the browser restarted or the Thank You button pressed in the meantime.
//
// The record is written BEFORE the first send (write-ahead) and removed only once the server has the answers, so a
// request that hangs, a closed window or a power cut can never lose a submitted exam.
const KEY = "jca_pending_submit"
const REQUEST_TIMEOUT_MS = 20_000          // a connection that hangs counts as "offline" instead of waiting for ever
const MAX_AGE_MS = 24 * 60 * 60 * 1000     // stop retrying a submit that has been refused for a whole day

export interface PendingSubmit {
  token: string
  reason: string
  answers: Record<number, string | null>
  attemptId: number
  // Server time when the candidate finished offline: lets the server tell this old submit from a re-opened (Reappear) exam.
  offlineAt?: string
  savedAt?: number
}

export function savePendingSubmit(p: PendingSubmit) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...p, savedAt: p.savedAt ?? Date.now() })) } catch { /* ignore */ }
}
export function readPendingSubmit(): PendingSubmit | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as PendingSubmit) : null
  } catch { return null }
}
export function clearPendingSubmit() {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
}

// A definite "no" from the server: nothing more can be done with this submit (the exam is over / stopped / not found).
// Anything else - no connection, timeout, a busy server, an expired login - is kept and tried again.
function isFinalRefusal(error: unknown): boolean {
  if (!axios.isAxiosError(error) || !error.response) return false
  const { status, data } = error.response
  if (status === 400 || status === 404 || status === 409 || status === 410) return true
  return status === 403 && data?.code === "ATTEMPT_STOPPED"
}

let busy = false
// Returns true once nothing is left to deliver.
export async function deliverPendingSubmit(): Promise<boolean> {
  const p = readPendingSubmit()
  if (!p) return true
  if (busy) return false
  busy = true
  try {
    const res = await axios.post("/api/student/attempt/submit", { reason: p.reason, answers: p.answers, offlineAt: p.offlineAt }, {
      headers: { Authorization: `Bearer ${p.token}` },
      timeout: REQUEST_TIMEOUT_MS,
    })
    clearPendingSubmit()
    // Re-opened with Reappear: the answers stay on this device and keep syncing with the running exam.
    if (!res.data?.data?.reopened) {
      try { localStorage.removeItem(`jca_exam_local_${p.attemptId}`) } catch { /* ignore */ }
    }
    return true
  } catch (error) {
    if (isFinalRefusal(error) || (p.savedAt && Date.now() - p.savedAt > MAX_AGE_MS)) {
      clearPendingSubmit()
      return true
    }
    return false
  } finally {
    busy = false
  }
}

// ---- Answers queued on this device (answered while offline) that the server does not have yet ----------------------
// While the exam page is open it syncs them itself. When the page is gone (closed, reloaded, candidate signed out) this
// background pass sends them, so a device that comes back online hands its answers to the server on its own, without
// waiting for the candidate to open the exam again (or for the admin to grant Reappear).
let activeAttemptId: number | null = null
export function setActiveAttempt(id: number | null) { activeAttemptId = id }

let busyAnswers = false
export async function deliverLocalAnswers(): Promise<void> {
  if (busyAnswers) return
  const token = localStorage.getItem("jca_student_token") || readPendingSubmit()?.token
  if (!token) return
  busyAnswers = true
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith("jca_exam_local_")) keys.push(k)
    }
    for (const k of keys) {
      if (activeAttemptId !== null && k === `jca_exam_local_${activeAttemptId}`) continue   // the open exam page handles its own
      let state: { answers?: Record<number, string>; pending?: number[] } | null = null
      try { state = JSON.parse(localStorage.getItem(k) || "null") } catch { state = null }
      if (!state?.pending?.length) continue
      const payload: Record<number, string | null> = {}
      for (const id of state.pending) payload[id] = state.answers?.[id] ?? null
      try {
        await axios.put("/api/student/attempt/answers", { answers: payload }, { headers: { Authorization: `Bearer ${token}` }, timeout: REQUEST_TIMEOUT_MS })
        // Delivered: drop them from the queue (unless they changed while the request was running).
        const fresh = JSON.parse(localStorage.getItem(k) || "null")
        if (fresh) {
          fresh.pending = (fresh.pending || []).filter((id: number) => (fresh.answers?.[id] ?? null) !== payload[id])
          localStorage.setItem(k, JSON.stringify(fresh))
        }
      } catch (error) {
        if (axios.isAxiosError(error) && error.response?.status === 409) {
          // The exam is closed on the server: nothing can be added any more.
          try { const fresh = JSON.parse(localStorage.getItem(k) || "null"); if (fresh) { fresh.pending = []; localStorage.setItem(k, JSON.stringify(fresh)) } } catch { /* ignore */ }
          continue
        }
        break   // still offline / server busy: try again on the next pass
      }
    }
  } finally {
    busyAnswers = false
  }
}
