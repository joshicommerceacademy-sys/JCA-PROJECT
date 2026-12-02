# Badal (22 Nov 2026)

1. Restart Exam -> "Submitted by flag" list: tab switch / full screen exit / developer tools mule auto-submit zhalelya
   candidate sathi "Restart Exam" button. Exam stop hot nahi toparyant. Click kelyavar exam submit zhali tithun suru hote
   (saved answers tase, submit veli shillak vel), roll number login list madhe parat disto.
2. Reports > Results > exam nivda > "Results of this exam" (highlight) -> navin page: candidate name + score.
   Name var click -> navin page: sagle questions, candidate cha option + correct answer; kontahi option select kara,
   "Save & Recalculate" -> result punha tayar hoto (negative marking sahit).
3. Reports > Registrations: exam name var click -> navin page, tithe fakt tya exam che candidate + menu bar madhe fakt
   "Change Candidate Password".
4. Bug fix / smooth: Neon idle connection tutlyane server crash hoycha (pool error handler), static files cache,
   Results search debounce, global error handler madhe code, unhandled error mule server band honar nahi.

## Version 1.1.0
5. Ek email anek exam la apply karu shakto, pan ekach exam la ekdach (schema.sql madhe badal, migrate chalvava lagel: `npm run migrate`).
6. Sagalya student pages var exam cha header (exam logo + naav) exam page sarkha, 30% motha; (c) kadhla.
   Exam page var photo/signature 40% mothe.
7. Pratyek page var ujvya bajula khali version (v1.1.0). Navin upload nantar "Update" button yeto.
   Version vadhvayla: `npm run version:bump` (kinva `-- minor`) nantar build/upload kara.
8. Speed: pages lazy-load, gzip, cache, DB indexes.

## Version 1.1.3
- Question Bank: bank cha navavar click -> tya bank che questions.
- Exam login password: navin option "Roll number" (password = candidate cha roll number).
- Dashboard var live date + time.
- Student exam pages: roll number page var khali ujvikade live time, baki exam pages var fakt date.
- Exam Schedule: "Registered Exam" ani "Exam Schedule" donhi veglya pages.
- Attendance: candidate nav (sadhya text sarkhe) var click -> timeline, reappear, last activity, Active/Idle/Not connected.
  (npm run migrate lagel: exam_attempts.last_mouse_at)

## Version 1.1.5
- Dashboard: date/time shejari notification bell (new registration, exam, suspicious activity). Suspicious madhe nav + roll number.
- Email: fakt hall ticket (verify nantar automatic / Hall Ticket page). Baki sagle email band (mailer.js madhe ek thikani).
  Registration alert mail ani 5-divsancha reminder mail band.
- Suspicious activity: tab switch / full screen exit / dev tools - warning ani auto-submit donhi record. Attendance > candidate page var disto.
- Live Monitor: Activity (Active/Idle) ani Internet (green Active / red Deactive) columns. Attendance candidate page madhun connection kadhla.
- Last Activity column Reappear ani Restart Exam list madhun kadhla; nav var click kelyavar candidate page madhe distey.
- Candidate page var "Answers given: n of total".
- Mobile: exam page header wrap (seat number disto), version label pill, photo/signature adjust.
  npm run migrate lagel (admin_notifications table).

## Version 1.1.6
- Live Monitor: candidate cha nav (sadhya text sarkhe) var click -> navin page: Activity (Active/Idle), Internet (green Active / red Deactive),
  roll number selected, logged in, exam started, reappear, last activity, submit time + reason, IP address, seat, answers given, suspicious activity.
- Live Monitor madhe nivdlela exam URL madhe rahto (Back kelyavar tochya exam var parat).

