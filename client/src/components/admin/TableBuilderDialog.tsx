import * as React from "react"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

const MAX_ROWS = 20
const MAX_COLS = 8

const clean = (value: string) => value.replace(/\|/g, "/").replace(/\s+/g, " ").trim()

// Insert table: pick the number of rows and columns, fill the cells and Insert. The table is written into the
// question text (see QuestionText) and shown as a real table on the exam page.
export default function TableBuilderDialog({
  open, onOpenChange, onInsert,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onInsert: (markdown: string) => void
}) {
  const [rows, setRows] = React.useState(3)
  const [cols, setCols] = React.useState(3)
  const [header, setHeader] = React.useState(true)
  const [cells, setCells] = React.useState<string[][]>([])

  React.useEffect(() => {
    if (open) { setRows(3); setCols(3); setHeader(true); setCells([]) }
  }, [open])

  const cell = (r: number, c: number) => cells[r]?.[c] ?? ""
  const setCell = (r: number, c: number, value: string) => {
    setCells((prev) => {
      const next = prev.map((row) => row.slice())
      while (next.length <= r) next.push([])
      while (next[r].length <= c) next[r].push("")
      next[r][c] = value
      return next
    })
  }
  const clamp = (value: string, max: number) => Math.min(max, Math.max(1, Number(value) || 1))

  function insert() {
    const lines: string[] = []
    for (let r = 0; r < rows; r += 1) {
      const values: string[] = []
      for (let c = 0; c < cols; c += 1) values.push(clean(cell(r, c)) || " ")
      lines.push(`| ${values.join(" | ")} |`)
      if (r === 0 && header) lines.push(`| ${values.map(() => "---").join(" | ")} |`)
    }
    onInsert(lines.join("\n"))
    onOpenChange(false)
  }

  const grid = Array.from({ length: rows }, (_, r) => r)
  const columns = Array.from({ length: cols }, (_, c) => c)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Insert table</DialogTitle>
          <DialogDescription>Choose the size, type into the cells and press Insert.</DialogDescription>
        </DialogHeader>
        <div className="flex flex-wrap items-end gap-4">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tb-rows">Rows (1-{MAX_ROWS})</Label>
            <Input id="tb-rows" type="number" min={1} max={MAX_ROWS} className="w-24" value={rows} onChange={(e) => setRows(clamp(e.target.value, MAX_ROWS))} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tb-cols">Columns (1-{MAX_COLS})</Label>
            <Input id="tb-cols" type="number" min={1} max={MAX_COLS} className="w-24" value={cols} onChange={(e) => setCols(clamp(e.target.value, MAX_COLS))} />
          </div>
          <label className="flex items-center gap-2 pb-2 text-sm">
            <Checkbox checked={header} onCheckedChange={(c) => setHeader(c === true)} /> First row is the heading
          </label>
        </div>
        <div className="max-h-[50vh] overflow-auto rounded-md border p-2">
          <table className="border-collapse">
            <tbody>
              {grid.map((r) => (
                <tr key={r}>
                  {columns.map((c) => (
                    <td key={c} className="p-1">
                      <Input
                        className={header && r === 0 ? "min-w-28 font-semibold" : "min-w-28"}
                        value={cell(r, c)}
                        onChange={(e) => setCell(r, c, e.target.value)}
                        placeholder={header && r === 0 ? `Heading ${c + 1}` : ""}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" onClick={insert}>Insert</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
