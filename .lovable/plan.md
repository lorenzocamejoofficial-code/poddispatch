# Money Loop + Half-Built Audit — Phased Plan

## Corrections to the audit (verified this pass)
- transport-vocabulary.ts: its header still says "Stage 0, not wired", but clinical-transport.ts, claim-readiness.ts, CreatePcrDialog and IntakeAxes import it, and DB triggers mirror it. It is live. Action: fix the stale comment only.
- NPI checksum: src/lib/npi-luhn.ts already exists and the 837P generator uses it. CompanySignup, OnboardingWizard, BillerPcsPanel and oatest-run still use the loose 10-digit regex.
- CMS data: cms_zip_locality (42,956 rows) and cms_ambulance_fee_schedule (1,308 rows) are already loaded, and underpayment.ts exists. A6 is "wire up", not "ingest".
- Company deletion: manage-company `delete`/`archive` are already soft-archive only; physical removal goes through the guarded purge_test_company. Item: verify, don't rebuild.
- payer_billing_rules exists but is empty, so it is a candidate home for biller-supplied rules.

## External-input gates (nothing below invents these)
- G1 Biller (Rhonda): document-sufficiency checklist ("complete enough to be affirmed").
- G2 Biller: CARC/RARC to action mapping.
- G3 Georgia Medicaid: ambulance crossover payment amount/method.
- G4 HIH vendor + esMD onboarding: needed only for electronic PA submission (later).
- G5 Office Ally: eligibility 270/271 credentials/contract.
- G6 Owner: pricing numbers.
- G7 Google Maps API key + crew GPS consent policy.
- G8 Biller/compliance sign-off on the covered origin/destination table (42 CFR 410.40) before it can block anything.

## Phase 0 — Small cleanups (no gates)
1. NPI Luhn — FINISH. Replace the remaining regex checks with isLuhnValidNpi (signup, onboarding, BillerPcsPanel, Patients, oatest-run copy). Add tests.
2. transport-vocabulary — FINISH (comment only).
3. Company archive/purge — FINISH (verify). Add a regression test that archive never deletes; keep the purge FK-coverage test.

## Phase 1 — Shared document engine (foundation for A1, A2, A3 appeals)
- New table `patient_documents` (company-scoped RLS): kind (pcs, medical_record, pa_decision, signature), status, signed_at, signer credential, valid_from/until, storage path (private bucket). It reuses document_attachments where possible; audit before adding a column.
- New table `document_checklists` + `document_checklist_items` (company-scoped, versioned). These hold the configurable sufficiency rules (G1). Ship them empty with "unconfigured" status. There will be no default medical judgment, only the already-coded objective checks: PCS present, signed, dated within 60 days of the run date.
- Pure evaluator `src/lib/document-sufficiency.ts`: (patient docs, checklist, run date) gives pass/flag/block reasons. It extends pcs-consistency.ts and pre-trip-readiness.ts and does not duplicate them. The half-built "PCS 60-day vs run_date" check is FOLDED IN here.

## Phase 2 — RSNAT PA data model (esMD-ready)
- Tables: `prior_auth_requests` (patient, supplier/requestor snapshot, status submitted → pending → affirmed/non_affirmed/expired, UTN, decision dates, window start/end, `submission_channel` enum fax|eservices|esmd, `esmd_transaction_id` and `hih_id` nullable), plus `prior_auth_events` (append-only lifecycle).
- Trip usage comes from the existing rsnat-trip-count helper (exact-count, company-scoped). Rules stay as they are in memory: cap 40/60 days, exclude cancelled/no-show, and a grace of 3 round trips without a PA (confirm the grace wording with the biller before enforcing).
- 837P: stamp the affirmed UTN in edi-837p-generator.ts (prior-auth REF segment). This is billing-output-affecting, so it gets a flagged review and tests.

## Phase 3 — A1 Pre-dispatch gate (UI)
- Hook into the assignment/dispatch path in Scheduling.tsx and DispatchBoard via one shared `evaluateDispatchDocuments()` (document-sufficiency + PA state).
- Behavior: objective failures (expired/missing PCS, past grace with no affirmed UTN, over cap) block with an OVERRIDE gate plus audit. Checklist items flag only until the biller marks them blocking (G1).
- Acceptance tests: a recurring dialysis patient on round trip 4 with no UTN is flagged; an expired or incomplete PCS is flagged.

