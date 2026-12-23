// What the server can learn about the candidate's own device. A web page cannot read the phone's or laptop's
// network (local) IP directly; the only way is WebRTC, and many browsers hide it (they return a random ".local"
// name instead). So the exam page tries it and, when the browser allows, the real local IP is saved; the device
// type / model / OS / browser are always saved.

interface NavigatorUAData {
  mobile?: boolean
  platform?: string
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string; platform?: string; platformVersion?: string }>
}

export async function describeDevice(): Promise<string> {
  const ua = navigator.userAgent || ""
  const uad = (navigator as Navigator & { userAgentData?: NavigatorUAData }).userAgentData
  let model = ""
  let os = ""
  try {
    const high = await uad?.getHighEntropyValues?.(["model", "platform", "platformVersion"])
    model = (high?.model || "").trim()
    os = [high?.platform, high?.platformVersion].filter(Boolean).join(" ").trim()
  } catch {
    // not available in this browser
  }
  if (!os) {
    const m = /(Android [\d.]+|iPhone OS [\d_]+|CPU OS [\d_]+|Windows NT [\d.]+|Mac OS X [\d_.]+|Linux|CrOS)/.exec(ua)
    os = m ? m[1].replace(/_/g, ".") : ""
  }
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(ua) || !!uad?.mobile
  const browser =
    /Edg\/([\d.]+)/.exec(ua)?.[0].replace("Edg/", "Edge ") ||
    /OPR\/([\d.]+)/.exec(ua)?.[0].replace("OPR/", "Opera ") ||
    /Chrome\/([\d.]+)/.exec(ua)?.[0].replace("Chrome/", "Chrome ") ||
    /Firefox\/([\d.]+)/.exec(ua)?.[0].replace("Firefox/", "Firefox ") ||
    (/Safari\//.test(ua) ? "Safari" : "")
  const agent = await getAgentInfo()
  return [mobile ? "Mobile" : "Laptop / PC", model, os, browser, `${window.screen.width}x${window.screen.height}`, agent ? "Device Agent" : ""].filter(Boolean).join(" · ").slice(0, 200)
}

export function getLocalIp(timeoutMs = 2500): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      const pc = new RTCPeerConnection({ iceServers: [] })
      let best: string | null = null
      let done = false
      const finish = () => {
        if (done) return
        done = true
        try { pc.close() } catch { /* already closed */ }
        resolve(best)
      }
      pc.createDataChannel("probe")
      pc.onicecandidate = (event) => {
        if (!event.candidate) { finish(); return }
        const m = /\b(\d{1,3}(?:\.\d{1,3}){3})\b/.exec(event.candidate.candidate)
        if (m && !m[1].startsWith("0.") && !best) best = m[1]
      }
      pc.createOffer().then((offer) => pc.setLocalDescription(offer)).catch(finish)
      setTimeout(finish, timeoutMs)
    } catch {
      resolve(null)
    }
  })
}

// ---- JCA Device Agent (device-agent/): a small program on exam laptops that knows the computer's real LAN IP address and
// can restart the whole computer. It is optional: without it the page falls back to WebRTC (often hidden by the browser)
// and "restart" only resets the page. See device-agent/README.md.
const AGENT_URL = "http://127.0.0.1:17871"
export interface AgentInfo { hostname: string; platform: string; ips: string[]; canRestart: boolean }
let agentCache: { at: number; info: AgentInfo | null } | null = null

export async function getAgentInfo(timeoutMs = 1200): Promise<AgentInfo | null> {
  if (agentCache && Date.now() - agentCache.at < 60_000) return agentCache.info
  let info: AgentInfo | null = null
  try {
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), timeoutMs)
    const res = await fetch(`${AGENT_URL}/info`, { signal: ctl.signal })
    clearTimeout(timer)
    const json = res.ok ? await res.json() : null
    if (json?.agent === "jca-device-agent") info = { hostname: json.hostname, platform: json.platform, ips: json.ips || [], canRestart: !!json.canRestart }
  } catch { /* no agent on this device */ }
  agentCache = { at: Date.now(), info }
  return info
}

// Restarts the whole computer through the agent. true = the agent accepted (the computer restarts in a few seconds).
export async function agentRestart(key: string): Promise<boolean> {
  try {
    const res = await fetch(`${AGENT_URL}/restart`, { method: "POST", headers: { "X-Agent-Key": key } })
    const json = await res.json().catch(() => null)
    return res.ok && !!json?.ok
  } catch {
    return false
  }
}

// This device's own address: the agent's LAN IP when installed, otherwise what the browser's WebRTC reveals.
export async function getDeviceIp(): Promise<string | null> {
  const agent = await getAgentInfo()
  return agent?.ips?.[0] || (await getLocalIp())
}
