/**
 * Georgia GEMSIS (ImageTrend Elite) NEMSIS 3 web-service client — pure helpers.
 * No Deno/network APIs here so the rules are unit tested from src/.
 *
 * VERIFIED from the WSDL the Georgia endpoint itself publishes (`?wsdl`) and the
 * NEMSIS V3 Web Services Guide: SOAP 1.1 document/literal, namespace
 * http://ws.nemsis.org/, SOAPAction http://ws.nemsis.org/SubmitData, and the
 * credentials travel INSIDE the request body as username / password /
 * organization. requestDataSchema 61 = EMSDataSet. The response carries
 * requestHandle + statusCode (positive = imported, 0/10 = still processing,
 * negative = failed).
 *
 * NOT VERIFIED (no published Georgia source): where the state-issued "token"
 * goes. The WSDL has no token element; the only free-text slots are
 * `organization` and `additionalInfo`. Default: `additionalInfo`; switch with
 * GEMSIS_WS_TOKEN_FIELD=organization. Also unverified: the `organization`
 * value (default: the agency ID) and the schemaVersion string format.
 */
import {
  buildRetrieveStatusEnvelope,
  buildSubmitDataEnvelope,
  DATA_SCHEMA,
  describeCtaCode,
  parseCtaResponse,
} from "../_shared/nemsis/cta-soap.ts";
import { isTestCompanyRow } from "../_shared/submission-mode-rule.ts";

/** GA test = the GEMSIS test web service Georgia issued. Production is not issued yet. */
export const STATE_ENDPOINTS: Record<string, { prod: string | null; test: string | null }> = {
  GA: { prod: null, test: "https://www.mygemsis.org/elite/organizationgeorgia/Nemsis3ws" },
};

export const GEMSIS_SECRET_NAMES = ["GEMSIS_WS_USERNAME", "GEMSIS_WS_PASSWORD", "GEMSIS_WS_TOKEN"] as const;
export type TokenField = "additionalInfo" | "organization";

export interface GemsisCredentials {
  username: string;
  password: string;
  token: string;
  /** Optional GEMSIS_WS_ORGANIZATION; falls back to the agency ID. */
  organization: string | null;
  tokenField: TokenField;
}

export function readGemsisCredentials(
  get: (name: string) => string | undefined,
): { creds: GemsisCredentials | null; missing: string[] } {
  const missing = GEMSIS_SECRET_NAMES.filter((n) => !(get(n) ?? "").trim());
  if (missing.length) return { creds: null, missing: [...missing] };
  const field = (get("GEMSIS_WS_TOKEN_FIELD") ?? "").trim().toLowerCase();
  return {
    missing: [],
    creds: {
      username: get("GEMSIS_WS_USERNAME")!.trim(),
      password: get("GEMSIS_WS_PASSWORD")!,
      token: get("GEMSIS_WS_TOKEN")!.trim(),
      organization: (get("GEMSIS_WS_ORGANIZATION") ?? "").trim() || null,
      tokenField: field === "organization" ? "organization" : "additionalInfo",
    },
  };
}

function soapIdentity(c: GemsisCredentials, agencyId: string) {
  return {
    username: c.username,
    password: c.password,
    organization: c.tokenField === "organization" ? c.token : (c.organization ?? agencyId),
  };
}

/** EMS-only: anything whose root is not EMSDataSet (e.g. DEMDataSet) is refused. */
export function inspectPayload(xml: string): { ok: true; schemaVersion: string } | { ok: false; reason: string } {
  const root = xml.replace(/^\uFEFF?\s*(<\?xml[^?]*\?>)?\s*(<!--[\s\S]*?-->\s*)*/, "").match(/^<(?:[\w-]+:)?([\w-]+)/)?.[1];
  if (root !== "EMSDataSet") return { ok: false, reason: `Only EMSDataSet is sent to the state; found ${root ?? "no root element"}.` };
  const v = xml.slice(0, 4000).match(/nemsis_v3\/(3\.\d+\.\d+)\./)?.[1];
  if (!v) return { ok: false, reason: "The record does not declare its NEMSIS version (xsi:schemaLocation)." };
  return { ok: true, schemaVersion: v };
}

