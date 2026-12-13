import { describe, expect, it } from "vitest";
import { saveChargeMasterRate, type RateFormValues } from "./charge-master-save";

type Row = Record<string, any>;

/** In-memory stand-in for the charge_master table; `canWrite` mimics a row-level rule. */
function fakeDb(rows: Row[], opts: { canWrite?: (r: Row) => boolean; failWith?: string } = {}) {
  const canWrite = opts.canWrite ?? (() => true);
  const client = {
    from: (_table: string) => {
      let mode: "select" | "update" | "insert" = "select";
      let payload: Row = {};
      const filters: [string, any][] = [];
      const q: any = {
        select: () => q,
        update: (p: Row) => { mode = "update"; payload = p; return q; },
        insert: (p: Row) => { mode = "insert"; payload = p; return q; },
        eq: (k: string, v: any) => { filters.push([k, v]); return q; },
        then: (resolve: (v: any) => void) => {
          if (opts.failWith && mode !== "select") return resolve({ data: null, error: { message: opts.failWith } });
          const match = (r: Row) => filters.every(([k, v]) => r[k] === v);
          if (mode === "select") return resolve({ data: rows.filter(match), error: null });
          if (mode === "insert") {
            const row = { id: `new-${rows.length}`, ...payload };
            rows.push(row);
            return resolve({ data: [row], error: null });
          }
          const hit = rows.filter((r) => match(r) && canWrite(r));
          hit.forEach((r) => Object.assign(r, payload));
          return resolve({ data: hit, error: null });
        },
      };
      return q;
    },
  };
  return client;
}

const seeded = (): Row[] => [
  { id: "a-default", company_id: "co-a", payer_type: "default", base_rate: 0, mileage_rate: 0, needs_review: true, auto_seeded: true },
  { id: "a-medicaid", company_id: "co-a", payer_type: "medicaid", base_rate: 0, mileage_rate: 0, needs_review: true, auto_seeded: true },
  { id: "b-default", company_id: "co-b", payer_type: "default", base_rate: 0, mileage_rate: 0, needs_review: true, auto_seeded: true },
];

const form = (over: Partial<RateFormValues> = {}): RateFormValues => ({
  payer_type: "default", base_rate: "400", mileage_rate: "11",
  wait_rate_per_min: "", oxygen_fee: "", extra_attendant_fee: "", bariatric_fee: "", ...over,
});

describe("saveChargeMasterRate", () => {
  it("persists an edited rate for the active company and reads it back confirmed", async () => {
    const rows = seeded();
    const db = fakeDb(rows);
    const res = await saveChargeMasterRate(db, { companyId: "co-a", editingId: "a-default", form: form() });
    expect(res).toMatchObject({ ok: true, confirmed: true });
    const { data } = await db.from("charge_master").select().eq("company_id", "co-a").eq("payer_type", "default");
    expect(data[0]).toMatchObject({ base_rate: 400, mileage_rate: 11, needs_review: false, auto_seeded: false });
    // The other company's row is untouched.
    expect(rows.find((r) => r.id === "b-default")).toMatchObject({ base_rate: 0, needs_review: true });
  });

  it("Add for a payer that is already seeded updates that row instead of inserting a duplicate", async () => {
    const rows = seeded();
    const res = await saveChargeMasterRate(fakeDb(rows), { companyId: "co-a", editingId: null, form: form() });
    expect(res.ok).toBe(true);
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.id === "a-default")).toMatchObject({ base_rate: 400, mileage_rate: 11, needs_review: false });
  });

  it("inserts when the company has no row for that payer", async () => {
    const rows = seeded();
    const res = await saveChargeMasterRate(fakeDb(rows), { companyId: "co-a", editingId: null, form: form({ payer_type: "private" }) });
    expect(res.ok).toBe(true);
    expect(rows.filter((r) => r.company_id === "co-a" && r.payer_type === "private")).toHaveLength(1);
  });

  it("reports an error, not success, when the write changes no row", async () => {
    const rows = seeded();
    const res = await saveChargeMasterRate(fakeDb(rows, { canWrite: () => false }), { companyId: "co-a", editingId: "a-default", form: form() });
    expect(res.ok).toBe(false);
    expect(rows.find((r) => r.id === "a-default")).toMatchObject({ base_rate: 0, needs_review: true });
  });

  it("never writes another company's row", async () => {
    const rows = seeded();
    const res = await saveChargeMasterRate(fakeDb(rows), { companyId: "co-a", editingId: "b-default", form: form() });
    expect(res.ok).toBe(false);
    expect(rows.find((r) => r.id === "b-default")).toMatchObject({ base_rate: 0 });
  });

  it("surfaces a database error", async () => {
    const res = await saveChargeMasterRate(fakeDb(seeded(), { failWith: "boom" }), { companyId: "co-a", editingId: "a-default", form: form() });
    expect(res).toEqual({ ok: false, error: "boom" });
  });

  it("refuses to save without an active company", async () => {
    const res = await saveChargeMasterRate(fakeDb(seeded()), { companyId: null, editingId: "a-default", form: form() });
    expect(res.ok).toBe(false);
  });

  it("keeps a zero rate flagged as needing verification", async () => {
    const res = await saveChargeMasterRate(fakeDb(seeded()), { companyId: "co-a", editingId: "a-default", form: form({ mileage_rate: "0" }) });
    expect(res).toMatchObject({ ok: true, confirmed: false });
  });

  it("blocks renaming a row onto a payer that already has one", async () => {
    const res = await saveChargeMasterRate(fakeDb(seeded()), { companyId: "co-a", editingId: "a-default", form: form({ payer_type: "medicaid" }) });
    expect(res.ok).toBe(false);
  });
});
