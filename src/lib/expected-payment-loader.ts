/**
 * Adds a Medicare fee-schedule expected allowed amount to paid claims that
 * have neither an allowed nor an expected amount, for underpayment checks only.
 * Reads the shared CMS reference tables; writes nothing.
 */
import { supabase } from "@/integrations/supabase/client";
import { benchmarkExpected } from "@/lib/underpayment";
import { computeExpectedAllowed, type FeeRow, type RuralFlag } from "@/lib/expected-payment";

export interface FeeScheduleClaim {
  id: string;
  payer_type?: string | null;
  payer_class?: string | null;
  allowed_amount?: number | null;
  expected_revenue?: number | null;
  expected_revenue_source?: string | null;
  hcpcs_codes?: string[] | null;
  origin_zip?: string | null;
  odometer_at_scene?: number | null;
  odometer_at_destination?: number | null;
}

const isMedicare = (c: FeeScheduleClaim) => [c.payer_type, c.payer_class].some((v) => String(v ?? "").toLowerCase() === "medicare");

/** Returns claimId → expected allowed cents (only for claims it could price). */
export async function loadFeeScheduleExpected(claims: FeeScheduleClaim[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const targets = claims.filter((c) => isMedicare(c) && !(Number(c.allowed_amount) > 0) && !(benchmarkExpected(c) > 0) && c.origin_zip && (c.hcpcs_codes ?? []).length);
  if (!targets.length) return out;
  const zips = [...new Set(targets.map((c) => String(c.origin_zip).slice(0, 5)))];
  const { data: zipRows, error: zErr } = await supabase.from("cms_zip_locality").select("zip5, carrier, locality, rural_flag, effective_year").in("zip5", zips);
  if (zErr) throw zErr;
  const latest = new Map<string, any>();
  for (const z of (zipRows ?? []) as any[]) if (!latest.has(z.zip5) || latest.get(z.zip5).effective_year < z.effective_year) latest.set(z.zip5, z);
  const carriers = [...new Set([...latest.values()].map((z) => z.carrier))];
  if (!carriers.length) return out;
  const { data: feeRows, error: fErr } = await supabase.from("cms_ambulance_fee_schedule")
    .select("carrier, locality, hcpcs, urban_rate, rural_rate, rural_lowest_quartile_rate, rural_miles_1_17_rate, effective_year").in("carrier", carriers);
  if (fErr) throw fErr;
  for (const c of targets) {
    const z = latest.get(String(c.origin_zip).slice(0, 5));
    if (!z) continue;
    const rows = ((feeRows ?? []) as any[]).filter((r) => r.carrier === z.carrier && r.locality === z.locality && r.effective_year === z.effective_year) as FeeRow[];
    const miles = c.odometer_at_scene != null && c.odometer_at_destination != null ? Number(c.odometer_at_destination) - Number(c.odometer_at_scene) : null;
    const r = computeExpectedAllowed({ hcpcsCodes: c.hcpcs_codes ?? [], ruralFlag: (["U", "R", "B"].includes(z.rural_flag) ? z.rural_flag : null) as RuralFlag | null, loadedMiles: miles, rows });
    if (r.expectedCents != null) out.set(c.id, r.expectedCents);
  }
  return out;
}
