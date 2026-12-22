/**
 * Per-page guided tour content. Keyed by route path → role(s).
 *
 * Each step is a centered popup that names what to do and *where* to do
 * it on the page, framed around the bigger goal: getting claims accepted
 * and paid. Steps reference real on-screen elements by label so the user
 * can find them — no DOM coupling required (which keeps the tour stable
 * as the UI evolves).
 *
 * Tours auto-fire on first visit per (user_id, page_key) via PageTour.
 * Users can replay any tour from Account Settings → "Replay product tour".
 */

export type TourRole = "owner" | "creator" | "manager" | "dispatcher" | "biller" | "crew";

export type TourStep = {
  title: string;
  body: string;
  /** Optional pointer to a UI element label, e.g. "the Add Patient button (top right)". */
  lookFor?: string;
};

export type PageTour = {
  pageKey: string;          // stable id used in user_tour_progress
  route: string;            // pathname this tour fires on
  roles: TourRole[];        // who sees it
  pageName: string;
  goal: string;             // one-line "why this page matters for getting paid"
  steps: TourStep[];
};

export const PAGE_TOURS: PageTour[] = [
  {
    pageKey: "patients",
    route: "/patients",
    roles: ["owner", "creator", "manager", "dispatcher", "biller"],
    pageName: "Patients",
    goal: "Every claim starts with a complete patient record. Anything missing here shows up later as a hold on the claim.",
    steps: [
      {
        title: "Step 1 — Add the patient",
        body: "Click Add Patient and fill in the pickup address, drop-off facility, mobility, weight and transport schedule (for example Mon/Wed/Fri dialysis). The schedule is what creates the patient's recurring runs.",
        lookFor: "the Add Patient button (top right)",
      },
      {
        title: "Step 2 — Pick the insurance plan",
        body: "In the insurance section, choose the patient's plan from the list (for example Medicare Georgia) and enter the member ID. You never type a payer ID; PodDispatch keeps the payer list for every company.",
      },
      {
        title: "Step 3 — Add the paperwork",
        body: "Add the diagnosis codes with the ICD-10 picker, turn on PCS on File once you have the signed form, and upload it under Documents. Medicare needs a current PCS for recurring non-emergency transport.",
      },
      {
        title: "Step 4 — Verify Insurance",
        body: "Verify Insurance runs a real-time eligibility check for owners and billers. If the button is greyed out, real-time checks are not switched on for your company yet.",
        lookFor: "the Verify Insurance button near the top of the page",
      },
      {
        title: "Why this matters",
        body: "A patient with a plan picked, a signed PCS on file, complete addresses and diagnosis codes produces a claim that can go out without being held.",
      },
    ],
  },
  {
    pageKey: "dispatch",
    route: "/dispatch",
    roles: ["owner", "creator", "manager", "dispatcher"],
    pageName: "Dispatch Command",
    goal: "Your live view of the day: every truck, every run and where each trip stands right now.",
    steps: [
      {
        title: "Step 1 — Read the truck cards",
        body: "Each truck has a card with its crew and its runs for the selected date. Use Expand All to open every card at once. A run past its pickup time with no crew timestamp shows as late.",
      },
      {
        title: "Step 2 — Watch the alerts",
        body: "Pending Crew Cancellations and Patient Alerts appear above the trucks when there is something to act on. A hold timer on a run shows how long the crew has been waiting.",
      },
      {
        title: "Step 3 — Use Communications",
        body: "The Communications section lists active runs with Call Patient and Call Facility buttons that queue an automated delay call. Calls that fail show in a red banner.",
        lookFor: "the Communications section, above the trucks",
      },
      {
        title: "Step 4 — Report Incident",
        body: "Use Report Incident at the top to log a field event such as a refusal or equipment failure when the crew cannot file it themselves.",
      },
      {
        title: "Why this matters",
        body: "This board only shows the day. To move a run to another truck, go to Patient Runs / Scheduling. Completed runs flow on to Trips & Clinical and then to Billing.",
      },
    ],
  },
  {
    pageKey: "scheduling",
    route: "/scheduling",
    roles: ["owner", "creator", "manager", "dispatcher"],
    pageName: "Patient Runs / Scheduling",
    goal: "Build the day before it starts: put each run on a truck. Dispatch Command then follows it live.",
    steps: [
      {
        title: "Step 1 — Fill the run pool",
        body: "Auto-Fill from Templates creates the day's A and B legs from your patients' recurring schedules and puts them in the Run Pool. One-off runs are added with the A Leg and B Leg buttons.",
      },
      {
        title: "Step 2 — Drag runs onto trucks",
        body: "Drag a run from the Run Pool onto a truck, and drag up or down to reorder. Trucks that are out of service cannot take runs. The sparkle icon on a run suggests suitable trucks; it never assigns for you.",
      },
      {
        title: "Step 3 — Resolve safety flags",
        body: "A run is flagged when the patient needs something the truck or crew does not have, such as a bariatric stretcher. Reassign it, or override with a reason. Overrides are recorded in the Override Monitor.",
      },
      {
        title: "Why this matters",
        body: "Crews only see runs that are on a truck they are assigned to for that day. An optional 45-minute gap check between back-to-back runs can be switched on under Company Settings, On-Time Settings; it is off by default.",
      },
    ],
  },
  {
    pageKey: "trucks",
    route: "/trucks",
    roles: ["owner", "creator", "manager", "dispatcher"],
    pageName: "Trucks & Crews",
    goal: "Two jobs on one page: set up your trucks, and put crews on them day by day.",
    steps: [
      {
        title: "Step 1 — Add your trucks",
        body: "Each truck has a name, a vehicle ID or unit number and an optional rated patient weight. Open a truck to set its equipment, such as a bariatric stretcher, and its inspection checklist.",
        lookFor: "the Add Truck button",
      },
      {
        title: "Step 2 — Set the inspection checklist",
        body: "Choose which Georgia DPH checklist items the crew must check before each shift. Completed inspections are listed under Compliance & QA, Vehicle Inspections.",
      },
      {
        title: "Step 3 — Assign crews",
        body: "On the weekly calendar, click Assign on a truck and day and pick up to three crew members. The same person cannot be on two trucks on the same day. Extend Schedule Forward repeats a good week into later weeks.",
      },
      {
        title: "Step 4 — Take a truck out of service",
        body: "Mark Down on a truck sets the dates it is unavailable. It cannot take new runs on those dates; runs already on it must be moved in Scheduling.",
      },
      {
        title: "Why this matters",
        body: "A crew member only sees runs on days they are assigned to a truck that has runs. No crew on the truck means an empty crew screen.",
      },
    ],
  },
  {
    pageKey: "employees",
    route: "/employees",
    roles: ["owner", "creator", "manager"],
    pageName: "Employees",
    goal: "Everyone who can sign in to your company. The role you give each person decides what they can see and do.",
    steps: [
      {
        title: "Step 1 — Add an employee",
        body: "Click Add Employee and enter name, email, phone, role and certification level. They receive an email with a link to set their password. A company can have up to 4 office users (Owner, Manager, Dispatcher and Biller combined) and 30 crew.",
        lookFor: "the Add Employee button",
      },
      {
        title: "Step 2 — Keep certifications current",
        body: "A crew member needs three items on file before they can be put on a truck: Medic or EMT number, CPR card and driver's license, each approved and not expired.",
      },
      {
        title: "Step 3 — Reset or deactivate",
        body: "Reset password, in the menu on a person's row, emails them a link to set a new one. Setting someone to Inactive removes their access straight away and keeps their history.",
      },
      {
        title: "Why this matters",
        body: "Office roles must set up an authenticator app at first sign-in. Crew logins do not.",
      },
    ],
  },
  {
    pageKey: "trips",
    route: "/trips",
    roles: ["owner", "creator", "manager", "biller"],
    pageName: "Trips & Clinical",
    goal: "Every run becomes a trip record here. This is where the office reviews documentation before a trip turns into a claim.",
    steps: [
      {
        title: "Step 1 — Find the trips that need work",
        body: "Filter by date, search by patient, or click a status pill to show only trips in that status.",
      },
      {
        title: "Step 2 — Open a trip",
        body: "Click Edit on a row to see the PCR: times, vitals, signatures and attached documents, plus the trip's status history. If something is missing, the trip shows what.",
      },
      {
        title: "Step 3 — Create PCR",
        body: "Owners and managers can use Create PCR to document a run that was never on the schedule. It goes through the same review and billing steps as a crew PCR.",
        lookFor: "the Create PCR button at the top",
      },
      {
        title: "Why this matters",
        body: "A trip moves to billing on its own once the crew submits the PCR and the documentation is complete. Fixing a gap here is faster than fixing a held or denied claim.",
      },
    ],
  },
  {
    pageKey: "billing",
    route: "/billing",
    roles: ["owner", "creator", "manager", "biller"],
    pageName: "Billing & Claims",
    goal: "Completed trips become claims here. Review them, send them, and follow payments and denials.",
    steps: [
      {
        title: "Step 1 — Set your rates",
        body: "Open the Charge Master tab and confirm a base rate and a per-mile rate for each payer type you bill. Rates shown before you confirm them are starting values, not verified prices.",
        lookFor: "the Charge Master tab",
      },
      {
        title: "Step 2 — Work the Claims Board",
        body: "Claims sit under Needs Review, Ready to Bill, Submitted, Paid, Denied or Needs Correction. A held claim shows the reason in plain words with a link to where you fix it, for example an incomplete address or a missing PCS.",
      },
      {
        title: "Step 3 — Send claims",
        body: "Submit Claims to Payers sends every claim in Ready to Bill that passes all checks. Claims go out through PodDispatch's own clearinghouse account, so there is nothing for you to connect. 837P Export opens the page where you can download the claim file.",
      },
      {
        title: "Step 4 — Payments and denials",
        body: "Payments arrive on their own; Check for payments refreshes the board with what has come in. A denied claim shows the payer's reason in plain words.",
      },
      {
        title: "Step 5 — Payer Directory and Missing Money",
        body: "Payer Directory lists the payers PodDispatch supports, read-only, with room for your own contacts and notes. Missing Money scans for completed trips with no claim and for underpayments.",
      },
      {
        title: "Why this matters",
        body: "A claim that goes out complete is paid without rework. Every hold you clear here is one less denial to chase.",
      },
    ],
  },
  {
    pageKey: "remittance-import",
    route: "/remittance-import",
    roles: ["owner", "creator", "manager", "biller"],
    pageName: "835 Remittance Import",
    goal: "Payment files normally arrive on their own. Use this page when you have a payment file to upload by hand.",
    steps: [
      {
        title: "Step 1 — Upload an 835",
        body: "Click Select File and choose the payment file. Each line is matched to one of your claims, and you see the result before anything is posted.",
        lookFor: "the Select File button",
      },
      {
        title: "Step 2 — Lines that do not match",
        body: "A line that cannot be matched to one of your claims is not posted. It is held for PodDispatch support to review, so money never lands on the wrong claim.",
      },
      {
        title: "Step 3 — Acknowledgements",
        body: "The same page accepts 999 and 277CA acknowledgement files, which confirm whether a submitted claim file was accepted.",
      },
      {
        title: "Why this matters",
        body: "Posted payments are what make your Paid totals and aging reports true.",
      },
    ],
  },
  {
    pageKey: "reports",
    route: "/reports",
    roles: ["owner", "creator", "manager", "biller"],
    pageName: "Reports & Metrics",
    goal: "How the business is doing, on four tabs: Overview, OTP & Risk, AR Aging and Revenue Cycle.",
    steps: [
      {
        title: "Step 1 — Pick the date range",
        body: "Choose Today, This Week, This Month or Custom at the top. Every tab follows that range.",
      },
      {
        title: "Step 2 — Operations",
        body: "Overview and OTP & Risk show trip volume, late pickups and truck utilization. A high late-pickup rate usually points to scheduling.",
      },
      {
        title: "Step 3 — Money",
        body: "AR Aging shows how long submitted claims have waited for payment, in 0-30, 31-60, 61-90 and 90+ day groups. Revenue Cycle shows the trend over time.",
      },
      {
        title: "Why this matters",
        body: "When a number looks wrong, the fix is on the source page: Scheduling, Trips & Clinical or Billing & Claims.",
      },
    ],
  },
  {
    pageKey: "facilities",
    route: "/facilities",
    roles: ["owner", "creator", "manager", "dispatcher", "biller"],
    pageName: "Facilities",
    goal: "The places you pick up from and drop off at. Runs and claims take their addresses from here.",
    steps: [
      {
        title: "Step 1 — Add your facilities",
        body: "Choose one of six types: Dialysis, Hospital, SNF / Nursing, Outpatient Specialty, Assisted Living or Private Residence. For a dialysis facility, also say whether it is hospital-based or freestanding; that changes how the trip is billed.",
      },
      {
        title: "Step 2 — Use a clear name and a full address",
        body: "Two facilities cannot share the same name, because dispatchers pick drop-offs by name. Put the location in the name if you have two sites. Enter the full street, city, state and ZIP; a claim is held when its pickup or drop-off address is incomplete.",
      },
      {
        title: "Why this matters",
        body: "One correct facility record fixes the address on every run and claim that uses it.",
      },
    ],
  },
  {
    pageKey: "compliance",
    route: "/compliance",
    roles: ["owner", "creator", "manager", "biller"],
    pageName: "Compliance & QA",
    goal: "What an auditor or surveyor will ask for, on seven tabs: QA Queue, Incidents, Overrides Log, Claim Failures, Compliance Vault, Payer Rules and Vehicle Inspections.",
    steps: [
      {
        title: "Step 1 — Work the QA Queue",
        body: "Trips flagged for review land here. Red flags stop the claim until they are fixed; yellow flags are warnings to check.",
      },
      {
        title: "Step 2 — Review incidents and overrides",
        body: "Incidents holds every field report. Overrides Log lists each safety or billing override with who approved it and the reason they gave.",
      },
      {
        title: "Step 3 — Keep your documents and inspections",
        body: "Compliance Vault stores licenses, agreements and certificates. Vehicle Inspections lists the crews' daily pre-trip checks.",
      },
      {
        title: "Why this matters",
        body: "Reviewing these tabs regularly keeps an audit routine instead of an emergency.",
      },
    ],
  },
  {
    pageKey: "owner-dashboard",
    route: "/owner-dashboard",
    roles: ["owner", "creator", "manager"],
    pageName: "Command Center",
    goal: "A 30-second check on the business: today's operations, money coming in, denials and documentation gaps.",
    steps: [
      {
        title: "Step 1 — Read the status line",
        body: "The line at the top sums up the day in plain words. Green is normal, yellow needs attention, red needs action today.",
      },
      {
        title: "Step 2 — Open any card",
        body: "The cards cover Today's Operations, Money Coming In, Denials, Secondary Opportunities, Denial Recovery and Documentation Gaps. Each has a button that takes you to the page where you can act.",
      },
      {
        title: "Why this matters",
        body: "If you look at one page a day, make it this one. Dispatch Command, Scheduling and Billing are in the menu on the left.",
      },
    ],
  },
  {
    pageKey: "crew-dashboard",
    route: "/crew-dashboard",
    roles: ["crew"],
    pageName: "Crew Workspace",
    goal: "Your shift home: today's runs, PCRs in progress, and notifications from dispatch.",
    steps: [
      {
        title: "Step 1 — Read your runs",
        body: "Today's assigned runs are listed in order. Tap a run to see its actions. To document it, open PCR in the menu and pick the run.",
      },
      {
        title: "Step 2 — Tap timestamps in order",
        body: "Timestamps are strictly chronological — Dispatched → En Route → On Scene → Patient Contact → Transporting → At Dest → In Service.",
      },
      {
        title: "Step 3 — Complete the PCR before end of shift",
        body: "Vitals, signatures, narrative, and odometer readings are required. Incomplete PCRs block billing from sending the claim.",
      },
      {
        title: "Why this matters",
        body: "Your PCR is the legal medical record AND the billing source document. Getting it right the first time means the company gets paid and you don't get a callback.",
      },
    ],
  },
  {
    pageKey: "crew-patients",
    route: "/crew-patients",
    roles: ["crew"],
    pageName: "Crew Patients",
    goal: "Look up the patient you're transporting before you touch the PCR.",
    steps: [
      {
        title: "Step 1 — Find your patient",
        body: "Search by name to pull up demographics, facility, mobility needs, and insurance on file.",
        lookFor: "the search box at the top of the patient list",
      },
      {
        title: "Step 2 — Check mobility and equipment notes",
        body: "Bariatric, stretcher, and oxygen notes drive the safety rules for your run. Flag dispatch if reality doesn't match the record.",
      },
      {
        title: "Why this matters",
        body: "Wrong demographics or insurance on the claim is the #1 reason a payer rejects it. Catching it in the field saves a denial later.",
      },
    ],
  },
  {
    pageKey: "my-schedule",
    route: "/my-schedule",
    roles: ["crew"],
    pageName: "My Schedule",
    goal: "See the runs assigned to your truck for the day, in order.",
    steps: [
      {
        title: "Step 1 — Read the day in order",
        body: "Runs appear in run order for your assigned truck. Changes from dispatch show up here in real time.",
      },
      {
        title: "Step 2 — Watch for change banners",
        body: "If dispatch moves or cancels a run, a banner appears at the top. Acknowledge it so dispatch knows you saw it.",
        lookFor: "a colored banner above the run list",
      },
      {
        title: "Why this matters",
        body: "Running an outdated schedule creates no-shows and unbillable trips.",
      },
    ],
  },
  {
    pageKey: "crew-checklist",
    route: "/crew-checklist",
    roles: ["crew"],
    pageName: "Vehicle Checklist",
    goal: "Document the truck inspection before your first run.",
    steps: [
      {
        title: "Step 1 — Work the categories",
        body: "Go through each inspection category and mark items pass or fail. Failures create an alert for the shop.",
      },
      {
        title: "Step 2 — Note anything out of service",
        body: "An out-of-service truck is blocked from assignments until it's cleared, so report problems immediately.",
      },
      {
        title: "Why this matters",
        body: "State inspections and insurance audits ask for these records. A missing checklist is a compliance finding.",
      },
    ],
  },
  {
    pageKey: "pcr",
    route: "/pcr",
    roles: ["crew"],
    pageName: "PCR",
    goal: "Complete the patient care report that becomes both the medical record and the claim.",
    steps: [
      {
        title: "Step 1 — Timestamps in order",
        body: "Dispatched, En Route, On Scene, Patient Contact, Transporting, At Destination, In Service. Out-of-order times are rejected.",
      },
      {
        title: "Step 2 — Vitals, odometer, narrative",
        body: "Vitals are required before At Destination. Odometer readings drive loaded miles, and the narrative needs at least 150 characters.",
      },
      {
        title: "Step 3 — Signatures",
        body: "Capture the patient or facility signature and your own attestation before submitting.",
      },
      {
        title: "Why this matters",
        body: "An incomplete PCR blocks the claim. Everything the payer sees comes from this form.",
      },
    ],
  },
  {
    pageKey: "crew-certifications",
    route: "/crew-certifications",
    roles: ["crew"],
    pageName: "My Certifications",
    goal: "Keep your three certifications current so you can be assigned to a truck.",
    steps: [
      {
        title: "Step 1 — Review what's on file",
        body: "Your employer may have already entered your Medic/EMT number, CPR card, and driver's license. Check each one for accuracy.",
      },
      {
        title: "Step 2 — Confirm or correct",
        body: "Confirm the entries that are right, and fix or upload anything missing. Edits you make go back for approval.",
      },
      {
        title: "Why this matters",
        body: "All three must be approved, unexpired, and confirmed by you before the rest of the crew tools unlock.",
      },
    ],
  },
  {
    pageKey: "system",
    route: "/system",
    roles: ["creator"],
    pageName: "System Creator Dashboard",
    goal: "Global oversight: every tenant, subscription health, automated verification, support tickets, and the override monitor.",
    steps: [
      {
        title: "Step 1 — Watch tenant health",
        body: "Every active company shows here with verification, subscription, and usage signals.",
      },
      {
        title: "Step 2 — Work support tickets",
        body: "24-hour response guarantee. Tickets are timestamped from creation.",
      },
      {
        title: "Why this matters",
        body: "The platform is multi-tenant — your job here is to keep every tenant safe, compliant, and getting paid.",
      },
    ],
  },
  {
    pageKey: "settings",
    route: "/settings",
    roles: ["owner", "creator", "manager"],
    pageName: "Company Settings",
    goal: "Company-wide defaults for scheduling, on-time tracking and security.",
    steps: [
      {
        title: "Step 1 — On-Time Settings",
        body: "Choose how late a pickup can be before it counts as late: 15, 30 or 45 minutes. The switch below it turns on an optional check that flags runs on the same truck less than 45 minutes apart; it is off by default.",
        lookFor: "the On-Time Settings section",
      },
      {
        title: "Step 2 — Service times",
        body: "Service Time Defaults and the facility dwell times tell the scheduler how long loading, unloading and waiting usually take. Set them to match your crews so the timing warnings are realistic.",
      },
      {
        title: "Step 3 — Security and records",
        body: "Session Security signs people out after 30 minutes of inactivity. Data Retention Policy records how long you keep records. Verified Caller ID is the number automated calls come from.",
      },
      {
        title: "Why this matters",
        body: "These settings affect every screen. Billing rates are not here; they are on the Charge Master tab in Billing & Claims. There is no clearinghouse to set up; PodDispatch handles that for every company.",
      },
    ],
  },
  {
    pageKey: "override-monitor",
    route: "/override-monitor",
    roles: ["owner", "creator", "manager"],
    pageName: "Override Monitor",
    goal: "Every safety override, billing override, and high-risk action is logged here. This is your audit trail when a payer, surveyor, or attorney asks who approved what.",
    steps: [
      {
        title: "Step 1 — Read the override log",
        body: "Each row shows the action, the user, the timestamp, and the reason text they typed at the OVERRIDE gate. Filter by type to focus on safety vs billing overrides.",
      },
      {
        title: "Step 2 — Investigate patterns",
        body: "If one user or one truck shows up repeatedly, that is a coaching opportunity. Repeated bariatric-equipment overrides usually mean the fleet is mis-configured, not that the rule is wrong.",
      },
      {
        title: "Why this matters",
        body: "Overrides exist so the system never blocks a real emergency, but every override is a documented decision. Reviewing them weekly keeps audits routine instead of stressful.",
      },
    ],
  },
  {
    pageKey: "crew-schedule-admin",
    route: "/crew-schedule",
    roles: ["owner", "creator", "manager", "dispatcher"],
    pageName: "Crew Schedule Delivery",
    goal: "Get a day's run list to your crews. This page does not build the schedule; it sends out what is already built in Scheduling.",
    steps: [
      {
        title: "Step 1 — Pick the date",
        body: "The Schedule Date card sets the day you are sending. Back to today resets it. You can send tomorrow's schedule today.",
      },
      {
        title: "Step 2 — Copy or email the run list",
        body: "In Daily Schedule Text, choose a truck. Copy puts the runs into text you can paste into any messaging app. Send Email sends it to one address, filled in with the first assigned crew member's email; change it if you need to. The app does not send text messages itself.",
      },
      {
        title: "Step 3 — Backup Access Link",
        body: "Create a link for one truck on one day. Use it when a crew member has lost access or is on another device. The link stops working at the end of the day, and you can revoke it sooner.",
      },
      {
        title: "Why this matters",
        body: "Crews with a login already see their runs in the crew app. This page is the backup for getting the same list to them another way.",
      },
    ],
  },
  {
    pageKey: "migration",
    route: "/migration",
    roles: ["owner", "creator", "manager"],
    pageName: "Migration & Onboarding",
    goal: "Bring your patients and facilities in from your old system instead of retyping them.",
    steps: [
      {
        title: "Step 1 — Import patients or facilities",
        body: "On Import Data, upload a CSV of patients or facilities. Trucks and employees are not imported; add them on their own pages.",
      },
      {
        title: "Step 2 — Map and preview",
        body: "Match your file's columns to ours, then check the preview. It warns about likely duplicates and missing data before anything is saved.",
      },
      {
        title: "Step 3 — Parallel Run and history",
        body: "Parallel Run is for the weeks you run your old system alongside PodDispatch, so you can compare the two before switching over. Import History lists every import and who ran it.",
      },
      {
        title: "Why this matters",
        body: "Mistakes in an import carry into every run and claim made from it. Check the first file carefully.",
      },
    ],
  },
  {
    pageKey: "onboarding",
    route: "/onboarding",
    roles: ["owner", "creator", "manager"],
    pageName: "Onboarding Wizard",
    goal: "Six steps from a new account to your first scheduled run. Progress saves as you go.",
    steps: [
      {
        title: "Steps 1 and 2 — Company info and rates",
        body: "Confirm your company name, NPI, tax ID and address, then confirm a base rate and a per-mile rate for each payer type you bill on the Charge Master.",
      },
      {
        title: "Steps 3 and 4 — Trucks and team",
        body: "Add at least one truck and at least one team member, so there is somewhere to put runs and someone to work them.",
      },
      {
        title: "Steps 5 and 6 — A facility and a first patient",
        body: "Add a facility your patients travel to, then your first patient, with their insurance plan picked from the list.",
      },
      {
        title: "Why this matters",
        body: "You can stop and come back; the wizard picks up where you left off. There is no clearinghouse step: claims go out through PodDispatch's account.",
      },
    ],
  },
  {
    pageKey: "email-activity",
    route: "/admin/email-activity",
    roles: ["owner", "creator", "manager"],
    pageName: "Email & Call Activity",
    goal: "A record of every email and automated call the system sent for your company. Use it to check that a message went out.",
    steps: [
      {
        title: "Step 1 — Find a message",
        body: "Use the Emails and Calls tabs, then filter by recipient or date range. Employee invites, password resets and schedule emails all appear here.",
      },
      {
        title: "Step 2 — Check the status",
        body: "Sent means the email provider accepted it. Failed or Bounced means it did not reach the person, usually because the address is wrong.",
      },
      {
        title: "Why this matters",
        body: "When someone says an invite or schedule never arrived, this page shows what happened. Fix the address on the Employees page and send again.",
      },
    ],
  },
];

export function getTourForRoute(route: string, role: TourRole | null | undefined): PageTour | null {
  if (!role) return null;
  // Exact match first; falls back to startsWith for nested routes
  const exact = PAGE_TOURS.find(t => t.route === route && t.roles.includes(role));
  if (exact) return exact;
  return PAGE_TOURS.find(t => route.startsWith(t.route + "/") && t.roles.includes(role)) ?? null;
}

export function getToursForRole(role: TourRole): PageTour[] {
  return PAGE_TOURS.filter(t => t.roles.includes(role));
}