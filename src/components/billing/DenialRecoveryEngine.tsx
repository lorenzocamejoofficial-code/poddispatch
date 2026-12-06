import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { DenialRoutingCard } from "@/components/billing/DenialRoutingCard";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { AlertTriangle, CheckCircle, Clock, Save, Send, Info } from "lucide-react";
import { toast } from "sonner";
import { getDenialTranslation, type DenialTranslation } from "@/lib/denial-code-translations";
import { logAuditEvent } from "@/lib/audit-logger";
import { TimelineTrigger } from "@/components/billing/ClaimTimelineDrawer";
import { fetchClaimBlockerSnapshot } from "@/lib/claim-blockers";
import type { ReadinessIssue } from "@/lib/claim-readiness";
import { Link } from "react-router-dom";
import { reconcileDenialChecklist, type DenialChecklistItem } from "@/lib/denial-checklist";
import { RefreshCw, ArrowRight } from "lucide-react";

/* ---------- denial-specific checklists ---------- */
interface ChecklistItem {
  id: string;
  label: string;
  /** Fields living in the in-dialog "Claim Field Corrections" editor. When all
   *  of them hold a value the step crosses itself off. */
  fields?: string[];
  /** Deep link into the page that actually fixes this step. */
  fixPath?: string;
  fixLabel?: string;
}

export interface ChecklistFixContext {
  tripId: string | null;
  patientId: string | null;
  claimId: string;
}

