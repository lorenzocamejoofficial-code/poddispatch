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
