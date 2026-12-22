import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  processInboxRemittance,
  receiveInboxRemittance,
  type InboxCompany,
  type InboxCandidateClaim,
  type InboxQuarantineRow,
  type InboxRemittanceFileRow,
  type RemittanceInboxFileStore,
} from "./remittance-inbox";
import { routeTransaction, split835Transactions } from "./remittance-routing";
import type { ClaimPaymentRow } from "./remittance-post";

const ROOT = path.resolve(__dirname, "../..");
const TWO_PAYEES = readFileSync(path.join(ROOT, "tests/fixtures/835/two-payees.835"), "utf8");
const sha = async (s: string) => createHash("sha256").update(s).digest("hex");

const A = "aaaaaaaa-0000-4000-8000-000000000001";
const B = "bbbbbbbb-0000-4000-8000-000000000002";
const C = "cccccccc-0000-4000-8000-000000000003";
const CLAIM_A = "aaaa1111-1111-4111-8111-111111111111";
const CLAIM_B = "bbbb2222-2222-4222-8222-222222222222";

type Claim = InboxCandidateClaim & { company_id: string };

/** In-memory stand-in for the database, with the same unique rules. */
function makeStore(companies: InboxCompany[], claims: Claim[]) {
  const inbox: { id: string; filename: string; sha: string; raw: string; done: boolean; outcome?: any }[] = [];
  const files: (InboxRemittanceFileRow & { id: string; patch?: any })[] = [];
  const payments: ClaimPaymentRow[] = [];
  const quarantine: InboxQuarantineRow[] = [];
  const candidateCalls: string[] = [];
  const plb: { remittance_file_id: string }[] = [];
  const hooks: { beforePayment?: (alreadySaved: number) => Promise<void> | void } = {};
  const store: RemittanceInboxFileStore = {
    async registerFile(f) {
      const byName = inbox.find((r) => r.filename === f.filename);
      const hit = byName ?? inbox.find((r) => r.sha === f.content_sha256);
      if (hit) return { id: hit.id, duplicate: byName ? "filename" : "content", unfinished: !hit.done, content: hit.raw };
      const row = { id: `inbox-${inbox.length + 1}`, filename: f.filename, sha: f.content_sha256, raw: f.raw_content, done: false };
      inbox.push(row);
      return { id: row.id, duplicate: null, unfinished: true, content: f.raw_content };
    },
    async finishFile(id, outcome) {
      const row = inbox.find((r) => r.id === id)!;
      row.done = true;
      row.outcome = outcome;
    },
    async companies() { return companies; },
    async claimsByIdPrefix(prefixes) {
      return claims
        .filter((c) => prefixes.includes(c.id.slice(0, 8)))
        .map((c) => ({ claim_id: c.id, company_id: c.company_id }));
    },
    async candidateClaims(companyId) {
      candidateCalls.push(companyId);
      return claims.filter((c) => c.company_id === companyId);
    },
    async secondaryPayer() { return null; },
    async transactionProgress(inboxId, index) {
      const f = files.find((x) => x.inbound_file_id === inboxId && x.inbound_transaction_index === index);
      const paid = f ? payments.filter((p) => p.remittance_file_id === f.id) : [];
      return {
        file: f ? { id: f.id, company_id: f.company_id, status: f.patch?.status ?? f.status } : null,
        payment_count: paid.length,
        payment_total: paid.reduce((t, p) => t + p.amount, 0),
        quarantine_count: quarantine.filter((q) => q.inbound_file_id === inboxId && q.inbound_transaction_index === index).length,
        plb_count: f ? plb.filter((x) => x.remittance_file_id === f.id).length : 0,
      };
    },
    async insertRemittanceFile(row) {
      const id = `file-${files.length + 1}`;
      files.push({ ...row, id });
      return id;
    },
    async updateRemittanceFile(id, patch) { files.find((f) => f.id === id)!.patch = patch; },
    async insertPayment(row) {
      if (hooks.beforePayment) await hooks.beforePayment(payments.length);
      payments.push(row);
      return true;
    },
    async insertPlb(rows) { plb.push(...rows); },
    async insertQuarantine(rows) { quarantine.push(...rows); },
    async auditPrCap() {},
  };
  return { store, inbox, files, payments, quarantine, candidateCalls, plb, hooks };
}