export function buildGemsisSubmitEnvelope(
  c: GemsisCredentials, agencyId: string, payloadXml: string, schemaVersion: string,
): string {
  return buildSubmitDataEnvelope(
    soapIdentity(c, agencyId), payloadXml, DATA_SCHEMA.EMS, schemaVersion,
    c.tokenField === "additionalInfo" ? c.token : "",
  );
}

export function buildGemsisStatusEnvelope(c: GemsisCredentials, agencyId: string, requestHandle: string): string {
  const env = buildRetrieveStatusEnvelope(soapIdentity(c, agencyId), requestHandle);
  return c.tokenField === "additionalInfo"
    ? env.replace("<ws:additionalInfo></ws:additionalInfo>", `<ws:additionalInfo>${escapeXml(c.token)}</ws:additionalInfo>`)
    : env;
}

function escapeXml(v: string): string {
  return v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

/** Strips every credential value from text before it is stored or returned. */
export function scrubCredentials(text: string, c: GemsisCredentials): string {
  let out = text;
  for (const secret of [c.password, c.token]) {
    if (!secret) continue;
    out = out.split(secret).join("********").split(escapeXml(secret)).join("********");
  }
  return out;
}

export type SubmissionStatus = "accepted" | "rejected" | "error" | "submitting";
export interface GemsisOutcome {
  status: SubmissionStatus;
  statusCode: number | null;
  requestHandle: string | null;
  /** Null when imported cleanly. Never contains patient values. */
  message: string | null;
}

/**
 * Reads the NEMSIS web-service response (statusCode per the WSDL):
 *   1..6 imported (2–6 = imported with findings)  → accepted
 *   0, 10 still processing                        → submitting (ask again later)
 *   -11..-16, -30 the record itself was refused   → rejected
 *   -1..-5 login/parameters, -20..-22 server, SOAP fault, no code → error
 */
export function classifyGemsisResponse(httpOk: boolean, xml: string): GemsisOutcome {
  const p = parseCtaResponse(xml);
  const base = { statusCode: p.statusCode, requestHandle: p.requestHandle };
  const label = describeCtaCode(p.statusCode).replace(/^CTA\b/, "GEMSIS");
  const detail = p.reportSummary ? ` (${p.reportSummary})` : "";
  if (p.statusCode === null) {
    return {
      ...base, status: "error",
      message: p.fault ? `SOAP fault: ${p.fault}` : `GEMSIS returned no status code${httpOk ? "" : " (HTTP error)"}.`,
    };
  }
  const code = p.statusCode;
  if (code === 0 || code === 10) return { ...base, status: "submitting", message: code === 10 ? "Passed validation; still processing" : label };
  if (code > 0) return { ...base, status: "accepted", message: code === 1 ? null : `${label}${detail}` };
  if ((code <= -11 && code >= -16) || code === -30) return { ...base, status: "rejected", message: `${label}${detail}` };
  return { ...base, status: "error", message: `${label} [${code}]` };
}

/**
 * Why a record may NOT leave for the state. The test site only ever receives
 * records from a test company that holds a state-issued agency ID, so a real
 * tenant's patient record can never reach Georgia's test environment.
 */
export function transmitBlockReason(
  company: { is_sandbox?: boolean | null; creator_test_tenant?: boolean | null; state_ems_agency_number?: string | null },
  state: string,
  testMode: boolean,
): string | null {
  const endpoint = testMode ? STATE_ENDPOINTS[state]?.test : STATE_ENDPOINTS[state]?.prod;
  if (!endpoint) return `No ${state} ${testMode ? "test" : "production"} endpoint configured yet — queued for later.`;
  if (testMode && !isTestCompanyRow(company)) return "Only a test company sends to the state's test site — queued, nothing transmitted.";
  if (!(company.state_ems_agency_number ?? "").trim()) return "No state-issued EMS agency ID on this company — queued, nothing transmitted.";
  return null;
}
