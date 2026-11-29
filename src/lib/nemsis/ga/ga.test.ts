import { describe, it, expect } from "vitest";
import type { EmsRecordData } from "../ems-record";
import { resolveNemsisTarget, NEMSIS_TARGETS, xsdLocation } from "./targets";
import { formatGaLicense, formatGaUnitVid, licenseMatchesLevel } from "./formats";
import { gaCrewViolations } from "./crew-rules";
import { parseGaFacilityCsv, parseGaStateDataset } from "./state-dataset";
import { validateGaSubmission, type GaSubmissionInput } from "./presubmit";
import { decideFinalization, summarize } from "../validation";

const PN = { pn: "8801015" };
function record(): EmsRecordData {
  return {
    record_id: "PCR-SYN-1",
    response: { agency_number: "A0001", response_number: "R1", type_of_service: "2205007", unit_transport_capability: "2207017",
      dispatch_delays: [], response_delays: [], scene_delays: [], transport_delays: [], turnaround_delays: [],
      vehicle_number: "00012", call_sign: "M12", response_mode: "2223005", response_mode_descriptors: [],
      ...( { odometer_scene: "100.0", odometer_destination: "112.4" } as object) } as EmsRecordData["response"],
    dispatch: { complaint: "2301071", emd_performed: "2302001" },
    times: { unit_notified: "2026-01-02T08:00:00-05:00", at_patient: "2026-01-02T08:20:00-05:00", back_in_service: "2026-01-02T09:30:00-05:00" },
    patient: { gender: "9906001", race: ["2514011"], age: "70", age_units: "2516009", sex: "9919001" },
    payment: { primary_method: "2601009", cms_service_level: "2650001" },
    scene: { first_unit_on_scene: "9923003", patient_count: "3707001", mass_casualty: "9923001", triage_classification: { nv: "7701001" }, location_type: "Y92.009", zip: "30301", county: "13121" },
    situation: { symptom_onset: { nv: "7701003" }, possible_injury: "9922001", complaint_anatomic_location: { nv: "7701001" }, complaint_organ_system: { nv: "7701001" },
      primary_symptom: { nv: "7701001" }, other_symptoms: [], primary_impression: "Z99.2", secondary_impressions: [], initial_acuity: "2813009", last_known_well: { nv: "7701001" }, reason_for_transfer: { nv: "7701001" } },
    injury: { cause: [], trauma_triage_high: [], trauma_triage_moderate: [] },
    arrest: { cardiac_arrest: "3001001" } as EmsRecordData["arrest"],
    history: { barriers_to_care: [], alcohol_drug_indicators: [] },
    vitals: [{ datetime: "2026-01-02T08:25:00-05:00" }, { datetime: "2026-01-02T08:45:00-05:00" }] as EmsRecordData["vitals"],
    protocols: [], medications: [], procedures: [],
    disposition: { destination: { code: "GA0001", state: "13", county: "13121", zip: "30303" }, unit_disposition: "4227001", patient_evaluation: "4228001",
      crew_disposition: "4229001", transport_disposition: "4230001", transport_method: { nv: "7701001" }, transport_mode: "4217005", transport_mode_descriptors: [],
      acuity_at_release: "4219011", destination_reasons: [], destination_type: "4221021", inpatient_destination: { nv: "7701001" }, hospital_capability: [], team_activation: [], level_of_care: "4232001" },
    outcome: {} as EmsRecordData["outcome"],
  };
}
const input = (over: Partial<GaSubmissionInput> = {}): GaSubmissionInput => ({
  record: record(), software: { creator: "PodDispatch", name: "PodDispatch", version: "1.0" }, agencyState: "13",
  crew: [{ license: "E001234", level: "9925005", roles: ["2403013"] }, { license: "P000042", level: "9925007", roles: ["2403003"] }],
  completedBy: "E001234", history: { recent_travel: PN, infectious_exposure: PN }, facilityCodes: new Set(["GA0001"]), ...over,
});
const els = (i: GaSubmissionInput) => validateGaSubmission(i).map((x) => x.elements[0]);

