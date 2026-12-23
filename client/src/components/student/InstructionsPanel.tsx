import * as React from "react"
import { CheckCircle2 } from "lucide-react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { buildInstructions, type InstructionLang, type InstructionOptions } from "@/lib/instructions"

// The exam instructions in English, with a small language box at the top right. Choosing हिंदी or मराठी adds that
// language's instructions below the English ones (at the very end); changing the choice replaces it. English alone is the default.
export function InstructionsPanel({ options, title }: { options: InstructionOptions; title: React.ReactNode }) {
  const [lang, setLang] = React.useState<InstructionLang>("en")
  const list = (items: string[], language?: string) => (
    <ul className="flex flex-col gap-2" lang={language}>
      {items.map((text, i) => (
        <li key={i} className="flex gap-2 text-sm text-muted-foreground">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
          {text}
        </li>
      ))}
    </ul>
  )
  return (
    <>
      <div className="flex items-center justify-between gap-3 pr-8">
        {title}
        <Select value={lang} onValueChange={(v) => setLang(v as InstructionLang)}>
          <SelectTrigger className="h-8 w-28 shrink-0 px-2 text-sm" aria-label="Language"><SelectValue /></SelectTrigger>
          <SelectContent align="end">
            <SelectItem value="en">English</SelectItem>
            <SelectItem value="hi">हिंदी</SelectItem>
            <SelectItem value="mr">मराठी</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {list(buildInstructions(options))}
      {lang !== "en" && (
        <>
          <hr className="border-border" />
          {list(buildInstructions(options, lang), lang)}
        </>
      )}
    </>
  )
}