## Version 1.1.7
- Device IP: device (Mobile/Laptop, model, OS, browser) + local IP (jar browser deto) - Live Monitor candidate page var. Public IP vegla.
- Last activity = candidate cha last click/key/touch/answer (5-second heartbeat nahi).
- Hall ticket PDF: text photo khali jat nahi, instructions QR khali, font auto-fit; (c) kadhla.
- Registrations: "Exam Password" column (hall ticket tayar nasel tar "-").
- Notifications: pahilyavar (bell band kelyavar) delete.
- Suspicious activity: question number (Question N) notification + Attendance page var.
- Dashboard / Live Exam: exam khara start kelyachi vel seconds sahit (02:30:05); first candidate started pan seconds sahit.
- Exam page: screen wake lock (screen auto-off / dim hot nahi) - fakt exam chalu asatana.
- Verification Desk: Select Roll Number (roll + nav, type karun filter), photo/sign/Seat Allocated + Allow/Disallow;
  allow nantar roll number list madhun jato; search madhun kontahi candidate open; allowed asel tar fakt seat disto.
  npm run migrate lagel (last_click_at, device_info, local_ip).

## Version 1.1.8
- Exam password: list madhe column nahi; candidate cha navavar click kelyavar pop-up madhe "Exam password".
- Same exam parat schedule kelyavar (junya sagle schedule sampale astil tar): candidate navin schedule madhe jato,
  navin roll number, desk var parat Allow karava lagto, junya login/seat reset. Junya exam cha result tasach rahto.

## Version 1.1.9
- Registration: /student/register var exam nave list; exam navavar click -> tyacha form (/student/register/:id).
- Registered Exam (Exam Schedule): "Reg. No" ani "Roll No" Needed / Not needed buttons -> form var field distat.
- Registration number: ekda takla ki candidate sobat permanent save; parat takla ki purn mahiti (photo/sign sahit) form madhe apoap yete.
- Exam Schedule: "Roll number" - System generated / Registration number / Roll number entered by the candidate.
- Registrations > exam > menu > Edit Form: candidate chi nave + Edit.
- Junya schedule nantar parat schedule: candidate navin roll number + desk var parat Allow.
  npm run migrate lagel (registration_number, entered_roll_number, roll_number_source, indexes).

## Version 1.1.10
- Mail problem ("Google OAuth token refresh failed: Token has been expired or revoked"):
  * Settings > Email (Gmail): status + "Connect / Reconnect Gmail" button (token database madhe save, Render madhe copy nako) + "Send test email".
  * Token expire zala tar Hall Tickets error madhe "Reconnect Gmail" button ani bell madhe notification.
  * Access token cache (pratyek mail la navin token magat nahi), test email button block hot hota te fix.
  * Mul karan: Google Cloud > OAuth consent screen "Testing" mode (7 divsat token expire). "Publish app" kara.
  * Render env: GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GMAIL_USER, GOOGLE_REDIRECT_URI (=https://SITE/api/email/google/callback).
- Registration form: Registration number shejari "New registration" button -> system registration number (JCRyy00001) deto ani email karto.
  npm run migrate lagel.

## Version 1.1.11
- Passing Marks: ata marks madhe (100 chi limit nahi). Exam create/edit madhe "Passing Marks". Candidacha marks tyapekshा kami asel tar result "Failed".
  Junya exams (passing marks nahi) pahilya sarkhe percentage ne. Section madhe questions chi limit 100 -> 5000.
  npm run migrate lagel (exams.passing_marks).
- Track Your Application: "Find tracking number" -> mobile number kiwa Gmail takla ki nav + tracking number (fakt te dogh).
- Exam select kelyavar Select Roll Number page full screen madhe.
- Render deploy: build madhe client chi dev tools (vite) install hotat, build type errors var thambat nahi, Node 22.12, render.yaml root la.

## (version 1.1.11 - badalla nahi)
- Question madhe table: Question Bank > question form > "Insert table" (rows/columns/heading). Exam page var khara table distoy.
- Exam page var Calculator (Exam Schedule madhe "Calculator" switch, create ani edit).
- Dashboard: batch cha vel = exam khara start kelyacha vel (seconds sahit), scheduled vel nahi.
- Live Exam page: "Batch started"; batch stop zalyavar "Result process" (total candidates, started/stopped, time taken,
  result pulled at, Successful) ani khali "Question bank" (pulled at, questions used - section/bank nusar).
  npm run migrate lagel (calculator_allowed, questions_pulled_at, results_pulled_at).
