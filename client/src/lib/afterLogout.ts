// Where a candidate goes right after signing out. The protected student route sends everybody who is not signed in to the
// Select Exam page; after the Thank You page the candidate must land on Roll Number Selection instead, so that route asks
// for this path. It is only remembered for a moment (React may render more than once, so reading does not clear it).
let path: string | null = null
export function setAfterLogoutPath(p: string) {
  path = p
  setTimeout(() => { path = null }, 2000)
}
export const takeAfterLogoutPath = () => path
