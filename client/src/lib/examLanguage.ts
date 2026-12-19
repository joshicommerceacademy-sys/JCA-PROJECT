// The language a candidate chose on the language page, kept for this browser tab only.
const KEY = "exam-language"

export function getChosenLanguage(): string | null {
  try {
    return sessionStorage.getItem(KEY)
  } catch {
    return null
  }
}

export function setChosenLanguage(language: string) {
  try {
    sessionStorage.setItem(KEY, language)
  } catch {
    /* storage blocked: the language is still sent with the attempt start, below */
  }
}

export function clearChosenLanguage() {
  try {
    sessionStorage.removeItem(KEY)
  } catch {
    /* ignore */
  }
}