function getChecklistForDenial(
  code: string,
  translation: DenialTranslation | null,
  ctx: ChecklistFixContext,
): ChecklistItem[] {
  const pcr = (focus: string) =>
    ctx.tripId ? `/trips?tripId=${ctx.tripId}&focus=${focus}` : undefined;
  const patient = (focus: string) =>
    ctx.patientId ? `/patients?patientId=${ctx.patientId}&focus=${focus}` : `/patients?focus=${focus}`;

  switch (code) {
    case "CO-16":
      return [
        { id: "icd10", label: "Verify ICD-10 codes are present on the trip record", fields: ["icd10_codes"], fixPath: pcr("icd10"), fixLabel: "Open trip record" },
        { id: "member_id", label: "Verify member ID matches the insurance card", fields: ["member_id"], fixPath: patient("member_id"), fixLabel: "Open patient chart" },
        { id: "timestamps", label: "Verify all required timestamps are present (dispatch, scene, left scene, arrived, in service)", fields: ["dispatch_time", "at_scene_time", "left_scene_time", "arrived_dropoff_at", "in_service_time"], fixPath: pcr("times"), fixLabel: "Open trip record" },
        { id: "origin_dest", label: "Verify origin and destination types are set", fields: ["origin_type", "destination_type"], fixPath: pcr("origin_type"), fixLabel: "Open trip record" },
        { id: "med_necessity", label: "Verify medical necessity is documented", fixPath: pcr("narrative"), fixLabel: "Open trip record" },
      ];
    case "CO-4":
      return [
        { id: "transport_type", label: "Verify the transport type matches what was billed", fields: ["service_level"], fixPath: pcr("transport"), fixLabel: "Open trip record" },
        { id: "hcpcs", label: "Verify the HCPCS code is correct for the transport", fields: ["hcpcs_codes"], fixPath: `/billing?claimId=${ctx.claimId}&focus=hcpcs`, fixLabel: "Open claim" },
        { id: "pos", label: "Verify the place of service code is 41 for ambulance" },
      ];
    case "CO-5":
      return [
        { id: "origin_code", label: "Verify origin modifier matches the pickup location type", fields: ["origin_type"], fixPath: pcr("origin_type"), fixLabel: "Open trip record" },
        { id: "dest_code", label: "Verify destination modifier matches the dropoff location type", fields: ["destination_type"], fixPath: pcr("destination_type"), fixLabel: "Open trip record" },
        { id: "pos", label: "Verify the place of service code is 41 for ambulance" },
      ];
    case "CO-97":
      return [
        { id: "dup_check", label: "Check whether this claim was already paid under a different claim number", fixPath: "/billing?tab=claims", fixLabel: "Open claims board" },
        { id: "verify_dup", label: "Verify the claim is not a duplicate" },
      ];
    case "CO-29":
      return [
        { id: "orig_submit", label: "Verify the original submission date", fixPath: `/billing?claimId=${ctx.claimId}`, fixLabel: "Open claim" },
        { id: "exception", label: "Check whether a timely filing exception applies (COB delay, eligibility issue)" },
        { id: "doc_exception", label: "Document the exception reason" },
      ];
    case "PR-1":
      return [
        { id: "deductible", label: "Verify deductible amount with payer", fixPath: "/billing?tab=payer-directory", fixLabel: "Payer directory" },
        { id: "secondary", label: "Check whether patient has secondary insurance that covers deductible", fixPath: patient("secondary_payer"), fixLabel: "Open patient chart" },
        { id: "gen_secondary", label: "Generate secondary claim if applicable", fixPath: `/billing?claimId=${ctx.claimId}&focus=secondary`, fixLabel: "Open claim" },
      ];
    case "PR-2":
      return [
        { id: "coinsurance", label: "Verify coinsurance percentage with payer", fixPath: "/billing?tab=payer-directory", fixLabel: "Payer directory" },
        { id: "secondary", label: "Check whether patient has secondary insurance", fixPath: patient("secondary_payer"), fixLabel: "Open patient chart" },
        { id: "bill_patient", label: "Generate patient responsibility statement if no secondary" },
      ];
    case "PR-3":
      return [
        { id: "copay", label: "Verify copayment amount with payer", fixPath: "/billing?tab=payer-directory", fixLabel: "Payer directory" },
        { id: "secondary", label: "Check whether patient has secondary insurance", fixPath: patient("secondary_payer"), fixLabel: "Open patient chart" },
        { id: "bill_patient", label: "Generate patient responsibility statement if no secondary" },
      ];
    case "CO-15":
    case "CO-197":
      return [
        { id: "auth_number", label: "Obtain a valid prior authorization number", fixPath: patient("rsnat"), fixLabel: "Open patient chart" },
        { id: "verify_auth", label: "Verify authorization covers the date of service", fixPath: patient("rsnat"), fixLabel: "Open patient chart" },
        { id: "attach_auth", label: "Add authorization number to the claim record", fixPath: `/billing?claimId=${ctx.claimId}`, fixLabel: "Open claim" },
      ];
    case "CO-11":
      return [
        { id: "icd10_review", label: "Review ICD-10 codes against the transport type", fields: ["icd10_codes"], fixPath: pcr("icd10"), fixLabel: "Open trip record" },
        { id: "hcpcs_match", label: "Verify HCPCS code matches the diagnosis", fields: ["hcpcs_codes"], fixPath: `/billing?claimId=${ctx.claimId}&focus=hcpcs`, fixLabel: "Open claim" },
        { id: "update_codes", label: "Update codes if incorrect" },
      ];
    case "CO-50":
      return [
        { id: "med_nec", label: "Review medical necessity documentation", fixPath: pcr("narrative"), fixLabel: "Open trip record" },
        { id: "add_docs", label: "Add supporting clinical documentation", fixPath: pcr("narrative"), fixLabel: "Open trip record" },
        { id: "appeal_prep", label: "Prepare appeal letter with medical justification" },
      ];
    default: {
      // Generate generic steps from translation
      const items: ChecklistItem[] = [];
      if (translation?.action_required) {
        items.push({ id: "action", label: translation.action_required });
      }
      if (translation?.typical_resolution === "fix_and_resubmit") {
        items.push({ id: "review_data", label: "Review all claim data for accuracy", fixPath: pcr("overview"), fixLabel: "Open trip record" });
        items.push({ id: "fix_issue", label: "Correct the identified issue" });
      } else if (translation?.typical_resolution === "appeal") {
        items.push({ id: "gather_docs", label: "Gather supporting documentation for appeal", fixPath: pcr("narrative"), fixLabel: "Open trip record" });
        items.push({ id: "submit_appeal", label: "Submit appeal within required timeframe" });
      } else if (translation?.typical_resolution === "bill_patient") {
        items.push({ id: "check_secondary", label: "Check for secondary insurance coverage", fixPath: patient("secondary_payer"), fixLabel: "Open patient chart" });
        items.push({ id: "patient_stmt", label: "Generate patient responsibility statement" });
      } else if (translation?.typical_resolution === "bill_secondary") {
        items.push({ id: "bill_sec", label: "Submit claim to secondary payer", fixPath: `/billing?claimId=${ctx.claimId}&focus=secondary`, fixLabel: "Open claim" });
      } else {
        items.push({ id: "review", label: "Review the denial reason and determine next steps" });
      }
      return items;
    }
  }
}


/* ---------- editable field configs per denial ---------- */
const FIELDS_FOR_DENIAL: Record<string, string[]> = {
  "CO-16": ["icd10_codes", "member_id", "dispatch_time", "at_scene_time", "left_scene_time", "arrived_dropoff_at", "in_service_time"],
  "CO-4": ["hcpcs_codes", "service_level"],
  "CO-5": ["origin_type", "destination_type"],
  "CO-11": ["icd10_codes", "hcpcs_codes"],
  "CO-55": ["hcpcs_codes"],
  "CO-56": ["origin_type", "destination_type"],
};

