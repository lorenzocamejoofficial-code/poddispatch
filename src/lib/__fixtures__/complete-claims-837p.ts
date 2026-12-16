/**
 * Synthetic claims whose pickup AND drop-off addresses are already complete.
 * Used to prove 837P output for such claims is byte-identical across changes
 * (complete-claims-837p.golden.txt was captured from the generator BEFORE the
 * transport-address work of 2026-12-16). No real patient data.
 */
import type { ClaimForEDI, ProviderInfo, SubmitterInfo } from "../edi-837p-generator";
import { fixtureClaim } from "../claim-parity.test";

export const goldenProvider: ProviderInfo = {
  npi: "1234567893", tax_id: "123456789", organization_name: "TEST EMS LLC",
  address: "100 Main St", city: "Atlanta", state: "GA", zip: "30301", phone: "4045551212",
};
export const goldenSubmitter: SubmitterInfo = {
  submitter_id: "SUB123", submitter_name: "TEST EMS LLC", contact_name: "Jane Doe",
  contact_phone: "4045551212", usage_indicator: "P",
};

export function completeClaims(): ClaimForEDI[] {
  return [
    // 1. Separate street / city / state / ZIP columns (hospital drop-off).
    fixtureClaim({ claim_id: "00000000-0000-0000-0000-000000000001" }),
    // 2. Snapshot shape written by the claim trigger for full-address trips:
    //    whole address in one string, ZIP column set, city empty, state from
    //    the provider fallback (exactly how the export maps it).
    fixtureClaim({
      claim_id: "00000000-0000-0000-0000-000000000002",
      hcpcs_codes: ["A0428", "A0425"], hcpcs_modifiers: ["RJ"],
      origin_type: "Residence", destination_type: "Dialysis Center",
      destination_facility_meta: { facility_type: "dialysis", dialysis_subtype: "freestanding" },
      origin_address: "512 Sample Dr, Norcross, GA 30071", origin_city: "", origin_state: "GA", origin_zip: "30071",
      destination_address: "1820 Example Rd, Decatur, GA 30033", destination_city: "", destination_state: "GA", destination_zip: "30033",
      pickup_facility_name: null, dropoff_facility_name: "Sample Dialysis Center",
      icd10_codes: ["N18.6", "Z99.2"], diagnosis_codes: ["N18.6", "Z99.2"], auth_number: "UTN0000000001",
      base_charge: 293.5, mileage_charge: 74.64, total_charge: 368.14, loaded_miles: 8,
    }),
    // 3. Return leg: facility pickup with a full address, residence drop-off.
    fixtureClaim({
      claim_id: "00000000-0000-0000-0000-000000000003",
      hcpcs_codes: ["A0428", "A0425"], hcpcs_modifiers: ["JR"],
      origin_type: "Dialysis Center", destination_type: "Residence",
      origin_facility_meta: { facility_type: "dialysis", dialysis_subtype: "freestanding" },
      origin_address: "1820 Example Rd, Decatur, GA 30033", origin_city: "", origin_state: "GA", origin_zip: "30033",
      destination_address: "512 Sample Dr, Norcross, GA 30071", destination_city: "", destination_state: "GA", destination_zip: "30071",
      pickup_facility_name: "Sample Dialysis Center", dropoff_facility_name: null,
      icd10_codes: ["N18.6", "Z99.2"], diagnosis_codes: ["N18.6", "Z99.2"],
      base_charge: 293.5, mileage_charge: 74.64, total_charge: 368.14, loaded_miles: 8,
    }),
  ];
}
