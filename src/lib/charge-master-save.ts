import { normalizePayerKey } from "@/lib/payer-vocabulary";

/** Text values straight from the rate dialog. */
export interface RateFormValues {
  payer_type: string;
  base_rate: string;
  mileage_rate: string;
  wait_rate_per_min: string;
  oxygen_fee: string;
  extra_attendant_fee: string;
  bariatric_fee: string;
}

export type SaveRateResult =
  | { ok: true; row: any; confirmed: boolean }
  | { ok: false; error: string };

const num = (v: string) => parseFloat(v) || 0;

export function buildRatePayload(form: RateFormValues, companyId: string) {
  const base = num(form.base_rate);
  const mileage = num(form.mileage_rate);
  return {
    payer_type: normalizePayerKey(form.payer_type),
    base_rate: base,
    mileage_rate: mileage,
    wait_rate_per_min: num(form.wait_rate_per_min),
    oxygen_fee: num(form.oxygen_fee),
    extra_attendant_fee: num(form.extra_attendant_fee),
    bariatric_fee: num(form.bariatric_fee),
    company_id: companyId,
    // Valid Save auto-confirms; zero/blank stays needing verification.
    needs_review: !(base > 0 && mileage > 0),
    // Manual edit/entry — no longer a CMS auto-seed.
    auto_seeded: false,
  };
}

/**
 * Saves one charge-master rate for the active company and reports success only
 * when the database returns the written row.
 *
 * - Every write is scoped to `companyId`.
 * - "Add" for a payer that already has a row (each company is seeded with one
 *   row per payer, unique per company+payer) updates that row instead of
 *   inserting a duplicate that the database would reject.
 * - A database error, or a write that touches no row, is returned as an error —
 *   never as a success.
 */
export async function saveChargeMasterRate(
  client: { from: (table: string) => any },
  args: { companyId: string | null; editingId: string | null; form: RateFormValues },
): Promise<SaveRateResult> {
  const { companyId, form } = args;
  if (!companyId) return { ok: false, error: "No active company — sign in again and retry." };
  const payload = buildRatePayload(form, companyId);

  let targetId = args.editingId;
  const { data: sameCompany, error: readError } = await client
    .from("charge_master")
    .select("id, payer_type")
    .eq("company_id", companyId);
  if (readError) return { ok: false, error: readError.message };
  const samePayer = ((sameCompany ?? []) as any[]).find(
    (r) => String(r.payer_type).toLowerCase() === payload.payer_type,
  );
  if (targetId) {
    if (samePayer && samePayer.id !== targetId) {
      return { ok: false, error: "This company already has a rate for that payer. Edit that row instead." };
    }
  } else if (samePayer) {
    targetId = samePayer.id;
  }

  const write = targetId
    ? client.from("charge_master").update(payload).eq("id", targetId).eq("company_id", companyId).select()
    : client.from("charge_master").insert(payload).select();
  const { data, error } = await write;
  if (error) return { ok: false, error: error.message };
  const row = ((data ?? []) as any[])[0];
  if (!row) {
    return { ok: false, error: "The rate was not saved — no row was changed. You may not have permission to edit rates for this company." };
  }
  if (Number(row.base_rate) !== payload.base_rate || Number(row.mileage_rate) !== payload.mileage_rate) {
    return { ok: false, error: "The rate was not saved — the stored values do not match what you entered." };
  }
  return { ok: true, row, confirmed: row.needs_review === false };
}
