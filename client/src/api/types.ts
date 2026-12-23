export interface CentreLab {
  id: number
  name: string
  capacity: number
  seats?: string[]
}

export interface Centre {
  id: number
  total_capacity?: number
  labs?: CentreLab[]
  name: string
  code: string
  address: string
  city: string | null
  status: "active" | "inactive"
  created_at: string
}

export interface Standard {
  id: number
  name: string
  code: string
  description: string
  status: "active" | "inactive"
}

export interface Exam {
  id: number
  // Multiple Language switch: candidates choose the paper language after the exam password.
  multi_language_enabled?: boolean
  name: string
  standard_id: number
  standard_name: string
  centre_id: number
  centre_name: string
  exam_date: string
  start_time: string
  duration_minutes: number
  question_count: number
  question_count_actual: number
  candidate_count: number
  login_window_minutes: number
  grace_period_minutes: number
  show_provisional_result: boolean
  compensate_late_login: boolean
  passing_percentage: string
  // Pass mark in marks (any number); empty = the passing percentage is used
  passing_marks?: string | null
  calculator_allowed?: boolean
  status: "upcoming" | "ongoing" | "completed" | "cancelled"
  notes: string | null
  started_at: string | null
  access_password: string | null
  stop_password?: string | null
  stopped_at?: string | null
  negative_marking: boolean
  /** Candidates can look their result up on the public Results page. */
  result_enabled?: boolean
  password_mode?: "dob" | "system" | "roll" | "own"
  roll_number_source?: "auto" | "registration" | "entered"
  own_password?: string | null
  /** ...and download the PDF with all questions and their answers. */
  result_pdf_enabled?: boolean
  submit_button_after_minutes?: number
  seat_number_required: boolean
  show_photo_signature?: boolean
  logo_url: string | null
  desk_user_id?: string
  desk_logins?: { userId: string; centreId: number | null; centreName: string | null; centreCode: string | null }[]
  desk_centre?: { id: number; name: string; code: string } | null
  registered_exam_id?: number | null

  pulled_count?: number
  slots?: { id: number; exam_date: string; start_time: string; desk_state?: "not_open" | "open" | "closed"; desk_opens_at?: string | null; desk_closes_at?: string | null }[]
  verification_open_minutes?: number | null
  live_photo_capture?: boolean
  verification_close_minutes?: number | null
  desk_closed?: boolean
}

export interface RegisteredExam {
  id: number
  name: string
  student_count: number
  scheduled_exam_id: number | null
  // Optional fields on this exam's registration form
  registration_number_required: boolean
  roll_number_field: boolean
  photo_field: boolean
  signature_field: boolean
  gender_field: boolean
  address_field: boolean
  created_at: string
}

// Reports > Registration: one candidate of the permanent register
export interface RegistrationRecord {
  id: number
  registration_number: string
  full_name: string
  email: string
  phone: string
  dob: string | null
  number_issued_by: "system" | "typed"
  email_sent_at: string | null
  email_error: string | null
  created_at: string
  applications: { studentId: number; registeredExamId: number | null; examName: string | null; applicationId: string | null; status: string; appliedAt: string }[]
}

export interface Student {
  disallow_reason?: string | null
  // The candidate's exam login password once the hall ticket exists (admin screens only).
  exam_password?: string | null
  registration_number?: string | null
  entered_roll_number?: string | null
  seat_number?: string | null
  seat_lab_name?: string | null
  has_reappear?: boolean
  marked_absent?: boolean
  application_id?: string | null
  registered_exam_id?: number | null
  registered_exam_name?: string | null
  id: number
  roll_number: string | null
  student_code: string | null
  full_name: string
  email: string
  phone: string
  dob: string
  gender: string | null
  address: string | null
  centre_id: number
  centre_name: string
  standard_id: number | null
  standard_name: string | null
  exam_id: number | null
  exam_name: string | null
  photo_url: string | null
  signature_url: string | null
  status: "pending" | "allowed"
  checked_in_at: string | null
  exam_access_allowed: boolean
  exam_access_allowed_at: string | null
  login_at: string | null
  created_at: string
}

export interface QuestionBank {
  id: number
  name: string
  standard_id: number
  standard_name: string
  subject: string | null
  language?: string
  description: string | null
  status: "draft" | "published"
  question_count: number
}

