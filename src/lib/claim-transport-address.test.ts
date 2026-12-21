import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "fs";
import { resolve } from "path";
import { ambulanceLocationParts, generateEDI837P } from "./edi-837p-generator";
import {
  applyTransportAddresses, buildTransportEndpointFields, resolveTransportAddressCheck,
  EMPTY_TRANSPORT_ADDRESS_CONTEXT, type TransportAddressContext,
} from "./claim-transport-address";
import { detectClaimBlockers, isAddressIssue } from "./claim-blockers";
import { evaluateClaimReadiness } from "./claim-readiness";
import { fixtureClaim } from "./claim-parity.test";
import { completeClaims, goldenProvider, goldenSubmitter } from "./__fixtures__/complete-claims-837p";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

const providers = new Map([["co-1", goldenProvider]]);
const segs = (edi: string) => edi.split("~").map((s) => s.trim()).filter(Boolean);
const loop = (edi: string, code: "PW" | "45") => {
  const all = segs(edi);
  const i = all.findIndex((s) => s.startsWith(`NM1*${code}*`));
  return all.slice(i, i + 3);
};

// Synthetic facility + the shape a name-only trip leaves on the claim.
const facility = { id: "fac-1", name: "Sample Dialysis Center", address: "1820 Example Rd, Decatur, GA 30033" };
const ctx: TransportAddressContext = { facilities: [facility], legFacilityByTrip: {} };
const nameOnlyDropoff = () => fixtureClaim({
  origin_type: "Residence", destination_type: "Dialysis Center",
  hcpcs_modifiers: ["RJ"], destination_facility_meta: { facility_type: "dialysis", dialysis_subtype: "freestanding" },
  origin_address: "512 Sample Dr, Norcross, GA 30071", origin_city: "", origin_state: "GA", origin_zip: "30071",
  destination_address: "Sample Dialysis Center", destination_city: "", destination_state: "GA", destination_zip: null,
  dropoff_facility_name: "Sample Dialysis Center",
});
const trip = { id: "trip-1", pickup_location: "512 Sample Dr, Norcross, GA 30071", destination_location: "Sample Dialysis Center" };

afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

function generateFrozen(claims: ReturnType<typeof completeClaims>) {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-07-15T12:00:00"));
  vi.spyOn(Math, "random").mockReturnValue(0.123456789);
  return generateEDI837P(claims, providers, goldenSubmitter);
}

describe("already-complete claims are byte-identical", () => {
  const golden = readFileSync(resolve(__dirname, "__fixtures__/complete-claims-837p.golden.txt"), "utf8");

  it("generator output matches the file captured before the change", () => {
    expect(generateFrozen(completeClaims())).toBe(golden);
  });

  it("stays identical after address resolution, with no facilities known", () => {
    const resolved = completeClaims().map((c) => applyTransportAddresses(c, null, EMPTY_TRANSPORT_ADDRESS_CONTEXT));
    expect(generateFrozen(resolved)).toBe(golden);
  });

  it("stays identical even when a company facility with a different address is known", () => {
    const other: TransportAddressContext = {
      facilities: [{ id: "fac-9", name: "Sample Dialysis Center", address: "999 Other Rd, Macon, GA 31201" }],
      legFacilityByTrip: { t: { pickup_facility_id: "fac-9", destination_facility_id: "fac-9" } },
    };
    const resolved = completeClaims().map((c) =>
      applyTransportAddresses(c, { id: "t", pickup_location: c.origin_address, destination_location: c.destination_address }, other));
    // The one blank facility name (residence drop-off is exempt) is untouched too.
    expect(generateFrozen(resolved)).toBe(golden);
  });

  it("complete claims pass the address gate", () => {
    for (const c of completeClaims()) {
      const issues = evaluateClaimReadiness({ claim: c, checkTransportAddresses: true })
        .filter((i) => i.field === "origin_address" || i.field === "destination_address");
      expect(issues).toEqual([]);
    }
  });
});

