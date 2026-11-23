import * as React from "react"
import { ExamBrand } from "@/components/student/ExamBrand"

// The student's picked exam (name + logo) and roll number are kept in sessionStorage so every
// student page — from the first "Select Exam" screen to the last page — shows the same header.
const KEY = "jca_student_selection"
const EVENT = "jca-selection-changed"

export interface Selection {
  examId?: string
  examName?: string
  rollNumber?: string
  logoUrl?: string | null
}

export function readSelection(): Selection {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) || "{}")
  } catch {
    return {}
  }
}

export function saveSelection(patch: Selection) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ ...readSelection(), ...patch }))
    window.dispatchEvent(new Event(EVENT))
  } catch {
    // storage unavailable — header simply stays empty
  }
}

export function clearSelection() {
  try {
    sessionStorage.removeItem(KEY)
    window.dispatchEvent(new Event(EVENT))
  } catch {
    // ignore
  }
}

// Same header as the main exam page, on every student page: exam logo + exam name on the brand colour.
export function SelectionBanner({ examName, logoUrl }: Selection) {
  const [sel, setSel] = React.useState<Selection>(readSelection)
  React.useEffect(() => {
    const update = () => setSel(readSelection())
    window.addEventListener(EVENT, update)
    return () => window.removeEventListener(EVENT, update)
  }, [])
  const exam = examName || sel.examName
  if (!exam) return null
  return (
    <div className="sticky top-0 z-40 w-full">
      <ExamBrand name={exam} logoUrl={logoUrl || sel.logoUrl} />
    </div>
  )
}
