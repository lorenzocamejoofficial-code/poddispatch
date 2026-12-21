import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import * as core from "./transport-address-core";
import { isTestCompanyRow, usageIndicatorFor } from "./submission-mode-rule";
import { generateEDIFilename } from "./edi-837p-generator";
// The generated copies the Simulation Lab OATEST runner bundles.
import * as edgeCore from "../../supabase/functions/_shared/transport-address-core";
import * as edgeRule from "../../supabase/functions/_shared/submission-mode-rule";

const ROOT = path.resolve(__dirname, "../..");
const read = (rel: string) => readFileSync(path.join(ROOT, rel), "utf8");

describe("Simulation Lab shares the real export rules", () => {
  for (const name of ["transport-address-core", "submission-mode-rule"]) {
    it(`${name}.ts copy is byte-identical apart from the header`, () => {
      const src = read(`src/lib/${name}.ts`);
      const lines = read(`supabase/functions/_shared/${name}.ts`).split("\n");
      expect(lines[0]).toBe("// GENERATED FILE — DO NOT EDIT.");
      expect(lines[1]).toContain(`src/lib/${name}.ts`);
      expect(lines.slice(2).join("\n")).toBe(src);
    });

    it(`${name}.ts has no imports, so it bundles into the edge function unchanged`, () => {
      expect(read(`src/lib/${name}.ts`)).not.toMatch(/^\s*import\s/m);
    });
  }

  const runner = read("supabase/functions/oatest-run/index.ts");

  it("the runner decides test vs live with the shared company-type rule", () => {
    expect(runner).toContain('from "../_shared/submission-mode-rule.ts"');
    expect(runner).toContain("usage: usageIndicatorFor(company)");
    expect(runner).toContain("if (!isTestCompanyRow(company))");
    expect(runner).toContain("is_test: isTestCompanyRow(company)");
    expect(runner).not.toMatch(/testMode/);
  });

  it("the runner resolves and checks addresses with the shared resolver, with no placeholders", () => {
    expect(runner).toContain('from "../_shared/transport-address-core.ts"');
    expect(runner).toContain("applyTransportAddresses(");
    expect(runner).toContain("buildTransportEndpointFields(");
    expect(runner).toContain('ambulanceLocationParts(endpoints, "origin")');
    expect(runner).toContain('ambulanceLocationParts(endpoints, "destination")');
    expect(runner).not.toMatch(/100 ORIGIN ST|200 DEST AVE/);
    expect(runner).not.toMatch(/origin: \{[^}]*city: "ATLANTA"/);
  });

  it("same company, same envelope rule: ISA15 and the OATEST file name agree", () => {
    const companies = [
      { is_sandbox: true, creator_test_tenant: false },
      { is_sandbox: false, creator_test_tenant: true },
      { is_sandbox: false, creator_test_tenant: false },
      null,
    ];
    for (const c of companies) {
      expect(edgeRule.isTestCompanyRow(c)).toBe(isTestCompanyRow(c));
      expect(edgeRule.usageIndicatorFor(c)).toBe(usageIndicatorFor(c));
      expect(usageIndicatorFor(c)).toBe(isTestCompanyRow(c) ? "T" : "P");
      expect(generateEDIFilename(isTestCompanyRow(c)).startsWith("OATEST_")).toBe(usageIndicatorFor(c) === "T");
    }
  });

  it("same claim, same address handling: both copies resolve and judge identically", () => {
    const facilities = [{ id: "fac-1", name: "Sample Dialysis Center", address: "1820 Example Rd, Decatur, GA 30033" }];
    const trip = { id: "t1", pickup_location: "512 Sample Dr, Norcross, GA 30071", destination_location: "Sample Dialysis Center" };
    const rows = [
      { origin_address: "512 Sample Dr, Norcross, GA 30071", origin_zip: "30071", destination_address: "Sample Dialysis Center", destination_zip: null },
      { origin_address: null, origin_zip: null, destination_address: null, destination_zip: null },
      { origin_address: "200 Oak Ave", origin_zip: "30301", destination_address: "1820 Example Rd, Decatur, GA 30033", destination_zip: "30033" },
    ];
    for (const withFacility of [true, false]) {
      const ctx = { facilities: withFacility ? facilities : [], legFacilityByTrip: {}, ok: true };
      const map = withFacility ? { "Sample Dialysis Center": facilities[0].address } : {};
      for (const row of rows) {
        const run = (m: typeof core) => {
          const resolved = m.applyTransportAddresses(
            { ...m.buildTransportEndpointFields(row, trip, { facilityAddressByName: map, providerState: "GA" }),
              origin_type: "Residence", destination_type: "Dialysis Center" },
            trip, ctx);
          return [resolved, m.ambulanceLocationParts(resolved, "origin"), m.ambulanceLocationParts(resolved, "destination")];
        };
        expect(run(edgeCore as unknown as typeof core)).toEqual(run(core));
      }
    }
  });
});