describe("NEMSIS targets", () => {
  it("defaults to certified 3.5.1 and resolves Georgia 3.5.0", () => {
    expect(resolveNemsisTarget(null).id).toBe("nemsis-3.5.1");
    expect(resolveNemsisTarget("bogus").datasetVersion).toBe("3.5.1");
    expect(resolveNemsisTarget("ga-3.5.0").stateVariant).toBe("3.5.0.251001CP6_GA260904");
    expect(xsdLocation(NEMSIS_TARGETS["ga-3.5.0"], "EMSDataSet")).toContain("/3.5.0.251001CP6/");
  });
});

describe("GA formats", () => {
  it("pads licenses, strips GA prefix, rejects bad shapes", () => {
    expect(formatGaLicense("E1234")).toBe("E001234");
    expect(formatGaLicense("GA-P42")).toBe("P000042");
    expect(formatGaLicense("12345")).toBeNull();
    expect(formatGaLicense("E1234567")).toBeNull();
  });
  it("matches license letter to level", () => {
    expect(licenseMatchesLevel("E001234", "9925005")).toBe(true);
    expect(licenseMatchesLevel("E001234", "9925007")).toBe(false);
  });
  it("pads unit VIDs to 5 digits", () => {
    expect(formatGaUnitVid(12)).toBe("00012");
    expect(formatGaUnitVid("123456")).toBeNull();
  });
});

describe("GA crew rules", () => {
  it("ground: 2 crew, no EMT-R primary, not both EMT-R", () => {
    expect(gaCrewViolations([{ level: "9925005" }], "ground")).toHaveLength(1);
    expect(gaCrewViolations([{ level: "9925003", roles: ["2403013"] }, { level: "9925005" }], "ground")[0]).toMatch(/primary/);
    expect(gaCrewViolations([{ level: "9925003" }, { level: "9925003" }], "ground")[0]).toMatch(/Both/);
    expect(gaCrewViolations([{ level: "9925005" }, { level: "9925007" }], "ground")).toEqual([]);
  });
  it("air: paramedic/CCP plus RN/NP/PA/MD", () => {
    expect(gaCrewViolations([{ level: "9925007" }, { level: "9925005" }], "air")).toHaveLength(1);
    expect(gaCrewViolations([{ level: "9925033" }, { level: "9925043" }], "air")).toEqual([]);
  });
});

describe("GA state dataset loader", () => {
  it("parses required elements, custom ids and facilities", () => {
    const xml = `<StateDataSet><sElement><sElement.01>eRecord.01</sElement.01><sElement.01>eHistory.901</sElement.01></sElement>
      <x CustomElementID="itArrest.008"/><sFacility><sFacility.01>1701005</sFacility.01><sFacility.FacilityGroup><sFacility.02>Synthetic Hospital</sFacility.02><sFacility.03>GA0001</sFacility.03></sFacility.FacilityGroup></sFacility></StateDataSet>`;
    const d = parseGaStateDataset(xml);
    expect(d.requiredElements).toEqual(["eRecord.01", "eHistory.901"]);
    expect(d.customElements).toEqual(["itArrest.008"]);
    expect(d.facilities).toEqual([{ code: "GA0001", name: "Synthetic Hospital", type: "1701005", county: undefined, zip: undefined }]);
  });
  it("imports facility CSV with quoting, duplicate and missing-field errors", () => {
    const r = parseGaFacilityCsv(`Code,Name,County\nGA1,"Synthetic, Center",13121\nGA1,Dup,\n,NoCode,`);
    expect(r.facilities).toEqual([{ code: "GA1", name: "Synthetic, Center", county: "13121", type: undefined, zip: undefined }]);
    expect(r.errors).toHaveLength(2);
    expect(parseGaFacilityCsv("a,b\n1,2").errors[0]).toMatch(/Header/);
  });
});

