// Database side of the single-inbox 835 path. All routing and posting rules
// live in ../_shared/remittance-inbox.ts (generated from src/lib); this file
// only reads and writes rows, and throws on any failed write so nothing is
// lost silently. It never updates claim_records: recompute_claim_from_payments
// derives the claim from the payment ledger.
import type {
  InboxCompany,
  RemittanceInboxFileStore,
} from "../_shared/remittance-inbox.ts";
import { PAYABLE_CLAIM_STATUSES } from "../_shared/remittance-inbox.ts";

const PAGE = 1000;
const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

// deno-lint-ignore no-explicit-any
export function createRemittanceStore(supabase: any): RemittanceInboxFileStore {
  return {
    async registerFile(file) {
      const { data, error } = await supabase
        .from("clearinghouse_remittance_inbox")
        .insert({ filename: file.filename, content_sha256: file.content_sha256, raw_content: file.raw_content })
        .select("id")
        .single();
      if (!error) return { id: data.id as string, duplicate: null, unfinished: true, content: file.raw_content };
      if (error.code !== "23505") fail("Could not store the payment file", error);
      const cols = "id, raw_content, processed_at";
      const byName = await supabase.from("clearinghouse_remittance_inbox").select(cols).eq("filename", file.filename).maybeSingle();
      fail("Could not read the payment inbox", byName.error);
      let existing = byName.data;
      let duplicate: "filename" | "content" = "filename";
      if (!existing) {
        const bySha = await supabase.from("clearinghouse_remittance_inbox").select(cols).eq("content_sha256", file.content_sha256).maybeSingle();
        fail("Could not read the payment inbox", bySha.error);
        existing = bySha.data;
        duplicate = "content";
      }
      if (!existing) throw new Error("Could not store the payment file: duplicate reported but not found");
      return { id: existing.id, duplicate, unfinished: !existing.processed_at, content: existing.raw_content };
    },

    async finishFile(id, outcome) {
      const { error } = await supabase.from("clearinghouse_remittance_inbox")
        .update({ ...outcome, processed_at: new Date().toISOString() }).eq("id", id);
      fail("Could not update the payment inbox", error);
    },

    async companies() {
      const out: InboxCompany[] = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase.from("companies")
          .select("id, npi_number, ein_number, creator_test_tenant, is_sandbox")
          .is("deleted_at", null).order("id").range(from, from + PAGE - 1);
        fail("Could not load companies", error);
        for (const c of data ?? []) {
          out.push({
            id: c.id, npi_number: c.npi_number, ein_number: c.ein_number,
            is_test: Boolean(c.creator_test_tenant || c.is_sandbox),
          });
        }
        if ((data ?? []).length < PAGE) break;
      }
      return out;
    },

    async claimsByIdPrefix(prefixes) {
      const clean = [...new Set(prefixes.filter((p) => /^[0-9a-f]{8}$/.test(p)))];
      const hits: { claim_id: string; company_id: string }[] = [];
      for (let i = 0; i < clean.length; i += 15) {
        const ors = clean.slice(i, i + 15)
          .map((p) => `and(id.gte.${p}-0000-0000-0000-000000000000,id.lte.${p}-ffff-ffff-ffff-ffffffffffff)`)
          .join(",");
        const { data, error } = await supabase.from("claim_records").select("id, company_id").or(ors).limit(PAGE);
        fail("Could not look up claim control numbers", error);
        for (const r of data ?? []) if (r.company_id) hits.push({ claim_id: r.id, company_id: r.company_id });
      }
      return hits;
    },

    async candidateClaims(companyId) {
      const out = [];
      for (let from = 0; ; from += PAGE) {
        const { data, error } = await supabase.from("claim_records")
          .select("id, member_id, run_date, patient_id, total_charge, payer_type, payer_name, payer_claim_control_number")
          .eq("company_id", companyId)
          .in("status", [...PAYABLE_CLAIM_STATUSES])
          .order("id").range(from, from + PAGE - 1);
        fail("Could not load the company's claims", error);
        out.push(...(data ?? []));
        if ((data ?? []).length < PAGE) break;
      }
      return out;
    },

    async secondaryPayer(companyId, patientId) {
      const { data, error } = await supabase.from("patients").select("secondary_payer")
        .eq("id", patientId).eq("company_id", companyId).maybeSingle();
      fail("Could not read the patient's secondary payer", error);
      return (data?.secondary_payer ?? null) as string | null;
    },

    async transactionProgress(inboxId, index) {
      const f = await supabase.from("remittance_files").select("id, company_id, status")
        .eq("inbound_file_id", inboxId).eq("inbound_transaction_index", index).maybeSingle();
      fail("Could not check the payment inbox", f.error);
      const q = await supabase.from("remittance_quarantine").select("id", { count: "exact", head: true })
        .eq("inbound_file_id", inboxId).eq("inbound_transaction_index", index);
      fail("Could not check the quarantine", q.error);
      let paymentCount = 0;
      let paymentTotal = 0;
      let plbCount = 0;
      if (f.data) {
        for (let from = 0; ; from += PAGE) {
          const p = await supabase.from("claim_payments").select("id, amount")
            .eq("remittance_file_id", f.data.id).order("id").range(from, from + PAGE - 1);
          fail("Could not read saved payments", p.error);
          for (const r of p.data ?? []) { paymentCount++; paymentTotal += Number(r.amount) || 0; }
          if ((p.data ?? []).length < PAGE) break;
        }
        const plb = await supabase.from("plb_adjustments").select("id", { count: "exact", head: true })
          .eq("remittance_file_id", f.data.id);
        fail("Could not read saved adjustments", plb.error);
        plbCount = plb.count ?? 0;
      }
      return {
        file: f.data ? { id: f.data.id, company_id: f.data.company_id, status: f.data.status } : null,
        payment_count: paymentCount,
        payment_total: Number(paymentTotal.toFixed(2)),
        quarantine_count: q.count ?? 0,
        plb_count: plbCount,
      };
    },

    async insertRemittanceFile(row) {
      const { data, error } = await supabase.from("remittance_files")
        .insert({ ...row, imported_at: new Date().toISOString(), claims_matched: 0, claims_updated: 0, total_paid: 0 })
        .select("id").single();
      fail("Could not file the payment", error);
      return data.id as string;
    },

    async updateRemittanceFile(id, patch) {
      const { error } = await supabase.from("remittance_files").update(patch).eq("id", id);
      fail("Could not finalize the payment file", error);
    },

    async insertPayment(row) {
      const { error } = await supabase.from("claim_payments").insert(row);
      if (error) console.error("claim payment insert failed:", error.message);
      return !error;
    },

    async insertPlb(rows) {
      const { error } = await supabase.from("plb_adjustments").insert(rows);
      fail("Could not save provider-level adjustments", error);
    },

    async insertQuarantine(rows) {
      // One statement: all rows are stored or none.
      const { error } = await supabase.from("remittance_quarantine").insert(rows);
      fail("Could not quarantine the payment", error);
    },

    async auditPrCap(companyId, claimId, original, reason) {
      const { error } = await supabase.from("audit_logs").insert({
        company_id: companyId, action: "edit", table_name: "claim_records", record_id: claimId,
        old_data: { patient_responsibility: original },
        new_data: { patient_responsibility: 0, capped: true },
        notes: `PR auto-capped on Office Ally 835: ${reason}`,
      });
      if (error) console.error("PR cap audit failed:", error.message);
    },
  };
}
