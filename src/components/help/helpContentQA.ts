/** Page-specific Q&A help content for the contextual help panel. */

export interface HelpQA {
  title: string;
  description: string;
  questions: { q: string; a: string }[];
}

export const PAGE_HELP_QA: Record<string, HelpQA> = {
  "/": {
    title: "Dispatch Command",
    description: "Live operations view: every active truck, every run, real-time trip status.",
    questions: [
      { q: "What is this page for?", a: "It is your live operations view. Every active truck, every assigned run, and the real-time status of each trip from dispatch through completion." },
      { q: "How is the page laid out?", a: "Top: date navigation and a Report Incident button. Then Pending Crew Cancellations (when present), Patient Alerts, the general Alerts panel, the Failed Calls banner, and the Communications section. Below that is the Trucks grid with one TruckCard per truck. Use Expand All / Collapse All to see every run at once." },
      { q: "How do I know if a run is on time?", a: "Each run card carries an on-time badge. Late means the crew has not tapped the first PCR timestamp and the scheduled pickup time has passed. The hold timer on the card shows how long the crew has been on scene or at destination." },
      { q: "How do I reassign a run to a different truck?", a: "Open Scheduling and drag the run to another truck. Dispatch Command shows the current assignments but does not offer a reassign action." },
      { q: "What does the Communications section do?", a: "It lists active runs and gives you Call Patient and Call Facility buttons to queue an automated delay-notification call. The message is pre-filled with patient name, pickup time, and your ETA. Failed calls also show as a red banner above." },
      { q: "What do the alert colors mean?", a: "Green is informational and auto-dismisses. Yellow needs attention but is not urgent. Red requires dispatcher acknowledgement before it clears (missing inspections, flagged safety issues, etc.)." },
      { q: "How do I handle a cancellation?", a: "Cancelled runs appear in the Pending Cancellation panel. Resolve each one by confirming the cancellation or reassigning the run before it clears from the board." },
      { q: "What is Report Incident at the top?", a: "It opens the incident report form so dispatch can log a field event (refusal, near-miss, equipment failure, exposure) directly without waiting for the crew to file it." },
    ],
  },

  "/dispatch": {
    title: "Dispatch Command",
    description: "Live operations view: every active truck, every run, real-time trip status.",
    questions: [
      { q: "What is this page for?", a: "It is your live operations view. Every active truck, every assigned run, and the real-time status of each trip from dispatch through completion." },
      { q: "How is the page laid out?", a: "Date navigation and Report Incident at the top, then Pending Crew Cancellations, Patient Alerts, Alerts, Failed Calls banner, Communications, and the Trucks grid. Expand All / Collapse All toggles every TruckCard at once." },
      { q: "How do I know if a run is on time?", a: "Each run shows an on-time badge. Late means the scheduled pickup time has passed without the first PCR timestamp. Hold timers show wait time at scene or destination." },
      { q: "How do I reassign a run?", a: "Open Scheduling and drag the run to another truck. Run cards on this board expand for details; they do not offer reassignment." },
      { q: "What does the Communications section do?", a: "Active runs with Call Patient / Call Facility buttons. The automated call is pre-filled with patient name, pickup time, and ETA. Failed calls appear in the red banner above the section." },
      { q: "What do the alert colors mean?", a: "Green is informational. Yellow needs attention. Red requires acknowledgement before it clears (missing inspection, flagged safety issue, unconfirmed cancellation, etc.)." },
      { q: "How do I handle a cancellation?", a: "Resolve each entry in the Pending Cancellation panel by confirming or reassigning. Unresolved cancellations stay on the board." },
      { q: "What is the Report Incident button?", a: "Opens the incident form so dispatch can log a field event directly when the crew cannot." },
      { q: "What is the bell icon in the top bar?", a: "The Notification Center. It collects everything that used to live as red number badges on the sidebar — Patient Not Ready alerts, failed calls, denial-recovery items, override events, PCR kickbacks, schedule changes, system announcements. Red dot = Action Required (stays until clicked). Grey dot = FYI (auto-clears after 7 days). Blue dot = system message. Clicking a row jumps you to the page where you can act on it." },
    ],
  },

  "/scheduling": {
    title: "Patient Runs & Scheduling",
    description: "Build each day by assigning runs to trucks before dispatch goes live.",
    questions: [
      { q: "What is this page for?", a: "Build the day before it starts. Drag runs from the pool onto trucks, set exceptions, and confirm assignments. Once the day is built, Dispatch Command manages it live." },
      { q: "Week view vs. day view?", a: "Top buttons switch between them. Week view is where you copy crew assignments forward across days. Day view is where you build that single day, add A and B legs, and reassign runs." },
      { q: "How do I assign a run to a truck?", a: "Drag any run card from the Run Pool onto a truck column. You can also reorder runs within a truck by dragging up or down." },
      { q: "What is the Run Pool?", a: "All unassigned runs for the selected day. The system pre-generates A and B legs from recurring patient schedules (dialysis days, outpatient appointment days). You can also add one-off runs with the A Leg and B Leg buttons." },
      { q: "What does Auto-Fill from Templates do?", a: "It generates A and B legs from your recurring patient schedules for the selected date and drops them in the unassigned pool. Run it once each morning, then assign." },
      { q: "Why is a run flagged unsafe?", a: "The safety check compares what the patient needs (bariatric stretcher, oxygen, stair chair, ALS-trained crew) against what the assigned truck and crew have. Mismatches are flagged before dispatch ever sees them." },
      { q: "What is Copy Crew Assignments Forward?", a: "From week view, copy this week's crew layout into a target week you select. Existing assignments are preserved; scheduled runs and patient legs are not copied." },
      { q: "What does the exception dialog do?", a: "Edit a single run's date, pickup time, pickup location, destination, or notes without changing the recurring series. Moving its date returns it to that day's pool." },
      { q: "What does Suggest trucks do?", a: "Click the sparkle icon on an unassigned run. Crewed trucks are ranked for that run with short reasons, and unsafe or conflicting trucks are listed as not suitable. It never assigns; you still drag the run." },
      { q: "What does Check impact show?", a: "Before you save a new run: whether a crewed truck can take it cleanly (coverable), which runs it would push late, and the least-bad truck. Hard appointments are protected first, then waiting return trips; flexible runs yield. It is advisory and never blocks saving." },
      { q: "How are the times estimated?", a: "Trip length comes from this patient's past trips when there are at least 5, otherwise the planned length or a default. Travel between linked facilities is a rough straight-line minimum, not a real drive time or ETA, so treat 'can't get there in time' as a warning, not a route." },
      { q: "What does 'Facility linked' mean?", a: "You picked the pickup or destination from your facility list, so the run points at that facility record instead of free text. Home addresses stay as plain text on purpose." },
    ],
  },

  "/trips": {
    title: "Trips & Clinical",
    description: "Every completed run as a trip record: documentation status, mileage, billing readiness.",
    questions: [
      { q: "What is this page for?", a: "The full ledger of completed runs. Every trip shows its documentation status, mileage, billing readiness, and PCR state. This is where billing reviews trips before they become claims." },
      { q: "What are the status filters at the top?", a: "Pills filter the table by status (All, In Progress, Completed, etc.). Use them to focus on what needs work without resorting tables." },
      { q: "How does a trip move to billing?", a: "Automatically once the crew submits the PCR and required documentation is complete. You can also push it manually with Ready for Billing if you have resolved every blocker." },
      { q: "What does the Clean badge mean?", a: "Clean means all documentation is present and a clean claim can be generated. Blocked means something is missing — click the trip to see exactly what." },
      { q: "How do I view or edit the PCR for a trip?", a: "Click Edit on the trip row to open the trip detail dialog. From there you can view every PCR field, timestamps, vitals, signatures, and attached documents. Admins can also open a submitted PCR for targeted correction." },
      { q: "What does the status history show?", a: "Every status change the trip went through, who made it, when, and what changed from and to. This is your audit trail." },
      { q: "Can I export?", a: "Yes. Export CSV at the top dumps every visible trip based on your current filter." },
    ],
  },

  "/billing": {
    title: "Billing & Claims",
    description: "Turn completed trips into paid claims. Review, submit, track payments, work denials.",
    questions: [
      { q: "What is this page for?", a: "Completed trips become paid claims here. You review each claim, clear anything holding it, send claims to payers, and follow payments and denials." },
      { q: "What are the tabs on this page?", a: "Four: Claims Board (default), Charge Master, Missing Money, and Payer Directory. The toolbar also has link-buttons for 837P Export and 835 Import — those open dedicated pages, not tabs." },
      { q: "What is on the Claims Board?", a: "Every claim, filtered by date, payer and status, under Needs Review, Ready to Bill, Submitted, Paid, Denied or Needs Correction. The toolbar has Check for payments (refreshes the board with payments that have arrived), Scan missing (looks for completed trips with no claim), Sync from trips (pulls in newly completed trips), Refresh and Export CSV." },
      { q: "How do I submit a claim?", a: "Clear any hold shown on the claim, then move it to Ready to Bill. Submit Claims to Payers sends every claim in Ready to Bill that passes all checks. Claims go out through PodDispatch's own clearinghouse account; your company has nothing to connect and no login to enter. 837P Export opens the page where you can download the claim file for your records." },
      { q: "What does Blocked mean?", a: "The claim cannot go out yet because something required is missing, for example an incomplete pickup or drop-off address, a missing PCS, or no insurance plan picked on the patient. The claim shows the reason in plain words and a link to where you fix it." },
      { q: "What is on the Charge Master tab?", a: "Your rate table for each payer (Medicare, Medicaid, Commercial, Self-Pay, Default). Add Rate opens the rate dialog. If you change a rate while orphan claims exist, the orphan warning dialog asks how to apply it." },
      { q: "What is the Missing Money tab?", a: "The five-category scanner that finds revenue you may have left on the table — unbilled completed trips, claims missing modifiers, underpayments versus contract, expired timely-filing windows, and secondary opportunities you have not generated yet." },
      { q: "What is the Payer Directory tab?", a: "The list of payers PodDispatch supports, shared by every company and read-only. You do not enter payer IDs. You can add your own contacts and notes for a payer. If a patient's plan is not on the list, tell PodDispatch support so it can be added." },
      { q: "What is the Submission Pipeline strip?", a: "Live status of the claims you have sent: queued, accepted, rejected and paid. The Submission Queue Errors panel below it lists anything that was sent back." },
      { q: "What does the 835 Import button do?", a: "Opens the Remittance Import page. Payment files normally arrive on their own; use this page to upload one by hand. Each line is matched to one of your claims, payments are posted, denial codes are put in plain words, and anything that cannot be matched is held for review." },
      { q: "What does a denial code mean?", a: "Each denial code is translated to plain English in the claim detail. CO-45 means the payer reduced the charge to their allowed amount (no action). CO-16 means missing information — fix the documentation and resubmit through the Denial Recovery flow." },
      { q: "How do secondary insurance opportunities work?", a: "After Medicare pays (typically 80%), if the patient has secondary coverage on file the claim flags a secondary opportunity. Generate Secondary Claim builds the crossover automatically." },
      { q: "What is the bell icon in the top bar?", a: "The Notification Center. Billing-side items land here automatically — new completed trips ready to claim, denials and rejections, payment-posted notices, secondary-coverage opportunities, claim-creation failures, plus any system announcements. Clicking a row takes you straight to the claim or trip that needs you." },
    ],
  },

  "/compliance": {
    title: "Compliance & QA",
    description: "Documentation quality, vehicle inspections, incidents, overrides, claim failures, payer rules.",
    questions: [
      { q: "What is this page for?", a: "Your full compliance dashboard. Everything an auditor or surveyor will ask for lives in one of the tabs here." },
      { q: "What are the tabs on this page?", a: "Seven: QA Queue, Incidents, Overrides Log, Claim Failures, Compliance Vault, Payer Rules, and Vehicle Inspections." },
      { q: "What is the QA Queue?", a: "Trips that anomaly detection or kickback rules flagged for human review. Resolving them produces audit-defensible claims. Run Auto-Flag at the top to re-scan all completed trips." },
      { q: "What are red flags vs. yellow flags?", a: "Red flags block claims (missing medical necessity, no crew signature, missing timestamp). Yellow flags are consistency warnings that need review but do not auto-block (simultaneous timestamps, odometer mismatch)." },
      { q: "What is the Incidents tab?", a: "Every incident reported from the field — crew, dispatch, admin. Open one to see the form, attachments, and resolution. New incidents can be filed here directly with the Report Incident form." },
      { q: "What is the Overrides Log tab?", a: "Every safety override and billing override that anyone in your company has approved, with reason text and timestamp. Same data the system Override Monitor sees, scoped to your company." },
      { q: "What is the Claim Failures tab?", a: "Trips whose PCR was submitted but no claim record was created. Each row shows the error; retry claim creation or dismiss the failure after investigating." },
      { q: "What is the Compliance Vault tab?", a: "Document storage for licenses, BAAs, DPH inspection certificates, COIs, policies. Upload, version, and retrieve when an auditor asks." },
      { q: "What is the Payer Rules tab?", a: "Documentation requirements per payer (Medicare, Medicaid, facility contracts, cash). These rules drive the billing-gate checks and the required-field indicators inside the PCR." },
      { q: "What is the Vehicle Inspections tab?", a: "Completed daily pre-trip inspections from the crew. Filter by date and truck, see which items were marked missing, view dispatcher acknowledgements. Export CSV for audit packets." },
    ],
  },

  "/patients": {
    title: "Patients",
    description: "Patient directory: every patient your company transports lives here.",
    questions: [
      { q: "What is this page for?", a: "Your patient directory. Every patient must have a record here before they can be scheduled." },
      { q: "How do I filter the list?", a: "Use the status dropdown above the table (Active, In Hospital, Out of Hospital, Vacation, Paused) plus the search box. Pagination is at the bottom." },
      { q: "What are the toolbar tools?", a: "Add Patient opens the full add/edit dialog. Verify Insurance, at the top, runs a real-time eligibility check for owners and billers; it is greyed out when real-time checks are not switched on for your company. Export CSV downloads every filtered patient. Bulk Delete removes selected patients after a confirmation." },
      { q: "What goes in the patient dialog?", a: "Transport type, pickup address, dropoff facility, mobility, weight, primary and secondary insurance plan (picked from the shared payer list, with the member ID), ICD-10 codes (via the picker), document attachments, schedule days (MWF, TTS, custom), and schedule overrides. Anything missing here shows later as a hold on the claim." },
      { q: "What is PCS on File?", a: "Physician Certification Statement. Medicare requires an active PCS for recurring non-emergency transport (dialysis especially). Toggle it on when you have the signed PCS and upload the document in the Documents section of the dialog." },
      { q: "What is a Standing Order?", a: "Physician authorisation for recurring transport on a regular schedule. Simplifies dialysis and other repeat-trip scheduling." },
      { q: "What does the Special Equipment field do?", a: "Flags the safety needs (Bariatric Stretcher, Extra Crew, Lift Assist, Other) used by the scheduling safety check to confirm the assigned truck and crew are capable." },
      { q: "What is the Patient View dialog vs. Edit?", a: "Clicking the row opens the read-only Patient View dialog (good for crew or biller reference). The pencil icon opens the full edit dialog. The Claim Timeline drawer is also available from the patient context to see every claim tied to them." },
      { q: "What is the Upstream Readiness panel inside edit?", a: "It tells you whether the patient is set up cleanly enough to generate a clean claim — missing fields are listed there so you can fix them before scheduling." },
    ],
  },

  "/employees": {
    title: "Employees",
    description: "Manage your team: add employees, assign roles, control access.",
    questions: [
      { q: "What is this page for?", a: "Roster of every person with access to PodDispatch. Add employees, assign roles, reset passwords, deactivate departures." },
      { q: "What roles are available?", a: "Owner: full access including subscription, NPI/EIN, and owner promotion. Manager: broad admin across operations, scheduling, billing, compliance — but cannot change the subscription, edit NPI/EIN, or promote an owner. Dispatcher: dispatch board, scheduling, patients, trucks, employees. Biller: claims, billing workflows, compliance, view-only patient/facility data. Crew: only the crew UI for their assigned runs. Certified admins (Owner/Manager/Dispatcher/Biller) can also enter the crew UI directly without a separate account." },
      { q: "How do I add an employee?", a: "Click Add Employee, fill in name, email, phone, role, and certification level. They receive an invitation email with a password-set link." },
      { q: "A crew member forgot their password — what now?", a: "Open the menu on their row and choose Reset password. A reset email goes to their registered address with a link to set a new password." },
      { q: "Where do I see what email they log in with?", a: "The Email column on the table is the login address and where every system notification goes." },
      { q: "How do I deactivate someone who has left?", a: "Edit the row and set status to Inactive. They lose access immediately. All their historical records are preserved." },
      { q: "Are there limits?", a: "Yes. Up to 4 admin-class users (Owner/Manager/Dispatcher/Biller combined) and 30 crew per company." },
    ],
  },

  "/reports": {
    title: "Reports & Metrics",
    description: "Operational and financial performance across four lenses.",
    questions: [
      { q: "What is this page for?", a: "Your performance summary. Trip volume, billing completion, on-time performance, AR aging, and revenue cycle health — all in one place." },
      { q: "What are the tabs?", a: "Four: Overview (KPI summary cards), OTP & Risk (on-time performance charts and risk flags), AR Aging (aging buckets table), Revenue Cycle (trend charts)." },
      { q: "What does Billing Complete Rate mean?", a: "Percentage of completed trips with a Ready to Bill, Submitted, or Paid claim. A low rate means completed trips are missing claims in those billing statuses." },
      { q: "What does Late Pickup Rate mean?", a: "Percentage of runs where the crew arrived more than 15 minutes after the scheduled pickup time. A high rate often points to scheduling or routing problems." },
      { q: "What does AR Aging show?", a: "How long submitted claims have been waiting for payment, bucketed 0–30, 31–60, 61–90, and 90+ days. Anything past 60 days should be on the follow-up queue." },
      { q: "What does Utilization mean?", a: "Trip volume relative to the busiest truck. If the busiest truck has 8 trips and another has 6, that truck shows 75% utilization." },
      { q: "How do I change the date range?", a: "Date range selector at the top: Today, This Week, This Month, or Custom." },
    ],
  },

  "/owner-dashboard": {
    title: "Command Center",
    description: "30-second business health check: today's operations, money, denials, gaps.",
    questions: [
      { q: "What is this page for?", a: "Your 30-second business health check. Six cards summarise the most important things happening today so you know whether things are normal or something needs attention." },
      { q: "What are the cards I see?", a: "Today's Operations (trips, trucks, inspections), Money Coming In (90-day claims + month collected), Denials this month, Secondary Opportunities, Denial Recovery action list, and Documentation Gaps. Each card has a button that drills into the source page (Billing, Trips, Compliance)." },
      { q: "What is the status line at the top?", a: "Plain-English summary of the day. Green is normal. Yellow needs attention but is not urgent. Red means action is required today." },
      { q: "What are Secondary Opportunities?", a: "Claims where a patient has secondary insurance that could recover more revenue beyond what Medicare or Medicaid paid. Click the card to jump straight to those claims and generate the secondary." },
      { q: "What does Documentation Gaps show?", a: "Trips that are complete but have PCR issues blocking them from billing. Resolve these quickly to keep revenue from sitting." },
      { q: "Why is Money Coming In showing zero?", a: "Either no claims have been submitted yet or every submitted claim has already been paid or denied. The page only counts open submitted claims." },
    ],
  },

  "/trucks": {
    title: "Trucks & Crews",
    description: "Configure your fleet and assign crews to trucks day by day.",
    questions: [
      { q: "What is this page for?", a: "Two things in one page: configure trucks (equipment, inspection checklist, OOS dates) and assign crews to trucks day by day on the weekly calendar." },
      { q: "How is the page laid out?", a: "Trucks section at the top with the truck list. Crew Assignments section below with the weekly calendar grid. Use the week navigator at the top of the calendar to move between weeks." },
      { q: "How do I add a truck?", a: "Add Truck button. Enter the name and vehicle ID. Then click the truck to set equipment flags (bariatric stretcher, oxygen, etc.) and the inspection checklist template." },
      { q: "What is Rated patient weight?", a: "The most a truck is rated to carry, in lbs. Truck suggestions skip trucks for a patient over that number. Leave it blank and the weight check is skipped." },
      { q: "What equipment flags matter most?", a: "Bariatric Stretcher is the most important because it determines whether bariatric patients can be assigned to that truck. Other equipment is verified through the daily pre-trip inspection." },
      { q: "What is the vehicle inspection configuration?", a: "Each truck has a template where you choose which items from the Georgia DPH checklist crew must verify before each shift. The gate toggle blocks PCR access for that truck until the inspection is submitted that day." },
      { q: "How do I assign crew to a truck?", a: "Hover the truck/day cell on the calendar, click Assign, and pick up to three crew members (M1/M2/M3). The system blocks the same employee from being double-booked across two trucks on the same day. An optional 45-minute gap check between back-to-back runs can be switched on under Company Settings, On-Time Settings; it is off by default." },
      { q: "What is Extend Schedule Forward?", a: "Roll a known-good week of crew assignments forward 1 month, 3 months, or to the end of the year, matching by weekday or by every-day pattern. Saves rebuilding rosters every Monday." },
      { q: "How do I mark a truck Out of Service?", a: "Mark Down on the truck row. Pick Down-Maintenance or Down-Out of Service, set a date range, and add a reason. The truck is blocked from new assignments for those dates; existing runs must be reassigned manually in Scheduling." },
    ],
  },

  "/settings": {
    title: "Company Settings",
    description: "Operational defaults that change how the rest of the system behaves.",
    questions: [
      { q: "What is this page for?", a: "Company-wide settings: how late a pickup can be before it counts as late, service time defaults used by the timing checks, facility dwell times, fleet tracking, session security, data retention and outbound caller ID, plus a test-email button. There is no clearinghouse to set up; PodDispatch handles claim submission for every company." },
      { q: "What is the On-Time grace window?", a: "How many minutes after the scheduled pickup time a run can arrive before it is flagged Late on the dispatch board and reports. Pick 15, 30, or 45 minutes based on how strict your definition is." },
      { q: "What is the 45-minute run-gap toggle?", a: "Optional warning that flags back-to-back runs on the same truck scheduled less than 45 minutes apart. Off by default for every new company. Turn it on if you want a heads-up before tight runs are scheduled; the On-Time tracker still catches the consequences either way." },
      { q: "What are the service time defaults?", a: "Load time, unload time, facility delay buffer, dialysis B-leg buffer, and discharge buffer. The scheduler uses these to calculate whether a new run will fit on a truck without colliding with adjacent runs. Tune them to match how long your crews actually take on scene." },
      { q: "What does the session timeout do?", a: "When enabled, users are automatically logged out after 30 minutes of inactivity, with a 5-minute warning. This is a HIPAA workforce control. Disabling it is flagged as a compliance risk and is not recommended." },
      { q: "What is the data retention policy?", a: "PodDispatch retains records for 10 years, meeting or exceeding Medicare and state requirements. This setting documents your declared retention commitment for audits; no records are auto-deleted by the system. Only Owners can change it." },
      { q: "What are the system limits?", a: "Operational caps: up to 4 admins, 30 crew, 30 trucks, and 10 runs per truck. The overload threshold (8 runs per truck) is what turns a truck yellow or red on the Daily Ops Snapshot. These are platform-enforced and not editable." },
      { q: "What is the Verified Caller ID?", a: "The phone number (E.164, like +15555550123) that automated outbound calls to patients and facilities appear to come from. You must verify the number with our calling provider first. Blank means the platform's default outbound number is used." },
      { q: "What is the test email button?", a: "Sends a transactional test email to your own address so you can confirm deliverability and preview the sender name your crews, patients, and facilities will see. Useful right after onboarding or when a crew member reports missing invites." },
    ],
  },

  "/crew-dashboard": {
    title: "Crew Workspace",
    description: "Today's run sheet for your truck. Start runs, tap times, raise issues.",
    questions: [
      { q: "What is this page for?", a: "Your shift home. Every run assigned to your truck for today in order, who your partner is, plus tap-to-record timestamps, PCR access, and the buttons to raise issues to dispatch." },
      { q: "Why don't I see any runs?", a: "You will only see runs when you are crewed on a truck for today and that truck has runs in Scheduling. If you switched trucks mid-shift, ask your dispatcher to update Trucks & Crews." },
      { q: "How do I start a run?", a: "Tap the time buttons in order on the run card: Dispatched, En Route, On Scene, Patient Contact, Transporting, At Dest, In Service. Times must be in order; out-of-order taps are blocked." },
      { q: "What do Patient Not Ready and Facility Delay do?", a: "They start a documented hold timer so dispatch knows why you are waiting. Add a short note (e.g. patient still in dialysis), confirm, and dispatch sees the red alert on their board immediately. Cancel Hold ends the timer when the wait ends." },
      { q: "What is the Cancel button on a run?", a: "Opens the cancel-trip dialog with a reason text field. After confirming, the cancellation documentation form opens automatically so the trip is properly closed out instead of needing a full PCR." },
      { q: "What is Report Incident?", a: "Log anything that happened in the field that should be on the record — patient refusal, equipment failure, near-miss, safety concern, exposure. Dispatch sees these live and they are kept in the compliance record." },
      { q: "What does the Emergency Event button do?", a: "If a non-emergency transport turns into an emergency, tap it and confirm. You have 120 seconds to cancel an accidental trigger; after that it escalates to dispatcher and is logged as an emergency incident." },
      { q: "Why is the PCR button locked on a run?", a: "The PCR opens once you tap At Patient. If your truck requires a pre-trip inspection, you also have to submit it on the Checklist tab before any PCR will open." },
      { q: "What is the bell icon in the top bar?", a: "Your Notification Center. Anything dispatch sends you shows up here — schedule changes for today, a run added or reassigned to your truck, a PCR kicked back for correction, emergency acknowledgements, and any system announcements from PodDispatch. Red dot needs your attention; tap a row to jump to the run or PCR." },
    ],
  },

  "/crew-patients": {
    title: "Patients (Crew View)",
    description: "Read-only patient lookup so you know what to expect before pickup.",
    questions: [
      { q: "What is this page for?", a: "Quick reference for patients on your truck's runs today. Use it before pickup to check mobility, oxygen, bariatric flags, payer, and special notes." },
      { q: "Can I edit a patient here?", a: "No. The crew view is read-only. If something is wrong, tell dispatch or the office so they can update it in the admin Patients page." },
      { q: "How do I find a patient quickly?", a: "Search box at the top matches patient names or one-off rider names." },
      { q: "What do the icons on the patient card mean?", a: "Droplets = dialysis transport. Weight = bariatric. Accessibility = mobility needs (wheelchair, stretcher, lift assist). Stethoscope = oxygen or specialty equipment required." },
      { q: "How do I see insurance?", a: "Expand the patient card. Primary insurance and member ID are hidden in the collapsed view to keep PHI off-screen." },
    ],
  },

  "/my-schedule": {
    title: "Crew Schedule (Crew View)",
    description: "Your upcoming runs across the week. See what is on the truck before the day starts.",
    questions: [
      { q: "What is this page for?", a: "Every run assigned to a truck you are crewed on, day by day, current and upcoming weeks. Plan your shift and resume PCRs you already started." },
      { q: "How is it laid out?", a: "Week navigator at the top, then a 7-day picker row. Partner name shows in a banner. Each day lists run cards with leg type (A or B), patient name, pickup time, transport type, and pickup → destination." },
      { q: "How do I resume a PCR I started earlier?", a: "On any run with a saved-in-progress PCR you see Continue. Click it and the PCR opens exactly where you left off. Run cards also show Start (not started) and View (completed) depending on state." },
      { q: "Why is a run greyed out?", a: "You are no longer assigned to that truck on that day, or the run has been cancelled. The card stays visible so you can see what was on the schedule." },
      { q: "Why does a run show a different time than I remember?", a: "Dispatch applied a one-time exception for that date (different pickup time, address, or note) without changing the patient's recurring schedule. The card always shows the time dispatch wants you to use." },
      { q: "How do I find out if dispatch changed my schedule?", a: "Open the bell icon in the top bar — that's the Notification Center. Schedule changes, added runs, and cancellations land there with a link straight to the affected day. Red dot means something needs your acknowledgement." },
    ],
  },

  "/crew-schedule": {
    title: "Crew Schedule Delivery",
    description: "Push today's run list to crews: copy/text, email, or one-day share link.",
    questions: [
      { q: "What is this page for?", a: "The admin delivery surface for getting today's schedule into crew hands. Pick a truck and date, then copy the formatted run list to paste into a text, email it to the assigned crew, or mint a one-day share link the crew opens without logging in." },
      { q: "How is it laid out?", a: "Three cards: Schedule Date (calendar picker with Back to Today), Daily Schedule Text (truck select + Copy and Send Email), and Backup Access Link (truck select + generate/copy link)." },
      { q: "How is this different from the crew Schedule page?", a: "The crew Schedule page is read-only and shows crew their own runs. This admin page packages and pushes the schedule outward. Crews never see this page; only owners, managers, and dispatchers do." },
      { q: "What does Copy do?", a: "Formats the truck's runs for the selected date into clean text — pickup times, patient names, addresses, return legs, flags — ready to paste into SMS, Slack, or any messenger. The system does not send the text for you; you stay in control of which number receives it." },
      { q: "What does Email Schedule do?", a: "Sends the formatted run list to one recipient, prefilled from the first assigned crew member with an email. You can change it, for example to a relief driver. Sends are logged in Email Activity." },
      { q: "What is the Backup Access Link?", a: "A one-day, one-truck URL (under /crew/:token) that opens the daily run sheet without login. Use it when a crew member is on a personal device, hasn't been onboarded yet, or has lost access. Each link is for one truck on one day; revoke it to block access early." },
      { q: "Why is a truck missing from the dropdowns?", a: "Trucks marked Out of Service are excluded — you cannot send a schedule for a truck that should not run. Restore the truck in Trucks & Crews to make it selectable." },
      { q: "Can I text the schedule to crew?", a: "Direct outbound SMS from the platform is not available. Use Copy and paste into your messenger, or use Send Email." },
      { q: "Can I send tomorrow's schedule today?", a: "Yes. The date picker covers the entire scheduling window (about 13 months out). Crews receive whatever is on the board for that date at the moment you send." },
    ],
  },

  "/crew-checklist": {
    title: "Pre-Trip Inspection",
    description: "Daily Georgia DPH vehicle and equipment check, required before patient contact.",
    questions: [
      { q: "What is this page for?", a: "Your daily pre-trip inspection for the truck you are crewed on today. Mark each item OK or Missing and submit. The record is kept for compliance audits." },
      { q: "Do I have to do it every day?", a: "Yes, once per truck per day. Switching trucks mid-day means the new truck needs its own inspection. Your dispatcher sees a red badge on the Checklist tab until it is submitted." },
      { q: "What if I mark something Missing?", a: "Add a short note describing what is missing or broken. The inspection still submits, but dispatch is alerted and the item shows in the Vehicle Inspections compliance log. Severely missing items may block runs until they are fixed." },
      { q: "Why is the checklist locked?", a: "You are not currently crewed on a truck for today, or your admin has not enabled the inspection for your truck. Talk to dispatch — assignment is set in Trucks & Crews." },
      { q: "Can I redo today's inspection?", a: "No. Once submitted the record is final for audit reasons. If something changed mid-shift, file it as an Incident Report from the dashboard." },
    ],
  },

  "/pcr": {
    title: "Patient Care Report (PCR)",
    description: "Document the transport: times, vitals, assessments, signatures, narrative.",
    questions: [
      { q: "What is this page for?", a: "The patient care report for a single run. Fill in times, vitals, assessment, equipment used, signatures, and narrative. When complete and signed it locks and the trip moves to billing." },
      { q: "How is it laid out?", a: "A vertical stack of cards. The cards shown depend on the transport type and payer for this run — only what is relevant for this trip appears, so you fill in less. Each card has a completion badge; locked cards show the LockedSectionOverlay until their preconditions are met (e.g. pre-contact lock lifts at At Patient time)." },
      { q: "Why are some sections greyed out?", a: "Cards are turned on or off by transport type (dialysis, IFT, emergency, etc.) and payer. Anything that does not apply is hidden so you only see what you need." },
      { q: "Why is a field showing red?", a: "Red means required for this transport/payer and still empty. Pre-Submit will block submission until every required field is filled and timestamps are in order." },
      { q: "What is the Kickback Checklist?", a: "It appears only on a PCR the office has sent back for correction. It lists what needs fixing; work through it and resubmit." },
      { q: "What is the Vehicle / Unit field?", a: "Pre-filled with your truck name when the PCR opens. You can edit it but it should match the truck in the system so the narrative and inspection record line up." },
      { q: "Why is At Destination locked?", a: "You have to record at least one set of vitals before At Destination unlocks. This is the documentation gate that makes sure the trip was properly assessed." },
      { q: "How do signatures work?", a: "Each crew member on the truck signs their own crew signature, then you collect a patient or representative signature. Refusal-to-Sign and Partner Sign Here modals appear automatically when required by payer rules." },
      { q: "What does the Cancellation button do?", a: "If the transport did not happen (no-show, refusal, sent on another vehicle), open the cancellation form. Pick the reason, capture documentation, and the trip is closed out instead of needing a full PCR." },
      { q: "Can I correct a PCR after submission?", a: "Only admins can re-open a submitted PCR. They use the targeted PCR Correction workflow, which requires a reason and is fully audit-logged." },
    ],
  },

  "/crew/:token": {
    title: "Daily Run Sheet (Share Link)",
    description: "Daily run list opened via share link — requires crew login.",
    questions: [
      { q: "What is this page for?", a: "A daily run sheet opened from a one-day share link your dispatcher sent. Sign in to your crew account first if you are not already logged in." },
      { q: "Can I tap times and open a PCR?", a: "Yes. The share link supports the same time taps, alerts, and PCR access as the logged-in Crew Dashboard. It is scoped to one truck for one day." },
      { q: "The link says expired — what now?", a: "Share links are issued per day. Ask dispatch for today's link, or sign in to your crew account at the login page." },
    ],
  },

  "/facilities": {
    title: "Facilities",
    description: "Directory of every dialysis center, hospital, SNF, and other pickup/dropoff site.",
    questions: [
      { q: "What is this page for?", a: "Your facility directory. Every dialysis center, hospital, SNF, ALF, clinic, or residence you pick up from or drop off at. Patients and runs reference these records, so keeping them up to date keeps addresses, contacts, and contracted rates consistent everywhere." },
      { q: "What facility types are supported?", a: "Six standard types: Dialysis (with Hospital-based G / Freestanding J / Unknown D subtypes), Hospital, SNF / Nursing facility, Outpatient Specialty, Assisted Living, and Private Residence. Each carries its own clinical and financial metadata that flows into scheduling and billing." },
      { q: "What does the patient count column show?", a: "How many patient records currently use this facility as their dropoff or treatment site. Use it to spot unused facilities before deleting." },
      { q: "What are the contract payer type and rate type?", a: "If the facility pays you directly under a contract (rather than billing Medicare/Medicaid per patient), set the contract payer and rate type here. These drive which rate is applied on the Charge Master when claims are generated for runs to this facility. Invoice preference (Per Trip / Weekly / Monthly) controls how often facility invoices are produced." },
      { q: "How do I deactivate a facility?", a: "Edit it and toggle Active off. Inactive facilities are hidden from new patient assignments and run creation, but historical trips and patient records that reference them are preserved." },
      { q: "Can I delete a facility?", a: "Yes, using the trash icon and a destructive confirm. Facilities still referenced by active patients should be deactivated, not deleted, to keep historical records intact." },
    ],
  },

  "/migration": {
    title: "Migration & Import",
    description: "Bring patient and facility records from your old system into PodDispatch.",
    questions: [
      { q: "What is this page for?", a: "The migration hub for moving off your old dispatch or billing system. Bulk-import data from CSV, run a guided quick-start, operate in parallel-run mode while you cut over, and review every past import." },
      { q: "What are the tabs?", a: "Four: Import Data, Quick Start, Parallel Run, and Import History." },
      { q: "What is the Import Data tab?", a: "Upload a CSV, map its columns to PodDispatch fields, preview with duplicate and data-quality warnings, then commit. Each import is logged so you can see what was added, skipped, and flagged. A Start-Forward Mode banner appears once you're ready to dispatch, with a Go to Dispatch button." },
      { q: "What is the Quick Start wizard?", a: "A guided flow for new companies that walks you through the setup steps needed to start dispatching, in the recommended order. Only patients and facilities are imported from files; trucks and crew are added on their own pages." },
      { q: "What is Parallel Run Mode?", a: "Use this while you are still running your old system alongside PodDispatch. Compare PodDispatch output (claims, reports) against your old system before fully cutting over." },
      { q: "How does duplicate detection work?", a: "On patient imports the system matches first + last name against existing patients (case-insensitive, with partial-match warnings). Likely duplicates are surfaced in the preview so you can skip them or import anyway." },
      { q: "Where do I see past imports?", a: "The Import History tab lists every import run for your company: file name, data type, row counts, errors, and who performed it. Use it as an audit trail and to re-download error reports." },
    ],
  },

  "/onboarding": {
    title: "Onboarding Wizard",
    description: "Six-step guided setup that gets your company ready to dispatch and bill.",
    questions: [
      { q: "What is this page for?", a: "The 6-step wizard that walks a new company from sign-up to a working dispatch and billing operation. It tracks progress on company info, charge master rates, trucks, crew, facilities, and first patient." },
      { q: "What are the six steps?", a: "1. Company Info Verified, 2. Rates Verified, 3. Trucks Added, 4. Team Invited, 5. Facility Added, 6. Patients Added. Steps are sequential — you cannot open step N until everything prior is complete." },
      { q: "Why is the company info step locked here?", a: "Company identity fields (legal name, NPI, EIN, billing address) are captured at signup and only Owners can change them in production, with every change logged. This step just confirms what was captured so you can fix it before going live." },
      { q: "What does verifying my rates mean?", a: "Setting and confirming a base rate and a per-mile rate for each payer you plan to bill, in the Charge Master tab of Billing & Claims. Every billed payer must have both values greater than $0 and its rates confirmed before the step completes." },
      { q: "Do I have to connect a clearinghouse?", a: "No. Claims go out through PodDispatch's own clearinghouse account, and payment files come back the same way. Your company never creates a clearinghouse account or enters a login. Electronic submission is switched on once PodDispatch has approved your company." },
      { q: "Can I skip steps and come back?", a: "Each step records its own completion flag and the wizard resumes wherever you left off. The Onboarding Checklist at the top of admin pages also nudges you to finish until everything is done." },
      { q: "What happens when all six steps are done?", a: "The wizard congratulates you and the persistent checklist disappears from admin pages. This page becomes informational from then on — revisit any time, but it stops nudging." },
    ],
  },

  "/account": {
    title: "Account Settings",
    description: "Your personal account: email, password, two-factor authentication, replay tours.",
    questions: [
      { q: "What is this page for?", a: "Settings for your individual account (not your company). Change your login email, change your password, enable two-factor authentication, and replay any of the product tours." },
      { q: "How do I change my login email?", a: "Type the new address in the Change Email card and click Update Email. A confirmation link is sent to the new address; the change takes effect after you click it." },
      { q: "How do I change my password?", a: "Type a new password (8 characters minimum) in both fields of the Change Password card, then Update Password. You stay logged in on this device; other signed-in sessions are not covered here; sign out on other devices if you are concerned." },
      { q: "What is the Two-Factor Authentication section?", a: "Set up an authenticator app (Google Authenticator, 1Password, Authy, etc.) to require a 6-digit code at login. Strongly recommended for any account with PHI access." },
      { q: "What is Replay Tours?", a: "List of every guided tour for your role. Click Replay on any one to walk through the page again. Useful when you onboard a new dispatcher or biller and want to give them a quick refresher." },
      { q: "Where do I change company settings (not personal)?", a: "Company Settings is a separate page at /settings (Admin → Settings in the sidebar). This page only changes things about you." },
      { q: "What is Notification Preferences?", a: "Controls how the bell icon in the top bar behaves for you. Digest Mode hides FYI items from the live bell and bundles them into a daily summary instead — useful for Owners who would otherwise see everything every team member does. Action Required items always show in real time regardless of digest mode." },
    ],
  },

  "/admin/email-activity": {
    title: "Email & Call Activity",
    description: "Log of every transactional email and automated call PodDispatch has sent on your behalf.",
    questions: [
      { q: "What is this page for?", a: "The deliverability log for every transactional email and automated call the platform sends out on your behalf — employee invites, password resets, schedule emails, facility confirmation calls, support replies, system notifications." },
      { q: "What are the tabs?", a: "Two: Emails and Calls. Emails shows the outbound email log (to, subject, status, timestamp). Calls shows the outbound call log (to, status, duration)." },
      { q: "What do the email status values mean?", a: "Pending = handed off to the provider, not yet confirmed. Sent = accepted by the provider (not a confirmation it reached the inbox). Failed = the provider rejected it (error shown in the row). Bounced = the recipient's mail server rejected it after delivery. Suppressed = the address is on the do-not-send list (typically after repeated bounces or complaints)." },
      { q: "Why didn't my crew member get their invite?", a: "Filter by their email and look at the most recent row. Sent but missing → ask them to check spam and confirm the address. Bounced or Failed → the error explains why (bad address, full mailbox, blocked by their domain). Resend from the Employees page after fixing it." },
      { q: "What is the Resend ID?", a: "The unique tracking ID our email provider returned for that send. Mainly useful for support — paste it into a ticket and we can look up the full delivery trail." },
      { q: "How far back does the log go?", a: "Date-range filter spans the last 24 hours, 7 days, 30 days, or 90 days. Older entries are retained but not shown by default. Results are capped at the most recent 500 rows per filter to keep the page fast; narrow the filter if you need older results." },
      { q: "Why do I see a Company column?", a: "Only system creators see the Company column and the company filter; they view email and call activity across every company on the platform. Company users only see their own company's activity." },
    ],
  },

  "/override-monitor": {
    title: "Override Monitor",
    description: "Audit trail of every safety override and billing override anyone in your company approved.",
    questions: [
      { q: "What is this page for?", a: "The audit dashboard for any override approved in your company — safety overrides during scheduling and billing overrides during claim work. Every override has a typed reason, a user, a timestamp, and a role on record." },
      { q: "What are the tabs?", a: "Two: Safety and Billing. Safety lists scheduling and dispatch overrides (bariatric-equipment mismatch, crew certification, etc.). Billing lists claim-side overrides (forced submit, payer-rule bypass, modifier overrides), enriched with patient, truck, and run date so you can find the trip quickly." },
      { q: "What filters are available?", a: "Date range (from/to) and a simulation filter (All / Live Only / Simulated Only) so test data from the Simulation Lab does not pollute your real audit view." },
      { q: "What should I be looking for?", a: "Repeats. One user or one truck showing up over and over is a coaching opportunity. Repeated bariatric-equipment overrides usually mean the fleet is misconfigured, not that the rule is wrong. Repeated payer-rule bypasses usually mean a documentation gap upstream." },
      { q: "Can I undo an override from here?", a: "No. Overrides are historical records. Fix the root cause (equipment, certification, documentation) on the source page and future runs will not need the override." },
      { q: "Why does this matter?", a: "Overrides exist so the system never blocks a real emergency, but every override is a documented decision an auditor or attorney can ask about. Reviewing weekly keeps audits routine instead of stressful." },
    ],
  },

  "/remittance-import": {
    title: "Remittance Import (835)",
    description: "Import payer ERA / 835 files, auto-post payments, translate denials, quarantine mismatches.",
    questions: [
      { q: "What is this page for?", a: "Payment files (835s) normally arrive on their own. Use this page to upload one by hand. Each claim line is matched to one of your claims, the payment is posted, denial codes are put in plain words, and secondary insurance opportunities are flagged." },
      { q: "How do I import a file?", a: "Click Select File and choose the 835 payment file. You see a line-by-line preview with match status before anything posts." },
      { q: "What is in the Remittance Activity panel?", a: "Live feed of what just imported — payments posted, partial pays, denials, secondary opportunities created. Use it to spot anything that needs immediate follow-up." },
      { q: "What is in the Remittance History panel?", a: "Every prior 835 you have imported with filename, date, payer, total paid, line count, and links into the matched claims. Your audit trail and your cash-application source of truth." },
      { q: "What happens if a line cannot be matched?", a: "It is not posted. It is held for PodDispatch support to review, so a payment never lands on the wrong claim. Once support has sorted it out, it posts to the right claim." },
      { q: "What if the file is rejected entirely?", a: "The page shows the line and the reason, such as a damaged or incomplete file. Try the file again, or contact support with it." },
    ],
  },

  "/edi-export": {
    title: "EDI Export (837P)",
    description: "Generate and download the standard 837P electronic claim file.",
    questions: [
      { q: "What is this page for?", a: "Generates the 837P claim file, the standard electronic format Medicare, Medicaid and commercial payers require. Claims are normally sent from Billing & Claims; use this page to download a file for your records or to check exactly what a claim contains." },
      { q: "How is the page laid out?", a: "Two info forms at the top — Provider Info (NPI, Tax ID, organisation name and address) and Submitter Info (submitter ID, contact name, contact phone). Below that is the claim selector and the Generate / Download 837P buttons." },
      { q: "Where do the provider fields come from?", a: "They are filled in from your company record (set at signup; only Owners can change them). Check them before you generate: a wrong NPI or tax ID gets the whole file rejected." },
      { q: "What is the submitter ID?", a: "The submitter on every file is PodDispatch, because claims for every company go through PodDispatch's clearinghouse account. It is filled in for you and is the same for everyone. Your company appears in the file as the billing provider, with your own NPI and tax ID." },
      { q: "Which claims appear in the selector?", a: "Claims in Ready to Bill or Submitted status appear in the selector. Paid claims are excluded; being listed does not mean the claim has passed every export check." },
      { q: "What do I do with the downloaded file?", a: "Keep it for your records or review it. You do not need to upload it anywhere: claims are sent from Billing & Claims with Submit Claims to Payers. Do not edit the file." },
      { q: "Why is the page hidden from the sidebar?", a: "Claims are normally sent straight from Billing & Claims, so this page is opened from the 837P Export button there when you need the file itself." },
    ],
  },

  "/system": {
    title: "System Creator Dashboard",
    description: "Global oversight of every tenant: health, subscription, metrics, support.",
    questions: [
      { q: "What is this page for?", a: "The creator-only command centre for the whole platform. Every tenant company shows here with verification status, subscription health, and operational signals so you can spot issues before tenants do." },
      { q: "What are the tabs?", a: "Two: Overview and Metrics. Overview is the live health summary across every tenant. Metrics is the aggregate SaaS view (active companies, MRR, churn, claim throughput across all tenants combined)." },
      { q: "What is on Overview?", a: "Per-company health table: subscription status, trial days remaining, onboarding progress, trucks, patients, trips this month, billing completion rate, and last activity." },
      { q: "What is on Metrics?", a: "Platform-wide SaaS metrics — active tenants, MRR, ARR, trial conversion, churn, total claims submitted, total dollars processed, p95 latency on the critical paths. Source of truth for board reporting." },
      { q: "Where do I work tenants directly?", a: "Creator Console (left nav). System Dashboard provides oversight; Creator Console is where you approve, suspend, or archive production tenants, purge test tenants, and investigate billing pipeline anomalies." },
    ],
  },

  "/creator-console": {
    title: "Creator Console",
    description: "Tenant lifecycle, billing pipeline monitoring, support, load testing, system health.",
    questions: [
      { q: "What is this page for?", a: "Creator-only management of every tenant on the platform — approvals, suspensions, archiving, test-tenant purges — plus the operational dashboards for the billing pipeline (remittance quarantine, reconciliation, acknowledgements) and platform health (support, load test, system health)." },
      { q: "What are the tabs?", a: "Fourteen: Pending, Active, Awaiting Payment, Suspended, Rejected, Archived, Test Tenants, Remittance Quarantine, Reconciliation, Acknowledgments, Support, Load Test, System Health, Announcements. Company-list badges show their current counts." },
      { q: "What can I do on the company-list tabs (Pending → Archived)?", a: "Approve a tenant, Reject with a typed reason, Suspend with a reason plus an OVERRIDE confirmation string, or Archive with a company-name confirmation. Bulk select supports bulk suspend and bulk archive, not production deletion. Inline edit lets you rename a company; search filters by name or owner email." },
      { q: "What is the Remittance Quarantine tab?", a: "835 lines that the parser could not auto-post because the NPI did not match or the CLP01 claim ID is unknown. You review each one, re-route to the correct tenant/claim, and release it back into posting. Nothing in quarantine ever auto-posts to the wrong claim." },
      { q: "What is the Reconciliation tab?", a: "End-of-day reconciliation between what tenants believe they posted and what the clearinghouse confirms was received. Variances are flagged for investigation." },
      { q: "What is the Acknowledgments tab?", a: "999 functional acknowledgements and 277CA status responses from clearinghouses, parsed and shown per tenant. Use it to confirm submissions landed and to chase tenants whose files were rejected at the envelope level." },
      { q: "What is the Support tab?", a: "Open tenant support tickets with timestamp, priority, and the 24-hour response guarantee timer. Reply directly from the panel — replies flow through Email Activity." },
      { q: "What is the Load Test tab?", a: "Harness for running synthetic load against the platform. Use only in coordination with on-call so alerts are silenced." },
      { q: "What is the System Health tab?", a: "Real-time health signals: edge function error rates, p95 latency on critical paths, DB connection pool, background job queues. The first place to check during an incident." },
    ],
  },

  "/creator-settings": {
    title: "Creator Settings",
    description: "Creator-only configuration: push settings to companies, reset tenant data, set CAC value.",
    questions: [
      { q: "What is this page for?", a: "Creator-only platform configuration. Most of what is here is destructive or scoped to a single tenant on purpose — read each section before clicking anything." },
      { q: "What does the target company selector do?", a: "Scopes the action below it to a specific tenant. Many of the actions here are per-company (push a setting, reset data) and the selector locks the target so you cannot accidentally hit the wrong tenant." },
      { q: "What does the Reset tool do?", a: "Wipes operational data (trips, claims, schedules, crews, etc.) for the selected company. Patients, trucks, facilities, users, company identity, and settings are preserved. Requires typing the company name exactly to confirm — there is no undo." },
      { q: "What is the CAC value field?", a: "Customer acquisition cost used in the SaaS metrics computations. Update it when your blended CAC changes; the System Dashboard Metrics tab picks it up automatically." },
      { q: "Why is everything here gated?", a: "Every action on this page either changes a tenant's data or affects platform-wide math. The gates exist so a slipped click cannot do real damage." },
    ],
  },

  "/creator-playbook": {
    title: "Creator Playbook",
    description: "Internal reference library: runbooks, decision trees, escalation paths, copy templates.",
    questions: [
      { q: "What is this page for?", a: "The internal knowledge base for the platform team. Runbooks for common incidents, decision trees for tenant requests, escalation paths, and the copy templates you reuse in support replies." },
      { q: "What are the tabs?", a: "An All tab plus five fixed category tabs: Customer / Billing, HIPAA / PHI, Legal / Regulatory, Software Incidents, and Operations / Unexpected." },
      { q: "Can I add or edit playbooks?", a: "You can create playbooks, add notes, and delete non-seeded entries. Existing playbook content has no edit action; the creation form uses plain text fields." },
      { q: "What goes in here vs. in support tickets?", a: "Playbooks are reusable — how to respond to common asks, how to investigate common issues, how to escalate. Support tickets are the per-tenant conversation. If you find yourself writing the same answer twice, promote it into a playbook." },
    ],
  },

  "/simulation-lab": {
    title: "Simulation Lab",
    description: "Sandbox for seeding scenarios and stress-testing dispatch without touching real PHI.",
    questions: [
      { q: "What is this page for?", a: "Creator-only sandbox for exercising the platform with synthetic data. Seed standard scenarios, inject live chaos events to stress the dispatch board, capture snapshots, and validate the billing and scheduling pipelines — all without affecting real tenant PHI." },
      { q: "How is the page laid out?", a: "Status cards at the top (Trucks, Patients, Trips, Crews, Runs counts in the simulation tenant). Then preconditions check, Seed Size selector (Small / Medium / Large), Standard Scenarios section, Live Chaos Events section, Snapshots card, pipeline validation panels, and destructive wipe cards at the bottom." },
      { q: "What is the difference between Standard Scenarios and Live Chaos Events?", a: "Standard Scenarios seed a whole day's worth of synthetic data from scratch (Dialysis Heavy Day, Dialysis + Discharge Mix, Late Adds + Cancellations, Billing Risk Day, Facility Delay Day). Live Chaos Events inject pressure into the data that is already there — Facility Behind, Crew Slow, Patient Not Ready, Late Add Discharge, Cancel/No-Show, Truck Down, Cascade Pressure." },
      { q: "What do snapshots do?", a: "Save the entire simulation state under a name so you can return to it later. Useful for demoing the same scenario repeatedly, or for comparing how the system behaves before and after a code change." },
      { q: "What do the validation panels show?", a: "After running a scenario, the schedule validator confirms feasibility math, safety enforcement, and copy-forward integrity. The pipeline validator confirms PCRs flow into Trips and Trips flow into clean Claims with the right amounts. Anything red is a regression worth investigating." },
      { q: "Will simulated data show up in real metrics?", a: "No. Simulation runs are tagged at the row level and the Override Monitor, reports, and creator dashboards all filter them out by default. The Override Monitor exposes an explicit Simulated Only filter if you want to look at just simulated overrides." },
      { q: "How do I clean up?", a: "Use the wipe cards at the bottom of the page. Each is destructive and requires a confirmation — start with the targeted ones (wipe trips, wipe patients) and only use the full wipe if you really want a clean slate." },
    ],
  },
};
