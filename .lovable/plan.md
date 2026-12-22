# Peachtree sandbox for the prospect: findings and recommendation

Investigation only. Nothing was changed. I could not sign in to click through the screens (two-step verification), so everything below comes from the code and the live data.

## 1. Crew access with one login

Yes, Marcus Webb's login can already do both sides. No second account or extra role is needed.

- Owners can open every crew page (Crew Dashboard, Patients, Schedule, Checklist, PCR, My Certifications). The only requirement is three approved, unexpired, self-confirmed certifications. Marcus has all three (EMT number to 2028, CPR to 2027, driver's license to 2030).
- He is already on a crew: Unit 7 with Darnell Price, but only for Dec 15.
- How he gets there: choose the crew entrance on the sign-in page, or open /crew-dashboard directly. The office menu has no link to the crew side and the crew menu has no link back, so switching means typing the address or signing out and back in.

What stands in the way of a smooth demo:

- The login email in your message has a typo. The account is marcus.webb@peachtreemedtransport.com (peachtree, with the second "e").
- Marcus has an authenticator app enrolled. Every sign-in asks for its 6-digit code, so the prospect cannot sign in alone unless they hold that authenticator. Owner, manager, dispatcher and biller logins all require this; crew logins do not.
- The crew side shows runs only on days the person is crewed on a truck that has runs. The sandbox has one crew day (Dec 15), two runs (Dec 15), and nothing today or later. Right now the Crew Dashboard and PCR list would be empty.
- A crew-only login already exists: Darnell Price (darnell.price@peachtreemedtransport.com), no authenticator, same three certifications. It is the simplest "crew side" login to hand over.

## 2. Help and guided cards

There are two systems, and both exist on both sides.

- First-visit popup ("Quick tour"): opens automatically the first time a user visits a page. Seen/skipped state is stored per user and per page in `user_tour_progress`. It can be reset by the user under Account > Product Tours > "Reset all tours", or by deleting that user's rows. Marcus has 8 pages marked seen and Darnell 4, so neither would see them fresh today.
- Help panel (questions and answers): on the crew side it is the "?" icon at the top right. On the office side there is no top-right button; it is the "Help" item inside the account menu. It has no seen state, so nothing to reset.

Pages with a first-visit popup:

- Office: Owner Dashboard, Dispatch, Scheduling, Crew Schedule Delivery, Patients, Trips, Billing, Remittance Import, Reports, Facilities, Compliance, Employees, Trucks & Crews, Settings, Override Monitor, Migration, Onboarding, Email Activity.
- Office pages without one: 837P Export, Account, Certification Queue, office-created PCR.
- Crew: Crew Dashboard, Patients, Schedule, Checklist, PCR, My Certifications. An owner on the crew side gets the crew popups too.

Pages with a help panel:

- Office: all of the above plus 837P Export and Account. Missing: Crew Schedule Delivery (the text exists but is filed under a different name than the page asks for, so the panel never opens), Certification Queue, office-created PCR.
- Crew: Crew Dashboard, Patients, Schedule, Checklist, PCR. Missing: My Certifications.

## 3. Accuracy

Wrong or stale, confirmed against the pages:

- Patients popup, steps 1-2: tells the user to click "Discover Coverage". There is no such button on Patients; only "Verify Insurance" exists. The Onboarding popup repeats this.
- Billing popup, step 2: describes "5 stages (Draft, Submitted, Paid/Partial, Denied, Closed)" and a "Unified Work Queue". Neither label appears on the page; the tabs are Claims Board, Charge Master, Missing Money, Payer Directory.
- Billing popup, step 1: "Medicare is seeded from CMS automatically". Your own note says seeded rates are unverified.
- Settings popup, step 2 and closing step: "clearinghouse credentials", "any time you change clearinghouses". Customers no longer have any.
- Settings help: "Clearinghouse credentials (Office Ally) are configured separately, on the Billing & Claims page". No longer true.
- Employees help: owner role "clearinghouse credentials", manager "cannot edit clearinghouse". No longer true. Employees popup says "the Invite button"; the button is "Add Employee".
- Onboarding help: "you need to connect Office Ally" and "upload them to your clearinghouse portal". Contradicts the single-account model.
- Billing help: "upload it to your clearinghouse portal"; Payer Directory described as the customer's own list of payer IDs (now a shared read-only list plus own contacts); "Check for Payments (poll Office Ally)" now only refreshes what has arrived.
- 837P Export help: "the trading partner ID your clearinghouse assigned you" and "Most companies connect Office Ally". The submitter is PodDispatch for everyone.
- Facilities popup: lists Hospital, SNF, Assisted Living, Dialysis Center, Wound Care Clinic, Physician Office. The page offers Dialysis, Hospital, SNF/Nursing, Outpatient Specialty, Assisted Living, Private Residence.
- Trips popup, step 2: "Use the Kickback Checklist" on the Trips page. That checklist only appears inside a PCR that was sent back. The PCR help also presents it as always there.
- Dispatch popup: "Comms Outbox"; the page calls it Communications.
- Trucks popup: "Each truck stores its NPI alignment". The Trucks page has no NPI field.
- Crew Schedule Delivery popup: "Send Email pushes it to every active crew member". The page sends to one recipient.
- Migration popup: says trips and employees can be imported and that parallel mode "imports into a sandbox". The help panel for the same page says only patients and facilities are imported and parallel mode compares outputs.
- Crew Dashboard: popup says open the PCR from the menu and ends with "In Service"; the help says tapping At Patient opens the PCR and ends with "In Quarters". One of the two is wrong; I have not settled which.

Needs your call rather than a fix: three places say the 45-minute gap is an optional warning, off by default. That matches the Settings switch, but your standing rule says the 45-minute gap is enforced.

Generic but not wrong: Owner Dashboard, Reports, Compliance popups.

The crew popups for Patients, Schedule, Checklist, PCR and My Certifications read accurately against the code.

## 4. Publish-readiness

The published site is the version from Dec 16. It predates all 14 changes since: addresses, payer catalog, single connection, payment routing, Georgia test connection.

What the old published version does against today's database:

- "Check for Payments" on Billing calls a function that has been removed. It will show an error.
- It decides whether electronic billing is "set up" from a table owners can no longer read, so it shows Peachtree as not connected. The current version uses the platform connection and shows it as available.
- The Medicare claim's 837P still goes through the old per-company payer lookup and old address logic: the same three defects you first reported (wrong address lines, "no_directory_match" with a raw ID, dead fix link).
- The patient chart has no insurance plan picker.

Recommendation: publish. The old version is the one that is out of step; the new one matches the database.

Things that could still confuse the prospect on the new version:

- Electronic "Submit" in the sandbox queues a test file. Whether it uploads depends on the outside upload worker, which is not in this project. For the demo, show the 837P download instead.
- "Verify Insurance" has no eligibility service behind it yet, so it is unavailable.
- Finishing a PCR may also try the Georgia test submission. A failure there never blocks billing, but can show a "Georgia XML was not queued" message. I have not confirmed whether Peachtree is set to use the Georgia path or whether the three Georgia sign-in secrets are set.
- Gloria Hampton has no insurance plan picked on her chart. The claim should still resolve to Medicare Georgia by default; I have not run the export to confirm.
- The 30-minute idle sign-out applies during the demo.
- Not exercised on real files: the payer-list importer, the payment inbox, a real Office Ally payment file. None are on the prospect's path.

## Proposed work (after approval)

1. Sandbox data, Peachtree only
   - Clear the seen/skipped popup records for Marcus and Darnell (12 rows) so every popup shows fresh.
   - Put Marcus and Darnell on Unit 7 for the demo dates.
   - Generate the Mon/Wed/Fri dialysis runs for those dates and assign them to Unit 7, so the Crew Dashboard and PCR have something to open.
   - Pick Medicare Georgia on Gloria Hampton's chart.
2. Card text corrections: every item listed under "Wrong or stale", in the popup and help text only. No behaviour changes.
3. Missing help: make the Crew Schedule Delivery help open; add help for My Certifications; add a popup for 837P Export.
4. Check the Peachtree 837P download end to end in the preview, then publish.

Optional ideas

- A "Switch to crew view" link in the office account menu and "Back to office" on the crew side, shown only to people who can use both.
- A "Help" button visible at the top right on the office side, matching the crew side.

## Decisions needed from you

- Sign-in for the prospect: (a) you hand them Marcus's login and they need his authenticator code each time; (b) I add a new manager login for the prospect, who sets up their own authenticator on first sign-in, plus Darnell's login for the crew side; or (c) you run the demo yourself.
- Demo dates, so the crew days and runs land on the right days.
- The 45-minute gap wording: enforced or optional.

## Technical details

- Popups: `src/components/tour/PageTour.tsx`, content in `tourContent.ts`, mounted in `AdminLayout` and `CrewLayout` (crew forces the crew set). State: `user_tour_progress (user_id, page_key, skipped, completed_at)`.
- Help: `ContextualHelpPanel` + `helpContentQA.ts`. `AdminLayout` asks for `/crew-schedule-admin`, which has no entry; the text sits under `/crew-schedule`. `helpContent.ts` is used only by the share-link run sheet.
- Crew gate: `CrewRouteGate` / `useCrewViewEligibility` (`crew_assignable` + no unconfirmed certifications). Two-step gate: `MfaEnrollmentGate` for owner, manager, dispatcher, biller.
- Published commit `aafaf4cd`; old code reads `clearinghouse_settings.is_configured` and invokes `retrieve-remittance-officeally`.
- Data step uses sandbox rows only; no schema change.
