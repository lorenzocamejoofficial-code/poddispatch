import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

// What the next trip_records update returns; tests swap it per case.
let updateResult: { data: { id: string }[] | null; error: unknown } | "throw" = { data: [{ id: "trip-1" }], error: null };
let tripRead: { data: unknown; error: unknown } = { data: null, error: null };
let companyLookup: { data: string | null; error: unknown } = { data: "company-1", error: null };

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), message: vi.fn() } }));
vi.mock("@/integrations/supabase/client", () => {
  const readChain = () => {
    const c: any = {};
    c.select = () => c; c.eq = () => c; c.limit = () => c;
    c.maybeSingle = async () => tripRead;
    return c;
  };
  const updateChain = () => {
    const c: any = {};
    c.eq = () => c;
    c.select = async () => { if (updateResult === "throw") throw new TypeError("Failed to fetch"); return updateResult; };
    return c;
  };
  const channel: any = { on: () => channel, subscribe: () => channel };
  return {
    supabase: {
      from: (table: string) => table === "trip_records"
        ? { ...readChain(), update: () => updateChain() }
        : readChain(),
      rpc: async () => companyLookup,
      auth: { getUser: async () => ({ data: { user: { id: "user-1" } } }) },
      channel: () => channel,
      removeChannel: () => {},
    },
  };
});

import { usePCRData } from "./usePCRData";
import { clearActiveCompanyIdCache } from "@/lib/company-scope";

const baseTrip = { id: "trip-1", company_id: "company-1", run_date: "2026-01-05", pcr_status: "in_progress", status: "en_route", at_scene_time: null };

async function mount() {
  const hook = renderHook(() => usePCRData("trip-1"));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

describe("usePCRData save integrity", () => {
  beforeEach(() => {
    clearActiveCompanyIdCache();
    updateResult = { data: [{ id: "trip-1" }], error: null };
    tripRead = { data: { ...baseTrip }, error: null };
    companyLookup = { data: "company-1", error: null };
  });

  it("keeps a tapped time when the server confirms the row was stored", async () => {
    const { result } = await mount();
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.recordTime("at_scene_time", "arrived_pickup"); });
    expect(ok).toBe(true);
    expect((result.current.trip as any).at_scene_time).toBeTruthy();
    expect(result.current.unsavedFieldCount).toBe(0);
  });

  it("never shows a tapped time as recorded when the write matched no row", async () => {
    const { result } = await mount();
    updateResult = { data: [], error: null };
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.recordTime("at_scene_time", "arrived_pickup"); });
    expect(ok).toBe(false);
    expect((result.current.trip as any).at_scene_time).toBeNull();
    expect((result.current.trip as any).status).toBe("en_route");
  });

  it("never shows a tapped time as recorded when the request itself fails", async () => {
    const { result } = await mount();
    updateResult = "throw";
    let ok: boolean | undefined;
    await act(async () => { ok = await result.current.recordTime("at_scene_time"); });
    expect(ok).toBe(false);
    expect((result.current.trip as any).at_scene_time).toBeNull();
  });

  it("names the field whose edit did not save", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = await mount();
      updateResult = { data: null, error: { message: "offline" } };
      await act(async () => { await result.current.updateField("odometer_at_scene", 120.5); });
      await act(async () => { await vi.advanceTimersByTimeAsync(600); });
      expect(result.current.unsavedFields.has("odometer_at_scene")).toBe(true);
      expect(result.current.unsavedFieldCount).toBe(1);
    } finally { vi.useRealTimers(); }
  });

  it("reports a failed load as a load error, not a missing run", async () => {
    tripRead = { data: null, error: { message: "Failed to fetch" } };
    const { result } = await mount();
    expect(result.current.loadError).toBe(true);
    expect(result.current.trip).toBeNull();
    expect(result.current.accessDeniedByRLS).toBe(false);
  });

  it("reports a failed company lookup as a load error", async () => {
    companyLookup = { data: null, error: { message: "timeout" } };
    const { result } = await mount();
    expect(result.current.loadError).toBe(true);
  });
});
