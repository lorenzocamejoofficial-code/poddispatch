import { describe, it, expect } from "vitest";
import {
  CLAIM_FILING_INDICATORS, PAYER_DIRECTORY_PATH, describePayerBlock, isPayerReadyToBill,
  isValidFilingIndicator, payerMissingFields, payerSetupSummary,
} from "./payer-directory-rules";
import { generateEDI837P } from "./edi-837p-generator";
import { fixtureClaim } from "./claim-parity.test";
import { evaluateClaimReadiness } from "./claim-readiness";
import { goldenProvider, goldenSubmitter } from "./__fixtures__/complete-claims-837p";

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

describe("payer directory: ready to bill", () => {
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

describe("payer block messages are readable and actionable", () => {
  it("names the payer to add, from the payer type when the name is blank", () => {
    const msg = describePayerBlock("no_directory_match", { payerName: "", payerType: "medicare" });
    expect(msg).toMatch(/^Add Medicare to your payer directory/);
  });

  it("names the missing field on an existing entry", () => {
    expect(describePayerBlock("directory_row_missing_oa_payer_id", { directoryName: "Synthetic Payer" }))
      .toContain('"Synthetic Payer" is missing its Office Ally payer ID');
    expect(describePayerBlock("missing_claim_filing_indicator", { directoryName: "Synthetic Payer" }))
      .toContain('"Synthetic Payer" is missing its claim filing indicator');
  });

  it("explains an ambiguous payer type", () => {
    expect(describePayerBlock("ambiguous_payer_type", { payerType: "commercial" }))
      .toMatch(/more than one Commercial payer/);
  });

  it("never shows a company id, a table name or a raw reason code", () => {
    const reasons = ["no_directory_match", "directory_row_missing_oa_payer_id", "missing_claim_filing_indicator", "ambiguous_payer_type", "missing_inputs"] as const;
    for (const r of reasons) {
      const msg = describePayerBlock(r, { payerName: "", payerType: "medicare", directoryName: "Synthetic Payer" });
      expect(msg).not.toMatch(UUID);
      expect(msg).not.toMatch(/payer_directory|oa_payer_id|claim_filing_indicator|company=|no_directory_match/);
    }
  });

  it("the readiness block uses the readable text and links to the real Payer Directory tab", () => {
    const issues = evaluateClaimReadiness({
      claim: fixtureClaim({ payer_name: "", payer_type: "medicare" }),
      payerResolution: { ok: false, reason: "no_directory_match" },
    });
    const block = issues.find((i) => i.field === "payer_name")!;
    expect(block.severity).toBe("block");
    expect(block.message).toMatch(/^Add Medicare to your payer directory/);
    expect(block.fixPath).toBe(PAYER_DIRECTORY_PATH);
    expect(PAYER_DIRECTORY_PATH).toBe("/billing?tab=payer-directory");
  });
});

describe("payer setup guidance", () => {
  it("prompts a new company with an empty directory", () => {
    const s = payerSetupSummary([]);
    expect(s.status).toBe("empty");
    expect(s.title).toMatch(/Set up your payers before your first claim/);
  });
  it("lists entries that are not ready", () => {
    const s = payerSetupSummary([
      { payer_name: "Synthetic A", oa_payer_id: "SYNTH1", claim_filing_indicator: "MB" },
      { payer_name: "Synthetic B", oa_payer_id: null, claim_filing_indicator: null },
    ]);
    expect(s.status).toBe("incomplete");
    expect(s.body).toContain("Synthetic B");
    expect(s.body).not.toContain("Synthetic A");
  });
  it("is silent when every entry is ready", () => {
    expect(payerSetupSummary([{ payer_name: "Synthetic A", oa_payer_id: "SYNTH1", claim_filing_indicator: "MB" }]).status).toBe("ready");
  });
});
