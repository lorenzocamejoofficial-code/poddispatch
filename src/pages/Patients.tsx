import { normalizePayerClass } from "@/lib/payer-class";
import { InsurancePlanPicker } from "@/components/patients/InsurancePlanPicker";
import { IntakeAxes, IntakeFieldError } from "@/components/patients/IntakeAxes";
import { intakeAxes, missingIntakeFields } from "@/lib/intake-axis-policy";
import { normalizePayerKey } from "@/lib/payer-vocabulary";
import { useEffect, useState, useMemo } from "react";
import { useSearchParams, useLocation, useNavigate } from "react-router-dom";
import { format, addDays, differenceInDays, parseISO } from "date-fns";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { useAuth } from "@/hooks/useAuth";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Plus, Search, Pencil, Trash2, Zap, Clock, AlertTriangle, ShieldCheck, Loader2, Bookmark, BookmarkCheck, FlaskConical } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Collapsible, CollapsibleTrigger, CollapsibleContent } from "@/components/ui/collapsible";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PCRTooltip } from "@/components/pcr/PCRTooltip";
import { normalizePhone } from "@/lib/phone";
import { isValidNpi, NPI_INVALID_MESSAGE } from "@/lib/npi-luhn";
import { ADMIN_TOOLTIPS } from "@/lib/admin-tooltips";
import { toast } from "sonner";
import type { Tables, Database } from "@/integrations/supabase/types";
import { PatientStatusBadge } from "@/components/patients/PatientStatusBadge";
import { FacilityDropdown } from "@/components/patients/FacilityDropdown";
import { FacilitySelect } from "@/components/patients/FacilitySelect";
import { getEarliestBLegPickup, isBLegTooEarly } from "@/lib/dialysis-validation";
import { DocumentAttachments } from "@/components/documents/DocumentAttachments";
import { PcsDocumentStatus } from "@/components/patients/PcsDocumentStatus";
import { TablePagination } from "@/components/ui/table-pagination";
import { PatientScheduleOverridesEditor, saveScheduleOverrides, type ScheduleOverride } from "@/components/patients/PatientScheduleOverridesEditor";
import { ICD10Picker } from "@/components/pcr/ICD10Picker";
import { useFocusScroll } from "@/lib/use-focus-scroll";
import { UpstreamReadinessPanel } from "@/components/billing/UpstreamReadinessPanel";
import { downloadCSV } from "@/lib/csv-export";
import { logAuditEvent } from "@/lib/audit-logger";
import { findPatientDuplicate } from "@/lib/patient-duplicates";
import { useCompanyName } from "@/hooks/useCompanyName";
import { PatientViewDialog } from "@/components/patients/PatientViewDialog";
import { InsuranceToolsHeader } from "@/components/patients/InsuranceToolsHeader";
import { eligibilityReady, loadElectronicBillingStatus } from "@/lib/electronic-billing-status";
import { ClaimTimelineDrawer } from "@/components/billing/ClaimTimelineDrawer";
import { Download } from "lucide-react";
import { useDwellDefaults } from "@/hooks/useDwellDefaults";
import { usePatientTimeStats } from "@/hooks/usePatientTimeStats";
import { TimeSuggestionChip } from "@/components/scheduling/TimeSuggestionChip";
import { EMPTY_STATS, suggestReturnPickup } from "@/lib/patient-time-prediction";
import {
  CHIEF_COMPLAINT_GROUPS,
  PRIMARY_IMPRESSION_GROUPS,
  MEDICAL_NECESSITY_REASONS,
  BH_AUTHORIZATION_TYPES,
  WOUND_TYPES,
  PRESSURE_ULCER_STAGES,
  TRANSPORT_TYPE_DEFAULTS,
  getMissingPatientRequirements,
  formatOtherDisplay,
} from "@/lib/pcr-dropdowns";

type Patient = Tables<"patients">;
type PatientStatus = Database["public"]["Enums"]["patient_status"];

const STATUS_OPTIONS: { value: PatientStatus; label: string }[] = [
  { value: "active", label: "Active" },
  { value: "in_hospital", label: "In Hospital" },
  { value: "out_of_hospital", label: "Out of Hospital" },
  { value: "vacation", label: "Vacation" },
  { value: "paused", label: "Paused" },
];

const SCHEDULE_DAY_OPTIONS = [
  { value: "MWF", label: "Mon / Wed / Fri", days: [1, 3, 5] },
  { value: "TTS", label: "Tue / Thu / Sat", days: [2, 4, 6] },
];

const CUSTOM_DAY_OPTIONS = [
  { value: 1, label: "Mon" },
  { value: 2, label: "Tue" },
  { value: 3, label: "Wed" },
  { value: 4, label: "Thu" },
  { value: 5, label: "Fri" },
  { value: 6, label: "Sat" },
];

type TransportType = "dialysis" | "outpatient" | "private_pay" | "psych_transport" | "wound_care" | "ift" | "discharge";


function computeActiveWeekdays(transportType: string, scheduleDays: string, recurrenceDays: number[]): number[] {
  if (transportType === "dialysis") {
    if (scheduleDays === "MWF") return [1, 3, 5];
    if (scheduleDays === "TTS") return [2, 4, 6];
    return [];
  }
  return recurrenceDays ?? [];
}