const alpha: InboxCompany = { id: A, npi_number: "1111111112", ein_number: "58-1111111", is_test: false };
const bravo: InboxCompany = { id: B, npi_number: null, ein_number: "582222222", is_test: false };
const claimA: Claim = { id: CLAIM_A, company_id: A, member_id: "1EG4TE5MK73", run_date: "2026-01-10", total_charge: 450, payer_type: "medicare" };
const claimB: Claim = { id: CLAIM_B, company_id: B, member_id: "111222333444", run_date: "2026-01-11", total_charge: 300, payer_type: "medicaid" };

/** A one-payment 835 with a chosen payee and claim control number. */
function single835(opts: { payee: string; clp01: string; paid?: string }) {
  const paid = opts.paid ?? "100.00";
  return [
    "ISA*00*          *00*          *ZZ*330897513      *ZZ*421876202      *260115*1200*^*00501*000000201*0*P*:",
    "GS*HP*330897513*421876202*20260115*1200*201*X*005010X221A1",
    "ST*835*0001",
    `BPR*I*${paid}*C*ACH*CCP*01*999999999*DA*123*1512345678**01*999988880*DA*98765*20260115`,
    "TRN*1*EFT0201*1512345678",
    "N1*PR*SYNTHETIC PAYER",
    opts.payee,
    "LX*1",
    `CLP*${opts.clp01}*1*400.00*${paid}*0.00*MB*PAYERCTL0201*41*1`,
    "NM1*QC*1*TESTPATIENT*SHARED****MI*NOMATCH00001",
    "DTM*232*20260112",
    "CAS*CO*45*300.00",
    "SE*10*0001",
    "GE*1*201",
    "IEA*1*000000201",
  ].join("~") + "~";
}

