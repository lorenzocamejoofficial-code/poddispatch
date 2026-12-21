# One creator-held Office Ally connection

Nothing has been changed. Findings are from the code and the live data today.

## What the existing code does

### 1. The connection
| Piece | What it holds | Who can read / write | Per company? |
|---|---|---|---|
| `vendor_clearinghouse_settings` | Submitter ID 421876202, submitter name/contact, receiver 330897513, test-mode flag, two eligibility URLs (both empty) | Creator only. Billing roles get just the envelope fields through a narrow lookup | No, one row. Holds no login |
| `clearinghouse_settings` | Host, port, username, upload/download folders, configured, active, auto-send, auto-receive, last send/receive, last error | The company's owner (and creator) can read, insert and update | Yes, one row per company, seeded empty at company creation |
| `clearinghouse_credentials` | The password, stored as plain text (the runbook says "encrypted"; the code stores it as typed) | Creator can read; written only by the save function, which accepts a company owner | Yes |
| ClearinghouseSettings wizard | Three steps: account, login + test, auto-send/receive | Written for the company owner | Yes, but **no screen renders it any more**; it is dead code |

Live data: exactly one connection row exists, on "Lorenzo Test Company" (host ftp10.officeally.com, username set, one stored password, configured = true, never a successful send or receive stamp, last error set). No other company has a login. So the platform login is currently filed as if it belonged to one tenant.

### 2. Sending
- There is no `send-claims-officeally` function. Sending is: Billing or Pre-Submit Checklist → shared generator → one row in `claim_submission_queue` (the 837P text, file name, the company, its claim ids) → an outside SFTP worker (Railway) uploads it and marks the row submitted.
- The app never reads any company's login to send. The worker uses its own stored login (per the runbook and the health check, which already says "single platform account").
- Each queued file belongs to one company: PodDispatch in the submitter envelope, that company's NPI/Tax ID as billing provider. Many providers under one submitter is therefore already how it works, as one file per company per submit. Live: 27 files uploaded, all test, all from the one test company.
- `test-officeally-connection` checks a typed username/password against an Office Ally web address, for a company owner. Only the dead wizard calls it.

### 3. Receiving
- **999 / 277CA:** already single-inbox. The worker posts each file to `ingest-acks-officeally` with a shared secret; files are stored once, creator-only, and routed to a company by the submitted file name → queue row → company; 277CA claim lookups are then limited to that company; anything unmatched or ambiguous is quarantined. Live: 31 files ingested.
- **835:** per-company. `retrieve-remittance-officeally` loops over company connection rows, signs in to an Office Ally web address with *that company's* username/password, lists files, and files each whole 835 under that company. De-duplication is per company.
- Safety net that already exists: each payment line's billing NPI is compared with the importing company's NPI; a mismatch or an unmatched claim is quarantined, never posted, and the creator can route it to the right company (which then gets only its own slice of the file). Claim matching order: payer control number → our control number (date + first 8 characters of the claim id) → member ID + date of service.
- Under one shared account today: every 835 would land under the single company that holds the login, and every other company's payments would sit in quarantine for manual routing. Nothing would mis-post, but nothing would post automatically either.
- No 835 has ever been received (0 files).

