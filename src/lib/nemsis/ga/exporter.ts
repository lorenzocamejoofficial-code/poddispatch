/**
 * Georgia GEMSIS Elite EMSDataSet emitter (NEMSIS 3.5.0.251001CP6, GA260904).
 *
 * Parallel to — never a replacement for — the certified 3.5.1 buildEmsDataSet.
 * Section content reuses the shared renderers (ems-record.ts); this module only
 * supplies the 3.5.0 envelope, the state's eCustomConfiguration (copied from
 * GA_StateDataSet.xml seCustomConfiguration, the source of truth) and
 * eCustomResults. Errors name element IDs only, never patient values.
 */
import { renderEmsSections, renderRecordSection, type EmsRecordData } from "../ems-record";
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
    if (!c) { problems.push(`${r.elementId} is not a Georgia custom element.`); continue; }
    const kinds = [r.values?.length ? 1 : 0, r.nv ? 1 : 0, r.pn ? 1 : 0].reduce((a, b) => a + b, 0);
    if (kinds !== 1) { problems.push(`${r.elementId}: provide exactly one of values, NV or PN.`); continue; }
    if (r.nv && !c.acceptedNV.includes(r.nv)) problems.push(`${r.elementId}: Not Value ${r.nv} is not accepted.`);
    if (r.pn && !c.acceptedPN.includes(r.pn)) problems.push(`${r.elementId}: Pertinent Negative ${r.pn} is not accepted.`);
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
  const sections = renderRecordSection(input.record.record_id, input.software) + renderEmsSections(input.record);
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
          : r.nv ? `<eCustomResults.01 xsi:nil="true" NV="${xmlEscape(r.nv)}"/>` : `<eCustomResults.01 xsi:nil="true" PN="${xmlEscape(r.pn!)}"/>`;
        return `<eCustomResults.ResultsGroup>${v}<eCustomResults.02>${xmlEscape(r.elementId)}</eCustomResults.02>` +
          (r.correlationId ? `<eCustomResults.03>${xmlEscape(r.correlationId)}</eCustomResults.03>` : "") + `</eCustomResults.ResultsGroup>`;
      }).join("")}</eCustomResults>`
    : "";
  const a = input.agency;
  const demo = `<DemographicGroup><dAgency.01>${xmlEscape(a.state_unique_id)}</dAgency.01><dAgency.02>${xmlEscape(a.agency_number)}</dAgency.02><dAgency.04>${xmlEscape(a.state_code ?? t.stateCode!)}</dAgency.04></DemographicGroup>`;
  return `<?xml version="1.0" encoding="UTF-8"?>` +
    `<EMSDataSet xmlns="http://www.nemsis.org" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` +
    ` xsi:schemaLocation="http://www.nemsis.org ${xsdLocation(t, "EMSDataSet")}">` +
    `<Header>${demo}${config}<PatientCareReport UUID="${xmlEscape(input.pcrUuid)}">${sections}${customResults}</PatientCareReport></Header></EMSDataSet>`;
}