export interface Question {
  id: number
  bank_id: number
  bank_name: string
  subject: string | null
  standard_name: string
  question_text: string
  option_a: string
  option_b: string
  option_c: string
  option_d: string
  correct_answer: "A" | "B" | "C" | "D"
  marks: number
  difficulty: "easy" | "medium" | "hard"
  status: "draft" | "published"
  explanation: string | null
}

export interface SubjectBreakdown {
  label: string
  correctCount: number
  wrongCount: number
  unansweredCount: number
  marksObtained: number
  totalMarks: number
  percentage: number
}

export interface ExamResult {
  exam_date?: string
  start_time?: string
  id: number
  student_id: number
  exam_id: number
  roll_number: string
  student_name: string
  centre_name: string
  standard_name: string
  exam_name: string
  total_questions: number
  correct_count: number
  wrong_count: number
  unanswered_count: number
  marks_obtained: string
  total_marks: string
  percentage: string
  result_status: "passed" | "failed"
  submitted_at: string
  started_at: string
  submit_reason: string
  result_sent_at: string | null
  subjects?: SubjectBreakdown[]
}

export interface ResultEditQuestion {
  id: number
  number: number
  question_text: string
  option_a: string
  option_b: string
  option_c: string
  option_d: string
  correct_answer: "A" | "B" | "C" | "D"
  marks: number
  selected_option: "A" | "B" | "C" | "D" | null
}

export interface ResultEditData {
  result: ExamResult
  questions: ResultEditQuestion[]
}

export interface AttendanceDetails {
  id: number
  full_name: string
  roll_number: string | null
  exam_name: string | null
  exam_date: string | null
  start_time: string | null
  access_at: string | null
  roll_selected_at: string | null
  login_at: string | null
  started_at: string | null
  submitted_at: string | null
  submit_reason: string | null
  attempt_status: "in_progress" | "submitted" | null
  marked_absent: boolean
  last_activity: string | null
  ip_address: string | null
  seat_number: string | null
  device_info: string | null
  local_ip: string | null
  ends_at: string | null
  internet_on: boolean | null
  mouse_active: boolean | null
  answered_count: number
  total_questions: number | null
  suspicious: { id: number; event_type: "suspicious_warning" | "suspicious_flagged"; detail: string | null; occurred_at: string }[]
  reappears: { id: number; reason: string | null; remaining_minutes: number | null; remaining_seconds?: number | null; created_at: string; completed_at: string | null }[]
}

export interface GmailStatus {
  configured: boolean
  // true = Google accepted the saved permission just now; false = refused; null = could not be checked right now
  verified?: boolean | null
  verifyError?: string | null
  missing: string[]
  sender: string | null
  redirectUri: string | null
  tokenSource: "saved" | "environment" | null
  connectedAt: string | null
  needsReconnect: boolean
  lastError: string | null
  lastErrorAt: string | null
}

export interface AdminNotification {
  id: number
  type: "registration" | "exam" | "suspicious" | "email"
  title: string
  message: string | null
  student_id: number | null
  exam_id: number | null
  student_name: string | null
  roll_number: string | null
  read_at: string | null
  created_at: string
}

export interface HallTicket {
  id: number
  student_id: number
  exam_id: number
  hall_ticket_number: string
  roll_number: string
  student_name: string
  email: string
  photo_url: string | null
  standard_name: string
  exam_name: string
  exam_date: string
  start_time: string
  duration_minutes: number
  centre_name: string
  venue: string
  seat_number: string | null
  status: "generated" | "revoked"
  email_sent_at: string | null
}

export interface DashboardStats {
  totalStudents: number
  allowedStudents: number
  pendingStudents: number
  totalQuestions: number
  totalExams: number
  totalResults: number
  averagePercentage: string
  recentStudents: { id: number; roll_number: string; full_name: string; status: string; created_at: string }[]
  upcomingExams: { id: number; name: string; exam_date: string; start_time: string; status: string }[]
}

export interface AttendanceRow {
  id: number
  roll_number: string
  full_name: string
  gender: string | null
  centre_name: string | null
  standard_name: string | null
  checked_in_at?: string | null
  access_at?: string | null
  seat_number?: string | null
  lab_name?: string | null
  absent?: boolean
  remarks?: string
  action?: string | null
  login_at?: string | null
  /** When the candidate selected + submitted this roll number on the login page. */
  roll_selected_at?: string | null
  can_reenable?: boolean
  started_at: string | null
  submitted_at: string | null
  attempt_status: "in_progress" | "submitted" | null
  ip_address?: string | null
}

