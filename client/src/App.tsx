import RegisteredExamDetail from "@/pages/admin/RegisteredExamDetail"
import ExamDetail from "@/pages/admin/ExamDetail"
import * as React from "react"
import { Routes, Route, Navigate } from "react-router-dom"
import { deliverPendingSubmit, deliverLocalAnswers } from "@/lib/pendingSubmit"
import { checkDeviceCommand } from "@/lib/deviceCommands"
import Home from "@/pages/Home"
import StudentLogin from "@/pages/student/StudentLogin"
import StudentLoginRoll from "@/pages/student/StudentLoginRoll"
import StudentLoginPassword from "@/pages/student/StudentLoginPassword"
import StudentInstructions from "@/pages/student/StudentInstructions"
import StudentExamSummary from "@/pages/student/StudentExamSummary"
import StudentExam from "@/pages/student/StudentExam"
import StudentResult from "@/pages/student/StudentResult"
import { AdminLayout } from "@/components/layout/AdminLayout"
import { ProtectedAdminRoute, ProtectedStudentRoute } from "@/components/layout/ProtectedRoute"
import { AppVersion } from "@/components/common/AppVersion"
import VerificationDeskExam from "@/pages/admin/VerificationDeskExam"

// Admin, desk and public pages load on demand, so the first page opens quickly.
const AdminLogin = React.lazy(() => import("@/pages/admin/AdminLogin"))
const Dashboard = React.lazy(() => import("@/pages/admin/Dashboard"))
const LiveExam = React.lazy(() => import("@/pages/admin/LiveExam"))
const StopExam = React.lazy(() => import("@/pages/admin/StopExam"))
const RestartExam = React.lazy(() => import("@/pages/admin/RestartExam"))
const Students = React.lazy(() => import("@/pages/admin/Students"))
const StudentRegistration = React.lazy(() => import("@/pages/student/StudentRegistration"))
const StudentRegistrationForm = React.lazy(() => import("@/pages/student/StudentRegistrationForm"))
const StudentFindTracking = React.lazy(() => import("@/pages/student/StudentFindTracking"))
const ResultExams = React.lazy(() => import("@/pages/student/ResultExams"))
const ResultView = React.lazy(() => import("@/pages/student/ResultView"))
const ResultCandidate = React.lazy(() => import("@/pages/student/ResultCandidate"))
const StudentLanguage = React.lazy(() => import("@/pages/student/StudentLanguage"))
const StudentTrack = React.lazy(() => import("@/pages/student/StudentTrack"))
const DeskLogin = React.lazy(() => import("@/pages/desk/DeskLogin"))
const DeskVerification = React.lazy(() => import("@/pages/desk/DeskVerification"))
const DeskBatch = React.lazy(() => import("@/pages/desk/DeskBatch"))
const DeskCandidates = React.lazy(() => import("@/pages/desk/DeskCandidates"))
const Centres = React.lazy(() => import("@/pages/admin/Centres"))
const Standards = React.lazy(() => import("@/pages/admin/Standards"))
const Exams = React.lazy(() => import("@/pages/admin/Exams"))
const ExamsHub = React.lazy(() => import("@/pages/admin/ExamsHub"))
const AttendanceCandidate = React.lazy(() => import("@/pages/admin/AttendanceCandidate"))
const Questions = React.lazy(() => import("@/pages/admin/Questions"))
const QuestionView = React.lazy(() => import("@/pages/admin/QuestionView"))
const QuestionImport = React.lazy(() => import("@/pages/admin/QuestionImport"))
const Results = React.lazy(() => import("@/pages/admin/Results"))
const Reports = React.lazy(() => import("@/pages/admin/Reports"))
const RegistrationExamCandidates = React.lazy(() => import("@/pages/admin/RegistrationExamCandidates"))
const ResultsEditList = React.lazy(() => import("@/pages/admin/ResultsEditList"))
const ResultAnswersEdit = React.lazy(() => import("@/pages/admin/ResultAnswersEdit"))
const HallTickets = React.lazy(() => import("@/pages/admin/HallTickets"))
const GenerateHallTickets = React.lazy(() => import("@/pages/admin/GenerateHallTickets"))
const Attendance = React.lazy(() => import("@/pages/admin/Attendance"))
const LiveMonitor = React.lazy(() => import("@/pages/admin/LiveMonitor"))
const LiveMonitorCandidate = React.lazy(() => import("@/pages/admin/LiveMonitorCandidate"))
const Analytics = React.lazy(() => import("@/pages/admin/Analytics"))
const Reappear = React.lazy(() => import("@/pages/admin/Reappear"))
const Settings = React.lazy(() => import("@/pages/admin/Settings"))

