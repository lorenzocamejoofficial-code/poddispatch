// GENERATED FILE — DO NOT EDIT.
// Source of truth: src/lib/remittance-inbox.ts — regenerate with scripts/sync-billing-to-edge.sh
/**
 * Single-inbox 835 processing.
 *
 * Every company's payments arrive in ONE Office Ally inbox. This module takes
 * one stored file, splits it per payment transaction (remittance-routing),
 * decides the company for each, and posts the claims through the SAME matcher
 * and row builder the manual 835 import uses. Anything it cannot prove goes to
 * the quarantine. It does no I/O itself: the caller supplies a store, so the
 * rules are tested here and run unchanged in the ingest function (generated
 * copy under supabase/functions/_shared, see scripts/sync-billing-to-edge.sh).
 *
 * Isolation rules this module guarantees:
 *   - a transaction is filed under exactly one company or under none;
 *   - a company's remittance file holds only its own transaction, never the
 *     whole inbox file;
 *   - claims are matched only against the routed company's own claims.
 */
import { isValid835, type ParsedRemittanceItem } from "./edi-835-parser.ts";
import { matchRemittanceClaim, type MatchCandidateClaim } from "./remittance-match.ts";
import { buildClaimPaymentRow, type ClaimPaymentRow } from "./remittance-post.ts";
import {
  controlNumberPrefixes,
  routeTransaction,
  split835Transactions,
  type ControlNumberHit,
  type RoutingCompany,
} from "./remittance-routing.ts";

export interface InboxCompany extends RoutingCompany {
  /** Sandbox / creator test company: its rows are marked simulated. */
  is_test: boolean;
}

export interface InboxCandidateClaim extends MatchCandidateClaim {
  payer_type?: string | null;
  payer_name?: string | null;
}

export interface InboxRemittanceFileRow {
  company_id: string;
  file_identifier: string;
  file_name: string;
  file_content: string;
  status: string;
  bpr_total_paid: number;
  payment_date: string | null;
  payer_name: string | null;
  eft_trace_number: string | null;
  is_simulated: boolean;
  inbound_file_id: string;
  inbound_transaction_index: number;
}

export interface InboxRemittanceFilePatch {
  claims_matched: number;
  claims_updated: number;
  total_paid: number;
  status: string;
  reconciled: boolean;
  reconciliation_variance: number;
}

export interface InboxQuarantineRow {
  importing_company_id: string | null;
  matched_company_id: null;
  remittance_file_id: string | null;
  inbound_file_id: string;
  inbound_transaction_index: number;
  patient_control_number: string | null;
  payer_claim_control_number: string | null;
  billing_npi_in_file: string | null;
  expected_billing_npi: string | null;
  paid_amount: number;
  patient_responsibility: number;
  claim_status_code: string | null;
  file_name: string;
  file_type: "835";
  raw_clp_segment: string | null;
  quarantine_reason: string;
  status: "pending_review";
}

export interface InboxPlbRow {
  remittance_file_id: string;
  company_id: string;
  provider_npi: string | null;
  fiscal_period: string | null;
  reason_code: string;
  reference_id: string | null;
  amount: number;
  is_simulated: boolean;
}

/**
 * Rows an earlier, interrupted run left for one transaction. Claim lines are
 * handled strictly in file order and each leaves exactly one row (a payment or
 * a quarantine row), so the row count says how many lines are already done.
 */
export interface InboxTransactionProgress {
  /** The company file for this transaction, when one was created. */
  file: { id: string; company_id: string; status: string } | null;
  /** Payments already saved against that file. */
  payment_count: number;
  payment_total: number;
  /** Quarantine rows already saved for this transaction. */
  quarantine_count: number;
  /** Provider-level adjustments already saved against that file. */
  plb_count: number;
}

/** Everything the processor needs from the database. */
export interface RemittanceInboxStore {
  companies(): Promise<InboxCompany[]>;
  /** Claims of ANY company whose id starts with one of the prefixes. */
  claimsByIdPrefix(prefixes: string[]): Promise<ControlNumberHit[]>;
  /** One company's claims that can still receive a payment. */
  candidateClaims(companyId: string): Promise<InboxCandidateClaim[]>;
  secondaryPayer(companyId: string, patientId: string): Promise<string | null>;
  /** What an earlier run already wrote for this transaction. */
  transactionProgress(inboxId: string, index: number): Promise<InboxTransactionProgress>;
  insertRemittanceFile(row: InboxRemittanceFileRow): Promise<string>;
  updateRemittanceFile(id: string, patch: InboxRemittanceFilePatch): Promise<void>;
  /** Returns false when the payment could not be saved. */
  insertPayment(row: ClaimPaymentRow): Promise<boolean>;
  insertPlb(rows: InboxPlbRow[]): Promise<void>;
  /** Saves all rows in ONE write: either every row is stored or none. */
  insertQuarantine(rows: InboxQuarantineRow[]): Promise<void>;
  auditPrCap(companyId: string, claimId: string, original: number, reason: string): Promise<void>;
}