describe("single-inbox 835 routing", () => {
  it("routes each payment to its own company: NPI first, Tax ID when the payee has no NPI", async () => {
    const { store, files, payments, quarantine } = makeStore([alpha, bravo], [claimA, claimB]);
    const result = await processInboxRemittance(store, { id: "inbox-x", filename: "ERA_1.835", content: TWO_PAYEES });

    expect(result).toMatchObject({ transaction_count: 2, routed_count: 2, posted_claims: 2, quarantined_claims: 0 });
    expect(result.transactions.map((t) => [t.company_id, t.matched_by])).toEqual([
      [A, "payee_npi"],
      [B, "payee_tax_id"],
    ]);
    expect(payments.map((p) => [p.company_id, p.claim_record_id, p.amount])).toEqual([
      [A, CLAIM_A, 150],
      [B, CLAIM_B, 80],
    ]);
    expect(files.map((f) => f.patch.status)).toEqual(["imported", "imported"]);
    expect(files.every((f) => f.patch.reconciled)).toBe(true);
    expect(quarantine).toHaveLength(0);
  });

  it("never gives a company another company's slice of the file", async () => {
    const { store, files, payments, candidateCalls } = makeStore([alpha, bravo], [claimA, claimB]);
    await processInboxRemittance(store, { id: "inbox-x", filename: "ERA_1.835", content: TWO_PAYEES });

    const fileA = files.find((f) => f.company_id === A)!;
    const fileB = files.find((f) => f.company_id === B)!;
    // Each company's stored file holds only its own payment.
    expect(fileA.file_content).toContain("260110-aaaa1111");
    expect(fileA.file_content).not.toContain("bbbb2222");
    expect(fileA.file_content).not.toContain("BRAVO");
    expect(fileA.file_content).not.toContain("582222222");
    expect(fileB.file_content).toContain("260111-bbbb2222");
    expect(fileB.file_content).not.toContain("aaaa1111");
    expect(fileB.file_content).not.toContain("ALPHA");
    expect(fileB.file_content).not.toContain("1111111112");
    expect(fileA.file_content).not.toBe(TWO_PAYEES);
    // Each slice still parses as a complete single-payment 835.
    expect(split835Transactions(fileA.file_content)).toHaveLength(1);
    expect(fileA.bpr_total_paid).toBe(150);
    expect(fileB.bpr_total_paid).toBe(80);
    // Claims are only ever matched against the routed company's own claims.
    expect(candidateCalls).toEqual([A, B]);
    for (const p of payments) {
      const file = files.find((f) => f.id === p.remittance_file_id)!;
      expect(file.company_id).toBe(p.company_id);
    }
  });

  it("does not post a claim that belongs to a different company than the payee", async () => {
    // The payee NPI is Alpha's, but the control number is a Bravo claim.
    const edi = single835({ payee: "N1*PE*ALPHA*XX*1111111112", clp01: "260111-bbbb2222" });
    const { store, files, payments, quarantine } = makeStore([alpha, bravo], [claimA, claimB]);
    await processInboxRemittance(store, { id: "i", filename: "x.835", content: edi });
    expect(payments).toHaveLength(0);
    expect(files).toHaveLength(1);
    expect(files[0].company_id).toBe(A);
    expect(files[0].patch.status).toBe("quarantined");
    expect(quarantine).toHaveLength(1);
    expect(quarantine[0].importing_company_id).toBe(A);
  });

  it("breaks a shared-NPI tie with our claim control number", async () => {
    const twinA: InboxCompany = { id: A, npi_number: "1234567893", ein_number: null, is_test: true };
    const twinC: InboxCompany = { id: C, npi_number: "1234567893", ein_number: null, is_test: true };
    const edi = single835({ payee: "N1*PE*SHARED*XX*1234567893", clp01: "260112-aaaa1111" });
    const { store, payments, files } = makeStore([twinA, twinC], [{ ...claimA, run_date: "2026-01-12" }]);
    const result = await processInboxRemittance(store, { id: "i", filename: "x.835", content: edi });
    expect(result.transactions[0]).toMatchObject({ company_id: A, matched_by: "control_number" });
    expect(payments).toHaveLength(1);
    expect(payments[0]).toMatchObject({ company_id: A, claim_record_id: CLAIM_A, is_simulated: true });
    expect(files[0].is_simulated).toBe(true);
  });

  it("quarantines an ambiguous payment and files nothing to any company", async () => {
    const twinA: InboxCompany = { id: A, npi_number: "1234567893", is_test: true };
    const twinC: InboxCompany = { id: C, npi_number: "1234567893", is_test: true };
    // Shared NPI and a control number that matches no claim on file.
    const edi = single835({ payee: "N1*PE*SHARED*XX*1234567893", clp01: "260112-dddd4444" });
    const { store, payments, files, quarantine, candidateCalls } = makeStore([twinA, twinC], [claimA]);
    const result = await processInboxRemittance(store, { id: "i", filename: "x.835", content: edi });
    expect(result).toMatchObject({ routed_count: 0, posted_claims: 0, quarantined_claims: 1 });
    expect(files).toHaveLength(0);
    expect(payments).toHaveLength(0);
    expect(candidateCalls).toHaveLength(0);
    expect(quarantine[0]).toMatchObject({
      importing_company_id: null, matched_company_id: null, remittance_file_id: null,
      inbound_file_id: "i", inbound_transaction_index: 0, file_type: "835", status: "pending_review",
    });
    expect(quarantine[0].quarantine_reason).toMatch(/could not be routed/i);
  });

  it("quarantines a control number that exists at two companies", async () => {
    const twinA: InboxCompany = { id: A, npi_number: "1234567893", is_test: true };
    const twinC: InboxCompany = { id: C, npi_number: "1234567893", is_test: true };
    const edi = single835({ payee: "N1*PE*SHARED*XX*1234567893", clp01: "260112-aaaa1111" });
    const twinClaim: Claim = { id: "aaaa1111-9999-4999-8999-999999999999", company_id: C };
    const { store, payments, files, quarantine } = makeStore([twinA, twinC], [claimA, twinClaim]);
    await processInboxRemittance(store, { id: "i", filename: "x.835", content: edi });
    expect(files).toHaveLength(0);
    expect(payments).toHaveLength(0);
    expect(quarantine).toHaveLength(1);
  });

  it("quarantines a payee no company carries", async () => {
    const edi = single835({ payee: "N1*PE*STRANGER*XX*1999999984", clp01: "NOTOURS-1" });
    const { store, payments, files, quarantine } = makeStore([alpha, bravo], [claimA, claimB]);
    await processInboxRemittance(store, { id: "i", filename: "x.835", content: edi });
    expect(files).toHaveLength(0);
    expect(payments).toHaveLength(0);
    expect(quarantine).toHaveLength(1);
    expect(quarantine[0].billing_npi_in_file).toBe("1999999984");
  });

  it("refuses an NPI and Tax ID that point at different companies", () => {
    const [tx] = split835Transactions(
      single835({ payee: "N1*PE*ALPHA*XX*1111111112~REF*TJ*582222222", clp01: "260110-aaaa1111" }),
    );
    expect(routeTransaction(tx.parsed, [alpha, bravo], []).ok).toBe(false);
  });
});

