# Creator-side exposure audit: findings and lock-down plan

Rule audited: nothing creator-end is visible to tenants or owners unless they need it for their own claims, compliance or a legal/regulatory purpose.

Nothing has been changed. Both earlier decisions stand as built: the envelope-only submitter lookup stays, and the vendor test-mode flag stays creator-only.

## How this was checked

Read from the live database: every table's read rules, every privileged database function and who may call it, storage buckets, live-update tables. Read from code: which server functions check for a creator, and what tenant screens request. Row counts below are from today's data.

## Already correct (no action)

- Creator-only and confirmed: vendor clearinghouse settings, clearinghouse credentials, acknowledgment files, founding counter, playbooks and notes, load-test reports, Office Ally test runs and scenarios, simulation runs and snapshots, CTA submissions, admin actions, recovery attempts, email assets.
- Creator settings: tenants can read only the maintenance-mode flag; customer-acquisition cost and signup-alert settings are creator-only.
- Every table has row-level rules; no table is readable while signed out; no database views; all four storage buckets are private.
- Creator tools (verify NPI/Medicare/OIG, manage company, simulation, load test, CTA, playbook advisor, quarantine routing) all check for a creator on the server.
- CMS fee schedule and ZIP tables are readable by all tenants; this is public CMS data.
- Security scans show no open findings (the deep scan last ran Nov 3 and is out of date).

## Findings

### Lock down (recommended, no judgment call)

| # | What is exposed | To whom | Path | Fix |
|---|---|---|---|---|
| 1 | Your approving email address, your account id, your internal notes, and the raw NPI/Medicare/OIG check results. Both existing rows carry notes and your email. | Every role in the company, crew included | `company_verifications` read rule | Make it creator-only. No tenant screen uses it. |
| 2 | Platform health check: status and error text for the database, Stripe, Twilio, Resend and Office Ally; each call uses your keys. | Anyone on the internet, no sign-in | `health` function | Require a creator. Only the creator System Health panel calls it. |
| 3 | Internal engineering notes about hosting and submission architecture. | Anyone on the internet | `sftp-test-connection` function | Retire it (needs your approval as a deletion) or require a creator. Nothing calls it. |
| 4 | Not a leak, but against you financially: each call uses up one of the five founding slots. | Anyone, including signed-out | `try_claim_founding_slot` | Server-only. |
| 5 | Maintenance jobs (daily alerts, task generation, old-location purge) can be triggered on demand. | Anyone, including signed-out | five database functions | Server/scheduler-only, after confirming how the schedule calls them. |
| 6 | Creator-only notes field on support tickets is returned with the ticket. No screen shows it; no ticket has notes yet. | Owners, and the person who filed the ticket | `support_tickets.creator_notes` | Move notes to a creator-only table. |
| 7 | Your account id on comped subscriptions, your reason for comping, and who changed a subscription status. | Owners | `subscription_records`, `subscription_status_history` | Owners keep plan, status, amounts and dates through a narrow lookup; creator fields hidden. |
| 8 | Your email, account id and reason on approval/suspension events (2 rows today). | Owners and managers | `onboarding_events` | Creator-only, unless you want owners to see a history without your identity. |
| 9 | Which accounts approved, suspended, verified or deleted the company; OIG exclusion details; internal flags (test tenant, sandbox, certification company). | Every role in the company, crew included | `companies` whole-row read | Tenants read only business fields (name, NPI, EIN, address, status, the suspension/rejection reason they are already shown). Needs a careful pass: several screens read this table. |
| 10 | Another tenant's company id, your reviewer id, your resolution notes. 5 rows today, none cross-company. | Billers, owners, managers of the matched company | `remittance_quarantine` | Narrow lookup: reason, status, dates, file type only. The remittance import screen reads the notes today and must be reworked with it. |
| 11 | Yes/no answers about other companies or users when given their id (protected record, owner of company, role, sandbox). Ids are not guessable. | Signed-out callers | five helper functions | Remove signed-out access. Low severity. |
| 12 | Error messages that name internal table names. | Owners, billers | EDI export and submission messages | Reword to plain "contact PodDispatch support". |

### Judgment calls for the owner

| # | What | Why it may be legitimately needed | Options |
|---|---|---|---|
| A | Audit log rows show the acting person's email and IP address. When you act inside a tenant, that is your email and IP. Today all 91 such rows are in your own test company. | A HIPAA-covered tenant is entitled to know that the vendor accessed or changed its records. | Keep the event but show "PodDispatch Support" and hide the IP (recommended); or leave as is; or hide creator actions entirely (weakest for the tenant's compliance). |
| B | Email activity: owners see the provider's message id, the sending address and raw provider error text. | Owners need recipient, subject and delivered/failed for their own staff emails. | Keep those; hide provider id and raw error (recommended). |
| C | Clearinghouse connection settings: owners see host, username, folders and last error (1 row today). | If each tenant uses its own Office Ally account, this is their own data. If it is your shared gateway account, it is yours. | Tell me which it is; I hide it only in the second case. |
| D | Announcements carry your account id as author. | None. | Hide the author id (recommended). |
| E | The Submitter card on EDI Export shows the four envelope values on screen. | Same values as in the file, already approved. | Keep (recommended), or show them only inside the downloaded file. |

### Not tenant-versus-creator, noted for completeness

- Any member of a company can list the email addresses of everyone in that same company (`list-company-emails`). This is the tenant's own data.
- Crew can read their company's EIN through the company record; finding 9 would also narrow this.

## Not verified

- I did not read every server function's response and error text line by line; findings 2 and 3 came from the two functions with no sign-in check that return platform information.
- The app's downloadable code includes the creator screens' layout and the names of services used. It contains no creator data. Removing it is a larger restructuring and is not proposed here.
- Nothing was tested by signing in as a tenant; findings are from the access rules and code.

## Proposed build order (after approval)

1. Findings 1, 2, 4, 5, 11: access-rule changes only, no screen changes, lowest risk.
2. Findings 6, 7, 8, 10 and D: narrow lookups or creator-only side tables, with the affected screens updated in the same step.
3. Finding 9: inventory every screen that reads the company record, then restrict tenant reads to business fields.
4. Finding 12 and decisions A, B, C, E as you choose.
5. Finding 3 only with your approval to delete the function.

Each step: additive changes, existing records untouched, a test per rule (owner gets only the allowed fields; crew and signed-out get nothing), and a live read-back as an owner and a crew member like the one done for the submitter lookup. NEMSIS/CTA untouched.

## Technical details

- Narrow lookups follow the `get_vendor_submitter_envelope` pattern: SECURITY DEFINER, role-checked, fixed column list, revoked from PUBLIC/anon.
- Findings 4, 5: `REVOKE EXECUTE ... FROM PUBLIC, anon, authenticated`; confirm the pg_cron caller role first. `generate_pa_reauth_notifications`, `purge_test_company` and `write_audit_log` are already restricted this way.
- Finding 11: `is_protected_record`, `is_user_owner_of_company`, `has_role`, `crew_assignable(_for_role)`, `sandbox_cert_bypass`; keep `authenticated` where policies depend on them.
- Finding 9: column-level restriction interacts with creator reads (creators are also `authenticated`), so it needs either a tenant-facing lookup or a creator-only side table for `approved_by`, `suspended_by`, `deleted_by`, `verified_by`, `oig_exclusion_details`; no column is dropped.
- Finding 2: reuse `requireSystemCreator` from `_shared/creator-gate.ts`.