export interface InboxTransactionResult {
  index: number;
  company_id: string | null;
  matched_by: string | null;
  reason: string | null;
  claims: number;
  posted: number;
  quarantined: number;
  skipped: boolean;
}

export interface InboxProcessResult {
  transaction_count: number;
  routed_count: number;
  posted_claims: number;
  quarantined_claims: number;
  transactions: InboxTransactionResult[];
}

/** Statuses a claim can be in and still receive an 835 payment. Same window
 *  as the manual import. */
export const PAYABLE_CLAIM_STATUSES = ["submitted", "ready_to_bill", "needs_correction", "needs_review"] as const;

const clpSegment = (r: ParsedRemittanceItem) =>
  `CLP*${r.patient_control_number}*${r.claim_status_code}*${r.charged_amount}*${r.paid_amount}*${r.patient_responsibility}**${r.payer_claim_control_number}`;

/** The file itself is unusable. Retrying cannot help, unlike a failed write. */
export class InvalidRemittanceFileError extends Error {}

export async function processInboxRemittance(
  store: RemittanceInboxStore,
  inbox: { id: string; filename: string; content: string },
): Promise<InboxProcessResult> {
  if (!isValid835(inbox.content)) throw new InvalidRemittanceFileError("The file is not a valid 835 payment file.");
  const transactions = split835Transactions(inbox.content);
  if (transactions.length === 0) throw new InvalidRemittanceFileError("The 835 file holds no payment transaction.");

  const companies = await store.companies();
  const result: InboxProcessResult = {
    transaction_count: transactions.length, routed_count: 0, posted_claims: 0, quarantined_claims: 0, transactions: [],
  };

  for (const tx of transactions) {
    const parsed = tx.parsed;
    const out: InboxTransactionResult = {
      index: tx.index, company_id: null, matched_by: null, reason: null,
      claims: parsed.claims.length, posted: 0, quarantined: 0, skipped: false,
    };
    result.transactions.push(out);

    // Finished = a company file that left "processing", or (no file) the
    // quarantine rows of an unrouted payment, which are written in one go.
    const progress = await store.transactionProgress(inbox.id, tx.index);
    if (progress.file ? progress.file.status !== "processing" : progress.quarantine_count > 0) {
      out.skipped = true;
      continue;
    }

    // A transaction that was already filed stays with the company it was
    // filed to; it is never re-routed on a resume.
    let decision: ReturnType<typeof routeTransaction>;
    if (progress.file) {
      decision = { ok: true, company_id: progress.file.company_id, matched_by: "payee_npi" };
    } else {
      const prefixes = controlNumberPrefixes(parsed);
      const hits = prefixes.length ? await store.claimsByIdPrefix(prefixes) : [];
      decision = routeTransaction(parsed, companies, hits);
    }

    const quarantineBase = {
      matched_company_id: null,
      inbound_file_id: inbox.id,
      inbound_transaction_index: tx.index,
      billing_npi_in_file: parsed.billing_provider_npi || null,
      file_name: inbox.filename,
      file_type: "835" as const,
      status: "pending_review" as const,
    };

    if (decision.ok === false) {
      // No company can be proven: nothing is filed to any company.
      out.reason = decision.reason;
      const reason = `Payment could not be routed to a company — ${decision.reason}`;
      const unrouted = { ...quarantineBase, importing_company_id: null, remittance_file_id: null, expected_billing_npi: null };
      const rows: InboxQuarantineRow[] = parsed.claims.length === 0
        ? [{
            ...unrouted, patient_control_number: null, payer_claim_control_number: null,
            paid_amount: parsed.bpr_total_paid, patient_responsibility: 0, claim_status_code: null,
            raw_clp_segment: null, quarantine_reason: reason,
          }]
        : parsed.claims.map((rem) => ({
            ...unrouted,
            patient_control_number: rem.patient_control_number || null,
            payer_claim_control_number: rem.payer_claim_control_number || null,
            paid_amount: rem.paid_amount, patient_responsibility: rem.patient_responsibility,
            claim_status_code: rem.claim_status_code || null,
            raw_clp_segment: clpSegment(rem), quarantine_reason: reason,
          }));
      // One write for the whole payment, so it is never half-quarantined.
      await store.insertQuarantine(rows);
      out.quarantined = rows.length;
      result.quarantined_claims += out.quarantined;
      continue;
    }

    const company = companies.find((c) => c.id === decision.company_id);
    if (!company) throw new Error("The company this payment was filed to is no longer available.");
    out.company_id = company.id;
    out.matched_by = progress.file ? null : decision.matched_by;
    result.routed_count++;

    const fileName = transactions.length > 1
      ? `${inbox.filename} (payment ${tx.index + 1} of ${transactions.length})`
      : inbox.filename;
    const fileId = progress.file ? progress.file.id : await store.insertRemittanceFile({
      company_id: company.id,
      file_identifier: `${inbox.filename}#${tx.index + 1}`,
      file_name: fileName,
      // Only this company's transaction — never the shared file.
      file_content: tx.content,
      status: "processing",
      bpr_total_paid: parsed.bpr_total_paid,
      payment_date: parsed.payment_date || null,
      payer_name: parsed.payer_name || null,
      eft_trace_number: parsed.eft_trace_number || null,
      is_simulated: company.is_test,
      inbound_file_id: inbox.id,
      inbound_transaction_index: tx.index,
    });

    const claims = await store.candidateClaims(company.id);
    // Resuming: the first lines already have their one row each. Skip exactly
    // those, so nothing posts twice and nothing is left out.
    const alreadyDone = progress.file ? progress.payment_count + progress.quarantine_count : 0;
    let matched = progress.file ? progress.payment_count : 0;
    let totalPaid = progress.file ? progress.payment_total : 0;
    out.posted = progress.file ? progress.payment_count : 0;
    out.quarantined = progress.file ? progress.quarantine_count : 0;
    const newlyPosted = { n: 0 };
    const newlyQuarantined = { n: 0 };
    for (const rem of parsed.claims.slice(alreadyDone)) {
      const match = matchRemittanceClaim(rem, claims);
      if (!match.matchedClaimId) {
        await store.insertQuarantine([{
          ...quarantineBase, importing_company_id: company.id, remittance_file_id: fileId,
          expected_billing_npi: (company.npi_number ?? "").trim() || null,
          patient_control_number: rem.patient_control_number || null,
          payer_claim_control_number: rem.payer_claim_control_number || null,
          paid_amount: rem.paid_amount, patient_responsibility: rem.patient_responsibility,
          claim_status_code: rem.claim_status_code || null,
          raw_clp_segment: clpSegment(rem),
          quarantine_reason: rem.payer_claim_control_number
            ? `No matching claim found for payer control number ${rem.payer_claim_control_number}`
            : `No matching claim found for patient control number ${rem.patient_control_number}`,
        }]);
        out.quarantined++;
        newlyQuarantined.n++;
        continue;
      }
      matched++;
      const claim = claims.find((c) => c.id === match.matchedClaimId);
      const secondary = match.matchedPatientId
        ? await store.secondaryPayer(company.id, match.matchedPatientId)
        : null;
      const { row, prCap } = buildClaimPaymentRow(rem, {
        claimRecordId: match.matchedClaimId,
        companyId: company.id,
        remittanceFileId: fileId,
        primaryPayer: (claim?.payer_type ?? claim?.payer_name ?? null) as string | null,
        secondaryPayer: secondary,
        envelopePaymentDate: parsed.payment_date || null,
        isSimulated: company.is_test,
      });
      if (await store.insertPayment(row)) {
        out.posted++;
        newlyPosted.n++;
        totalPaid += rem.paid_amount;
        if (prCap.wasCapped) {
          await store.auditPrCap(company.id, match.matchedClaimId, prCap.original, prCap.reason ?? "");
        }
      } else {
        // A payment that could not be saved is never dropped silently.
        await store.insertQuarantine([{
          ...quarantineBase, importing_company_id: company.id, remittance_file_id: fileId,
          expected_billing_npi: (company.npi_number ?? "").trim() || null,
          patient_control_number: rem.patient_control_number || null,
          payer_claim_control_number: rem.payer_claim_control_number || null,
          paid_amount: rem.paid_amount, patient_responsibility: rem.patient_responsibility,
          claim_status_code: rem.claim_status_code || null,
          raw_clp_segment: clpSegment(rem),
          quarantine_reason: "The claim was matched but the payment could not be saved — post it manually.",
        }]);
        out.quarantined++;
        newlyQuarantined.n++;
      }
    }

    if (parsed.plb_adjustments.length > 0 && !(progress.file && progress.plb_count > 0)) {
      await store.insertPlb(parsed.plb_adjustments.map((p) => ({
        remittance_file_id: fileId,
        company_id: company.id,
        provider_npi: p.provider_npi || null,
        fiscal_period: p.fiscal_period || null,
        reason_code: p.reason_code,
        reference_id: p.reference_id || null,
        amount: p.amount,
        is_simulated: company.is_test,
      })));
    }

    // Same balance rule as the manual import: BPR02 − (all CLP paid − PLB).
    const sumClp = parsed.claims.reduce((s, c) => s + c.paid_amount, 0);
    const sumPlb = parsed.plb_adjustments.reduce((s, p) => s + p.amount, 0);
    const variance = Number((parsed.bpr_total_paid - (sumClp - sumPlb)).toFixed(2));
    await store.updateRemittanceFile(fileId, {
      claims_matched: matched,
      claims_updated: out.posted,
      total_paid: totalPaid,
      status: parsed.claims.length === 0 ? "no_claims"
        : matched === 0 ? (out.quarantined > 0 ? "quarantined" : "unmatched")
        : "imported",
      reconciled: Math.abs(variance) < 0.01,
      reconciliation_variance: variance,
    });

    // Totals count only what this run wrote; earlier rows were counted then.
    result.posted_claims += newlyPosted.n;
    result.quarantined_claims += newlyQuarantined.n;
  }
  return result;
}

