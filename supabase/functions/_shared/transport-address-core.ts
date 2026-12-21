// GENERATED FILE — DO NOT EDIT.
// Source of truth: src/lib/transport-address-core.ts — regenerate with scripts/sync-billing-to-edge.sh
/**
 * transport-address-core — dependency-free pickup / drop-off address logic for
 * the 837P (Loops 2310E / 2310F).
 *
 * This file has NO imports on purpose: scripts/sync-billing-to-edge.sh copies
 * it into supabase/functions/_shared so the Simulation Lab OATEST runner uses
 * the very same parser, completeness rule and facility resolution as the real
 * download / submit paths and the Billing board. Keep it import-free.
 */

/** The address fields of a claim that Loops 2310E / 2310F read. */
export interface TransportEndpointClaim {
  origin_address?: string | null;
  origin_city?: string | null;
  origin_state?: string | null;
  origin_zip?: string | null;
  origin_type?: string | null;
  pickup_facility_name?: string | null;
  destination_address?: string | null;
  destination_city?: string | null;
  destination_state?: string | null;
  destination_zip?: string | null;
  destination_type?: string | null;
  dropoff_facility_name?: string | null;
}

/** US state abbreviations for no-comma address parsing */
export const US_STATES = new Set([
  "AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA",
  "KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ",
  "NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT",
  "VA","WA","WV","WI","WY","DC",
]);

/** Parse a single address string into street, city, state, ZIP.
 *  Handles formats:
 *    "123 Main St, Atlanta, GA 30301"  (comma-delimited)
 *    "123 Main St Atlanta GA 30301"    (no commas)
 *    "123 Main St, Atlanta GA 30301"   (partial commas)
 */