### 4. Auto-send / auto-receive and schedules
- Both toggles are per-company columns. Nothing reads auto-send. Auto-receive is read only by the "all companies" sweep in the 835 function.
- No scheduled job calls any Office Ally function (the health check's "scheduled poll" does not exist in the database). The sweep runs only when a creator presses a button.
- The creator "fetch acknowledgments" button calls the 835 function with a flag that function ignores, so it actually runs the 835 sweep.

### 5. Onboarding and what keys off "configured"
- The setup wizard no longer has a clearinghouse step; the progress flag is still computed but unused.
- A new company gets an empty connection row and has no screen to fill it, so it stays "not configured".
- "Configured" currently decides: the one-click "Submit Claims to Payers" button on Billing (otherwise only the manual 837P export link shows), the "Check payments" button, the remittance activity panel, and the eligibility button on Patients. The eligibility function also requires the company's own login.
- Failure notices tell the company owner to "check your clearinghouse settings".

## Fits vs contradicts
| Already fits | Contradicts |
|---|---|
| Submitter envelope and vendor row | Per-company connection table, password table and owner write access |
| Send queue + outside worker with one login | 835 pull signing in per company and filing whole files per company |
| 999 / 277CA single inbox and routing | Per-company "configured" gating one-click submit, payments, eligibility |
| NPI check + quarantine + creator routing | Per-company auto toggles; owner-facing "check your settings" messages |
| Shared 835 parser/matcher for manual and automatic | Platform password stored in a tenant-shaped table in plain text; credential-rotation runbook describes per-tenant logins |

## Proposed plan (no code yet)

1. **One connection record, creator-only.** Add the non-secret connection status to the vendor row (host, username, last send, last receive, last error, a single pause switch). The password lives only where it is used (the worker, and a backend secret if a function ever needs it). Stop reading the per-company connection and password tables; mark them retired. Remove the stored password row once the worker is confirmed independent of it (deletion, needs your yes).
2. **Sending.** Keep the queue and worker unchanged. Replace the per-company "configured" check with: platform connection active + company approved + billing identity complete. Every approved company gets the one-click submit button.
3. **Receiving 835s through the same inbox as acknowledgments.** The worker posts 835 files to the ingest function. Each file is stored once, creator-only, de-duplicated platform-wide. Routing, per payment transaction in the file:
   ```text
   payee NPI (else Tax ID) -> exactly one company -> match claim inside that company
        (payer control no. -> our control no. -> member + date)
   no / several companies  -> our control no. across companies; exactly one claim
        whose company NPI agrees -> that company
   anything else           -> quarantine for creator routing (existing screen)
   ```
   Each company receives only its own transactions, with that transaction's own check total, so reconciliation and "sent by PodDispatch" audit stay per company. Posting reuses the existing shared matcher and payment builder; manual upload stays.
4. **Schedules.** Retire the per-company toggles and the per-company sweep. Sending and receiving run on the worker's own timer; one creator pause switch. Fix the "fetch acknowledgments" button.
5. **Eligibility.** Switch to the platform login and vendor URL; show the button when the platform has the product set up, not per company.
6. **Onboarding and tenant screens.** Stop seeding the per-company connection row; drop the unused progress flag from calculations; delete the dead wizard, the owner connection test and the owner password-save function (or make them creator-only); connection failures notify the creator, never the owner. Tenants see only "electronic billing is on" and their submission/payment status.
7. **Docs and guards.** Rewrite the credential-rotation runbook for one login; tests for routing (right company by NPI, Tax ID fallback, cross-company control-number check, ambiguous → quarantine, no slice ever reaches another company), platform-wide de-duplication, and that no tenant-readable path returns connection details.

## Technical details
- New columns on `vendor_clearinghouse_settings`; `clearinghouse_settings` / `clearinghouse_credentials` commented DEPRECATED, owner policies removed, no drops.
- New creator-only inbound 835 table mirroring `clearinghouse_ack_files`; `remittance_files` keeps per-company rows that reference it.
- `ingest-acks-officeally` gains an 835 branch (same shared secret, Zod-validated body) using the generated `_shared` parser/matcher/poster; `retrieve-remittance-officeally` reduced to a creator "reprocess" entry or removed.
- Routing core as a pure module in `src/lib`, synced to `_shared` by `scripts/sync-billing-to-edge.sh`, parity-tested like the existing remittance modules.
- `get_vendor_submitter_envelope` returns a "submission enabled" flag for the Billing button.
- Company NPI is unique today (no duplicates found); routing treats a duplicate as ambiguous rather than adding a constraint.
- One defect to fix inside the routing work: the 835 parser reads the provider NPI from an NM1*85 segment. As I understand the 835 format the payee is carried in N1*PE (NPI or Tax ID), so with real files the NPI may come back empty and the current check would be skipped. To be confirmed against a real Office Ally 835 before changing the parser.

## What I cannot determine from the code (for Office Ally or your biller)
1. **The SFTP worker is not in this project.** Which login it uses, whether it already downloads 835s (it clearly delivers 999s), which folders it reads, and how often it runs.
2. **Whether Office Ally's web addresses the code calls exist for your account** (remittance file list, credential check, real-time eligibility). None has ever returned data here; your guide describes SFTP.
3. **How 835s arrive on an aggregator account:** file naming, one file per payer/check or combined, and whether the payee in each transaction is the provider's NPI or Tax ID. A sample file answers all three.
4. **Whether each provider NPI/Tax ID must be registered with Office Ally under your account before its first claim**, separate from payer enrollment. If yes, a creator-set "cleared to submit" switch per company belongs in step 2.
5. **Whether real-time eligibility is purchased** and its address.