## Phase 4 — A2 PA packet + lifecycle UI
- Packet generator `src/lib/pa-packet.ts` (PDF, reusing claim-review-pdf.ts patterns) for fax or eServices upload by a person. No portal automation.
- Patient "Prior Auth" tab: status, UTN entry, trips used/remaining, expiry. A daily re-auth reminder extends generate_rsnat_auth_alerts.
- Later (G4): an esMD sender behind a `PaSubmissionProvider` seam, mirroring CoverageProvider.

## Phase 5 — A4 Covered origin/destination + modifiers
- Modifiers already exist (ambulance-modifier.ts, derive_ambulance_modifier_letter, leg-location-types.ts). CONTINUE: add a pure `covered-od.ts` table of covered pairs per 42 CFR 410.40, cited inline, plus a modifier-to-HCPCS consistency check.
- It flags first; it becomes a claim blocker only after G8 sign-off. It feeds claim-blockers.ts.

## Phase 6 — A3 Denial routing
- Table `denial_routing_rules` (company-scoped, with an optional platform default set left empty): CARC/RARC pattern, then action corrected_claim|reopening|redetermination|write_off_review, plus a deadline policy. Populated from G2.
- Extend classify-denial.ts and DenialRecoveryEngine.tsx to use the table; unmapped codes go to "needs biller mapping". Do not replace either.
- Clocks: separate timely-filing (12 months from DOS, existing timely-filing logic) and appeal clocks (reopening/redetermination from the remit date, configurable). Redetermination reuses the Phase 1/4 packet.

## Phase 7 — A5 Crossover / QMB
- Extend create-secondary-claim.ts and SecondaryClaimPanel: add a QMB/dual flag sourced from confirmed Coverage review. Expected recovery = lesser-of (coinsurance, Medicaid allowed minus Medicare paid), in integer cents, shown as "estimate pending GA rate" until G3.
- Hard block: no patient statement or self-pay balance for QMB coinsurance (in claim-blockers and patient billing paths). Tests for the exact cents math.

## Phase 8 — A6 Expected payment
- WIRE the existing CMS tables into underpayment.ts: ZIP → locality/rural, base + mileage, rural adjustments. Use it for expected-payment and underpayment flags only; never write charge_master.

## Phase 9 — Fleet maintenance v1 (D)
- Tables: `fleet_service_schedules` (truck, interval by miles/days, last done), `fleet_service_records`, `fleet_defects` (sourced from failed vehicle_inspections / vehicle_inspection_alerts items, status open → deferred → fixed), and an out-of-service window on trucks (an OOS concept exists in memory; verify the column before adding one).
- UI: a "Maintenance" tab in TrucksCrews. Due/overdue badges come from the latest odometer in inspections/daily_truck_metrics.
- OOS feeds truck-suggestion-candidates (exclude) and the optimizer capacity input.

## Phase 10 — Schedule optimization next increment (C)
- CONTINUE: build a pure "whole-day proposal" `src/lib/board-arranger.ts`: a greedy run-priority ordering over suggestTrucksForRun with OOS-aware capacity. It outputs a proposed assignment diff, read-only, shown as a preview the dispatcher accepts run by run through existing assign paths. No auto-commit.

## Half-built decisions
- Eligibility 270/271 + discovery — CONTINUE, gated on G5. The Coverage seam already exists; add an OfficeAllyProvider when credentials are available. Keep the live check-eligibility function.
- SMS direct-send — KILL for now. It's low money impact and PHI/consent heavy, and copy/email covers the need. Remove "Coming Soon" or keep it hidden.
- PCS 60-day check — FOLD into Phase 1.
- NPI checksum — FINISH (Phase 0).
- Live Fleet Map — PARK (keep the code, hide the nav), gated on G7 plus a BAA review for location data.
- archive/hard-delete — FINISH as verification only (Phase 0); it already works archive-only.
- transport-vocabulary — FINISH (comment); it's already wired.

## Phase 11 — Pricing (E)
- Placeholder only: update plan-pricing.ts config once G6 numbers arrive. No price changes before then.

## Technical details
- Dependency order: 0 → 1 → 2 → 3 → 4 → 5 → 6 → 7 → 8, with 9 → 10 running in parallel after Phase 0.
- Every new table: company_id, RLS company isolation, explicit grants, queries scoped with getActiveCompanyId/NO_COMPANY, and additive migrations.
- Money in integer cents. No PHI in logs or URLs; packets live in a private bucket.
- The NEMSIS/CTA path is untouched throughout.
