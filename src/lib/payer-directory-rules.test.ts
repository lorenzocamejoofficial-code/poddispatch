import { describe, it, expect } from "vitest";
import {
  CLAIM_FILING_INDICATORS, PAYER_DIRECTORY_PATH, describePayerBlock, isPayerReadyToBill,
  isValidFilingIndicator, payerMissingFields,
} from "./payer-directory-rules";
import { generateEDI837P } from "./edi-837p-generator";
import { fixtureClaim } from "./claim-parity.test";
import { evaluateClaimReadiness } from "./claim-readiness";
import { goldenProvider, goldenSubmitter } from "./__fixtures__/complete-claims-837p";


describe("payer catalog entry: ready to bill", () => {
  it("needs BOTH an Office Ally payer ID and a filing indicator", () => {
    expect(isPayerReadyToBill({ oa_payer_id: "SYNTH1", claim_filing_indicator: "MB" })).toBe(true);
    expect(isPayerReadyToBill({ oa_payer_id: "SYNTH1", claim_filing_indicator: null })).toBe(false);
    expect(isPayerReadyToBill({ oa_payer_id: "  ", claim_filing_indicator: "MB" })).toBe(false);
    expect(isPayerReadyToBill(null)).toBe(false);
    expect(payerMissingFields({})).toEqual(["Office Ally payer ID", "claim filing indicator"]);
  });

  it("rejects filing indicators outside the fixed X12 list", () => {
    expect(isValidFilingIndicator("MB")).toBe(true);
    expect(isValidFilingIndicator("MC")).toBe(true);
    expect(isValidFilingIndicator("CI")).toBe(true);
    expect(isValidFilingIndicator("medicare")).toBe(false);
    expect(isValidFilingIndicator("mb")).toBe(false);
    expect(isValidFilingIndicator("")).toBe(false);
  });

  it("offers only codes the 837P generator accepts", () => {
    for (const { code } of CLAIM_FILING_INDICATORS) {
      expect(() => generateEDI837P(
        [fixtureClaim({ claim_filing_indicator: code })],
        new Map([["co-1", goldenProvider]]), goldenSubmitter,
      )).not.toThrow();
    }
  });
});

describe("readiness hold for a failed payer lookup", () => {
  it("a plan the patient chart must supply links to the chart", () => {
    const issues = evaluateClaimReadiness({
      claim: fixtureClaim({ payer_name: "private", payer_type: "commercial" }),
      payerResolution: { ok: false, reason: "plan_required", detail: describePayerBlock("plan_required", { payerType: "commercial" }) },
    });
    const block = issues.find((i) => i.field === "payer_name")!;
    expect(block.severity).toBe("block");
    expect(block.message).toMatch(/Commercial insurance plan on the patient chart/);
    expect(block.fixLabel).toBe("Fix in patient chart");
    expect(block.fixPath).not.toBe(PAYER_DIRECTORY_PATH);
  });

  it("a payer PodDispatch has to add links to the Payer Directory tab, with no setup request", () => {
    const issues = evaluateClaimReadiness({
      claim: fixtureClaim({ payer_name: "Sample Unlisted Plan", payer_type: "commercial" }),
      payerResolution: { ok: false, reason: "no_directory_match" },
    });
    const block = issues.find((i) => i.field === "payer_name")!;
    expect(block.message).toMatch(/^Sample Unlisted Plan isn't set up for electronic billing yet/);
    expect(block.fixPath).toBe(PAYER_DIRECTORY_PATH);
    expect(PAYER_DIRECTORY_PATH).toBe("/billing?tab=payer-directory");
  });
});