export interface MonitorCandidate {
  id: number
  roll_number: string
  full_name: string
  gender: string | null
  centre_name: string | null
  standard_name: string | null
  checked_in_at: string
  started_at: string | null
  ends_at: string | null
  attempt_status: "in_progress" | "submitted" | null
  submitted_at: string | null
  submit_reason: "manual" | "timeout" | "tab_switch" | "devtools" | "fullscreen_exit" | null
  answered_count: number
  ip_address: string | null
  seat_number?: string | null
  last_activity_at?: string | null
  // Live Monitor: device reported in the last 20 s / mouse-keyboard-touch used in the last 15 s
  internet_on?: boolean | null
  mouse_active?: boolean | null
  has_reappear?: boolean
  reappear_minutes?: number | null
  force_stopped_at?: string | null
  frozen_minutes?: number | null
  frozen_seconds?: number | null
  reappear_seconds?: number | null
  paused_seconds?: number | null
  interruption_count?: number | null
  attempt_last_seen_at?: string | null
  // The candidate's own paper: the language they chose and how many questions THEY have
  attempt_language?: string | null
  question_total?: number | null
}

export interface MonitorData {
  exam: {
    id: number
    name: string
    examDate: string
    startTime: string
    durationMinutes: number
    // Questions ONE candidate gets (a Multiple Language exam: the size of one language's paper, not all languages added up)
    questionCount: number
    questionCountByLanguage?: { language: string; count: number }[]
    multiLanguage?: boolean
    examLanguages?: string[]
    status: string
    startedAt?: string | null
    stoppedAt?: string | null
    firstCandidateStartedAt?: string | null
    questionsPulledAt?: string | null
    questionsPullStartedAt?: string | null
    questionsPullCompletedAt?: string | null
    questionsPullDurationMs?: number
    questionsUsedTotal?: number
    resultsPulledAt?: string | null
    resultsPullStartedAt?: string | null
    resultsPullCompletedAt?: string | null
    resultsPullDurationMs?: number
    inProgressCount?: number
  }
  questionBanks?: { label: string; bank_name: string; used: number; given?: number; language?: string }[]
  candidates: MonitorCandidate[]
  centres?: { name: string; code: string; city: string | null; address: string | null; capacity: number }[]
}

export interface SeatingSummary {
  exam: { id: number; name: string }
  labs: { id: number; lab_name: string; capacity: number; centre_id: number; centre_name: string; centre_code: string }[]
  candidates: { ticket_id: number; seat_number: string | null; student_id: number; roll_number: string; full_name: string; centre_name: string | null }[]
  totalCapacity: number
  totalCandidates: number
  assignedCount: number
  fitsCapacity: boolean
  verified: boolean
}

export interface QuestionDifficulty {
  id: number
  questionText: string
  subject: string | null
  marks: number
  attemptedCount: number
  correctCount: number
  wrongCount: number
  correctRate: number | null
  difficulty: "easy" | "medium" | "hard" | "unattempted"
}

export interface WeakSubject {
  subject: string
  attempted: number
  correctRate: number | null
}

export interface ExamAnalytics {
  exam: { id: number; name: string }
  summary: {
    participantCount: number
    avgPercentage: number | null
    medianPercentage: number | null
    highestPercentage: number | null
    lowestPercentage: number | null
    passRate: number | null
  }
  questionDifficulty: QuestionDifficulty[]
  weakSubjects: WeakSubject[]
}

export interface BatchAnalytics {
  standardId: number
  standardName: string
  attemptCount: number
  avgPercentage: number | null
  passRate: number | null
}

export interface ReappearRequest {
  id: number
  student_id: number
  exam_id: number
  roll_number: string
  student_name: string
  exam_name: string
  reason: string | null
  remaining_minutes: number | null
  remaining_seconds?: number | null
  status: "pending" | "completed"
  created_at: string
  completed_at: string | null
}

export interface AppSettings {
  id: number
  seat_number_enabled: boolean
  ip_capture_enabled: boolean
  registration_alert_enabled: boolean
  student_login_enabled: boolean
  max_security_warnings: number
  disable_copy_enabled: boolean
  registration_link_enabled: boolean
  result_link_enabled: boolean
  updated_at: string
}

export interface ReappearEligibleCandidate {
  id: number
  roll_number: string
  full_name: string
  attempt_id: number
  started_at: string
  ends_at: string
  answered_count: number
  last_activity_at: string | null
  detected_remaining_minutes: number
  detected_remaining_seconds?: number
  has_pending?: boolean
  restarted?: boolean
  window_expired: boolean
}
