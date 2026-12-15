import { useState, useCallback, useEffect, useRef, useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyIdOrThrow, NO_COMPANY } from "@/lib/company-scope";
import { buildTimestampForRunDate } from "@/lib/pcr-time";
import { toast } from "sonner";

export interface PCRTripData {
  id: string;
  leg_id: string | null;
  patient_id: string | null;
  run_date: string;
  truck_id: string | null;
  crew_id: string | null;
  company_id: string | null;
  status: string;
  pcr_status: string;
  pcr_type: string | null;
  trip_type: string | null;
  pickup_location: string | null;
  destination_location: string | null;
  scheduled_pickup_time: string | null;
  // Times
  dispatch_time: string | null;
  at_scene_time: string | null;
  patient_contact_time: string | null;
  arrived_pickup_at: string | null;
  left_scene_time: string | null;
  arrived_dropoff_at: string | null;
  loaded_at: string | null;
  dropped_at: string | null;
  in_service_time: string | null;
  // PCR fields
  attending_medic_id: string | null;
  attending_medic_name: string | null;
  attending_medic_cert: string | null;
  vitals_json: any[];
  assessment_json: any;
  physical_exam_json: any;
  equipment_used_json: any;
  signatures_json: any[];
  condition_on_arrival: any;
  sending_facility_json: any;
  hospital_outcome_json: any;
  medications_json: any[];
  procedures_json: any[];
  ga_nemsis_json: import("@/lib/nemsis/ga/pcr").GaPcrSnapshot;
  ga_source_medications_json?: unknown;
  ga_source_procedures_json?: unknown;
  iv_access_json: any[];
  airway_json: any;
  narrative: string | null;
  pcr_completed_at: string | null;
  pcr_submitted_by: string | null;
  chief_complaint: string | null;
  primary_impression: string | null;
  secondary_impressions: any[];
  medical_necessity_reason: string | null;
  level_of_consciousness: string | null;
  skin_condition: string | null;
  patient_position: string | null;
  transport_condition: string | null;
  disposition: string | null;
  crew_updated_fields: any[];
  loaded_miles: number | null;
  // New PCR fields
  vehicle_id: string | null;
  odometer_at_scene: number | null;
  odometer_at_destination: number | null;
  odometer_in_service: number | null;
  stretcher_placement: string | null;
  patient_mobility: string | null;
  isolation_precautions: any;
  necessity_notes: string | null;
  // Kickback fields
  kickback_reasons: string[];
  kickback_note: string | null;
  kicked_back_by: string | null;
  kicked_back_at: string | null;
  // ICD-10 and weight
  icd10_codes: string[];
  weight_lbs: number | null;
  // Unidentified emergency patient capture (NEMSIS-aligned, used when no patient on file)
  unidentified_patient_json: any;
  // Pertinent medical history (NEMSIS eHistory.08) — snapshot at time of transport
  pertinent_history: any;
  // Leg info (joined from scheduling_legs)
  leg_type: string | null;
  chair_time: string | null;
  // Patient info (joined)
  patient?: any;
  // Truck info (joined) — used to auto-fill vehicle_id in PCR
  truck_name?: string | null;
}

// Per-field debounce map — prevents editing one field from canceling a pending save for another
const fieldSaveTimers = new Map<string, ReturnType<typeof setTimeout>>();

export interface PCRTruckOrCrewChange {
  newTruckId: string | null;
  newCrewId: string | null;
  oldTruckId: string | null;
  oldCrewId: string | null;
}

