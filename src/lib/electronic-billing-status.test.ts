import { describe, it, expect, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));

import { supabase } from "@/integrations/supabase/client";
import {
  electronicBillingReady,
  eligibilityReady,
  loadElectronicBillingStatus,
  parseElectronicBillingStatus,
} from "./electronic-billing-status";

const status = (connection_active: unknown, company_approved: unknown, eligibility_available: unknown = false) =>
  parseElectronicBillingStatus({ connection_active, company_approved, eligibility_available });

describe("electronic billing gate", () => {
  it("is on only when the platform connection is active AND the company is approved", () => {
    expect(electronicBillingReady(status(true, true))).toBe(true);
    expect(electronicBillingReady(status(true, false))).toBe(false);
    expect(electronicBillingReady(status(false, true))).toBe(false);
    expect(electronicBillingReady(status(false, false))).toBe(false);
  });

  it("treats anything but an explicit true as off", () => {
    expect(electronicBillingReady(status("true", 1))).toBe(false);
    expect(electronicBillingReady(parseElectronicBillingStatus(null))).toBe(false);
    expect(electronicBillingReady(parseElectronicBillingStatus("x"))).toBe(false);
  });

  it("shows eligibility only when billing is on and the product is set up", () => {
    expect(eligibilityReady(status(true, true, true))).toBe(true);
    expect(eligibilityReady(status(true, true, false))).toBe(false);
    expect(eligibilityReady(status(true, false, true))).toBe(false);
    expect(eligibilityReady(status(false, true, true))).toBe(false);
  });

  it("reads as off when the lookup fails", async () => {
    (supabase as any).rpc.mockResolvedValueOnce({ data: null, error: { message: "boom" } });
    expect(electronicBillingReady(await loadElectronicBillingStatus())).toBe(false);
    (supabase as any).rpc.mockRejectedValueOnce(new Error("offline"));
    expect(electronicBillingReady(await loadElectronicBillingStatus())).toBe(false);
    (supabase as any).rpc.mockResolvedValueOnce({
      data: { connection_active: true, company_approved: true, eligibility_available: false }, error: null,
    });
    expect(await loadElectronicBillingStatus()).toEqual({
      connectionActive: true, companyApproved: true, eligibilityAvailable: false,
    });
  });
});

describe("the per-company connection is gone from tenant code", () => {
  it("no screen or hook reads the retired per-company tables or functions", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const path = await import("node:path");
    const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
      const p = path.join(dir, n);
      return statSync(p).isDirectory() ? walk(p) : [p];
    });
    const src = path.resolve(__dirname, "..");
    const offenders = walk(src)
      .filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && !f.includes(`${path.sep}integrations${path.sep}`))
      .filter((f) => /from\("clearinghouse_(settings|credentials)"|retrieve-remittance-officeally"|test-officeally-connection|save-clearinghouse-credentials/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