export default function Patients() {
  useFocusScroll();
  const { activeCompanyId, role, isSystemCreator } = useAuth();
  const [pcsDocRefresh, setPcsDocRefresh] = useState(0);
  const { companyName } = useCompanyName();
  const [patients, setPatients] = useState<Patient[]>([]);
  const [viewPatient, setViewPatient] = useState<Patient | null>(null);
  const [viewInitialTab, setViewInitialTab] = useState<"coverage" | undefined>(undefined);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [templatesView, setTemplatesView] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dupWarning, setDupWarning] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Patient | null>(null);
  const dwellDefaults = useDwellDefaults();
  const patientTimeStats = usePatientTimeStats([editing?.id]);

  // Selection state
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Single-delete state
  const [deleteTarget, setDeleteTarget] = useState<Patient | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Bulk-delete state
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bLegWarnings, setBLegWarnings] = useState<{ pickup_time: string; run_date: string; earliest: string }[]>([]);

  // Eligibility check state
  const [clearinghouseConfigured, setClearinghouseConfigured] = useState(false);
  const [checkingEligibility, setCheckingEligibility] = useState<string | null>(null);
  const [eligibilityResults, setEligibilityResults] = useState<Map<string, { is_eligible: boolean | null; checked_at: string; summary: string }>>(new Map());
  const canCheckEligibility = ["owner", "creator", "manager", "biller"].includes(role ?? "");

  // Per-day chair time / duration overrides (optional)
  const [scheduleOverrides, setScheduleOverrides] = useState<ScheduleOverride[]>([]);

  const [form, setForm] = useState({
    first_name: "", last_name: "", dob: "", phone: "", sex: "",
    race: "", ethnicity: "",
    pickup_address: "", dropoff_facility: "", chair_time: "",
    run_duration_minutes: "", schedule_days: "" as "" | "MWF" | "TTS",
    weight_lbs: "", notes: "", status: "active" as PatientStatus,
    transport_type: "dialysis" as TransportType,
    recurrence_start_date: "", recurrence_end_date: "",
    no_end_date: true,
    mobility: "ambulatory", oxygen_required: false, bariatric: false,
    standing_order: false, special_handling: "",
    primary_payer: "", secondary_payer: "", member_id: "", secondary_member_id: "",
    secondary_group_number: "", secondary_payer_id: "", secondary_payer_phone: "",
    primary_catalog_payer_id: "", secondary_catalog_payer_id: "",
    tertiary_payer: "", tertiary_member_id: "",
    tertiary_group_number: "", tertiary_payer_id: "", tertiary_payer_phone: "",
    auth_required: false, auth_expiration: "", trips_per_week_limit: "",
    // New operational needs
    stairs_required: "unknown", stair_chair_required: false,
    oxygen_lpm: "", special_equipment_required: "none",
    dialysis_window_minutes: "45", must_arrive_by: "",
    // Custom recurrence days for outpatient/wound care
    recurrence_days: [] as number[],
    // Location type & facility link
    location_type: "",
    facility_id: "",
    // Chair time duration (hours + minutes)
    chair_time_duration_hours: "0",
    chair_time_duration_minutes: "0",
    // A-leg pickup time
    a_leg_pickup_time: "",
    // Compliance & Authorization
    pcs_on_file: false,
    pcs_signed_date: "",
    pcs_expiration_date: "",
    pcs_physician_npi: "",
    pcs_physician_name: "",
    // Clinical & Billing Defaults (pre-fill PCR)
    icd10_codes: [] as string[],
    default_chief_complaint: "",
    default_primary_impression: "",
    default_medical_necessity_reason: "",
    default_bed_confined: false,
    default_cannot_transfer: false,
    default_requires_monitoring: false,
    default_oxygen_transport: false,
    // Behavioral Health defaults (psych_transport only)
    default_bh_authorization_type: "",
    default_bh_authorizing_facility: "",
    default_bh_authorizing_physician_name: "",
    default_bh_authorizing_physician_npi: "",
    // Wound Care defaults (wound_care / outpatient only)
    default_wound_type: "",
    default_wound_location: "",
    default_wound_stage: "",
    // Phase 3 — Other free-text overrides + RSNAT prior auth
    default_chief_complaint_other: "",
    default_primary_impression_other: "",
    prior_auth_utn: "",
    prior_auth_period_start: "",
    prior_auth_period_end: "",
    prior_auth_trips_authorized: "40",
    // Hospice (Rule 3a). hospice_enrolled drives the Medicare-Part-B block;
    // election_date and terminal_illness_icd are advisory documentation.
    hospice_enrolled: false,
    hospice_election_date: "",
    terminal_illness_icd: "",
  });

  const fetchPatients = async () => {
    // Cap initial transfer at 2000 patients to keep memory + render reasonable.
    // Pagination below ensures only ~50 rows render at a time.
    const { data } = await supabase.from("patients").select("*").order("last_name").limit(2000);
    setPatients(data ?? []);
  };

  useEffect(() => {
    fetchPatients();
    if (activeCompanyId) {
      // Insurance checks run on the platform connection: shown when it is
      // active, this company is approved and the product is set up.
      loadElectronicBillingStatus().then((st) => setClearinghouseConfigured(eligibilityReady(st)));
      // Load latest eligibility checks
      supabase.from("eligibility_checks" as any)
        .select("patient_id, is_eligible, checked_at, response_summary")
        .eq("company_id", activeCompanyId)
        .order("checked_at", { ascending: false })
        .limit(1000)
        .then(({ data }) => {
          const map = new Map<string, any>();
          for (const row of (data ?? []) as any[]) {
            if (!map.has(row.patient_id)) {
              map.set(row.patient_id, { is_eligible: row.is_eligible, checked_at: row.checked_at, summary: row.response_summary ?? "" });
            }
          }
          setEligibilityResults(map);
        });
    }
  }, [activeCompanyId]);

  const checkEligibility = async (patientId: string) => {
    setCheckingEligibility(patientId);
    try {
      const { data, error } = await supabase.functions.invoke("check-eligibility", {
        body: { patient_id: patientId, run_date: new Date().toISOString().split("T")[0] },
      });
      if (error) throw error;
      if (data?.success) {
        setEligibilityResults(prev => {
          const next = new Map(prev);
          next.set(patientId, { is_eligible: data.is_eligible, checked_at: new Date().toISOString(), summary: data.summary ?? "" });
          return next;
        });
        if (data.is_eligible) {
          toast.success("Coverage verified — active");
        } else if (data.is_eligible === false) {
          toast.error("Coverage inactive");
        } else {
          toast.info(data.summary || "Eligibility check completed");
        }
      } else {
        toast.error(data?.error || "Eligibility check failed");
      }
    } catch (err: any) {
      toast.error(err.message || "Eligibility check failed");
    }
    setCheckingEligibility(null);
  };

  const resetForm = () => {
    setDupWarning(null);
    setForm({
      first_name: "", last_name: "", dob: "", phone: "", sex: "",
      race: "", ethnicity: "",
      pickup_address: "", dropoff_facility: "", chair_time: "",
      run_duration_minutes: "", schedule_days: "", weight_lbs: "",
      notes: "", status: "active",
      transport_type: "dialysis",
      recurrence_start_date: "", recurrence_end_date: "",
      no_end_date: true,
      mobility: "ambulatory", oxygen_required: false, bariatric: false,
      standing_order: false, special_handling: "",
      primary_payer: "", secondary_payer: "", member_id: "", secondary_member_id: "",
      secondary_group_number: "", secondary_payer_id: "", secondary_payer_phone: "",
    primary_catalog_payer_id: "", secondary_catalog_payer_id: "",
      tertiary_payer: "", tertiary_member_id: "",
      tertiary_group_number: "", tertiary_payer_id: "", tertiary_payer_phone: "",
      auth_required: false, auth_expiration: "", trips_per_week_limit: "",
      stairs_required: "unknown", stair_chair_required: false,
      oxygen_lpm: "", special_equipment_required: "none",
      dialysis_window_minutes: "45", must_arrive_by: "",
      recurrence_days: [],
      location_type: "",
      facility_id: "",
      chair_time_duration_hours: "0",
      chair_time_duration_minutes: "0",
      a_leg_pickup_time: "",
      pcs_on_file: false,
      pcs_signed_date: "",
      pcs_expiration_date: "",
      pcs_physician_npi: "",
      pcs_physician_name: "",
      icd10_codes: [],
      default_chief_complaint: "",
      default_primary_impression: "",
      default_medical_necessity_reason: "",
      default_bed_confined: false,
      default_cannot_transfer: false,
      default_requires_monitoring: false,
      default_oxygen_transport: false,
      default_bh_authorization_type: "",
      default_bh_authorizing_facility: "",
      default_bh_authorizing_physician_name: "",
      default_bh_authorizing_physician_npi: "",
      default_wound_type: "",
      default_wound_location: "",
      default_wound_stage: "",
      default_chief_complaint_other: "",
      default_primary_impression_other: "",
      prior_auth_utn: "",
      prior_auth_period_start: "",
      prior_auth_period_end: "",
      prior_auth_trips_authorized: "40",
      hospice_enrolled: false,
      hospice_election_date: "",
      terminal_illness_icd: "",
    });
    setEditing(null);
    setBLegWarnings([]);
    setScheduleOverrides([]);
  };

  const openEdit = (p: Patient) => {
    setEditing(p);
    const endDate = (p as any).recurrence_end_date ?? "";
    // Auto-convert legacy dialysis_window_minutes to hours+minutes
    const legacyDwm = (p as any).dialysis_window_minutes ?? 45;
    const existingH = (p as any).chair_time_duration_hours;
    const existingM = (p as any).chair_time_duration_minutes;
    const hasNewFields = (existingH != null && existingH > 0) || (existingM != null && existingM > 0);
    const durH = hasNewFields ? String(existingH ?? 0) : String(Math.floor(legacyDwm / 60));
    const durM = hasNewFields ? String(existingM ?? 0) : String(legacyDwm % 60);
    setForm({
      first_name: p.first_name, last_name: p.last_name,
      dob: p.dob ?? "", phone: p.phone ?? "", sex: (p as any).sex ?? "",
      race: (p as any).race ?? "", ethnicity: (p as any).ethnicity ?? "",
      pickup_address: p.pickup_address ?? "", dropoff_facility: p.dropoff_facility ?? "",
      chair_time: p.chair_time ?? "", run_duration_minutes: p.run_duration_minutes?.toString() ?? "",
      schedule_days: p.schedule_days ?? "", weight_lbs: p.weight_lbs?.toString() ?? "",
      notes: p.notes ?? "", status: (p as any).status ?? "active",
      transport_type: ((p as any).transport_type ?? "dialysis") as TransportType,
      recurrence_start_date: (p as any).recurrence_start_date ?? "",
      recurrence_end_date: endDate,
      no_end_date: !endDate,
      mobility: (p as any).mobility ?? "ambulatory",
      oxygen_required: (p as any).oxygen_required ?? false,
      bariatric: (p as any).bariatric ?? false,
      standing_order: (p as any).standing_order ?? false,
      special_handling: (p as any).special_handling ?? "",
      primary_payer: (p as any).primary_payer ?? "",
      secondary_payer: (p as any).secondary_payer ?? "",
      member_id: (p as any).member_id ?? "",
      secondary_member_id: (p as any).secondary_member_id ?? "",
      secondary_group_number: (p as any).secondary_group_number ?? "",
      secondary_payer_id: (p as any).secondary_payer_id ?? "",
      primary_catalog_payer_id: (p as any).primary_catalog_payer_id ?? "",
      secondary_catalog_payer_id: (p as any).secondary_catalog_payer_id ?? "",
      secondary_payer_phone: (p as any).secondary_payer_phone ?? "",
      tertiary_payer: (p as any).tertiary_payer ?? "",
      tertiary_member_id: (p as any).tertiary_member_id ?? "",
      tertiary_group_number: (p as any).tertiary_group_number ?? "",
      tertiary_payer_id: (p as any).tertiary_payer_id ?? "",
      tertiary_payer_phone: (p as any).tertiary_payer_phone ?? "",
      auth_required: (p as any).auth_required ?? false,
      auth_expiration: (p as any).auth_expiration ?? "",
      trips_per_week_limit: (p as any).trips_per_week_limit?.toString() ?? "",
      stairs_required: (p as any).stairs_required ?? "unknown",
      stair_chair_required: (p as any).stair_chair_required ?? false,
      oxygen_lpm: (p as any).oxygen_lpm?.toString() ?? "",
      special_equipment_required: (p as any).special_equipment_required ?? "none",
      dialysis_window_minutes: (p as any).dialysis_window_minutes?.toString() ?? "45",
      must_arrive_by: (p as any).must_arrive_by ?? "",
      recurrence_days: (p as any).recurrence_days ?? [],
      location_type: (p as any).location_type ?? "",
      facility_id: (p as any).facility_id ?? "",
      chair_time_duration_hours: durH,
      chair_time_duration_minutes: durM,
      a_leg_pickup_time: (p as any).a_leg_pickup_time ?? "",
      pcs_on_file: (p as any).pcs_on_file ?? false,
      pcs_signed_date: (p as any).pcs_signed_date ?? "",
      pcs_expiration_date: (p as any).pcs_expiration_date ?? "",
      pcs_physician_npi: (p as any).pcs_physician_npi ?? "",
      pcs_physician_name: (p as any).pcs_physician_name ?? "",
      icd10_codes: (p as any).icd10_codes ?? [],
      default_chief_complaint: (p as any).default_chief_complaint ?? "",
      default_primary_impression: (p as any).default_primary_impression ?? "",
      default_medical_necessity_reason: (p as any).default_medical_necessity_reason ?? "",
      default_bed_confined: (p as any).default_bed_confined ?? false,
      default_cannot_transfer: (p as any).default_cannot_transfer ?? false,
      default_requires_monitoring: (p as any).default_requires_monitoring ?? false,
      default_oxygen_transport: (p as any).default_oxygen_transport ?? false,
      default_bh_authorization_type: (p as any).default_bh_authorization_type ?? "",
      default_bh_authorizing_facility: (p as any).default_bh_authorizing_facility ?? "",
      default_bh_authorizing_physician_name: (p as any).default_bh_authorizing_physician_name ?? "",
      default_bh_authorizing_physician_npi: (p as any).default_bh_authorizing_physician_npi ?? "",
      default_wound_type: (p as any).default_wound_type ?? "",
      default_wound_location: (p as any).default_wound_location ?? "",
      default_wound_stage: (p as any).default_wound_stage ?? "",
      default_chief_complaint_other: (p as any).default_chief_complaint_other ?? "",
      default_primary_impression_other: (p as any).default_primary_impression_other ?? "",
      prior_auth_utn: (p as any).prior_auth_utn ?? "",
      prior_auth_period_start: (p as any).prior_auth_period_start ?? "",
      prior_auth_period_end: (p as any).prior_auth_period_end ?? "",
      prior_auth_trips_authorized: (p as any).prior_auth_trips_authorized?.toString() ?? "40",
      hospice_enrolled: (p as any).hospice_enrolled ?? false,
      hospice_election_date: (p as any).hospice_election_date ?? "",
      terminal_illness_icd: (p as any).terminal_illness_icd ?? "",
    });
    setBLegWarnings([]);
    setDialogOpen(true);
  };

  // Work-queue "Secondary coverage found — review" opens the Coverage tab.
  // Patient id travels in router state, never the URL.
  useEffect(() => {
    const pid = (location.state as any)?.coveragePatientId;
    if (!pid || patients.length === 0) return;
    const target = patients.find((p) => p.id === pid);
    if (!target) return;
    setViewInitialTab("coverage");
    setViewPatient(target);
    navigate(location.pathname + location.search, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patients, location.state]);

  // Auto-open the editor when the page is reached with ?patientId=<id>
  // (e.g. from a "Fix in patient chart" link on the Money/Claims page).
  useEffect(() => {
    const pid = searchParams.get("patientId");
    if (!pid || patients.length === 0) return;
    const target = patients.find((p) => p.id === pid);
    if (!target) return;
    openEdit(target);
    // Strip patientId from the URL so re-renders don't reopen the dialog,
    // but keep ?focus= so useFocusScroll still highlights the field.
    const next = new URLSearchParams(searchParams);
    next.delete("patientId");
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patients, searchParams]);

  const handleSave = async () => {
    if (saving) return;
    setIntakeAttempted(true);
    const missing = missingIntakeFields(form, "recurring");
    if (missing.length) {
      setClinicalDefaultsOpen(true);
      toast.error("Complete the highlighted required fields.");
      return;
    }
    // Dialysis + no ICD-10 is hard-blocked downstream when the crew tries to
    // open the PCR. Block it here instead of letting it surface in the field.
    // We never auto-fill a code — the operator must enter the real diagnosis.
    if (form.transport_type === "dialysis" && (form.icd10_codes?.length ?? 0) === 0) {
      setClinicalDefaultsOpen(true);
      toast.error(
        "Dialysis patients need an ICD-10 diagnosis code. Add it under 'Standing ICD-10 Codes' in Clinical & Billing Defaults before saving.",
        { duration: 8000 }
      );
      return;
    }
    // DOB sanity: no future dates, no >120 years old.
    if (form.dob) {
      const dob = new Date(form.dob);
      const today = new Date(); today.setHours(23, 59, 59, 999);
      const min = new Date(); min.setFullYear(min.getFullYear() - 120);
      if (isNaN(dob.getTime())) {
        toast.error("Please enter a valid date of birth.");
        return;
      }
      if (dob > today) {
        toast.error("Date of birth cannot be in the future.");
        return;
      }
      if (dob < min) {
        toast.error("Date of birth is more than 120 years ago — please double-check.");
        return;
      }
    }
    setSaving(true);
    try {
    // Duplicate WARN (create only, never blocks): two real people can share a
    // name and birthday, so the first save attempt shows a warning near the
    // submit button and the second click (warning already showing, fields
    // unchanged) proceeds.
    if (!editing && !dupWarning) {
      const dupName = await findPatientDuplicate(activeCompanyId, form.first_name, form.last_name, form.dob || null);
      if (dupName) {
        setDupWarning(dupName);
        setSaving(false);
        return;
      }
    }
    const payload: any = {
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      dob: form.dob || null,
      phone: normalizePhone(form.phone),
      sex: form.sex || null,
      race: form.race || null,
      ethnicity: form.ethnicity || null,
      pickup_address: form.pickup_address || null,
      dropoff_facility: form.dropoff_facility || null,
      chair_time: form.chair_time || null,
      run_duration_minutes: form.run_duration_minutes ? parseInt(form.run_duration_minutes) : null,
      schedule_days: (form.schedule_days || null) as "MWF" | "TTS" | null,
      weight_lbs: form.weight_lbs ? parseInt(form.weight_lbs) : null,
      notes: form.notes || null,
      status: form.status,
      transport_type: form.transport_type,
      recurrence_start_date: form.recurrence_start_date || null,
      recurrence_end_date: form.no_end_date ? null : (form.recurrence_end_date || null),
      // New insurance & transport fields
      mobility: form.mobility,
      oxygen_required: form.oxygen_required,
      bariatric: form.bariatric,
      standing_order: form.standing_order,
      special_handling: form.special_handling || null,
      // Fix 4: payer is stored canonically lowercase. Dropdown values are
      // already lowercase (medicare/medicaid/facility/cash) but we normalize
      // defensively in case a value originated from CSV import or migration.
      // Facility contract is its own payer class; the legacy key would fold it into "private" (commercial).
      primary_payer: form.primary_payer ? (normalizePayerClass(form.primary_payer) === "facility" ? "facility" : normalizePayerKey(form.primary_payer)) : null,
      secondary_payer: form.secondary_payer ? form.secondary_payer.toLowerCase().trim() : null,
      member_id: form.member_id || null,
      secondary_member_id: form.secondary_member_id || null,
      secondary_group_number: form.secondary_group_number || null,
      secondary_payer_id: form.secondary_payer_id || null,
      // Specific plan from the shared payer list; blank = the standard payer for the class.
      primary_catalog_payer_id: form.primary_payer ? (form.primary_catalog_payer_id || null) : null,
      secondary_catalog_payer_id: form.secondary_payer ? (form.secondary_catalog_payer_id || null) : null,
      secondary_payer_phone: normalizePhone(form.secondary_payer_phone),
      tertiary_payer: form.tertiary_payer ? form.tertiary_payer.toLowerCase().trim() : null,
      tertiary_member_id: form.tertiary_member_id || null,
      tertiary_group_number: form.tertiary_group_number || null,
      tertiary_payer_id: form.tertiary_payer_id || null,
      tertiary_payer_phone: normalizePhone(form.tertiary_payer_phone),
      auth_required: form.auth_required,
      auth_expiration: form.auth_expiration || null,
      trips_per_week_limit: form.trips_per_week_limit ? parseInt(form.trips_per_week_limit) : null,
      // New operational needs
      stairs_required: form.stairs_required,
      stair_chair_required: form.stair_chair_required,
      oxygen_lpm: form.oxygen_lpm ? parseFloat(form.oxygen_lpm) : null,
      special_equipment_required: form.special_equipment_required,
      dialysis_window_minutes: form.dialysis_window_minutes ? parseInt(form.dialysis_window_minutes) : 45,
      
      recurrence_days: form.recurrence_days.length > 0 ? form.recurrence_days : null,
      location_type: form.location_type || null,
      facility_id: form.facility_id || null,
      chair_time_duration_hours: parseInt(form.chair_time_duration_hours) || 0,
      chair_time_duration_minutes: parseInt(form.chair_time_duration_minutes) || 0,
      a_leg_pickup_time: form.a_leg_pickup_time || null,
      pcs_on_file: form.pcs_on_file,
      pcs_signed_date: form.pcs_signed_date || null,
      pcs_expiration_date: form.pcs_signed_date ? format(addDays(parseISO(form.pcs_signed_date), 60), "yyyy-MM-dd") : null,
      pcs_physician_npi: form.pcs_physician_npi.trim() || null,
      pcs_physician_name: form.pcs_physician_name.trim() || null,
      // Clinical & Billing Defaults — used to pre-fill PCR fields when a trip is created
      icd10_codes: form.icd10_codes.length > 0 ? form.icd10_codes : null,
      default_chief_complaint: form.default_chief_complaint || null,
      default_primary_impression: form.default_primary_impression || null,
      default_medical_necessity_reason: form.default_medical_necessity_reason || null,
      default_bed_confined: form.default_bed_confined,
      default_cannot_transfer: form.default_cannot_transfer,
      default_requires_monitoring: form.default_requires_monitoring,
      default_oxygen_transport: form.default_oxygen_transport,
      default_bh_authorization_type: form.default_bh_authorization_type || null,
      default_bh_authorizing_facility: form.default_bh_authorizing_facility || null,
      default_bh_authorizing_physician_name: form.default_bh_authorizing_physician_name || null,
      default_bh_authorizing_physician_npi: form.default_bh_authorizing_physician_npi || null,
      default_wound_type: form.default_wound_type || null,
      default_wound_location: form.default_wound_location || null,
      default_wound_stage: form.default_wound_stage || null,
      // Phase 3
      default_chief_complaint_other: form.default_chief_complaint === "Other" ? (form.default_chief_complaint_other || null) : null,
      default_primary_impression_other: form.default_primary_impression === "Other" ? (form.default_primary_impression_other || null) : null,
      prior_auth_utn: form.prior_auth_utn || null,
      prior_auth_period_start: form.prior_auth_period_start || null,
      prior_auth_period_end: form.prior_auth_period_end || null,
      prior_auth_trips_authorized: form.prior_auth_trips_authorized ? parseInt(form.prior_auth_trips_authorized) : 40,
      hospice_enrolled: !!form.hospice_enrolled,
      hospice_election_date: form.hospice_enrolled ? (form.hospice_election_date || null) : null,
      terminal_illness_icd: form.hospice_enrolled ? (form.terminal_illness_icd?.trim() || null) : null,
    };

    if (!payload.first_name || !payload.last_name) { setSaving(false); return; }

    // Phase 3 — Item 2: warn (don't block) on missing required fields per transport type + Medicare frequency.
    {
      const missing = missingIntakeFields(payload, "recurring");
      if (missing.length > 0) {
        toast.warning(
          `Saved as draft, missing required fields: ${missing.map(m => m.label).join(", ")}`,
          { duration: 8000 }
        );
      }
    }

    if (editing) {
      const editingId = editing.id;
      const { error } = await supabase.from("patients").update(payload).eq("id", editingId);
      if (error) {
        toast.error("Failed to update patient");
        setSaving(false);
        return;
      }

      // Close immediately — feels instant
      setDialogOpen(false);
      resetForm();
      setSaving(false);
      toast.success("Patient updated");

      // Run propagation, overrides, and refetch in the background
      (async () => {
        try {
          const today = new Date().toISOString().split("T")[0];
          let propagatedCount = 0;

          const aLegPayload: any = {
            pickup_location: payload.pickup_address ?? null,
            destination_location: payload.dropoff_facility ?? null,
            chair_time: payload.chair_time ?? null,
            estimated_duration_minutes: payload.transport_type === "dialysis"
              ? (payload.chair_time_duration_hours ?? 0) * 60 + (payload.chair_time_duration_minutes ?? 0)
              : payload.run_duration_minutes ?? null,
          };
          const bLegPayload: any = {
            pickup_location: payload.dropoff_facility ?? null,
            destination_location: payload.pickup_address ?? null,
            estimated_duration_minutes: payload.transport_type === "dialysis"
              ? (payload.chair_time_duration_hours ?? 0) * 60 + (payload.chair_time_duration_minutes ?? 0)
              : payload.run_duration_minutes ?? null,
          };

          // Run A-leg + B-leg propagation in parallel
          const [aRes, bRes] = await Promise.all([
            supabase.from("scheduling_legs").update(aLegPayload)
              .eq("patient_id", editingId).eq("is_oneoff", false)
              .eq("leg_type", "a_leg" as any).gte("run_date", today).select("id"),
            supabase.from("scheduling_legs").update(bLegPayload)
              .eq("patient_id", editingId).eq("is_oneoff", false)
              .eq("leg_type", "b_leg" as any).gte("run_date", today).select("id"),
          ]);
          propagatedCount = (aRes.data?.length ?? 0) + (bRes.data?.length ?? 0);
          if (propagatedCount > 0) {
            toast.success(`${propagatedCount} future runs updated automatically.`);
          }

          // Overrides
          if (activeCompanyId) {
            const activeDays = computeActiveWeekdays(form.transport_type, form.schedule_days, form.recurrence_days);
            await saveScheduleOverrides({
              patientId: editingId,
              companyId: activeCompanyId,
              activeWeekdays: activeDays,
              overrides: scheduleOverrides,
            });
          }

          // B-leg conflict warnings
          if (form.transport_type === "dialysis" && form.chair_time) {
            const durH = parseInt(form.chair_time_duration_hours) || 0;
            const durM = parseInt(form.chair_time_duration_minutes) || 0;
            if (durH > 0 || durM > 0) {
              const { data: bLegs } = await supabase
                .from("scheduling_legs")
                .select("pickup_time, run_date")
                .eq("patient_id", editingId)
                .eq("leg_type", "b_leg" as any)
                .gte("run_date", today);
              const warnings: typeof bLegWarnings = [];
              for (const leg of bLegs ?? []) {
                if (leg.pickup_time && isBLegTooEarly(leg.pickup_time, form.chair_time, durH, durM)) {
                  const earliest = getEarliestBLegPickup(form.chair_time, durH, durM);
                  if (earliest) warnings.push({ pickup_time: leg.pickup_time, run_date: leg.run_date, earliest });
                }
              }
              setBLegWarnings(warnings);
            }
          }

          fetchPatients();
        } catch (e) {
          console.error("Background patient update tasks failed", e);
        }
      })();
    } else {
      payload.company_id = activeCompanyId;
      // Retry the insert on transient failures (network blips, brief auth refresh,
      // pooler timeout). This was the cause of "had to click Add twice" reports.
      let inserted: { id: string } | null = null;
      let lastError: any = null;
      for (let attempt = 0; attempt < 3; attempt++) {
        const { data, error } = await supabase
          .from("patients")
          .insert(payload)
          .select("id")
          .single();
        if (!error && data?.id) {
          inserted = data;
          lastError = null;
          break;
        }
        lastError = error;
        // Don't retry hard validation / constraint errors — only transient ones.
        const code = (error as any)?.code as string | undefined;
        const msg = (error?.message || "").toLowerCase();
        const transient =
          !code ||
          msg.includes("fetch") ||
          msg.includes("network") ||
          msg.includes("timeout") ||
          msg.includes("temporarily") ||
          code.startsWith("08") || // connection exceptions
          code === "57P03" ||      // cannot_connect_now
          code === "XX000";        // internal_error (often transient)
        if (!transient) break;
        await new Promise(r => setTimeout(r, 300 * (attempt + 1)));
      }
      if (!inserted?.id) {
        console.error("Patient insert failed", lastError);
        toast.error(lastError?.message ? `Failed to add patient: ${lastError.message}` : "Failed to add patient");
        setSaving(false);
        return;
      }

      // Close immediately — feels instant
      setDialogOpen(false);
      resetForm();
      setSaving(false);
      toast.success("Patient added");

      // Overrides + refetch in background
      (async () => {
        try {
          if (activeCompanyId) {
            const activeDays = computeActiveWeekdays(form.transport_type, form.schedule_days, form.recurrence_days);
            await saveScheduleOverrides({
              patientId: inserted.id,
              companyId: activeCompanyId,
              activeWeekdays: activeDays,
              overrides: scheduleOverrides,
            });
          }
          fetchPatients();
        } catch (e) {
          console.error("Background patient add tasks failed", e);
        }
      })();
    }
    } catch (e) {
      console.error(e);
      setSaving(false);
    }
  };

  // ── Single delete ──
  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const { error } = await supabase.from("patients").delete().eq("id", deleteTarget.id);
    if (error) {
      toast.error("Failed to delete patient");
    } else {
      toast.success(`${deleteTarget.first_name} ${deleteTarget.last_name} deleted`);
      setDeleteTarget(null);
      setSelected((prev) => { const n = new Set(prev); n.delete(deleteTarget.id); return n; });
      fetchPatients();
    }
    setDeleting(false);
  };

  // ── Bulk delete ──
  const handleBulkDelete = async () => {
    setBulkDeleting(true);
    const ids = Array.from(selected);
    const { error } = await supabase.from("patients").delete().in("id", ids);
    if (error) {
      toast.error("Failed to delete patients");
    } else {
      toast.success(`${ids.length} patient${ids.length > 1 ? "s" : ""} deleted`);
      setSelected(new Set());
      setBulkDeleteOpen(false);
      fetchPatients();
    }
    setBulkDeleting(false);
  };

  // ── Selection helpers ──
  const filtered = useMemo(() => patients.filter((p) => {
    const q = search.toLowerCase();
    const nameMatch = `${p.first_name} ${p.last_name}`.toLowerCase().includes(q);
    const statusMatch = statusFilter === "all" || (p as any).status === statusFilter;
    const templateMatch = templatesView ? (p as any).is_template === true : true;
    return nameMatch && statusMatch && templateMatch;
  }), [patients, search, statusFilter, templatesView]);

  // Pagination — keeps rendered DOM small even with 1000+ patients
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  useEffect(() => { setPage(1); }, [search, statusFilter, pageSize]);
  useEffect(() => { setPage(1); }, [templatesView]);
  const pageStart = (page - 1) * pageSize;
  const paginated = useMemo(() => filtered.slice(pageStart, pageStart + pageSize), [filtered, pageStart, pageSize]);

  const allFilteredSelected = filtered.length > 0 && filtered.every((p) => selected.has(p.id));
  const someSelected = selected.size > 0;

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelected((prev) => {
        const n = new Set(prev);
        filtered.forEach((p) => n.delete(p.id));
        return n;
      });
    } else {
      setSelected((prev) => {
        const n = new Set(prev);
        filtered.forEach((p) => n.add(p.id));
        return n;
      });
    }
  };

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  };

  const toggleTemplate = async (p: Patient) => {
    const next = !((p as any).is_template);
    const { error } = await (supabase as any)
      .from("patients")
      .update({ is_template: next })
      .eq("id", p.id);
    if (error) {
      toast.error(`Failed to ${next ? "mark" : "unmark"} template`);
    } else {
      toast.success(next ? "Marked as simulation template" : "Unmarked template");
      fetchPatients();
    }
  };

  // All transport types on patient form are repetitive
  const isRepetitive = true;

  const axes = intakeAxes(form.transport_type, form.primary_payer);
  const [intakeAttempted, setIntakeAttempted] = useState(false);
  const intakeIssues = intakeAttempted ? missingIntakeFields(form, "recurring") : [];
  const missingFieldSet = new Set(intakeIssues.map(i => i.field));
  const ringIfMissing = (field: string) => missingFieldSet.has(field) ? "border-destructive focus-visible:ring-destructive" : "";
  useEffect(() => { if (!dialogOpen) setIntakeAttempted(false); }, [dialogOpen]);

  // "Clinical & Billing Defaults" is collapsed by default, which hid the
  // Standing ICD-10 picker. Make it controlled so we can open it whenever the
  // ICD-10 is missing on a dialysis patient, or when a readiness deep-link
  // points at ?focus=icd10.
  const dialysisIcdMissing =
    form.transport_type === "dialysis" && (form.icd10_codes?.length ?? 0) === 0;
  const [clinicalDefaultsOpen, setClinicalDefaultsOpen] = useState(false);
  useEffect(() => {
    if (dialysisIcdMissing || searchParams.get("focus") === "icd10") {
      setClinicalDefaultsOpen(true);
    }
  }, [dialysisIcdMissing, searchParams]);

  // Phase 3 — Item 3: auto-fill defaults on transport_type change (only blanks).
  const handleTransportTypeChange = (newType: TransportType) => {
    setForm(prev => {
      const newDefaults = TRANSPORT_TYPE_DEFAULTS[newType];
      const prevDefaults = TRANSPORT_TYPE_DEFAULTS[prev.transport_type];
      const arraysEqual = (a: string[], b: string[]) => {
        if (a.length !== b.length) return false;
        const sa = [...a].sort(); const sb = [...b].sort();
        return sa.every((x, i) => x === sb[i]);
      };
      // A value is "auto-filled" if it's blank OR equals the previous
      // transport type's defaults (i.e. user hasn't customized it). Replace
      // auto-filled values with the new transport type's defaults; preserve
      // anything the user explicitly customized.
      const ccAuto = !prev.default_chief_complaint || prev.default_chief_complaint === prevDefaults?.chief_complaint;
      const piAuto = !prev.default_primary_impression || prev.default_primary_impression === prevDefaults?.primary_impression;
      const icdAuto = !prev.icd10_codes?.length || (!!prevDefaults && arraysEqual(prev.icd10_codes, prevDefaults.icd10_codes));
      return {
        ...prev,
        transport_type: newType,
        default_chief_complaint: ccAuto ? (newDefaults?.chief_complaint ?? "") : prev.default_chief_complaint,
        default_primary_impression: piAuto ? (newDefaults?.primary_impression ?? "") : prev.default_primary_impression,
        icd10_codes: icdAuto ? [...(newDefaults?.icd10_codes ?? [])] : prev.icd10_codes,
      };
    });
  };

  // Pass 2 — Item 1: auto-populate Standing ICDs + chief complaint + primary
  // impression on dialog open. resetForm() (Add Patient) and openEdit() (Edit)
  // both initialize transport_type without firing handleTransportTypeChange,
  // which left defaults blank on first render. This effect fills any blank
  // defaults whenever the dialog is opened or the transport type changes
  // outside the explicit handler.
  useEffect(() => {
    if (!dialogOpen) return;
    const defaults = TRANSPORT_TYPE_DEFAULTS[form.transport_type];
    if (!defaults) return;
    setForm(prev => {
      const next = { ...prev };
      let changed = false;
      if (!prev.default_chief_complaint && defaults.chief_complaint) {
        next.default_chief_complaint = defaults.chief_complaint; changed = true;
      }
      if (!prev.default_primary_impression && defaults.primary_impression) {
        next.default_primary_impression = defaults.primary_impression; changed = true;
      }
      if ((!prev.icd10_codes || prev.icd10_codes.length === 0) && defaults.icd10_codes.length > 0) {
        next.icd10_codes = [...defaults.icd10_codes]; changed = true;
      }
      return changed ? next : prev;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dialogOpen, form.transport_type]);

  // Whether currently shown standing ICDs equal the transport-type defaults
  // (i.e. were auto-filled and not customized). Drives the inline hint.
  const icdsAreAutoFilled = useMemo(() => {
    const defaults = TRANSPORT_TYPE_DEFAULTS[form.transport_type]?.icd10_codes ?? [];
    if (defaults.length === 0 || form.icd10_codes.length !== defaults.length) return false;
    const a = [...form.icd10_codes].sort();
    const b = [...defaults].sort();
    return a.every((c, i) => c === b[i]);
  }, [form.transport_type, form.icd10_codes]);

  // Compute B-leg earliest for display in recurrence section
  const bLegEarliestDisplay = form.transport_type === "dialysis" && form.chair_time
    ? getEarliestBLegPickup(form.chair_time, parseInt(form.chair_time_duration_hours) || 0, parseInt(form.chair_time_duration_minutes) || 0)
    : null;

  return (
    <AdminLayout>
      <div className="space-y-4">
        {/* Templates view tabs — creator-only tooling */}
        {isSystemCreator && (
          <div className="flex items-center gap-1 border-b">
            <button
              type="button"
              onClick={() => setTemplatesView(false)}
              className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${!templatesView ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              All Patients
            </button>
            <button
              type="button"
              onClick={() => setTemplatesView(true)}
              className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px flex items-center gap-1.5 transition-colors ${templatesView ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"}`}
            >
              <FlaskConical className="h-3.5 w-3.5" />
              Simulation Templates
              <Badge variant="outline" className="text-[10px] ml-1">
                {patients.filter(p => (p as any).is_template).length}
              </Badge>
            </button>
          </div>
        )}

        {isSystemCreator && templatesView && (
          <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground">
            <strong>Simulation Templates</strong> — patients flagged here are
            cloned by the Simulation Lab seeder to generate realistic test
            trips. Templates are <strong>never deleted</strong> by sandbox
            resets and are <strong>never used as real patients</strong> in
            production claims. Aim for 5–15 templates covering your common
            transport mix.
          </div>
        )}

        {isSystemCreator && !templatesView && patients.filter(p => (p as any).is_template).length === 0 && (
          <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-xs text-foreground flex items-start gap-2">
            <FlaskConical className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
            <span>
              <strong>No simulation templates yet.</strong> To let the Simulation
              Lab seeder generate realistic test trips, click the{" "}
              <span className="inline-flex items-center gap-1 rounded border border-border bg-background px-1.5 py-0.5 align-middle">
                <Bookmark className="h-3 w-3" /> Template
              </span>{" "}
              button on any patient row below to flag them as a template.
              Templates are never used in real production claims.
            </span>
          </div>
        )}

        {/* Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 flex-1">
            <div className="relative flex-1 max-w-sm min-w-[200px]">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input placeholder="Search patients..." value={search} onChange={(e) => setSearch(e.target.value)} className="pl-9" />
            </div>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="Filter status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Statuses</SelectItem>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="flex items-center gap-2">
            {someSelected && (
              <Button
                variant="destructive"
                size="sm"
                onClick={() => setBulkDeleteOpen(true)}
                className="gap-1.5"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete {selected.size} selected
              </Button>
            )}
            <InsuranceToolsHeader
              configured={clearinghouseConfigured}
              canUse={canCheckEligibility}
            />
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                const DAY_NAMES = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
                const rows = filtered.map((p) => {
                  const rd = (p as any).recurrence_days as number[] | null;
                  const sd = p.schedule_days as string | null;
                  const days =
                    rd && rd.length > 0
                      ? rd.slice().sort((a, b) => a - b).map((d) => DAY_NAMES[d] ?? `Day${d}`).join("/")
                      : sd === "MWF"
                        ? "Mon/Wed/Fri"
                        : sd === "TTS"
                          ? "Tue/Thu/Sat"
                          : sd ?? "";
                  return {
                    full_name: `${p.first_name} ${p.last_name}`,
                    dob: p.dob ?? "",
                    sex: p.sex ?? "",
                    phone: p.phone ?? "",
                    member_id: p.member_id ?? "",
                    primary_payer: p.primary_payer ?? "",
                    secondary_payer: p.secondary_payer ?? "",
                    mobility: p.mobility ?? "",
                    transport_type: (p as any).transport_type ?? "",
                    recurrence_days: days,
                    pcs_on_file: (p as any).pcs_on_file ? "Y" : "N",
                    pcs_expiration_date: (p as any).pcs_expiration_date ?? "",
                    status: (p as any).status ?? "",
                    created_at: p.created_at ?? "",
                  };
                });
                if (rows.length === 0) {
                  toast.info("No patients to export");
                  return;
                }
                const slug = (companyName || "company")
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, "-")
                  .replace(/^-+|-+$/g, "");
                const today = format(new Date(), "yyyy-MM-dd");
                downloadCSV(rows, `patients_${slug}_${today}.csv`);
                logAuditEvent({
                  action: "export",
                  tableName: "patients",
                  notes: `Exported ${rows.length} patients`,
                });
                toast.success(`Exported ${rows.length} patient${rows.length === 1 ? "" : "s"}`);
              }}
              className="gap-1.5"
              title="Export the filtered patient list as CSV"
            >
              <Download className="h-3.5 w-3.5" />
              Export CSV
            </Button>
            <Dialog open={dialogOpen} onOpenChange={(o) => { setDialogOpen(o); if (!o) resetForm(); }}>
              <DialogTrigger asChild>
                <Button><Plus className="mr-1.5 h-4 w-4" /> Add Patient</Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg" onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
                <DialogHeader>
                  <DialogTitle>{editing ? "Edit Patient" : "Add Patient"}</DialogTitle>
                  <DialogDescription>Enter patient details including contact info, addresses, and recurring transport schedule.</DialogDescription>
                </DialogHeader>
                <div className="grid gap-4 py-2">

                  <IntakeAxes transport={form.transport_type} payer={form.primary_payer}
                    onTransportChange={v => handleTransportTypeChange(v as TransportType)}
                    onPayerChange={v => setForm({ ...form, primary_payer: v, primary_catalog_payer_id: "" })} issues={intakeIssues} />

                  {axes.insurance && (
                    <InsurancePlanPicker payer={form.primary_payer} value={form.primary_catalog_payer_id}
                      onChange={v => setForm({ ...form, primary_catalog_payer_id: v })} />
                  )}

                  {/* Upstream claim-readiness preview — surfaces obvious
                      blockers (missing DOB, member ID, address, payer, PCS)
                      before any trip is created from this patient. */}
                  {axes.insurance && <UpstreamReadinessPanel
                    input={{
                      first_name: form.first_name,
                      last_name: form.last_name,
                      dob: form.dob,
                      sex: form.sex,
                      pickup_address: form.pickup_address,
                      primary_payer: form.primary_payer,
                      member_id: form.member_id,
                      pcs_on_file: form.pcs_on_file,
                      pcs_expiration_date: form.pcs_expiration_date,
                      transport_type: form.transport_type,
                      icd10_codes: form.icd10_codes,
                    }}
                  />}

                  {/* Basic Info */}
                   <div className="grid grid-cols-2 gap-3" data-focus="name">
                      <div><Label>First Name *<PCRTooltip text={ADMIN_TOOLTIPS.first_name} /></Label><Input aria-invalid={missingFieldSet.has("first_name")} className={ringIfMissing("first_name")} value={form.first_name} onChange={(e) => { setForm({ ...form, first_name: e.target.value }); if (dupWarning) setDupWarning(null); }} /><IntakeFieldError field="first_name" issues={intakeIssues} /></div>
                     <div><Label>Last Name *<PCRTooltip text={ADMIN_TOOLTIPS.last_name} /></Label><Input aria-invalid={missingFieldSet.has("last_name")} className={ringIfMissing("last_name")} value={form.last_name} onChange={(e) => { setForm({ ...form, last_name: e.target.value }); if (dupWarning) setDupWarning(null); }} /><IntakeFieldError field="last_name" issues={intakeIssues} /></div>
                   </div>
                   <div className="grid grid-cols-2 gap-3">
                      <div data-focus="dob"><Label>DOB<PCRTooltip text={ADMIN_TOOLTIPS.dob} /></Label><Input aria-invalid={missingFieldSet.has("dob")} className={ringIfMissing("dob")} type="date" max={new Date().toISOString().slice(0, 10)} value={form.dob} onChange={(e) => { setForm({ ...form, dob: e.target.value }); if (dupWarning) setDupWarning(null); }} /><IntakeFieldError field="dob" issues={intakeIssues} /></div>
                    <div><Label>Phone<PCRTooltip text={ADMIN_TOOLTIPS.phone} /></Label><Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></div>
                  </div>
                   <div data-focus="sex">
                    <Label>Sex<PCRTooltip text="Patient biological sex, required for Medicare claim demographics." /></Label>
                    <div className={`flex gap-2 mt-1.5 ${ringIfMissing("sex")}`}>
                      {([{ value: "M", label: "Male" }, { value: "F", label: "Female" }, { value: "U", label: "Unknown" }] as const).map((opt) => (
                        <label key={opt.value} className={`flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs cursor-pointer transition-colors ${form.sex === opt.value ? "border-primary bg-primary/5 font-medium" : "border-border text-muted-foreground hover:border-primary/40"}`}>
                          <input type="radio" name="patient-sex" className="sr-only" checked={form.sex === opt.value} onChange={() => setForm({ ...form, sex: opt.value })} />
                          {opt.label}
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Race<PCRTooltip text="Patient race (NEMSIS ePatient.14). Optional — used for demographics reporting." /></Label>
                      <Select value={form.race || "unspecified"} onValueChange={(v) => setForm({ ...form, race: v === "unspecified" ? "" : v })}>
                        <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unspecified">— Not specified —</SelectItem>
                          <SelectItem value="American Indian or Alaska Native">American Indian or Alaska Native</SelectItem>
                          <SelectItem value="Asian">Asian</SelectItem>
                          <SelectItem value="Black or African American">Black or African American</SelectItem>
                          <SelectItem value="Native Hawaiian or Other Pacific Islander">Native Hawaiian or Other Pacific Islander</SelectItem>
                          <SelectItem value="White">White</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                          <SelectItem value="Prefer not to say">Prefer not to say</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label>Ethnicity<PCRTooltip text="Patient ethnicity (NEMSIS ePatient.15). Optional — used for demographics reporting." /></Label>
                      <Select value={form.ethnicity || "unspecified"} onValueChange={(v) => setForm({ ...form, ethnicity: v === "unspecified" ? "" : v })}>
                        <SelectTrigger><SelectValue placeholder="Select…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="unspecified">— Not specified —</SelectItem>
                          <SelectItem value="Hispanic or Latino">Hispanic or Latino</SelectItem>
                          <SelectItem value="Not Hispanic or Latino">Not Hispanic or Latino</SelectItem>
                          <SelectItem value="Prefer not to say">Prefer not to say</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                   <div data-focus="address"><Label>{axes.facilities ? "Sending Facility Address" : "Pickup Address"}<PCRTooltip text={ADMIN_TOOLTIPS.pickup_address} /></Label><Input aria-invalid={missingFieldSet.has("pickup_address")} className={ringIfMissing("pickup_address")} value={form.pickup_address} onChange={(e) => setForm({ ...form, pickup_address: e.target.value })} placeholder="Street, City, ST ZIP" /><IntakeFieldError field="pickup_address" issues={intakeIssues} /></div>

                  {/* Home Location Type */}
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Home Location Type<PCRTooltip text={ADMIN_TOOLTIPS.location_type} /></Label>
                      <Select value={form.location_type || "none"} onValueChange={v => setForm({ ...form, location_type: v === "none" ? "" : v, facility_id: v === "Residence" ? "" : form.facility_id })}>
                        <SelectTrigger><SelectValue placeholder="Select type…" /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">— Select —</SelectItem>
                          <SelectItem value="Residence">Residence</SelectItem>
                          <SelectItem value="SNF">SNF (Skilled Nursing Facility)</SelectItem>
                          <SelectItem value="Assisted Living">Assisted Living</SelectItem>
                          <SelectItem value="Group Home">Group Home</SelectItem>
                          <SelectItem value="Other">Other</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    {form.location_type && form.location_type !== "Residence" && (
                      <div>
                        <Label>Facility (if applicable)</Label>
                        <FacilitySelect value={form.facility_id} onChange={(v) => setForm({ ...form, facility_id: v })} />
                      </div>
                    )}
                  </div>

                  <div>
                    <Label>{axes.facilities ? "Receiving Facility" : "Dropoff Facility"}<PCRTooltip text={ADMIN_TOOLTIPS.dropoff_facility} /></Label>
                    <FacilityDropdown
                      value={form.dropoff_facility}
                      onChange={(v) => setForm({ ...form, dropoff_facility: v })}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div><Label>Weight (lbs)<PCRTooltip text={ADMIN_TOOLTIPS.weight_lbs} /></Label><Input type="number" value={form.weight_lbs} onChange={(e) => {
                      const w = e.target.value;
                      const wNum = w ? parseInt(w) : 0;
                      setForm({ ...form, weight_lbs: w, bariatric: wNum >= 300 ? true : form.bariatric });
                    }} /></div>
                    <div>
                      <Label>Status</Label>
                      <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v as PatientStatus })}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {STATUS_OPTIONS.map((s) => (
                            <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div><Label>Notes / Standing Instructions</Label><Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} /></div>

                  {/* Transport Type + Recurrence */}
                  <div className="border-t pt-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-3">Transport &amp; Recurrence Profile</p>

                    {isRepetitive && (
                      <div className="space-y-3 rounded-md border bg-muted/30 p-3">
                        <p className="text-xs text-muted-foreground font-medium">Recurrence schedule — used by Auto-Fill to generate daily runs</p>

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            {form.transport_type === "dialysis" ? (
                              <>
                                <Label>Schedule Days<PCRTooltip text={ADMIN_TOOLTIPS.schedule_days} /></Label>
                                <Select value={form.schedule_days} onValueChange={(v) => setForm({ ...form, schedule_days: v as "MWF" | "TTS" })}>
                                  <SelectTrigger><SelectValue placeholder="Select days" /></SelectTrigger>
                                  <SelectContent>
                                    {SCHEDULE_DAY_OPTIONS.map((d) => (
                                      <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </>
                            ) : (
                              <>
                                <Label>Schedule Days<PCRTooltip text={ADMIN_TOOLTIPS.schedule_days} /></Label>
                                <div className="flex flex-wrap gap-2 mt-1.5">
                                  {CUSTOM_DAY_OPTIONS.map((d) => (
                                    <label key={d.value} className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs cursor-pointer transition-colors ${form.recurrence_days.includes(d.value) ? "border-primary bg-primary/10 text-primary font-medium" : "border-border text-muted-foreground hover:border-primary/40"}`}>
                                      <input
                                        type="checkbox"
                                        checked={form.recurrence_days.includes(d.value)}
                                        onChange={(e) => {
                                          const days = e.target.checked
                                            ? [...form.recurrence_days, d.value].sort()
                                            : form.recurrence_days.filter((x) => x !== d.value);
                                          setForm({ ...form, recurrence_days: days });
                                        }}
                                        className="accent-primary h-3 w-3"
                                      />
                                      {d.label}
                                    </label>
                                  ))}
                                </div>
                              </>
                            )}
                          </div>
                        </div>

                        {/* Time & Duration fields — moved into Recurrence Schedule */}
                        {form.transport_type === "dialysis" ? (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <Label>Chair Time<PCRTooltip text={ADMIN_TOOLTIPS.chair_time} /></Label>
                                <Input type="time" value={form.chair_time} onChange={(e) => setForm({ ...form, chair_time: e.target.value })} />
                              </div>
                              <div>
                                <Label>A-Leg Pickup Time</Label>
                                <Input type="time" value={form.a_leg_pickup_time} onChange={(e) => setForm({ ...form, a_leg_pickup_time: e.target.value })} />
                              </div>
                            </div>
                            <div>
                              <Label>Chair Time Duration<PCRTooltip text={ADMIN_TOOLTIPS.chair_time_duration} /></Label>
                              <div className="grid grid-cols-2 gap-2 mt-1">
                                <div>
                                  <Label className="text-[10px] text-muted-foreground">Hours</Label>
                                  <Input type="number" min={0} max={8} value={form.chair_time_duration_hours} onChange={e => setForm({ ...form, chair_time_duration_hours: e.target.value })} />
                                </div>
                                <div>
                                  <Label className="text-[10px] text-muted-foreground">Minutes</Label>
                                  <Input type="number" min={0} max={59} value={form.chair_time_duration_minutes} onChange={e => setForm({ ...form, chair_time_duration_minutes: e.target.value })} />
                                </div>
                              </div>
                              {bLegEarliestDisplay && (
                                <p className="text-[11px] text-muted-foreground mt-1.5">
                                  B-leg earliest valid return: <strong>{bLegEarliestDisplay}</strong>
                                </p>
                              )}
                              {bLegWarnings.length > 0 && (
                                <div className="mt-2 space-y-1">
                                  {bLegWarnings.map((w, i) => (
                                    <p key={i} className="text-[11px] text-[hsl(var(--status-yellow))]">
                                      ⚠️ Warning: Existing B-leg pickup time {w.pickup_time} on {w.run_date} may be too early based on this chair time duration. Earliest valid pickup: {w.earliest}. A dispatcher override will be required.
                                    </p>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                              {axes.appointment && <div>
                                <Label>Appointment Time<PCRTooltip text={ADMIN_TOOLTIPS.appointment_time} /></Label>
                                <Input type="time" value={form.chair_time} onChange={(e) => setForm({ ...form, chair_time: e.target.value })} />
                              </div>}
                              <div>
                                <Label>A-Leg Pickup Time</Label>
                                <Input type="time" value={form.a_leg_pickup_time} onChange={(e) => setForm({ ...form, a_leg_pickup_time: e.target.value })} />
                              </div>
                            </div>
                            {axes.appointment && <div>
                              <Label>Appointment Duration</Label>
                              <div className="grid grid-cols-2 gap-2 mt-1">
                                <div>
                                  <Label className="text-[10px] text-muted-foreground">Hours</Label>
                                  <Input type="number" min={0} max={8} value={form.chair_time_duration_hours} onChange={e => setForm({ ...form, chair_time_duration_hours: e.target.value })} />
                                </div>
                                <div>
                                  <Label className="text-[10px] text-muted-foreground">Minutes</Label>
                                  <Input type="number" min={0} max={59} value={form.chair_time_duration_minutes} onChange={e => setForm({ ...form, chair_time_duration_minutes: e.target.value })} />
                                </div>
                              </div>
                              {(() => {
                                const st = (editing?.id && patientTimeStats.get(editing.id)) || EMPTY_STATS;
                                const sug = suggestReturnPickup({
                                  chairTime: form.chair_time,
                                  aLegDropTime: form.chair_time, transportType: form.transport_type, dwellDefaults,
                                  turnaround: st.turnaround,
                                  plannedChairMinutes: (parseInt(form.chair_time_duration_hours) || 0) * 60 + (parseInt(form.chair_time_duration_minutes) || 0),
                                });
                                const median = st.turnaround.median;
                                return <TimeSuggestionChip label="Suggested return pickup" suggestion={sug}
                                  onUse={median != null ? () => setForm(f => ({ ...f, chair_time_duration_hours: String(Math.floor(median / 60)), chair_time_duration_minutes: String(median % 60) })) : undefined} />;
                              })()}
                            </div>}
                          </div>
                        )}

                        {/* Per-day chair time / duration overrides (optional) */}
                        {axes.dialysis && <PatientScheduleOverridesEditor
                          patientId={editing?.id ?? null}
                          activeWeekdays={computeActiveWeekdays(form.transport_type, form.schedule_days, form.recurrence_days)}
                          defaultChairTime={form.chair_time}
                          defaultDurationHours={form.chair_time_duration_hours}
                          defaultDurationMinutes={form.chair_time_duration_minutes}
                          value={scheduleOverrides}
                          onChange={setScheduleOverrides}
                        />}

                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label>Recurrence Start Date<PCRTooltip text="The first date this recurring schedule takes effect. Trips will auto-generate on the selected schedule days starting on this date. Use this to delay a new recurring patient (e.g., they start dialysis next Monday) or to backfill from an earlier date." /></Label>
                            <Input type="date" value={form.recurrence_start_date} onChange={(e) => setForm({ ...form, recurrence_start_date: e.target.value })} />
                          </div>
                        </div>

                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <Label>End Date</Label>
                            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
                              <Checkbox
                                checked={form.no_end_date}
                                onCheckedChange={(v) => setForm({ ...form, no_end_date: !!v, recurrence_end_date: "" })}
                              />
                              No end date
                            </label>
                          </div>
                          {!form.no_end_date && (
                            <Input type="date" value={form.recurrence_end_date} onChange={(e) => setForm({ ...form, recurrence_end_date: e.target.value })} />
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Insurance & Transport Flags */}
                  <div className="border-t pt-3 space-y-3">
                    <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Transport needs</p>
                    {axes.insurance && <>
                    <div className="grid grid-cols-2 gap-3">
                       <div data-focus="member_id">
                        <Label>Member ID<PCRTooltip text={ADMIN_TOOLTIPS.member_id} /></Label>
                        <Input aria-invalid={missingFieldSet.has("member_id")} className={ringIfMissing("member_id")} value={form.member_id} onChange={e => setForm({ ...form, member_id: e.target.value })} /><IntakeFieldError field="member_id" issues={intakeIssues} />
                      </div>
                    </div>
                    <Collapsible>
                      <CollapsibleTrigger className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors w-full py-1">
                        <span>Secondary Insurance</span>
                        {form.secondary_payer && <Badge variant="outline" className="text-[10px] capitalize">{form.secondary_payer}</Badge>}
                      </CollapsibleTrigger>
                      <CollapsibleContent className="space-y-3 pt-2">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label>Secondary Payer<PCRTooltip text={ADMIN_TOOLTIPS.secondary_payer} /></Label>
                            <Select value={form.secondary_payer || "none"} onValueChange={v => setForm({ ...form, secondary_payer: v === "none" ? "" : v, secondary_catalog_payer_id: "" })}>
                              <SelectTrigger><SelectValue placeholder="Select payer" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">— None —</SelectItem>
                                <SelectItem value="medicare">Medicare</SelectItem>
                                <SelectItem value="medicaid">Medicaid</SelectItem>
                                <SelectItem value="facility">Facility</SelectItem>
                                <SelectItem value="cash">Cash / Private</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label>Secondary Member ID<PCRTooltip text={ADMIN_TOOLTIPS.secondary_member_id} /></Label>
                            <Input value={form.secondary_member_id} onChange={e => setForm({ ...form, secondary_member_id: e.target.value })} />
                          </div>
                        </div>
                        {form.secondary_payer && (
                          <InsurancePlanPicker payer={form.secondary_payer} value={form.secondary_catalog_payer_id}
                            label="Secondary insurance plan" id="secondary-insurance-plan"
                            onChange={v => setForm({ ...form, secondary_catalog_payer_id: v })} />
                        )}
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <Label className="text-xs">Group Number</Label>
                            <Input value={form.secondary_group_number} onChange={e => setForm({ ...form, secondary_group_number: e.target.value })} placeholder="Group #" />
                          </div>
                          <div>
                            <Label className="text-xs">Payer ID (EDI)</Label>
                            <Input value={form.secondary_payer_id} onChange={e => setForm({ ...form, secondary_payer_id: e.target.value })} placeholder="Electronic payer ID" />
                          </div>
                          <div>
                            <Label className="text-xs">Payer Phone</Label>
                            <Input value={form.secondary_payer_phone} onChange={e => setForm({ ...form, secondary_payer_phone: e.target.value })} placeholder="Phone number" />
                          </div>
                        </div>
                      </CollapsibleContent>
                    </Collapsible>
                    <Collapsible>
                      <CollapsibleTrigger className="flex items-center gap-2 text-sm font-medium text-muted-foreground hover:text-foreground transition-colors w-full py-1">
                        <span>Tertiary Insurance</span>
                        {form.tertiary_payer && <Badge variant="outline" className="text-[10px] capitalize">{form.tertiary_payer}</Badge>}
                      </CollapsibleTrigger>
                      <CollapsibleContent className="space-y-3 pt-2">
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label>Tertiary Payer</Label>
                            <Select value={form.tertiary_payer || "none"} onValueChange={v => setForm({ ...form, tertiary_payer: v === "none" ? "" : v })}>
                              <SelectTrigger><SelectValue placeholder="Select payer" /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">— None —</SelectItem>
                                <SelectItem value="medicare">Medicare</SelectItem>
                                <SelectItem value="medicaid">Medicaid</SelectItem>
                                <SelectItem value="facility">Facility</SelectItem>
                                <SelectItem value="cash">Cash / Private</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div>
                            <Label>Tertiary Member ID</Label>
                            <Input value={form.tertiary_member_id} onChange={e => setForm({ ...form, tertiary_member_id: e.target.value })} />
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <Label className="text-xs">Group Number</Label>
                            <Input value={form.tertiary_group_number} onChange={e => setForm({ ...form, tertiary_group_number: e.target.value })} placeholder="Group #" />
                          </div>
                          <div>
                            <Label className="text-xs">Payer ID (EDI)</Label>
                            <Input value={form.tertiary_payer_id} onChange={e => setForm({ ...form, tertiary_payer_id: e.target.value })} placeholder="Electronic payer ID" />
                          </div>
                          <div>
                            <Label className="text-xs">Payer Phone</Label>
                            <Input value={form.tertiary_payer_phone} onChange={e => setForm({ ...form, tertiary_payer_phone: e.target.value })} placeholder="Phone number" />
                          </div>
                        </div>
                        <p className="text-[10px] text-muted-foreground">
                          Tertiary claims are auto-spawned after the secondary pays, same as secondary is spawned after the primary pays.
                        </p>
                      </CollapsibleContent>
                    </Collapsible>
                    </>}
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <Label>Mobility<PCRTooltip text={ADMIN_TOOLTIPS.mobility} /></Label>
                        <Select value={form.mobility} onValueChange={v => setForm({ ...form, mobility: v })}>
                          <SelectTrigger aria-invalid={missingFieldSet.has("mobility")} className={ringIfMissing("mobility")}><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ambulatory">Ambulatory</SelectItem>
                            <SelectItem value="wheelchair">Wheelchair</SelectItem>
                            <SelectItem value="stretcher">Stretcher</SelectItem>
                            <SelectItem value="bedbound">Bedbound</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                      {axes.insurance && <div>
                        <Label>One-way Trips/Week Limit<PCRTooltip text={ADMIN_TOOLTIPS.trips_per_week_limit} /></Label>
                        <Input type="number" value={form.trips_per_week_limit} onChange={e => setForm({ ...form, trips_per_week_limit: e.target.value })} placeholder="No limit" />
                        <p className="text-[10px] text-muted-foreground mt-1">Counts each direction. A round-trip dialysis day = 2 legs.</p>
                      </div>}
                    </div>

                    {/* Operational Needs */}
                    <div className="border-t pt-3 space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Operational Needs</p>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <Label>Stairs Required</Label>
                          <Select value={form.stairs_required} onValueChange={v => setForm({ ...form, stairs_required: v, stair_chair_required: v === "full_flight" })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">None</SelectItem>
                              <SelectItem value="few_steps">Few Steps</SelectItem>
                              <SelectItem value="full_flight">Full Flight</SelectItem>
                              <SelectItem value="unknown">Unknown</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label>Special Equipment</Label>
                          <Select value={form.special_equipment_required} onValueChange={v => setForm({ ...form, special_equipment_required: v })}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              <SelectItem value="none">None</SelectItem>
                              <SelectItem value="bariatric_stretcher">Bariatric Stretcher</SelectItem>
                              <SelectItem value="extra_crew">Extra Crew</SelectItem>
                              <SelectItem value="lift_assist">Lift Assist</SelectItem>
                              <SelectItem value="other">Other</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-3">
                        <div>
                          <Label>O₂ LPM<PCRTooltip text={ADMIN_TOOLTIPS.oxygen_lpm} /></Label>
                          <Input type="number" step="0.5" value={form.oxygen_lpm} onChange={e => setForm({ ...form, oxygen_lpm: e.target.value })} placeholder="—" />
                        </div>
                      </div>
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input type="checkbox" checked={form.stair_chair_required} onChange={e => setForm({ ...form, stair_chair_required: e.target.checked })} className="accent-primary" />
                        Stair Chair Required<PCRTooltip text={ADMIN_TOOLTIPS.stair_chair} />
                      </label>
                    </div>
                    <div className="flex flex-wrap gap-4">
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.oxygen_required}
                          onChange={e => setForm({ ...form, oxygen_required: e.target.checked })}
                          className="accent-primary"
                        />
                        Oxygen Required<PCRTooltip text={ADMIN_TOOLTIPS.oxygen_required} />
                      </label>
                    </div>
                    {axes.insurance && <div className="rounded-md border bg-muted/30 p-3 space-y-1">
                      <label className="flex items-center gap-2 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          checked={form.standing_order}
                          onChange={e => setForm({ ...form, standing_order: e.target.checked })}
                          className="accent-primary"
                        />
                        <span className="font-medium">Standing Physician Order on File</span>
                        <PCRTooltip text={ADMIN_TOOLTIPS.standing_order} />
                      </label>
                      <p className="text-[11px] text-muted-foreground pl-6">
                        Physician's signed order on file — separate from the schedule. Upload the signed document under{" "}
                        {editing ? (
                          <button
                            type="button"
                            className="underline text-primary hover:text-primary/80"
                            onClick={() => {
                              const el = document.querySelector('[data-section="documents"]');
                              if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
                            }}
                          >
                            Documents
                          </button>
                        ) : (
                          <span className="font-medium">Documents</span>
                        )}
                        {!editing && " (available after saving this patient)"}
                        {" "}with document type <span className="font-mono text-foreground">Standing Order</span>.
                      </p>
                      {form.standing_order && !editing && (
                        <p className="text-[11px] text-amber-700 dark:text-amber-400 pl-6">
                          Reminder: save the patient, then return here to upload the signed order.
                        </p>
                      )}
                    </div>}
                  </div>

                  {/* Clinical & Billing Defaults — pre-fills the PCR for every transport this patient takes */}
                  <Collapsible open={clinicalDefaultsOpen} onOpenChange={setClinicalDefaultsOpen}>
                    <div className="border-t pt-3">
                      <CollapsibleTrigger className="flex items-center justify-between w-full text-left">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Clinical &amp; Billing Defaults</p>
                          <p className="text-[11px] text-muted-foreground">Pre-fills the PCR every time this patient is transported</p>
                        </div>
                        <span className="text-xs text-muted-foreground">▸</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="space-y-3 mt-3">
                         <div data-focus="icd10">
                          <Label>Standing ICD-10 Codes<PCRTooltip text={ADMIN_TOOLTIPS.icd10_codes_default} /></Label>
                          <div className={ringIfMissing("icd10_codes")}>
                            <ICD10Picker
                              selectedCodes={form.icd10_codes}
                              onCodesChange={(codes) => setForm({ ...form, icd10_codes: codes })}
                              chiefComplaint={form.default_chief_complaint}
                              patientPayer={form.primary_payer}
                            />
                          </div>
                          {icdsAreAutoFilled && (
                            <p className="text-[11px] text-muted-foreground mt-1">
                              Auto-filled from transport type <span className="font-mono">{form.transport_type}</span> — edit to customize per patient.
                            </p>
                          )}
                        </div>
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <Label>Default Chief Complaint<PCRTooltip text={ADMIN_TOOLTIPS.default_chief_complaint} /></Label>
                            <Select
                              value={form.default_chief_complaint || "none"}
                              onValueChange={(v) => {
                                const next = v === "none" ? "" : v;
                                setForm({
                                  ...form,
                                  default_chief_complaint: next,
                                  // Clear _other when moving away from "Other"
                                  default_chief_complaint_other: next === "Other" ? form.default_chief_complaint_other : "",
                                });
                              }}
                            >
                              <SelectTrigger aria-invalid={missingFieldSet.has("default_chief_complaint")} className={ringIfMissing("default_chief_complaint")}><SelectValue placeholder="Select" /></SelectTrigger>
                              <SelectContent className="max-h-72">
                                <SelectItem value="none">— None —</SelectItem>
                                {CHIEF_COMPLAINT_GROUPS.map((g) => (
                                  <SelectGroup key={g.parent}>
                                    <SelectLabel className="text-[10px] tracking-wider text-muted-foreground">{g.parent}</SelectLabel>
                                    {g.items.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                                  </SelectGroup>
                                ))}
                              </SelectContent>
                            </Select>
                            {form.default_chief_complaint === "Other" && (
                              <Input
                                className="mt-2"
                                placeholder="Describe chief complaint…"
                                value={form.default_chief_complaint_other}
                                onChange={(e) => setForm({ ...form, default_chief_complaint_other: e.target.value })}
                              />
                            )}
                          </div>
                          <div>
                            <Label>Default Primary Impression<PCRTooltip text={ADMIN_TOOLTIPS.default_primary_impression} /></Label>
                            <Select
                              value={form.default_primary_impression || "none"}
                              onValueChange={(v) => {
                                const next = v === "none" ? "" : v;
                                setForm({
                                  ...form,
                                  default_primary_impression: next,
                                  default_primary_impression_other: next === "Other" ? form.default_primary_impression_other : "",
                                });
                              }}
                            >
                              <SelectTrigger aria-invalid={missingFieldSet.has("default_primary_impression")} className={ringIfMissing("default_primary_impression")}><SelectValue placeholder="Select" /></SelectTrigger>
                              <SelectContent className="max-h-72">
                                <SelectItem value="none">— None —</SelectItem>
                                {PRIMARY_IMPRESSION_GROUPS.map((g) => (
                                  <SelectGroup key={g.parent}>
                                    <SelectLabel className="text-[10px] tracking-wider text-muted-foreground">{g.parent}</SelectLabel>
                                    {g.items.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                                  </SelectGroup>
                                ))}
                              </SelectContent>
                            </Select>
                            {form.default_primary_impression === "Other" && (
                              <Input
                                className="mt-2"
                                placeholder="Describe primary impression…"
                                value={form.default_primary_impression_other}
                                onChange={(e) => setForm({ ...form, default_primary_impression_other: e.target.value })}
                              />
                            )}
                          </div>
                        </div>
                        <div>
                          <Label>Medical Necessity Reason<PCRTooltip text={ADMIN_TOOLTIPS.default_medical_necessity_reason} /></Label>
                          <Select value={form.default_medical_necessity_reason || "none"} onValueChange={(v) => setForm({ ...form, default_medical_necessity_reason: v === "none" ? "" : v })}>
                            <SelectTrigger aria-invalid={missingFieldSet.has("default_medical_necessity_reason")} className={ringIfMissing("default_medical_necessity_reason")}><SelectValue placeholder="Select" /></SelectTrigger>
                            <SelectContent className="max-h-72">
                              <SelectItem value="none">— None —</SelectItem>
                              {MEDICAL_NECESSITY_REASONS.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-2">
                          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Medical Necessity Criteria</p>
                          {[
                            { key: "default_bed_confined" as const, label: "Bed confined at origin", tip: ADMIN_TOOLTIPS.default_bed_confined },
                            { key: "default_cannot_transfer" as const, label: "Cannot safely transfer without stretcher", tip: ADMIN_TOOLTIPS.default_cannot_transfer },
                            { key: "default_requires_monitoring" as const, label: "Requires medical monitoring during transport", tip: ADMIN_TOOLTIPS.default_requires_monitoring },
                            { key: "default_oxygen_transport" as const, label: "Oxygen required during transport", tip: ADMIN_TOOLTIPS.default_oxygen_transport },
                          ].map((f) => (
                            <label key={f.key} className="flex items-center gap-2 text-sm cursor-pointer">
                              <input type="checkbox" checked={form[f.key]} onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })} className="accent-primary" />
                              {f.label}<PCRTooltip text={f.tip} />
                            </label>
                          ))}
                        </div>

                        {/* Behavioral Health Defaults — psych_transport only */}
                        {axes.psych && (
                          <div className="space-y-3 rounded-md border border-dashed p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Behavioral Health Defaults</p>
                            <div>
                              <Label>Default Authorization Type<PCRTooltip text={ADMIN_TOOLTIPS.default_bh_authorization_type} /></Label>
                              <Select value={form.default_bh_authorization_type || "none"} onValueChange={(v) => setForm({ ...form, default_bh_authorization_type: v === "none" ? "" : v })}>
                                <SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">— None —</SelectItem>
                                  {BH_AUTHORIZATION_TYPES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>Authorizing Facility<PCRTooltip text={ADMIN_TOOLTIPS.default_bh_authorizing_facility} /></Label>
                              <Input value={form.default_bh_authorizing_facility} onChange={(e) => setForm({ ...form, default_bh_authorizing_facility: e.target.value })} />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <Label>Authorizing Physician Name<PCRTooltip text={ADMIN_TOOLTIPS.default_bh_authorizing_physician_name} /></Label>
                                <Input value={form.default_bh_authorizing_physician_name} onChange={(e) => setForm({ ...form, default_bh_authorizing_physician_name: e.target.value })} />
                              </div>
                              <div>
                                <Label>Authorizing Physician NPI<PCRTooltip text={ADMIN_TOOLTIPS.default_bh_authorizing_physician_npi} /></Label>
                                <Input value={form.default_bh_authorizing_physician_npi} onChange={(e) => setForm({ ...form, default_bh_authorizing_physician_npi: e.target.value })} />
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Wound Care Defaults — wound_care or outpatient */}
                        {axes.wound && (
                          <div className="space-y-3 rounded-md border border-dashed p-3">
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Wound Care Defaults</p>
                            <div>
                              <Label>Default Wound Type<PCRTooltip text={ADMIN_TOOLTIPS.default_wound_type} /></Label>
                              <Select value={form.default_wound_type || "none"} onValueChange={(v) => setForm({ ...form, default_wound_type: v === "none" ? "" : v })}>
                                <SelectTrigger aria-invalid={missingFieldSet.has("default_wound_type")} className={ringIfMissing("default_wound_type")}><SelectValue placeholder="Select" /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">— None —</SelectItem>
                                  {WOUND_TYPES.map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                            <div>
                              <Label>Default Wound Location<PCRTooltip text={ADMIN_TOOLTIPS.default_wound_location} /></Label>
                              <Input aria-invalid={missingFieldSet.has("default_wound_location")} className={ringIfMissing("default_wound_location")} value={form.default_wound_location} onChange={(e) => setForm({ ...form, default_wound_location: e.target.value })} placeholder="e.g. left heel, sacrum" /><IntakeFieldError field="default_wound_location" issues={intakeIssues} />
                            </div>
                            <div>
                              <Label>Default Wound Stage<PCRTooltip text={ADMIN_TOOLTIPS.default_wound_stage} /></Label>
                              <Select value={form.default_wound_stage || "none"} onValueChange={(v) => setForm({ ...form, default_wound_stage: v === "none" ? "" : v })}>
                                <SelectTrigger aria-invalid={missingFieldSet.has("default_wound_stage")} className={ringIfMissing("default_wound_stage")}><SelectValue placeholder="Select stage" /></SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="none">— None —</SelectItem>
                                  {PRESSURE_ULCER_STAGES.map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                        )}
                      </CollapsibleContent>
                    </div>
                  </Collapsible>

                  {/* Compliance & Authorization — visible for ALL transport types */}
                  {axes.insurance && <Collapsible defaultOpen={form.pcs_on_file || !!form.prior_auth_utn || form.auth_required || form.hospice_enrolled}>
                    <div className="border-t pt-3">
                      <CollapsibleTrigger className="flex items-center justify-between w-full text-left">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Compliance &amp; Authorization</p>
                          <p className="text-[11px] text-muted-foreground">PCS, prior authorization, and payer compliance documents</p>
                        </div>
                        <span className="text-xs text-muted-foreground">▸</span>
                      </CollapsibleTrigger>
                      <CollapsibleContent className="space-y-3 mt-3">
                        {/* RSNAT Prior Authorization (Medicare repetitive non-emergency) */}
                        <div className="rounded-md border border-dashed p-3 space-y-2">
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">RSNAT Prior Auth (Medicare)</p>
                            <p className="text-[11px] text-muted-foreground">Required when a Medicare patient runs ≥3 round trips/10 days or ≥1/week for ≥3 weeks. UTN from MAC affirmative decision.</p>
                          </div>
                          <div>
                            <Label>UTN (Unique Tracking Number)<PCRTooltip text={ADMIN_TOOLTIPS.prior_auth_utn} /></Label>
                            <Input aria-invalid={missingFieldSet.has("prior_auth_utn")}
                              className={ringIfMissing("prior_auth_utn")}
                              value={form.prior_auth_utn}
                              onChange={(e) => setForm({ ...form, prior_auth_utn: e.target.value })}
                              placeholder="e.g. UTN1234567890"
                            /><IntakeFieldError field="prior_auth_utn" issues={intakeIssues} />
                          </div>
                          <div className="grid grid-cols-2 gap-3">
                            <div>
                              <Label>Auth Period Start<PCRTooltip text={ADMIN_TOOLTIPS.prior_auth_period_start} /></Label>
                              <Input type="date" value={form.prior_auth_period_start} onChange={(e) => setForm({ ...form, prior_auth_period_start: e.target.value })} />
                            </div>
                            <div>
                              <Label>Auth Period End<PCRTooltip text={ADMIN_TOOLTIPS.prior_auth_period_end} /></Label>
                              <Input type="date" value={form.prior_auth_period_end} onChange={(e) => setForm({ ...form, prior_auth_period_end: e.target.value })} />
                            </div>
                          </div>
                          <div>
                            <Label>Round Trips Authorized</Label>
                            <Input type="number" min={1} max={40} value={form.prior_auth_trips_authorized} onChange={(e) => setForm({ ...form, prior_auth_trips_authorized: e.target.value })} placeholder="40" />
                            <p className="text-[11px] text-muted-foreground">From the MAC decision — up to 40 per 60-day period; enter fewer if the MAC authorized less.</p>
                          </div>
                        </div>
                        {/* PCS */}
                        <div className={`flex items-center justify-between rounded-md px-1 ${ringIfMissing("pcs_on_file")}`}>
                          <Label>PCS on File<PCRTooltip text={ADMIN_TOOLTIPS.pcs_on_file ?? "Physician Certification Statement on file for this patient."} /></Label>
                          <Switch checked={form.pcs_on_file} onCheckedChange={(v) => setForm({ ...form, pcs_on_file: v })} />
                        </div>
                        {form.pcs_on_file && (
                          <div className="space-y-3 pl-1">
                            <PcsDocumentStatus patientId={editing?.id ?? null} companyId={activeCompanyId} signedDate={form.pcs_signed_date} refreshKey={pcsDocRefresh} />
                            <div>
                              <Label>PCS Signed Date<PCRTooltip text={ADMIN_TOOLTIPS.pcs_signed_date} /></Label>
                              <Input type="date" value={form.pcs_signed_date} onChange={(e) => setForm({ ...form, pcs_signed_date: e.target.value })} />
                            </div>
                            {form.pcs_signed_date && (() => {
                              const expDate = addDays(parseISO(form.pcs_signed_date), 60);
                              const daysLeft = differenceInDays(expDate, new Date());
                              const colorClass = daysLeft < 0 ? "text-destructive" : daysLeft <= 14 ? "text-[hsl(var(--status-yellow))]" : "text-emerald-600";
                              return (
                                <p className={`text-xs font-medium ${colorClass}`}>
                                  Expires: {format(expDate, "MMM dd, yyyy")}
                                  {daysLeft < 0 ? " (Expired)" : daysLeft <= 14 ? ` (${daysLeft} days left)` : ""}
                                </p>
                              );
                            })()}
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <Label>PCS Physician Name<PCRTooltip text={ADMIN_TOOLTIPS.pcs_physician_name} /></Label>
                                <Input value={form.pcs_physician_name} onChange={(e) => setForm({ ...form, pcs_physician_name: e.target.value })} placeholder="Dr. Jane Smith" />
                              </div>
                              <div>
                                <Label>PCS Physician NPI<PCRTooltip text={ADMIN_TOOLTIPS.pcs_physician_npi} /></Label>
                                <Input aria-invalid={missingFieldSet.has("pcs_physician_npi")}
                                  className={ringIfMissing("pcs_physician_npi")}
                                  value={form.pcs_physician_npi}
                                  onChange={(e) => setForm({ ...form, pcs_physician_npi: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                                  placeholder="10-digit NPI"
                                  inputMode="numeric"
                                /><IntakeFieldError field="pcs_physician_npi" issues={intakeIssues} />
                                {form.pcs_physician_npi && !isValidNpi(form.pcs_physician_npi) && (
                                  <p className="text-[11px] text-destructive mt-1">
                                    {/^\d{10}$/.test(form.pcs_physician_npi) ? NPI_INVALID_MESSAGE : "NPI must be exactly 10 digits."}
                                  </p>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {/* Other Payer Authorization (non-RSNAT) — Medicaid MCO, commercial pre-auth */}
                        <div className="rounded-md border border-dashed p-3 space-y-2">
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Other Payer Authorization (non-RSNAT)</p>
                            <p className="text-[11px] text-muted-foreground">Medicaid MCO, commercial pre-auth, or other payer-specific authorization.</p>
                          </div>
                          <div className="flex items-center justify-between">
                            <Label>Authorization Required<PCRTooltip text={ADMIN_TOOLTIPS.other_payer_auth} /></Label>
                            <Switch checked={form.auth_required} onCheckedChange={(v) => setForm({ ...form, auth_required: v })} />
                          </div>
                          {form.auth_required && (
                            <div>
                              <Label>Authorization Expiration<PCRTooltip text={ADMIN_TOOLTIPS.auth_expiration} /></Label>
                              <Input type="date" value={form.auth_expiration} onChange={(e) => setForm({ ...form, auth_expiration: e.target.value })} />
                            </div>
                          )}
                        </div>
                        {/* Hospice (Rule 3a) — when enrolled + Medicare, terminal-illness
                            transport bills to hospice, not Medicare Part B. Block clears
                            on the claim with the "unrelated to terminal illness" confirm. */}
                        <div
                          id="hospice"
                          className={`rounded-md border border-dashed p-3 space-y-2 ${ringIfMissing("hospice")}`}
                        >
                          <div>
                            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Hospice Enrollment</p>
                            <p className="text-[11px] text-muted-foreground">
                              When enrolled, Medicare claims block unless the trip is confirmed unrelated to the terminal illness on the claim.
                            </p>
                          </div>
                          <div className="flex items-center justify-between">
                            <Label>Hospice Enrolled</Label>
                            <Switch
                              checked={!!form.hospice_enrolled}
                              onCheckedChange={(v) => setForm({ ...form, hospice_enrolled: v })}
                            />
                          </div>
                          {form.hospice_enrolled && (
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <Label>Hospice Election Date</Label>
                                <Input
                                  type="date"
                                  value={form.hospice_election_date}
                                  onChange={(e) => setForm({ ...form, hospice_election_date: e.target.value })}
                                />
                              </div>
                              <div>
                                <Label>Terminal Illness ICD-10</Label>
                                <Input
                                  value={form.terminal_illness_icd}
                                  onChange={(e) => setForm({ ...form, terminal_illness_icd: e.target.value })}
                                  placeholder="e.g. C34.90"
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      </CollapsibleContent>
                    </div>
                  </Collapsible>}

                  {/* Documents section — visible only when editing */}
                  {editing && (
                    <div className="border-t pt-3" data-section="documents">
                      <DocumentAttachments
                        recordType="patient"
                        recordId={editing.id}
                        companyId={activeCompanyId}
                        allowUpload={true}
                        allowDelete={true}
                        onChanged={() => setPcsDocRefresh((n) => n + 1)}
                      />
                    </div>
                  )}

                  {intakeIssues.length > 0 && <div className="space-y-1" role="alert">{intakeIssues.map(i => <p key={i.field} className="text-xs text-destructive">{i.label} is required.</p>)}</div>}
                  {dupWarning && !editing && (
                    <div className="flex items-start gap-2 rounded-md border border-[hsl(var(--status-yellow))]/40 bg-[hsl(var(--status-yellow-bg))] px-3 py-2">
                      <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[hsl(var(--status-yellow))]" />
                      <p className="text-xs text-foreground">
                        A patient named <strong>'{dupWarning}'</strong> with this date of birth already exists — continue? Click "Add Patient" again to proceed anyway.
                      </p>
                    </div>
                  )}
                  <Button onClick={handleSave} disabled={saving}>
                    {saving ? (editing ? "Saving..." : "Adding...") : (editing ? "Save Changes" : "Add Patient")}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
        </div>

        {/* Table */}
        <div className="rounded-lg border bg-card">
          <div className="overflow-x-auto">
            <table className="w-full text-sm min-w-[800px]">
              <thead>
                <tr className="border-b text-left text-xs font-medium uppercase text-muted-foreground">
                  <th className="px-4 py-3 w-10">
                    <Checkbox
                      checked={allFilteredSelected}
                      onCheckedChange={toggleSelectAll}
                      aria-label="Select all"
                    />
                  </th>
                  <th className="px-4 py-3">Name</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Schedule</th>
                  <th className="px-4 py-3">Phone</th>
                  <th className="px-4 py-3">Weight</th>
                  <th className="px-4 py-3 w-20"></th>
                </tr>
              </thead>
              <tbody>
                {paginated.map((p) => {
                  const isHeavy = (p.weight_lbs ?? 0) > 200;
                  const isInactive = (p as any).status !== "active";
                  const tType = (p as any).transport_type ?? "dialysis";
                  const isChecked = selected.has(p.id);
                  // Compliance expiration warning for dialysis patients
                  const complianceWarning = (() => {
                    if (tType !== "dialysis") return null;
                    const now = new Date();
                    const pcsExp = (p as any).pcs_expiration_date ? parseISO((p as any).pcs_expiration_date) : null;
                    const authExp = (p as any).prior_auth_period_end ? parseISO((p as any).prior_auth_period_end) : null;
                    const pcsOnFile = (p as any).pcs_on_file;
                    const authOnFile = !!(p as any).prior_auth_utn;
                    let worst: "expired" | "expiring" | null = null;
                    if (pcsOnFile && pcsExp) {
                      const d = differenceInDays(pcsExp, now);
                      if (d < 0) worst = "expired";
                      else if (d <= 14) worst = worst === "expired" ? "expired" : "expiring";
                    }
                    if (authOnFile && authExp) {
                      const d = differenceInDays(authExp, now);
                      if (d < 0) worst = "expired";
                      else if (d <= 14 && worst !== "expired") worst = "expiring";
                    }
                    return worst;
                  })();
                  return (
                    <tr
                      key={p.id}
                      className={`border-b last:border-0 transition-colors ${isInactive ? "opacity-60" : ""} ${isChecked ? "bg-primary/5" : ""}`}
                    >
                      <td className="px-4 py-3">
                        <Checkbox
                          checked={isChecked}
                          onCheckedChange={() => toggleOne(p.id)}
                          aria-label={`Select ${p.first_name} ${p.last_name}`}
                        />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => setViewPatient(p)}
                            className="font-medium text-card-foreground hover:text-primary hover:underline underline-offset-2 text-left"
                            title="View patient profile, trips, and claims"
                          >
                            {p.first_name} {p.last_name}
                          </button>
                          {isSystemCreator && (p as any).is_template && (
                            <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-primary/40 text-primary gap-1">
                              <FlaskConical className="h-2.5 w-2.5" />
                              Template
                            </Badge>
                          )}
                          {isHeavy && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[hsl(var(--status-yellow-bg))] px-2 py-0.5 text-[10px] font-semibold text-[hsl(var(--status-yellow))]" title="Electric stretcher required">
                              <Zap className="h-3 w-3" /> &gt;200
                            </span>
                          )}
                          {complianceWarning && (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  {complianceWarning === "expired" ? (
                                    <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0" />
                                  ) : (
                                    <Clock className="h-3.5 w-3.5 text-[hsl(var(--status-yellow))] shrink-0" />
                                  )}
                                </TooltipTrigger>
                                <TooltipContent>
                                  {complianceWarning === "expired" ? "PCS or auth expired" : "PCS or auth expiring soon"}
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3"><PatientStatusBadge status={(p as any).status ?? "active"} /></td>
                      <td className="px-4 py-3">
                        <span className={`text-xs rounded-full px-2 py-0.5 font-medium ${
                          tType === "dialysis" ? "bg-primary/10 text-primary" :
                          tType === "outpatient" ? "bg-[hsl(var(--status-yellow-bg))] text-[hsl(var(--status-yellow))]" :
                          "bg-muted text-muted-foreground"
                        }`}>
                          {tType === "dialysis" ? "Dialysis" : tType === "outpatient" ? "Outpatient" : tType === "private_pay" ? "Private Pay" : tType}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {(() => {
                          const rd = (p as any).recurrence_days;
                          const sd = p.schedule_days;
                          const DAY_NAMES = ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
                          if (rd && rd.length > 0) return rd.sort((a:number,b:number)=>a-b).map((d:number) => DAY_NAMES[d] ?? `Day${d}`).join(", ");
                          if (sd === "MWF") return "Mon, Wed, Fri";
                          if (sd === "TTS") return "Tue, Thu, Sat";
                          if (sd) return sd;
                          return "No schedule";
                        })()}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{p.phone ?? "—"}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {p.weight_lbs ? (
                          <span className={isHeavy ? "font-semibold text-[hsl(var(--status-yellow))]" : ""}>
                            {p.weight_lbs} lbs
                          </span>
                        ) : "—"}
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1">
                          {canCheckEligibility && clearinghouseConfigured && (
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => checkEligibility(p.id)}
                              disabled={checkingEligibility === p.id}
                              title="Check Eligibility"
                            >
                              {checkingEligibility === p.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                            </Button>
                          )}
                          {(() => {
                            const elig = eligibilityResults.get(p.id);
                            if (!elig) return null;
                            return elig.is_eligible ? (
                              <Badge className="bg-[hsl(var(--status-green))]/10 text-[hsl(var(--status-green))] border-[hsl(var(--status-green))]/30 text-[9px] px-1.5 py-0">
                                Verified
                              </Badge>
                            ) : elig.is_eligible === false ? (
                              <Badge variant="destructive" className="text-[9px] px-1.5 py-0">
                                Inactive
                              </Badge>
                            ) : null;
                          })()}
                          <Button variant="ghost" size="icon" onClick={() => openEdit(p)}>
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          {isSystemCreator && (
                            <Button
                              variant={(p as any).is_template ? "default" : "outline"}
                              size="sm"
                              className="h-7 gap-1 px-2 text-[11px]"
                              onClick={() => toggleTemplate(p)}
                              title={(p as any).is_template ? "Unmark as simulation template" : "Mark as simulation template"}
                            >
                              {(p as any).is_template
                                ? <><BookmarkCheck className="h-3 w-3" /> Template</>
                                : <><Bookmark className="h-3 w-3" /> Template</>}
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => setDeleteTarget(p)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {filtered.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-muted-foreground">No patients found</td></tr>
                )}
              </tbody>
            </table>
          </div>
          {filtered.length > 0 && (
            <TablePagination
              page={page}
              pageSize={pageSize}
              totalItems={filtered.length}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          )}
        </div>
      </div>

      {/* Single delete confirmation */}
      <AlertDialog open={!!deleteTarget} onOpenChange={(o) => { if (!o) setDeleteTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete Patient?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <strong>{deleteTarget?.first_name} {deleteTarget?.last_name}</strong> and all their associated runs and scheduling legs. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleDelete}
              disabled={deleting}
            >
              {deleting ? "Deleting..." : "Delete Patient"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Bulk delete confirmation */}
      <AlertDialog open={bulkDeleteOpen} onOpenChange={setBulkDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {selected.size} Patient{selected.size > 1 ? "s" : ""}?</AlertDialogTitle>
            <AlertDialogDescription>
              This will permanently delete <strong>{selected.size}</strong> patient{selected.size > 1 ? "s" : ""} along with all associated runs and scheduling legs. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={handleBulkDelete}
              disabled={bulkDeleting}
            >
              {bulkDeleting ? "Deleting..." : `Delete ${selected.size} Patient${selected.size > 1 ? "s" : ""}`}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* View Patient dialog — read-only profile, trips, claims */}
      <PatientViewDialog
        patient={viewPatient}
        initialTab={viewInitialTab}
        onOpenChange={(o) => { if (!o) { setViewPatient(null); setViewInitialTab(undefined); } }}
      />

      {/* Claim timeline drawer — opened from Claims tab inside PatientViewDialog.
          URL-driven (?claim=); closing it does not affect the View dialog. */}
      <ClaimTimelineDrawer />
    </AdminLayout>
  );
}
