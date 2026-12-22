// GENERATED FILE — DO NOT EDIT.
// Source of truth: src/lib/remittance-routing.ts — regenerate with scripts/sync-billing-to-edge.sh
/**
 * Single-account 835 routing.
 *
 * PodDispatch is ONE Office Ally submitter for every company, so every 835
 * lands in one shared inbox. This module splits a file into its transaction
 * sets (ST..SE: one payer, one payee, one payment each) and decides which
 * company each transaction belongs to. It is pure — no I/O — and is copied
 * into supabase/functions/_shared by scripts/sync-billing-to-edge.sh.
 *
 * Routing per transaction (X12 005010X221A1, payee = Loop 1000B N1*PE):
 *   1. payee NPI (N103 = XX)        -> exactly one company with that NPI
 *   2. payee Tax ID (N103 = FI / REF*TJ) -> exactly one company with that EIN
 *   3. our claim control numbers (CLP01) across companies: every claim in the
 *      transaction points at the same single company, and that company does
 *      not contradict the payee identifiers the file carries
 *   4. anything else -> quarantine. A transaction is never split across
 *      companies and never filed to a company it cannot be proven to belong to.
 */
import { parseEDI835Envelope, parsePatientControlNumber, type ParsedRemittance } from "./edi-835-parser.ts";

export interface Remittance835Transaction {
  /** 0-based position of the ST..SE set within the file. */
  index: number;
  /** A complete, standalone 835 holding only this transaction. */
  content: string;
  parsed: ParsedRemittance;
}

function detectSeparators(raw: string): { element: string; terminator: string } {
  const t = raw.trim();
  let element = "*";
  let terminator = "~";
  if (t.startsWith("ISA")) {
    element = t[3];
    let count = 0;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === element && ++count === 16) {
        const term = t[i + 2];
        if (term && term !== "\r" && term !== "\n") terminator = term;
        break;
      }
    }
  }
  return { element, terminator };
}

/** Splits an 835 into standalone single-transaction files. Each keeps the
 *  original ISA and GS headers, so it parses exactly like the original. */
export function split835Transactions(raw: string): Remittance835Transaction[] {
  const { element, terminator } = detectSeparators(raw);
  const segs = raw.trim().split(terminator).map((s) => s.replace(/[\r\n]/g, "").trim()).filter(Boolean);
  const id = (s: string) => s.split(element)[0];
  const isa = segs.find((s) => id(s) === "ISA");
  const out: Remittance835Transaction[] = [];
  let gs: string | null = null;
  let body: string[] | null = null;
  for (const s of segs) {
    const sid = id(s);
    if (sid === "GS") gs = s;
    else if (sid === "ST") body = [s];
    else if (body) {
      body.push(s);
      if (sid === "SE") {
        const isaCtrl = isa ? isa.split(element)[13] ?? "000000001" : "000000001";
        const gsCtrl = gs ? gs.split(element)[6] ?? "1" : "1";
        const parts = [
          ...(isa ? [isa] : []),
          ...(gs ? [gs] : []),
          ...body,
          ...(gs ? [["GE", "1", gsCtrl].join(element)] : []),
          ...(isa ? [["IEA", "1", isaCtrl].join(element)] : []),
        ];
        const content = parts.join(terminator) + terminator;
        out.push({ index: out.length, content, parsed: parseEDI835Envelope(content) });
        body = null;
      }
    }
  }
  return out;
}

/** Platform-wide duplicate key: the same file re-delivered (even with
 *  different line breaks or trailing spaces) produces the same key. */
export function normalize835ForDedup(raw: string): string {
  return raw.replace(/[\r\n]/g, "").trim();
}

export interface RoutingCompany {
  id: string;
  npi_number?: string | null;
  ein_number?: string | null;
}

/** A claim found by our control number, across all companies. */
export interface ControlNumberHit {
  claim_id: string;
  company_id: string;
}

export type RoutingDecision =
  | { ok: true; company_id: string; matched_by: "payee_npi" | "payee_tax_id" | "control_number" }
  | { ok: false; reason: string };

const digits = (v: unknown) => String(v ?? "").replace(/\D/g, "");

