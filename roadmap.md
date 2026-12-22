# Roadmap — Money loop (plan in .lovable/plan.md)
- [x] Phase 0: Luhn NPI on signup/onboarding, SMS button removed, Fleet Map hidden from nav, stale vocabulary note fixed
- [x] Phase 1 (logic): pre-dispatch document evaluator + tests; checklist table (empty)
- [x] Phase 2 (data): prior-auth requests/events tables, esMD-ready
- [x] Phase 6 (logic + data): denial routing table (empty) + routeDenial + tests
- [x] Phase 3: document gate on Scheduling drag-assign + Truck Builder assign (Dispatch board has no run-assign path)
- [x] Phase 4: Prior Auth tab, packet PDF, in-tab re-auth reminders (no notifications/cron yet)
- [ ] Phase 2b: stamp affirmed UTN on 837P — CHANGES BILLING OUTPUT, needs approval
- [x] Phase 5: covered O/D flag-only + modifier/HCPCS check (logic; O/D shown in dispatch gate). Blocking waits on compliance sign-off
- [x] Phase 6b: routing card, rule editor, separate filing/reopening/redetermination clocks
- [ ] Phase 7: crossover/QMB (waits on GA Medicaid amount)
- [x] Phase 8: Medicare fee-schedule estimate in Missing Money paid-short check
- [x] Phase 9: Maintenance section (intervals, defects, checkoff import)
- [x] Phase 10: Day plan preview in Truck Builder
- Waiting on: biller checklist + CARC/RARC map (Rhonda), GA Medicaid crossover amount, esMD/HIH, Office Ally 270/271, Maps key, pricing numbers
- [ ] Modifier/HCPCS check not yet shown on claim cards (logic only)
- [ ] Signed-in walkthrough of new screens not verified (MFA)

# Creator-side exposure lock-down (approved plan 2026-12-15)
- [x] Findings 1-12 and decisions A-E built and checked against the live database as owner, crew, signed-out and creator
- [ ] Signed-in walkthrough of creator screens (company detail, tickets, quarantine, email activity) not done (MFA)

# 837P fixes (approved 2026-12-16, plan in .lovable/plan.md)
- [x] Item 3: payer directory form (OA payer ID + filing indicator), readable block messages, dead link, setup guidance, payer name on claim
- [x] Item 1: shared origin/destination address resolution, export/submit blocker, no UNKNOWN, trigger snapshot, backfill unsent only
- [x] Item 2: ISA15 by company type on download + submit; vendor test_mode creator-only; Peachtree flagged sandbox
- [ ] Signed-in walkthrough of the new payer form and a fresh 837P download not done (MFA)
- [x] Address hold on the Billing board claim card

# Central payer catalog (approved 2026-12-21, plan in .lovable/plan.md)
- [x] Catalog table + verified seed (5 GA payers) + creator screen + Office Ally payer-list importer (CSV)
- [x] Shared lookup rule (browser + server copy), all callers switched, block wording
- [x] Enrollment re-pointed at catalog, creator-edited, warning only when enrollment required
- [x] Patient chart plan picker; claim copies the chosen plan
- [x] Customer Payer Directory tab, onboarding text, notices
- [x] ISA15 = P for all files (OATEST file name is the only test signal)
- [ ] Signed-in walkthrough of the Payer Catalog screen, importer and plan picker not done (MFA)
- Waiting on: Office Ally payer-list file (to check the importer against its real columns); biller confirmation of MC for the three Medicaid managed-care plans; commercial payers + their filing indicators

# Single creator-held Office Ally connection (approved 2026-12-21, plan in .lovable/plan.md)
- [ ] 835 parser payee read corrected to 5010 (N1*PE) + synthetic fixtures
- [ ] Single-inbox 835 routing (store once, split per transaction, NPI then Tax ID, quarantine) via the ack ingest path
- [ ] Connection status on the vendor row; per-company connection/password tables retired; owner write access removed; plaintext password removed
- [ ] Gating: platform connection active + company approved for Submit / Check Payments / eligibility
- [ ] Dead wizard + owner connection test + owner credential save removed; failures notify creator
- [ ] "Fetch acknowledgments" button fixed; runbook rewritten
- Paused at the user's credit check-in: connection/inbox schema applied; parser and pure routing written, not yet wired to ingest or checked. Password row retained by explicit instruction.

# Peachtree sandbox for the prospect (requested 2026-12-22)
- [x] Prospect owner login (al@medcareems.net), email pre-confirmed, Marcus Webb untouched
- [x] First sign-in: only the authenticator setup; tour popups suppressed for this login
- [x] Crew on Unit 7 (Darnell Price + prospect) and runs Dec 22-31; Gloria Hampton on Medicare Georgia
- [x] Publish requested (confirm the live site serves the new version)
- [ ] Not checked past the authenticator screen (enrolling would use up his setup)
- [x] Office-side guide cards and Help panel text corrected; prospect's guide cards re-armed
- [x] Darnell Price confirmed on Unit 7 for Dec 22-31 (already assigned; not checked on screen, no password)
- [ ] Crew Dashboard help still says the PCR opens at the patient-contact tap; not settled against the page