describe("platform-wide de-duplication", () => {
  it("stores and posts a file once, whatever name or line breaks it comes back with", async () => {
    const { store, inbox, files, payments } = makeStore([alpha, bravo], [claimA, claimB]);
    const first = await receiveInboxRemittance(store, { filename: "ERA_1.835", content: TWO_PAYEES }, sha);
    expect(first.status).toBe("processed");

    const sameName = await receiveInboxRemittance(store, { filename: "ERA_1.835", content: TWO_PAYEES }, sha);
    expect(sameName).toMatchObject({ status: "duplicate", duplicate: "filename" });

    const renamed = await receiveInboxRemittance(store, { filename: "ERA_1_copy.835", content: TWO_PAYEES }, sha);
    expect(renamed).toMatchObject({ status: "duplicate", duplicate: "content" });

    const reflowed = TWO_PAYEES.replace(/\n/g, "\r\n") + "\n\n";
    const crlf = await receiveInboxRemittance(store, { filename: "ERA_1_crlf.835", content: reflowed }, sha);
    expect(crlf).toMatchObject({ status: "duplicate", duplicate: "content" });

    expect(inbox).toHaveLength(1);
    expect(files).toHaveLength(2);
    expect(payments).toHaveLength(2);
    expect(inbox[0].outcome).toMatchObject({ transaction_count: 2, routed_count: 2, posted_claims: 2, parse_error: null });
    // The routing notes kept on the inbox row carry no patient data.
    expect(JSON.stringify(inbox[0].outcome.summary)).not.toMatch(/TESTPATIENT|1EG4TE5MK73|aaaa1111/);
  });

  it("finishes an interrupted file without posting anything twice", async () => {
    const { store, inbox, files, payments } = makeStore([alpha, bravo], [claimA, claimB]);
    // First delivery stopped after the first payment was filed.
    const reg = await store.registerFile({ filename: "ERA_2.835", content_sha256: "k", raw_content: TWO_PAYEES });
    const [first] = split835Transactions(TWO_PAYEES);
    await processInboxRemittance(store, { id: reg.id, filename: "ERA_2.835", content: first.content });
    expect(payments).toHaveLength(1);
    expect(inbox[0].done).toBe(false);

    const again = await receiveInboxRemittance(store, { filename: "ERA_2.835", content: TWO_PAYEES }, sha);
    expect(again).toMatchObject({ status: "processed", resumed: true });
    expect(files).toHaveLength(2);
    expect(payments.map((p) => p.company_id)).toEqual([A, B]);
  });

  it("finishes a payment that stopped between two of its claim lines", async () => {
    // One payment, three claim lines: paid, unknown (quarantined), paid — plus a PLB.
    const CLAIM_A2 = "aaaa3333-3333-4333-8333-333333333333";
    const edi = [
      "ISA*00*          *00*          *ZZ*330897513      *ZZ*421876202      *260115*1200*^*00501*000000301*0*P*:",
      "GS*HP*330897513*421876202*20260115*1200*301*X*005010X221A1",
      "ST*835*0001",
      "BPR*I*275.00*C*ACH*CCP*01*999999999*DA*123*1512345678**01*999988880*DA*98765*20260115",
      "TRN*1*EFT0301*1512345678",
      "N1*PR*SYNTHETIC PAYER",
      "N1*PE*ALPHA TEST TRANSPORT LLC*XX*1111111112",
      "LX*1",
      "CLP*260110-aaaa1111*1*450.00*150.00*0.00*MB*PCTL1*41*1",
      "NM1*QC*1*TESTPATIENT*ONE****MI*NOMATCH00001",
      "CLP*260110-eeee9999*1*200.00*50.00*0.00*MB*PCTL2*41*1",
      "NM1*QC*1*TESTPATIENT*TWO****MI*NOMATCH00002",
      "CLP*260110-aaaa3333*1*300.00*100.00*0.00*MB*PCTL3*41*1",
      "NM1*QC*1*TESTPATIENT*THREE****MI*NOMATCH00003",
      "PLB*1111111112*20261231*WO:REF1*25.00",
      "SE*14*0001",
      "GE*1*301",
      "IEA*1*000000301",
    ].join("~") + "~";
    const { store, inbox, files, payments, quarantine, plb, hooks } = makeStore(
      [alpha, bravo],
      [claimA, { id: CLAIM_A2, company_id: A, run_date: "2026-01-10", payer_type: "medicare" }],
    );
    // The first run dies while saving the third line.
    hooks.beforePayment = (saved) => { if (saved === 1) throw new Error("connection lost"); };
    await expect(receiveInboxRemittance(store, { filename: "ERA_3.835", content: edi }, sha)).rejects.toThrow("connection lost");
    expect(payments).toHaveLength(1);
    expect(quarantine).toHaveLength(1);
    expect(files[0].patch).toBeUndefined(); // still "processing"
    expect(inbox[0].done).toBe(false);

    // In real life the first claim is now paid and no longer a payable candidate.
    hooks.beforePayment = undefined;
    const again = await receiveInboxRemittance(store, { filename: "ERA_3.835", content: edi }, sha);
    expect(again).toMatchObject({ status: "processed", resumed: true });
    expect(files).toHaveLength(1);
    expect(payments.map((p) => [p.claim_record_id, p.amount])).toEqual([[CLAIM_A, 150], [CLAIM_A2, 100]]);
    expect(quarantine).toHaveLength(1);
    expect(plb).toHaveLength(1);
    expect(files[0].patch).toMatchObject({ status: "imported", claims_matched: 2, claims_updated: 2, total_paid: 250 });

    // A third delivery changes nothing.
    await receiveInboxRemittance(store, { filename: "ERA_3.835", content: edi }, sha);
    expect(payments).toHaveLength(2);
    expect(quarantine).toHaveLength(1);
    expect(plb).toHaveLength(1);
  });

  it("records a file that is not an 835 as failed and posts nothing", async () => {
    const { store, inbox, payments } = makeStore([alpha], [claimA]);
    const res = await receiveInboxRemittance(store, { filename: "junk.835", content: "hello" }, sha);
    expect(res.status).toBe("failed");
    expect(inbox[0].outcome.parse_error).toBeTruthy();
    expect(payments).toHaveLength(0);
  });
});