/** First 8 hex characters of a claim id, as carried in CLP01. */
export function claimIdPrefix(claimId: string): string {
  return claimId.replace(/-/g, "").slice(0, 8).toLowerCase();
}

/** CLP01 values in a transaction that use our control-number format. */
export function controlNumberPrefixes(parsed: ParsedRemittance): string[] {
  const out = new Set<string>();
  for (const c of parsed.claims) {
    const p = parsePatientControlNumber(c.patient_control_number);
    if (p) out.add(p.idPrefix);
  }
  return [...out];
}

/**
 * Decide the company for one transaction. `hits` are claims (any company)
 * whose id starts with one of this transaction's control-number prefixes.
 */
export function routeTransaction(
  parsed: ParsedRemittance,
  companies: ReadonlyArray<RoutingCompany>,
  hits: ReadonlyArray<ControlNumberHit>,
): RoutingDecision {
  const npi = digits(parsed.billing_provider_npi);
  const tin = digits(parsed.payee_tax_id);
  if (parsed.claims.length === 0) return { ok: false, reason: "The transaction has no claim payments." };

  const byNpi = npi ? companies.filter((c) => digits(c.npi_number) === npi) : [];
  if (byNpi.length === 1) {
    // A Tax ID that names a different company contradicts the NPI.
    if (tin && digits(byNpi[0].ein_number) && digits(byNpi[0].ein_number) !== tin) {
      return { ok: false, reason: `Payee NPI ${npi} and Tax ID disagree about the company.` };
    }
    return { ok: true, company_id: byNpi[0].id, matched_by: "payee_npi" };
  }

  const byTin = tin ? companies.filter((c) => digits(c.ein_number) === tin) : [];
  if (!npi && byTin.length === 1) return { ok: true, company_id: byTin[0].id, matched_by: "payee_tax_id" };
  if (npi && byNpi.length === 0 && byTin.length === 1 && !digits(byTin[0].npi_number)) {
    return { ok: true, company_id: byTin[0].id, matched_by: "payee_tax_id" };
  }

  // Control-number tiebreak. Candidate companies: those sharing the NPI when
  // several do, otherwise any company the identifiers do not contradict.
  const prefixes = controlNumberPrefixes(parsed);
  if (prefixes.length > 0 && prefixes.length === parsed.claims.length) {
    const owners = new Set<string>();
    for (const p of prefixes) {
      const matching = hits.filter((h) => claimIdPrefix(h.claim_id) === p);
      const companiesForPrefix = new Set(matching.map((h) => h.company_id));
      if (companiesForPrefix.size !== 1) {
        return { ok: false, reason: companiesForPrefix.size === 0
          ? "A claim in this transaction does not match any claim on file."
          : "A claim control number matches claims at more than one company." };
      }
      owners.add([...companiesForPrefix][0]);
    }
    if (owners.size === 1) {
      const owner = companies.find((c) => c.id === [...owners][0]);
      if (!owner) return { ok: false, reason: "The matching company is not available." };
      if (byNpi.length > 1 && !byNpi.some((c) => c.id === owner.id)) {
        return { ok: false, reason: "The claims belong to a company that does not carry the payee NPI." };
      }
      if (npi && byNpi.length <= 1 && digits(owner.npi_number) && digits(owner.npi_number) !== npi) {
        return { ok: false, reason: `Payee NPI ${npi} does not match the company that owns these claims.` };
      }
      if (tin && digits(owner.ein_number) && digits(owner.ein_number) !== tin) {
        return { ok: false, reason: "Payee Tax ID does not match the company that owns these claims." };
      }
      return { ok: true, company_id: owner.id, matched_by: "control_number" };
    }
    return { ok: false, reason: "The claims in this transaction belong to more than one company." };
  }

  if (!npi && !tin) return { ok: false, reason: "The payee has no NPI or Tax ID and the claims could not be matched." };
  return { ok: false, reason: byNpi.length > 1
    ? `More than one company carries payee NPI ${npi}.`
    : `No company matches payee ${npi ? `NPI ${npi}` : "Tax ID"}.` };
}