/* ------------------------------------------------------------------ */
/* Receiving a file: platform-wide de-duplication, then processing.    */
/* ------------------------------------------------------------------ */

export interface InboxRegistration {
  id: string;
  /** Set when a file with this name or this content is already stored. */
  duplicate: "filename" | "content" | null;
  /** The stored file was never fully processed (an earlier run stopped). */
  unfinished: boolean;
  /** Content to process: the stored copy when resuming. */
  content: string;
}

export interface InboxFileOutcome {
  transaction_count: number;
  routed_count: number;
  posted_claims: number;
  quarantined_claims: number;
  /** Routing notes only (indexes, company ids, reasons). No patient data. */
  summary: Record<string, unknown>;
  parse_error: string | null;
}

export interface RemittanceInboxFileStore extends RemittanceInboxStore {
  /** Stores the file once. The same name OR the same content, from any
   *  company's payer, is reported as a duplicate and not stored again. */
  registerFile(file: { filename: string; content_sha256: string; raw_content: string }): Promise<InboxRegistration>;
  finishFile(id: string, outcome: InboxFileOutcome): Promise<void>;
}

export type InboxReceiveResult =
  | { status: "duplicate"; inbox_id: string; duplicate: "filename" | "content" }
  | { status: "processed"; inbox_id: string; resumed: boolean; result: InboxProcessResult }
  | { status: "failed"; inbox_id: string; error: string };

