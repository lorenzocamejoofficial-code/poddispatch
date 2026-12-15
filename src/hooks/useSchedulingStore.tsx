import { createContext, useContext, useState, useCallback, useEffect, ReactNode, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { useSimulationSession } from "@/hooks/useSimulationSession";
import { getLocalToday } from "@/lib/local-date";
import { usePatientTimeStats } from "@/hooks/usePatientTimeStats";
import { suggestReturnPickup, EMPTY_STATS } from "@/lib/patient-time-prediction";
import { deriveRecurringLegTypes } from "@/lib/leg-location-types";

/* ── Shared types ── */
export interface LegDisplay {
  id: string;
  patient_name: string;
  patient_id: string;
  patient_weight: number | null;
  patient_status: string;
  leg_type: string;
  pickup_time: string | null;
  chair_time: string | null;
  pickup_location: string;
  destination_location: string;
  /** Optional facility links (one-off form v1); null = free-text/home. */
  pickup_facility_id?: string | null;
  destination_facility_id?: string | null;
  trip_type: string;
  estimated_duration_minutes: number | null;
  notes: string | null;
  assigned_truck_id: string | null;
  slot_order: number | null;
  slot_status: string;
  /** trip_records.status for this leg's trip, if one exists. */
  trip_status?: string | null;
  // exception override fields
  exception_pickup_time?: string | null;
  exception_pickup_location?: string | null;
  exception_destination_location?: string | null;
  exception_notes?: string | null;
  has_exception?: boolean;
  // safety fields
  patient_mobility?: string | null;
  patient_stairs_required?: string | null;
  patient_stair_chair_required?: boolean | null;
  patient_oxygen_required?: boolean | null;
  patient_oxygen_lpm?: number | null;
  patient_special_equipment?: string | null;
  patient_bariatric?: boolean | null;
  // one-off fields
  is_oneoff?: boolean;
  /** scheduling_legs.service_level (read-only; used by advisory truck suggestions). */
  service_level?: string | null;
}

export interface PatientOption {
  id: string;
  name: string;
  weight: number | null;
  status: string;
  pickup_address: string | null;
  dropoff_facility: string | null;
  chair_time: string | null;
  run_duration_minutes: number | null;
  schedule_days: string | null;
  notes: string | null;
  transport_type: string;
  recurrence_start_date: string | null;
  recurrence_end_date: string | null;
  recurrence_days: number[] | null;
  chair_time_duration_hours: number | null;
  chair_time_duration_minutes: number | null;
  location_type: string | null;
  /** Safety-matrix inputs (read-only; used by the advisory impact check). */
  mobility?: string | null;
  stairs_required?: string | null;
  stair_chair_required?: boolean | null;
  oxygen_required?: boolean | null;
  oxygen_lpm?: number | null;
  special_equipment_required?: string | null;
  bariatric?: boolean | null;
}

export interface TruckOption { id: string; name: string; }

export interface CrewDisplay {
  id: string;
  truck_id: string;
  member1_name: string | null;
  member2_name: string | null;
  member3_name: string | null;
}

export interface LegFormState {
  patient_id: string;
  pickup_time: string;
  chair_time: string;
  pickup_location: string;
  destination_location: string;
  trip_type: string;
  estimated_duration_minutes: string;
  notes: string;
  service_level: string;
}

const emptyForm: LegFormState = {
  patient_id: "", pickup_time: "", chair_time: "",
  pickup_location: "", destination_location: "",
  trip_type: "dialysis", estimated_duration_minutes: "",
  notes: "", service_level: "BLS",
};

/* ── Helper: check if a weekday matches schedule_days ── */
export function matchesScheduleDay(date: string, scheduleDays: string | null, recurrenceDays?: number[] | null): boolean {
  const d = new Date(date + "T12:00:00");
  const dayOfWeek = d.getDay();
  // Check custom recurrence_days first (array of day numbers 1-6)
  if (recurrenceDays && recurrenceDays.length > 0) {
    return recurrenceDays.includes(dayOfWeek);
  }
  if (!scheduleDays) return false;
  if (scheduleDays === "MWF") return [1, 3, 5].includes(dayOfWeek);
  if (scheduleDays === "TTS") return [2, 4, 6].includes(dayOfWeek);
  return false;
}

/* ── Helper: subtract minutes from a time string ── */
function subtractMinutes(time: string, minutes: number): string {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m - minutes;
  const adjTotal = total < 0 ? total + 1440 : total;
  return `${String(Math.floor(adjTotal / 60)).padStart(2, "0")}:${String(adjTotal % 60).padStart(2, "0")}`;
}

/* ── Context shape ── */
interface SchedulingStore {
  selectedDate: string;
  setSelectedDate: (d: string) => void;

  legs: LegDisplay[];
  patients: PatientOption[];
  trucks: TruckOption[];
  crews: CrewDisplay[];
  loading: boolean;

  legForm: LegFormState;
  setLegForm: (f: LegFormState | ((prev: LegFormState) => LegFormState)) => void;
  resetLegForm: () => void;
  pendingLegType: "A" | "B" | null;
  setPendingLegType: (t: "A" | "B" | null) => void;
  dialogOpen: boolean;
  setDialogOpen: (o: boolean) => void;

  addingLeg: { truckId: string; legId: string } | null;
  setAddingLeg: (v: { truckId: string; legId: string } | null) => void;

  refresh: () => void;
  refreshTrucks: () => void;
  autoGenerateLegs: () => Promise<number>;
  // Optimistic: directly mutate legs state without a network round-trip
  optimisticUpdateLegs: (updater: (prev: LegDisplay[]) => LegDisplay[]) => void;
  /**
   * Reset all tenant-scoped state to its initial empty shape. Called when
   * the active company changes (multi-membership users switching tenants)
   * to prevent prior-tenant rows from leaking through realtime channels
   * or stale React state. Today switchCompany() does a hard window
   * reload so this is belt-and-braces, but exposing reset() lets callers
   * (e.g. a future SPA-style switch) wipe state without a full reload.
   */
  reset: () => void;
}

const SchedulingContext = createContext<SchedulingStore | undefined>(undefined);

export function SchedulingProvider({ children }: { children: ReactNode }) {
  const [selectedDate, setSelectedDate] = useState(getLocalToday());
  const [legs, setLegs] = useState<LegDisplay[]>([]);
  const [patients, setPatients] = useState<PatientOption[]>([]);
  const returnTimeStats = usePatientTimeStats(patients.map(p => p.id));
  const [trucks, setTrucks] = useState<TruckOption[]>([]);
  const [crews, setCrews] = useState<CrewDisplay[]>([]);
  const [loading, setLoading] = useState(true);

  const [legForm, setLegForm] = useState<LegFormState>(emptyForm);
  const [pendingLegType, setPendingLegType] = useState<"A" | "B" | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [addingLeg, setAddingLeg] = useState<{ truckId: string; legId: string } | null>(null);

  const resetLegForm = useCallback(() => setLegForm(emptyForm), []);
  // Seeds/bulk creates bump this token; refetch so the board shows the new runs.
  const { refreshToken } = useSimulationSession();

  // Refreshes overlap (realtime events, explicit refresh after a save). Only the
  // most recently started read may write state, or an older read that finishes
  // last puts the pre-save rows back on screen.
  const legsSeq = useRef(0);
  const crewsSeq = useRef(0);

  const fetchLegs = useCallback(async () => {
    const seq = ++legsSeq.current;
    const tripScopeCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const [{ data }, { data: slots }, { data: exceptions }, { data: tripRows }] = await Promise.all([
      supabase
        .from("scheduling_legs")
        .select("*, patient:patients!scheduling_legs_patient_id_fkey(first_name, last_name, weight_lbs, status, mobility, stairs_required, stair_chair_required, oxygen_required, oxygen_lpm, special_equipment_required, bariatric), is_oneoff, oneoff_name, oneoff_weight_lbs, oneoff_mobility, oneoff_oxygen, oneoff_notes")
        .eq("company_id", tripScopeCompanyId)
        .eq("run_date", selectedDate)
        .order("pickup_time"),
      supabase
        .from("truck_run_slots")
        .select("leg_id, truck_id, slot_order, status")
        .eq("company_id", tripScopeCompanyId)
        .eq("run_date", selectedDate),
      supabase
        .from("leg_exceptions")
        .select("*")
        .eq("run_date", selectedDate),
      supabase
        .from("trip_records")
        .select("leg_id, pcr_status, status")
        .eq("company_id", tripScopeCompanyId)
        .eq("run_date", selectedDate),
    ]);

    // A run is "completed" only when its PCR has been submitted
    const completedLegIds = new Set((tripRows ?? []).filter((t: any) => t.pcr_status === "submitted").map((t: any) => t.leg_id).filter(Boolean));
    // Real trip_records.status per leg, so the board labels match Trips & Clinical.
    const tripStatusByLeg = new Map((tripRows ?? []).filter((t: any) => t.leg_id).map((t: any) => [t.leg_id, t.status as string]));

    // Auto-sync: mark any pending slots as completed if their trip is done
    const slotsToSync = (slots ?? []).filter((s: any) =>
      completedLegIds.has(s.leg_id) && (s as any).status === "pending"
    );
    if (slotsToSync.length > 0) {
      // Fire-and-forget background sync
      Promise.all(slotsToSync.map((s: any) =>
        supabase.from("truck_run_slots").update({ status: "completed" } as any).eq("leg_id", s.leg_id).eq("run_date", selectedDate)
      ));
    }

    const slotMap = new Map((slots ?? []).map((s) => [s.leg_id, { truck_id: s.truck_id, slot_order: s.slot_order, status: completedLegIds.has(s.leg_id) ? "completed" : ((s as any).status ?? "pending") }]));
    const exceptionMap = new Map((exceptions ?? []).map((e: any) => [e.scheduling_leg_id, e]));

    if (seq !== legsSeq.current) return;
    setLegs(
      (data ?? []).map((l: any) => {
        const exc = exceptionMap.get(l.id);
        const slot = slotMap.get(l.id);
        const isOneoff = l.is_oneoff ?? false;
        return {
          id: l.id,
          patient_name: isOneoff ? (l.oneoff_name ?? "One-Off") : (l.patient ? `${l.patient.first_name} ${l.patient.last_name}` : "Unknown"),
          patient_id: l.patient_id ?? "",
          patient_weight: isOneoff ? (l.oneoff_weight_lbs ?? null) : (l.patient?.weight_lbs ?? null),
          patient_status: isOneoff ? "active" : (l.patient?.status ?? "active"),
          leg_type: l.leg_type,
          pickup_time: exc?.pickup_time ?? l.pickup_time,
          chair_time: l.chair_time,
          pickup_location: exc?.pickup_location ?? l.pickup_location,
          destination_location: exc?.destination_location ?? l.destination_location,
          trip_type: l.trip_type,
          estimated_duration_minutes: l.estimated_duration_minutes,
          notes: exc?.notes !== undefined ? exc.notes : l.notes,
          assigned_truck_id: slot?.truck_id ?? null,
          slot_order: slot?.slot_order ?? null,
          slot_status: slot?.status ?? "pending",
          trip_status: tripStatusByLeg.get(l.id) ?? null,
          exception_pickup_time: exc?.pickup_time ?? null,
          exception_pickup_location: exc?.pickup_location ?? null,
          exception_destination_location: exc?.destination_location ?? null,
          exception_notes: exc?.notes ?? null,
          has_exception: !!exc,
          // Safety-relevant patient fields
          patient_mobility: isOneoff ? (l.oneoff_mobility ?? null) : (l.patient?.mobility ?? null),
          patient_stairs_required: l.patient?.stairs_required ?? null,
          patient_stair_chair_required: l.patient?.stair_chair_required ?? null,
          patient_oxygen_required: isOneoff ? (l.oneoff_oxygen ?? null) : (l.patient?.oxygen_required ?? null),
          patient_oxygen_lpm: l.patient?.oxygen_lpm ?? null,
          patient_special_equipment: l.patient?.special_equipment_required ?? null,
          patient_bariatric: l.patient?.bariatric ?? null,
          is_oneoff: isOneoff,
          service_level: l.service_level ?? null,
          pickup_facility_id: l.pickup_facility_id ?? null,
          destination_facility_id: l.destination_facility_id ?? null,
        };
      })
    );
  }, [selectedDate]);

  const fetchOptions = useCallback(async () => {
    // Creators have cross-tenant read on trucks; scope explicitly to the active company.
    const scopedCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const [{ data: p }, { data: t }] = await Promise.all([
      supabase.from("patients").select("id, first_name, last_name, weight_lbs, status, pickup_address, dropoff_facility, chair_time, run_duration_minutes, schedule_days, notes, transport_type, recurrence_start_date, recurrence_end_date, recurrence_days, chair_time_duration_hours, chair_time_duration_minutes, location_type, mobility, stairs_required, stair_chair_required, oxygen_required, oxygen_lpm, special_equipment_required, bariatric").eq("company_id", scopedCompanyId).order("last_name"),
      supabase.from("trucks").select("id, name").eq("company_id", scopedCompanyId).eq("active", true).order("name"),
    ]);
    setPatients((p ?? []).map((x: any) => ({
      id: x.id,
      name: `${x.first_name} ${x.last_name}`,
      weight: x.weight_lbs,
      status: x.status,
      pickup_address: x.pickup_address,
      dropoff_facility: x.dropoff_facility,
      chair_time: x.chair_time,
      run_duration_minutes: x.run_duration_minutes,
      schedule_days: x.schedule_days,
      notes: x.notes,
      transport_type: x.transport_type ?? "dialysis",
      recurrence_start_date: x.recurrence_start_date,
      recurrence_end_date: x.recurrence_end_date,
      recurrence_days: x.recurrence_days ?? null,
      chair_time_duration_hours: x.chair_time_duration_hours ?? null,
      chair_time_duration_minutes: x.chair_time_duration_minutes ?? null,
      location_type: x.location_type ?? null,
      mobility: x.mobility ?? null,
      stairs_required: x.stairs_required ?? null,
      stair_chair_required: x.stair_chair_required ?? null,
      oxygen_required: x.oxygen_required ?? null,
      oxygen_lpm: x.oxygen_lpm ?? null,
      special_equipment_required: x.special_equipment_required ?? null,
      bariatric: x.bariatric ?? null,
    })));
    setTrucks((t ?? []).map((x: any) => ({ id: x.id, name: x.name })));
  }, []);

  const fetchCrews = useCallback(async () => {
    const seq = ++crewsSeq.current;
    const scopedCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const { data } = await supabase
      .from("crews")
      .select("id, truck_id, member1:profiles!crews_member1_id_fkey(full_name), member2:profiles!crews_member2_id_fkey(full_name), member3:profiles!crews_member3_id_fkey(full_name)")
      .eq("company_id", scopedCompanyId)
      .eq("active_date", selectedDate);
    if (seq !== crewsSeq.current) return;
    setCrews((data ?? []).map((c: any) => ({
      id: c.id,
      truck_id: c.truck_id,
      member1_name: c.member1?.full_name ?? null,
      member2_name: c.member2?.full_name ?? null,
      member3_name: c.member3?.full_name ?? null,
    })));
  }, [selectedDate]);

  const refresh = useCallback(() => {
    fetchLegs();
    fetchCrews();
  }, [fetchLegs, fetchCrews]);

  const refreshTrucks = useCallback(() => {
    fetchOptions();
  }, [fetchOptions]);

  const autoGenerateLegs = useCallback(async (): Promise<number> => {
    // Resolve company_id for RLS and tenant scoping
    const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const { data: dwellSettings } = await supabase.from("company_settings").select("default_dwell_minutes").eq("company_id", companyId).maybeSingle();

    // Get active patients with recurring transport whose schedule matches selectedDate
    const eligible = patients.filter((p) => {
      if (p.status !== "active") return false;
      if (p.transport_type === "adhoc") return false;
      if (!matchesScheduleDay(selectedDate, p.schedule_days, p.recurrence_days)) return false;
      if (!p.pickup_address || !p.dropoff_facility) return false;
      if (p.recurrence_start_date && selectedDate < p.recurrence_start_date) return false;
      if (p.recurrence_end_date && selectedDate > p.recurrence_end_date) return false;
      return true;
    });

    if (eligible.length === 0) return 0;

    // Fetch per-weekday overrides for the eligible patients on the selectedDate's weekday.
    const weekday = new Date(selectedDate + "T12:00:00").getDay();
    const eligibleIds = eligible.map((p) => p.id);
    const { data: overrideRows } = await supabase
      .from("patient_schedule_overrides" as any)
      .select("patient_id, chair_time, duration_hours, duration_minutes")
      .eq("company_id", companyId)
      .in("patient_id", eligibleIds)
      .eq("weekday", weekday);
    const overrideMap = new Map<string, { chair_time: string | null; duration_hours: number | null; duration_minutes: number | null }>();
    for (const r of (overrideRows ?? []) as any[]) {
      overrideMap.set(r.patient_id, {
        chair_time: r.chair_time,
        duration_hours: r.duration_hours,
        duration_minutes: r.duration_minutes,
      });
    }

    const { data: existingLegs } = await supabase
      .from("scheduling_legs")
      .select("patient_id, leg_type")
      .eq("company_id", companyId)
      .eq("run_date", selectedDate);

    const existingMap = new Map<string, Set<string>>();
    for (const l of existingLegs ?? []) {
      if (!existingMap.has(l.patient_id)) existingMap.set(l.patient_id, new Set());
      existingMap.get(l.patient_id)!.add(l.leg_type);
    }

    const { data: facilityRows } = await supabase
      .from("facilities")
      .select("name, facility_type")
      .eq("company_id", companyId);
    const facilityTypeMap = new Map<string, string>();
    for (const f of (facilityRows ?? []) as any[]) if (f.name && f.facility_type) facilityTypeMap.set(f.name, f.facility_type);

    const newLegs: any[] = [];
    let patientsAdded = 0;

    for (const p of eligible) {
      const existingLegTypes = existingMap.get(p.id) ?? new Set();
      // Issue #4: Use patient's actual transport_type instead of collapsing to "outpatient"
      const tripType = p.transport_type === "adhoc" ? "outpatient" : p.transport_type;
      const duration = p.run_duration_minutes ?? 30;

      // Apply per-day override if present, otherwise fall back to patient default.
      const ovr = overrideMap.get(p.id);
      const chairTime = (ovr?.chair_time ?? p.chair_time) ?? null;

      // Issue #3: Use patient-specific treatment duration when available.
      // Per-day override wins; otherwise use patient default; otherwise transport-type default.
      const baseTreatmentMinutes = ((p.chair_time_duration_hours ?? 0) * 60) + (p.chair_time_duration_minutes ?? 0);
      const overrideTreatmentMinutes = ovr
        ? ((ovr.duration_hours ?? 0) * 60) + (ovr.duration_minutes ?? 0)
        : 0;
      const treatmentMinutes = overrideTreatmentMinutes > 0 ? overrideTreatmentMinutes : baseTreatmentMinutes;
      const returnSuggestion = suggestReturnPickup({
        chairTime, aLegDropTime: chairTime, turnaround: returnTimeStats.get(p.id)?.turnaround ?? EMPTY_STATS.turnaround,
        plannedChairMinutes: treatmentMinutes, bufferMinutes: 0,
        transportType: p.transport_type, dwellDefaults: dwellSettings?.default_dwell_minutes,
      });

      // Origin/destination types from the actual sites and transport kind
      // (CMS Pub. 100-04 Ch. 15 §30.A); unknown stays null so the gate blocks.
      const legTypes = deriveRecurringLegTypes({
        transportType: p.transport_type,
        patientLocationType: p.location_type,
        pickupAddress: p.pickup_address,
        dropoffFacility: p.dropoff_facility,
        facilityTypeMap,
      });

      let addedAny = false;

      if (!existingLegTypes.has("A")) {
        const pickupTime = chairTime ? subtractMinutes(chairTime, duration) : null;
        newLegs.push({
          patient_id: p.id,
          leg_type: "A",
          pickup_time: pickupTime,
          chair_time: chairTime,
          pickup_location: p.pickup_address!,
          destination_location: p.dropoff_facility!,
          trip_type: tripType,
          estimated_duration_minutes: duration,
          notes: p.notes || null,
          run_date: selectedDate,
          company_id: companyId,
          origin_type: legTypes.aOrigin,
          destination_type: legTypes.aDestination,
          service_level: "BLS",
        });
        addedAny = true;
      }

      // Auto B-leg for ALL transport types
      if (!existingLegTypes.has("B")) {
        const bPickupTime = typeof returnSuggestion.value === "string" ? returnSuggestion.value : null;
        newLegs.push({
          patient_id: p.id,
          leg_type: "B",
          pickup_time: bPickupTime,
          chair_time: null,
          pickup_location: p.dropoff_facility!,
          destination_location: p.pickup_address!,
          trip_type: tripType,
          estimated_duration_minutes: duration,
          notes: p.notes || null,
          run_date: selectedDate,
          company_id: companyId,
          origin_type: legTypes.bOrigin,
          destination_type: legTypes.bDestination,
          service_level: "BLS",
        });
        addedAny = true;
      }

      if (addedAny) patientsAdded++;
    }

    if (newLegs.length === 0) return 0;

    const { error } = await supabase.from("scheduling_legs").insert(newLegs as any);
    if (error) {
      console.error("Auto-generate error:", error);
      return 0;
    }

    await fetchLegs();
    return patientsAdded;
  }, [patients, selectedDate, fetchLegs, returnTimeStats]);

  useEffect(() => {
    setLoading(true);
    Promise.all([fetchLegs(), fetchOptions(), fetchCrews()]).finally(() => setLoading(false));

    // Debounce realtime bursts so a flurry of row changes triggers one refetch, not many.
    let legsT: ReturnType<typeof setTimeout> | null = null;
    let crewsT: ReturnType<typeof setTimeout> | null = null;
    let optionsT: ReturnType<typeof setTimeout> | null = null;
    const dbLegs = () => { if (legsT) clearTimeout(legsT); legsT = setTimeout(() => fetchLegs(), 500); };
    const dbCrews = () => { if (crewsT) clearTimeout(crewsT); crewsT = setTimeout(() => fetchCrews(), 500); };
    const dbOptions = () => { if (optionsT) clearTimeout(optionsT); optionsT = setTimeout(() => fetchOptions(), 500); };

    let channel: ReturnType<typeof supabase.channel> | null = null;
    (async () => {
      const { data: companyId } = await supabase.rpc("get_my_company_id");
      const f = companyId ? `company_id=eq.${companyId}` : undefined;

      channel = supabase
        .channel(`scheduling-realtime-${selectedDate}`)
        .on("postgres_changes", { event: "*", schema: "public", table: "scheduling_legs", filter: f }, dbLegs)
        .on("postgres_changes", { event: "*", schema: "public", table: "truck_run_slots", filter: f }, dbLegs)
        .on("postgres_changes", { event: "*", schema: "public", table: "leg_exceptions" }, dbLegs)
        .on("postgres_changes", { event: "*", schema: "public", table: "trip_records", filter: f }, dbLegs)
        .on("postgres_changes", { event: "*", schema: "public", table: "crews", filter: f }, dbCrews)
        .on("postgres_changes", { event: "*", schema: "public", table: "truck_availability", filter: f }, dbCrews)
        .on("postgres_changes", { event: "*", schema: "public", table: "trucks", filter: f }, dbOptions)
        .on("postgres_changes", { event: "*", schema: "public", table: "patients", filter: f }, () => { dbOptions(); dbLegs(); })
        .subscribe();
    })();

    return () => {
      if (legsT) clearTimeout(legsT);
      if (crewsT) clearTimeout(crewsT);
      if (optionsT) clearTimeout(optionsT);
      if (channel) supabase.removeChannel(channel);
    };
  }, [selectedDate, fetchLegs, fetchOptions, fetchCrews, refreshToken]);

  const optimisticUpdateLegs = useCallback(
    (updater: (prev: LegDisplay[]) => LegDisplay[]) => setLegs(updater),
    []
  );

  const reset = useCallback(() => {
    setSelectedDate(getLocalToday());
    setLegs([]);
    setPatients([]);
    setTrucks([]);
    setCrews([]);
    setLoading(true);
    setLegForm(emptyForm);
    setPendingLegType(null);
    setDialogOpen(false);
    setAddingLeg(null);
  }, []);

  return (
    <SchedulingContext.Provider
      value={{
        selectedDate, setSelectedDate,
        legs, patients, trucks, crews, loading,
        legForm, setLegForm, resetLegForm,
        pendingLegType, setPendingLegType,
        dialogOpen, setDialogOpen,
        addingLeg, setAddingLeg,
        refresh, refreshTrucks, autoGenerateLegs,
        optimisticUpdateLegs,
        reset,
      }}
    >
      {children}
    </SchedulingContext.Provider>
  );
}

export function useSchedulingStore() {
  const ctx = useContext(SchedulingContext);
  if (!ctx) throw new Error("useSchedulingStore must be used within SchedulingProvider");
  return ctx;
}
