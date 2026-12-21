# Central payer catalog for the single Office Ally submitter model

## Does your read match the code?

Yes. Confirmed from the code and live data today:

| What you described | What the code and data show |
|---|---|
| One submitter for everyone | One vendor row: submitter ID 421876202, PODDISPATCH LLC. The envelope is read through a shared lookup. Already correct, not touched by this plan. |
| Payer setup is per customer | `payer_directory` requires a company on every row, and only that company's billing users can read or write it. The Office Ally payer ID and filing indicator are columns on that per-company row. |
| Lookup is per customer | `resolvePayerForClaim` filters every step by company (payer ID → name → "only one payer of this type"). A company with no rows always gets `no_directory_match`. The Simulation Lab runner carries its own copy of the same per-company lookup. |
| Customers are told to set payers up | The "Verify Your Rates" onboarding step tells them to add Office Ally payer IDs; a yellow "Set up your payers before your first claim" notice shows on Billing & Claims and EDI Export; block messages say "Add X to your payer directory (with its Office Ally payer ID…)". |
| New companies start empty | Nothing seeds a new company. Peachtree had zero rows until the one synthetic Medicare row. Only 5 rows exist in total, all in two sandbox companies. |
| Enrollment table exists | `customer_payer_enrollments` (ERA / EFT / EDI flags with dates, per company) points at the per-company `payer_directory` row. It has 0 rows. It is editable by the customer's billing users and is used only as a soft warning before submit. |

Three more things I found that affect the design:

1. The patient chart stores only a payer class (Medicare, Medicaid, commercial…), never a specific plan. Claims carry the class word as the payer name. Medicare and Medicaid work only through the "exactly one payer of this type" fallback. With two commercial payers in a catalog, a commercial claim cannot pick one. A shared catalog makes this unavoidable: commercial, Medicaid managed care and Medicare Advantage patients need a specific plan chosen on the chart.
2. The per-company directory also holds things that are legitimately the customer's or are not Office Ally mappings: payer phone, fax, portal, claims address, notes and timely-filing days. Four screens and the task generator read timely-filing days from it.
3. `payer_directory.claim_filing_indicator` is required in the database, so a customer cannot save a contact-only entry without picking one.

## Proposed structure

```text
payer_catalog  (NEW, central, creator-owned, no company)
  payer name, payer class, Office Ally payer ID, claim filing indicator,
  default-for-class flag, other names it is known by, enrollment-required flag,
  default timely-filing days, verified date, active flag
        ^                         ^                        ^
        |                         |                        |
patients.primary/secondary   claim_records           customer_payer_enrollments
  plan picked on chart        catalog payer snapshot   (per company + catalog payer)
                                                        EDI / ERA / EFT status

payer_directory  (kept, per company)  ->  contact details, notes, timely-filing override only
```

### 1. Central catalog (`payer_catalog`)
- One row per payer, shared by all companies. Only creators can add, edit or deactivate. Billing roles in any company can read it.
- At most one active "default for class" row per payer class. Intended use: Georgia Medicare Part B and Georgia Medicaid fee-for-service, so a plain Medicare or Medicaid patient bills with nothing extra chosen. Commercial has no default.
- A row is usable only when it has both the payer ID and a filing indicator and is active (same "ready to bill" rule as today, moved to the catalog).
- New creator screen "Payer Catalog" to maintain it, including which companies are enrolled with each payer.

### 2. Payer lookup (one shared rule)
New order, no company filter on the mapping itself:
1. The specific catalog payer saved on the claim (from the plan picked on the patient chart).
2. Exact, case-insensitive match of the claim's payer name against catalog names and "also known as" names.
3. The catalog default for the claim's payer class.
4. Otherwise held, with a message naming what to do: "Choose the insurance plan on the patient chart" (commercial with no plan), or "This payer isn't set up for electronic billing yet. Contact PodDispatch support" (not in the catalog). Never "enter a payer ID".

The pure matching rule moves into an import-free module copied to the server functions by the existing sync script, so the real export, the submit queue, the claim review printout and the Simulation Lab runner all use one copy (same pattern as the address and test/live rules). Secondary claims resolve the primary payer through the same rule.

### 3. Patient chart and claim
- Add an "Insurance plan" picker beside the payer class, listing catalog payers of that class. Optional when the class has a default; required to bill when it does not (commercial). Same for the secondary payer.
- The claim-creation trigger copies the chosen catalog payer and its name onto the claim. Existing free-text fields keep working.

### 4. Enrollment stays per company (`customer_payer_enrollments`)
- Re-point it at the catalog payer (new link column; the old one becomes optional). No data to migrate: the table is empty.
- Meaning unchanged: this company's EDI / ERA / EFT enrollment status and dates with this payer.
- Recommended: PodDispatch (creator) sets the status, because enrollment is filed against PodDispatch's Office Ally account; customers see it read-only on their Payer Directory tab ("Enrolled", "Pending", "Not started") with what they need to sign.
- The pre-submit warning switches to the catalog payer. It stays a warning unless you choose otherwise (decision 3).
- `companies.medicare_enrolled` already exists as a signup answer; it is left as is and not merged into this table.

### 5. Customer "Payer Directory" tab, repurposed
- Shows the shared catalog payers (name, class, enrollment status for this company) read-only, plus the customer's own contact details, notes and timely-filing override.
- The Office Ally payer ID and filing indicator inputs and the "Ready to bill / Not ready" column are removed from the customer form. The old columns stay in the table, unread, for rollback.
- The filing indicator on the per-company table becomes optional so contact-only entries can be saved.