/* ---------- timely filing ---------- */
function getTimelyFilingDeadline(runDate: string, filingDays: number = 365): Date {
  const d = new Date(runDate + "T00:00:00");
  d.setDate(d.getDate() + filingDays);
  return d;
}

function getDeadlineBadgeColor(daysRemaining: number): string {
  if (daysRemaining > 60) return "bg-[hsl(var(--status-green))]/10 text-[hsl(var(--status-green))] border-[hsl(var(--status-green))]/30";
  if (daysRemaining > 30) return "bg-[hsl(var(--status-yellow-bg))] text-[hsl(var(--status-yellow))] border-[hsl(var(--status-yellow))]/30";
  return "bg-destructive/10 text-destructive border-destructive/30";
}

/* ---------- component ---------- */

export interface DenialRecoveryClaimInput {
  id: string;
  trip_id: string;
  patient_name: string;
  denial_code: string | null;
  denial_reason: string | null;
  run_date: string;
  total_charge: number | null;
  payer_name: string | null;
  payer_type: string | null;
  member_id: string | null;
  resubmission_count: number | null;
  resubmitted_at: string | null;
  submitted_at: string | null;
  company_id: string | null;
}

interface DenialRecoveryEngineProps {
  claim: DenialRecoveryClaimInput;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onComplete: () => void;
  /** Optional: lets a "PCS" blocker open the in-page PCS panel instead of navigating. */
  onOpenPcsPanel?: (tripId: string | null, patientId: string | null) => void;
}

const LOCATION_TYPES = ["residence", "dialysis_facility", "hospital", "snf", "assisted_living", "doctors_office", "other"];