function App() {
  // A finished exam that could not be sent (no internet) is retried in the background on every
  // page of the app, so the result still reaches the admin once the computer is online again.
  React.useEffect(() => {
    const run = () => { deliverPendingSubmit(); deliverLocalAnswers() }
    run()
    const id = setInterval(run, 10000)
    window.addEventListener("online", run)
    // Admin commands for this device (Restart Exam / Restart Device) arrive through a 5-second heartbeat.
    const beat = setInterval(() => { checkDeviceCommand() }, 5000)
    return () => { clearInterval(id); clearInterval(beat); window.removeEventListener("online", run) }
  }, [])
  return (
    <>
    <React.Suspense fallback={<div className="flex min-h-svh items-center justify-center text-sm text-muted-foreground">Loading...</div>}>
    <Routes>
      <Route path="/" element={<Home />} />

      <Route path="/admin/login" element={<AdminLogin />} />
      <Route element={<ProtectedAdminRoute />}>
        <Route path="/admin/live-exam/:examId/stop" element={<StopExam />} />
        <Route element={<AdminLayout />}>
          <Route path="/admin/dashboard" element={<Dashboard />} />
          <Route path="/admin/live-exam/:examId" element={<LiveExam />} />
          <Route path="/admin/students" element={<Students />} />
          <Route path="/admin/reports/verification-desk/:examId" element={<VerificationDeskExam />} />
                    <Route path="/admin/centres" element={<Centres />} />
          <Route path="/admin/standards" element={<Standards />} />
          <Route path="/admin/exams" element={<ExamsHub />} />
          <Route path="/admin/exams/registered" element={<Exams view="registered" />} />
          <Route path="/admin/exams/registered/:id" element={<RegisteredExamDetail />} />
          <Route path="/admin/exams/schedule" element={<Exams view="schedule" />} />
          <Route path="/admin/exams/schedule/:id" element={<ExamDetail />} />
          <Route path="/admin/questions" element={<Questions />} />
          <Route path="/admin/questions/:id/view" element={<QuestionView />} />
          <Route path="/admin/questions/:id/import" element={<QuestionImport />} />
          <Route path="/admin/reports" element={<Reports />} />
          <Route path="/admin/reports/registrations/:registeredExamId" element={<RegistrationExamCandidates />} />
          <Route path="/admin/results" element={<Results />} />
          <Route path="/admin/results/edit" element={<ResultsEditList />} />
          <Route path="/admin/results/edit/:attemptId" element={<ResultAnswersEdit />} />
          <Route path="/admin/hall-tickets" element={<HallTickets />} />
          <Route path="/admin/generate-hall-tickets" element={<GenerateHallTickets />} />
          <Route path="/admin/attendance" element={<Attendance />} />
          <Route path="/admin/attendance/:studentId" element={<AttendanceCandidate />} />
          <Route path="/admin/live-monitor" element={<LiveMonitor />} />
          <Route path="/admin/live-monitor/:studentId" element={<LiveMonitorCandidate />} />
          <Route path="/admin/restart-exam" element={<RestartExam />} />
          <Route path="/admin/analytics" element={<Analytics />} />
          <Route path="/admin/reappear" element={<Reappear />} />
          <Route path="/admin/settings" element={<Settings />} />
        </Route>
      </Route>

      <Route path="/student/register" element={<StudentRegistration />} />
      <Route path="/student/register/:examId" element={<StudentRegistrationForm />} />
      <Route path="/student/find-tracking" element={<StudentFindTracking />} />
      <Route path="/results" element={<ResultExams />} />
      <Route path="/results/:examId" element={<ResultView />} />
      <Route path="/results/:examId/candidate" element={<ResultCandidate />} />
      <Route path="/student/track" element={<StudentTrack />} />
      <Route path="/student/track/:applicationId" element={<StudentTrack />} />
      <Route path="/student/registered" element={<Navigate to="/student/track" replace />} />
      <Route path="/desk/login" element={<DeskLogin />} />
      <Route path="/desk/batch" element={<DeskBatch />} />
      <Route path="/desk" element={<DeskVerification />} />
      <Route path="/desk/candidates" element={<DeskCandidates />} />
      <Route path="/student/login" element={<StudentLogin />} />
      <Route path="/student/login/roll" element={<StudentLoginRoll />} />
      <Route path="/student/login/password" element={<StudentLoginPassword />} />
      <Route element={<ProtectedStudentRoute />}>
        <Route path="/student/instructions" element={<StudentInstructions />} />
        <Route path="/student/language" element={<StudentLanguage />} />
        <Route path="/student/exam-summary" element={<StudentExamSummary />} />
        <Route path="/student/exam" element={<StudentExam />} />
        <Route path="/student/result" element={<StudentResult />} />
      </Route>
    </Routes>
    </React.Suspense>
    <AppVersion />
    </>
  )
}

export default App
