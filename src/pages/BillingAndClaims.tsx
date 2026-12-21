import { claimModifierFlags } from "@/lib/claim-modifier-flags";
import { saveChargeMasterRate } from "@/lib/charge-master-save";
import { matchDialysisFacilityMeta } from "@/lib/dialysis-facility-meta";
import { selectClaimUtn } from "@/lib/claim-utn";
import { useEffect, useState, useCallback, useRef } from "react";
import { voidClaimsForCancelledTrip, VOIDABLE_CLAIM_STATUSES } from "@/lib/cancel-trip";
import { useSearchParams, Link } from "react-router-dom";
import { PageLoader } from "@/components/ui/page-loader";
import { Skeleton } from "@/components/ui/skeleton";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { SubmissionQueueErrorsPanel } from "@/components/billing/SubmissionQueueErrorsPanel";
import { SubmissionPipelineStrip } from "@/components/billing/SubmissionPipelineStrip";
import { BillingPipelineHeader } from "@/components/billing/BillingPipelineHeader";
import { JustArrivedRibbon } from "@/components/billing/JustArrivedRibbon";
import { TimelyFilingStrip } from "@/components/billing/TimelyFilingStrip";
import { useSchedulingStore } from "@/hooks/useSchedulingStore";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DollarSign, AlertTriangle, CheckCircle, XCircle, RefreshCw, Settings2, ClipboardList, ShieldAlert, Download, Info, X, FileText, TrendingUp, Send, Loader2, Wrench, BookOpen, FlaskConical, RotateCcw } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { PayerDirectoryTab } from "@/components/billing/PayerDirectoryTab";
import { PayerSetupNotice } from "@/components/billing/PayerSetupNotice";
import { MissingMoneyDetail } from "@/components/billing/MissingMoneyPanel";
import { DenialRecoveryEngine } from "@/components/billing/DenialRecoveryEngine";
import { ClaimTimelineDrawer } from "@/components/billing/ClaimTimelineDrawer";
import { RemittanceActivityPanel } from "@/components/billing/RemittanceActivityPanel";
import { RemittanceHistoryPanel } from "@/components/billing/RemittanceHistoryPanel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";

const DISMISSED_KEY = "charge_master_notice_dismissed_at";

function ChargeRateNotice({ chargeMaster }: { chargeMaster: ChargeMaster[] }) {
  const [dismissed, setDismissed] = useState(false);

  const mostRecentEdit = chargeMaster.reduce((latest, r) => {
    const d = new Date(r.updated_at).getTime();
    return d > latest ? d : latest;
  }, 0);

  const stale = mostRecentEdit > 0 && Date.now() - mostRecentEdit > 365 * 24 * 60 * 60 * 1000;

  useEffect(() => {
    if (stale) {
      setDismissed(false);
      localStorage.removeItem(DISMISSED_KEY);
      return;
    }
    const stored = localStorage.getItem(DISMISSED_KEY);
    if (stored) setDismissed(true);
  }, [stale]);

  if (dismissed && !stale) return null;

  return (
    <Alert className="border-blue-300/50 bg-blue-50/60 dark:bg-blue-950/20 dark:border-blue-700/40">
      <Info className="h-4 w-4 text-blue-600 dark:text-blue-400" />
      <AlertDescription className="flex items-start justify-between gap-4 text-sm text-blue-900 dark:text-blue-200">
        <span>
          Rates are pre-loaded from the 2025 CMS Ambulance Fee Schedule for Georgia urban service areas.
          Verify these rates match your service area and update them annually when CMS publishes new rates.
          Medicare and Medicaid rates vary by state and urban versus rural designation.
        </span>
        <button
          onClick={() => { setDismissed(true); localStorage.setItem(DISMISSED_KEY, new Date().toISOString()); }}
          className="shrink-0 rounded p-0.5 hover:bg-blue-200/60 dark:hover:bg-blue-800/40"
          aria-label="Dismiss notice"
        >
          <X className="h-4 w-4" />
        </button>
      </AlertDescription>
    </Alert>
  );
}
import { downloadCSV } from "@/lib/csv-export";
import { logAuditEvent } from "@/lib/audit-logger";
import { ClaimAdjustmentHistory } from "@/components/billing/ClaimAdjustmentHistory";
import { TripStatusTimeline } from "@/components/billing/TripStatusTimeline";
import { toast } from "sonner";
import { PCRTooltip } from "@/components/pcr/PCRTooltip";
import { ADMIN_TOOLTIPS } from "@/lib/admin-tooltips";
import { CleanTripBadge } from "@/components/billing/CleanTripBadge";
import { detectClaimBlockers, detectPcsDocumentFlags, fetchClaimBlockerSnapshot, isAddressIssue } from "@/lib/claim-blockers";
import { loadProviderState, loadTransportAddressContext, resolveTransportAddressCheck } from "@/lib/claim-transport-address";
import { pcsDocumentDatesFor } from "@/lib/pcs-document";
import { expectedRevenueBasisLabel } from "@/lib/expected-payment";
import { loadPcsDocumentIndex } from "@/lib/pcs-document-loader";
import { InfoTip } from "@/components/ui/info-tip";
import { useFocusScroll } from "@/lib/use-focus-scroll";
import { BillingQueueView } from "@/components/billing/BillingQueueView";
import { computeHcpcsCodes, computeCleanTripStatus } from "@/lib/billing-utils";
import { PAYER_KEYS, normalizePayerKey, payerLabel } from "@/lib/payer-vocabulary";
import { normalizePayerClass, selectRateForPayerClass, rateFlagMessage, type PayerClass } from "@/lib/payer-class";
import { useSimulationSession } from "@/hooks/useSimulationSession";
import { useSimulationCompanyState } from "@/hooks/useIsSimulationCompany";
import { SecondaryClaimPanel } from "@/components/billing/SecondaryClaimPanel";
import { RevenueCycleTab } from "@/components/billing/RevenueCycleTab";
import { EmergencyEventPanel } from "@/components/billing/EmergencyEventPanel";
import { queueClaimsForSubmission } from "@/lib/queue-claims-for-submission";
import { fetchSubmissionMode } from "@/lib/submission-mode";
import { ReleaseReviewDialog } from "@/components/billing/ReleaseReviewDialog";
import { PreSubmitChecklist } from "@/components/billing/PreSubmitChecklist";

import {
  type ClaimStatus,
  type ClaimTab,
  tabForStatus,
  subLabelForStatus,
} from "@/lib/claim-status-tabs";

interface ClaimRecord {
  id: string;
  trip_id: string;
  patient_id: string;
  run_date: string;
  payer_type: string;
  payer_name: string | null;
  member_id: string | null;
  base_charge: number;
  mileage_charge: number;
  extras_charge: number;
  total_charge: number;
  amount_paid: number | null;
  denial_reason: string | null;
  denial_code: string | null;
  status: ClaimStatus;
  submitted_at: string | null;
  paid_at: string | null;
  notes: string | null;
  origin_type: string | null;
  destination_type: string | null;
  hcpcs_codes: string[] | null;
  hcpcs_modifiers: string[] | null;
  updated_at?: string;
  is_test_submission?: boolean;
  // joined
  patient_name?: string;
  // trip data for badge
  trip_loaded_miles?: number | null;
  trip_signature?: boolean;
  trip_pcs?: boolean;
  trip_loaded_at?: string | null;
  trip_dropped_at?: string | null;
  trip_type?: string | null;
  // secondary insurance & remittance
  patient_responsibility_amount?: number | null;
  secondary_claim_generated?: boolean;
  icd10_codes?: string[] | null;
  // patient secondary insurance info (joined)
  patient_secondary_payer?: string | null;
  patient_secondary_member_id?: string | null;
  patient_secondary_payer_id?: string | null;
}

interface ChargeMaster {
  id: string;
  payer_type: string;
  base_rate: number;
  mileage_rate: number;
  wait_rate_per_min: number;
  oxygen_fee: number;
  extra_attendant_fee: number;
  bariatric_fee: number;
  updated_at: string;
  auto_seeded?: boolean;
  needs_review?: boolean;
}

const CLAIM_COLUMNS: { status: ClaimTab; label: string; icon: React.ReactNode; color: string; help: string }[] = [
  { status: "ready_to_bill", label: "Ready to Bill", icon: <DollarSign className="h-4 w-4" />, color: "border-primary/30 bg-primary/5", help: "Claims staged to go out on the next submission. This bucket is where a claim waits — it is NOT a promise that it's clean. Any card showing a red BLOCKED badge still has a missing piece (PCS, ICD-10, signature, mileage) and will be held back until you fix it. Fix the blockers, then submit." },
  { status: "submitted", label: "Submitted", icon: <RefreshCw className="h-4 w-4" />, color: "border-[hsl(var(--status-yellow))]/30 bg-[hsl(var(--status-yellow-bg))]", help: "Sent to the clearinghouse and waiting on the payer. Nothing to do here unless an acknowledgment comes back rejected — then the claim moves itself to Needs Correction." },
  { status: "paid", label: "Paid", icon: <CheckCircle className="h-4 w-4" />, color: "border-[hsl(var(--status-green))]/30 bg-[hsl(var(--status-green))]/5", help: "The payer sent money and the remittance posted. Check the paid amount against the expected amount — short payments show up in Missing Money as 'Paid Short'." },
  { status: "denied", label: "Denied", icon: <XCircle className="h-4 w-4" />, color: "border-destructive/30 bg-destructive/5", help: "The payer processed the claim and refused to pay it, with a CARC reason code. Use Recover to work the denial: the engine tells you what caused it and what to fix before resubmitting." },
  { status: "needs_correction", label: "Needs Correction", icon: <AlertTriangle className="h-4 w-4" />, color: "border-orange-400/30 bg-orange-50 dark:bg-orange-950/20", help: "The claim never reached the payer — the clearinghouse or a front-end edit (999 / 277CA) kicked it back for a format or data problem. Fix the flagged field and it re-stages to Ready to Bill." },
  { status: "needs_review", label: "Needs Review", icon: <ShieldAlert className="h-4 w-4" />, color: "border-amber-500/30 bg-amber-50 dark:bg-amber-950/20", help: "New or uncertain claims the app will not stage on its own — missing documentation, an unmapped payer, or a rule it can't judge. A human decides here. Once the gaps clear, the claim promotes to Ready to Bill automatically." },
];


const PAYER_TYPES = PAYER_KEYS;

/** Most recent claims loaded into the board. Tab counts warn when more exist. */
const CLAIM_PAGE_LIMIT = 1000;