describe("GA pre-submission validation", () => {
  it("a complete NEMT transport passes and finalizes", () => {
    const f = validateGaSubmission(input());
    expect(f).toEqual([]);
    expect(decideFinalization(summarize("EMS", f, []), false)).toBe("proceed");
  });
  it("flags FATAL required elements and blocks", () => {
    const i = input(); i.record.response.call_sign = ""; delete i.record.times.back_in_service; i.software.version = undefined;
    const f = validateGaSubmission(i);
    expect(f.filter((x) => x.rule_id!.startsWith("GA.FATAL")).map((x) => x.elements[0])).toEqual(expect.arrayContaining(["eResponse.14", "eTimes.13", "eRecord.04"]));
    expect(f.every((x) => x.level === "ERROR")).toBe(true);
    expect(decideFinalization(summarize("EMS", f, []), true)).toBe("block");
  });
  it("destination must exist in the GA facility list (only once the list is loaded)", () => {
    expect(els(input({ facilityCodes: new Set(["OTHER"]) }))).toContain("eDisposition.02");
    expect(els(input({ facilityCodes: undefined }))).not.toContain("eDisposition.02");
  });
  it("requires travel and infectious-exposure answers on all patients; travel type when Yes", () => {
    expect(els(input({ history: {} }))).toEqual(expect.arrayContaining(["eHistory.901", "eHistory.903"]));
    expect(els(input({ history: { recent_travel: "9922005", infectious_exposure: PN } }))).toContain("eHistory.902");
  });
  it("cardiac arrest rejects Not-Value age/DOB; others accept age", () => {
    const i = input(); i.record.patient.age = { nv: "7701003" }; i.record.patient.age_units = { nv: "7701003" };
    expect(els(i)).not.toContain("ePatient.15");
    i.record.arrest.cardiac_arrest = "3001003";
    expect(els(i)).toContain("ePatient.15");
  });
  it("conflicting ROSC values", () => {
    const i = input(); i.record.arrest.rosc = ["3012001", "3012005"];
    expect(els(i)).toContain("eArrest.12");
  });
  it("transport needs odometers, destination type; hospital transports need capability + alert", () => {
    const i = input(); (i.record.response as { odometer_scene?: string }).odometer_scene = undefined; i.record.response.type_of_service = "2205019";
    expect(els(i)).toEqual(expect.arrayContaining(["eResponse.20", "eDisposition.23", "eDisposition.24"]));
  });
  it("refusal requires reason; injury requires cause/mechanism/triage/LKW", () => {
    const i = input(); i.record.disposition.transport_disposition = "4230009"; i.record.situation.possible_injury = "9922005";
    i.record.situation.last_known_well = "";
    expect(els(i)).toEqual(expect.arrayContaining(["eDisposition.31", "eInjury.01", "eInjury.02", "eInjury.03", "eInjury.04", "eSituation.18"]));
  });
  it("crew license format, level match, composition and completing-crew Not-Value", () => {
    const i = input({ crew: [{ license: "GA12", level: "9925003", roles: ["2403013"] }, { license: "E001234", level: "9925007" }], completedBy: { nv: "7701003" } });
    const f = validateGaSubmission(i);
    expect(f.filter((x) => x.elements[0] === "eCrew.01")).toHaveLength(2);
    expect(f.some((x) => x.elements[0] === "eCrew.02" && /primary/.test(x.message))).toBe(true);
    expect(f.map((x) => x.elements[0])).toContain("eOther.08");
  });
  it("vitals order, temperature method, payment pairing, 36h back-in-service, GA agency state", () => {
    const i = input({ agencyState: "12", temperature: [{ value: "37.0" }] });
    i.record.vitals.reverse(); i.record.payment.cms_service_level = undefined; i.record.times.back_in_service = "2026-01-04T09:30:00-05:00";
    expect(els(i)).toEqual(expect.arrayContaining(["eVitals.01", "eVitals.25", "ePayment.50", "eTimes.13", "dAgency.04"]));
  });
  it("never includes patient values in messages", () => {
    const i = input({ history: {} }); i.record.patient.last_name = "Synthetic-Name-XYZ"; i.record.patient.age = ""; i.record.patient.date_of_birth = undefined;
    expect(JSON.stringify(validateGaSubmission(i))).not.toContain("Synthetic-Name-XYZ");
  });
});
