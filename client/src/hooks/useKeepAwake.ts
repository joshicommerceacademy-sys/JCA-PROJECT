import * as React from "react"

// Keeps the screen on (no dimming after ~30 s, no lock after ~1 minute) while a candidate is signed in: on the page shown
// after login and during the whole exam. Two layers:
//   1. the Screen Wake Lock API (Chrome, Edge, Safari 16.4+, Firefox 126+) - re-requested whenever the browser drops it
//      (tab hidden, battery saver) and on the first touch / click, which some browsers require;
//   2. a hidden, looping, silent 1-second video, which keeps the screen awake on browsers without the Wake Lock API
//      (the same trick NoSleep.js uses). It starts on the first touch / click, because browsers only allow video playback
//      after the person has interacted with the page.
// Needs HTTPS (the live site has it). A browser or an operating-system power policy that forbids it simply leaves
// things as they were: it can never break the page.
const WEBM = "data:video/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAHiEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggHM7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiECPQAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYidZMKfnKmpRZyBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhDuaygDgibCBELqBEJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDBzc9ZjwItjxYidZMKfnKmpRWfIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDEuMDAwMDAwMDAwAB9DtnWo54EAo6OBAACAEAIAnQEqEAAQAABHCIWFiJmEiAICAAwNYAD+/6tQgBxTu2uRu4+zgQC3iveBAfGCAZ/wgQM="
const MP4 = "data:video/mp4;base64,AAAAIGZ0eXBpc29tAAACAGlzb21pc28yYXZjMW1wNDEAAAMTbW9vdgAAAGxtdmhkAAAAAAAAAAAAAAAAAAAD6AAAA+gAAQAAAQAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAgAAAj10cmFrAAAAXHRraGQAAAADAAAAAAAAAAAAAAABAAAAAAAAA+gAAAAAAAAAAAAAAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAABAAAAAABAAAAAQAAAAAAAkZWR0cwAAABxlbHN0AAAAAAAAAAEAAAPoAAAAAAABAAAAAAG1bWRpYQAAACBtZGhkAAAAAAAAAAAAAAAAAABAAAAAQABVxAAAAAAALWhkbHIAAAAAAAAAAHZpZGUAAAAAAAAAAAAAAABWaWRlb0hhbmRsZXIAAAABYG1pbmYAAAAUdm1oZAAAAAEAAAAAAAAAAAAAACRkaW5mAAAAHGRyZWYAAAAAAAAAAQAAAAx1cmwgAAAAAQAAASBzdGJsAAAAvHN0c2QAAAAAAAAAAQAAAKxhdmMxAAAAAAAAAAEAAAAAAAAAAAAAAAAAAAAAABAAEABIAAAASAAAAAAAAAABFUxhdmM2MC4zMS4xMDIgbGlieDI2NAAAAAAAAAAAAAAAGP//AAAAMmF2Y0MBZAAK/+EAF2dkAAqs2V7ARAAAAwAEAAADAAg8SJZYAQAEaO+8sP34+AAAAAAQcGFzcAAAAAEAAAABAAAAFGJ0cnQAAAAAAAAWiAAAFogAAAAYc3R0cwAAAAAAAAABAAAAAQAAQAAAAAAcc3RzYwAAAAAAAAABAAAAAQAAAAEAAAABAAAAFHN0c3oAAAAAAAAC0QAAAAEAAAAUc3RjbwAAAAAAAAABAAADQwAAAGJ1ZHRhAAAAWm1ldGEAAAAAAAAAIWhkbHIAAAAAAAAAAG1kaXJhcHBsAAAAAAAAAAAAAAAALWlsc3QAAAAlqXRvbwAAAB1kYXRhAAAAAQAAAABMYXZmNjAuMTYuMTAwAAAACGZyZWUAAALZbWRhdAAAArcGBf//s9xF6b3m2Ui3lizYINkj7u94MjY0IC0gY29yZSAxNjQgcjMxMDggMzFlMTlmOSAtIEguMjY0L01QRUctNCBBVkMgY29kZWMgLSBDb3B5bGVmdCAyMDAzLTIwMjMgLSBodHRwOi8vd3d3LnZpZGVvbGFuLm9yZy94MjY0Lmh0bWwgLSBvcHRpb25zOiBjYWJhYz0xIHJlZj0xIGRlYmxvY2s9MTowOjAgYW5hbHlzZT0weDM6MHgzIG1lPWhleCBzdWJtZT0yIHBzeT0xIHBzeV9yZD0xLjAwOjAuMDAgbWl4ZWRfcmVmPTAgbWVfcmFuZ2U9MTYgY2hyb21hX21lPTEgdHJlbGxpcz0wIDh4OGRjdD0xIGNxbT0wIGRlYWR6b25lPTIxLDExIGZhc3RfcHNraXA9MSBjaHJvbWFfcXBfb2Zmc2V0PTAgdGhyZWFkcz0xIGxvb2thaGVhZF90aHJlYWRzPTEgc2xpY2VkX3RocmVhZHM9MCBucj0wIGRlY2ltYXRlPTEgaW50ZXJsYWNlZD0wIGJsdXJheV9jb21wYXQ9MCBzdGl0Y2hhYmxlPTEgY29uc3RyYWluZWRfaW50cmE9MCBiZnJhbWVzPTMgYl9weXJhbWlkPTIgYl9hZGFwdD0xIGJfYmlhcz0wIGRpcmVjdD0xIHdlaWdodGI9MSBvcGVuX2dvcD0wIHdlaWdodHA9MSBrZXlpbnQ9MjUwIGtleWludF9taW49MSBzY2VuZWN1dD00MCBpbnRyYV9yZWZyZXNoPTAgcmNfbG9va2FoZWFkPTEwIHJjPWNyZiBtYnRyZWU9MSBjcmY9MjMuMCBxY29tcD0wLjYwIHFwbWluPTAgcXBtYXg9NjkgcXBzdGVwPTQgaXBfcmF0aW89MS40MCBhcT0xOjEuMDAAgAAAABJliIQAGP/q/8JVP72zdFxF//E="

