import { describe, it, expect } from "vitest";
import {
  buildPayerImportPlan, chunk, detectPayerListColumns, distinctTransactionTypes,
  looksLikeProfessionalClaims, parseDelimited, parseEnrollmentFlag,
} from "./payer-list-import";

// Synthetic list: made-up payers and IDs.
const CSV = [
  "Payer Name,Payer ID,Transaction Type,Enrollment Required",
  '"Sample Plan, East",00123,Professional Claims (837P),Yes',
  "Sample Plan West,sYn9,Professional Claims (837P),No",
  "Sample Plan West,SYN9,Professional Claims (837P),Yes",
  "Sample Plan West,SYN9,Institutional Claims (837I),No",
  "Sample Remit Only,SYN5,Remittance (835),Yes",
  ",SYN6,Professional Claims (837P),No",
  "Sample Odd Flag,SYN7,Professional Claims (837P),maybe",
  "",
].join("\r\n");

describe("Office Ally payer-list import", () => {
  const table = parseDelimited(CSV);
  const mapping = detectPayerListColumns(table[0]);
  const data = table.slice(1);

  it("parses quoted commas, CRLF and blank lines", () => {
    expect(table).toHaveLength(8);
    expect(table[1][0]).toBe("Sample Plan, East");
    expect(parseDelimited('a\tb\n"x ""q"""\t2')).toEqual([["a", "b"], ['x "q"', "2"]]);
  });

  it("finds the four columns from the header", () => {
    expect(mapping).toEqual({ name: 0, payerId: 1, transactionType: 2, enrollment: 3 });
    expect(detectPayerListColumns(["ID", "Name"])).toMatchObject({ payerId: 0, name: 1, transactionType: -1, enrollment: -1 });
  });

  it("preselects only professional-claim transaction types", () => {
    const types = distinctTransactionTypes(data, mapping);
    expect(types.filter(looksLikeProfessionalClaims)).toEqual(["Professional Claims (837P)"]);
  });

  it("keeps the payer ID exactly as listed, merges repeats and reports what it left out", () => {
    const plan = buildPayerImportPlan(data, mapping, ["Professional Claims (837P)"]);
    expect(plan.rows).toEqual([
      { payer_name: "Sample Plan, East", oa_payer_id: "00123", enrollment_required: true },
      // First spelling of the ID is kept as listed; enrollment-required wins on a repeat.
      { payer_name: "Sample Plan West", oa_payer_id: "sYn9", enrollment_required: true },
    ]);
    expect(plan).toMatchObject({ skippedOtherType: 2, duplicates: 1, skippedIncomplete: 1, skippedUnknownEnrollment: 1 });
  });

  it("never guesses an unrecognised enrollment value", () => {
    expect(parseEnrollmentFlag("Yes")).toBe(true);
    expect(parseEnrollmentFlag(" n ")).toBe(false);
    expect(parseEnrollmentFlag("")).toBe(false);
    expect(parseEnrollmentFlag("maybe")).toBeNull();
  });

  it("batches rows for loading", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
  });
});
