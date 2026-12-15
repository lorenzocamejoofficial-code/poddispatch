/**
 * Medicare ambulance fee-schedule expected allowed amount (pure, integer cents).
 *
 * Reads only the already-loaded CMS rows (cms_ambulance_fee_schedule +
 * cms_zip_locality). Used ONLY as an expected-payment/underpayment benchmark —
 * never writes charge_master or claim charges.
 *
 * Rules from the CMS Ambulance Fee Schedule public use files:
 *  - Geography is the pickup (origin) ZIP: U urban, R rural, B super-rural.
 *  - Base: urban_rate (U), rural_rate (R), rural_lowest_quartile_rate (B; falls
 *    back to rural_rate when the file has none for that code).
 *  - Ground mileage A0425: rural/super-rural miles 1–17 at rural_miles_1_17_rate,
 *    remaining at rural_rate; urban at urban_rate.
 * Each line is rounded half-up to the cent once (rate × miles in tenths).
 */
export interface FeeRow {
  hcpcs: string;
  urban_rate: number | null;
  rural_rate: number | null;
  rural_lowest_quartile_rate: number | null;
  rural_miles_1_17_rate: number | null;
}

export type RuralFlag = "U" | "R" | "B";

export interface ExpectedPaymentInput {
  hcpcsCodes: string[];
  ruralFlag: RuralFlag | null;
  loadedMiles: number | null;
  rows: FeeRow[];
}

export interface ExpectedPaymentResult {
  expectedCents: number | null;
  lines: { hcpcs: string; cents: number }[];
  reason: string;
}

const MILEAGE = new Set(["A0425", "A0435", "A0436"]);
const toCents = (dollars: number) => Math.round(dollars * 100);
const mulTenths = (rateCents: number, tenths: number) => Math.round((rateCents * tenths) / 10);

export function computeExpectedAllowed(input: ExpectedPaymentInput): ExpectedPaymentResult {
  if (!input.ruralFlag) return { expectedCents: null, lines: [], reason: "Pickup ZIP not found in the CMS locality file." };
  const byCode = new Map(input.rows.map((r) => [r.hcpcs.toUpperCase(), r]));
  const lines: { hcpcs: string; cents: number }[] = [];
  const rural = input.ruralFlag !== "U";
  for (const raw of input.hcpcsCodes) {
    const code = raw.trim().toUpperCase();
    const row = byCode.get(code);
    if (!row) continue;
    if (MILEAGE.has(code)) {
      if (input.loadedMiles == null || input.loadedMiles < 0) return { expectedCents: null, lines: [], reason: "Loaded miles missing." };
      const tenths = Math.round(input.loadedMiles * 10);
      let cents: number;
      if (!rural) cents = mulTenths(toCents(row.urban_rate ?? 0), tenths);
      else {
        const first = Math.min(tenths, 170);
        cents = mulTenths(toCents(row.rural_miles_1_17_rate ?? row.rural_rate ?? 0), first) +
          mulTenths(toCents(row.rural_rate ?? 0), tenths - first);
      }
      lines.push({ hcpcs: code, cents });
    } else {
      const rate = input.ruralFlag === "B" ? (row.rural_lowest_quartile_rate ?? row.rural_rate) : rural ? row.rural_rate : row.urban_rate;
      if (rate == null) continue;
      lines.push({ hcpcs: code, cents: toCents(rate) });
    }
  }
  if (!lines.length) return { expectedCents: null, lines, reason: "No fee-schedule rate for these HCPCS codes." };
  return { expectedCents: lines.reduce((s, l) => s + l.cents, 0), lines, reason: "Medicare fee-schedule estimate (allowed, before deductible/coinsurance)." };
}

/** Plain-language basis for a claim's expected revenue (`expected_revenue_source`). */
export function expectedRevenueBasisLabel(source: string | null | undefined): string {
  if (source === "medicare_fee_schedule") return "Medicare fee-schedule allowed amount (rates pending biller verification)";
  if (source === "billed_charge") return "Estimate: billed charge, no allowed amount on file";
  return "Contracted amount entered on the claim";
}
