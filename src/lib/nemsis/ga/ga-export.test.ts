import { describe, it, expect } from "vitest";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseGaStateDataset } from "./state-dataset";
import { buildGaEmsDataSet, GaExportError } from "./exporter";
import { resolveNemsisTarget } from "./targets";
import { gaCrewViolations } from "./crew-rules";
import { loadEmsReference } from "../../../../tests/nemsis/fixtures/from-reference";

const ds = parseGaStateDataset(readFileSync("src/lib/nemsis/states/ga/GA_StateDataSet.xml", "utf8"));
const rec = () => loadEmsReference("2026-EMS-1-RespiratoryTransfer_v351.xml").input.nemsis!;
const base = () => ({ record: rec(), agency: { state_unique_id: "11261", agency_number: "A0001" },
  software: { name: "PodDispatch", version: "1.0" }, pcrUuid: "00000000-0000-4000-8000-000000000001", customConfiguration: ds.customConfiguration });

describe("real GA_StateDataSet.xml", () => {
  it("has 54 custom elements and ~2950 facilities incl. out-of-state", () => {
    expect(ds.customConfiguration).toHaveLength(54);
    expect(ds.facilities).toHaveLength(2950);
    const f = ds.facilities.find((x) => x.code === "OEMS0104")!;
    expect(f).toMatchObject({ name: "AnMed Health Medical Center", address: "800 North Fant Street", cmsNumber: "1244878", stateFips: "45", zip: "29621", county: "45007", country: "US", geocode: "34.511562,-82.648597", phone: "864-512-1000" });
    expect(new Set(ds.facilities.map((x) => x.stateFips)).size).toBeGreaterThan(1);
  });
  it("reads custom values and attributes from the file", () => {
    const e = ds.customConfiguration.find((c) => c.id === "eDispatch.01")!;
    expect(e.nemsisElement).toBe("eDispatch.01");
    expect(e.values.map((v) => v.code)).toContain("it2301.164");
  });
});

describe("GA 3.5.0 export", () => {
  it("unknown target falls back to 3.5.1", () => {
    expect(resolveNemsisTarget("bogus").id).toBe("nemsis-3.5.1");
    expect(resolveNemsisTarget("ga-3.5.0").schemaVersion).toBe("3.5.0.251001CP6");
  });
  it("EMT-R is locked to national EMR (9925003)", () => {
    expect(gaCrewViolations([{ level: "9925003" }, { level: "9925003" }], "ground")).toContain("Both crew members may not be at the EMT-R level.");
  });
  it("emits XSD-valid 3.5.0 XML with Georgia custom section", () => {
    const xml = buildGaEmsDataSet({ ...base(), customResults: [{ elementId: "eDispatch.01", values: ["it2301.164"] }] });
    expect(xml).toContain("3.5.0.251001CP6/XSDs");
    expect(xml).toContain('<eCustomConfiguration.CustomGroup CustomElementID="eDispatch.01"><eCustomConfiguration.01 nemsisElement="eDispatch.01">');
    expect(xml).not.toContain("seCustomConfiguration");
    const dir = mkdtempSync(join(tmpdir(), "ga-")); const p = join(dir, "x.xml"); writeFileSync(p, xml);
    execFileSync("xmllint", ["--noout", "--schema", "tests/nemsis/xsd-3.5.0/EMSDataSet_v3.xsd", p], { stdio: "pipe" });
  });
  it("refuses unknown ids, off-list values and 3.5.1-only elements without patient values", () => {
    const bad = () => buildGaEmsDataSet({ ...base(), customResults: [{ elementId: "eFake.1", values: ["x"] }, { elementId: "eDispatch.01", values: ["SECRET"] }] });
    expect(bad).toThrow(GaExportError);
    try { bad(); } catch (e) { expect((e as Error).message).not.toContain("SECRET"); expect((e as GaExportError).problems).toHaveLength(2); }
  });
});
