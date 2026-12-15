import { describe, it, expect, vi, beforeEach } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { getActiveCompanyId, getActiveCompanyIdOrThrow, clearActiveCompanyIdCache } from "./company-scope";

describe("active company lookup", () => {
  beforeEach(() => { rpc.mockReset(); clearActiveCompanyIdCache(); });

  it("does not cache a failed lookup as 'no company'", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "Failed to fetch" } });
    expect(await getActiveCompanyId()).toBeNull();
    rpc.mockResolvedValueOnce({ data: "company-1", error: null });
    expect(await getActiveCompanyId()).toBe("company-1");
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it("caches a successful lookup", async () => {
    rpc.mockResolvedValue({ data: "company-1", error: null });
    await getActiveCompanyId();
    await getActiveCompanyId();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("throws from the strict variant when the lookup fails", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "timeout" } });
    await expect(getActiveCompanyIdOrThrow()).rejects.toThrow();
  });
});