describe("drop-off stored as a facility name only", () => {
  it("is incomplete on its own: the name is not a street, city and ZIP are missing", () => {
    const parts = ambulanceLocationParts(nameOnlyDropoff(), "destination");
    expect(parts.complete).toBe(false);
    expect(parts.missing).toEqual(["street", "city", "ZIP"]);
  });

  it("resolves by exact facility name (case-insensitive) to the full address", () => {
    const c = applyTransportAddresses(nameOnlyDropoff(), { ...trip, destination_location: "  sample dialysis center " }, ctx);
    expect(c.transport_address_sources.destination).toBe("facility_name");
    expect(loop(generateEDI837P([c], providers, goldenSubmitter), "45")).toEqual([
      "NM1*45*2*SAMPLE DIALYSIS CENTER******",
      "N3*1820 Example Rd",
      "N4*Decatur*GA*30033",
    ]);
  });

  it("prefers the facility linked on the run over a same-named facility", () => {
    const linked = { id: "fac-2", name: "Linked Dialysis", address: "77 Linked Way, Tucker, GA 30084" };
    const c = applyTransportAddresses(nameOnlyDropoff(), trip, {
      facilities: [facility, linked],
      legFacilityByTrip: { "trip-1": { pickup_facility_id: null, destination_facility_id: "fac-2" } },
    });
    expect(c.transport_address_sources.destination).toBe("facility_id");
    expect(loop(generateEDI837P([c], providers, goldenSubmitter), "45")).toEqual([
      "NM1*45*2*LINKED DIALYSIS******", "N3*77 Linked Way", "N4*Tucker*GA*30084",
    ]);
  });

  it("does not match a partial facility name", () => {
    const c = applyTransportAddresses(nameOnlyDropoff(), { ...trip, destination_location: "Sample Dialysis" },
      { facilities: [facility], legFacilityByTrip: {} });
    // claim text still equals the facility name exactly, so it resolves from the claim text
    expect(c.transport_address_sources.destination).toBe("facility_name");
    const d = applyTransportAddresses({ ...nameOnlyDropoff(), destination_address: "Sample Dialysis", dropoff_facility_name: "Sample Dialysis" },
      { ...trip, destination_location: "Sample Dialysis" }, ctx);
    expect(d.transport_address_sources.destination).toBe("incomplete");
  });

  it("stays incomplete when the facility's own address is incomplete", () => {
    const c = applyTransportAddresses(nameOnlyDropoff(), trip,
      { facilities: [{ ...facility, address: "1820 Example Rd" }], legFacilityByTrip: {} });
    expect(c.transport_address_sources.destination).toBe("incomplete");
  });
});