export function usePCRData(
  tripId: string | null,
  onTruckOrCrewChanged: ((change: PCRTruckOrCrewChange) => void) | undefined = undefined,
  onRunCancelled: (() => void) | undefined = undefined,
) {
  const [trip, setTrip] = useState<PCRTripData | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [accessDeniedByRLS, setAccessDeniedByRLS] = useState(false);
  // The trip could not be read (offline, timeout). Never the same as "not assigned".
  const [loadError, setLoadError] = useState(false);
  // Saves that failed and are still unsaved — key -> payload to retry.
  const [failedSaves, setFailedSaves] = useState<Map<string, Record<string, any>>>(new Map());
  const failedSavesRef = useRef<Map<string, Record<string, any>>>(new Map());
  const tripRef = useRef<PCRTripData | null>(null);
  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const onChangeRef = useRef(onTruckOrCrewChanged);
  const onCancelledRef = useRef(onRunCancelled);
  const isAccessRevokedRef = useRef(false);
  useEffect(() => { onChangeRef.current = onTruckOrCrewChanged; }, [onTruckOrCrewChanged]);
  useEffect(() => { onCancelledRef.current = onRunCancelled; }, [onRunCancelled]);
  useEffect(() => { tripRef.current = trip; }, [trip]);

  const fetchTrip = useCallback(async () => {
    if (!tripId) { setLoading(false); return; }
    setLoadError(false);
    if (!tripRef.current) setLoading(true);
    // Creators have cross-tenant read; scope explicitly to the active company.
    let data: any = null;
    try {
      const scopedCompanyId = (await getActiveCompanyIdOrThrow()) ?? NO_COMPANY;
      const res = await supabase
        .from("trip_records")
        .select("*")
        .eq("id", tripId)
        .eq("company_id", scopedCompanyId)
        .maybeSingle();
      if (res.error) throw res.error;
      data = res.data;
    } catch {
      // A failed read says nothing about assignment: offer a retry instead.
      console.error("Trip record could not be loaded");
      setLoadError(true);
      setLoading(false);
      return;
    }

    if (data) {
      setAccessDeniedByRLS(false);
      // Fetch leg data for leg_type, chair_time, and one-off patient info
      let leg_type: string | null = null;
      let chair_time: string | null = null;
      let legRow: any = null;
      if (data.leg_id) {
        const { data: legData, error: legErr } = await supabase
          .from("scheduling_legs")
          .select("leg_type, chair_time, is_oneoff, oneoff_name, oneoff_weight_lbs, oneoff_mobility, oneoff_oxygen, oneoff_notes, oneoff_dob, oneoff_sex, oneoff_primary_payer, oneoff_member_id, oneoff_pickup_address, oneoff_dropoff_address")
          .eq("id", data.leg_id)
          .maybeSingle();
        if (legErr) {
          console.error("Scheduling leg fetch error for leg_id", data.leg_id, legErr);
        } else if (legData) {
          leg_type = legData.leg_type ?? null;
          chair_time = legData.chair_time ?? null;
          legRow = legData;
        }
      }

      // Fetch patient data — or build synthetic patient from one-off fields
      let patient = null;
      if (data.patient_id) {
        const { data: pData, error: pErr } = await supabase
          .from("patients")
          .select("*")
          .eq("id", data.patient_id)
          .maybeSingle();
        if (pErr) {
          console.error("Patient fetch error for patient_id", data.patient_id, pErr);
        }
        patient = pData;
      } else if (legRow?.is_oneoff) {
        // Fix 9: bh_*, wound_*, discharge_*, and sending_facility_* fields for one-off
        // runs are NOT included in this synthetic patient object. They are read directly
        // from the trip_records columns that createTripForRun materialized from the
        // scheduling_legs.oneoff_* fields (e.g. trip_records.bh_authorization_type,
        // trip_records.wound_type, trip_records.sending_facility_json). This is intentional:
        // the synthetic patient mirrors only fields the patient panel/PatientInfoCard
        // needs; clinical/billing fields live on the trip and are surfaced by the cards
        // that read them directly. Do not add bh_/wound_/discharge_ fields here.
        // Build a synthetic patient object from one-off scheduling leg fields
        const nameParts = (legRow.oneoff_name ?? "").split(" ");
        patient = {
          first_name: nameParts[0] || "Unknown",
          last_name: nameParts.slice(1).join(" ") || "",
          dob: legRow.oneoff_dob ?? null,
          sex: legRow.oneoff_sex ?? null,
          weight_lbs: legRow.oneoff_weight_lbs ?? null,
          mobility: legRow.oneoff_mobility ?? null,
          oxygen_required: legRow.oneoff_oxygen ?? false,
          primary_payer: legRow.oneoff_primary_payer ?? null,
          member_id: legRow.oneoff_member_id ?? null,
          pickup_address: legRow.oneoff_pickup_address ?? null,
          notes: legRow.oneoff_notes ?? null,
          // Fields that don't apply to one-off but PatientInfoCard checks
          auth_required: false,
          auth_expiration: null,
          bariatric: false,
          stair_chair_required: false,
          standing_order: false,
          secondary_payer: null,
          secondary_member_id: null,
        };
      } else {
        console.warn(`Trip ${tripId} has no patient_id, patient info card will be empty`);
      }

      // Fetch truck name so PCR can auto-fill the Vehicle / Unit # field
      let truck_name: string | null = null;
      if (data.truck_id) {
        const { data: tData, error: tErr } = await supabase
          .from("trucks")
          .select("name")
          .eq("id", data.truck_id)
          .maybeSingle();
        if (tErr) {
          console.error("Truck fetch error for truck_id", data.truck_id, tErr);
        } else if (tData) {
          truck_name = tData.name ?? null;
        }
      }

      setTrip({
        ...data,
        ga_source_medications_json: data.medications_json,
        ga_source_procedures_json: data.procedures_json,
        vitals_json: Array.isArray(data.vitals_json) ? data.vitals_json : [],
        assessment_json: data.assessment_json || {},
        physical_exam_json: data.physical_exam_json || {},
        equipment_used_json: data.equipment_used_json || {},
        signatures_json: Array.isArray(data.signatures_json) ? data.signatures_json : [],
        condition_on_arrival: data.condition_on_arrival || {},
        sending_facility_json: data.sending_facility_json || {},
        hospital_outcome_json: data.hospital_outcome_json || {},
        medications_json: Array.isArray(data.medications_json) ? data.medications_json : [],
        procedures_json: Array.isArray(data.procedures_json) ? data.procedures_json : [],
        iv_access_json: Array.isArray(data.iv_access_json) ? data.iv_access_json : [],
        airway_json: data.airway_json || {},
        secondary_impressions: Array.isArray(data.secondary_impressions) ? data.secondary_impressions : [],
        crew_updated_fields: Array.isArray(data.crew_updated_fields) ? data.crew_updated_fields : [],
        isolation_precautions: data.isolation_precautions || {},
        kickback_reasons: Array.isArray((data as any).kickback_reasons) ? (data as any).kickback_reasons : [],
        kickback_note: (data as any).kickback_note ?? null,
        kicked_back_by: (data as any).kicked_back_by ?? null,
        kicked_back_at: (data as any).kicked_back_at ?? null,
        icd10_codes: Array.isArray((data as any).icd10_codes) ? (data as any).icd10_codes : [],
        weight_lbs: (data as any).weight_lbs ?? null,
        unidentified_patient_json: (data as any).unidentified_patient_json || {},
        leg_type,
        chair_time,
        patient,
        truck_name,
      } as PCRTripData);
    } else {
      // Distinguish RLS denial from genuine not-found by probing audit_logs.
      // If an audit row exists for this trip id, the row exists in the DB but RLS
      // is hiding it from the current user.
      try {
        const { data: auditRow, error: probeErr } = await (supabase as any)
          .rpc("tenant_audit_logs")
          .select("id")
          .eq("record_id", tripId)
          .limit(1)
          .maybeSingle();
        if (probeErr) throw probeErr;
        setAccessDeniedByRLS(!!auditRow);
      } catch {
        console.error("RLS access probe failed");
        setAccessDeniedByRLS(false);
        setLoadError(true);
      }
    }
    setLoading(false);
  }, [tripId]);

  useEffect(() => { fetchTrip(); }, [fetchTrip]);

  // Realtime subscription on trip_records UPDATE for this tripId.
  // When truck_id or crew_id changes, notify caller via onTruckOrCrewChanged.
  // For any update, refresh local state from the payload's new row.
  useEffect(() => {
    if (!tripId) return;
    const channel = supabase
      .channel(`pcr-trip-${tripId}`)
      .on(
        "postgres_changes" as any,
        { event: "UPDATE", schema: "public", table: "trip_records", filter: `id=eq.${tripId}` },
        (payload: any) => {
          const newRow = payload?.new ?? {};
          const current = tripRef.current;
          const oldTruckId = current?.truck_id ?? null;
          const oldCrewId = current?.crew_id ?? null;
          const newTruckId = newRow.truck_id ?? null;
          const newCrewId = newRow.crew_id ?? null;
          const oldStatus = current?.status ?? null;
          const newStatus = newRow.status ?? null;

          // Merge incoming fields into local state so UI (e.g. patient_contact_time) reacts immediately.
          if (current) {
            setTrip({ ...current, ...newRow } as PCRTripData);
          }

          // Phase 3 — fire onRunCancelled when trip status transitions into a cancellation state.
          const cancelStates = new Set(["cancelled", "pending_cancellation"]);
          if (newStatus && cancelStates.has(newStatus) && oldStatus !== newStatus) {
            onCancelledRef.current?.();
          }

          if (oldTruckId !== newTruckId || oldCrewId !== newCrewId) {
            onChangeRef.current?.({ newTruckId, newCrewId, oldTruckId, oldCrewId });
          }
        }
      )
      .on(
        "postgres_changes" as any,
        { event: "DELETE", schema: "public", table: "trip_records", filter: `id=eq.${tripId}` },
        () => {
          onCancelledRef.current?.();
        }
      )
      .subscribe();
    channelRef.current = channel;
    return () => {
      supabase.removeChannel(channel);
      channelRef.current = null;
    };
  }, [tripId]);

  // Persist a write and track failures so the UI can never show a failed save as saved.
  // The user's typed value stays in local state; the payload is kept for retry.
  const persist = useCallback(async (key: string, payload: Record<string, any>, opts?: { silent?: boolean }) => {
    // A save counts only when the server confirms it stored the row. A thrown
    // request, an error, or a write that matched no row are all "not saved".
    let failed = false;
    try {
      const companyId = await getActiveCompanyIdOrThrow();
      const { data: written, error } = await supabase
        .from("trip_records")
        .update(payload)
        .eq("id", tripId ?? NO_COMPANY)
        .eq("company_id", companyId ?? NO_COMPANY)
        .select("id");
      failed = !!error || !written || written.length === 0;
    } catch {
      failed = true;
    }
    if (failed) {
      console.error("PCR auto-save failed");
      failedSavesRef.current.set(key, payload);
      setFailedSaves(new Map(failedSavesRef.current));
      if (!opts?.silent) {
        toast.error("Couldn't save your change", {
          description: "Your entry is still on screen but not saved yet. Check your connection and tap Retry.",
        });
      }
      return false;
    }
    if (failedSavesRef.current.delete(key)) {
      setFailedSaves(new Map(failedSavesRef.current));
    }
    return true;
  }, [tripId]);

  const updateField = useCallback(async (field: string, value: any) => {
    if (!tripId || !trip) return;
    if (isAccessRevokedRef.current) {
      toast.error("Your access to this PCR has been revoked, changes cannot be saved");
      return;
    }

    // Optimistic local update
    setTrip(prev => prev ? { ...prev, [field]: value, ...(field === "medications_json" ? { ga_source_medications_json: value } : field === "procedures_json" ? { ga_source_procedures_json: value } : {}) } : prev);

    // Mark as in_progress if was not_started
    const extraFields: Record<string, any> = {};
    if (trip.pcr_status === "not_started") {
      extraFields.pcr_status = "in_progress";
      setTrip(prev => prev ? { ...prev, pcr_status: "in_progress" } : prev);
    }

    // Per-field debounce — each field has its own independent timer
    const existingTimer = fieldSaveTimers.get(field);
    if (existingTimer) clearTimeout(existingTimer);
    setSaving(true);
    const timer = setTimeout(async () => {
      fieldSaveTimers.delete(field);
      await persist(field, { [field]: value, updated_at: new Date().toISOString(), ...extraFields });
      if (fieldSaveTimers.size === 0) setSaving(false);
    }, 500);
    fieldSaveTimers.set(field, timer);
  }, [tripId, trip, persist]);

  const updateMultipleFields = useCallback(async (fields: Record<string, any>) => {
    if (!tripId || !trip) return;
    if (isAccessRevokedRef.current) {
      toast.error("Your access to this PCR has been revoked, changes cannot be saved");
      return;
    }

    setTrip(prev => prev ? { ...prev, ...fields } : prev);

    const extraFields: Record<string, any> = {};
    if (trip.pcr_status === "not_started") {
      extraFields.pcr_status = "in_progress";
      setTrip(prev => prev ? { ...prev, pcr_status: "in_progress" } : prev);
    }

    // Use a composite key for multi-field saves
    const compositeKey = `__multi_${Object.keys(fields).sort().join("_")}`;
    const existingTimer = fieldSaveTimers.get(compositeKey);
    if (existingTimer) clearTimeout(existingTimer);
    setSaving(true);
    const timer = setTimeout(async () => {
      fieldSaveTimers.delete(compositeKey);
      await persist(compositeKey, { ...fields, updated_at: new Date().toISOString(), ...extraFields });
      if (fieldSaveTimers.size === 0) setSaving(false);
    }, 500);
    fieldSaveTimers.set(compositeKey, timer);
  }, [tripId, trip, persist]);

  // Record a time event and also push status to trip_records for realtime dispatch
  // Idempotency guard: if field already has a value, do not overwrite (prevents double-taps)
  const recordTime = useCallback(async (timeField: string, statusUpdate?: string): Promise<boolean> => {
    if (!tripId) return false;
    if (isAccessRevokedRef.current) {
      toast.error("Your access to this PCR has been revoked, changes cannot be saved");
      return false;
    }
    // Idempotency: if the field already has a value, skip
    if (trip && (trip as any)[timeField] != null) return true;
    const now = buildTimestampForRunDate(trip?.run_date);
    const { data: { user } } = await supabase.auth.getUser();
    const updates: Record<string, any> = {
      [timeField]: now,
      updated_at: now,
    };
    if (statusUpdate) {
      updates.status = statusUpdate;
      updates.updated_by = user?.id ?? null;
    }
    if (trip?.pcr_status === "not_started") updates.pcr_status = "in_progress";

    setTrip(prev => prev ? { ...prev, [timeField]: now, ...(statusUpdate ? { status: statusUpdate } : {}), pcr_status: prev.pcr_status === "not_started" ? "in_progress" : prev.pcr_status } : prev);

    const prevStatus = trip?.status;
    const prevPcrStatus = trip?.pcr_status;
    const ok = await persist(timeField, updates, { silent: true });
    if (!ok) {
      // Roll everything back so the crew never believes the time was recorded.
      setTrip(prev => prev ? { ...prev, [timeField]: null, ...(statusUpdate ? { status: prevStatus } : {}), pcr_status: prevPcrStatus } as PCRTripData : prev);
      failedSavesRef.current.delete(timeField);
      setFailedSaves(new Map(failedSavesRef.current));
      toast.error("Time not recorded", {
        description: "It didn't reach the server, so it was not saved. Check your connection and tap it again.",
      });
    }
    return ok;
  }, [tripId, trip, persist]);

  // Retry every save that previously failed. Used by the "unsaved changes" banner.
  const retryFailedSaves = useCallback(async () => {
    if (!tripId) return;
    const entries = Array.from(failedSavesRef.current.entries());
    if (entries.length === 0) return;
    setSaving(true);
    let allOk = true;
    for (const [key, payload] of entries) {
      const ok = await persist(key, { ...payload, updated_at: new Date().toISOString() });
      if (!ok) allOk = false;
    }
    setSaving(false);
    if (allOk) toast.success("All changes saved");
  }, [tripId, persist]);

  const markAccessRevoked = useCallback(() => {
    isAccessRevokedRef.current = true;
  }, []);

  const unsavedFieldCount = failedSaves.size;
  // Column names whose latest value is on screen but not stored.
  const unsavedFields = useMemo(() => {
    const names = new Set<string>();
    failedSaves.forEach((payload) => Object.keys(payload).forEach((k) => {
      if (k !== "updated_at" && k !== "updated_by") names.add(k);
    }));
    return names;
  }, [failedSaves]);

  return { trip, loading, loadError, saving, accessDeniedByRLS, unsavedFieldCount, unsavedFields, retryFailedSaves, updateField, updateMultipleFields, recordTime, refetch: fetchTrip, markAccessRevoked };
}

