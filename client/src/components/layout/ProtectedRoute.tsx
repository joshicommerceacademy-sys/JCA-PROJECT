import { Navigate, Outlet } from "react-router-dom"
import { useAdminAuth } from "@/context/AdminAuthContext"
import { useStudentAuth } from "@/context/StudentAuthContext"
import { useKeepAwake } from "@/hooks/useKeepAwake"
import { takeAfterLogoutPath } from "@/lib/afterLogout"

export function ProtectedAdminRoute() {
  const { admin } = useAdminAuth()
  if (!admin) return <Navigate to="/admin/login" replace />
  return <Outlet />
}

export function ProtectedStudentRoute() {
  const { student } = useStudentAuth()
  // Everything a signed-in candidate sees - the page after login, the instructions, the exam itself - keeps the
  // device awake (no dimming, no screen lock) until they sign out.
  useKeepAwake(!!student)
  if (!student) return <Navigate to={takeAfterLogoutPath() || "/student/login"} replace />
  return <Outlet />
}