export function DenialRecoveryEngine({ claim, open, onOpenChange, onComplete, onOpenPcsPanel }: DenialRecoveryEngineProps) {
  const { user, activeCompanyId } = useAuth();
  const translation = claim.denial_code ? getDenialTranslation(claim.denial_code) : null;
  const carcChecklist = useMemo(
    () =>
      getChecklistForDenial(claim.denial_code ?? "", translation, {
        tripId: claim.trip_id ?? null,
        patientId: (claim as any).patient_id ?? null,
        claimId: claim.id,
      }),
    [claim.denial_code, translation, claim.trip_id, claim.id, (claim as any).patient_id],
  );

  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [correctionNotes, setCorrectionNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [tripData, setTripData] = useState<Record<string, any> | null>(null);
  const [editFields, setEditFields] = useState<Record<string, string>>({});
  const [resubHistory, setResubHistory] = useState<any[]>([]);
  const fieldRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const [flashField, setFlashField] = useState<string | null>(null);

  // Timely filing
  const deadline = getTimelyFilingDeadline(claim.run_date);
  const daysRemaining = Math.max(0, Math.floor((deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));

  // Load trip data for editable fields (re-runs when the biller returns from a fix page)
  const loadTrip = useCallback(async () => {
    if (!claim.trip_id) return;
    const { data } = await supabase
      .from("trip_records" as any)
      .select("*")
      .eq("id", claim.trip_id)
      .maybeSingle();
    if (!data) return;
    setTripData(data as any);
    const fields: Record<string, string> = {};
    const editableFields = FIELDS_FOR_DENIAL[claim.denial_code ?? ""] ?? [];
    for (const f of editableFields) {
      const val = (data as any)[f];
      fields[f] = Array.isArray(val) ? val.join(", ") : (val?.toString() ?? "");
    }
    setEditFields(fields);
  }, [claim.trip_id, claim.denial_code]);

  useEffect(() => {
    if (open) void loadTrip();
  }, [open, loadTrip]);


  // Load resubmission history
  useEffect(() => {
    if (!open) return;
    supabase
      .from("ar_followup_notes")
      .select("id, note_text, created_by_name, created_at")
      .eq("claim_id", claim.id)
      .order("created_at", { ascending: true })
      .then(({ data }) => {
        setResubHistory((data ?? []).filter((n: any) => n.note_text?.startsWith("[RESUBMIT]")));
      });
  }, [open, claim.id]);

  // Reset state when claim changes
  useEffect(() => {
    if (open) {
      setChecked({});
      setCorrectionNotes("");
    }
  }, [open, claim.id]);


  /* ---- Real detected field blockers (shared with the claim card) ----------
   * These are NOT the CARC guidance above. They come from the same
   * evaluateClaimReadiness rules that power the claim card's blocker list,
   * re-read live from the database, so a fix made in the patient chart /
   * trip / PCS panel clears here on return. Resubmission is gated on THESE,
   * never on the manual checklist. */
  const [blockers, setBlockers] = useState<ReadinessIssue[]>([]);
  const [blockersLoading, setBlockersLoading] = useState(false);
  const [blockerRefreshedAt, setBlockerRefreshedAt] = useState<number>(0);
  const [blockerReadFailed, setBlockerReadFailed] = useState(false);

  const refreshBlockers = useCallback(async () => {
    if (!claim.id) return;
    setBlockersLoading(true);
    const { blockers: found, ok } = await fetchClaimBlockerSnapshot(claim.id);
    if (ok) {
      // Only a verified read may change what we show — a failed read keeps the
      // previous list rather than rendering the green all-clear.
      setBlockers(found);
      setBlockerRefreshedAt(Date.now());
    }
    setBlockerReadFailed(!ok);
    setBlockersLoading(false);
  }, [claim.id]);


  // The actionable checklist: the claim's real blockers (same as the claim
  // card) plus CARC judgment steps. CARC field steps are dropped so filled-in
  // fields never show as work. Until a verified read exists, only judgment
  // steps show — never phantom field items.
  const checklist: DenialChecklistItem[] = useMemo(
    () =>
      reconcileDenialChecklist(carcChecklist, blockerRefreshedAt > 0 ? blockers : [], {
        tripId: claim.trip_id ?? null,
        patientId: (claim as any).patient_id ?? null,
        claimId: claim.id,
      }),
    [carcChecklist, blockers, blockerRefreshedAt, claim.trip_id, claim.id, (claim as any).patient_id],
  );
  const allChecked = checklist.length > 0 && checklist.every(c => !c.blocker && checked[c.id]);

  useEffect(() => {
    if (open) void refreshBlockers();
  }, [open, refreshBlockers]);

  // Re-validate when the biller comes back from a fix page / another tab.
  useEffect(() => {
    if (!open) return;
    const onFocus = () => { void refreshBlockers(); void loadTrip(); };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onFocus);
    };
  }, [open, refreshBlockers, loadTrip]);


  const getProfileName = async () => {
    if (!user) return "Unknown";
    const { data } = await supabase.from("profiles").select("full_name").eq("user_id", user.id).maybeSingle();
    return data?.full_name ?? user.email ?? "Unknown";
  };

  const saveFieldCorrections = async () => {
    if (!tripData || !claim.trip_id) return;
    const editableFields = FIELDS_FOR_DENIAL[claim.denial_code ?? ""] ?? [];
    if (editableFields.length === 0) return;

    const updates: Record<string, any> = { updated_at: new Date().toISOString() };
    const changes: Record<string, { old: any; new: any }> = {};

    for (const f of editableFields) {
      const oldVal = (tripData as any)[f];
      let newVal: any = editFields[f] ?? "";

      if (f.endsWith("_codes")) {
        newVal = newVal.split(",").map((s: string) => s.trim()).filter(Boolean);
      } else if (newVal === "") {
        newVal = null;
      }

      const oldStr = Array.isArray(oldVal) ? oldVal.join(", ") : (oldVal?.toString() ?? "");
      const newStr = Array.isArray(newVal) ? newVal.join(", ") : (newVal?.toString() ?? "");

      if (oldStr !== newStr) {
        changes[f] = { old: oldVal, new: newVal };
        updates[f] = newVal;
      }
    }

    if (Object.keys(changes).length > 0) {
      await supabase.from("trip_records" as any).update(updates).eq("id", claim.trip_id);

      // If the biller manually corrected HCPCS codes, mirror them onto the claim and
      // mark hcpcs_manually_set = true so the bulk Refresh Existing Claims action
      // never overwrites these edits.
      if ("hcpcs_codes" in changes) {
        await supabase.from("claim_records" as any)
          .update({
            hcpcs_codes: changes.hcpcs_codes.new,
            hcpcs_manually_set: true,
          } as any)
          .eq("id", claim.id);
      }

      // Log to billing_overrides like BillerPCROverridePanel
      await supabase.from("billing_overrides").insert({
        trip_id: claim.trip_id,
        company_id: claim.company_id,
        override_reason: `Denial recovery correction: ${correctionNotes || "Field update for resubmission"}`,
        overridden_by: user?.id,
        user_id: user?.id,
        reason: correctionNotes || "Denial recovery field correction",
        snapshot: { changes },
        previous_blockers_snapshot: { denial_code: claim.denial_code, changes },
      });

      await logAuditEvent({
        action: "edit",
        tableName: "trip_records",
        recordId: claim.trip_id,
        oldData: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.old])),
        newData: Object.fromEntries(Object.entries(changes).map(([k, v]) => [k, v.new])),
        notes: `Denial recovery correction for ${claim.denial_code}: ${correctionNotes}`,
      });
    }

    return Object.keys(changes).length;
  };

  const handleSaveProgress = async () => {
    setSaving(true);
    const name = await getProfileName();
    const checkedItems = checklist.filter(c => checked[c.id]).map(c => c.label);
    const noteText = `[PROGRESS] Denial recovery for ${claim.denial_code}. Checklist completed: ${checkedItems.length}/${checklist.length}. ${correctionNotes ? `Notes: ${correctionNotes}` : ""}`;

    await supabase.from("ar_followup_notes").insert({
      claim_id: claim.id,
      company_id: activeCompanyId,
      note_text: noteText,
      created_by: user?.id,
      created_by_name: name,
    });

    toast.success("Progress saved");
    setSaving(false);
  };

  const handleMarkReady = async () => {
    // Hard gate on the REAL detected blockers. Re-validate first so a fix made
    // seconds ago in another tab counts, and a stale clean read can't slip a
    // broken claim back out to the payer.
    setSaving(true);
    const { blockers: fresh, ok } = await fetchClaimBlockerSnapshot(claim.id);
    if (ok) {
      setBlockers(fresh);
      setBlockerRefreshedAt(Date.now());
    }
    setBlockerReadFailed(!ok);
    setSaving(false);
    if (!ok) {
      // Could not verify — refuse to promote. Nothing is written; the claim
      // stays denied.
      toast.error("Couldn't verify this claim's blockers — nothing was changed. Try again.");
      return;
    }
    if (fresh.length > 0) {
      toast.error(
        `${fresh.length} claim blocker${fresh.length === 1 ? "" : "s"} still open — fix ${fresh.length === 1 ? "it" : "them"} before resubmitting, or this claim will just be denied again.`,
      );
      return;
    }

    if (!correctionNotes.trim()) {
      toast.error("Correction notes are required before resubmission");
      return;
    }

    setSaving(true);

    // Save field corrections
    const changesCount = await saveFieldCorrections();

    // Update claim status — blocker gate already passed, so this claim is
    // genuinely submittable. Land it in ready_to_bill (not needs_correction)
    // so the existing submit path picks it up without a manual Refresh.
    await supabase.from("claim_records").update({
      status: "ready_to_bill",
      resubmission_count: (claim.resubmission_count ?? 0) + 1,
      resubmitted_at: new Date().toISOString(),
    } as any).eq("id", claim.id);

    // Log resubmission note
    const name = await getProfileName();
    const noteText = `[RESUBMIT] Denial ${claim.denial_code}, ${correctionNotes}${changesCount ? ` — ${changesCount} field(s) corrected` : ""}`;
    await supabase.from("ar_followup_notes").insert({
      claim_id: claim.id,
      company_id: activeCompanyId,
      note_text: noteText,
      created_by: user?.id,
      created_by_name: name,
    });

    // Auto-complete denial_unworked biller_tasks for this claim
    await supabase
      .from("biller_tasks")
      .update({
        status: "completed",
        completed_at: new Date().toISOString(),
        completed_by: user?.id,
        dismiss_reason: "Auto-completed when claim was marked for resubmission.",
      } as any)
      .eq("claim_id", claim.id)
      .eq("task_type", "denial_unworked")
      .in("status", ["pending", "in_progress"]);

    await logAuditEvent({
      action: "edit",
      tableName: "claim_records",
      recordId: claim.id,
      oldData: { status: "denied", resubmission_count: claim.resubmission_count },
      newData: { status: "ready_to_bill", resubmission_count: (claim.resubmission_count ?? 0) + 1 },
      notes: `Denial recovery resubmission: ${correctionNotes}`,
    });

    toast.success(
      "Claim is ready to resubmit — send it from the Ready to Bill tab.",
      {
        description: changesCount > 0
          ? `${changesCount} field${changesCount === 1 ? "" : "s"} corrected.`
          : undefined,
      },
    );
    setSaving(false);
    onOpenChange(false);
    onComplete();
  };

  const editableFields = FIELDS_FOR_DENIAL[claim.denial_code ?? ""] ?? [];
  const FIELD_LABELS: Record<string, string> = {
    icd10_codes: "ICD-10 Codes",
    hcpcs_codes: "HCPCS Codes",
    member_id: "Member ID",
    service_level: "Service Level",
    origin_type: "Origin Type",
    destination_type: "Destination Type",
    dispatch_time: "Dispatch Time",
    at_scene_time: "At Scene Time",
    left_scene_time: "Left Scene Time",
    arrived_dropoff_at: "Arrived at Destination",
    in_service_time: "In Service Time",
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-destructive" />
            Denial Recovery Engine
            <TimelineTrigger claimId={claim.id} variant="button" className="ml-auto" />
          </DialogTitle>
          <DialogDescription>
            Guided recovery workflow for denied claim
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-5 py-2">
          <Alert className="border-blue-300/50 bg-blue-50/60 dark:bg-blue-950/20 dark:border-blue-700/40">
            <Info className="h-4 w-4 text-blue-600 dark:text-blue-400" />
            <AlertDescription className="text-xs text-blue-900 dark:text-blue-200">
              This is the guided denial repair workflow. It checks what is actually missing on the claim right now, shows the payer-specific steps for this denial code, and lets you correct fields. When all blockers are cleared, click <strong>Mark Ready to Resubmit</strong> to send it back to the billing queue. To edit the claim status or notes manually, use the claim editor popup instead.
            </AlertDescription>
          </Alert>

          {/* Claim header */}
          <div className="rounded-md border bg-muted/30 p-3 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold">{claim.patient_name}</p>
              <Badge variant="outline" className={getDeadlineBadgeColor(daysRemaining)}>
                <Clock className="h-3 w-3 mr-1" />
                {daysRemaining} days to filing deadline
              </Badge>
            </div>
            <div className="grid grid-cols-3 gap-2 text-xs text-muted-foreground">
              <span>DOS: {claim.run_date}</span>
              <span>Payer: {claim.payer_name ?? "—"}</span>
              <span>Billed: ${(claim.total_charge ?? 0).toFixed(2)}</span>
            </div>
          </div>

          {/* Denial info */}
          <div className="rounded-md bg-destructive/5 border border-destructive/20 p-3 space-y-1.5">
            <p className="text-sm font-medium text-destructive">
              {claim.denial_code ?? "Unknown Denial"}
            </p>
            <p className="text-sm">
              {translation?.plain_english_explanation ?? claim.denial_reason ?? "No details available"}
            </p>
            {translation?.action_required && (
              <p className="text-xs text-muted-foreground">{translation.action_required}</p>
            )}
          </div>

          <DenialRoutingCard claimId={claim.id} denialCode={claim.denial_code} runDate={claim.run_date} />

          <Separator />

          {/* SECTION B — real detected field blockers (live, deep-linked) */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                Claim blockers detected on this record
              </h3>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-[11px] gap-1"
                onClick={() => void refreshBlockers()}
                disabled={blockersLoading}
              >
                <RefreshCw className={`h-3 w-3 ${blockersLoading ? "animate-spin" : ""}`} />
                Re-check
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              These are actual missing or invalid fields on this claim — the same checks the claim
              card runs. They clear on their own once the field is filled in; there is nothing to
              tick off. Resubmission stays locked until this list is empty.
            </p>

            {blockerReadFailed && (
              <p className="text-xs text-destructive">
                Couldn't verify this claim — check your connection and re-check before resubmitting.
              </p>
            )}

            {blockersLoading && blockers.length === 0 ? (
              <p className="text-xs text-muted-foreground">Checking claim…</p>
            ) : blockerReadFailed && blockers.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Blocker status unknown — re-check to verify this claim.
              </p>
            ) : blockers.length === 0 ? (
              <div className="rounded-md border border-[hsl(var(--status-green))]/30 bg-[hsl(var(--status-green))]/5 p-3 flex items-center gap-2">
                <CheckCircle className="h-4 w-4 text-[hsl(var(--status-green))] shrink-0" />
                <span className="text-sm font-medium text-[hsl(var(--status-green))]">
                  No field blockers — this claim is structurally clean to resubmit.
                </span>
              </div>
            ) : (
              <ul className="space-y-1.5">
                {blockers.map((iss, i) => (
                  <li
                    key={`${iss.field}-${i}`}
                    className="flex items-start gap-2 rounded-md border border-destructive/25 bg-destructive/5 p-2.5"
                  >
                    <AlertTriangle className="h-3.5 w-3.5 text-destructive shrink-0 mt-0.5" />
                    <span className="flex-1 min-w-0 text-xs">{iss.message}</span>
                    {iss.fixLabel === "Open PCS panel" && onOpenPcsPanel ? (
                      <button
                        type="button"
                        className="shrink-0 text-xs text-primary underline hover:no-underline"
                        onClick={() => {
                          onOpenPcsPanel(claim.trip_id, (claim as any).patient_id ?? null);
                          onOpenChange(false);
                        }}
                      >
                        Open PCS panel →
                      </button>
                    ) : iss.fixPath ? (
                      <Link
                        to={iss.fixPath}
                        onClick={() => onOpenChange(false)}
                        className="shrink-0 inline-flex items-center gap-1 text-xs text-primary underline hover:no-underline"
                      >
                        {iss.fixLabel ?? "Fix"}
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    ) : (
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        no direct fix link
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {blockerRefreshedAt > 0 && (
              <p className="text-[10px] text-muted-foreground">
                Last checked {new Date(blockerRefreshedAt).toLocaleTimeString()}
              </p>
            )}
          </div>

          <Separator />

          {/* SECTION A — CARC guidance / appeal path (manual judgment) */}
          <div className="space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <CheckCircle className="h-4 w-4" />
              Payer reason &amp; recovery steps
            </h3>
            <p className="text-xs text-muted-foreground">
              Steps for this claim: each field that is actually missing (the same list as the claim
              card) plus the payer-reason steps that need your judgment. Missing-field steps clear
              when the field is fixed and re-checked; tick the judgment steps yourself. Ticking does
              not unlock resubmission — the blocker list above does that.
            </p>
            <div className="space-y-2">
              {checklist.map(item => {
                const inEditor = item.blocker ? [] : (item.fields ?? []).filter(f => editableFields.includes(f));
                const autoDone =
                  inEditor.length > 0 && inEditor.every(f => (editFields[f] ?? "").trim() !== "");
                const done = !item.blocker && (autoDone || !!checked[item.id]);
                return (
                  <div
                    key={item.id}
                    className="flex items-start gap-3 rounded-md border p-3 hover:bg-muted/30 transition-colors"
                  >
                    <Checkbox
                      checked={done}
                      disabled={autoDone || item.blocker}
                      aria-label={item.blocker ? "Clears when the field is fixed and re-checked" : undefined}
                      onCheckedChange={v => setChecked(prev => ({ ...prev, [item.id]: !!v }))}
                      className="mt-0.5"
                    />
                    <span className={`flex-1 min-w-0 text-sm ${done ? "line-through text-muted-foreground" : ""}`}>
                      {item.label}
                      {autoDone && (
                        <span className="ml-2 text-[10px] uppercase tracking-wide text-[hsl(var(--status-green))]">
                          filled in
                        </span>
                      )}
                    </span>
                    {inEditor.length > 0 ? (
                      <button
                        type="button"
                        className="shrink-0 inline-flex items-center gap-1 text-xs text-primary underline hover:no-underline"
                        onClick={() => {
                          const target = inEditor[0];
                          fieldRefs.current[target]?.scrollIntoView({ behavior: "smooth", block: "center" });
                          (fieldRefs.current[target]?.querySelector("input") as HTMLInputElement | null)?.focus();
                          setFlashField(target);
                          window.setTimeout(() => setFlashField(null), 2000);
                        }}
                      >
                        Fix here
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    ) : item.blocker && item.fixLabel === "Open PCS panel" && onOpenPcsPanel ? (
                      <button
                        type="button"
                        className="shrink-0 inline-flex items-center gap-1 text-xs text-primary underline hover:no-underline"
                        onClick={() => {
                          onOpenPcsPanel(claim.trip_id, (claim as any).patient_id ?? null);
                          onOpenChange(false);
                        }}
                      >
                        Open PCS panel
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    ) : item.fixPath ? (
                      <Link
                        to={item.fixPath}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="shrink-0 inline-flex items-center gap-1 text-xs text-primary underline hover:no-underline"
                      >
                        {item.fixLabel ?? "Fix"}
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    ) : null}
                  </div>
                );
              })}
            </div>
            <p className="text-xs text-muted-foreground">
              {checklist.filter(item => {
                if (item.blocker) return false;
                const inEditor = (item.fields ?? []).filter(f => editableFields.includes(f));
                return (inEditor.length > 0 && inEditor.every(f => (editFields[f] ?? "").trim() !== "")) || !!checked[item.id];
              }).length}/{checklist.length} completed
            </p>

          </div>

          {/* Editable claim fields */}
          {editableFields.length > 0 && tripData && (
            <>
              <Separator />
              <div className="space-y-3">
                <h3 className="text-sm font-semibold">Claim Field Corrections</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {editableFields.map(field => (
                    <div
                      key={field}
                      ref={el => { fieldRefs.current[field] = el; }}
                      className={`rounded-md p-1 transition-colors ${flashField === field ? "ring-2 ring-primary bg-primary/5" : ""}`}
                    >
                      <Label className="text-xs">{FIELD_LABELS[field] ?? field}</Label>

                      {(field === "origin_type" || field === "destination_type") ? (
                        <Select
                          value={editFields[field] ?? ""}
                          onValueChange={v => setEditFields(prev => ({ ...prev, [field]: v }))}
                        >
                          <SelectTrigger className="h-8 text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {LOCATION_TYPES.map(t => (
                              <SelectItem key={t} value={t} className="capitalize text-xs">
                                {t.replace(/_/g, " ")}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      ) : (
                        <Input
                          value={editFields[field] ?? ""}
                          onChange={e => setEditFields(prev => ({ ...prev, [field]: e.target.value }))}
                          className="h-8 text-xs"
                        />
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          <Separator />

          {/* Correction Notes */}
          <div className="space-y-2">
            <Label className="text-sm font-semibold">Correction Notes (required for resubmission)</Label>
            <Textarea
              value={correctionNotes}
              onChange={e => setCorrectionNotes(e.target.value)}
              placeholder="Document what was changed and why..."
              className="min-h-[80px]"
            />
          </div>

          {/* Resubmission History */}
          {resubHistory.length > 0 && (
            <>
              <Separator />
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Resubmission History</h3>
                <div className="space-y-1.5">
                  {claim.submitted_at && (
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <div className="h-2 w-2 rounded-full bg-primary" />
                      Original submission: {new Date(claim.submitted_at).toLocaleDateString()}
                    </div>
                  )}
                  {resubHistory.map((n: any, i: number) => (
                    <div key={n.id} className="flex items-start gap-2 text-xs">
                      <div className="h-2 w-2 rounded-full bg-[hsl(var(--status-yellow))] mt-1.5 shrink-0" />
                      <div>
                        <span className="text-muted-foreground">
                          Resubmission #{i + 1} — {new Date(n.created_at).toLocaleDateString()}
                        </span>
                        <p className="text-foreground">{n.note_text.replace("[RESUBMIT] ", "")}</p>
                        <p className="text-muted-foreground">{n.created_by_name}</p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          {/* Action buttons */}
          <div className="flex gap-3 pt-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={saving}
              onClick={handleSaveProgress}
            >
              <Save className="h-3.5 w-3.5 mr-1.5" />
              Save Progress
            </Button>
            <Button
              className="flex-1"
              disabled={saving || blockers.length > 0 || !correctionNotes.trim()}
              onClick={handleMarkReady}
              title={
                blockers.length > 0
                  ? `${blockers.length} field blocker(s) must be fixed first`
                  : undefined
              }
            >
              <Send className="h-3.5 w-3.5 mr-1.5" />
              {blockers.length > 0
                ? `Blocked — ${blockers.length} to fix`
                : "Mark Ready to Resubmit"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Timely Filing Badge (reusable) ---------- */
export function TimelyFilingBadge({ runDate, payerType, companyId }: { runDate: string; payerType?: string | null; companyId?: string | null }) {
  const [filingDays, setFilingDays] = useState(365);
  const [payerLabel, setPayerLabel] = useState<string | null>(null);

  useEffect(() => {
    if (!payerType || !companyId) return;
    supabase
      .from("payer_directory")
      .select("payer_name, timely_filing_days")
      .eq("company_id", companyId)
      .eq("payer_type", payerType.toLowerCase())
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setFilingDays(data.timely_filing_days ?? 365);
          setPayerLabel(data.payer_name);
        }
      });
  }, [payerType, companyId]);

  const deadline = getTimelyFilingDeadline(runDate, filingDays);
  const daysRemaining = Math.max(0, Math.floor((deadline.getTime() - Date.now()) / (1000 * 60 * 60 * 24)));
  const tooltipText = payerLabel ? `${payerLabel}: ${filingDays} days from DOS` : `Default: ${filingDays} days from DOS`;

  return (
    <Badge variant="outline" className={`text-[10px] ${getDeadlineBadgeColor(daysRemaining)}`} title={tooltipText}>
      <Clock className="h-3 w-3 mr-1" />
      {daysRemaining}d to file
    </Badge>
  );
}

/* ---------- Resubmission History panel (reusable) ---------- */
export function ResubmissionHistory({ claimId, submittedAt }: { claimId: string; submittedAt: string | null }) {
  const [notes, setNotes] = useState<any[]>([]);

  useEffect(() => {
    supabase
      .from("ar_followup_notes")
      .select("id, note_text, created_by_name, created_at")
      .eq("claim_id", claimId)
      .order("created_at", { ascending: true })
      .then(({ data }) => {
        setNotes((data ?? []).filter((n: any) => n.note_text?.startsWith("[RESUBMIT]")));
      });
  }, [claimId]);

  if (notes.length === 0) return null;

  return (
    <div className="space-y-2">
      <h4 className="text-xs font-semibold text-muted-foreground">Resubmission History</h4>
      <div className="space-y-1.5">
        {submittedAt && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <div className="h-1.5 w-1.5 rounded-full bg-primary" />
            Original: {new Date(submittedAt).toLocaleDateString()}
          </div>
        )}
        {notes.map((n: any, i: number) => (
          <div key={n.id} className="flex items-start gap-2 text-xs">
            <div className="h-1.5 w-1.5 rounded-full bg-[hsl(var(--status-yellow))] mt-1.5 shrink-0" />
            <span className="text-muted-foreground">
              #{i + 1} {new Date(n.created_at).toLocaleDateString()} — {n.note_text.replace("[RESUBMIT] ", "").slice(0, 80)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
