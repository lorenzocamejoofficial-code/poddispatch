/**
 * Office Ally payer-list import helpers (creator-only screen).
 *
 * Pure: parses the exported list (CSV or tab-separated), finds the columns,
 * and builds the rows to load. The payer ID is kept EXACTLY as listed
 * (Office Ally's companion guide: use the payer ID as shown on the payer
 * list) — only surrounding whitespace is removed; case and leading zeros stay.
 * Nothing here sets a filing indicator or a payer class: the list does not
 * carry them, so an imported payer is not billable until a creator sets both.
 */

/** RFC 4180-style parser: quoted fields, doubled quotes, CR/LF, and a
 *  comma, tab or semicolon delimiter detected from the header line. */
export function parseDelimited(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const delim = count("\t") > count(",") && count("\t") >= count(";") ? "\t" : count(";") > count(",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else field += ch;
      continue;
    }
    if (ch === '"' && field === "") { quoted = true; continue; }
    if (ch === delim) { row.push(field); field = ""; continue; }
    if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && src[i + 1] === "\n") i++;
      row.push(field); field = "";
      if (row.some((c) => c.trim() !== "")) rows.push(row);
      row = [];
      continue;
    }
    field += ch;
  }
  row.push(field);
  if (row.some((c) => c.trim() !== "")) rows.push(row);
  return rows;
}

export interface PayerListMapping {
  name: number;
  payerId: number;
  /** -1 when the file has no such column. */
  transactionType: number;
  enrollment: number;
}

const find = (headers: string[], tests: RegExp[], not?: RegExp): number => {
  for (const t of tests) {
    const i = headers.findIndex((h) => t.test(h) && !(not && not.test(h)));
    if (i >= 0) return i;
  }
  return -1;
};

/** Best-guess column positions from the header row; the creator can change them. */
export function detectPayerListColumns(headerRow: string[]): PayerListMapping {
  const h = headerRow.map((c) => c.trim().toLowerCase());
  return {
    payerId: find(h, [/payer\s*id/, /^id$/, /\bid\b/]),
    name: find(h, [/payer\s*name/, /^name$/, /payer/], /id/),
    transactionType: find(h, [/transaction/, /\btype\b/, /claim\s*type/]),
    enrollment: find(h, [/enroll/]),
  };
}

/** Reads an "enrollment required" cell. null = a value this importer does not
 *  recognise; such rows are reported, never guessed. */
export function parseEnrollmentFlag(value: string | null | undefined): boolean | null {
  const v = String(value ?? "").trim().toLowerCase();
  if (v === "" || ["n", "no", "false", "0", "not required", "none", "n/a", "na"].includes(v)) return false;
  if (["y", "yes", "true", "1", "required", "x", "enrollment required"].includes(v)) return true;
  return null;
}

/** True for transaction-type labels that mean professional claims (837P). */
export function looksLikeProfessionalClaims(label: string): boolean {
  return /837\s*p|professional|1500|hcfa/i.test(label);
}

export function distinctTransactionTypes(dataRows: string[][], mapping: PayerListMapping): string[] {
  if (mapping.transactionType < 0) return [];
  const seen = new Set<string>();
  for (const r of dataRows) seen.add((r[mapping.transactionType] ?? "").trim());
  return [...seen].sort();
}

export interface PayerImportRow { payer_name: string; oa_payer_id: string; enrollment_required: boolean }

export interface PayerImportPlan {
  rows: PayerImportRow[];
  skippedOtherType: number;
  skippedIncomplete: number;
  skippedUnknownEnrollment: number;
  duplicates: number;
}

/**
 * Builds the rows to load. `transactionTypes` lists the labels to keep (ignored
 * when the file has no transaction-type column). A payer listed twice with the
 * same ID and name is loaded once; enrollment-required wins if either says so.
 */
export function buildPayerImportPlan(
  dataRows: string[][],
  mapping: PayerListMapping,
  transactionTypes: ReadonlyArray<string>,
): PayerImportPlan {
  const keep = new Set(transactionTypes);
  const byKey = new Map<string, PayerImportRow>();
  const plan: PayerImportPlan = { rows: [], skippedOtherType: 0, skippedIncomplete: 0, skippedUnknownEnrollment: 0, duplicates: 0 };
  for (const r of dataRows) {
    if (mapping.transactionType >= 0 && !keep.has((r[mapping.transactionType] ?? "").trim())) { plan.skippedOtherType++; continue; }
    const payer_name = (r[mapping.name] ?? "").trim();
    const oa_payer_id = (r[mapping.payerId] ?? "").trim();
    if (!payer_name || !oa_payer_id || payer_name.length > 200 || oa_payer_id.length > 40) { plan.skippedIncomplete++; continue; }
    const flag = mapping.enrollment >= 0 ? parseEnrollmentFlag(r[mapping.enrollment]) : false;
    if (flag === null) { plan.skippedUnknownEnrollment++; continue; }
    const key = `${oa_payer_id.toUpperCase()}|${payer_name.toLowerCase()}`;
    const existing = byKey.get(key);
    if (existing) { plan.duplicates++; existing.enrollment_required = existing.enrollment_required || flag; continue; }
    byKey.set(key, { payer_name, oa_payer_id, enrollment_required: flag });
  }
  plan.rows = [...byKey.values()];
  return plan;
}

export function chunk<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}
