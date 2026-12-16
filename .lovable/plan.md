# 837P investigation: destination address, ISA15, payer-directory block

Read-only investigation. Nothing was changed. Findings come from the live record for claim a3f72aed and the current code.

## Summary

| Item | Verdict | Severity |
|---|---|---|
| 1. Drop-off address incomplete | Real defect (data snapshot + missing guard) | High, likely rejection |
| 2. ISA15 = P while vendor test_mode is on | Working as designed, but two code paths use different rules | Medium, needs an owner decision |
| 3. Payer-directory wall | Real defect, larger than reported: tenants have no screen to enter the two required fields | High, blocks every new customer |

## Item 1 - Drop-off address: real defect

What the data shows
- The facility record is complete: Northside Dialysis Center, 1820 Clairmont Rd, Decatur, GA 30033.
- The claim's saved destination address is the facility NAME, not an address. Destination city, state and ZIP on the claim are empty. The run has no facility link (destination_facility_id is null); the trip stores only the name as free text.
- So the address is not lost in the EDI mapping. It was never copied onto the claim.

Why
- The claim-creation trigger (`auto_create_claim_on_pcr_submit`) copies the trip's destination text straight into `destination_address` and derives the ZIP by looking for five digits in that text. A facility name has none.
- The export (`EDIExport.tsx`, and the same logic in `queue-claims-for-submission.ts`) prefers the claim snapshot and only looks up the facility's address when the snapshot is empty. The snapshot holds the name, so the lookup never runs.
- The generator then prints the name as N3, and an N4 with only the state. The "GA" is a guess: the address parser cannot read the name, so the export falls back to the company's state.
- Pickup looked right only because the trip's pickup text was a full street address.
- No guard exists. Readiness checks the pickup ZIP (Loop 2310E) but nothing on the destination, and nothing on street/city for either end. The generator also still has an "UNKNOWN" street placeholder for both loops.

Scope: 2 of the 6 unsent claims in the database have no destination ZIP.

Proposed approach
1. Resolve the destination (and origin) address when building the 837P in this order: linked facility id, then exact facility-name match in the company, then the claim text only if it parses to street + city + state + ZIP. Same shared helper for download and submit paths, so they cannot drift.
2. Fix the snapshot at the source: the claim trigger stores the facility's real address, city, state and ZIP when the destination matches a company facility by name. New migration, additive.
3. Add a readiness blocker for both ends: street, city, state and ZIP must all be present, otherwise the claim is held with "Drop-off address incomplete - add the address to the facility" and a link to the facility. Remove the "UNKNOWN" placeholder so an incomplete address can never be printed.
4. Backfill only unsent claims (needs review / ready / needs correction, never submitted). Submitted, paid, denied and closed claims untouched.
5. Tests: facility-name destination yields full N3/N4; incomplete origin or destination blocks; pickup output byte-identical for claims that are already complete.

This changes 837P output (Loop 2310F, and 2310E only where it was incomplete). Flagged for your review before shipping.

## Item 2 - ISA15: intended, with an inconsistency

What drives it
- Download (`EDIExport.tsx`): "T" only when the vendor record's test_mode is on AND the signed-in user is the platform creator. Everyone else gets "P". The code comment states this is deliberate: test envelope is a creator-only diagnostic. The narrow submitter lookup also returns test_mode only to creators (your earlier decision).
- Submit to clearinghouse (`queue-claims-for-submission.ts`): "T" only when the COMPANY is flagged sandbox or creator test tenant. The vendor test_mode is ignored on purpose.
- Peachtree Medical Transport is flagged as neither sandbox nor test tenant, and the file was generated as an owner. Both rules give "P". The file is labelled exactly as designed.

What is actually wrong
- Two different rules decide the same indicator. A creator downloading for a real company with vendor test_mode on gets "T"; submitting the same claim gives "P".
- The vendor test_mode switch does not do what its name suggests for tenants, which is what misled the walkthrough.

I can't confirm from here what Office Ally requires for ISA15 on test files. My understanding is that Office Ally routes test files by the OATEST keyword in the file name, which the app already adds in test mode, but that should be checked against the Office Ally companion guide before changing anything.