export function parseAddressString(addr: string | null | undefined): {
  street: string; city: string; state: string; zip: string;
} {
  const fallback = { street: "", city: "", state: "", zip: "" };
  if (!addr || !addr.trim()) return fallback;

  // === Comma-delimited formats ===
  // street, city, state ZIP
  const m1 = addr.match(/^(.+?),\s*(.+?),\s*([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/i);
  if (m1) return { street: m1[1].trim(), city: m1[2].trim(), state: m1[3].toUpperCase(), zip: m1[4] };

  // street, city, state (no ZIP)
  const m2 = addr.match(/^(.+?),\s*(.+?),\s*([A-Z]{2})$/i);
  if (m2) return { street: m2[1].trim(), city: m2[2].trim(), state: m2[3].toUpperCase(), zip: "" };

  // street, city state ZIP (comma after street only)
  const m3 = addr.match(/^(.+?),\s*(.+?)\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/i);
  if (m3) return { street: m3[1].trim(), city: m3[2].trim(), state: m3[3].toUpperCase(), zip: m3[4] };

  // street, city state (comma after street, no ZIP)
  const m3b = addr.match(/^(.+?),\s*(.+?)\s+([A-Z]{2})$/i);
  if (m3b && US_STATES.has(m3b[3].toUpperCase())) {
    return { street: m3b[1].trim(), city: m3b[2].trim(), state: m3b[3].toUpperCase(), zip: "" };
  }

  // === No-comma format: "742 Evergreen Terrace Atlanta GA 30301" ===
  // Find state abbreviation + optional ZIP near the end
  const m4 = addr.match(/^(.+?)\s+([A-Z]{2})\s+(\d{5}(?:-\d{4})?)$/i);
  if (m4 && US_STATES.has(m4[2].toUpperCase())) {
    // m4[1] is "742 Evergreen Terrace Atlanta" — split street from city
    const prefix = m4[1].trim();
    const words = prefix.split(/\s+/);
    // City is the last word(s) before state; heuristic: last word is the city
    // Try to find the city by checking if the last 1-2 words form a known pattern
    // Simple approach: last word is city
    if (words.length >= 2) {
      // Check for two-word cities (e.g. "San Francisco", "New York")
      // Use the heuristic that street addresses start with a number
      const startsWithNumber = /^\d/.test(words[0]);
      if (startsWithNumber && words.length >= 3) {
        // Take the last word as city (most common case)
        const city = words[words.length - 1];
        const street = words.slice(0, -1).join(" ");
        return { street, city, state: m4[2].toUpperCase(), zip: m4[3] };
      }
      // No leading number — might be a facility name, put it all in street
      const city = words[words.length - 1];
      const street = words.slice(0, -1).join(" ");
      return { street, city, state: m4[2].toUpperCase(), zip: m4[3] };
    }
    return { street: prefix, city: "", state: m4[2].toUpperCase(), zip: m4[3] };
  }

  // No-comma, state only, no ZIP: "742 Evergreen Terrace Atlanta GA"
  const m5 = addr.match(/^(.+?)\s+([A-Z]{2})$/i);
  if (m5 && US_STATES.has(m5[2].toUpperCase())) {
    const prefix = m5[1].trim();
    const words = prefix.split(/\s+/);
    if (words.length >= 2) {
      const city = words[words.length - 1];
      const street = words.slice(0, -1).join(" ");
      return { street, city, state: m5[2].toUpperCase(), zip: "" };
    }
    return { street: prefix, city: "", state: m5[2].toUpperCase(), zip: "" };
  }

  // Fallback: put everything in street
  return { street: addr.trim(), city: "", state: "", zip: "" };
}

/** Extract facility name from a combined "FacilityName 123 Street City ST 00000" string.
 *  Returns everything before the first numeric token that starts the street address.
 *  If nothing precedes the number, returns the full string trimmed. */
export function extractFacilityName(location: string | null | undefined): string {
  if (!location || !location.trim()) return "";
  const trimmed = location.trim();
  // Find the first word that starts with a digit — that's where the street address begins
  const match = trimmed.match(/^(.*?)\s+(\d+\s+.*)$/);
  if (match && match[1].trim()) {
    return match[1].trim();
  }
  // No numeric token found — could be just a name like "Grady Memorial Hospital"
  // Check if it looks like a parseable address (has state+zip at end)
  const parsed = parseAddressString(trimmed);
  if (parsed.state && parsed.street) {
    // The whole thing is an address with no separate name prefix
    return "";
  }
  return trimmed;
}

export interface AmbulanceLocationParts {
  /** NM103 of Loop 2310E / 2310F. */
  facilityName: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  /** True only when street, city, state and ZIP are all usable. */
  complete: boolean;
  /** Human names of the parts that are missing (empty when complete). */
  missing: string[];
}

/**
 * The exact values Loop 2310E (pickup) / 2310F (drop-off) print for a claim,
 * plus whether they form a complete address. Shared by the generator and the
 * readiness gate so the gate can never pass an address the file would print
 * incomplete. X12 005010X222A1 requires N3 (street) and N4 (city, state, ZIP)
 * in both loops; the pickup ZIP also drives Medicare ambulance pricing.
 *
 * Derivation is unchanged from the original inline code for every complete
 * address. There is no placeholder street: a facility NAME standing in for
 * the street (the trip stored only the name) counts as missing.
 */
export function ambulanceLocationParts(
  claim: TransportEndpointClaim,
  end: "origin" | "destination",
): AmbulanceLocationParts {
  const isOrigin = end === "origin";
  const rawAddress = (isOrigin ? claim.origin_address : claim.destination_address) || "";
  const parsed = parseAddressString(rawAddress);
  const street = parsed.street || rawAddress || "";
  const city = (isOrigin ? claim.origin_city : claim.destination_city) || parsed.city || "";
  const state = (isOrigin ? claim.origin_state : claim.destination_state) || parsed.state || "";
  const zip = (isOrigin ? claim.origin_zip : claim.destination_zip) || parsed.zip || "";
  let facilityName: string;
  if (isOrigin) {
    const isResidenceOrigin = claim.origin_type && claim.origin_type.toLowerCase().includes("resid");
    facilityName = isResidenceOrigin ? "PATIENT RESIDENCE" : (claim.pickup_facility_name || "").toUpperCase();
  } else {
    facilityName = (claim.dropoff_facility_name || "").toUpperCase();
  }
  const rawName = ((isOrigin ? claim.pickup_facility_name : claim.dropoff_facility_name) || "").trim().toUpperCase();
  const streetNorm = street.trim().toUpperCase();
  const missing: string[] = [];
  if (!streetNorm || (rawName && streetNorm === rawName)) missing.push("street");
  if (!city.trim()) missing.push("city");
  if (!US_STATES.has(state.trim().toUpperCase())) missing.push("state");
  if (!/^\d{5}(?:-?\d{4})?$/.test(String(zip).trim())) missing.push("ZIP");
  return { facilityName, street, city, state, zip, complete: missing.length === 0, missing };
}


/**
 * The pickup / drop-off fields every 837P path starts from, before facility
 * resolution: the claim snapshot first, then the trip text (and for the
 * drop-off a same-named facility's address), with the company's state as the
 * state fallback. One definition, so the Billing board, the download, the
 * submit queue and the Simulation Lab all read the same values.
 */
export function buildTransportEndpointFields(
  claim: Pick<TransportEndpointClaim,
    "origin_address" | "origin_city" | "origin_state" | "origin_zip" |
    "destination_address" | "destination_city" | "destination_state" | "destination_zip">,
  trip: { pickup_location?: string | null; destination_location?: string | null } | null | undefined,
  opts: {
    /** facility name → address, same-company facilities only. */
    facilityAddressByName: Record<string, string>;
    /** Billing provider state, used when the claim has no state stored. */
    providerState?: string | null;
    /** Patient / one-off pickup address, the last pickup fallback. */
    fallbackPickupAddress?: string | null;
  },
) {
  const t = trip || {};
  const map = opts.facilityAddressByName || {};
  const originAddr = claim.origin_address || t.pickup_location || opts.fallbackPickupAddress || null;
  const destFromFacility = !!(t.destination_location && map[t.destination_location]);
  const destAddr = claim.destination_address
    || (destFromFacility ? map[t.destination_location as string] : null)
    || t.destination_location
    || null;
  return {
    origin_address: originAddr,
    origin_city: claim.origin_city || "",
    origin_state: claim.origin_state || opts.providerState || null,
    origin_zip: claim.origin_zip ?? null,
    destination_address: destAddr,
    destination_city: claim.destination_city || "",
    destination_state: claim.destination_state || opts.providerState || null,
    destination_zip: claim.destination_zip ?? null,
    pickup_facility_name: extractFacilityName(originAddr) || null,
    dropoff_facility_name:
      (destFromFacility ? t.destination_location : extractFacilityName(destAddr)) || null,
  };
}

export interface FacilityAddressRow {
  id?: string | null;
  name: string;
  address: string | null;
}

export interface TransportAddressContext {
  facilities: FacilityAddressRow[];
  /** trip id → facility ids linked on the run (either may be null). */
  legFacilityByTrip: Record<string, { pickup_facility_id: string | null; destination_facility_id: string | null }>;
  /** false = the facility lookup failed. An unresolved address is then
   *  "unknown", not "incomplete": the Billing board must not hold or demote
   *  on it. The 837P gates still fail closed. Absent = loaded. */
  ok?: boolean;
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
export function applyTransportAddresses<T extends TransportEndpointClaim>(
  claim: T,
  trip: { id?: string | null; pickup_location?: string | null; destination_location?: string | null } | null | undefined,
  ctx: TransportAddressContext,
): T & { transport_address_sources: { origin: EndpointSource; destination: EndpointSource } } {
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

