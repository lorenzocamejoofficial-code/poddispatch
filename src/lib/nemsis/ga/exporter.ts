/**
 * Georgia GEMSIS Elite EMSDataSet emitter (NEMSIS 3.5.0.251001CP6, GA260904).
 *
 * Parallel to — never a replacement for — the certified 3.5.1 buildEmsDataSet.
 * Section content reuses the shared renderers (ems-record.ts); this module only
 * supplies the 3.5.0 envelope, the state's eCustomConfiguration (copied from
 * GA_StateDataSet.xml seCustomConfiguration, the source of truth) and
 * eCustomResults. Errors name element IDs only, never patient values.
 */
import { renderEmsSections, renderRecordSection, type EmsRecordData, type EmsValue } from "../ems-record";
import { xmlEscape } from "../xml-utils";
import { NEMSIS_TARGETS, xsdLocation } from "./targets";
import type { GaCustomElement } from "./state-dataset";

/** Elements that exist in 3.5.1 but not in the 3.5.0 XSD. */
export const NEMSIS_351_ONLY_ELEMENTS = [
  "eMedications.13", "eOutcome.21", "ePatient.23", "ePatient.24",
  "eProcedures.14", "eProcedures.15", "eScene.25", "eVitals.34",
] as const;

/** A custom result: either coded/text values or a Not Value / Pertinent Negative. */
export interface GaCustomResult {
  elementId: string;
  values?: string[];
  nv?: string;
  pn?: string;
  /** CorrelationID of the PatientCareReport element/group this result belongs to. */
  correlationId?: string;
}

export interface GaExportInput {
  record: EmsRecordData;
  agency: { state_unique_id: string; agency_number: string; state_code?: string };
  software: { name: string; version: string };
  pcrUuid: string;
  customConfiguration: GaCustomElement[];
  customResults?: GaCustomResult[];
  crew?: { id: string; license?: string | null; level?: string; roles?: string[] }[];
  completedBy?: EmsValue;
  narrative?: string;
  /** Schema-rendered live PCR sections; supplied only by prepareGaPcr. */
  sectionXml?: string;
  /** "used" (default) declares only elements with results; "all" declares all state elements. */
  declare?: "used" | "all";
}

export class GaExportError extends Error {
  constructor(public readonly problems: string[]) { super(`Georgia export refused: ${problems.join(" ")}`); }
}

const groupXml = (c: GaCustomElement) =>
  `<eCustomConfiguration.CustomGroup CustomElementID="${xmlEscape(c.id)}">` +
  c.innerXml.replace(/(<\/?)seCustomConfiguration\./g, "$1eCustomConfiguration.") +
  `</eCustomConfiguration.CustomGroup>`;

export function checkGaCustomResults(results: GaCustomResult[], config: GaCustomElement[]): string[] {
  const byId = new Map(config.map((c) => [c.id, c]));
  const problems: string[] = [];
  for (const r of results) {
    const c = byId.get(r.elementId);
    if (!c) { problems.push(`eCustomResults.02 is not a Georgia custom element.`); continue; }
    const kinds = [r.values?.length ? 1 : 0, r.nv ? 1 : 0, r.pn ? 1 : 0].reduce((a, b) => a + b, 0);
    if (kinds !== 1) { problems.push(`${r.elementId}: provide exactly one of values, NV or PN.`); continue; }
    if (r.nv && !c.acceptedNV.includes(r.nv)) problems.push(`${r.elementId}: Not Value is not accepted.`);
    if (r.pn && !c.acceptedPN.includes(r.pn)) problems.push(`${r.elementId}: Pertinent Negative is not accepted.`);
    if (r.values?.length) {
      if (c.recurrence === "9923001" && r.values.length > 1)
        problems.push(`${r.elementId}: only one value allowed.`);
      if (c.values.length) {
        const allowed = new Set(c.values.map((v) => v.code));
        if (r.values.some((v) => !allowed.has(v))) problems.push(`${r.elementId}: value is not in the Georgia list.`);
      }
    }
  }
  return problems;
}

