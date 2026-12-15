import { supabase } from "@/integrations/supabase/client";

/** The vendor (clearinghouse submitter) values printed in every 837P envelope. */
export interface VendorSubmitterEnvelope {
  submitter_id: string;
  submitter_name: string;
  contact_name: string;
  contact_phone: string;
  receiver_id: string | null;
  receiver_name: string | null;
  /** Creator-only diagnostic; null for everyone else. */
  test_mode: boolean | null;
}

export type VendorSubmitterResult =
  | { status: "ok"; envelope: VendorSubmitterEnvelope }
  /** The lookup worked and there is no vendor row (genuinely unconfigured). */
  | { status: "unconfigured" }
  /** The lookup itself failed; never report this as "not configured". */
  | { status: "error"; message: string };

export const VENDOR_SUBMITTER_LOAD_ERROR =
  "Could not load the vendor submitter settings, so the 837P was not generated. Try again; if it keeps happening, contact PodDispatch support.";

/** Pure mapping of the RPC response, kept separate so it can be tested. */
export function toVendorSubmitterResult(data: unknown, error: { message?: string } | null): VendorSubmitterResult {
  if (error) return { status: "error", message: error.message || "lookup failed" };
  const row: any = Array.isArray(data) ? data[0] : data;
  if (!row) return { status: "unconfigured" };
  return {
    status: "ok",
    envelope: {
      submitter_id: row.submitter_id ?? "",
      submitter_name: row.submitter_name ?? "",
      contact_name: row.contact_name ?? "",
      contact_phone: (row.contact_phone ?? "").toString(),
      receiver_id: row.receiver_id ?? null,
      receiver_name: row.receiver_name ?? null,
      test_mode: row.test_mode ?? null,
    },
  };
}

/**
 * Reads the 837P envelope fields through `get_vendor_submitter_envelope`.
 * The vendor settings table itself is creator-only; owners, managers and
 * billers get only these fields.
 */
export async function loadVendorSubmitter(): Promise<VendorSubmitterResult> {
  try {
    const { data, error } = await (supabase as any).rpc("get_vendor_submitter_envelope");
    return toVendorSubmitterResult(data, error);
  } catch (e: any) {
    return { status: "error", message: e?.message || "lookup failed" };
  }
}
