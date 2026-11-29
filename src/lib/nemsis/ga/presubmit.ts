/**
 * Georgia pre-submission check: the 16 FATAL and the blocking ERROR rules of
 * the GA 3.5.0 Schematron, evaluated on structured EMS data before export.
 * Advisory to the real Schematron (which remains the source of truth); every
 * finding is enforced, so it gates finalization through decideFinalization.
 * Messages never include patient values.
 */
import type { EmsRecordData, EmsValue } from "../ems-record";
import type { ValidationFinding } from "../validation";
import { GA_STATE_CODE, formatGaLicense, isGaLicense, licenseMatchesLevel } from "./formats";
import { gaCrewViolations, type GaTransportMode } from "./crew-rules";

export interface GaCrewEntry { license?: string | null; level?: string | null; roles?: string[] }
export interface GaSubmissionInput {
  record: EmsRecordData;
  software: { creator?: string; name?: string; version?: string };
  agencyState?: string | null;
  crew: GaCrewEntry[];
  completedBy?: EmsValue;                 // eOther.08
  history?: { recent_travel?: EmsValue; travel_types?: EmsValue[]; infectious_exposure?: EmsValue }; // eHistory.901-903
  temperature?: { value?: EmsValue; method?: EmsValue }[]; // eVitals.24/.25 per vitals group
  injury?: { mechanism?: EmsValue[] };    // eInjury.02
  transportMode?: GaTransportMode;
  /** GA facility codes for eDisposition.02; undefined = list not loaded yet. */
  facilityCodes?: ReadonlySet<string>;
}

const SOURCE = "Georgia pre-submit";
const isNv = (x: EmsValue | undefined) => typeof x === "object" && "nv" in x;
const blank = (x: EmsValue | undefined) => x === undefined || (typeof x === "string" && !x.trim());
/** Present: a real value or a pertinent negative (Not-Values do not count). */
const answered = (x: EmsValue | undefined) => !blank(x) && !isNv(x);
const code = (x: EmsValue | undefined) => (typeof x === "string" ? x : typeof x === "object" && "value" in x ? x.value : undefined);
const ts = (x: EmsValue | undefined) => { const c = code(x); const t = c ? Date.parse(c) : NaN; return Number.isNaN(t) ? null : t; };

const TRANSPORTED = new Set(["4230001", "4230003", "4230007"]);
const EMERGENCY_911 = new Set(["2205001", "2205003", "2205009"]);
const INTERFACILITY_TO_HOSPITAL = new Set(["2205005", "2205019"]);
const NO_TRANSPORT_REFUSED = new Set(["4230009", "4230013"]);
const ARREST_YES = new Set(["3001003", "3001005"]);

