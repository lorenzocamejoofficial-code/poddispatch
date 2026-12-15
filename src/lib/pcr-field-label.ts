/** Crew-facing name for a PCR column, used when telling them what did not save. */
const LABELS: Record<string, string> = {
  dispatch_time: "Dispatched / En Route time",
  at_scene_time: "At Scene time",
  patient_contact_time: "Patient Contact time",
  left_scene_time: "Left Scene time",
  arrived_dropoff_at: "At Destination time",
  in_service_time: "In Service time",
  loaded_at: "Left Scene time",
  dropped_at: "At Destination time",
  odometer_at_scene: "Odometer at Scene",
  odometer_at_destination: "Odometer at Destination",
  loaded_miles: "Loaded miles",
  vitals_json: "Vitals",
  signatures_json: "Signatures",
  narrative: "Narrative",
  pcr_status: "PCR status",
  status: "Run status",
  vehicle_id: "Vehicle / Unit #",
};

export function pcrFieldLabel(field: string): string {
  if (LABELS[field]) return LABELS[field];
  const words = field.replace(/_json$/, "").replace(/_/g, " ").trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