### 6. Onboarding and notices
- Remove the "add each payer's Office Ally payer ID…" sentence from the rates step.
- Remove the "Set up your payers" notice. Replace it with a notice only when something actually needs the customer: a claim whose patient needs a plan chosen, or a payer whose enrollment is pending.
- Creators get a list of payers that claims asked for but the catalog does not have.

### 7. Existing data
- The 5 per-company rows hold four distinct mappings (Medicare Georgia 10202/MB, Medicaid Georgia 77034/MC, Amerigroup 26375/MC, Peach State 68069/MC). None is verified against a source. See decision 1.
- No claim has ever been submitted with a company in production mode from these rows, so nothing sent is affected.

### No-regression guarantee
- The emitted 837P does not change shape: the payer loop and SBR09 still receive a payer ID, name and filing indicator; only where they are looked up changes.
- Tests prove the existing golden file is byte-identical when the catalog holds the same values the company row held.

## Build order
1. Catalog table, access rules, creator screen.
2. Shared lookup rule + switch all four callers; block wording.
3. Enrollment re-pointed; pre-submit warning switched.
4. Patient chart plan picker; claim trigger copies it.
5. Customer tab, onboarding text and notices.
6. Purge-list and load-test table lists updated; memory and build notes updated.

## Decisions I need from you
1. Starting catalog: (a) start empty and you enter verified IDs, or (b) carry the four existing mappings over marked "unverified" so the sandbox companies keep exporting, to be confirmed by you. I recommend (b), with unverified rows usable only by sandbox/test companies.
2. Should customers see the Office Ally payer ID and filing indicator (read-only)? They print in the customer's own 837P file and Office Ally's payer list is public, so I recommend visible read-only. Alternative: hide them and show names only.
3. Enrollment: keep it a warning, or hold a claim when the catalog marks the payer "enrollment required" and the company is not enrolled? I recommend warning now, hold later once the requirement per payer is verified.
4. Who edits enrollment status: creator only (recommended), or the customer's biller too?

## Needs external or billing verification (not code decisions)
- Every Office Ally payer ID, including the four above, against Office Ally's current payer list in your account.
- Which payers Office Ally lists as requiring provider enrollment before claims (837) and before remittances (835), and whether that enrollment is filed per provider NPI/Tax ID under PodDispatch's account.
- Georgia Medicare Part B: whether each provider must file an EDI enrollment naming PodDispatch/Office Ally as submitter with the Medicare contractor before claims are accepted, and which IDs it uses (NPI, PTAN).
- Georgia Medicaid and its managed care plans: trading-partner or billing-agent authorization per provider, and the correct filing indicator for managed care plans (the existing rows use MC; not verified).
- Whether Office Ally's aggregator arrangement needs anything in the file beyond the submitter ID to tie a claim to a customer (for example a per-provider registration).
- Timely-filing days per payer if the catalog is to carry defaults.

## Technical details
- New table `public.payer_catalog` with RLS: SELECT for billing roles and creators, all writes `is_system_creator()`; filing-indicator CHECK reusing the current 12-code list; partial unique index on `(payer_class) WHERE is_class_default AND is_active`; unique on lower(payer_name).
- `customer_payer_enrollments`: add nullable `catalog_payer_id` FK → `payer_catalog`, unique `(company_id, catalog_payer_id)`; `payer_id` made nullable. Policies changed per decision 4.
- `patients.primary_catalog_payer_id`, `patients.secondary_catalog_payer_id`, `claim_records.catalog_payer_id`: nullable FKs, additive. The existing text `primary_payer_id` / `secondary_payer_id` columns are left alone (the secondary one is a free-text form field and a Simulation Lab marker).
- `payer_directory`: `claim_filing_indicator` made nullable; `oa_payer_id` / `claim_filing_indicator` no longer read. Rollback: restore NOT NULL and the old lookup; no data dropped.
- New `src/lib/payer-catalog-core.ts` (pure, import-free: matching order, ready rule, block reasons) synced to `supabase/functions/_shared` by `scripts/sync-billing-to-edge.sh`; `payer-directory-lookup.ts` becomes a thin loader over it; `oatest-run` drops its inline resolver. Parity test like `oatest-parity.test.ts`.
- Callers updated: `EDIExport.tsx` (both paths), `queue-claims-for-submission.ts`, `claim-review-pdf.ts`, `claim-readiness.ts` wording, `PreSubmitChecklist.tsx`, `PayerDirectoryTab.tsx`, `PayerSetupNotice.tsx`, `OnboardingWizard.tsx`, `Patients.tsx`.
- Claim trigger: new migration version that also writes `catalog_payer_id` and the catalog payer name; no promotion logic added.
- Tests: lookup order (saved payer, name, alias, class default, ambiguous/none), unusable/unverified rows, tenant-safe wording, golden-file byte identity, parity of the server copy, enrollment warning, purge-list coverage.
- Timely-filing readers (work queue, denial recovery, pre-submit checklist, task generator) keep reading the per-company table in this change.
- NEMSIS path untouched. ISA15 untouched.

## Optional ideas
- Timely-filing fallback to the catalog default when a company has no override.
- Coverage-check results (which already carry a payer ID) suggesting the plan on the patient chart.
