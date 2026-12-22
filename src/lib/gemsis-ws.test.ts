import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  buildGemsisStatusEnvelope,
  buildGemsisSubmitEnvelope,
  classifyGemsisResponse,
  GEMSIS_SECRET_NAMES,
  inspectPayload,
  readGemsisCredentials,
  scrubCredentials,
  STATE_ENDPOINTS,
  transmitBlockReason,
} from "../../supabase/functions/submit-gemsis-pcr/gemsis-ws.ts";
import { parseGaStateDataset } from "./nemsis/ga/state-dataset";
import { GA_TEST_CASES } from "./nemsis/ga/test-cases/cases";
import { buildGaTestCase } from "./nemsis/ga/test-cases/resolve";

const env = (o: Record<string, string>) => (n: string) => o[n];
const SECRETS = { GEMSIS_WS_USERNAME: "user-x", GEMSIS_WS_PASSWORD: "p&ss<word>", GEMSIS_WS_TOKEN: "tok-123" };
const creds = readGemsisCredentials(env(SECRETS)).creds!;
const EMS = `<?xml version="1.0" encoding="UTF-8"?><EMSDataSet xmlns="http://www.nemsis.org" xsi:schemaLocation="http://www.nemsis.org https://nemsis.org/media/nemsis_v3/3.5.0.251001CP6/XSDs/NEMSIS_XSDs/EMSDataSet_v3.xsd"><Header/></EMSDataSet>`;
const resp = (code: number | string, extra = "") =>
  `<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><SubmitDataResponse xmlns="http://ws.nemsis.org/"><requestType>SubmitData</requestType><requestHandle>H-42</requestHandle><statusCode>${code}</statusCode>${extra}</SubmitDataResponse></soap:Body></soap:Envelope>`;
const testCo = { is_sandbox: true, state_ems_agency_number: "POD001" };