describe("claim city / state columns mirror the address parser", () => {
  const sql = read("drizzle/migrations/0041_claim_snapshot_city_state.sql");
  const patterns = [...sql.matchAll(/regexp_match\(_addr, '([^']+)'\)/g)].map((m) => new RegExp(m[1]));
  const states = new Set([...sql.slice(sql.indexOf("state NOT IN ("), sql.indexOf("THEN", sql.indexOf("state NOT IN ("))).matchAll(/'([A-Z]{2})'/g)].map((m) => m[1]));
  const sqlCityState = (addr: string) => {
    const m = patterns.map((p) => addr.match(p)).find(Boolean);
    if (!m) return null;
    const city = m[2].trim(); const state = m[3].toUpperCase();
    return city && states.has(state) ? { city, state } : null;
  };

  it("uses the two comma formats and the same state list as the parser", () => {
    expect(patterns).toHaveLength(2);
    expect(states).toEqual(core.US_STATES);
  });

  it.each([
    "512 Sample Dr, Norcross, GA 30071",
    "1455 Sample Cir NE, Atlanta Ga 30329",
    "Sample Dialysis Center 1200 Example St NE, Atlanta, GA 30309",
    "1 A St, Suite 2, Atlanta, GA 30301",
    "5 Main St, Stone Mountain GA 30083",
    "5 Main St, Stone Mountain, GA 30083-1234",
    "9 Elm St, Chattanooga, TN 37401",
    "9 Elm St,Atlanta,GA 30301",
  ])("stores exactly what the 837P parser reads for %s", (addr) => {
    const p = core.parseAddressString(addr);
    expect(sqlCityState(addr)).toEqual({ city: p.city, state: p.state });
  });

  it.each([
    "Sample Dialysis Center",
    "742 Evergreen Terrace Atlanta GA 30301", // no comma: the city would be a guess
    "9 Elm St, Atlanta, GA",                  // no ZIP
    "9 Elm St, Atlanta, ZZ 30301",            // not a US state
  ])("stores nothing rather than a guess for %s", (addr) => {
    expect(sqlCityState(addr)).toBeNull();
  });

  it("filling the columns does not change what the 837P prints", () => {
    const addr = "1455 Sample Cir NE, Atlanta Ga 30329";
    const before = core.ambulanceLocationParts({ origin_address: addr, origin_city: "", origin_state: "GA", origin_zip: "30329", origin_type: "Residence" }, "origin");
    const cs = sqlCityState(addr)!;
    const after = core.ambulanceLocationParts({ origin_address: addr, origin_city: cs.city, origin_state: cs.state, origin_zip: "30329", origin_type: "Residence" }, "origin");
    expect(after).toEqual(before);
  });

  it("the backfill and trigger never touch a sent claim's snapshot by themselves", () => {
    // The trigger only fires on PCR submission; the migration holds no UPDATE of claim_records.
    expect(sql).not.toMatch(/^\s*UPDATE public\.claim_records/m);
  });
});
