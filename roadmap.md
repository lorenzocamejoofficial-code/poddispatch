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
- [ ] Address hold shows at export/submit, not yet on the Billing board claim card (needs owner go-ahead)
- Waiting on: verified Office Ally payer IDs (Lorenzo); decision whether test companies should send ISA15=P per Office Ally's guide

# Central payer catalog (approved 2026-12-21, plan in .lovable/plan.md)
- [ ] Catalog table + verified seed (5 GA payers) + creator screen + Office Ally payer-list importer
- [ ] Shared lookup rule (browser + server copy), all callers switched, block wording
- [ ] Enrollment re-pointed at catalog, creator-edited, warning only when enrollment required
- [ ] Patient chart plan picker; claim copies the chosen plan
- [ ] Customer Payer Directory tab, onboarding text, notices
- [ ] ISA15 = P for all files (OATEST file name is the only test signal)
