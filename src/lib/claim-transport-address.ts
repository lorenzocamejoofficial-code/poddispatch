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
import { ambulanceLocationParts, parseAddressString, type ClaimForEDI } from "./edi-837p-generator";

export interface FacilityAddressRow {
  id?: string | null;
  name: string;
  address: string | null;
}

export interface TransportAddressContext {
  facilities: FacilityAddressRow[];
  /** trip id → facility ids linked on the run (either may be null). */
  legFacilityByTrip: Record<string, { pickup_facility_id: string | null; destination_facility_id: string | null }>;
}

export const EMPTY_TRANSPORT_ADDRESS_CONTEXT: TransportAddressContext = { facilities: [], legFacilityByTrip: {} };

export type EndpointSource = "claim" | "facility_id" | "facility_name" | "incomplete";

const norm = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();

function completeFacilityAddress(f: FacilityAddressRow | null | undefined) {
  if (!f?.address) return null;
  const p = parseAddressString(f.address);
  if (!p.street || !p.city || !p.state || !/^\d{5}(?:-?\d{4})?$/.test(p.zip)) return null;
  return p;
}

function findByName(facilities: FacilityAddressRow[], ...texts: Array<string | null | undefined>) {
  for (const t of texts) {
    const key = norm(t);
    if (!key) continue;
    const hit = facilities.find((f) => norm(f.name) === key);
    if (hit) return hit;
  }
  return null;
}

/**
 * Resolve both ends of one claim. `tripLocations` is the trip's raw
 * pickup/destination text; `tripId` selects the run's linked facilities.
 */
export function applyTransportAddresses(
  claim: ClaimForEDI,
  trip: { id?: string | null; pickup_location?: string | null; destination_location?: string | null } | null | undefined,
  ctx: TransportAddressContext,
): ClaimForEDI & { transport_address_sources: { origin: EndpointSource; destination: EndpointSource } } {
  const out: any = { ...claim };
  const links = (trip?.id && ctx.legFacilityByTrip[trip.id]) || null;
  const sources: { origin: EndpointSource; destination: EndpointSource } = { origin: "claim", destination: "claim" };

  for (const end of ["origin", "destination"] as const) {
    const isOrigin = end === "origin";
    const nameKey = isOrigin ? "pickup_facility_name" : "dropoff_facility_name";
    const linkedId = isOrigin ? links?.pickup_facility_id : links?.destination_facility_id;
    const linked = linkedId ? ctx.facilities.find((f) => f.id === linkedId) ?? null : null;
    const tripText = isOrigin ? trip?.pickup_location : trip?.destination_location;
    const named = findByName(ctx.facilities, tripText, claim[`${end}_address` as const]);
    const isResidence = norm(claim[`${end}_type` as const]).includes("resid");

    if (ambulanceLocationParts(claim, end).complete) {
      // Step 0: already complete — values untouched. Only a blank facility
      // name is filled in when the run names (or links) a company facility.
      if (!isResidence && !(claim[nameKey] ?? "").trim()) {
        const fac = linked ?? findByName(ctx.facilities, tripText);
        if (fac) out[nameKey] = fac.name;
      }
      continue;
    }

    const candidates: Array<[FacilityAddressRow | null, EndpointSource]> = [
      [linked, "facility_id"],
      [named, "facility_name"],
    ];
    let resolved = false;
    for (const [fac, source] of candidates) {
      const p = completeFacilityAddress(fac);
      if (!fac || !p) continue;
      out[`${end}_address`] = p.street;
      out[`${end}_city`] = p.city;
      out[`${end}_state`] = p.state;
      out[`${end}_zip`] = p.zip;
      if (!isResidence) out[nameKey] = fac.name;
      sources[end] = source;
      resolved = true;
      break;
    }
    if (!resolved) {
      sources[end] = "incomplete";
      // Keep the facility name for the block message when we know it.
      const fac = linked ?? named;
      if (fac && !isResidence && !(claim[nameKey] ?? "").trim()) out[nameKey] = fac.name;
    }
  }
  out.transport_address_sources = sources;
  return out;
}

/**
 * Load the company's facilities and the facility links of the given trips.
 * Fails open to an empty context: complete claims are unaffected, incomplete
 * ones stay incomplete and are held by the readiness gate.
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
    const legFacilityByTrip: TransportAddressContext["legFacilityByTrip"] = {};
    for (const t of ((tripRes as any).data ?? []) as any[]) {
      legFacilityByTrip[t.id] = {
        pickup_facility_id: t.leg?.pickup_facility_id ?? null,
        destination_facility_id: t.leg?.destination_facility_id ?? null,
      };
    }
    return { facilities: ((facRes as any).data ?? []) as FacilityAddressRow[], legFacilityByTrip };
  } catch {
    return EMPTY_TRANSPORT_ADDRESS_CONTEXT;
  }
}