describe("incomplete addresses are held and never printed", () => {
  it("blocks an incomplete drop-off with an actionable message and a Facilities link", () => {
    const c = applyTransportAddresses(nameOnlyDropoff(), trip, EMPTY_TRANSPORT_ADDRESS_CONTEXT);
    const block = evaluateClaimReadiness({ claim: c, checkTransportAddresses: true })
      .find((i) => i.field === "destination_address")!;
    expect(block.severity).toBe("block");
    expect(block.message).toContain("Drop-off address is incomplete (missing street, city, ZIP)");
    expect(block.message).toContain('facility "Sample Dialysis Center"');
    // The link opens Facilities already filtered to the facility to fix.
    expect(block.fixPath).toBe("/facilities?q=Sample%20Dialysis%20Center");
    expect(block.fixLabel).toBe("Open facility");
  });

  it("blocks an incomplete pickup at a residence and routes to the patient chart", () => {
    const c = fixtureClaim({ origin_type: "Residence", origin_address: "200 Oak Ave", origin_city: "", origin_state: "GA", origin_zip: "30301" });
    const block = evaluateClaimReadiness({ claim: { ...c, patient_id: "synthetic-patient" }, checkTransportAddresses: true })
      .find((i) => i.field === "origin_address")!;
    expect(block.message).toContain("Pickup address is incomplete (missing city)");
    expect(block.fixLabel).toBe("Fix in patient chart");
  });

  it("blocks a claim with no drop-off at all", () => {
    const c = fixtureClaim({ destination_address: null, destination_city: "", destination_state: null, destination_zip: null });
    expect(evaluateClaimReadiness({ claim: c, checkTransportAddresses: true })
      .some((i) => i.field === "destination_address" && i.severity === "block")).toBe(true);
  });

  it("the generator refuses to print an incomplete address and has no UNKNOWN placeholder", () => {
    expect(() => generateEDI837P([nameOnlyDropoff()], providers, goldenSubmitter)).toThrow(/drop-off address is incomplete/);
    expect(() => generateEDI837P([fixtureClaim({ origin_address: null, origin_zip: "30301", origin_city: "Atlanta" })], providers, goldenSubmitter))
      .toThrow(/pickup address is incomplete/);
    const src = readFileSync(resolve(__dirname, "edi-837p-generator.ts"), "utf8");
    expect(src).not.toMatch(/origStreet|destStreet/);
    expect(src).not.toMatch(/\|\| "UNKNOWN";\s*\n\s*const (orig|dest)City/);
  });

  it("is off for callers that have not resolved addresses (board rules unchanged)", () => {
    expect(evaluateClaimReadiness({ claim: nameOnlyDropoff() })
      .some((i) => i.field === "destination_address")).toBe(false);
  });
});

// ── Billing board: the same hold on the claim card ───────────────────────
// Synthetic claim rows as the board loads them (database columns, no PHI).
const boardRow = (over: Record<string, unknown> = {}) => ({
  id: "synthetic-claim", company_id: "co-1", trip_id: "trip-1", patient_id: "synthetic-patient",
  run_date: "2026-11-19", status: "ready_to_bill", payer_type: "medicare", payer_name: "Medicare",
  member_id: "1EG4TE5MK73", patient_dob: "1950-01-01", patient_sex: "F",
  hcpcs_codes: ["A0428"], icd10_codes: ["R53.1"], total_charge: 400,
  origin_type: "Residence", destination_type: "Dialysis Center",
  origin_address: "512 Sample Dr, Norcross, GA 30071", origin_city: null, origin_state: null, origin_zip: "30071",
  destination_address: "Sample Dialysis Center", destination_city: null, destination_state: null, destination_zip: null,
  ...over,
});
const loaded = (facilities = [facility]): TransportAddressContext => ({ facilities, legFacilityByTrip: {}, ok: true });
const withCheck = (row: any, c: TransportAddressContext, t: any = trip) => {
  const check = resolveTransportAddressCheck(row, t, c, { providerState: "GA", fallbackPickupAddress: null });
  return check ? { ...row, transport_address_check: check } : row;
};

