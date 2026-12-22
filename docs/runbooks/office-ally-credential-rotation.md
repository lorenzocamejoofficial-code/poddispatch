# Office Ally connection and credential rotation

PodDispatch is the **single Office Ally submitter** for every company
(submitter 421876202 → receiver 330897513). There is one Office Ally account
and one SFTP connection, held at the platform level. Customer companies never
have, enter or see Office Ally or SFTP credentials.

## Where things live

| What | Where | Who can see it |
| --- | --- | --- |
| Submitter/receiver envelope, connection status (`connection_active`, host, username, `last_receive_at`, `last_error`) | `vendor_clearinghouse_settings` (one row) | System creators only |
| SFTP password | The outside SFTP worker's own environment. Not read by any app code. | Whoever runs the worker |
| Password for real-time eligibility (only if that product is bought) | Backend secret `OFFICE_ALLY_API_PASSWORD` | Nobody (write-only secret) |
| Outbound 837P files | `claim_submission_queue` (one file per company per submit) | The company (own rows) + creators |
| Inbound 999 / 277CA | `clearinghouse_ack_files` | Creators |
| Inbound 835 | `clearinghouse_remittance_inbox` (stored once), then one `remittance_files` row per payment, per company | Creators / each company its own |

`clearinghouse_settings` and `clearinghouse_credentials` are **retired**: no
code reads or writes them and tenants have no access. One old row still holds
a password in plain text; it is unused and stays until the owner decides to
remove it. Do not add new rows.

## How files move

1. Sending: the app writes a queue row; the worker uploads it over SFTP and
   marks it submitted.
2. Receiving: the worker downloads every inbound file and POSTs it to
   `ingest-acks-officeally` with the `x-ack-shared-secret` header
   (`ACK_INGEST_SHARED_SECRET`), body `{ "filename": "...", "content_base64": "..." }`.
   The function detects 999, 277CA and 835. An 835 is de-duplicated
   platform-wide (name and content), split per payment transaction, routed to
   one company by payee NPI → Tax ID → our claim control number, and posted
   with the same matcher as the manual import; anything unproven goes to
   Remittance Quarantine.
3. Connection health: the worker reports
   `{ "connection_status": { "ok": false, "error": "..." } }` (or `ok: true`)
   to the same endpoint. Failures are stored on the vendor row and notify
   system creators only — never a tenant.

## Rotating the password

1. Change the password in Office Ally.
2. Update it in the worker's environment and restart the worker.
3. If eligibility is in use, update the `OFFICE_ALLY_API_PASSWORD` secret.
4. Confirm a test file uploads and an acknowledgment arrives
   (Creator Console → Acknowledgments).

Rotate `ACK_INGEST_SHARED_SECRET` in both places (backend secret and worker)
at the same time; the worker cannot deliver files while they differ.