export function useKeepAwake(enabled: boolean) {
  React.useEffect(() => {
    if (!enabled) return
    let cancelled = false
    let lock: WakeLockSentinel | null = null
    let video: HTMLVideoElement | null = null

    async function acquireLock() {
      try {
        if (cancelled || lock || document.visibilityState !== "visible" || !("wakeLock" in navigator)) return
        const sentinel = await navigator.wakeLock.request("screen")
        if (cancelled) { sentinel.release().catch(() => {}); return }
        lock = sentinel
        sentinel.addEventListener("release", () => { if (lock === sentinel) lock = null })
      } catch {
        // refused right now (battery saver, not allowed) - retried on the next interaction / when the tab is shown again
      }
    }

    function startVideo() {
      try {
        if (cancelled || lock) return // the Wake Lock API is already doing the job
        if (!video) {
          video = document.createElement("video")
          video.setAttribute("playsinline", "")
          video.setAttribute("muted", "")
          video.muted = true
          video.loop = true
          video.setAttribute("title", "")
          video.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;opacity:0.01;pointer-events:none"
          const webm = document.createElement("source")
          webm.src = WEBM
          webm.type = "video/webm"
          const mp4 = document.createElement("source")
          mp4.src = MP4
          mp4.type = "video/mp4"
          video.append(webm, mp4)
          document.body.appendChild(video)
        }
        video.play().catch(() => { /* needs a user gesture first - tried again on the next one */ })
      } catch {
        // ignore
      }
    }

    function onInteract() {
      acquireLock().then(() => { if (!lock) startVideo() })
    }
    function onVisible() {
      if (document.visibilityState === "visible") onInteract()
    }

    onInteract()
    document.addEventListener("visibilitychange", onVisible)
    for (const type of ["pointerdown", "keydown", "touchstart"]) window.addEventListener(type, onInteract, { passive: true })
    // Some browsers silently drop the lock (e.g. when the device switches power mode): check again now and then.
    const timer = setInterval(() => { if (!lock) onInteract() }, 20000)

    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
      for (const type of ["pointerdown", "keydown", "touchstart"]) window.removeEventListener(type, onInteract)
      lock?.release().catch(() => {})
      lock = null
      if (video) { video.pause(); video.remove(); video = null }
    }
  }, [enabled])
}
