import * as React from "react"

// Keeps the indicator on screen for at least `minMs`, so a very fast request still shows it.
export function useVisiblePending(isPending: boolean, minMs = 1500) {
  const [visible, setVisible] = React.useState(false)
  const startedAt = React.useRef(0)
  React.useEffect(() => {
    if (isPending) {
      startedAt.current = Date.now()
      setVisible(true)
      return
    }
    if (!visible) return
    const wait = Math.max(0, minMs - (Date.now() - startedAt.current))
    const t = setTimeout(() => setVisible(false), wait)
    return () => clearTimeout(t)
  }, [isPending, minMs, visible])
  return visible
}

// Green signal with a live seconds counter: "Processing… 1s", "2s", "3s" ...
export function ProcessingIndicator({ active, label = "Processing…" }: { active: boolean; label?: string }) {
  const [seconds, setSeconds] = React.useState(0)
  React.useEffect(() => {
    if (!active) { setSeconds(0); return }
    const start = Date.now()
    const t = setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 250)
    return () => clearInterval(t)
  }, [active])
  if (!active) return null
  return (
    <div className="flex items-center gap-2 text-sm font-medium text-success" role="status">
      <span className="relative flex size-3">
        <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-75" />
        <span className="relative inline-flex size-3 rounded-full bg-success" />
      </span>
      <span>{label} {seconds}s</span>
    </div>
  )
}