export function buildGaEmsDataSet(input: GaExportInput): string {
  const t = NEMSIS_TARGETS["ga-3.5.0"];
  const results = input.customResults ?? [];
  const problems = checkGaCustomResults(results, input.customConfiguration);
  let sections = input.sectionXml ?? (renderRecordSection(input.record.record_id, input.software) + renderEmsSections(input.record));
  if (input.sectionXml === undefined) {
  const leaf = (tag: string, value: EmsValue | undefined) => value === undefined ? "" : typeof value === "string"
    ? `<${tag}>${xmlEscape(value)}</${tag}>` : "nv" in value
      ? `<${tag} xsi:nil="true" NV="${xmlEscape(value.nv)}"/>`
      : `<${tag}${value.value === undefined ? ' xsi:nil="true"' : ''} PN="${xmlEscape(value.pn)}">${xmlEscape(value.value)}</${tag}>`;
  const response = input.record.response as EmsRecordData["response"] & { odometer_scene?: EmsValue; odometer_destination?: EmsValue };
  const odometers = leaf("eResponse.20", response.odometer_scene) + leaf("eResponse.21", response.odometer_destination);
  sections = sections.replace(/(?=<eResponse\.23(?:>|\s))/, odometers);
  if (odometers && !sections.includes("<eResponse.20") && !sections.includes("<eResponse.21")) sections = sections.replace("</eResponse>", odometers + "</eResponse>");
  let vitalIndex = 0;
  sections = sections.replace(/<eVitals\.VitalGroup>([\s\S]*?)<\/eVitals\.VitalGroup>/g, (_match, inner: string) => {
    const vital = input.record.vitals[vitalIndex++] as EmsRecordData["vitals"][number] & { temperature?: EmsValue; temperature_method?: EmsValue; correlationId?: string };
    const temperature = leaf("eVitals.24", vital.temperature) + leaf("eVitals.25", vital.temperature_method);
    const before = /<(?:eVitals\.26|eVitals\.PainScaleGroup|eVitals\.StrokeScaleGroup|eVitals\.31)(?:>|\s)/;
    const content = before.test(inner) ? inner.replace(before, m => temperature + m) : inner + temperature;
    return `<eVitals.VitalGroup${vital.correlationId ? ` CorrelationID="${xmlEscape(vital.correlationId)}"` : ""}>${content}</eVitals.VitalGroup>`;
  });
  if (input.crew) {
    const crew = `<eCrew>${input.crew.map(m => `<eCrew.CrewGroup CorrelationID="${xmlEscape(m.id)}">${leaf("eCrew.01", m.license ?? undefined)}${leaf("eCrew.02", m.level)}${(m.roles ?? []).map(r => leaf("eCrew.03", r)).join("")}</eCrew.CrewGroup>`).join("")}</eCrew>`;
    sections = sections.replace("</eDispatch>", "</eDispatch>" + crew);
  }
  if (input.narrative) sections = sections.replace("</eHistory>", "</eHistory><eNarrative>" + leaf("eNarrative.01", input.narrative) + "</eNarrative>");
  if (input.completedBy) sections += `<eOther>${leaf("eOther.08", input.completedBy)}</eOther>`;
  }
  for (const id of NEMSIS_351_ONLY_ELEMENTS) if (sections.includes(`<${id}`)) problems.push(`${id} does not exist in NEMSIS 3.5.0.`);
  if (!input.agency.state_unique_id || !input.agency.agency_number) problems.push("dAgency.01/dAgency.02 are required.");
  if (problems.length) throw new GaExportError(problems);

  const used = new Set(results.map((r) => r.elementId));
  const declared = input.declare === "all" ? input.customConfiguration : input.customConfiguration.filter((c) => used.has(c.id));
  const config = declared.length ? `<eCustomConfiguration>${declared.map(groupXml).join("")}</eCustomConfiguration>` : "";
  const customResults = results.length
    ? `<eCustomResults>${results.map((r) => {
        const v = r.values?.length
          ? r.values.map((x) => `<eCustomResults.01>${xmlEscape(x)}</eCustomResults.01>`).join("")
          : r.nv ? `<eCustomResults.01 xsi:nil="true" NV="${xmlEscape(r.nv)}"/>` : `<eCustomResults.01 xsi:nil="true" PN="${xmlEscape(r.pn ?? '')}"/>`;
        return `<eCustomResults.ResultsGroup>${v}<eCustomResults.02>${xmlEscape(r.elementId)}</eCustomResults.02>` +
          (r.correlationId ? `<eCustomResults.03>${xmlEscape(r.correlationId)}</eCustomResults.03>` : "") + `</eCustomResults.ResultsGroup>`;
      }).join("")}</eCustomResults>`
    : "";
  const a = input.agency;
  // In 3.5.0 eCustomResults precedes eOther (unlike simply appending to a PCR).
  const reportSections = sections.includes("<eOther>") ? sections.replace("<eOther>", customResults + "<eOther>") : sections + customResults;
  const demo = `<DemographicGroup><dAgency.01>${xmlEscape(a.state_unique_id)}</dAgency.01><dAgency.02>${xmlEscape(a.agency_number)}</dAgency.02><dAgency.04>${xmlEscape(a.state_code ?? t.stateCode ?? '')}</dAgency.04></DemographicGroup>`;
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<EMSDataSet xmlns="http://www.nemsis.org" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` +
    ` xsi:schemaLocation="http://www.nemsis.org ${xsdLocation(t, "EMSDataSet")}">` +
    `<Header>${demo}${config}<PatientCareReport UUID="${xmlEscape(input.pcrUuid)}">${reportSections}</PatientCareReport></Header></EMSDataSet>`;
}

