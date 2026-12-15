import { describe, it, expect } from "vitest";
import { evaluatePcsDocument, pcsDocumentDatesFor, PCS_DOCUMENT_REQUIRED_FROM } from "./pcs-document";
import { evaluateClaimReadiness } from "./claim-readiness";

const NEW = `${PCS_DOCUMENT_REQUIRED_FROM}T12:00:00Z`;
const OLD = "2026-11-01T12:00:00Z";

describe("evaluatePcsDocument", () => {
  it("blocks a new claim with no signed PCS document", () => {
    const r = evaluatePcsDocument({ uploadDates: [], claimCreatedAt: NEW });
    expect(r.status).toBe("missing");
    expect(r.severity).toBe("block");
  });

  it("only flags a claim created before the rule", () => {
    const r = evaluatePcsDocument({ uploadDates: [], claimCreatedAt: OLD });
    expect(r.status).toBe("missing");
    expect(r.severity).toBe("warn");
    expect(r.message).toMatch(/PCS document missing/);
  });

  it("only flags a simulated claim, even a new one", () => {
    expect(evaluatePcsDocument({ uploadDates: [], claimCreatedAt: NEW, isSimulated: true }).severity).toBe("warn");
  });

  it("passes when a document was uploaded on or after the signature date", () => {
    const r = evaluatePcsDocument({ uploadDates: ["2026-12-10"], referenceSignedDate: "2026-12-10", claimCreatedAt: NEW });
    expect(r.status).toBe("attached");
    expect(r.severity).toBeNull();
  });

  it("does not accept an old upload for a renewed PCS", () => {
    const r = evaluatePcsDocument({ uploadDates: ["2026-10-01"], referenceSignedDate: "2026-12-01", claimCreatedAt: NEW });
    expect(r.status).toBe("stale");
    expect(r.severity).toBe("block");
  });

  it("does not read a failed lookup as attached", () => {
    const r = evaluatePcsDocument({ uploadDates: null, claimCreatedAt: NEW });
    expect(r.status).toBe("unverified");
    expect(r.severity).toBe("block");
  });

  it("collects patient and trip documents; a failed index stays null", () => {
    const idx = new Map([["p1", ["2026-12-01"]], ["t1", ["2026-12-05"]]]);
    expect(pcsDocumentDatesFor(idx, "p1", "t1")).toEqual(["2026-12-01", "2026-12-05"]);
    expect(pcsDocumentDatesFor(idx, "p2", null)).toEqual([]);
    expect(pcsDocumentDatesFor(null, "p1", "t1")).toBeNull();
  });
});

describe("claim readiness: signed PCS document", () => {
  const base = (over: any = {}) => ({
    claim: {
      id: "c1", payer_type: "medicare", payer_class: "medicare", transport_kind: "dialysis", trip_type: "dialysis",
      hcpcs_codes: ["A0428"], run_date: "2026-12-20", pcs_certification_date: "2026-12-10", pcs_on_file: true,
      created_at: NEW, ...over.claim,
    },
    patient: { pcs_on_file: true, pcs_signed_date: "2026-12-10" },
    ...("pcsDocument" in over ? { pcsDocument: over.pcsDocument } : {}),
  }) as any;
  const docIssues = (inputs: any) => evaluateClaimReadiness(inputs).filter((i) => i.field === "pcs_document");

  it("blocks a new Medicare dialysis claim without the document", () => {
    const issues = docIssues(base({ pcsDocument: { uploadDates: [] } }));
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe("block");
  });

  it("flags, without blocking, an existing claim without the document", () => {
    const issues = docIssues(base({ claim: { created_at: OLD }, pcsDocument: { uploadDates: [] } }));
    expect(issues).toHaveLength(1);
    expect(issues[0].severity).toBe("warn");
  });

  it("raises nothing once the signed PCS is attached", () => {
    expect(docIssues(base({ pcsDocument: { uploadDates: ["2026-12-11"] } }))).toHaveLength(0);
  });

  it("raises nothing for a claim that needs no PCS", () => {
    const inputs = base({ claim: { payer_type: "self_pay", payer_class: "self_pay", pcs_on_file: false }, pcsDocument: { uploadDates: [] } });
    inputs.patient = { pcs_on_file: false };
    expect(docIssues(inputs)).toHaveLength(0);
  });

  it("keeps the 60-day currency block", () => {
    const issues = evaluateClaimReadiness(base({ claim: { run_date: "2027-03-01" }, pcsDocument: { uploadDates: ["2026-12-11"] } }));
    expect(issues.some((i) => i.field === "pcs_certification_date" && i.severity === "block")).toBe(true);
  });
});
