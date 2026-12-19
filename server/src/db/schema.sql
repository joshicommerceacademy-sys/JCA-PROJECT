-- ============================================================
-- Joshi's Commerce Academy — Online Exam Portal
-- Postgres schema (Neon)
--
-- Design notes (deliberate departures from the legacy localStorage app,
-- see Phase 1 spec for the bugs this fixes):
--   - Every table has a stable serial PK. roll_number / hall_ticket_no
--     are generated from dedicated sequences (year-scoped), not from
--     array length, so they stay unique even after deletes.
--   - Passwords are always bcrypt hashes, never plaintext.
--   - An exam's questions are frozen into exam_questions at schedule
--     time (server-side Fisher-Yates), and an attempt's timing/answers
--     are authoritative server-side rows, not client-trusted state.
--   - Percentage is marks-weighted (obtained/total), not question-count
--     based, since question marks vary.
-- ============================================================

-- ----------------------------------------------------------------
-- ADMIN USERS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_users (
    id            SERIAL PRIMARY KEY,
    email         VARCHAR(150) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name     VARCHAR(150) NOT NULL,
    role          VARCHAR(30) NOT NULL DEFAULT 'admin',
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------
-- CENTRES
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS centres (
    id           SERIAL PRIMARY KEY,
    name         VARCHAR(200) NOT NULL,
    code         VARCHAR(20) UNIQUE NOT NULL,
    address      TEXT,
    status       VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Shown on the hall ticket alongside the centre address, replacing the old unused "venue" field.
ALTER TABLE centres ADD COLUMN IF NOT EXISTS city VARCHAR(100);

-- ----------------------------------------------------------------
-- STANDARDS (class/grade levels)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS standards (
    id           SERIAL PRIMARY KEY,
    name         VARCHAR(100) NOT NULL,
    code         VARCHAR(20) UNIQUE NOT NULL,
    description  TEXT,
    status       VARCHAR(10) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------
-- ROLL NUMBER / HALL TICKET NUMBER SEQUENCES (year-scoped, stable)
-- ----------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS roll_number_seq;
CREATE SEQUENCE IF NOT EXISTS hall_ticket_seq;

-- ----------------------------------------------------------------
-- STUDENTS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS students (
    id             SERIAL PRIMARY KEY,
    roll_number    VARCHAR(30) UNIQUE NOT NULL,
    full_name      VARCHAR(200) NOT NULL,
    email          VARCHAR(150) UNIQUE NOT NULL,
    phone          VARCHAR(20),
    dob            DATE NOT NULL,
    gender         VARCHAR(10),
    address        TEXT,
    centre_id      INTEGER REFERENCES centres(id) ON DELETE SET NULL,
    standard_id    INTEGER REFERENCES standards(id) ON DELETE SET NULL,
    exam_id        INTEGER,  -- FK added after exams table exists (below)
    photo_url      TEXT,
    password_hash  VARCHAR(255) NOT NULL,
    status         VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'allowed')),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- Set by an invigilator on exam day when the student physically checks in at the exam lab.
-- Record-keeping only — it does NOT gate login; a student can log in as soon as `status` is
-- 'allowed'.
ALTER TABLE students ADD COLUMN IF NOT EXISTS checked_in_at TIMESTAMPTZ;
-- Registration/hall-ticket approval is separate from exam-day access approval.
ALTER TABLE students ADD COLUMN IF NOT EXISTS exam_access_allowed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE students ADD COLUMN IF NOT EXISTS exam_access_allowed_at TIMESTAMPTZ;
ALTER TABLE students ADD COLUMN IF NOT EXISTS login_at TIMESTAMPTZ;
ALTER TABLE students ADD COLUMN IF NOT EXISTS signature_url TEXT;
-- 4-digit internal reference code, assigned the moment a student is selected on the
-- Generate Hall Ticket page (independent of roll_number).
ALTER TABLE students ADD COLUMN IF NOT EXISTS student_code VARCHAR(4) UNIQUE;
-- roll_number is now assigned at hall-ticket-generation time, not at registration.
ALTER TABLE students ALTER COLUMN roll_number DROP NOT NULL;

-- Drives the 6-char alphanumeric roll number (one letter + 5 digits), starting at
-- A12345 as requested. The letter increments every 90000 values past the 12345
-- offset — comfortably more headroom than this app will ever need.
CREATE SEQUENCE IF NOT EXISTS student_roll_seq START WITH 12345;
-- Drives the 4-digit student_code above.
CREATE SEQUENCE IF NOT EXISTS student_code_seq START WITH 1000;

-- ----------------------------------------------------------------
-- QUESTION BANKS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS question_banks (
    id           SERIAL PRIMARY KEY,
    name         VARCHAR(200) UNIQUE NOT NULL,
    standard_id  INTEGER REFERENCES standards(id) ON DELETE SET NULL,
    subject      VARCHAR(100),
    description  TEXT,
    status       VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------
-- QUESTIONS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS questions (
    id              SERIAL PRIMARY KEY,
    bank_id         INTEGER NOT NULL REFERENCES question_banks(id) ON DELETE CASCADE,
    question_text   TEXT NOT NULL,
    option_a        TEXT NOT NULL,
    option_b        TEXT NOT NULL,
    option_c        TEXT NOT NULL,
    option_d        TEXT NOT NULL,
    correct_answer  CHAR(1) NOT NULL CHECK (correct_answer IN ('A', 'B', 'C', 'D')),
    marks           INTEGER NOT NULL DEFAULT 2 CHECK (marks BETWEEN 1 AND 10),
    difficulty      VARCHAR(10) NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy', 'medium', 'hard')),
    explanation     TEXT,
    status          VARCHAR(10) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------
-- EXAMS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exams (
    id                    SERIAL PRIMARY KEY,
    name                  VARCHAR(200) UNIQUE NOT NULL,
    standard_id           INTEGER REFERENCES standards(id) ON DELETE SET NULL,
    centre_id             INTEGER REFERENCES centres(id) ON DELETE SET NULL,
    exam_date             DATE NOT NULL,
    start_time            TIME NOT NULL,
    duration_minutes      INTEGER NOT NULL CHECK (duration_minutes BETWEEN 5 AND 300),
    question_count        INTEGER NOT NULL DEFAULT 10,
    passing_percentage    NUMERIC(5,2) NOT NULL DEFAULT 40,
    login_window_minutes  INTEGER NOT NULL DEFAULT 30,
    grace_period_minutes  INTEGER NOT NULL DEFAULT 25,
    submit_button_after_minutes INTEGER NOT NULL DEFAULT 0 CHECK (submit_button_after_minutes BETWEEN 0 AND 300),
    show_provisional_result BOOLEAN NOT NULL DEFAULT true,
    status                VARCHAR(12) NOT NULL DEFAULT 'upcoming'
                          CHECK (status IN ('upcoming', 'ongoing', 'completed', 'cancelled')),
    notes                 TEXT,
    created_at            TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE exams ADD COLUMN IF NOT EXISTS login_window_minutes INTEGER NOT NULL DEFAULT 30;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS grace_period_minutes INTEGER NOT NULL DEFAULT 25;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS submit_button_after_minutes INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS show_provisional_result BOOLEAN NOT NULL DEFAULT true;
-- When true (default), a candidate who logs in during the grace period (i.e. after the scheduled
-- start time) still gets the exam's full duration counted from their actual login moment, instead
-- of a fixed deadline at (scheduled start + duration) that eats into their time the later they log
-- in. When false, everyone's deadline is the same fixed (scheduled start + duration), regardless of
-- when they actually logged in — useful when all candidates must submit by the same absolute time.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS compensate_late_login BOOLEAN NOT NULL DEFAULT true;
-- Set once, the moment admin clicks "Start Exam" — gates student login for this exam.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS started_at TIMESTAMPTZ;
-- Revealed to admin when Start Exam is clicked; students must enter it before reaching
-- the login form.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS access_password VARCHAR(20);
-- When on, a wrong answer deducts 25% of that question's own marks (1 mark -> -0.25,
-- 2 marks -> -0.50, 3 marks -> -0.75, 4 marks -> -1.00, ...) — derived from each
-- question's marks at grading time, not a separately configured rate.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS negative_marking BOOLEAN NOT NULL DEFAULT false;
-- Per-exam opt-in for the lab seat number security check (only offered at schedule time
-- when app_settings.seat_number_enabled is on). When true, a student can only be moved
-- from 'pending' to 'allowed' on the Verification page by an admin who also enters that
-- specific student's seat number (stored on their hall_tickets row).
ALTER TABLE exams ADD COLUMN IF NOT EXISTS seat_number_required BOOLEAN NOT NULL DEFAULT false;
-- Optional per-exam branding, set via a separate upload endpoint after the exam is created.
-- When null, the student-facing exam page falls back to the academy's default logo.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS logo_url TEXT;

-- One scheduled exam may be held at multiple centres. centre_id remains the primary/legacy centre.
CREATE TABLE IF NOT EXISTS exam_centres (
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    centre_id INTEGER NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
    PRIMARY KEY (exam_id, centre_id)
);


DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'fk_students_exam') THEN
        ALTER TABLE students
            ADD CONSTRAINT fk_students_exam FOREIGN KEY (exam_id) REFERENCES exams(id) ON DELETE SET NULL;
    END IF;
END $$;

-- Subject sections chosen at schedule time (1-4 per exam), each pulling from one
-- question bank. subject_label is copied from the bank at creation time so renaming a
-- bank later doesn't rewrite history on already-scheduled exams.
CREATE TABLE IF NOT EXISTS exam_sections (
    id              SERIAL PRIMARY KEY,
    exam_id         INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    bank_id         INTEGER NOT NULL REFERENCES question_banks(id),
    subject_label   VARCHAR(150) NOT NULL,
    question_count  INTEGER NOT NULL,
    ordinal         INTEGER NOT NULL,
    UNIQUE (exam_id, ordinal)
);

-- Frozen exam question set (chosen server-side, Fisher-Yates, at schedule time)
CREATE TABLE IF NOT EXISTS exam_questions (
    id           SERIAL PRIMARY KEY,
    exam_id      INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    question_id  INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    ordinal      INTEGER NOT NULL,
    UNIQUE (exam_id, question_id),
    UNIQUE (exam_id, ordinal)
);
-- Nullable: older exams created before subject sections existed have no section_id.
ALTER TABLE exam_questions ADD COLUMN IF NOT EXISTS section_id INTEGER REFERENCES exam_sections(id) ON DELETE CASCADE;

-- ----------------------------------------------------------------
-- HALL TICKETS
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS hall_tickets (
    id                  SERIAL PRIMARY KEY,
    student_id          INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    exam_id             INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    hall_ticket_number  VARCHAR(50) UNIQUE NOT NULL,
    venue               VARCHAR(200) NOT NULL DEFAULT 'Not Assigned',
    status              VARCHAR(12) NOT NULL DEFAULT 'generated' CHECK (status IN ('generated', 'revoked')),
    created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (student_id, exam_id)
);

ALTER TABLE hall_tickets ADD COLUMN IF NOT EXISTS email_sent_at TIMESTAMPTZ;
ALTER TABLE hall_tickets ADD COLUMN IF NOT EXISTS reminder_sent_at TIMESTAMPTZ;
ALTER TABLE hall_tickets ADD COLUMN IF NOT EXISTS seat_number VARCHAR(20);

-- ----------------------------------------------------------------
-- EXAM ATTEMPTS (one authoritative row per student-exam attempt)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS exam_attempts (
    id                 SERIAL PRIMARY KEY,
    student_id         INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    exam_id            INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    started_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    ends_at            TIMESTAMPTZ NOT NULL,          -- authoritative deadline, computed server-side at attempt creation
    submitted_at       TIMESTAMPTZ,
    status             VARCHAR(12) NOT NULL DEFAULT 'in_progress'
                       CHECK (status IN ('in_progress', 'submitted')),
    submit_reason      VARCHAR(30),                    -- manual | timeout | tab_switch | devtools
    total_questions    INTEGER,
    correct_count      INTEGER,
    wrong_count        INTEGER,
    unanswered_count   INTEGER,
    marks_obtained     NUMERIC(6,2),
    total_marks        NUMERIC(6,2),
    percentage         NUMERIC(5,2),
    result_status      VARCHAR(10) CHECK (result_status IN ('passed', 'failed')),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (student_id, exam_id)
);
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS result_sent_at TIMESTAMPTZ;
-- Admin approval: when true, the candidate can view their result PDF from the public Results page.
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS result_visible BOOLEAN NOT NULL DEFAULT false;
-- This student's personal display order (question ids), generated once at attempt
-- creation and reused on resume so a page refresh never reshuffles mid-exam. Shuffled
-- independently within each section so section boundaries never move.
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS question_order INTEGER[];
-- Captured at attempt start/resume, only when app_settings.ip_capture_enabled is on —
-- powers the optional "IP Address" column on the Live Monitor page.
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS ip_address VARCHAR(45);

CREATE TABLE IF NOT EXISTS exam_attempt_answers (
    attempt_id        INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    question_id       INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
    selected_option   CHAR(1) CHECK (selected_option IN ('A', 'B', 'C', 'D')),
    is_correct        BOOLEAN,
    marks_obtained    NUMERIC(5,2),
    answered_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (attempt_id, question_id)
);

-- ----------------------------------------------------------------
-- Helpful indexes
-- ----------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_students_status ON students(status);
CREATE INDEX IF NOT EXISTS idx_students_exam ON students(exam_id);
CREATE INDEX IF NOT EXISTS idx_questions_bank ON questions(bank_id);
CREATE INDEX IF NOT EXISTS idx_questions_status ON questions(status);
CREATE INDEX IF NOT EXISTS idx_exam_questions_exam ON exam_questions(exam_id);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam ON exam_attempts(exam_id);

-- ----------------------------------------------------------------
-- EMAIL LOG (audit trail for every outgoing email)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS email_log (
    id          SERIAL PRIMARY KEY,
    recipient   VARCHAR(150) NOT NULL,
    subject     VARCHAR(255) NOT NULL,
    type        VARCHAR(40) NOT NULL,
    status      VARCHAR(10) NOT NULL CHECK (status IN ('sent', 'failed')),
    error       TEXT,
    sent_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_email_log_type ON email_log(type);

-- ----------------------------------------------------------------
-- REAPPEAR REQUESTS (admin-granted re-entry after an interrupted attempt)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS reappear_requests (
    id            SERIAL PRIMARY KEY,
    student_id    INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    exam_id       INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    reason        TEXT,
    status        VARCHAR(10) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed')),
    remaining_minutes INTEGER,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    completed_at  TIMESTAMPTZ
);
ALTER TABLE reappear_requests ADD COLUMN IF NOT EXISTS remaining_minutes INTEGER;
CREATE INDEX IF NOT EXISTS idx_reappear_student_exam ON reappear_requests(student_id, exam_id);

-- ----------------------------------------------------------------
-- APP SETTINGS (single-row table — id is always 1)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS app_settings (
    id                          INTEGER PRIMARY KEY DEFAULT 1,
    -- Master switch for the lab seat number security feature. When on, each exam gets the
    -- option (at schedule time) to require a seat number per student before that student
    -- can be allowed. When off, that option is hidden and no exam enforces it.
    seat_number_enabled         BOOLEAN NOT NULL DEFAULT false,
    -- When on, a student's IP address is recorded on their exam_attempts row at attempt
    -- start/resume, and shown as a column on the Live Monitor page.
    ip_capture_enabled          BOOLEAN NOT NULL DEFAULT false,
    -- When on (default), every admin_users row gets an email the moment a new student
    -- registers (students.js). Off silences that alert without touching the registration
    -- flow itself.
    registration_alert_enabled  BOOLEAN NOT NULL DEFAULT true,
    updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT app_settings_singleton CHECK (id = 1)
);
INSERT INTO app_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
-- Kill switch for new student sign-ins (studentAuth.js router only — an already
-- authenticated, in-progress attempt is untouched, since flipping this shouldn't cut off a
-- student mid-exam). Off blocks the exam list, roll-number list, access-password gate and
-- the login form itself with a clear "temporarily disabled" message.
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS student_login_enabled BOOLEAN NOT NULL DEFAULT true;
-- How many tab-switches (or fullscreen exits) a candidate gets before their exam is
-- auto-submitted. 1 (default) reproduces the original hardcoded behavior: the first offense
-- shows a warning/resume screen, the next one auto-submits. 0 means zero tolerance —
-- auto-submit on the very first offense.
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS max_security_warnings INTEGER NOT NULL DEFAULT 1;
ALTER TABLE app_settings DROP CONSTRAINT IF EXISTS app_settings_max_warnings_check;
ALTER TABLE app_settings ADD CONSTRAINT app_settings_max_warnings_check CHECK (max_security_warnings >= 0);
-- Blocks copy/cut/right-click/drag-out on the exam-taking page. On by default (reproduces
-- the previously-unconditional behavior).
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS disable_copy_enabled BOOLEAN NOT NULL DEFAULT true;

-- ----------------------------------------------------------------
-- ACTIVITY AUDIT LOGS (interaction metadata; no raw keystrokes or form values)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS activity_audit_logs (
    id BIGSERIAL PRIMARY KEY,
    event_type VARCHAR(24) NOT NULL CHECK (event_type IN ('click','key_action','form_submit','navigation')),
    page_path TEXT,
    target_label VARCHAR(180),
    key_action VARCHAR(40),
    actor_role VARCHAR(16) NOT NULL DEFAULT 'unknown' CHECK (actor_role IN ('admin','student','unknown')),
    actor_id INTEGER,
    ip_address INET,
    user_agent TEXT,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_activity_audit_logs_occurred_at ON activity_audit_logs (occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_audit_logs_type ON activity_audit_logs (event_type);

-- ----------------------------------------------------------------
-- CENTRE LABS (capacity = max candidates seatable in that lab)
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS centre_labs (
    id          SERIAL PRIMARY KEY,
    centre_id   INTEGER NOT NULL REFERENCES centres(id) ON DELETE CASCADE,
    name        VARCHAR(60) NOT NULL,
    capacity    INTEGER NOT NULL CHECK (capacity > 0),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (centre_id, name)
);

-- Lab seats look like "Lab 1-003"; the old S-001 column width is too small for custom lab names.
ALTER TABLE hall_tickets ALTER COLUMN seat_number TYPE VARCHAR(80);

-- Per-exam switch: show the candidate's photo and signature on the exam page.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS show_photo_signature BOOLEAN NOT NULL DEFAULT false;

-- ----------------------------------------------------------------
-- REGISTERED EXAMS — exam names an admin registers up front. Students register against one of
-- these (students.registered_exam_id) before the exam is scheduled; scheduling an exam then
-- picks a registered name, and the exam appears in the Exam Schedule.
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registered_exams (
    id         SERIAL PRIMARY KEY,
    name       VARCHAR(200) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_registered_exams_name ON registered_exams (lower(name));
ALTER TABLE students ADD COLUMN IF NOT EXISTS registered_exam_id INTEGER REFERENCES registered_exams(id) ON DELETE SET NULL;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS registered_exam_id INTEGER REFERENCES registered_exams(id) ON DELETE SET NULL;

-- Candidate photo / signature bytes live in the database (not on disk) so they survive redeploys
-- on hosts with an ephemeral filesystem. students.photo_url / signature_url point at
-- /api/files/students/:id/(photo|signature).
CREATE TABLE IF NOT EXISTS student_files (
    student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
    kind       VARCHAR(12) NOT NULL CHECK (kind IN ('photo', 'signature')),
    mime       VARCHAR(60) NOT NULL,
    data       BYTEA NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (student_id, kind)
);

-- Public application ID shown after registration; used by "Track Your Application".
ALTER TABLE students ADD COLUMN IF NOT EXISTS application_id VARCHAR(20);
UPDATE students SET application_id = 'JCA-' || upper(substr(md5(random()::text || id::text), 1, 6)) WHERE application_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_application_id ON students (application_id);

-- Seat numbers per lab ("Add Seat Number" on the Centres page). Seats are handed out to
-- candidates at the Verification Desk when an exam has Seating Arrangement turned on.
CREATE TABLE IF NOT EXISTS lab_seats (
    id          SERIAL PRIMARY KEY,
    lab_id      INTEGER NOT NULL REFERENCES centre_labs(id) ON DELETE CASCADE,
    seat_number VARCHAR(40) NOT NULL,
    UNIQUE (lab_id, seat_number)
);
ALTER TABLE hall_tickets ADD COLUMN IF NOT EXISTS seat_lab_id INTEGER REFERENCES centre_labs(id) ON DELETE SET NULL;
-- Per-exam: when on, the Verification Desk opens the camera to capture a live photo on Allow.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS live_photo_capture BOOLEAN NOT NULL DEFAULT false;

-- Minutes after the exam's start time at which the Verification Desk closes (NULL = never closes).
-- Once closed, candidates can no longer be Allowed and anyone not Allowed is marked Absent.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS verification_close_minutes INTEGER CHECK (verification_close_minutes IS NULL OR verification_close_minutes >= 0);

-- Why a candidate was Disallowed at the Verification Desk (cleared when they are Allowed again).
ALTER TABLE students ADD COLUMN IF NOT EXISTS disallow_reason TEXT;

-- One exam may run in several date/time slots. Each slot is its own exams row sharing the name,
-- password and question paper, so the name is no longer unique.
ALTER TABLE exams DROP CONSTRAINT IF EXISTS exams_name_key;

-- Minutes before the exam's start time at which the Verification Desk opens (NULL = open from the start).
ALTER TABLE exams ADD COLUMN IF NOT EXISTS verification_open_minutes INTEGER CHECK (verification_open_minutes IS NULL OR verification_open_minutes >= 0);

-- When an application was approved (students.status became 'allowed'), for "Track Your Application".
ALTER TABLE students ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
UPDATE students SET verified_at = updated_at WHERE status = 'allowed' AND verified_at IS NULL;
CREATE OR REPLACE FUNCTION set_student_verified_at() RETURNS trigger AS $$
BEGIN
    IF NEW.status = 'allowed' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'allowed') THEN
        NEW.verified_at := now();
    ELSIF NEW.status <> 'allowed' THEN
        NEW.verified_at := NULL;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS trg_student_verified_at ON students;
CREATE TRIGGER trg_student_verified_at BEFORE INSERT OR UPDATE OF status ON students
    FOR EACH ROW EXECUTE FUNCTION set_student_verified_at();

-- Stop Exam: a password (generated when the exam is started) the admin must enter to end the exam for everyone.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS stop_password VARCHAR(10);
ALTER TABLE exams ADD COLUMN IF NOT EXISTS stopped_at TIMESTAMPTZ;

-- Exams started before the Stop Exam feature existed have no stop password; give them one.
UPDATE exams SET stop_password = lpad((100000 + floor(random() * 900000))::int::text, 6, '0')
WHERE started_at IS NOT NULL AND stopped_at IS NULL AND stop_password IS NULL;

-- Exam status is automatic now: Running once started, Completed once stopped.
UPDATE exams SET status = 'completed' WHERE stopped_at IS NOT NULL AND status NOT IN ('completed', 'cancelled');
UPDATE exams SET status = 'ongoing' WHERE started_at IS NOT NULL AND stopped_at IS NULL AND status = 'upcoming';

-- ----------------------------------------------------------------
-- RESULT RELEASE (per exam, replaces the old per-candidate result_visible switch)
--   result_enabled      - candidates can look their result up on the public Results page
--   result_pdf_enabled  - the "Download PDF" (all questions + answers) button is offered there
-- Existing exams that already had approved results stay enabled (one-time, guarded so that a
-- later migrate never re-enables an exam the admin has disabled).
-- ----------------------------------------------------------------
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'exams' AND column_name = 'result_enabled') THEN
        ALTER TABLE exams ADD COLUMN result_enabled BOOLEAN NOT NULL DEFAULT false;
        ALTER TABLE exams ADD COLUMN result_pdf_enabled BOOLEAN NOT NULL DEFAULT false;
        UPDATE exams SET result_enabled = true, result_pdf_enabled = true
        WHERE id IN (SELECT DISTINCT exam_id FROM exam_attempts WHERE result_visible = true);
    END IF;
END $$;

-- ----------------------------------------------------------------
-- ROLL NUMBER CLAIM (one device per roll number at login)
-- The moment a candidate selects + submits a roll number on the login page it is claimed by that
-- browser session. Anyone else trying to select it gets "already selected". An admin clears the
-- claim ("Re-enable") to let the roll number be used again.
-- ----------------------------------------------------------------
ALTER TABLE students ADD COLUMN IF NOT EXISTS login_session_id VARCHAR(64);
ALTER TABLE students ADD COLUMN IF NOT EXISTS login_claimed_at TIMESTAMPTZ;

-- How the attempt ended when the connection was lost / when the device reported in.
CREATE INDEX IF NOT EXISTS idx_exam_attempts_status_ends ON exam_attempts(status, ends_at);

-- Set by the Verification Desk's "Revoke All" for allowed candidates who never logged in. Shown as
-- Absent on the Attendance page; cleared when the candidate is allowed again.
ALTER TABLE students ADD COLUMN IF NOT EXISTS marked_absent BOOLEAN NOT NULL DEFAULT false;

-- ================================================================
-- 2026-11 update: password mode, device/IP tracking, restart commands, link switches,
-- verification-desk sessions and an internal event log used only to build the Activity Log PDF.
-- ================================================================

-- Exam login password: 'dob' (candidate's date of birth), 'system' (generated, e.g. ABCD12J) or 'own' (admin-created).
ALTER TABLE exams ADD COLUMN IF NOT EXISTS password_mode VARCHAR(10) NOT NULL DEFAULT 'dob';
ALTER TABLE exams ADD COLUMN IF NOT EXISTS own_password VARCHAR(40);
-- The system-generated password printed on that candidate's hall ticket.
ALTER TABLE hall_tickets ADD COLUMN IF NOT EXISTS exam_password VARCHAR(20);

-- Last network address a candidate's device used + a one-shot command for that device
-- ('restart' = stop the exam on the spot, 'device_restart' = also wipe the exam data on the device).
-- One-time: switch IP capture on, since the code now records it for every candidate step.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_name = 'students' AND column_name = 'last_ip') THEN
        ALTER TABLE students ADD COLUMN last_ip VARCHAR(64);
        UPDATE app_settings SET ip_capture_enabled = true;
    END IF;
END $$;
ALTER TABLE students ADD COLUMN IF NOT EXISTS last_ip_at TIMESTAMPTZ;
ALTER TABLE students ADD COLUMN IF NOT EXISTS pending_command VARCHAR(20);
ALTER TABLE students ADD COLUMN IF NOT EXISTS pending_command_at TIMESTAMPTZ;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS last_seen_at TIMESTAMPTZ;
-- Last time the candidate moved the mouse / touched the screen / pressed a key (Attendance > candidate: Active / Idle).
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS last_mouse_at TIMESTAMPTZ;
-- Last real click / key press / touch (Last activity on the candidate page); the 5-second heartbeat does not count.
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS last_click_at TIMESTAMPTZ;
-- The candidate's own device: "Mobile - Redmi Note 11 - Android 13 - Chrome 130" and its network (local) IP when the browser allows it.
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS device_info VARCHAR(200);
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS local_ip VARCHAR(64);

-- Public link switches (Settings > above Access Control).
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS registration_link_enabled BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS result_link_enabled BOOLEAN NOT NULL DEFAULT true;

-- Verification Desk sign-ins (Reports > Verification Desk shows Active / Inactive from this).
CREATE TABLE IF NOT EXISTS desk_sessions (
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    user_id VARCHAR(80) NOT NULL,
    last_login_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (exam_id, user_id)
);

-- Things that cannot be rebuilt from other tables (restarts, desk revokes, stops). Never shown in the
-- app: it only feeds the downloadable Activity Log PDF, which is generated on the fly and not stored.
CREATE TABLE IF NOT EXISTS exam_event_log (
    id SERIAL PRIMARY KEY,
    exam_id INTEGER REFERENCES exams(id) ON DELETE CASCADE,
    student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
    event_type VARCHAR(40) NOT NULL,
    detail TEXT,
    ip_address VARCHAR(64),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exam_event_log_exam ON exam_event_log(exam_id, occurred_at);

-- Seat-wise question sets. A section drawn at random from a bank (not hand-picked) hands each seat its
-- own block of the bank when the bank holds more questions than the exam asks (e.g. 200 in the bank,
-- 50 asked: seat 1 -> questions 1-50, seat 2 -> 51-100, ...). Sections that already exist are hand-picked
-- (manual_pick = true) so their behaviour does not change.
ALTER TABLE exam_sections ADD COLUMN IF NOT EXISTS manual_pick BOOLEAN NOT NULL DEFAULT true;

-- Restart Exam only STOPS the candidate's exam: the clock is paused (frozen at this moment) and the
-- candidate stays locked out until an admin explicitly grants Reappear.
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS force_stopped_at TIMESTAMPTZ;

-- Every answer selection / change with its time. Internal: it only feeds the Activity Log PDF.
CREATE TABLE IF NOT EXISTS exam_answer_log (
    id SERIAL PRIMARY KEY,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
    attempt_id INTEGER NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
    question_id INTEGER,
    question_no INTEGER,
    selected_option CHAR(1) NOT NULL,
    previous_option CHAR(1),
    synced BOOLEAN NOT NULL DEFAULT false,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_exam_answer_log_exam ON exam_answer_log(exam_id, occurred_at);

-- An admin set this candidate's exam password by hand (Registrations > menu > Change Candidate Password).
-- Editing the exam's password mode later does not overwrite it.
ALTER TABLE students ADD COLUMN IF NOT EXISTS password_custom BOOLEAN NOT NULL DEFAULT false;

-- ----------------------------------------------------------------
-- One email can apply to several exams, but only once per exam
-- (the old rule allowed an email to register just once overall).
-- ----------------------------------------------------------------
ALTER TABLE students DROP CONSTRAINT IF EXISTS students_email_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_email_per_exam ON students (email, registered_exam_id) WHERE registered_exam_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_students_email ON students (lower(email));

-- Speed: indexes for the lists and look-ups used on almost every admin / student page.
CREATE INDEX IF NOT EXISTS idx_students_registered_exam ON students (registered_exam_id);
CREATE INDEX IF NOT EXISTS idx_students_exam_status ON students (exam_id, status);
CREATE INDEX IF NOT EXISTS idx_exam_attempts_exam_status ON exam_attempts (exam_id, status);
CREATE INDEX IF NOT EXISTS idx_hall_tickets_student ON hall_tickets (student_id, status);

-- ----------------------------------------------------------------
-- Dashboard notification bell: new registration, exam started / stopped / scheduled, suspicious activity.
-- Shared by all admins (read_at is set when any admin opens the bell).
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_notifications (
    id SERIAL PRIMARY KEY,
    type VARCHAR(20) NOT NULL,
    title VARCHAR(200) NOT NULL,
    message TEXT,
    student_id INTEGER REFERENCES students(id) ON DELETE SET NULL,
    exam_id INTEGER REFERENCES exams(id) ON DELETE SET NULL,
    student_name VARCHAR(150),
    roll_number VARCHAR(50),
    read_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_admin_notifications_created ON admin_notifications (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_exam_event_log_student ON exam_event_log (student_id, event_type);

-- ----------------------------------------------------------------
-- Registration form per exam: optional Registration number / Roll number fields (switched on per registered exam),
-- and how the roll number is decided when the exam is scheduled.
-- ----------------------------------------------------------------
ALTER TABLE registered_exams ADD COLUMN IF NOT EXISTS registration_number_required BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE registered_exams ADD COLUMN IF NOT EXISTS roll_number_field BOOLEAN NOT NULL DEFAULT false;
-- A candidate's registration number is saved with the registration and stays theirs for every exam they apply for.
ALTER TABLE students ADD COLUMN IF NOT EXISTS registration_number VARCHAR(40);
ALTER TABLE students ADD COLUMN IF NOT EXISTS entered_roll_number VARCHAR(40);
CREATE INDEX IF NOT EXISTS idx_students_registration_number ON students (lower(registration_number));
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_regno_per_exam ON students (registration_number, registered_exam_id)
    WHERE registration_number IS NOT NULL AND registered_exam_id IS NOT NULL;
-- auto = system generated | registration = the registration number is the roll number | entered = the roll number the candidate typed
ALTER TABLE exams ADD COLUMN IF NOT EXISTS roll_number_source VARCHAR(12) NOT NULL DEFAULT 'auto';
-- The same registration number can be the roll number in several exams, so a roll number is unique within one exam
-- (system generated ones are unique anyway).
ALTER TABLE students DROP CONSTRAINT IF EXISTS students_roll_number_key;
CREATE UNIQUE INDEX IF NOT EXISTS uq_students_roll_per_exam ON students (exam_id, roll_number)
    WHERE roll_number IS NOT NULL AND exam_id IS NOT NULL;

-- ----------------------------------------------------------------
-- Gmail connection saved in the database (so reconnecting never needs a Render environment change), and
-- system-issued registration numbers for new candidates.
-- ----------------------------------------------------------------
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS gmail_refresh_token TEXT;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS gmail_connected_at TIMESTAMPTZ;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS gmail_error TEXT;
ALTER TABLE app_settings ADD COLUMN IF NOT EXISTS gmail_error_at TIMESTAMPTZ;
CREATE SEQUENCE IF NOT EXISTS registration_number_seq START WITH 10001;

-- ----------------------------------------------------------------
-- Passing MARKS (not limited to 100). When set, a candidate passes only with at least this many marks;
-- exams without it keep using passing_percentage.
-- ----------------------------------------------------------------
ALTER TABLE exams ADD COLUMN IF NOT EXISTS passing_marks NUMERIC(10,2);

-- Calculator on the exam page: switched on per exam in Exam Schedule.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS calculator_allowed BOOLEAN NOT NULL DEFAULT false;

-- Live Exam page: when the questions were pulled from the question bank, and when the results were pulled
-- (all attempts submitted and scored) after the batch was stopped.
ALTER TABLE exams ADD COLUMN IF NOT EXISTS questions_pulled_at TIMESTAMPTZ;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS results_pulled_at TIMESTAMPTZ;
UPDATE exams SET questions_pulled_at = created_at WHERE questions_pulled_at IS NULL;
UPDATE exams SET results_pulled_at = stopped_at WHERE results_pulled_at IS NULL AND stopped_at IS NOT NULL;


-- Pull-process audit timestamps and measured durations (milliseconds).
ALTER TABLE exams ADD COLUMN IF NOT EXISTS questions_pull_started_at TIMESTAMPTZ;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS questions_pull_completed_at TIMESTAMPTZ;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS questions_pull_duration_ms BIGINT;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS results_pull_started_at TIMESTAMPTZ;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS results_pull_completed_at TIMESTAMPTZ;
ALTER TABLE exams ADD COLUMN IF NOT EXISTS results_pull_duration_ms BIGINT;

-- Verification Desk sign-ins and sign-outs, one row per event (shown on Reports > Verification Desk).
CREATE TABLE IF NOT EXISTS desk_login_events (
    id SERIAL PRIMARY KEY,
    exam_id INTEGER NOT NULL REFERENCES exams(id) ON DELETE CASCADE,
    user_id VARCHAR(80) NOT NULL,
    event VARCHAR(10) NOT NULL CHECK (event IN ('login', 'logout')),
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS desk_login_events_exam_idx ON desk_login_events (exam_id, occurred_at);

-- ----------------------------------------------------------------
-- v1.2.0: REGISTRATION (permanent candidate register).
-- One row per registration number: the number, name, Gmail ID, mobile number and date of birth are stored here
-- permanently, whatever happens to the exam applications (students rows) made with it.
-- ----------------------------------------------------------------
CREATE TABLE IF NOT EXISTS registrations (
    id                   SERIAL PRIMARY KEY,
    registration_number  VARCHAR(40) NOT NULL,
    full_name            VARCHAR(200) NOT NULL,
    email                VARCHAR(150) NOT NULL,
    phone                VARCHAR(20)  NOT NULL,
    dob                  DATE,
    gender               VARCHAR(10),
    address              TEXT,
    centre_id            INTEGER REFERENCES centres(id) ON DELETE SET NULL,
    number_issued_by     VARCHAR(10) NOT NULL DEFAULT 'typed' CHECK (number_issued_by IN ('system', 'typed')),
    email_sent_at        TIMESTAMPTZ,
    email_error          TEXT,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_registrations_number ON registrations (lower(registration_number));
CREATE INDEX IF NOT EXISTS idx_registrations_email ON registrations (lower(email));
CREATE INDEX IF NOT EXISTS idx_registrations_phone ON registrations (right(regexp_replace(coalesce(phone, ''), '\D', '', 'g'), 10));

-- Registration numbers saved before this table existed are copied in once (latest application of each number wins).
INSERT INTO registrations (registration_number, full_name, email, phone, dob, gender, address, centre_id, created_at)
SELECT DISTINCT ON (lower(s.registration_number))
       s.registration_number, s.full_name, s.email, COALESCE(s.phone, ''), s.dob, s.gender, s.address, s.centre_id, s.created_at
FROM students s
WHERE s.registration_number IS NOT NULL AND s.registration_number <> ''
ORDER BY lower(s.registration_number), s.id DESC
ON CONFLICT DO NOTHING;

-- ----------------------------------------------------------------
-- v1.2.0: interrupted exams. The timer is paused while a candidate's device is not reporting (power cut,
-- closed lid, lost internet): the paused time is added back to the deadline and kept for the record.
-- Reappear time is now stored to the exact second.
-- ----------------------------------------------------------------
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS paused_seconds INTEGER NOT NULL DEFAULT 0;
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS interruption_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE reappear_requests ADD COLUMN IF NOT EXISTS remaining_seconds INTEGER;
UPDATE reappear_requests SET remaining_seconds = remaining_minutes * 60 WHERE remaining_seconds IS NULL AND remaining_minutes IS NOT NULL;

-- v1.3.0: which optional fields each registered exam's registration form shows (Registered Exam > exam page).
ALTER TABLE registered_exams ADD COLUMN IF NOT EXISTS photo_field BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE registered_exams ADD COLUMN IF NOT EXISTS signature_field BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE registered_exams ADD COLUMN IF NOT EXISTS gender_field BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE registered_exams ADD COLUMN IF NOT EXISTS address_field BOOLEAN NOT NULL DEFAULT true;

-- ----------------------------------------------------------------
-- MULTIPLE LANGUAGES (v1.3.1). Additive: every existing row keeps 'English' and the
-- exam stays single-language unless multi_language_enabled is switched on.
-- ----------------------------------------------------------------
ALTER TABLE question_banks ADD COLUMN IF NOT EXISTS language VARCHAR(40) NOT NULL DEFAULT 'English';
ALTER TABLE exams ADD COLUMN IF NOT EXISTS multi_language_enabled BOOLEAN NOT NULL DEFAULT false;
-- A section (one subject from one bank) belongs to one language. With multi-language on, the same
-- subject can appear once per language; the candidate picks a language and only that language's
-- sections are served to them.
ALTER TABLE exam_sections ADD COLUMN IF NOT EXISTS language VARCHAR(40) NOT NULL DEFAULT 'English';
-- The language the candidate chose when the attempt was started (NULL for single-language exams).
ALTER TABLE exam_attempts ADD COLUMN IF NOT EXISTS language VARCHAR(40);