export default function BillingAndClaims() {
  const { activeCompanyId } = useAuth();
  const [claims, setClaims] = useState<ClaimRecord[]>([]);
  const [chargeMaster, setChargeMaster] = useState<ChargeMaster[]>([]);
  const [loading, setLoading] = useState(true);
  const [claimsTruncated, setClaimsTruncated] = useState(false);
  const [selectedClaim, setSelectedClaim] = useState<ClaimRecord | null>(null);
  const [editForm, setEditForm] = useState({
    status: "ready_to_bill" as ClaimStatus,
    amount_paid: "", denial_reason: "", denial_code: "", notes: "",
    hospice_unrelated_to_terminal: false,
  });
  const [savingClaim, setSavingClaim] = useState(false);
  const [recoveryClaimId, setRecoveryClaimId] = useState<ClaimRecord | null>(null);
  const [editingRate, setEditingRate] = useState<ChargeMaster | null>(null);
  const [rateForm, setRateForm] = useState({
    payer_type: "default", base_rate: "", mileage_rate: "", wait_rate_per_min: "",
    oxygen_fee: "", extra_attendant_fee: "", bariatric_fee: "",
  });
  const [savingRate, setSavingRate] = useState(false);
  const [addingRate, setAddingRate] = useState(false);
  const [rateErrors, setRateErrors] = useState({ base_rate: "", mileage_rate: "" });
  const [queueTrips, setQueueTrips] = useState<any[]>([]);
  const [queueLoading, setQueueLoading] = useState(true);
  const [payerRulesMap, setPayerRulesMap] = useState<Map<string, any>>(new Map());
  const { selectedDate: sharedDate, setSelectedDate: setSharedDate } = useSchedulingStore();
  const dateFilter = sharedDate;
  const setDateFilter = setSharedDate;
  const [overrideLogs, setOverrideLogs] = useState<any[]>([]);
  const [overrideLogSort, setOverrideLogSort] = useState<"date" | "user" | "reason">("date");
  const [searchParams] = useSearchParams();
  // Trip Queue lives on /trips now (Trips & Clinical owns the lifecycle).
  // Default Money to Claims Board; legacy ?tab=trip-queue redirects to claims.
  const rawInitialTab = searchParams.get("tab");
  const initialTab = !rawInitialTab || rawInitialTab === "trip-queue" ? "claims" : rawInitialTab;
  useFocusScroll();
  const [activeTab, setActiveTab] = useState(initialTab);
  const [secondaryFilter, setSecondaryFilter] = useState(false);
  const [hideTestClaims, setHideTestClaims] = useState(false);
  const [statusTab, setStatusTab] = useState<ClaimTab>("ready_to_bill");
  const [statusPage, setStatusPage] = useState(1);
  const STATUS_PAGE_SIZE = 25;
  const { simulationRunId, refreshToken } = useSimulationSession();
  // `resolved` matters: until we know whether this tenant is the sandbox, the
  // claim query would run with the wrong scope and the counts would flicker
  // (e.g. Ready to Bill 6 → 7) as the flag settles. Hold the fetch instead.
  const { isSim: isSimulationCompany, resolved: simFlagResolved } = useSimulationCompanyState();
  const [clearinghouseConfigured, setClearinghouseConfigured] = useState(false);
  const [oaSending, setOaSending] = useState(false);
  const [oaReceiving, setOaReceiving] = useState(false);
  const [remittanceRefreshKey, setRemittanceRefreshKey] = useState(0);
  const [reversalClaimIds, setReversalClaimIds] = useState<Set<string>>(new Set());
  // PCS quick-fix dialog — opened from a claim card's "Open PCS panel" link.
  const [pcsCheckTarget, setPcsCheckTarget] = useState<{ tripId: string; patientId: string | null } | null>(null);
  // Review-and-release: the human step in front of every submission.
  const [reviewOpen, setReviewOpen] = useState(false);
  // Live vs test is decided SOLELY by company type (see src/lib/submission-mode.ts).
  const [submissionIsTest, setSubmissionIsTest] = useState(false);
  // Claims sitting in claim_submission_queue with status 'pending' — queued by
  // us but not yet uploaded by the SFTP worker.
  const [pendingUploadIds, setPendingUploadIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!activeCompanyId) return;
    let cancelled = false;
    fetchSubmissionMode(activeCompanyId).then(mode => {
      if (!cancelled) setSubmissionIsTest(mode.isTest);
    });
    return () => { cancelled = true; };
  }, [activeCompanyId]);

  // Reloads overlap (a save, a sync, a tab change). Only the most recently
  // started one may write state, or an older read can put pre-save values back.
  const fetchDataSeq = useRef(0);
  const fetchData = useCallback(async () => {
    if (!simFlagResolved) return; // scope not known yet — avoid a wrong-scope read
    const fetchSeq = ++fetchDataSeq.current;
    setLoading(true);

    // Creators have cross-tenant read on claim_records — scope explicitly, never rely on RLS alone.
    const scopedCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;

    let claimsQuery = supabase.from("claim_records" as any).select("*").eq("company_id", scopedCompanyId).order("run_date", { ascending: false }).limit(CLAIM_PAGE_LIMIT);
    if (!isSimulationCompany) {
      claimsQuery = claimsQuery.or("is_simulated.eq.false,is_simulated.is.null");
    }
    // In real tenants, scope to the active simulation run when one is set.
    // In the sim company itself (App Simulator), show ALL seeded claims so
    // OATEST trips created without a simulation_run_id are still visible.
    if (simulationRunId && !isSimulationCompany) {
      claimsQuery = claimsQuery.eq("simulation_run_id", simulationRunId);
    }

    // True total, so the tab counts can tell the truth when the page above is capped.
    const totalClaimsQuery = supabase
      .from("claim_records" as any)
      .select("id", { count: "exact", head: true })
      .eq("company_id", scopedCompanyId);

    const [{ data: claimRows }, { count: totalClaimCount }, { data: rateRows }, { data: payerRules }, { data: pendingQueueRows }] = await Promise.all([
      claimsQuery,
      totalClaimsQuery,
      supabase.from("charge_master" as any).select("*").eq("company_id", scopedCompanyId).order("payer_type"),
      supabase.from("payer_billing_rules" as any).select("*"),
      supabase.from("claim_submission_queue" as any).select("claim_ids").eq("company_id", scopedCompanyId).eq("status", "pending"),
    ]);
    setClaimsTruncated((totalClaimCount ?? 0) > ((claimRows ?? []) as any[]).length);

    // "Queued" is not "uploaded": these claims are waiting on the SFTP worker.
    const pendingIds = new Set<string>();
    ((pendingQueueRows ?? []) as any[]).forEach((r: any) =>
      (r.claim_ids ?? []).forEach((id: string) => pendingIds.add(id)),
    );
    setPendingUploadIds(pendingIds);

    const prMap = new Map<string, any>();
    (payerRules ?? []).forEach((r: any) => prMap.set(r.payer_type, r));
    setPayerRulesMap(prMap);

    const patientIds = [...new Set(((claimRows ?? []) as any[]).map((c: any) => c.patient_id).filter(Boolean))];
    const tripIds = [...new Set(((claimRows ?? []) as any[]).map((c: any) => c.trip_id).filter(Boolean))];
    const [{ data: pRows }, { data: tripRows }, { data: dialysisFacRows }] = await Promise.all([
      patientIds.length > 0
        ? supabase.from("patients").select("id, first_name, last_name, dob, sex, primary_payer, member_id, pickup_address, secondary_payer, secondary_member_id, secondary_payer_id, pcs_on_file, pcs_signed_date, pcs_expiration_date, prior_auth_utn, prior_auth_period_start, prior_auth_period_end, standing_order, recurrence_days, hospice_enrolled, hospice_election_date, terminal_illness_icd").in("id", patientIds)
        : Promise.resolve({ data: [] }),
      tripIds.length > 0
        ? supabase.from("trip_records" as any).select("id, leg_id, loaded_miles, signature_obtained, pcs_attached, origin_type, destination_type, loaded_at, dropped_at, trip_type, updated_at, pickup_location, destination_location, leg:scheduling_legs!trip_records_leg_id_fkey(is_oneoff, oneoff_name, oneoff_pickup_address)").in("id", tripIds)
        : Promise.resolve({ data: [] }),
      // Dialysis facilities (active company only) so cards resolve G/J from the facility record, like the 837P.
      supabase.from("facilities" as any).select("name, address, facility_type, dialysis_subtype").eq("company_id", scopedCompanyId).eq("facility_type", "dialysis"),
    ]);
    const dialysisFacs = ((dialysisFacRows ?? []) as any[]);
    // Signed-PCS documents on these patients / trips (null = lookup failed).
    const pcsDocs = await loadPcsDocumentIndex(scopedCompanyId, [...patientIds, ...tripIds]);
    // Pickup / drop-off addresses resolved exactly like the 837P paths, so a
    // card shows the address hold before the biller tries to export.
    const [addressCtx, providerState] = await Promise.all([
      loadTransportAddressContext(scopedCompanyId, tripIds as string[]),
      loadProviderState(scopedCompanyId),
    ]);

    const pMap = new Map((pRows ?? []).map((p: any) => [p.id, {
      name: `${p.first_name} ${p.last_name}`,
      dob: p.dob,
      sex: p.sex,
      primary_payer: p.primary_payer,
      member_id: p.member_id,
      pickup_address: p.pickup_address,
      secondary_payer: p.secondary_payer,
      secondary_member_id: p.secondary_member_id,
      secondary_payer_id: p.secondary_payer_id,
      pcs_on_file: p.pcs_on_file,
      pcs_signed_date: p.pcs_signed_date,
      pcs_expiration_date: p.pcs_expiration_date,
      prior_auth_utn: p.prior_auth_utn,
      prior_auth_period_start: p.prior_auth_period_start,
      prior_auth_period_end: p.prior_auth_period_end,
      standing_order: p.standing_order,
      recurrence_days: p.recurrence_days,
      hospice_enrolled: p.hospice_enrolled,
      hospice_election_date: p.hospice_election_date,
      terminal_illness_icd: p.terminal_illness_icd,
    }]));
    const tMap = new Map((tripRows ?? []).map((t: any) => [t.id, t]));

    if (fetchSeq !== fetchDataSeq.current) return;
    setClaims(
      ((claimRows ?? []) as any[]).map((c: any) => {
        const tripData = tMap.get(c.trip_id) as any;
        const patData = pMap.get(c.patient_id) as any;
        return {
          ...c,
          patient_name: patData?.name ?? (tripData?.leg?.is_oneoff ? tripData.leg.oneoff_name : null) ?? "Unknown",
          // Fields below feed evaluateClaimReadiness on the claim card so the
          // "Missing payer / DOB / sex / member ID" warnings clear as soon as
          // the patient chart is filled in (without waiting for the claim row
          // to be re-synced from the patient record).
          patient_dob: c.patient_dob ?? patData?.dob ?? null,
          patient_sex: c.patient_sex ?? patData?.sex ?? null,
          patient_address: patData?.pickup_address ?? null,
          member_id: c.member_id ?? patData?.member_id ?? null,
          payer_name: c.payer_name ?? patData?.primary_payer ?? c.payer_type ?? null,
          origin_facility_meta: matchDialysisFacilityMeta(tripData?.pickup_location, dialysisFacs),
          destination_facility_meta: matchDialysisFacilityMeta(tripData?.destination_location, dialysisFacs),
          trip_loaded_miles: tripData?.loaded_miles ?? null,
          trip_signature: tripData?.signature_obtained ?? false,
          trip_pcs: tripData?.pcs_attached ?? false,
          trip_loaded_at: tripData?.loaded_at ?? null,
          trip_dropped_at: tripData?.dropped_at ?? null,
          trip_type: tripData?.trip_type ?? c.payer_type ?? null,
          trip_updated_at: tripData?.updated_at ?? null,
          patient_secondary_payer: patData?.secondary_payer ?? null,
          patient_secondary_member_id: patData?.secondary_member_id ?? null,
          patient_secondary_payer_id: patData?.secondary_payer_id ?? null,
          // Biller-stage readiness inputs (rules 2 + 5).
          pcs_on_file: (c as any).pcs_on_file ?? !!patData?.pcs_on_file,
          patient_prior_auth_utn: patData?.prior_auth_utn ?? null,
          patient_prior_auth_period_start: patData?.prior_auth_period_start ?? null,
          patient_prior_auth_period_end: patData?.prior_auth_period_end ?? null,
          patient_pcs_signed_date: patData?.pcs_signed_date ?? null,
          patient_pcs_expiration_date: patData?.pcs_expiration_date ?? null,
          // A failed document lookup skips the rule on the board (no auto-demotion
          // on a network blip); the submission gate re-checks and fails closed.
          ...(pcsDocs ? { pcs_document_dates: pcsDocumentDatesFor(pcsDocs, c.patient_id, c.trip_id) } : {}),
          // Same rule for the address hold: a failed facility / company lookup
          // leaves `transport_address_check` unset and the board skips it.
          ...(() => {
            if (providerState === undefined) return {};
            const check = resolveTransportAddressCheck(
              { ...c, origin_type: c.origin_type ?? tripData?.origin_type ?? null, destination_type: c.destination_type ?? tripData?.destination_type ?? null },
              tripData ? { id: c.trip_id, pickup_location: tripData.pickup_location, destination_location: tripData.destination_location } : null,
              addressCtx,
              { providerState, fallbackPickupAddress: patData?.pickup_address ?? tripData?.leg?.oneoff_pickup_address ?? null },
            );
            return check ? { transport_address_check: check } : {};
          })(),
          patient_standing_order: patData?.standing_order ?? null,
          patient_recurrence_days: patData?.recurrence_days ?? null,
          patient_hospice_enrolled: patData?.hospice_enrolled ?? false,
          patient_hospice_election_date: patData?.hospice_election_date ?? null,
          patient_terminal_illness_icd: patData?.terminal_illness_icd ?? null,
        };
      })
    );
    setChargeMaster((rateRows ?? []) as any[]);
    setLoading(false);

    // Fetch claim_record_ids that have any reversal events for the badge.
    supabase
      .from("claim_payments" as any)
      .select("claim_record_id")
      .eq("event_type", "reversal")
      .then(({ data }) => {
        setReversalClaimIds(new Set(((data as any[]) ?? []).map((r: any) => r.claim_record_id)));
      });
  }, [simulationRunId, isSimulationCompany, simFlagResolved]);

  const fetchQueueTrips = useCallback(async () => {
    if (!simFlagResolved) return;
    setQueueLoading(true);
    const queueCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    let tripQuery = supabase
      .from("trip_records" as any)
      .select("*, leg:scheduling_legs!trip_records_leg_id_fkey(is_oneoff, oneoff_name, oneoff_primary_payer)")
      .eq("company_id", queueCompanyId)
      .eq("run_date", dateFilter)
      .or("status.in.(completed,ready_for_billing),claim_ready.eq.true")
      .order("scheduled_pickup_time");

    if (simulationRunId && !isSimulationCompany) {
      tripQuery = tripQuery.eq("simulation_run_id", simulationRunId);
    }

    const { data: tripRows } = await tripQuery;

    if (!tripRows?.length) { setQueueTrips([]); setQueueLoading(false); return; }

    const patientIds = [...new Set((tripRows as any[]).map((t: any) => t.patient_id).filter(Boolean))];
    const truckIds = [...new Set((tripRows as any[]).map((t: any) => t.truck_id).filter(Boolean))];

    const [{ data: pRows }, { data: tRows }] = await Promise.all([
      patientIds.length > 0
        ? supabase.from("patients").select("id, first_name, last_name, primary_payer, auth_expiration, auth_required").in("id", patientIds)
        : Promise.resolve({ data: [] }),
      truckIds.length > 0
        ? supabase.from("trucks").select("id, name").in("id", truckIds)
        : Promise.resolve({ data: [] }),
    ]);

    const pMap = new Map((pRows ?? []).map((p: any) => [p.id, p]));
    const tMap = new Map((tRows ?? []).map((t: any) => [t.id, t]));

    setQueueTrips(
      (tripRows as any[]).map((t: any) => {
        const p = pMap.get(t.patient_id) as any;
        const tr = tMap.get(t.truck_id) as any;
        return {
          ...t,
          patient_name: p ? `${p.first_name} ${p.last_name}` : ((t as any).leg?.is_oneoff ? (t as any).leg.oneoff_name : "Unknown"),
          truck_name: tr?.name ?? "Unassigned",
          payer: p?.primary_payer ?? ((t as any).leg?.is_oneoff ? (t as any).leg.oneoff_primary_payer : null) ?? "—",
          auth_expiration: p?.auth_expiration ?? null,
          auth_required: p?.auth_required ?? false,
        };
      })
    );
    setQueueLoading(false);
  }, [dateFilter, simulationRunId, isSimulationCompany, simFlagResolved]);

  const fetchOverrideLogs = useCallback(async () => {
    const tripScope = simulationRunId
      ? await supabase.from("trip_records" as any).select("id, patient_id, run_date").eq("simulation_run_id", simulationRunId)
      : { data: [] as any[] };

    const scopedTripIds = simulationRunId ? (tripScope.data ?? []).map((t: any) => t.id) : null;

    const overrideCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    let overridesQuery = supabase
      .from("billing_overrides" as any)
      .select("*")
      .eq("company_id", overrideCompanyId)
      .order("created_at", { ascending: false })
      .limit(200);

    if (simulationRunId) {
      if (!scopedTripIds?.length) {
        setOverrideLogs([]);
        return;
      }
      overridesQuery = overridesQuery.in("trip_id", scopedTripIds);
    }

    const { data } = await overridesQuery;

    if (!data?.length) { setOverrideLogs([]); return; }

    const tripIds = [...new Set((data as any[]).map((d: any) => d.trip_id).filter(Boolean))];
    const { data: tripRows } = tripIds.length > 0
      ? await supabase.from("trip_records" as any).select("id, patient_id, run_date, truck_id").in("id", tripIds)
      : { data: [] };

    const patientIds = [...new Set((tripRows ?? []).map((t: any) => t.patient_id).filter(Boolean))];
    const { data: pRows } = patientIds.length > 0
      ? await supabase.from("patients").select("id, first_name, last_name").in("id", patientIds)
      : { data: [] };

    const tripMap = new Map((tripRows ?? []).map((t: any) => [t.id, t]));
    const pMap = new Map((pRows ?? []).map((p: any) => [p.id, `${p.first_name} ${p.last_name}`]));

    setOverrideLogs((data as any[]).map((o: any) => {
      const trip = tripMap.get(o.trip_id) as any;
      return {
        ...o,
        patient_name: trip ? pMap.get(trip.patient_id) ?? "Unknown" : "Unknown",
        run_date: trip?.run_date ?? "—",
      };
    }));
  }, [simulationRunId]);

  // Prioritize the Trip Queue fetch (it's the landing tab and the smallest
  // payload). Defer the heavy claims fetch + override logs so they don't
  // compete with the queue render or block the main thread when the user
  // arrives from AR Command Center.
  useEffect(() => {
    fetchQueueTrips();
    // Yield a tick so React can paint the Trip Queue first, then kick off
    // the heavier background fetches.
    const t1 = setTimeout(() => { fetchData(); }, 0);
    const t2 = setTimeout(() => { fetchOverrideLogs(); }, 50);
    if (activeCompanyId) {
      supabase.from("clearinghouse_settings" as any)
        .select("is_configured")
        .eq("company_id", activeCompanyId)
        .maybeSingle()
        .then(({ data }) => {
          setClearinghouseConfigured(!!(data as any)?.is_configured);
        });
    }
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [fetchData, fetchQueueTrips, fetchOverrideLogs, activeCompanyId]);

  useEffect(() => {
    if (!refreshToken) return;
    setQueueTrips([]);
    setOverrideLogs([]);
    setClaims([]);
    fetchData();
    fetchQueueTrips();
    fetchOverrideLogs();
  }, [refreshToken, fetchData, fetchQueueTrips, fetchOverrideLogs]);

  // Group Submit — funnels every ready_to_bill claim on the board through
  // the shared generator → claim_submission_queue → SFTP worker pipeline.
  // This is the SAME path the Pre-Submit Checklist single-submit uses, so
  // every customer's claim ends up looking like the OATEST file Office
  // Ally already accepted clean.
  const handleSendViaOA = async (claimIds: string[]) => {
    if (!activeCompanyId) return;
    if (!claimIds.length) {
      toast.info("No claims selected");
      return;
    }
    setOaSending(true);
    try {
      const result = await queueClaimsForSubmission(claimIds, activeCompanyId);
      if (!result.ok) {
        if (result.setupErrors.length) {
          toast.error(`Submission blocked, ${result.setupErrors[0]}`, { duration: 8000 });
        } else {
          toast.error(result.error ?? "Failed to queue claims");
        }
      } else {
        const skipped = result.blocked.length;
        toast.success(
          `${result.queuedCount} claim(s) queued for upload (${result.filename}) — the clearinghouse worker uploads within a few minutes` +
            (skipped ? ` · ${skipped} held back by validation` : ""),
          { duration: 9000 },
        );
      }
      fetchData();
    } catch (err: any) {
      toast.error(err.message || "Failed to send claims");
    }
    setOaSending(false);
  };

  const handleCheckPayments = async () => {
    if (!activeCompanyId) return;
    setOaReceiving(true);
    try {
      const { data, error } = await supabase.functions.invoke("retrieve-remittance-officeally", {
        body: { company_id: activeCompanyId },
      });
      if (error) {
        // Surface the actual edge-function error body so users (and we) can
        // see why the call failed instead of a generic "non-2xx" toast.
        const ctx: any = (error as any).context;
        let detail = "";
        try {
          const txt = await ctx?.text?.();
          if (txt) {
            try {
              const j = JSON.parse(txt);
              detail = j?.error || j?.message || txt;
            } catch { detail = txt; }
          }
        } catch { /* noop */ }
        throw new Error(detail || error.message || "Check for payments failed");
      }
      if (data?.error) throw new Error(data.error);
      if (data?.received > 0) {
        toast.success(`Imported ${data.received} payment files`);
      } else {
        toast.info("No new payment files found");
      }
      if (data?.errors?.length) {
        toast.error(data.errors[0], { duration: 10000 });
      }
      fetchData();
      setRemittanceRefreshKey((k) => k + 1);
    } catch (err: any) {
      toast.error(err?.message || "Failed to check for payments", { duration: 10000 });
      setRemittanceRefreshKey((k) => k + 1);
    }
    setOaReceiving(false);
  };

  // Helper: build claim data from a trip
  // Validates that a patient address string contains street + city + ZIP.
  // Returns null when complete, or a human message when incomplete.
  const validatePatientAddress = (addr: string | null | undefined): string | null => {
    const raw = (addr ?? "").trim();
    if (!raw) return "Patient address incomplete, update patient record before submitting.";
    // Require a 5-digit ZIP, at least one comma OR multi-word street, and a city token.
    const hasZip = /\b\d{5}(?:-\d{4})?\b/.test(raw);
    const tokens = raw.split(/[,\s]+/).filter(Boolean);
    const hasStreet = /\d/.test(raw) && tokens.length >= 2;
    // City heuristic: at least 3 distinct comma/space tokens beyond ZIP
    const hasCity = tokens.length >= 3;
    if (!hasZip || !hasStreet || !hasCity) {
      return "Patient address incomplete, update patient record before submitting.";
    }
    return null;
  };

  // Loads affirmed Prior Auth tab requests (company-scoped) onto each trip for UTN selection.
  const attachAffirmedAuths = async (trips: any[], companyId: string) => {
    const patientIds = [...new Set(trips.map(t => t.patient_id).filter(Boolean))];
    if (!patientIds.length) return;
    const { data, error } = await supabase
      .from("prior_auth_requests")
      .select("patient_id, status, utn, window_start, window_end, decision_at")
      .eq("company_id", companyId)
      .eq("status", "affirmed")
      .in("patient_id", patientIds);
    if (error) { toast.error("Prior authorizations could not be loaded; claims will use the chart UTN."); return; }
    const byPatient = new Map<string, any[]>();
    for (const r of data ?? []) byPatient.set(r.patient_id, [...(byPatient.get(r.patient_id) ?? []), r]);
    for (const t of trips) t.affirmed_auths = byPatient.get(t.patient_id) ?? [];
  };

  // Supports oneoff runs by falling back to scheduling_legs oneoff fields
  const buildClaimFromTrip = (t: any, existingClaim?: any) => {
    const leg = t.leg as any;
    const isOneoff = !t.patient_id && leg?.is_oneoff;
    const rawPayerType = t.patient?.primary_payer ?? (isOneoff ? leg?.oneoff_primary_payer : null) ?? "default";
    // Normalize to the canonical payer vocabulary (medicare | medicaid | private |
    // self_pay | default) so legacy "cash"/"facility" charts no longer fall through
    // to the $0 default rate.
    const payerType = normalizePayerKey(rawPayerType);
    // Stage 5: payer_class drives pricing and rules (trip > patient > one-off leg).
    const payerClass: PayerClass | null = (t.payer_class as PayerClass | null)
      ?? normalizePayerClass(t.primary_payer) ?? normalizePayerClass(rawPayerType);
    const rulesKey = payerClass === "commercial" || payerClass === "facility" ? "private"
      : payerClass ?? "default";
    const payerRules = payerRulesMap.get(rulesKey) ?? payerRulesMap.get(rawPayerType) ?? null;
    const authInfo = t.patient ? { auth_required: t.patient.auth_required, auth_expiration: t.patient.auth_expiration } : null;
    const gateResult = computeCleanTripStatus(t, payerRules, authInfo);

    const { rate, flag: rateFlag } = selectRateForPayerClass(chargeMaster as any[], payerClass);
    const base = rate?.base_rate ?? 0;
    const miles = Number(t.loaded_miles ?? 0) * Number(rate?.mileage_rate ?? 0);
    const wait = Number(t.wait_time_minutes ?? 0) * Number(rate?.wait_rate_per_min ?? 0);
    const extras = (t.patient?.oxygen_required || (isOneoff && leg?.oneoff_oxygen) ? Number(rate?.oxygen_fee ?? 0) : 0)
      + (t.patient?.bariatric ? Number(rate?.bariatric_fee ?? 0) : 0);

    // Guard: a trip with blank/unmapped origin/destination types must not crash
    // the board — computeCleanTripStatus already flags those as blockers.
    let codes: string[] = [];
    let mods: string[] = [];
    try {
      ({ codes, modifiers: mods } = computeHcpcsCodes({
        pcr_type: t.pcr_type,
        service_level: t.service_level,
        loaded_miles: t.loaded_miles,
        wait_time_minutes: t.wait_time_minutes,
        oxygen_required: t.patient?.oxygen_required || (isOneoff && leg?.oneoff_oxygen),
        bariatric: t.patient?.bariatric,
        equipment_used_json: t.equipment_used_json,
        destination_type: t.destination_type,
        origin_type: t.origin_type,
        assessment_json: t.assessment_json,
      }));
    } catch {
      // leave codes/mods empty; the readiness gate surfaces the missing types
    }

    // Address validation — patient must have a complete street address. One-off runs
    // store the patient address on the trip itself (pickup_location), with the leg's
    // oneoff_pickup_address as a fallback. Recurring runs use the patient record.
    // If incomplete, force needs_review and surface a specific blocker so it can't be exported.
    const patientAddress = isOneoff
      ? (t.pickup_location ?? leg?.oneoff_pickup_address ?? null)
      : (t.patient?.pickup_address ?? null);
    const addressIssue = validatePatientAddress(patientAddress);

    const readinessClaim = {
      ...existingClaim,
      trip_id: t.id, patient_id: t.patient_id, run_date: t.run_date,
      payer_type: payerType, payer_name: payerType,
      member_id: t.patient?.member_id ?? (isOneoff ? leg?.oneoff_member_id : null) ?? null,
      total_charge: base + miles + extras + wait, hcpcs_codes: codes,
      icd10_codes: t.icd10_codes ?? [], diagnosis_codes: [],
      origin_type: t.origin_type, destination_type: t.destination_type,
      origin_zip: extractZip(t.pickup_location) ?? existingClaim?.origin_zip ?? null,
      patient_name: t.patient ? `${t.patient.first_name ?? ""} ${t.patient.last_name ?? ""}`.trim() : leg?.oneoff_name,
      patient_dob: existingClaim?.patient_dob ?? t.patient?.dob ?? leg?.oneoff_dob,
      patient_sex: t.patient?.sex ?? leg?.oneoff_sex,
      patient_address: patientAddress, leg,
      stretcher_placement: t.stretcher_placement,
      pcs_on_file: existingClaim?.pcs_on_file ?? t.patient?.pcs_on_file,
      patient_prior_auth_utn: t.patient?.prior_auth_utn,
      patient_prior_auth_period_start: t.patient?.prior_auth_period_start,
      patient_prior_auth_period_end: t.patient?.prior_auth_period_end,
      patient_standing_order: t.patient?.standing_order,
      patient_recurrence_days: t.patient?.recurrence_days,
      patient_hospice_enrolled: t.patient?.hospice_enrolled,
      patient_hospice_election_date: t.patient?.hospice_election_date,
      patient_terminal_illness_icd: t.patient?.terminal_illness_icd,
      patient_pcs_signed_date: t.patient?.pcs_signed_date,
      patient_pcs_expiration_date: t.patient?.pcs_expiration_date,
    };
    const hardIssues = detectClaimBlockers(readinessClaim);
    if (hardIssues.length > 0) {
      gateResult.level = "blocked";
      gateResult.issues = [...new Set([...gateResult.issues, ...hardIssues.map(i => i.message)])];
    }
    const claimStatus = (gateResult.level === "blocked" || gateResult.level === "review" || addressIssue || rateFlag) ? "needs_review" : "ready_to_bill";
    const issuesList = [...gateResult.issues];
    if (addressIssue) issuesList.push(addressIssue);
    const rateIssue = rateFlagMessage(rateFlag, payerClass);
    if (rateIssue) issuesList.push(rateIssue);
    const claimNotes = (issuesList.length > 0) ? JSON.stringify(issuesList) : null;

    return {
      gateResult,
      payerType,
      addressIssue,
      claim: {
        trip_id: t.id,
        patient_id: t.patient_id,
        run_date: t.run_date,
        company_id: t.company_id,
        payer_type: payerType,
        payer_name: payerType,
        payer_class: payerClass,
        rate_flag: rateFlag ? `${rateFlag}: ${rateIssue}` : null,
        member_id: t.patient?.member_id ?? (isOneoff ? leg?.oneoff_member_id : null) ?? null,
        base_charge: base,
        mileage_charge: miles,
        extras_charge: extras + wait,
        total_charge: base + miles + extras + wait,
        status: claimStatus,
        origin_type: t.origin_type,
        destination_type: t.destination_type,
        hcpcs_codes: codes,
        hcpcs_modifiers: mods,
        notes: claimNotes,
        vehicle_id: t.vehicle_id ?? null,
        odometer_at_scene: t.odometer_at_scene ?? null,
        odometer_at_destination: t.odometer_at_destination ?? null,
        odometer_in_service: t.odometer_in_service ?? null,
        stretcher_placement: t.stretcher_placement ?? null,
        patient_mobility: t.patient_mobility ?? null,
        isolation_precautions: t.isolation_precautions ?? null,
        // ICD-10 must come from the PCR. We do NOT synthesize a diagnosis under
        // any circumstance — auto-stamping ESRD (N18.6) on dialysis runs that
        // lack codes was federal fraud exposure and has been removed. If the
        // trip has no ICD-10 codes, the resulting claim will fail
        // validateClaimForEDI("Missing ICD-10 code from PCR") and be blocked
        // from export until the biller enters real codes from the PCR.
        icd10_codes: (Array.isArray(t.icd10_codes) && t.icd10_codes.length > 0)
          ? t.icd10_codes
          : [],
        // Keep the ZIP the claim already holds (e.g. taken from the facility
        // record) when the trip text is only a facility name.
        origin_zip: extractZip(t.pickup_location) ?? existingClaim?.origin_zip ?? null,
        destination_zip: extractZip(t.destination_location) ?? existingClaim?.destination_zip ?? null,
        patient_sex: t.patient?.sex ?? (isOneoff ? leg?.oneoff_sex : null) ?? null,
        // Affirmed Prior Auth tab UTN covering the DOS wins; chart UTN is the fallback.
        auth_number: selectClaimUtn(t.affirmed_auths, t.run_date, t.patient?.prior_auth_utn),
      },
    };
  };

  // Helper to extract ZIP code from an address string
  const extractZip = (address: string | null): string | null => {
    if (!address) return null;
    const match = address.match(/\b(\d{5})(?:-\d{4})?\b/);
    return match ? match[1] : null;
  };

  // Diagnostic-only: scans for completed PCRs that somehow have no claim record and
  // routes any findings into the Compliance & QA queue as `missing_claim` flags.
  // In a healthy system (with the auto_create_claim_on_pcr_submit trigger) this list
  // should always be empty. This function NEVER inserts claim_records.
  const scanForMissingClaims = async () => {
    const { data: companyId } = await supabase.rpc("get_my_company_id");
    if (!companyId) {
      toast.error("Unable to determine company scope");
      return;
    }

    const scanCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const { data: trips } = await supabase
      .from("trip_records" as any)
      .select("id, company_id, run_date, patient_id")
      .eq("company_id", scanCompanyId)
      .eq("pcr_status", "submitted")
      .not("status", "eq", "cancelled");

    if (!trips?.length) {
      toast.success("Scan complete — no submitted PCRs found");
      return;
    }

    const tripIds = (trips as any[]).map(t => t.id);
    const { data: existingClaims } = await supabase
      .from("claim_records" as any)
      .select("trip_id")
      .in("trip_id", tripIds);
    const claimedTripIds = new Set((existingClaims ?? []).map((c: any) => c.trip_id).filter(Boolean));

    const orphans = (trips as any[]).filter(t => !claimedTripIds.has(t.id));

    if (orphans.length === 0) {
      toast.success("✓ Scan complete, every submitted PCR has a claim record");
      return;
    }

    // Don't create duplicate missing_claim flags
    const { data: existingFlags } = await supabase
      .from("qa_reviews" as any)
      .select("trip_id")
      .eq("flag_type", "missing_claim")
      .eq("status", "pending")
      .in("trip_id", orphans.map(o => o.id));
    const alreadyFlagged = new Set((existingFlags ?? []).map((f: any) => f.trip_id));

    const newFlags = orphans
      .filter(o => !alreadyFlagged.has(o.id))
      .map(o => ({
        trip_id: o.id,
        company_id: o.company_id,
        flag_reason: "PCR submitted but no claim record exists. The auto-create trigger may have failed, investigate before manually creating a claim.",
        severity: "red",
        flag_type: "missing_claim",
        status: "pending",
      }));

    if (newFlags.length > 0) {
      await supabase.from("qa_reviews" as any).insert(newFlags as any);
    }

    toast.warning(
      `⚠ Found ${orphans.length} submitted PCR${orphans.length === 1 ? "" : "s"} with no claim record, ${newFlags.length} routed to the Compliance & QA queue.`,
      { duration: 12000 }
    );
  };

  // Refresh existing claims against live trip data. Includes any non-finalized claim
  // Only refresh unsent, workable claims. Sent and settled records are untouched.
  // Skips claims where hcpcs_manually_set is true to preserve biller edits.
  const refreshExistingClaims = async () => {
    const refreshCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const { data: refreshableClaims } = await supabase
      .from("claim_records" as any)
      .select("*")
      .eq("company_id", refreshCompanyId)
      .in("status", ["ready_to_bill", "needs_review", "needs_correction"]);

    // Skip claims where the biller has manually set HCPCS — protect their edits from being overwritten.
    const filtered = (refreshableClaims ?? []).filter((c: any) =>
      !c.hcpcs_manually_set && (
        ["ready_to_bill", "needs_review", "needs_correction"].includes(c.status)
        || !Array.isArray(c.hcpcs_codes) || c.hcpcs_codes.length === 0
      )
    );

    if (!filtered.length) {
      toast.info("No claims need refreshing");
      return;
    }

    const tripIds = filtered.map((c: any) => c.trip_id).filter(Boolean);
    const { data: trips } = await supabase
      .from("trip_records" as any)
      .select("*, patient:patients!trip_records_patient_id_fkey(first_name, last_name, dob, primary_payer, member_id, bariatric, oxygen_required, auth_required, auth_expiration, sex, prior_auth_utn, prior_auth_period_start, prior_auth_period_end, pickup_address, pcs_on_file, pcs_signed_date, pcs_expiration_date, standing_order, recurrence_days, hospice_enrolled, hospice_election_date, terminal_illness_icd), leg:scheduling_legs!trip_records_leg_id_fkey(is_oneoff, oneoff_name, oneoff_primary_payer, oneoff_member_id, oneoff_dob, oneoff_sex, oneoff_oxygen, oneoff_pickup_address), odometer_at_scene, odometer_at_destination, odometer_in_service, vehicle_id, stretcher_placement, patient_mobility, isolation_precautions")
      .eq("company_id", refreshCompanyId)
      .in("id", tripIds);

    if (!trips?.length) {
      toast.info("No matching trip records found");
      return;
    }
    await attachAffirmedAuths(trips as any[], refreshCompanyId);

    const tripMap = new Map((trips as any[]).map((t: any) => [t.id, t]));
    let upgraded = 0;
    let stillPending = 0;

    for (const claim of filtered as any[]) {
      const t = tripMap.get(claim.trip_id);
      if (!t) continue;

      const { claim: claimData } = buildClaimFromTrip(t, claim);
      // Preserve submitted/denied status — only upgrade workable claim states.
      const upgradable = ["ready_to_bill", "needs_review", "needs_correction"].includes(claim.status);
      const newStatus = upgradable
        ? claimData.status
        : claim.status;

      const { error: refreshError } = await supabase
        .from("claim_records" as any)
        .update({
          status: newStatus,
          origin_type: claimData.origin_type,
          destination_type: claimData.destination_type,
          hcpcs_codes: claimData.hcpcs_codes,
          hcpcs_modifiers: claimData.hcpcs_modifiers,
          base_charge: claimData.base_charge,
          mileage_charge: claimData.mileage_charge,
          total_charge: claimData.total_charge,
          extras_charge: claimData.extras_charge,
          notes: claimData.notes,
          vehicle_id: claimData.vehicle_id,
          odometer_at_scene: claimData.odometer_at_scene,
          odometer_at_destination: claimData.odometer_at_destination,
          odometer_in_service: claimData.odometer_in_service,
          stretcher_placement: claimData.stretcher_placement,
          patient_mobility: claimData.patient_mobility,
          isolation_precautions: claimData.isolation_precautions,
          member_id: claimData.member_id,
          payer_type: claimData.payer_type,
          payer_name: claimData.payer_name,
          icd10_codes: claimData.icd10_codes,
          patient_sex: claimData.patient_sex,
          auth_number: claimData.auth_number,
        } as any)
        .eq("company_id", refreshCompanyId)
        .eq("status", claim.status)
        .eq("id", claim.id);
      if (refreshError) {
        toast.error("A claim could not be refreshed. No success was recorded for that claim.");
        continue;
      }

      // Write computed HCPCS codes back to trip_record
      if (claim.trip_id && claimData.hcpcs_codes?.length) {
        await supabase
          .from("trip_records" as any)
          .update({ hcpcs_codes: claimData.hcpcs_codes, hcpcs_modifiers: claimData.hcpcs_modifiers } as any)
          .eq("company_id", refreshCompanyId)
          .eq("id", claim.trip_id);
      }

      if (newStatus === "ready_to_bill") upgraded++;
      else stillPending++;
    }

    const parts: string[] = [];
    if (upgraded > 0) parts.push(`${upgraded} claim(s) upgraded to ready-to-bill`);
    if (stillPending > 0) parts.push(`${stillPending} claim(s) still need review`);
    toast.success(parts.join(" · ") || "Claims refreshed");
    fetchData();
  };

  /**
   * Auto-promotion pass — runs silently on page load.
   *
   * The claim-creation trigger is deliberately pessimistic: every new claim is
   * born `needs_review` because the database cannot evaluate the readiness
   * rules in claim-readiness.ts without duplicating them. This pass is the ONLY
   * promoter: it re-runs the same TypeScript gate `buildClaimFromTrip` uses and
   * moves a claim to `ready_to_bill` only when it comes back provably clean.
   *
   * It is strictly one-directional. It reads ONLY `needs_review` claims and
   * only ever writes `ready_to_bill`, so it can never demote a submitted, paid,
   * denied or already-ready claim. It writes the `status` field alone — no
   * pricing, codes or notes are touched here.
   */
  const autoPromotedRef = useRef<Set<string>>(new Set());

  const autoPromoteNeedsReview = useCallback(async () => {
    if (chargeMaster.length === 0) return;
    const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;

    const candidates = claims.filter(
      c => (c as any).company_id === companyId && c.status === "needs_review" && c.trip_id && detectClaimBlockers(c).length === 0 && !autoPromotedRef.current.has(c.id),
    );
    if (candidates.length === 0) return;
    for (const c of candidates) autoPromotedRef.current.add(c.id);

    const { data: trips } = await supabase
      .from("trip_records" as any)
      .select("*, patient:patients!trip_records_patient_id_fkey(first_name, last_name, dob, primary_payer, member_id, bariatric, oxygen_required, auth_required, auth_expiration, sex, prior_auth_utn, prior_auth_period_start, prior_auth_period_end, pickup_address, pcs_on_file, pcs_signed_date, pcs_expiration_date, standing_order, recurrence_days, hospice_enrolled, hospice_election_date, terminal_illness_icd), leg:scheduling_legs!trip_records_leg_id_fkey(is_oneoff, oneoff_name, oneoff_primary_payer, oneoff_member_id, oneoff_dob, oneoff_sex, oneoff_oxygen, oneoff_pickup_address)")
      .eq("company_id", companyId)
      .in("id", candidates.map(c => c.trip_id));

    if (!trips?.length) return;
    await attachAffirmedAuths(trips as any[], companyId);
    const tripMap = new Map((trips as any[]).map((t: any) => [t.id, t]));

    const promoteIds: string[] = [];
    for (const c of candidates) {
      const t = tripMap.get(c.trip_id);
      if (!t) continue;
      const { claim: checkedClaim } = buildClaimFromTrip(t, c);
      if (checkedClaim.status === "ready_to_bill") promoteIds.push(c.id);
    }

    if (promoteIds.length === 0) return;

    const { error } = await supabase
      .from("claim_records" as any)
      .update({ status: "ready_to_bill" } as any)
      .eq("company_id", companyId)
      .in("id", promoteIds)
      .eq("status", "needs_review"); // belt-and-braces: never touch another bucket

    if (error) toast.error("Claims could not be moved to Ready to Bill. Check your billing permissions and refresh.");
    else fetchData();
  }, [claims, chargeMaster, payerRulesMap, fetchData]);

  useEffect(() => { autoPromoteNeedsReview(); }, [autoPromoteNeedsReview]);

  /**
   * Demotion pass — uses exactly the enriched claim and gate shown on cards.
   *
   * Any writer that stamps `ready_to_bill` on a claim that is actually
   * hard-blocked would surface a red BLOCKED card inside Ready to Bill. This
   * pass re-runs `detectClaimBlockers` (no duplicated blocker logic)
   * over `ready_to_bill` claims and sends the hard-blocked ones back to
   * `needs_review`.
   *
   * Strictly one-directional and status-only: it reads only `ready_to_bill`
   * rows, writes only `needs_review`, and the write is guarded by
   * `.eq("status", "ready_to_bill")` so no other bucket can be touched.
   */
  const autoDemotedRef = useRef<Set<string>>(new Set());

  const demoteBlockedReadyToBill = useCallback(async () => {
    if (loading || !simFlagResolved) return;
    const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const candidates = claims.filter(
      c => (c as any).company_id === companyId && c.status === "ready_to_bill" &&
        detectClaimBlockers(c).length > 0 && !autoDemotedRef.current.has(c.id),
    );
    if (candidates.length === 0) return;
    for (const c of candidates) autoDemotedRef.current.add(c.id);
    const { data: updated, error } = await supabase
      .from("claim_records" as any)
      .update({ status: "needs_review" } as any)
      .eq("company_id", companyId)
      .in("id", candidates.map(c => c.id))
      .eq("status", "ready_to_bill") // never touch another bucket
      .select("id");

    if (error || !updated?.length) {
      toast.error("Blocked claims could not be moved to Needs Review. Check your billing permissions and refresh to retry.");
      return;
    }
    fetchData();
  }, [claims, loading, simFlagResolved, fetchData]);

  useEffect(() => { autoDemotedRef.current.clear(); }, [activeCompanyId]);

  useEffect(() => { demoteBlockedReadyToBill(); }, [demoteBlockedReadyToBill]);





  const syncClaimsFromTrips = async () => {
    const syncCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const { data: trips } = await supabase
      .from("trip_records" as any)
      .select("*, patient:patients!trip_records_patient_id_fkey(first_name, last_name, dob, primary_payer, member_id, bariatric, oxygen_required, auth_required, auth_expiration, sex, prior_auth_utn, prior_auth_period_start, prior_auth_period_end, pickup_address, pcs_on_file, pcs_signed_date, pcs_expiration_date, standing_order, recurrence_days, hospice_enrolled, hospice_election_date, terminal_illness_icd), leg:scheduling_legs!trip_records_leg_id_fkey(is_oneoff, oneoff_name, oneoff_primary_payer, oneoff_member_id, oneoff_dob, oneoff_sex, oneoff_oxygen, oneoff_pickup_address), odometer_at_scene, odometer_at_destination, odometer_in_service, vehicle_id, stretcher_placement, patient_mobility, isolation_precautions, icd10_codes, weight_lbs")
      .eq("company_id", syncCompanyId)
      .in("status", ["ready_for_billing", "completed"] as any)
      .not("status", "eq", "cancelled")
      .eq("pcr_status", "submitted");

    if (!trips?.length) { toast.info("No new trips ready for billing"); return; }
    await attachAffirmedAuths(trips as any[], syncCompanyId);

    const { data: existing } = await supabase.from("claim_records" as any).select("trip_id, patient_id, run_date, status").eq("company_id", syncCompanyId);
    const existingTripIds = new Set((existing ?? []).map((e: any) => e.trip_id).filter(Boolean));

    // Build a set of leg_id values from existing non-voided claims (via their trip_records)
    // so legitimate A/B-leg pairs aren't falsely flagged as duplicates.
    const existingClaimTripIds = (existing ?? [])
      .filter((e: any) => e.trip_id && e.status !== "voided")
      .map((e: any) => e.trip_id);
    const existingClaimLegIds = new Set<string>();
    if (existingClaimTripIds.length > 0) {
      const { data: existingClaimTrips } = await supabase
        .from("trip_records" as any)
        .select("id, leg_id")
        .in("id", existingClaimTripIds);
      for (const t of (existingClaimTrips ?? []) as any[]) {
        if (t.leg_id) existingClaimLegIds.add(t.leg_id);
      }
    }

    // Build patient+date map of existing non-voided claims (with leg_id + route info)
    // so we can distinguish a true duplicate from a valid reverse-leg pair.
    const existingByPatientDate = new Map<string, any[]>();
    for (const e of (existing ?? []) as any[]) {
      if (!e.patient_id || e.status === "voided") continue;
      const key = `${e.patient_id}_${e.run_date}`;
      if (!existingByPatientDate.has(key)) existingByPatientDate.set(key, []);
      existingByPatientDate.get(key)!.push(e);
    }

    // Filter out trips that already have a claim (by trip_id)
    const newTrips = (trips as any[]).filter(t => !existingTripIds.has(t.id));

    // Detect duplicate billable trip records: same patient + same date, both billable
    const billableByPatientDate = new Map<string, any[]>();
    for (const t of trips as any[]) {
      if (!t.patient_id) continue;
      const key = `${t.patient_id}_${t.run_date}`;
      if (!billableByPatientDate.has(key)) billableByPatientDate.set(key, []);
      billableByPatientDate.get(key)!.push(t);
    }
    // Only flag true duplicates. A round trip (A-leg + B-leg) is two distinct
    // trip_records on the same date for the same patient and is the normal case
    // for dialysis / discharge / IFT — it must NOT trigger this warning.
    // Two trips are considered legitimate legs of a round trip when they:
    //   - have different leg_id values (different scheduling legs), AND
    //   - have reversed origin/destination types (e.g. Home→Dialysis + Dialysis→Home)
    const isReversedRoute = (a: any, b: any) =>
      !!a.origin_type && !!a.destination_type && !!b.origin_type && !!b.destination_type &&
      String(a.origin_type).toLowerCase() === String(b.destination_type).toLowerCase() &&
      String(a.destination_type).toLowerCase() === String(b.origin_type).toLowerCase();

    const duplicateBillableWarnings: string[] = [];
    for (const [, group] of billableByPatientDate) {
      if (group.length <= 1) continue;

      // Exact A/B-leg pair is fine — skip silently
      if (group.length === 2) {
        const [a, b] = group;
        const distinctLegs = a.leg_id && b.leg_id && a.leg_id !== b.leg_id;
        if (distinctLegs && isReversedRoute(a, b)) continue;
      }

      // 3+ trips, or 2 trips that aren't a clean reversed pair → real duplicate suspicion
      const patientName = group[0].patient
        ? `${group[0].patient.first_name ?? ""} ${group[0].patient.last_name ?? ""}`.trim()
        : (group[0].leg?.is_oneoff ? group[0].leg.oneoff_name : "Unknown");
      duplicateBillableWarnings.push(`${patientName} on ${group[0].run_date} (${group.length} trip records)`);
    }

    const cleanClaims: any[] = [];
    const reviewClaims: any[] = [];
    const blockedTrips: { id: string; issues: string[] }[] = [];
    const duplicateWarnings: string[] = [];

    // Track patient+date keys for claims being created in this batch
    const claimedThisBatchByPatientDate = new Map<string, any[]>();

    for (const t of newTrips) {
      // Duplicate detection — only skip if this trip's leg_id already has a claim,
      // or if a same-patient/same-date claim exists with the SAME route direction
      // (legitimate A-leg + B-leg pairs have reversed routes and must both be billed).
      if (t.leg_id && existingClaimLegIds.has(t.leg_id)) {
        const patientName = t.patient ? `${t.patient.first_name ?? ""} ${t.patient.last_name ?? ""}`.trim() : (t.leg?.is_oneoff ? t.leg.oneoff_name : "Unknown");
        duplicateWarnings.push(`${patientName} on ${t.run_date}`);
        continue;
      }

      if (t.patient_id) {
        const patientDateKey = `${t.patient_id}_${t.run_date}`;
        const existingForKey = existingByPatientDate.get(patientDateKey) ?? [];
        const batchForKey = claimedThisBatchByPatientDate.get(patientDateKey) ?? [];
        const conflicts = [...existingForKey, ...batchForKey];

        // Check for a same-direction conflict (same origin/destination types as this trip)
        const sameDirectionConflict = conflicts.some((c: any) =>
          c.origin_type && c.destination_type && t.origin_type && t.destination_type &&
          String(c.origin_type).toLowerCase() === String(t.origin_type).toLowerCase() &&
          String(c.destination_type).toLowerCase() === String(t.destination_type).toLowerCase()
        );

        if (sameDirectionConflict) {
          const patientName = t.patient ? `${t.patient.first_name ?? ""} ${t.patient.last_name ?? ""}`.trim() : (t.leg?.is_oneoff ? t.leg.oneoff_name : "Unknown");
          duplicateWarnings.push(`${patientName} on ${t.run_date}`);
          continue;
        }

        if (!claimedThisBatchByPatientDate.has(patientDateKey)) claimedThisBatchByPatientDate.set(patientDateKey, []);
        claimedThisBatchByPatientDate.get(patientDateKey)!.push({
          origin_type: t.origin_type,
          destination_type: t.destination_type,
          leg_id: t.leg_id,
        });
      }

      // Emergency event: skip claim creation for emergency PCRs with no_emergency/accidental resolution
      if (t.is_emergency_pcr) {
        const resolution = t.emergency_upgrade_resolution ?? "";
        const resType = (() => { try { return JSON.parse(resolution)?.type; } catch { return resolution; } })();
        if (resType === "no_emergency" || resType === "accidental_after_window") {
          continue; // No separate claim for these
        }
      }

      const { gateResult, claim } = buildClaimFromTrip(t);

      // Sync emergency event data to claims
      if (t.emergency_upgrade_at) {
        (claim as any).has_emergency_event = true;
        const pickupTime = t.scheduled_pickup_time ?? t.dispatch_time ?? "unknown";
        const upgradeAt = new Date(t.emergency_upgrade_at).toLocaleString();
        const resolution = t.emergency_upgrade_resolution ?? "";
        let resType = "pending";
        let resTime = "";
        try {
          const parsed = JSON.parse(resolution);
          resType = parsed.type?.replace(/_/g, " ") ?? "pending";
          resTime = parsed.time ? new Date(parsed.time).toLocaleString() : "";
        } catch {
          resType = resolution || "pending";
        }
        const resolvedAt = t.emergency_upgrade_resolved_at ? new Date(t.emergency_upgrade_resolved_at).toLocaleString() : resTime;
        (claim as any).emergency_event_summary = `Non-emergency transport started at ${pickupTime}. Emergency upgrade triggered at ${upgradeAt}. Resolution, ${resType}${resolvedAt ? ` — at ${resolvedAt}` : ""}.`;
        (claim as any).emergency_billing_recommendation = t.emergency_billing_recommendation ?? null;
      }

      // Emergency PCR with transfer_of_care or patient_stabilized → needs_review
      if (t.is_emergency_pcr && t.emergency_upgrade_at) {
        const resolution = t.emergency_upgrade_resolution ?? "";
        const resType = (() => { try { return JSON.parse(resolution)?.type; } catch { return resolution; } })();
        if (resType === "transfer_of_care" || resType === "patient_stabilized") {
          claim.status = "needs_review";
          claim.notes = `Emergency event requires biller review before submission, resolution: ${resType.replace(/_/g, " ")}`;
          reviewClaims.push(claim);
          continue;
        }
      }

      if (gateResult.level === "blocked") {
        blockedTrips.push({ id: t.id, issues: gateResult.issues });
        // Still create the claim as needs_review so it can be refreshed later
        reviewClaims.push(claim);
        continue;
      }

      if (gateResult.level === "review") {
        reviewClaims.push(claim);
      } else {
        cleanClaims.push(claim);
      }
    }

    const allClaims = [...cleanClaims, ...reviewClaims];
    if (allClaims.length > 0) {
      await supabase.from("claim_records" as any).insert(allClaims);

      // Write computed HCPCS codes back to trip_records so both tables stay in sync
      for (const c of allClaims) {
        if (c.trip_id && c.hcpcs_codes?.length) {
          await supabase
            .from("trip_records" as any)
            .update({ hcpcs_codes: c.hcpcs_codes, hcpcs_modifiers: c.hcpcs_modifiers } as any)
            .eq("id", c.trip_id);
        }
      }
    }

    // Fix 3: Warn about $0 claims
    const zeroClaims = allClaims.filter(c => (c.total_charge ?? 0) === 0);
    if (zeroClaims.length > 0) {
      toast.warning(`${zeroClaims.length} claim(s) created with $0.00 total, review the Charge Master to ensure rates are set for these payer types.`, {
        duration: 10000,
      });
    }

    // Also refresh existing needs_review claims
    await refreshExistingClaims();

    // Warn about duplicate trip records that were skipped (same patient+date claim already exists)
    if (duplicateWarnings.length > 0) {
      toast.warning(`Duplicate trip records detected, skipped claim creation for: ${duplicateWarnings.join(", ")}. Review and resolve duplicate trips before submitting.`, {
        duration: 15000,
      });
    }

    // Warn about duplicate billable trip records (same patient has multiple billable trips on same date)
    if (duplicateBillableWarnings.length > 0) {
      toast.warning(`⚠ Duplicate billable trips detected, ${duplicateBillableWarnings.join("; ")}. Review these trip records before submitting claims to avoid payer denials.`, {
        duration: 20000,
      });
    }

    // Summary toast
    const parts: string[] = [];
    if (cleanClaims.length > 0) parts.push(`${cleanClaims.length} claim(s) created and ready to bill`);
    if (reviewClaims.length > 0) parts.push(`${reviewClaims.length} claim(s) created with review flags`);
    if (blockedTrips.length > 0) parts.push(`${blockedTrips.length} trip(s) blocked, documentation incomplete`);
    if (duplicateWarnings.length > 0) parts.push(`${duplicateWarnings.length} duplicate(s) skipped`);
    if (duplicateBillableWarnings.length > 0) parts.push(`${duplicateBillableWarnings.length} duplicate billable trip(s) flagged`);

    // Void claims for cancelled trips
    const { data: cancelledTrips } = await supabase
      .from("trip_records" as any)
      .select("id")
      .eq("company_id", syncCompanyId)
      .eq("status", "cancelled");
    if (cancelledTrips?.length) {
      const cancelledIds = (cancelledTrips as any[]).map((t: any) => t.id);
      const { data: openClaims } = await supabase
        .from("claim_records" as any)
        .select("trip_id")
        .in("trip_id", cancelledIds)
        .in("status", VOIDABLE_CLAIM_STATUSES as unknown as string[]);
      // Same shared helper cancelTrip() uses. The scan only voids unsent
      // claims; sent claims were already flagged at cancel time, so the
      // repeating scan does not re-notify billers.
      let voidedTotal = 0;
      const tripIdsWithClaims = Array.from(new Set(((openClaims ?? []) as any[]).map((c: any) => c.trip_id)));
      for (const tid of tripIdsWithClaims) {
        try {
          const r = await voidClaimsForCancelledTrip(tid as string, { flagSent: false });
          voidedTotal += r.voided;
        } catch (e: any) {
          toast.error(e.message ?? "Failed to void claim for cancelled trip");
        }
      }
      if (voidedTotal) parts.push(`${voidedTotal} claim(s) voided for cancelled trips`);
    }

    if (blockedTrips.length > 0) {
      const blockedDetail = blockedTrips
        .map(b => `Trip ${b.id.slice(0, 8)}: ${b.issues.join(", ")}`)
        .join("\n");
      toast.warning(parts.join(" · "), {
        description: blockedDetail,
        duration: 12000,
      });
    } else if (reviewClaims.length > 0) {
      toast.info(parts.join(" · "), { duration: 6000 });
    } else if (cleanClaims.length > 0) {
      toast.success(parts.join(" · "));
    } else {
      toast.info("No new claims to create");
    }

    fetchData();
  };

  // Fix 19: State for orphan secondary claim warning
  const [orphanWarning, setOrphanWarning] = useState<{ claim: ClaimRecord; newStatus: string } | null>(null);

  // Optimistic concurrency: capture updated_at when claim is opened
  const [claimOpenedAt, setClaimOpenedAt] = useState<string | null>(null);

  const openClaim = (claim: ClaimRecord) => {
    setSelectedClaim(claim);
    setClaimOpenedAt(claim.updated_at ?? null);
    logAuditEvent({ action: "view", tableName: "claim_records", recordId: claim.id, notes: `Viewed claim for ${claim.patient_name}` });
    setEditForm({
      status: claim.status,
      amount_paid: claim.amount_paid?.toString() ?? "",
      denial_reason: claim.denial_reason ?? "",
      denial_code: claim.denial_code ?? "",
      notes: claim.notes ?? "",
      hospice_unrelated_to_terminal: !!(claim as any).hospice_unrelated_to_terminal,
    });
  };

  const saveClaim = async () => {
    if (!selectedClaim) return;

    // Fix 19: Check if this is a destructive status change on a claim with a linked secondary
    const isDestructiveChange = (editForm.status === "denied" || editForm.status === "needs_correction") && selectedClaim.status !== editForm.status;
    if (isDestructiveChange && (selectedClaim as any).secondary_claim_id) {
      setOrphanWarning({ claim: selectedClaim, newStatus: editForm.status });
      return;
    }

    await executeClaimSave();
  };

  const executeClaimSave = async (handleOrphanSecondary = false) => {
    if (!selectedClaim) return;
    setSavingClaim(true);
    const scopedCompanyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    if (editForm.status === "ready_to_bill") {
      const snapshot = await fetchClaimBlockerSnapshot(selectedClaim.id);
      if (!snapshot.ok || !snapshot.claim) {
        toast.error("Could not verify readiness. Nothing was changed; refresh and try again.");
        setSavingClaim(false);
        return;
      }
      const blockers = detectClaimBlockers({ ...snapshot.claim,
        hospice_unrelated_to_terminal: !!editForm.hospice_unrelated_to_terminal });
      if (blockers.length > 0) {
        toast.error("This claim has hard billing blockers. Resolve them before selecting Ready to Bill.");
        setSavingClaim(false);
        return;
      }
    }

    // Optimistic concurrency check
    if (claimOpenedAt) {
      const { data: currentClaim } = await supabase
        .from("claim_records" as any)
        .select("updated_at")
        .eq("id", selectedClaim.id)
        .maybeSingle();
      if (currentClaim && (currentClaim as any).updated_at !== claimOpenedAt) {
        toast.error("This claim was already updated by another user, refreshing to show current state");
        setSavingClaim(false);
        setSelectedClaim(null);
        fetchData();
        return;
      }
    }

    const payload: any = {
      status: editForm.status,
      amount_paid: editForm.amount_paid ? parseFloat(editForm.amount_paid) : null,
      denial_reason: editForm.denial_reason || null,
      denial_code: editForm.denial_code || null,
      notes: editForm.notes || null,
      hospice_unrelated_to_terminal: !!editForm.hospice_unrelated_to_terminal,
    };
    if (editForm.status === "submitted") payload.submitted_at = new Date().toISOString();
    if (editForm.status === "paid") payload.paid_at = new Date().toISOString();

    // Log adjustment history for each changed field
    const { data: { user } } = await supabase.auth.getUser();
    const { data: companyId } = await supabase.rpc("get_my_company_id");
    const fieldMap: Record<string, { old: any; new: any }> = {};
    if (editForm.status !== selectedClaim.status) fieldMap.status = { old: selectedClaim.status, new: editForm.status };
    if ((editForm.amount_paid || "") !== (selectedClaim.amount_paid?.toString() ?? "")) fieldMap.amount_paid = { old: selectedClaim.amount_paid?.toString() ?? null, new: editForm.amount_paid || null };
    if ((editForm.denial_reason || "") !== (selectedClaim.denial_reason ?? "")) fieldMap.denial_reason = { old: selectedClaim.denial_reason, new: editForm.denial_reason || null };

    const adjustments = Object.entries(fieldMap).map(([field, { old: oldVal, new: newVal }]) => ({
      trip_id: selectedClaim.trip_id,
      company_id: companyId,
      changed_by: user?.id,
      field_changed: field,
      old_value: oldVal ? String(oldVal) : null,
      new_value: newVal ? String(newVal) : null,
      reason: editForm.notes || null,
    }));
    if (adjustments.length > 0) {
      await supabase.from("claim_adjustments" as any).insert(adjustments);
    }

    const { error: saveError } = await supabase.from("claim_records" as any).update(payload)
      .eq("company_id", scopedCompanyId).eq("id", selectedClaim.id);
    if (saveError) {
      toast.error("Claim could not be saved. Check your billing permissions and try again.");
      setSavingClaim(false);
      return;
    }

    // Fix 19: If confirmed, mark the secondary claim as needs_review
    if (handleOrphanSecondary && (selectedClaim as any).secondary_claim_id) {
      await supabase.from("claim_records" as any).update({
        status: "needs_review",
        denial_reason: "Primary claim was deleted, review required",
      } as any).eq("id", (selectedClaim as any).secondary_claim_id);
    }

    logAuditEvent({ action: "edit", tableName: "claim_records", recordId: selectedClaim.id, notes: `Updated claim: ${Object.keys(fieldMap).join(", ")}` });
    toast.success("Claim updated");
    setSelectedClaim(null);
    fetchData();
    setSavingClaim(false);
  };

  const openEditRate = (rate: ChargeMaster, showRequiredErrors = false) => {
    setEditingRate(rate);
    setRateForm({
      payer_type: rate.payer_type,
      base_rate: rate.base_rate.toString(),
      mileage_rate: rate.mileage_rate.toString(),
      wait_rate_per_min: rate.wait_rate_per_min.toString(),
      oxygen_fee: rate.oxygen_fee.toString(),
      extra_attendant_fee: rate.extra_attendant_fee.toString(),
      bariatric_fee: rate.bariatric_fee.toString(),
    });
    setRateErrors({
      base_rate: showRequiredErrors && Number(rate.base_rate) <= 0 ? "Base rate must be greater than $0." : "",
      mileage_rate: showRequiredErrors && Number(rate.mileage_rate) <= 0 ? "Mileage rate must be greater than $0." : "",
    });
  };

  const saveRate = async () => {
    setSavingRate(true);
    try {
      const companyId = await getActiveCompanyId();
      const result = await saveChargeMasterRate(supabase, { companyId, editingId: editingRate?.id ?? null, form: rateForm });
      if (result.ok === false) {
        // Keep the dialog open so the entered values are not lost.
        toast.error(`Rate not saved: ${result.error}`, { duration: 8000 });
        return;
      }
      // Show the stored row immediately, then refresh the rest of the page.
      const saved = result.row as ChargeMaster;
      setChargeMaster(prev => {
        const next = prev.some(r => r.id === saved.id) ? prev.map(r => (r.id === saved.id ? saved : r)) : [...prev, saved];
        return next.sort((x, y) => String(x.payer_type).localeCompare(String(y.payer_type)));
      });
      toast.success(result.confirmed ? "Rate saved and confirmed" : "Rate saved — still needs verification");
      setEditingRate(null);
      setAddingRate(false);
      fetchData();
    } catch (err: any) {
      toast.error(`Rate not saved: ${err?.message ?? "unexpected error"}`);
    } finally {
      setSavingRate(false);
    }
  };

  // Top-line revenue/AR/denial metrics ALWAYS exclude sandbox test submissions
  // — they're not real money and would skew operational decisions.
  // Inside a simulation/sandbox tenant, injected demo claims are flagged as test
  // submissions but are the only data there — keep them visible in the money and
  // action panels. Real tenants still exclude test submissions.
  const realClaims = isSimulationCompany ? claims : claims.filter(c => !c.is_test_submission);
  const totalRevenue = realClaims.filter(c => c.status === "paid").reduce((sum, c) => sum + (c.amount_paid ?? 0), 0);
  const totalPending = realClaims.filter(c => c.status === "ready_to_bill" || c.status === "submitted")
    .reduce((sum, c) => sum + c.total_charge, 0);
  const denialRate = realClaims.length > 0
    ? ((realClaims.filter(c => c.status === "denied").length / realClaims.length) * 100).toFixed(1)
    : "0.0";

  const secondaryOpportunities = realClaims.filter(
    c => c.status === "paid" && c.patient_secondary_payer && !c.secondary_claim_generated
  ).length;

  // ----- Money-at-a-glance metrics (reused from `realClaims`; no new queries) -----
  // A claim sitting in Ready to Bill is NOT automatically submittable — the card
  // shows a red BLOCKED badge when `detectClaimBlockers` finds a hard issue. The
  // headline number and the action row use that SAME check so the counts on this
  // page match the cards in the Claims Board exactly.
  const readyBucket = realClaims.filter(c => c.status === "ready_to_bill");
  const readyClaims = readyBucket.filter(c => detectClaimBlockers(c).length === 0);
  const readyBlockedClaims = readyBucket.filter(c => detectClaimBlockers(c).length > 0);
  const readyCount = readyClaims.length;
  const readyTotal = readyClaims.reduce((s, c) => s + (c.total_charge ?? 0), 0);
  const readyBlockedCount = readyBlockedClaims.length;
  const readyBlockedTotal = readyBlockedClaims.reduce((s, c) => s + (c.total_charge ?? 0), 0);


  const submittedClaims = realClaims.filter(c => c.status === "submitted");
  const submittedCount = submittedClaims.length;
  const submittedTotal = submittedClaims.reduce((s, c) => s + (c.total_charge ?? 0), 0);

  const deniedClaims = realClaims.filter(c => c.status === "denied");
  const deniedCount = deniedClaims.length;
  const deniedTotal = deniedClaims.reduce((s, c) => s + (c.total_charge ?? 0), 0);

  const _now = new Date();
  const _monthStart = new Date(_now.getFullYear(), _now.getMonth(), 1).getTime();
  const postedThisMonth = realClaims
    .filter(c => c.status === "paid" && c.paid_at && new Date(c.paid_at).getTime() >= _monthStart)
    .reduce((s, c) => s + (c.amount_paid ?? 0), 0);

  const fmtMoney = (n: number) =>
    `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  const goDenied = () => {
    setSecondaryFilter(false);
    setActiveTab("claims");
    setStatusTab("denied");
    setStatusPage(1);
  };

  const goReadyToBill = () => {
    setSecondaryFilter(false);
    setActiveTab("claims");
    setStatusTab("ready_to_bill");
    setStatusPage(1);
  };

  const reviewSecondary = () => {
    setActiveTab("claims");
    setStatusTab("paid");
    setStatusPage(1);
    setSecondaryFilter(true);
    setHideTestClaims(false);
  };

  const selectStatus = (status: ClaimTab) => {
    setSecondaryFilter(false);
    setStatusTab(status);
    setStatusPage(1);
  };

  // A secondary worklist contains paid claims only. Keep the rendered tab and
  // its list on the same axis even if an earlier selection was Denied.
  const visibleStatusTab = secondaryFilter ? "paid" : statusTab;

  return (
    <AdminLayout>
      <Tabs defaultValue={activeTab} value={activeTab} onValueChange={setActiveTab} className="space-y-4">
        {activeTab !== "payer-directory" && (
          <PayerSetupNotice onOpenDirectory={() => setActiveTab("payer-directory")} />
        )}
        {/* Page purpose — same circled-i affordance used elsewhere in the app */}
        <div className="flex items-center gap-1">
          <h1 className="text-lg font-semibold tracking-tight">Money &amp; Claims</h1>
          <InfoTip
            align="left"
            text="This is where a completed trip turns into money. Every finished run becomes a claim here: the app checks it against payer rules, shows you exactly what's missing before it goes out, sends clean claims to Office Ally, then tracks the payer's answer — paid, denied, or partially paid — and hands you the next step for each one."
          />
        </div>
        {/* 1. MONEY AT A GLANCE — reused metrics, no new queries */}
        <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border bg-card p-4">
            <div className="flex items-center gap-1 mb-1">
              <p className="text-xs text-muted-foreground uppercase tracking-wider">Ready to submit</p>
              <InfoTip
                align="left"
                text="Only the claims in Ready to Bill that pass every hard billing check right now — these are the ones that will actually go out. Claims sitting in Ready to Bill with a red BLOCKED badge are counted separately below under 'Fix before submitting'."
              />
            </div>
            {loading ? <Skeleton className="h-8 w-32" role="status" aria-label="Loading ready to submit amount" /> : <p className="text-2xl font-bold text-foreground">{fmtMoney(readyTotal)}</p>}
            {!loading && <p className="text-xs text-muted-foreground mt-0.5">
              {readyCount} clean claim{readyCount === 1 ? "" : "s"}
              {readyBlockedCount > 0 ? ` · ${readyBlockedCount} blocked` : " · passes billing checks"}
            </p>}
          </div>

          <div className="rounded-lg border bg-card p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Awaiting payer</p>
            {loading ? <Skeleton className="h-8 w-32" role="status" aria-label="Loading awaiting payer amount" /> : <p className="text-2xl font-bold text-foreground">{fmtMoney(submittedTotal)}</p>}
            {!loading && <p className="text-xs text-muted-foreground mt-0.5">{submittedCount} claim{submittedCount === 1 ? "" : "s"}</p>}
          </div>
          <div className="rounded-lg border bg-card p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Denied — work now</p>
            {loading ? <Skeleton className="h-8 w-32" role="status" aria-label="Loading denied amount" /> : <p className={`text-2xl font-bold ${deniedCount > 0 ? "text-destructive" : "text-foreground"}`}>{fmtMoney(deniedTotal)}</p>}
            {!loading && <p className="text-xs text-muted-foreground mt-0.5">{deniedCount} claim{deniedCount === 1 ? "" : "s"} · {denialRate}% rate</p>}
          </div>
          <div className="rounded-lg border bg-card p-4">
            <p className="text-xs text-muted-foreground uppercase tracking-wider mb-1">Posted this month</p>
            {loading ? <Skeleton className="h-8 w-32" role="status" aria-label="Loading posted amount" /> : <p className="text-2xl font-bold text-foreground">{fmtMoney(postedThisMonth)}</p>}
            <p className="text-xs text-muted-foreground mt-0.5">paid</p>
          </div>
        </div>

        {/* 2. NEEDS YOUR ACTION — task rows wired to existing handlers */}
        {(readyCount > 0 || readyBlockedCount > 0 || deniedCount > 0 || secondaryOpportunities > 0) && (

          <div className="rounded-lg border bg-card divide-y">
            <div className="px-4 py-2 text-xs uppercase tracking-wider text-muted-foreground font-medium">
              Needs your action
            </div>
            {readyCount > 0 && (
              <div className="flex items-center gap-3 px-4 py-3 border-l-2 border-l-primary">
                <Send className="h-4 w-4 text-primary shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">Ready to submit</p>
                  <p className="text-xs text-muted-foreground">
                    {readyCount} clean claim{readyCount === 1 ? "" : "s"} · {fmtMoney(readyTotal)}
                    {readyBlockedCount > 0 ? ` — ${readyBlockedCount} blocked claim${readyBlockedCount === 1 ? "" : "s"} will be held back` : ""}
                  </p>
                </div>

                {clearinghouseConfigured ? (
                  <Button size="sm" disabled={oaSending} className="gap-1.5" onClick={() => setReviewOpen(true)}>
                    {oaSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                    {oaSending ? "Sending…" : "Submit Claims to Payers"}
                  </Button>
                ) : (
                  <a href="/edi-export">
                    <Button size="sm" className="gap-1.5">
                      <FileText className="h-3.5 w-3.5" />
                      Open 837P Export
                    </Button>
                  </a>
                )}
              </div>
            )}
            {readyBlockedCount > 0 && (
              <div className="flex items-center gap-3 px-4 py-3 border-l-2 border-l-destructive">
                <ShieldAlert className="h-4 w-4 text-destructive shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">Fix before submitting</p>
                  <p className="text-xs text-muted-foreground">
                    {readyBlockedCount} claim{readyBlockedCount === 1 ? "" : "s"} in Ready to Bill · {fmtMoney(readyBlockedTotal)} · blocked by a missing piece (PCS, ICD-10, signature, mileage)
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={goReadyToBill} className="gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Fix blockers
                </Button>
              </div>
            )}

            {deniedCount > 0 && (
              <div className="flex items-center gap-3 px-4 py-3">
                <XCircle className="h-4 w-4 text-destructive shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">Denials to work</p>
                  <p className="text-xs text-muted-foreground">
                    {deniedCount} denied · {fmtMoney(deniedTotal)} recoverable
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={goDenied} className="gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Work denials
                </Button>
              </div>
            )}
            {secondaryOpportunities > 0 && (
              <div className="flex items-center gap-3 px-4 py-3">
                <DollarSign className="h-4 w-4 text-[hsl(var(--status-yellow))] shrink-0" />
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium">Secondary opportunities</p>
                  <p className="text-xs text-muted-foreground">
                    {secondaryOpportunities} paid claim{secondaryOpportunities === 1 ? "" : "s"} with secondary coverage
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={secondaryFilter ? () => setSecondaryFilter(false) : reviewSecondary}
                >
                  {secondaryFilter ? "Clear filter" : "Review"}
                </Button>
              </div>
            )}
          </div>
        )}

        {/* 3. SUBMISSION STATUS — only renders when something is actually in flight */}
        {activeCompanyId && <SubmissionPipelineStrip companyId={activeCompanyId} />}
        {activeCompanyId && <SubmissionQueueErrorsPanel companyId={activeCompanyId} />}

        {/* 4. TOOLS — low-weight row of secondary actions + section tabs */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground mr-1">Tools:</span>
          <TabsList className="flex-wrap h-auto gap-1 bg-muted/40">
            <TabsTrigger value="claims" className="text-xs">Claims Board</TabsTrigger>
            <TabsTrigger value="charge-master" className="text-xs"><Settings2 className="h-3 w-3 mr-1" />Charge Master</TabsTrigger>
            <TabsTrigger value="missing-money" className="text-xs"><DollarSign className="h-3 w-3 mr-1" />Missing Money</TabsTrigger>
            <TabsTrigger value="payer-directory" className="text-xs"><BookOpen className="h-3 w-3 mr-1" />Payer Directory</TabsTrigger>
          </TabsList>
          <a href="/edi-export">
            <Button variant="ghost" size="sm" className="gap-1 text-xs h-8">
              <FileText className="h-3.5 w-3.5" />837P Export
            </Button>
          </a>
          <a href="/remittance-import">
            <Button variant="ghost" size="sm" className="gap-1 text-xs h-8">
              <Download className="h-3.5 w-3.5" />835 Import
            </Button>
          </a>
          {clearinghouseConfigured && (
            <Button
              variant="ghost"
              size="sm"
              className="gap-1 text-xs h-8"
              onClick={handleCheckPayments}
              disabled={oaReceiving}
            >
              {oaReceiving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
              {oaReceiving ? "Checking…" : "Check for payments"}
            </Button>
          )}
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 text-xs h-8"
            onClick={scanForMissingClaims}
            title="Finds submitted PCRs without a claim record."
          >
            <ShieldAlert className="h-3.5 w-3.5" />Scan missing
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 text-xs h-8"
            onClick={async () => { await syncClaimsFromTrips(); fetchData(); }}
            title="Recovery: creates claim records for any submitted PCRs that don't have one."
          >
            <RefreshCw className="h-3.5 w-3.5" />Sync from trips
          </Button>
          <Button variant="ghost" size="sm" className="gap-1 text-xs h-8" onClick={refreshExistingClaims}>
            <RotateCcw className="h-3.5 w-3.5" />Refresh
          </Button>
          <Button
            variant="ghost"
            size="sm"
            className="gap-1 text-xs h-8"
            onClick={() => {
              const rows = claims.map(c => ({
                patient_name: c.patient_name ?? "",
                run_date: c.run_date,
                payer: c.payer_type,
                status: c.status,
                base_charge: c.base_charge,
                mileage_charge: c.mileage_charge,
                total_charge: c.total_charge,
                amount_paid: c.amount_paid ?? "",
                hcpcs: (c.hcpcs_codes ?? []).join("; "),
                denial_reason: c.denial_reason ?? "",
              }));
              downloadCSV(rows, `claims_export_${dateFilter}.csv`);
              logAuditEvent({ action: "export", tableName: "claim_records", notes: `Exported ${rows.length} claims` });
              toast.success(`Exported ${rows.length} claims`);
            }}
          >
            <Download className="h-3.5 w-3.5" />Export CSV
          </Button>
          <Input
            type="date"
            value={dateFilter}
            onChange={e => setDateFilter(e.target.value)}
            className="w-36 h-8 text-xs ml-auto"
          />
        </div>

        {/* Remittance details — collapsed, tucked under tools so it doesn't compete with the action queue */}
        {clearinghouseConfigured && activeCompanyId && (
          <details className="rounded-lg border bg-card">
            <summary className="cursor-pointer select-none px-4 py-2.5 text-xs uppercase tracking-wider text-muted-foreground font-medium hover:bg-muted/30">
              Remittance activity &amp; history
            </summary>
            <div className="p-4 space-y-4 border-t">
              <RemittanceActivityPanel
                companyId={activeCompanyId}
                refreshKey={remittanceRefreshKey}
              />
              <RemittanceHistoryPanel />
            </div>
          </details>
        )}

        {/* Claims Board */}
        <TabsContent value="claims" className="m-0">
          {/* Sandbox filter — show all by default; user can hide test submissions to see only real AR. */}
          {claims.some(c => c.is_test_submission) && (
            <div className="mb-3 flex items-center justify-between gap-3 rounded-md border border-amber-400/40 bg-amber-50/40 dark:bg-amber-950/10 px-3 py-2">
              <div className="flex items-center gap-2 text-xs text-foreground">
                <FlaskConical className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                <span>
                  <strong>{claims.filter(c => c.is_test_submission).length}</strong> sandbox/test claim
                  {claims.filter(c => c.is_test_submission).length === 1 ? "" : "s"} in view —
                  these don't affect real AR or revenue numbers.
                </span>
              </div>
              <button
                onClick={() => setHideTestClaims(v => !v)}
                className="text-xs font-medium text-amber-700 dark:text-amber-300 hover:underline"
              >
                {hideTestClaims ? "Show test submissions" : "Hide test submissions"}
              </button>
            </div>
          )}
          {loading ? (
            <PageLoader label="Loading claims…" />
          ) : (
            (() => {
              const baseList = secondaryFilter
                ? claims.filter(c => c.status === "paid" && c.patient_secondary_payer && !c.secondary_claim_generated)
                : claims;
              const filteredAll = baseList.filter(c => !hideTestClaims || !c.is_test_submission);
              const counts: Record<string, number> = {};
              CLAIM_COLUMNS.forEach(col => {
                counts[col.status] = filteredAll.filter(c => tabForStatus(c.status) === col.status).length;
              });
              const activeCol = CLAIM_COLUMNS.find(c => c.status === visibleStatusTab) ?? CLAIM_COLUMNS[0];
              const colClaims = filteredAll.filter(c => tabForStatus(c.status) === activeCol.status);
              const totalPages = Math.max(1, Math.ceil(colClaims.length / STATUS_PAGE_SIZE));
              const safePage = Math.min(Math.max(1, statusPage), totalPages);
              const start = (safePage - 1) * STATUS_PAGE_SIZE;
              const pageClaims = colClaims.slice(start, start + STATUS_PAGE_SIZE);
              return (
                <div className="space-y-3">
                  {/* 6-stage visual pipeline — shows where every claim sits */}
                  <BillingPipelineHeader
                    claims={filteredAll}
                    activeStatus={visibleStatusTab}
                    onSelect={selectStatus}
                  />
                  {/* Timely filing watch — surfaces buried at-risk claims */}
                  <TimelyFilingStrip
                    claims={filteredAll as any}
                    onClickClaim={(claimId) => {
                      const c = filteredAll.find((x) => x.id === claimId);
                      if (c) { selectStatus(tabForStatus(c.status)); openClaim(c); }
                    }}
                  />
                  {/* Status pills */}
                  <div className="flex flex-wrap gap-2 border-b pb-3">
                    {CLAIM_COLUMNS.map(col => {
                      const active = col.status === visibleStatusTab;
                      return (
                        <button
                          key={col.status}
                          onClick={() => selectStatus(col.status)}
                          className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors ${
                            active
                              ? "border-primary bg-primary text-primary-foreground shadow-sm"
                              : "border-border bg-background hover:bg-muted text-foreground"
                          }`}
                        >
                          {col.icon}
                          <span className="uppercase tracking-wider">{col.label}</span>
                          <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${active ? "bg-primary-foreground/20" : "bg-muted"}`}>
                            {counts[col.status] ?? 0}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {claimsTruncated && (
                    <p className="text-xs text-amber-600 dark:text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Showing the {CLAIM_PAGE_LIMIT.toLocaleString()} most recent claims. These counts cover
                      only what is loaded — use the date filter to narrow down and see older claims.
                    </p>
                  )}

                  {/* What this bucket means */}
                  <div className="flex flex-wrap items-start gap-1.5 rounded-md border bg-muted/40 px-3 py-2">
                    <span className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{activeCol.label}</span>
                    <InfoTip align="left" text={activeCol.help} />
                    <span className="text-xs text-muted-foreground">{activeCol.help.split(". ")[0]}.</span>
                    {statusTab === "ready_to_bill" && (readyCount > 0 || readyBlockedCount > 0) && (
                      <span className="text-xs font-medium w-full">
                        <span className="text-[hsl(var(--status-green))]">{readyCount} clean and submittable</span>
                        {" · "}
                        <span className={readyBlockedCount > 0 ? "text-destructive" : "text-muted-foreground"}>
                          {readyBlockedCount} blocked — held back until fixed
                        </span>
                      </span>
                    )}
                  </div>


                  {/* List */}
                  <div className={`rounded-lg border p-3 ${activeCol.color}`}>

                    {statusTab === "ready_to_bill" && (
                      <div className="mb-3">
                        <JustArrivedRibbon claims={filteredAll as any} />
                      </div>
                    )}
                    {colClaims.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-8">No claims in {activeCol.label}</p>
                    ) : (
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {pageClaims.map(claim => (
                        <article
                          key={claim.id}
                          className={`w-full rounded-md border text-left hover:border-primary/40 hover:shadow-sm transition-all ${
                            claim.is_test_submission
                              ? "bg-amber-50/40 dark:bg-amber-950/10 border-amber-400/50"
                              : "bg-card"
                          }`}
                        >
                          <button type="button" onClick={() => openClaim(claim)} className="w-full p-3 text-left">
                          <div className="flex items-center justify-between gap-1 mb-1">
                            <p className="text-xs font-semibold text-foreground truncate">{claim.patient_name}</p>
                            <div className="flex items-center gap-1 shrink-0">
                              {reversalClaimIds.has(claim.id) && (
                                <TooltipProvider>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Badge variant="destructive" className="text-[9px] px-1 py-0 gap-0.5">
                                        <RotateCcw className="h-2.5 w-2.5" /> Reversal
                                      </Badge>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      <p className="text-xs">This claim has a payment reversal in its history.</p>
                                    </TooltipContent>
                                  </Tooltip>
                                </TooltipProvider>
                              )}
                              {claim.is_test_submission && (
                                <Badge variant="outline" className="text-[9px] px-1 py-0 border-amber-500 text-amber-700 dark:text-amber-300 bg-amber-100/60 dark:bg-amber-900/30 gap-0.5">
                                  <FlaskConical className="h-2.5 w-2.5" /> SANDBOX
                                </Badge>
                              )}
                              {/* Clearinghouse acknowledgment status (999 / 277CA) */}
                              {(claim as any).acknowledgment_status === "rejected_999" && (
                                <Badge variant="destructive" className="text-[9px] px-1 py-0" title={(claim as any).rejection_reason ?? "999 rejected"}>999 ✗</Badge>
                              )}
                              {(claim as any).acknowledgment_status === "rejected_277ca" && (
                                <Badge variant="destructive" className="text-[9px] px-1 py-0" title={(claim as any).rejection_reason ?? "277CA rejected"}>277CA ✗</Badge>
                              )}
                              {(claim as any).acknowledgment_status === "accepted_999" && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0" title="Passed clearinghouse syntax check">999 ✓</Badge>
                              )}
                              {(claim as any).acknowledgment_status === "accepted_277ca" && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0" title="Accepted by payer front-end">277CA ✓</Badge>
                              )}
                              {(claim as any).acknowledgment_status === "forwarded_to_payer" && (
                                <Badge variant="secondary" className="text-[9px] px-1 py-0">Forwarded</Badge>
                              )}
                              {/* "Ack pending" only means something while the
                                  claim is still in flight. Once the payer has
                                  adjudicated (paid / denied) or the claim came
                                  back for correction, a missing 999 is history,
                                  not a pending state. */}
                              {claim.submitted_at && !(claim as any).acknowledgment_status &&
                                ["submitted", "pending", "forwarded"].includes(String(claim.status)) && (
                                <Badge variant="outline" className="text-[9px] px-1 py-0 text-muted-foreground" title="Waiting on 999 from clearinghouse">Ack pending</Badge>
                              )}
                              {/* Fix 3: Rate Missing badge for $0 claims */}
                              {claim.total_charge === 0 && (
                                <Badge variant="outline" className="text-[9px] px-1 py-0 border-amber-400 text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20">
                                  Rate Missing
                                </Badge>
                              )}
                              {/* Fix 11: Stale Export badge */}
                              {claim.submitted_at && (claim as any).exported_at && (() => {
                                // Check if trip was updated after claim export
                                const tripUpdated = (claim as any).trip_updated_at;
                                const exportedAt = (claim as any).exported_at;
                                if (tripUpdated && exportedAt && new Date(tripUpdated) > new Date(exportedAt)) {
                                  return (
                                    <Badge variant="outline" className="text-[9px] px-1 py-0 border-amber-400 text-amber-600 dark:text-amber-400 bg-amber-50 dark:bg-amber-950/20" title="Export outdated, trip data changed after last export. Regenerate before submitting.">
                                      Stale Export
                                    </Badge>
                                  );
                                }
                                return null;
                              })()}
                              <CleanTripBadge
                                trip={{
                                  loaded_miles: claim.trip_loaded_miles,
                                  signature_obtained: claim.trip_signature,
                                  pcs_attached: claim.trip_pcs,
                                  origin_type: claim.origin_type,
                                  destination_type: claim.destination_type,
                                  loaded_at: claim.trip_loaded_at,
                                  dropped_at: claim.trip_dropped_at,
                                  trip_type: claim.trip_type,
                                  stretcher_placement: (claim as any).stretcher_placement,
                                  patient_mobility: (claim as any).patient_mobility,
                                  odometer_at_destination: (claim as any).odometer_at_destination,
                                }}
                                hideWarningsOnly
                              />
                            </div>
                          </div>
                          <p className="text-[10px] text-muted-foreground">{claim.run_date}</p>
                          {/* Sub-label for statuses folded into another tab
                              (pending/forwarded → Submitted, reversal →
                              Needs Correction, blocked_payer_mapping →
                              Needs Review) so nothing is silently reclassified. */}
                          {subLabelForStatus(claim.status) && (
                            <Badge variant="outline" className="mt-1 text-[9px] px-1 py-0">
                              {subLabelForStatus(claim.status)}
                            </Badge>
                          )}
                          {/* Honest state: the claim is only in our outbound
                              queue until the SFTP worker actually uploads it. */}
                          {pendingUploadIds.has(claim.id) && (
                            <Badge variant="outline" className="mt-1 ml-1 text-[9px] px-1 py-0 border-amber-400 text-amber-700">
                              Queued — awaiting upload
                            </Badge>
                          )}
                          {claim.hcpcs_codes?.length ? (
                            <p className="text-[10px] text-muted-foreground font-mono mt-0.5">{claim.hcpcs_codes.join(", ")}</p>
                          ) : null}
                          {/* What the PAYER / clearinghouse said. On a denied or
                              rejected claim this is the headline — the reason it
                              came back — and it belongs above any of our own
                              pre-submission readiness notes. */}
                          {(claim.status === "denied" || claim.status === "needs_correction") &&
                            (claim.denial_code || claim.denial_reason || (claim as any).rejection_reason) && (
                            <p className="mt-1.5 text-[10px] text-destructive flex items-start gap-1">
                              <AlertTriangle className="h-2.5 w-2.5 shrink-0 mt-[2px]" />
                              <span className="line-clamp-2">
                                {claim.denial_code ? <span className="font-mono font-semibold">{claim.denial_code} </span> : null}
                                {claim.denial_reason ?? (claim as any).rejection_reason}
                              </span>
                            </p>
                          )}
                          {(() => {
                            // Inline readiness — only "block" severity surfaces
                            // here. Soft warnings stay out of the biller queue
                            // and only fire at the export gate. Shared with the
                            // Denial Recovery Engine via detectClaimBlockers so
                            // both surfaces tell the same story.
                            //
                            // Only shown where the biller can still act on them
                            // (pre-submission or rework). On a submitted or paid
                            // claim these are noise: the claim already left the
                            // building, and rendering the same amber list in
                            // every tab made the board look like nothing was
                            // being categorized.
                            const ACTIONABLE = ["ready_to_bill", "needs_review", "needs_correction", "denied", "blocked_payer_mapping"];
                            if (!ACTIONABLE.includes(String(claim.status))) return null;
                            // Older / test claims without the signed PCS document are
                            // listed for review here but never count as blockers.
                            const blockers = detectClaimBlockers(claim);
                            // The address hold leads the list so it is never
                            // cut off by the three-line limit.
                            const issues = [
                              ...blockers.filter(isAddressIssue),
                              ...blockers.filter(i => !isAddressIssue(i)),
                              ...detectPcsDocumentFlags(claim),
                            ];
                            if (!issues.length) return null;
                            const addressHeld = issues.some(isAddressIssue);
                            return (
                              <ul className="mt-1.5 space-y-0.5">
                                {addressHeld && (
                                  <li>
                                    <Badge variant="outline" className="border-destructive/40 text-destructive text-[10px] px-1.5 py-0">
                                      Address incomplete
                                    </Badge>
                                  </li>
                                )}
                                {issues.slice(0, 3).map((iss, idx) => (
                                  <li key={idx} className="flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                    <span className="truncate flex-1" title={iss.message}>{iss.message}</span>
                                    {iss.fixLabel === "Open PCS panel" && (claim as any).trip_id ? (
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setPcsCheckTarget({
                                            tripId: (claim as any).trip_id,
                                            patientId: (claim as any).patient_id ?? null,
                                          });
                                        }}
                                        className="underline shrink-0 hover:text-amber-900"
                                      >
                                        Open PCS panel →
                                      </button>
                                    ) : iss.fixPath && (
                                      <Link
                                        to={iss.fixPath}
                                        onClick={(e) => e.stopPropagation()}
                                        className="underline shrink-0 hover:text-amber-900"
                                      >
                                        {iss.fixLabel ?? "Fix"} →
                                      </Link>
                                    )}
                                  </li>
                                ))}
                                {issues.length > 3 && (
                                  <li className="text-[10px] text-muted-foreground">+{issues.length - 3} more</li>
                                )}
                              </ul>
                            );
                          })()}
                          {(() => {
                            const flags = claimModifierFlags(claim);
                            if (!flags.length) return null;
                            return (
                              <ul className="mt-1 space-y-0.5" aria-label="Modifier check (advisory)">
                                {flags.map(f => (
                                  <li key={f.code} className="flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400">
                                    <AlertTriangle className="h-2.5 w-2.5 shrink-0" />
                                    <span className="truncate">Modifier check: {f.message}</span>
                                  </li>
                                ))}
                              </ul>
                            );
                          })()}
                          <div className="mt-1.5 flex items-center justify-between">
                            <span className="text-xs font-bold text-foreground">${claim.total_charge.toFixed(2)}</span>
                            {claim.status === "denied" && (
                              <button
                                className="text-[10px] font-medium text-primary hover:underline"
                                onClick={e => { e.stopPropagation(); setRecoveryClaimId(claim); }}
                              >
                                <Wrench className="inline h-3 w-3 mr-0.5" />Recover
                              </button>
                            )}
                            {claim.denial_reason && claim.status !== "denied" && (
                              <span className="text-[10px] text-destructive truncate max-w-[80px]">{claim.denial_reason}</span>
                            )}
                          </div>
                        </button>
                        {claim.status === "paid" && claim.patient_secondary_payer && !claim.secondary_claim_generated && (
                          <div className="px-3 pb-3">
                            <SecondaryClaimPanel
                              compact
                              claimId={claim.id}
                              tripId={claim.trip_id}
                              patientId={claim.patient_id}
                              status={claim.status}
                              amountPaid={claim.amount_paid}
                              patientResponsibilityAmount={claim.patient_responsibility_amount ?? null}
                              totalCharge={claim.total_charge}
                              secondaryClaimGenerated={claim.secondary_claim_generated ?? false}
                              runDate={claim.run_date}
                              hcpcsCodes={claim.hcpcs_codes}
                              hcpcsModifiers={claim.hcpcs_modifiers}
                              originType={claim.origin_type}
                              destinationType={claim.destination_type}
                              icd10Codes={claim.icd10_codes ?? null}
                              secondaryPayer={claim.patient_secondary_payer}
                              secondaryMemberId={claim.patient_secondary_member_id ?? null}
                              secondaryPayerId={claim.patient_secondary_payer_id ?? null}
                              onGenerated={fetchData}
                            />
                          </div>
                        )}
                        </article>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Pagination */}
                  {colClaims.length > STATUS_PAGE_SIZE && (
                    <div className="flex items-center justify-between text-xs text-muted-foreground px-1">
                      <span>
                        Showing <span className="font-medium text-foreground">{start + 1}–{Math.min(start + STATUS_PAGE_SIZE, colClaims.length)}</span> of <span className="font-medium text-foreground">{colClaims.length}</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <Button variant="outline" size="sm" disabled={safePage <= 1} onClick={() => setStatusPage(safePage - 1)}>
                          ← Prev
                        </Button>
                        <span className="px-2">Page <span className="font-medium text-foreground">{safePage}</span> of {totalPages}</span>
                        <Button variant="outline" size="sm" disabled={safePage >= totalPages} onClick={() => setStatusPage(safePage + 1)}>
                          Next →
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()
          )}
        </TabsContent>

        {/* Charge Master */}
        <TabsContent value="charge-master" className="m-0 space-y-4">
          <ChargeRateNotice chargeMaster={chargeMaster} />
          <div className="flex justify-end">
            <Button size="sm" onClick={() => {
              setEditingRate(null);
              setRateForm({ payer_type: "default", base_rate: "", mileage_rate: "", wait_rate_per_min: "", oxygen_fee: "", extra_attendant_fee: "", bariatric_fee: "" });
              setRateErrors({ base_rate: "", mileage_rate: "" });
              setAddingRate(true);
            }}>+ Add Rate</Button>
          </div>
          <div className="rounded-lg border bg-card overflow-x-auto">
            <table className="w-full text-sm min-w-[600px]">
              <thead>
                <tr className="border-b bg-muted/40 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                  <th className="px-4 py-3 text-left">Payer</th>
                  <th className="px-4 py-3 text-right">Base Rate</th>
                  <th className="px-4 py-3 text-right">$/Mile</th>
                  <th className="px-4 py-3 text-right">Wait/Min</th>
                  <th className="px-4 py-3 text-right">O₂ Fee</th>
                  <th className="px-4 py-3 text-right">Extra Att.</th>
                  <th className="px-4 py-3 text-right">Bariatric</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {chargeMaster.map(rate => (
                  <tr key={rate.id} className={`border-b hover:bg-muted/30 ${rate.needs_review ? "bg-amber-50/40 dark:bg-amber-950/10" : ""}`}>
                    <td className="px-4 py-3 font-medium capitalize">
                      <div className="flex items-center gap-2">
                        <span>{rate.payer_type}</span>
                        {rate.needs_review ? (
                          <span className="inline-flex items-center rounded-full bg-amber-100 dark:bg-amber-900/40 px-2 py-0.5 text-[10px] font-medium text-amber-800 dark:text-amber-200 uppercase tracking-wide">
                            Needs verification
                          </span>
                        ) : rate.auto_seeded ? (
                          <span className="inline-flex items-center rounded-full bg-emerald-100 dark:bg-emerald-900/30 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:text-emerald-200 uppercase tracking-wide">
                            Auto-seeded
                          </span>
                        ) : (
                          <span className="inline-flex items-center rounded-full bg-emerald-100 dark:bg-emerald-900/30 px-2 py-0.5 text-[10px] font-medium text-emerald-800 dark:text-emerald-200 uppercase tracking-wide">
                            Confirmed
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-right">${Number(rate.base_rate).toFixed(2)}</td>
                    <td className="px-4 py-3 text-right">${Number(rate.mileage_rate).toFixed(4)}</td>
                    <td className="px-4 py-3 text-right">${Number(rate.wait_rate_per_min).toFixed(4)}</td>
                    <td className="px-4 py-3 text-right">${Number(rate.oxygen_fee).toFixed(2)}</td>
                    <td className="px-4 py-3 text-right">${Number(rate.extra_attendant_fee).toFixed(2)}</td>
                    <td className="px-4 py-3 text-right">${Number(rate.bariatric_fee).toFixed(2)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        {rate.needs_review && (
                          <Button
                            size="sm"
                            variant="outline"
                            className="h-7 text-xs border-amber-500 text-amber-700 hover:bg-amber-50 dark:text-amber-300"
                            onClick={async () => {
                              if (Number(rate.base_rate) <= 0 || Number(rate.mileage_rate) <= 0) {
                                toast.error("Enter a rate first, base rate and $/mile must both be greater than $0.");
                                openEditRate(rate, true);
                                return;
                              }
                              const { data: confirmedRows, error } = await supabase.from("charge_master" as any).update({ needs_review: false }).eq("id", rate.id).select("id");
                              if (error || !(confirmedRows ?? []).length) {
                                toast.error(`Could not confirm: ${error?.message ?? "no row was changed"}`);
                              } else {
                                toast.success(`${rate.payer_type} rate confirmed.`);
                                await fetchData();
                              }
                            }}
                          >
                            Confirm
                          </Button>
                        )}
                        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => openEditRate(rate)}>Edit</Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </TabsContent>

        {/* Missing Money */}
        <TabsContent value="missing-money" className="m-0">
          <MissingMoneyDetail />
        </TabsContent>

        {/* Payer Directory */}
        <TabsContent value="payer-directory" className="m-0">
          <PayerDirectoryTab />
        </TabsContent>
      </Tabs>

      {/* Claim edit dialog */}
      {/* Human review-and-release step: per-claim hold, inline blocker
          reasons, and a truthful LIVE/TEST label before anything leaves. */}
      <ReleaseReviewDialog
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        isTest={submissionIsTest}
        sending={oaSending}
        releasable={readyClaims.map(c => ({
          id: c.id,
          patient_name: c.patient_name,
          payer_name: c.payer_name,
          payer_type: c.payer_type,
          run_date: c.run_date,
          total_charge: c.total_charge,
        }))}
        blocked={readyBlockedClaims.map(c => ({
          id: c.id,
          patient_name: c.patient_name,
          payer_name: c.payer_name,
          payer_type: c.payer_type,
          run_date: c.run_date,
          total_charge: c.total_charge,
          reasons: detectClaimBlockers(c).map(i => i.message),
        }))}
        onFix={(claimId) => {
          const target = claims.find(c => c.id === claimId);
          if (target) {
            setReviewOpen(false);
            setSelectedClaim(target);
          }
        }}
        onRelease={handleSendViaOA}
      />

      <Dialog open={!!selectedClaim} onOpenChange={o => { if (!o) setSelectedClaim(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Claim — {selectedClaim?.patient_name}</DialogTitle>
            <DialogDescription>{selectedClaim?.run_date} · {selectedClaim?.payer_type}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <Alert className="border-blue-300/50 bg-blue-50/60 dark:bg-blue-950/20 dark:border-blue-700/40">
              <Info className="h-4 w-4 text-blue-600 dark:text-blue-400" />
              <AlertDescription className="text-xs text-blue-900 dark:text-blue-200">
                This is the claim record editor. Use it to view or manually update status, denial code, reason, and notes. If this claim is denied and you want to fix it and send it back out, click <strong>Recover</strong> on the billing board instead — that opens the guided denial repair workflow.
              </AlertDescription>
            </Alert>
            {/* Emergency Event Panel */}
            {selectedClaim && (selectedClaim as any).has_emergency_event && (
              <EmergencyEventPanel claim={selectedClaim} onUpdate={fetchData} />
            )}
            {/* HCPCS + origin/dest info */}
            {selectedClaim && (
              <div className="rounded-md border bg-muted/30 p-3 space-y-2">
                <div className="grid grid-cols-3 gap-2 text-sm">
                  <div><p className="text-xs text-muted-foreground">Base</p><p className="font-semibold">${selectedClaim.base_charge.toFixed(2)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Mileage</p><p className="font-semibold">${selectedClaim.mileage_charge.toFixed(2)}</p></div>
                  <div><p className="text-xs text-muted-foreground">Total</p><p className="font-bold text-lg">${selectedClaim.total_charge.toFixed(2)}</p></div>
                </div>
                {Number((selectedClaim as any).expected_revenue) > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Expected payment: <span className="font-medium text-foreground">{fmtMoney(Number((selectedClaim as any).expected_revenue))}</span>
                    {" · "}{expectedRevenueBasisLabel((selectedClaim as any).expected_revenue_source)}
                  </p>
                )}
                {(selectedClaim.origin_type || selectedClaim.destination_type) && (
                  <p className="text-[10px] text-muted-foreground">
                    {selectedClaim.origin_type ?? "?"} → {selectedClaim.destination_type ?? "?"}
                  </p>
                )}
                {selectedClaim.hcpcs_codes?.length ? (
                  <div className="flex flex-wrap gap-1">
                    {selectedClaim.hcpcs_codes.map(c => (
                      <span key={c} className="rounded bg-primary/10 text-primary text-[10px] font-mono px-1.5 py-0.5">{c}</span>
                    ))}
                    {selectedClaim.hcpcs_modifiers?.map(m => (
                      <span key={m} className="rounded bg-[hsl(var(--status-yellow-bg))] text-[hsl(var(--status-yellow))] text-[10px] font-mono px-1.5 py-0.5">{m}</span>
                    ))}
                  </div>
                ) : null}
              </div>
            )}
            <div>
              <Label>Status</Label>
              <Select value={editForm.status} onValueChange={v => setEditForm({ ...editForm, status: v as ClaimStatus })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CLAIM_COLUMNS.map(c => (
                    <SelectItem key={c.status} value={c.status}>{c.label}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {(editForm.status === "paid") && (
              <div>
                <Label>Amount Paid<PCRTooltip text={ADMIN_TOOLTIPS.amount_paid} /></Label>
                <Input type="number" step="0.01" value={editForm.amount_paid}
                  onChange={e => setEditForm({ ...editForm, amount_paid: e.target.value })} />
              </div>
            )}
            {(editForm.status === "denied" || editForm.status === "needs_correction") && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>Denial Code<PCRTooltip text={ADMIN_TOOLTIPS.denial_code} /></Label>
                  <Input value={editForm.denial_code} onChange={e => setEditForm({ ...editForm, denial_code: e.target.value })} />
                </div>
                <div>
                  <Label>Denial Reason<PCRTooltip text={ADMIN_TOOLTIPS.denial_reason} /></Label>
                  <Input value={editForm.denial_reason} onChange={e => setEditForm({ ...editForm, denial_reason: e.target.value })} />
                </div>
              </div>
            )}
            <div>
              <Label>Notes</Label>
              <Textarea rows={2} value={editForm.notes} onChange={e => setEditForm({ ...editForm, notes: e.target.value })} />
            </div>
            {selectedClaim && (selectedClaim as any).patient_hospice_enrolled && (
              <div
                id="hospice"
                className="rounded-md border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-3 space-y-2"
              >
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-900 dark:text-amber-200">
                  Hospice-Enrolled Patient
                </p>
                <p className="text-[11px] text-amber-900/80 dark:text-amber-200/80">
                  Terminal-illness transport bills to hospice, not Medicare Part B. Confirm only when this trip is unrelated to the terminal illness.
                </p>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input
                    type="checkbox"
                    checked={!!editForm.hospice_unrelated_to_terminal}
                    onChange={(e) => setEditForm({ ...editForm, hospice_unrelated_to_terminal: e.target.checked })}
                  />
                  <span>This transport is unrelated to the terminal illness</span>
                </label>
              </div>
            )}
            {selectedClaim && <ClaimAdjustmentHistory tripId={selectedClaim.trip_id} claimRecordId={selectedClaim.id} />}
            {selectedClaim && (
              <SecondaryClaimPanel
                claimId={selectedClaim.id}
                tripId={selectedClaim.trip_id}
                patientId={selectedClaim.patient_id}
                status={selectedClaim.status}
                amountPaid={selectedClaim.amount_paid}
                patientResponsibilityAmount={selectedClaim.patient_responsibility_amount ?? null}
                totalCharge={selectedClaim.total_charge}
                secondaryClaimGenerated={selectedClaim.secondary_claim_generated ?? false}
                runDate={selectedClaim.run_date}
                hcpcsCodes={selectedClaim.hcpcs_codes}
                hcpcsModifiers={selectedClaim.hcpcs_modifiers}
                originType={selectedClaim.origin_type}
                destinationType={selectedClaim.destination_type}
                icd10Codes={selectedClaim.icd10_codes ?? null}
                secondaryPayer={selectedClaim.patient_secondary_payer ?? null}
                secondaryMemberId={selectedClaim.patient_secondary_member_id ?? null}
                secondaryPayerId={selectedClaim.patient_secondary_payer_id ?? null}
                onGenerated={fetchData}
              />
            )}
            {selectedClaim && <TripStatusTimeline tripId={selectedClaim.trip_id} label="Trip Status Timeline" />}
            <div className="flex flex-col gap-2">
              <Button className="w-full" onClick={saveClaim} disabled={savingClaim}>
                {savingClaim ? "Saving…" : "Save Claim"}
              </Button>
              {selectedClaim && selectedClaim.status === "ready_to_bill" && (
                <ConfirmActionDialog
                  trigger={
                    <Button className="w-full gap-2" variant="default" disabled={oaSending}>
                      {oaSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                      {oaSending ? "Submitting…" : "Submit to Office Ally"}
                    </Button>
                  }
                  title={submissionIsTest ? "Release to Office Ally TEST (OATEST)?" : "Release this claim to the payer?"}
                  description={
                    submissionIsTest
                      ? "This sandbox company always submits with the OATEST envelope. Office Ally validates the file format only — no payer sees it, nothing is billed."
                      : "This claim goes out live to Office Ally and on to the payer. Once released it cannot be unsent; you'll wait for the payer's remittance response (days to weeks)."
                  }
                  summary={
                    <div className="rounded-md border bg-muted/30 p-3 space-y-1">
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Patient</span>
                        <span className="font-medium">{selectedClaim.patient_name ?? "—"}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Total billed</span>
                        <span className="font-mono font-medium">{fmtMoney(selectedClaim.total_charge ?? 0)}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-muted-foreground">Destination</span>
                        <span className="font-medium">
                          {submissionIsTest ? "Office Ally TEST (OATEST)" : "Office Ally — LIVE"}
                        </span>
                      </div>
                    </div>
                  }
                  confirmWord="SUBMIT"
                  destructive={false}
                  onConfirm={async () => {
                    if (!activeCompanyId || !selectedClaim) return;
                    setOaSending(true);
                    try {
                      const result = await queueClaimsForSubmission([selectedClaim.id], activeCompanyId);
                      if (!result.ok) {
                        if (result.setupErrors.length) {
                          toast.error(`Submission blocked, ${result.setupErrors[0]}`, { duration: 8000 });
                        } else if (result.blocked.length) {
                          toast.error(result.blocked[0].issues[0]?.message ?? "Claim blocked by validation", { duration: 8000 });
                        } else {
                          toast.error(result.error ?? "Failed to queue claim");
                        }
                      } else {
                        toast.success(
                          `Claim queued for upload (${result.filename}) — the clearinghouse worker uploads it within a few minutes.`,
                          { duration: 8000 },
                        );
                        setSelectedClaim(null);
                        fetchData();
                      }
                    } catch (err: any) {
                      toast.error(err.message || "Failed to submit claim");
                    }
                    setOaSending(false);
                  }}
                />
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Rate edit dialog */}
      <Dialog open={!!editingRate || addingRate} onOpenChange={o => { if (!o) { setEditingRate(null); setAddingRate(false); setRateErrors({ base_rate: "", mileage_rate: "" }); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editingRate ? "Edit Rate" : "Add Rate"}</DialogTitle>
            <DialogDescription>Set rates per payer type. Used to auto-calculate charges.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div>
              <Label>Payer Type</Label>
              <Select value={rateForm.payer_type} onValueChange={v => setRateForm({ ...rateForm, payer_type: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PAYER_TYPES.map(p => <SelectItem key={p} value={p}>{payerLabel(p)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Base Rate ($)<PCRTooltip text={ADMIN_TOOLTIPS.base_rate} /></Label><Input type="number" step="0.01" aria-invalid={!!rateErrors.base_rate} className={rateErrors.base_rate ? "border-destructive focus-visible:ring-destructive" : undefined} value={rateForm.base_rate} onChange={e => { setRateForm({ ...rateForm, base_rate: e.target.value }); setRateErrors(errors => ({ ...errors, base_rate: "" })); }} />{rateErrors.base_rate && <p className="text-xs text-destructive mt-1">{rateErrors.base_rate}</p>}</div>
              <div><Label>$/Mile<PCRTooltip text={ADMIN_TOOLTIPS.mileage_rate} /></Label><Input type="number" step="0.0001" aria-invalid={!!rateErrors.mileage_rate} className={rateErrors.mileage_rate ? "border-destructive focus-visible:ring-destructive" : undefined} value={rateForm.mileage_rate} onChange={e => { setRateForm({ ...rateForm, mileage_rate: e.target.value }); setRateErrors(errors => ({ ...errors, mileage_rate: "" })); }} />{rateErrors.mileage_rate && <p className="text-xs text-destructive mt-1">{rateErrors.mileage_rate}</p>}</div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Wait $/Min<PCRTooltip text={ADMIN_TOOLTIPS.wait_rate} /></Label><Input type="number" step="0.0001" value={rateForm.wait_rate_per_min} onChange={e => setRateForm({ ...rateForm, wait_rate_per_min: e.target.value })} /></div>
              <div><Label>O₂ Fee ($)<PCRTooltip text={ADMIN_TOOLTIPS.oxygen_fee} /></Label><Input type="number" step="0.01" value={rateForm.oxygen_fee} onChange={e => setRateForm({ ...rateForm, oxygen_fee: e.target.value })} /></div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Extra Attendant ($)<PCRTooltip text={ADMIN_TOOLTIPS.extra_attendant} /></Label><Input type="number" step="0.01" value={rateForm.extra_attendant_fee} onChange={e => setRateForm({ ...rateForm, extra_attendant_fee: e.target.value })} /></div>
              <div><Label>Bariatric Fee ($)<PCRTooltip text={ADMIN_TOOLTIPS.bariatric_fee} /></Label><Input type="number" step="0.01" value={rateForm.bariatric_fee} onChange={e => setRateForm({ ...rateForm, bariatric_fee: e.target.value })} /></div>
            </div>
            <Button className="w-full" onClick={saveRate} disabled={savingRate}>
              {savingRate ? "Saving…" : "Save Rate"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Fix 19: Orphan secondary claim warning dialog */}
      <Dialog open={!!orphanWarning} onOpenChange={o => { if (!o) setOrphanWarning(null); }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-[hsl(var(--status-yellow))]" />
              Linked Secondary Claim
            </DialogTitle>
            <DialogDescription>
              This claim has a linked secondary claim. Changing the status to{" "}
              <span className="font-semibold text-foreground">{orphanWarning?.newStatus?.replace("_", " ")}</span>{" "}
              may leave the secondary claim without a valid reference. Do you want to continue?
            </DialogDescription>
          </DialogHeader>
          <p className="text-xs text-muted-foreground">
            If you proceed, the secondary claim will be moved to <strong>Needs Review</strong> status automatically.
          </p>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setOrphanWarning(null)}>Cancel</Button>
            <Button
              variant="destructive"
              onClick={async () => {
                setOrphanWarning(null);
                await executeClaimSave(true);
              }}
            >
              Continue
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Denial Recovery Engine */}
      {recoveryClaimId && (
        <DenialRecoveryEngine
          claim={{
            id: recoveryClaimId.id,
            trip_id: recoveryClaimId.trip_id,
            patient_name: recoveryClaimId.patient_name ?? "Unknown",
            denial_code: recoveryClaimId.denial_code,
            denial_reason: recoveryClaimId.denial_reason,
            run_date: recoveryClaimId.run_date,
            total_charge: recoveryClaimId.total_charge,
            payer_name: recoveryClaimId.payer_name,
            payer_type: recoveryClaimId.payer_type,
            member_id: recoveryClaimId.member_id,
            resubmission_count: (recoveryClaimId as any).resubmission_count ?? null,
            resubmitted_at: (recoveryClaimId as any).resubmitted_at ?? null,
            submitted_at: recoveryClaimId.submitted_at,
            company_id: (recoveryClaimId as any).company_id ?? null,
          }}
          open={!!recoveryClaimId}
          onOpenChange={open => { if (!open) setRecoveryClaimId(null); }}
          onComplete={() => { setRecoveryClaimId(null); fetchData(); }}
        />
      )}
      <ClaimTimelineDrawer />
      {pcsCheckTarget && (
        <PreSubmitChecklist
          tripId={pcsCheckTarget.tripId}
          patientId={pcsCheckTarget.patientId}
          open={!!pcsCheckTarget}
          onOpenChange={(open) => { if (!open) setPcsCheckTarget(null); }}
          onSubmit={() => { setPcsCheckTarget(null); fetchData(); }}
        />
      )}
    </AdminLayout>
  );
}