describe("GEMSIS web service — endpoint and credentials", () => {
  it("has the Georgia test endpoint and no production endpoint", () => {
    expect(STATE_ENDPOINTS.GA.test).toBe("https://www.mygemsis.org/elite/organizationgeorgia/Nemsis3ws");
    expect(STATE_ENDPOINTS.GA.prod).toBeNull();
  });

  it("reports exactly which secrets are missing", () => {
    expect(GEMSIS_SECRET_NAMES).toEqual(["GEMSIS_WS_USERNAME", "GEMSIS_WS_PASSWORD", "GEMSIS_WS_TOKEN"]);
    const r = readGemsisCredentials(env({ GEMSIS_WS_USERNAME: "u", GEMSIS_WS_TOKEN: " " }));
    expect(r.creds).toBeNull();
    expect(r.missing).toEqual(["GEMSIS_WS_PASSWORD", "GEMSIS_WS_TOKEN"]);
  });

  it("holds no credential values in the function source", () => {
    for (const f of ["index.ts", "gemsis-ws.ts"]) {
      const src = readFileSync(`supabase/functions/submit-gemsis-pcr/${f}`, "utf8");
      expect(src).not.toMatch(/(username|password|token)\s*[:=]\s*["'`][^"'`$]/i);
    }
  });
});

describe("GEMSIS web service — request", () => {
  it("puts username, password and organization in the SOAP body, token in additionalInfo by default", () => {
    const xml = buildGemsisSubmitEnvelope(creds, "POD001", EMS, "3.5.0");
    expect(xml).toContain("<ws:SubmitDataRequest><ws:username>user-x</ws:username><ws:password>p&amp;ss&lt;word&gt;</ws:password><ws:organization>POD001</ws:organization><ws:requestType>SubmitData</ws:requestType>");
    expect(xml).toContain("<ws:requestDataSchema>61</ws:requestDataSchema><ws:schemaVersion>3.5.0</ws:schemaVersion><ws:additionalInfo>tok-123</ws:additionalInfo>");
    expect(xml).toContain("<ws:payloadOfXmlElement><EMSDataSet ");
    expect(xml.match(/<\?xml/g)).toHaveLength(1);
  });

  it("can carry the token in organization instead, and an explicit organization wins otherwise", () => {
    const asOrg = readGemsisCredentials(env({ ...SECRETS, GEMSIS_WS_TOKEN_FIELD: "organization" })).creds!;
    const a = buildGemsisSubmitEnvelope(asOrg, "POD001", EMS, "3.5.0");
    expect(a).toContain("<ws:organization>tok-123</ws:organization>");
    expect(a).toContain("<ws:additionalInfo></ws:additionalInfo>");
    const withOrg = readGemsisCredentials(env({ ...SECRETS, GEMSIS_WS_ORGANIZATION: "organizationgeorgia" })).creds!;
    expect(buildGemsisSubmitEnvelope(withOrg, "POD001", EMS, "3.5.0")).toContain("<ws:organization>organizationgeorgia</ws:organization>");
  });

  it("sends the same identity on a status lookup", () => {
    const xml = buildGemsisStatusEnvelope(creds, "POD001", "H-42");
    expect(xml).toContain("<ws:requestHandle>H-42</ws:requestHandle>");
    expect(xml).toContain("<ws:additionalInfo>tok-123</ws:additionalInfo>");
    expect(xml).toContain("<ws:organization>POD001</ws:organization>");
  });

  it("is EMS-only: a DEMDataSet is refused, and the version comes from the record", () => {
    expect(inspectPayload(EMS)).toEqual({ ok: true, schemaVersion: "3.5.0" });
    expect(inspectPayload(EMS.replace("3.5.0.251001CP6", "3.5.1.251001CP2"))).toEqual({ ok: true, schemaVersion: "3.5.1" });
    const dem = inspectPayload(EMS.split("EMSDataSet").join("DEMDataSet"));
    expect(dem.ok).toBe(false);
    expect(inspectPayload("<EMSDataSet/>").ok).toBe(false);
  });

  it("removes password and token from anything stored or returned", () => {
    const leaked = `x ${creds.password} y p&amp;ss&lt;word&gt; z tok-123`;
    const out = scrubCredentials(leaked, creds);
    expect(out).not.toContain("tok-123");
    expect(out).not.toContain("ss<word");
    expect(out).not.toContain("ss&lt;word");
  });
});

describe("GEMSIS web service — response", () => {
  it.each([
    [1, "accepted"], [2, "accepted"], [3, "accepted"], [6, "accepted"],
    [0, "submitting"], [10, "submitting"],
    [-11, "rejected"], [-12, "rejected"], [-13, "rejected"], [-14, "rejected"], [-16, "rejected"], [-30, "rejected"],
    [-1, "error"], [-3, "error"], [-4, "error"], [-20, "error"],
  ])("status code %i → %s", (code, status) => {
    const o = classifyGemsisResponse(true, resp(code));
    expect(o.status).toBe(status);
    expect(o.statusCode).toBe(code);
    expect(o.requestHandle).toBe("H-42");
  });

  it("a clean import has no message; findings and failures are described", () => {
    expect(classifyGemsisResponse(true, resp(1)).message).toBeNull();
    expect(classifyGemsisResponse(true, resp(3)).message).toMatch(/WARNING/);
    expect(classifyGemsisResponse(true, resp(-1)).message).toMatch(/Invalid username and\/or password/);
  });

  it("never treats a fault, an HTML page or an empty body as accepted", () => {
    const fault = classifyGemsisResponse(false, `<s:Envelope><s:Body><s:Fault><faultcode>s:Client</faultcode><faultstring>Bad request</faultstring></s:Fault></s:Body></s:Envelope>`);
    expect(fault).toMatchObject({ status: "error", message: "SOAP fault: Bad request" });
    expect(classifyGemsisResponse(true, "<html>Nemsis3WS Service</html>").status).toBe("error");
    expect(classifyGemsisResponse(true, "").status).toBe("error");
    expect(classifyGemsisResponse(true, resp("OK")).status).toBe("error");
  });
});

describe("GEMSIS web service — who may transmit", () => {
  it("only a test company with a state agency ID reaches the test site", () => {
    expect(transmitBlockReason(testCo, "GA", true)).toBeNull();
    expect(transmitBlockReason({ creator_test_tenant: true, state_ems_agency_number: "POD001" }, "GA", true)).toBeNull();
    expect(transmitBlockReason({ is_sandbox: false, state_ems_agency_number: "POD001" }, "GA", true)).toMatch(/test company/);
    expect(transmitBlockReason({ is_sandbox: true, state_ems_agency_number: " " }, "GA", true)).toMatch(/agency ID/);
  });

  it("nothing goes to production or to a state with no endpoint", () => {
    expect(transmitBlockReason(testCo, "GA", false)).toMatch(/production endpoint/);
    expect(transmitBlockReason(testCo, "FL", true)).toMatch(/endpoint/);
  });
});

describe("Agency ID POD001 in the Georgia record", () => {
  it("emits POD001 in dAgency.01, dAgency.02 and eResponse.01", () => {
    const ds = parseGaStateDataset(readFileSync("src/lib/nemsis/states/ga/GA_StateDataSet.xml", "utf8"));
    const built = buildGaTestCase(GA_TEST_CASES[0], {
      customConfiguration: ds.customConfiguration,
      agency: { state_unique_id: "POD001", agency_number: "POD001" },
      software: { creator: "PodDispatch", name: "PodDispatch", version: "1.0" },
    });
    expect(built.xml).toContain("<dAgency.01>POD001</dAgency.01><dAgency.02>POD001</dAgency.02>");
    expect(built.xml).toContain("<eResponse.01>POD001</eResponse.01>");
    expect(inspectPayload(built.xml)).toEqual({ ok: true, schemaVersion: "3.5.0" });
  });

  it("the live paths source all three from the company's state agency number", () => {
    const ga = readFileSync("supabase/functions/ga-pcr/index.ts", "utf8");
    expect(ga).toContain("agencyNumber:company.state_ems_agency_number,stateUniqueId:company.state_ems_agency_number");
    const legacy = readFileSync("supabase/functions/submit-gemsis-pcr/index.ts", "utf8");
    expect(legacy).toContain("state_ems_agency_number: company.state_ems_agency_number");
    expect(legacy).toContain("company_id: company.state_ems_agency_number?.trim() || trip.company_id");
  });
});