/** Routing notes kept on the inbox row. Deliberately free of patient data. */
export function summarizeInboxResult(result: InboxProcessResult): Record<string, unknown> {
  return {
    transactions: result.transactions.map((t) => ({
      index: t.index, company_id: t.company_id, matched_by: t.matched_by, reason: t.reason,
      claims: t.claims, posted: t.posted, quarantined: t.quarantined, skipped: t.skipped,
    })),
  };
}

export async function receiveInboxRemittance(
  store: RemittanceInboxFileStore,
  file: { filename: string; content: string },
  hash: (normalized: string) => Promise<string>,
): Promise<InboxReceiveResult> {
  // Same file re-delivered with different line breaks hashes the same.
  const key = await hash(file.content.replace(/[\r\n]/g, "").trim());
  const reg = await store.registerFile({ filename: file.filename, content_sha256: key, raw_content: file.content });
  if (reg.duplicate && !reg.unfinished) {
    return { status: "duplicate", inbox_id: reg.id, duplicate: reg.duplicate };
  }
  try {
    const result = await processInboxRemittance(store, { id: reg.id, filename: file.filename, content: reg.content });
    await store.finishFile(reg.id, {
      transaction_count: result.transaction_count,
      routed_count: result.routed_count,
      posted_claims: result.posted_claims,
      quarantined_claims: result.quarantined_claims,
      summary: summarizeInboxResult(result),
      parse_error: null,
    });
    return { status: "processed", inbox_id: reg.id, resumed: !!reg.duplicate, result };
  } catch (err) {
    // A failed read or write leaves the file unfinished on purpose: the next
    // delivery, or a creator re-run, picks up exactly where this one stopped.
    if (!(err instanceof InvalidRemittanceFileError)) throw err;
    const error = err.message;
    await store.finishFile(reg.id, {
      transaction_count: 0, routed_count: 0, posted_claims: 0, quarantined_claims: 0, summary: {}, parse_error: error,
    });
    return { status: "failed", inbox_id: reg.id, error };
  }
}