describe("claim card address hold (Billing & Claims)", () => {
  it("shows an incomplete drop-off as a hard hold with a working facility link", () => {
    const unknownFacility = loaded([]);
    const issues = detectClaimBlockers(withCheck(boardRow(), unknownFacility)).filter(isAddressIssue);
    expect(issues).toHaveLength(1);
    expect(issues[0].field).toBe("destination_address");
    expect(issues[0].message).toContain("Drop-off address is incomplete (missing street, city, ZIP)");
    expect(issues[0].fixPath).toBe("/facilities?q=Sample%20Dialysis%20Center");
  });

  it("routes an incomplete residence pickup to the patient chart", () => {
    const row = boardRow({ origin_address: "200 Oak Ave", origin_zip: "30301", destination_address: "1820 Example Rd, Decatur, GA 30033", destination_zip: "30033" });
    const issues = detectClaimBlockers(withCheck(row, loaded(), { id: "trip-1", pickup_location: "200 Oak Ave", destination_location: "1820 Example Rd, Decatur, GA 30033" })).filter(isAddressIssue);
    expect(issues.map((i) => i.field)).toEqual(["origin_address"]);
    expect(issues[0].fixPath).toBe("/patients?patientId=synthetic-patient&focus=address");
  });

  it("shows no flag when the company facility resolves the drop-off", () => {
    expect(detectClaimBlockers(withCheck(boardRow(), loaded())).filter(isAddressIssue)).toEqual([]);
  });

  it("shows no flag on a complete claim", () => {
    const row = boardRow({ destination_address: "1820 Example Rd, Decatur, GA 30033", destination_zip: "30033" });
    expect(detectClaimBlockers(withCheck(row, loaded([]))).filter(isAddressIssue)).toEqual([]);
  });

  it("skips the hold when the facility lookup failed (no false hold, no auto-demotion)", () => {
    const failed: TransportAddressContext = { facilities: [], legFacilityByTrip: {}, ok: false };
    expect(resolveTransportAddressCheck(boardRow(), trip, failed, { providerState: "GA" })).toBeUndefined();
    expect(detectClaimBlockers(withCheck(boardRow(), failed)).filter(isAddressIssue)).toEqual([]);
  });

  it("gives the same address verdict as the 837P gate for the same claim", () => {
    for (const c of [loaded(), loaded([])]) {
      const row = boardRow();
      const facilityAddressByName = Object.fromEntries(c.facilities.map((f) => [f.name, f.address!]));
      // Export path: shared starting fields, then facility resolution, then the gate.
      const exported = applyTransportAddresses(
        { ...fixtureClaim({ origin_type: row.origin_type, destination_type: row.destination_type }),
          ...buildTransportEndpointFields(row, trip, { facilityAddressByName, providerState: "GA", fallbackPickupAddress: null }) },
        trip, c);
      const gate = evaluateClaimReadiness({ claim: { ...exported, id: row.id, trip_id: row.trip_id, patient_id: row.patient_id }, checkTransportAddresses: true })
        .filter(isAddressIssue).map((i) => [i.field, i.message, i.fixPath]);
      const card = detectClaimBlockers(withCheck(row, c)).filter(isAddressIssue).map((i) => [i.field, i.message, i.fixPath]);
      expect(card).toEqual(gate);
    }
  });
});

describe("shared pickup / drop-off starting fields", () => {
  it("prefers the claim snapshot, then trip text, then the fallback pickup address", () => {
    const f = buildTransportEndpointFields(
      { origin_address: null, origin_city: null, origin_state: null, origin_zip: "30071",
        destination_address: null, destination_city: null, destination_state: null, destination_zip: null },
      { pickup_location: null, destination_location: "Sample Dialysis Center" },
      { facilityAddressByName: { "Sample Dialysis Center": facility.address }, providerState: "GA", fallbackPickupAddress: "512 Sample Dr, Norcross, GA 30071" },
    );
    expect(f).toEqual({
      origin_address: "512 Sample Dr, Norcross, GA 30071", origin_city: "", origin_state: "GA", origin_zip: "30071",
      destination_address: "1820 Example Rd, Decatur, GA 30033", destination_city: "", destination_state: "GA", destination_zip: null,
      pickup_facility_name: null, dropoff_facility_name: "Sample Dialysis Center",
    });
  });

  it("keeps stored claim values untouched", () => {
    const f = buildTransportEndpointFields(
      { origin_address: "9 Elm St, Chattanooga, TN 37401", origin_city: "Chattanooga", origin_state: "TN", origin_zip: "37401",
        destination_address: "Sample Dialysis Center 1820 Example Rd, Decatur, GA 30033", destination_city: "Decatur", destination_state: "GA", destination_zip: "30033" },
      { pickup_location: "other", destination_location: "other" },
      { facilityAddressByName: {}, providerState: "GA" },
    );
    expect(f.origin_state).toBe("TN");
    expect(f.origin_address).toBe("9 Elm St, Chattanooga, TN 37401");
    expect(f.dropoff_facility_name).toBe("Sample Dialysis Center");
  });
});