export function validateGaSubmission(input: GaSubmissionInput): ValidationFinding[] {
  const f: ValidationFinding[] = [];
  const r = input.record;
  const add = (fatal: boolean, el: string, message: string) =>
    f.push({ level: "ERROR", source: SOURCE, message: (fatal ? "FATAL: " : "") + message, location: el, elements: [el], rule_id: `GA.${fatal ? "FATAL" : "ERROR"}.${el}` });
  const req = (fatal: boolean, el: string, val: EmsValue | undefined, label: string) => { if (blank(val)) add(fatal, el, `${label} is required.`); };

  // ── FATAL ──
  req(true, "eRecord.01", r.record_id, "PCR Number");
  req(true, "eResponse.05", r.response.type_of_service, "Type of Service Requested");
  req(true, "eResponse.13", r.response.vehicle_number, "Unit Number");
  req(true, "eResponse.14", r.response.call_sign, "Unit Call Sign");
  req(true, "eResponse.23", r.response.response_mode, "Response Mode to Scene");
  req(true, "eTimes.03", r.times.unit_notified, "Unit Notified by Dispatch time");
  req(true, "eTimes.13", r.times.back_in_service, "Unit Back in Service time");
  req(true, "eRecord.02", input.software.creator, "Software Creator");
  req(true, "eRecord.03", input.software.name, "Software Name");
  req(true, "eRecord.04", input.software.version, "Software Version");
  req(true, "eResponse.01", r.response.agency_number, "EMS Agency Number");
  req(true, "eResponse.07", r.response.unit_transport_capability, "Unit Transport & Equipment Capability");
  req(true, "eDispatch.01", r.dispatch.complaint, "Complaint Reported by Dispatch");
  req(true, "eDisposition.27", r.disposition.unit_disposition, "Unit Disposition");
  const dest = code(r.disposition.destination.code);
  if (dest && input.facilityCodes && !input.facilityCodes.has(dest))
    add(true, "eDisposition.02", "Destination Code is not in the Georgia facility list.");

  // ── ERROR ──
  const d = r.disposition;
  const contact = code(d.unit_disposition) === "4227001";
  const transported = TRANSPORTED.has(code(d.transport_disposition) ?? "");
  const evalCode = code(d.patient_evaluation);
  const evaluated = !!evalCode && evalCode.startsWith("42280") && evalCode !== "4228007";
  const service = code(r.response.type_of_service) ?? "";
  const arrest = ARREST_YES.has(code(r.arrest.cardiac_arrest) ?? "");
  const injury = code(r.situation.possible_injury) === "9922005";

  if (contact) {
    req(false, "eDisposition.28", d.patient_evaluation, "Patient Evaluation/Care");
    req(false, "eDisposition.29", d.crew_disposition, "Crew Disposition");
    req(false, "eDisposition.30", d.transport_disposition, "Transport Disposition");
    req(false, "eTimes.07", r.times.at_patient, "Arrived at Patient time");
  }
  if (evalCode === "4228001") req(false, "eDisposition.32", d.level_of_care, "Level of Care Provided per Protocol");
  if (evalCode === "4228003" || evalCode === "4228007" || NO_TRANSPORT_REFUSED.has(code(d.transport_disposition) ?? ""))
    req(false, "eDisposition.31", (d as { refusal_reason?: EmsValue }).refusal_reason, "Reason for Refusal/Release");
  if (transported) {
    req(false, "eDisposition.02", d.destination.code, "Destination");
    req(false, "eDisposition.21", d.destination_type, "Type of Destination");
    req(false, "eResponse.20", (r.response as { odometer_scene?: EmsValue }).odometer_scene, "On-Scene Odometer");
    req(false, "eResponse.21", (r.response as { odometer_destination?: EmsValue }).odometer_destination, "Destination Odometer");
    if (EMERGENCY_911.has(service) || INTERFACILITY_TO_HOSPITAL.has(service)) {
      if (!d.hospital_capability?.length) add(false, "eDisposition.23", "Hospital Capability is required for hospital transports.");
      if (!d.team_activation?.length) add(false, "eDisposition.24", "Destination Team Pre-Arrival Alert or Activation is required for hospital transports.");
    }
  }
  if (evaluated) req(false, "eDisposition.19", d.acuity_at_release, "Final Patient Acuity");
  if (!blank(d.transport_disposition)) req(false, "eSituation.13", r.situation.initial_acuity, "Initial Patient Acuity");
  req(false, "eScene.19", r.scene.zip, "Incident ZIP");
  req(false, "eScene.21", r.scene.county, "Incident County");
  if (EMERGENCY_911.has(service)) req(false, "eTimes.01", r.times.psap_call, "PSAP Call time");

  const h = input.history ?? {};
  req(false, "eHistory.901", h.recent_travel, "Recent Travel (answer or pertinent negative)");
  if (code(h.recent_travel) === "9922005" && !(h.travel_types ?? []).some(answered))
    add(false, "eHistory.902", "Recent travel type is required when Recent Travel is Yes.");
  req(false, "eHistory.903", h.infectious_exposure, "Recent Exposure to Infectious Disease (answer or pertinent negative)");
  req(false, "eArrest.01", r.arrest.cardiac_arrest, "Cardiac Arrest");
  const rosc = (r.arrest.rosc ?? []).map(code).filter(Boolean) as string[];
  if (rosc.includes("3012001") && rosc.length > 1) add(false, "eArrest.12", "ROSC has conflicting values (No combined with another value).");

  const p = r.patient;
  const hasAge = arrest ? answered(p.age) && answered(p.age_units) : !blank(p.age) && !blank(p.age_units);
  const hasDob = arrest ? answered(p.date_of_birth) : !blank(p.date_of_birth);
  if (!hasAge && !hasDob) add(false, "ePatient.15", arrest ? "Age with Age Units, or Date of Birth, is required (Not Values are not accepted on cardiac arrests)." : "Age with Age Units, or Date of Birth, is required.");

  if (!input.crew.some((c) => !!c.level)) add(false, "eCrew.02", "Crew Member Level is required.");
  input.crew.forEach((c, i) => {
    const lic = formatGaLicense(c.license);
    if (c.license && (!lic || !isGaLicense(lic))) add(false, "eCrew.01", `Crew member ${i + 1}: license must be one letter plus 6 digits (e.g. E001234).`);
    else if (lic && c.level && !licenseMatchesLevel(lic, c.level)) add(false, "eCrew.01", `Crew member ${i + 1}: license letter does not match the crew level.`);
  });
  if (transported) for (const m of gaCrewViolations(input.crew, input.transportMode ?? "ground")) add(false, "eCrew.02", m);
  if (!answered(input.completedBy)) add(false, "eOther.08", "Crew Member Completing this Report is required (Not Values not accepted).");

  (input.temperature ?? []).forEach((t, i) => {
    if (answered(t.value) && blank(t.method)) add(false, "eVitals.25", `Vitals set ${i + 1}: Temperature Method is required when a temperature is recorded.`);
  });
  const vt = r.vitals.map((x) => ts(x.datetime));
  for (let i = 1; i < vt.length; i++) { const current = vt[i], previous = vt[i - 1]; if (current !== null && previous !== null && current < previous) { add(false, "eVitals.01", "Vitals must be in chronological order."); break; } }

  if (injury) {
    if (!r.injury.cause?.some((x) => !blank(x))) add(false, "eInjury.01", "Cause of Injury is required on possible-injury patients.");
    if (!input.injury?.mechanism?.some((x) => !blank(x))) add(false, "eInjury.02", "Mechanism of Injury is required on possible-injury patients.");
    if (!r.injury.trauma_triage_high?.length) add(false, "eInjury.03", "Trauma Triage Criteria (High Risk) is required on possible-injury patients.");
    if (!r.injury.trauma_triage_moderate?.length) add(false, "eInjury.04", "Trauma Triage Criteria (Moderate Risk) is required on possible-injury patients.");
    req(false, "eSituation.18", r.situation.last_known_well, "Last Known Well");
  }

  const pay = r.payment;
  if (!blank(pay.cms_service_level)) req(false, "ePayment.01", pay.primary_method, "Primary Method of Payment");
  if (answered(pay.primary_method)) req(false, "ePayment.50", pay.cms_service_level, "CMS Service Level");

  const notified = ts(r.times.unit_notified), back = ts(r.times.back_in_service);
  if (notified !== null && back !== null && back - notified > 36 * 3600_000)
    add(false, "eTimes.13", "Unit Back in Service must be within 36 hours of dispatch.");
  if ((input.agencyState ?? "") !== GA_STATE_CODE) add(false, "dAgency.04", "Agency State must be Georgia (13).");
  return f;
}
