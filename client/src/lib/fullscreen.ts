// Puts the page in full screen. Browsers only allow it from a click / tap, so call it straight from the handler.
// Quietly does nothing where it is not supported (for example iPhone Safari) or was refused.
export function enterFullscreen() {
  try {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void }
    if (document.fullscreenElement) return
    if (el.requestFullscreen) {
      el.requestFullscreen().catch(() => {})
    } else if (el.webkitRequestFullscreen) {
      el.webkitRequestFullscreen()
    }
  } catch {
    // full screen is not available - the page works the same without it
  }
}
