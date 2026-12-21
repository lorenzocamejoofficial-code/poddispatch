/**
 * Pickup / drop-off address resolution for the 837P (Loops 2310E / 2310F),
 * shared by the download, queue and submit paths so they cannot drift.
 *
 * Rule (additive by design):
 *   0. An address that is ALREADY complete on the claim (street, city, state,
 *      ZIP) is left exactly as it is — output stays byte-identical.
 *   1. Otherwise: the facility linked to the run (scheduling leg facility id).
 *   2. Otherwise: a facility in the same company whose name exactly matches
 *      the trip's location text (trimmed, case-insensitive).
 *   3. Otherwise the address stays incomplete and the readiness gate holds
 *      the claim. Nothing is guessed and no placeholder is printed.
 *
 * Facility rows are always company-scoped by the caller/loader.
 */
import { supabase } from "@/integrations/supabase/client";

export {
  applyTransportAddresses, buildTransportEndpointFields, EMPTY_TRANSPORT_ADDRESS_CONTEXT,
  type FacilityAddressRow, type TransportAddressContext, type EndpointSource,
} from "./transport-address-core";
import {
  applyTransportAddresses, buildTransportEndpointFields, EMPTY_TRANSPORT_ADDRESS_CONTEXT,
  type FacilityAddressRow, type TransportAddressContext, type TransportEndpointClaim,
} from "./transport-address-core";

const FAILED_CONTEXT: TransportAddressContext = { facilities: [], legFacilityByTrip: {}, ok: false };

/** The resolved pickup / drop-off fields the Billing board checks on a card. */
export type TransportAddressCheck = Pick<TransportEndpointClaim,
  "origin_address" | "origin_city" | "origin_state" | "origin_zip" | "pickup_facility_name" |
  "destination_address" | "destination_city" | "destination_state" | "destination_zip" | "dropoff_facility_name">;

/**
 * The exact pickup / drop-off values the 837P paths would use for this claim
 * (same starting fields, same facility resolution), for the Billing board and
 * the single-claim blocker re-check. Returns undefined when the facility
 * lookup failed: the caller then skips the address rule instead of holding or
 * demoting a claim on a network blip (the 837P gates still fail closed).
 */
export function resolveTransportAddressCheck(
  claim: TransportEndpointClaim,
  trip: { id?: string | null; pickup_location?: string | null; destination_location?: string | null } | null | undefined,
  ctx: TransportAddressContext,
  opts: { providerState?: string | null; fallbackPickupAddress?: string | null },
): TransportAddressCheck | undefined {
  if (ctx.ok === false) return undefined;
  const facilityAddressByName: Record<string, string> = {};
  for (const f of ctx.facilities) if (f.address) facilityAddressByName[f.name] = f.address;
  const base = buildTransportEndpointFields(claim, trip, { facilityAddressByName, ...opts });
  const r = applyTransportAddresses(
    { ...base, origin_type: claim.origin_type ?? null, destination_type: claim.destination_type ?? null },
    trip,
    ctx,
  );
  return {
    origin_address: r.origin_address, origin_city: r.origin_city, origin_state: r.origin_state,
    origin_zip: r.origin_zip, pickup_facility_name: r.pickup_facility_name,
    destination_address: r.destination_address, destination_city: r.destination_city,
    destination_state: r.destination_state, destination_zip: r.destination_zip,
    dropoff_facility_name: r.dropoff_facility_name,
  };
}

/** Billing provider state, same rule as the 837P paths. undefined = lookup failed. */
export async function loadProviderState(companyId: string): Promise<string | null | undefined> {
  if (!companyId) return undefined;
  try {
    const { data, error } = await supabase
      .from("companies")
      .select("address_state, state_of_operation")
      .eq("id", companyId)
      .maybeSingle();
    if (error || !data) return undefined;
    return (data as any).address_state ?? (data as any).state_of_operation ?? "";
  } catch {
    return undefined;
  }
}

/**
 * Load the company's facilities and the facility links of the given trips.
 * On a failed lookup the context is empty with `ok: false`: complete claims
 * are unaffected and incomplete ones stay held by the 837P gates (fail
 * closed), while the Billing board skips its address check (no false hold).
 */
export async function loadTransportAddressContext(
  companyId: string,
  tripIds: string[],
): Promise<TransportAddressContext> {
  if (!companyId) return EMPTY_TRANSPORT_ADDRESS_CONTEXT;
  try {
    const ids = [...new Set(tripIds.filter(Boolean))];
    const [facRes, tripRes] = await Promise.all([
      supabase.from("facilities").select("id, name, address").eq("company_id", companyId),
      ids.length
        ? supabase
            .from("trip_records")
            .select("id, leg:scheduling_legs!trip_records_leg_id_fkey(pickup_facility_id, destination_facility_id)")
            .eq("company_id", companyId)
            .in("id", ids)
        : Promise.resolve({ data: [] as any[], error: null }),
    ]);
    if ((facRes as any).error || (tripRes as any).error) return FAILED_CONTEXT;
    const legFacilityByTrip: TransportAddressContext["legFacilityByTrip"] = {};
    for (const t of ((tripRes as any).data ?? []) as any[]) {
      legFacilityByTrip[t.id] = {
        pickup_facility_id: t.leg?.pickup_facility_id ?? null,
        destination_facility_id: t.leg?.destination_facility_id ?? null,
      };
    }
    return { facilities: ((facRes as any).data ?? []) as FacilityAddressRow[], legFacilityByTrip, ok: true };
  } catch {
    return FAILED_CONTEXT;
  }
}