Proposed approach (needs your decision)
- Option A (recommended): one rule everywhere, by company type. Sandbox / test-tenant companies always produce "T" + OATEST file name; real companies always "P". Download and submit share `isTestCompanyRow`. The vendor test_mode switch stops influencing ISA15 and is relabelled as creator diagnostics only. No tenant can mislabel a live file, and no secret switch can turn real claims into test files.
- Option B: vendor test_mode controls every company's files. Simple to explain, but one switch would silently turn all customers' real claims into test files, and it would mean exposing that flag to tenants (against your creator-data rule).
- Either way: if Peachtree is meant to be a test company, it should be flagged as one. Today it is treated as a real customer everywhere, including live submission.

## Item 3 - Payer directory: real defect, bigger than the message

(a) Is there a setup step? No.
- The six-step onboarding has no payer step. Nothing creates directory entries for a new company; only 2 of 4 companies have any, from a one-time load in April.
- The Payer Directory tab exists (Billing & Claims), but its form has no fields for the Office Ally payer ID or the claim filing indicator. Those two columns are read by export, submit and the pre-submit checklist, and written by no tenant screen. A new customer cannot fix the block themselves even after finding the tab; it took a direct database insert, as you did.
- The readiness "Open payer directory" link points to a page address that does not exist (`/billing-settings`); the real tab is under Billing & Claims.
- The message is the raw lookup detail, including the company id and internal table name.

(b) Should payer name be filled upstream? Yes, it is never filled.
- The claim trigger writes payer type only. All 6 claims in the database have an empty payer name. The patient chart stores "medicare" as the payer, with no payer id.
- Consequence: every lookup falls to the last rule, "match by type, only if the company has exactly one entry of that type". It works for a single Medicare entry, but a company with two commercial payers will hit an "ambiguous" block on every commercial claim.

Proposed approach
1. Add Office Ally payer ID and claim filing indicator to the Payer Directory form (filing indicator as a fixed list: MB Medicare Part B, MC Medicaid, CI commercial, and the other valid X12 codes), both required to mark an entry "ready to bill".
2. Guide new customers: a Billing & Claims banner and a pre-submit item "Set up your payers" when a payer type the company bills has no ready entry. I would not pre-fill payer IDs; they vary by state and contractor, and guessing one mis-routes claims. Decision for you: do you want PodDispatch to pre-load a suggested Georgia list (Medicare, Medicaid) that the biller must confirm, in which case I need the IDs from you?
3. Readable block message built from the reason, never the raw detail: "Add Medicare to your payer directory", "Medicare entry is missing its Office Ally payer ID", "More than one commercial payer - choose the payer on the patient chart". No company id, no table names. Fix the dead link.
4. Carry the payer name onto the claim when the patient chart names a specific payer, and let the patient chart pick the payer from the directory. This is the larger piece; it can follow 1-3.
5. Tests for each message, the "ready to bill" rule, and the lookup with name present.

Items 1-3 here do not change 837P output. Item 4 changes which directory entry is chosen, so it changes NM1*PR / SBR09 for companies with several payers of one type: flagged for review.

## Cleanup note
The synthetic "Medicare Georgia" entry (10202 / MB) you inserted is still in Peachtree's directory. I have not verified 10202 as the correct Office Ally ID for Georgia Medicare Part B; confirm or remove it before any real submission.

## Suggested order
1. Item 3 steps 1-3 (unblocks new customers, no claim output change).
2. Item 1 (output change, reviewed).
3. Item 2 after your A/B decision.
4. Item 3 step 4.

## Decisions needed
- Item 2: Option A or B; and is Peachtree a test company?
- Item 3: pre-load a suggested payer list or leave it empty with guidance?
- Item 1: approve the blocker on incomplete origin/destination addresses (it will hold claims that export today).

## Technical details
- Files: `src/lib/edi-837p-generator.ts` (loops 2310E/F, lines ~737-761), `src/pages/EDIExport.tsx` (address resolution ~497-506, 906-910; ISA15 ~307-315), `src/lib/queue-claims-for-submission.ts` (~96-110, 345-349), `src/lib/claim-readiness.ts` (~479-499, 592-605), `src/lib/payer-directory-lookup.ts`, `src/components/billing/PayerDirectoryTab.tsx`, `src/lib/submission-mode.ts`.
- Database: new migration replacing `auto_create_claim_on_pcr_submit` (address snapshot, payer name); guarded backfill of unsent claims. No table or column changes; `oa_payer_id` and `claim_filing_indicator` already exist.
- NEMSIS/CTA path untouched. All reads company-scoped. No PHI in messages or logs.
