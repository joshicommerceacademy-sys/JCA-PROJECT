import * as React from "react"
import { Calculator, X } from "lucide-react"

type Op = "+" | "-" | "*" | "/"
const OP_LABEL: Record<Op, string> = { "+": "+", "-": "−", "*": "×", "/": "÷" }

function tidy(value: number): string {
  if (!Number.isFinite(value)) return "Error"
  const text = String(Number(value.toPrecision(12)))
  return text.length > 16 ? Number(value.toPrecision(8)).toString() : text
}

function compute(a: number, op: Op, b: number): number {
  if (op === "+") return a + b
  if (op === "-") return a - b
  if (op === "*") return a * b
  return b === 0 ? NaN : a / b
}

// The exam-page calculator (only when the exam has it switched on in Exam Schedule): + − × ÷, %, √, ±, backspace and
// memory keys. Press the buttons or type on the keyboard while the calculator is open.
export default function ExamCalculator() {
  const [open, setOpen] = React.useState(false)
  const [display, setDisplay] = React.useState("0")
  const [acc, setAcc] = React.useState<number | null>(null)
  const [op, setOp] = React.useState<Op | null>(null)
  const [fresh, setFresh] = React.useState(true)
  const [memory, setMemory] = React.useState(0)
  const panelRef = React.useRef<HTMLDivElement>(null)

  const current = () => (display === "Error" ? 0 : Number(display))

  function clearAll() { setDisplay("0"); setAcc(null); setOp(null); setFresh(true) }

  function digit(d: string) {
    if (display === "Error" || fresh) {
      setDisplay(d === "." ? "0." : d)
      setFresh(false)
      return
    }
    if (d === "." && display.includes(".")) return
    if (display.replace("-", "").replace(".", "").length >= 14) return
    setDisplay(display === "0" && d !== "." ? d : display + d)
  }

  function operator(next: Op) {
    if (display === "Error") return
    if (acc !== null && op && !fresh) {
      const result = compute(acc, op, current())
      setAcc(Number.isFinite(result) ? result : null)
      setDisplay(tidy(result))
      if (!Number.isFinite(result)) { setOp(null); setFresh(true); return }
    } else {
      setAcc(current())
    }
    setOp(next)
    setFresh(true)
  }

  function equals() {
    if (display === "Error" || acc === null || !op) return
    const result = compute(acc, op, current())
    setDisplay(tidy(result))
    setAcc(null)
    setOp(null)
    setFresh(true)
  }

  function percent() {
    if (display === "Error") return
    const value = current()
    const result = acc !== null && op && (op === "+" || op === "-") ? (acc * value) / 100 : value / 100
    setDisplay(tidy(result))
    setFresh(false)
  }

  function squareRoot() {
    if (display === "Error") return
    const value = current()
    setDisplay(value < 0 ? "Error" : tidy(Math.sqrt(value)))
    setFresh(true)
  }

  function negate() {
    if (display === "Error" || display === "0") return
    setDisplay(display.startsWith("-") ? display.slice(1) : "-" + display)
  }

  function backspace() {
    if (display === "Error" || fresh) return
    const next = display.length > 1 && !(display.length === 2 && display.startsWith("-")) ? display.slice(0, -1) : "0"
    setDisplay(next)
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    const key = event.key
    let handled = true
    if (/^[0-9]$/.test(key) || key === ".") digit(key)
    else if (key === "+" || key === "-" || key === "*" || key === "/") operator(key)
    else if (key === "Enter" || key === "=") equals()
    else if (key === "Backspace") backspace()
    else if (key === "%") percent()
    else if (key === "Escape") setOpen(false)
    else if (key.toLowerCase() === "c") clearAll()
    else handled = false
    if (handled) { event.preventDefault(); event.stopPropagation() }
  }

  React.useEffect(() => { if (open) panelRef.current?.focus() }, [open])

  const keys: { label: string; onClick: () => void; tone?: "op" | "eq" | "fn" }[] = [
    { label: "MC", onClick: () => setMemory(0), tone: "fn" },
    { label: "MR", onClick: () => { setDisplay(tidy(memory)); setFresh(true) }, tone: "fn" },
    { label: "M−", onClick: () => setMemory(memory - current()), tone: "fn" },
    { label: "M+", onClick: () => setMemory(memory + current()), tone: "fn" },
    { label: "C", onClick: clearAll, tone: "fn" },
    { label: "⌫", onClick: backspace, tone: "fn" },
    { label: "%", onClick: percent, tone: "fn" },
    { label: "√", onClick: squareRoot, tone: "fn" },
    { label: "7", onClick: () => digit("7") }, { label: "8", onClick: () => digit("8") }, { label: "9", onClick: () => digit("9") },
    { label: "÷", onClick: () => operator("/"), tone: "op" },
    { label: "4", onClick: () => digit("4") }, { label: "5", onClick: () => digit("5") }, { label: "6", onClick: () => digit("6") },
    { label: "×", onClick: () => operator("*"), tone: "op" },
    { label: "1", onClick: () => digit("1") }, { label: "2", onClick: () => digit("2") }, { label: "3", onClick: () => digit("3") },
    { label: "−", onClick: () => operator("-"), tone: "op" },
    { label: "±", onClick: negate, tone: "fn" }, { label: "0", onClick: () => digit("0") }, { label: ".", onClick: () => digit(".") },
    { label: "+", onClick: () => operator("+"), tone: "op" },
    { label: "=", onClick: equals, tone: "eq" },
  ]

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        className="fixed bottom-2 left-2 z-40 flex items-center gap-2 rounded-full border bg-background px-3 py-2 text-sm font-medium shadow-md hover:bg-muted"
        aria-label="Calculator"
      >
        <Calculator className="size-4" /> <span className="hidden sm:inline">Calculator</span>
      </button>

      {open && (
        <div
          ref={panelRef}
          tabIndex={-1}
          onKeyDown={onKeyDown}
          className="fixed bottom-14 left-2 z-50 w-64 rounded-xl border bg-background p-3 shadow-xl outline-none"
        >
          <div className="mb-2 flex items-center justify-between">
            <button type="button" onClick={() => setOpen(false)} className="rounded p-1 hover:bg-muted" aria-label="Close calculator"><X className="size-4" /></button>
          </div>
          <div className="mb-2 rounded-md bg-muted px-3 py-2 text-right">
            <div className="h-4 text-xs text-muted-foreground">
              {acc !== null && op ? `${tidy(acc)} ${OP_LABEL[op]}` : memory !== 0 ? "M" : ""}
            </div>
            <div className="overflow-hidden font-mono text-2xl font-semibold" data-testid="calc-display">{display}</div>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {keys.map((k) => (
              <button
                key={k.label}
                type="button"
                onClick={k.onClick}
                className={
                  "h-10 rounded-md border text-base font-medium active:scale-95 " + (k.tone === "eq" ? "col-span-4 " : "") +
                  (k.tone === "eq" ? "bg-primary text-primary-foreground hover:opacity-90"
                    : k.tone === "op" ? "bg-primary/10 text-primary hover:bg-primary/20"
                    : k.tone === "fn" ? "bg-muted text-sm hover:bg-muted/70"
                    : "bg-background hover:bg-muted")
                }
              >
                {k.label}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
