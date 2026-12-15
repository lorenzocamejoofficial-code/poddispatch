import { clinicalTransportType } from "@/lib/clinical-transport";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { RefreshCw, Trash2, Save, CheckCircle2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/hooks/use-toast";
import { generateNarrative } from "@/lib/pcr-narrative";
import { ICD10_DESCRIPTIONS } from "@/lib/icd10-codes";
import { cn } from "@/lib/utils";
import { PCRFieldDot } from "@/components/pcr/PCRFieldIndicator";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

interface Props {
  trip: any;
  truckName: string;
  updateField: (f: string, v: any) => Promise<void>;
  required?: boolean;
  /** Minimum length Submit enforces for this transport, or null when none. */
  minChars?: number | null;
}

export function NarrativeCard({ trip, truckName, updateField, required = true, minChars = null }: Props) {
  const patient = trip.patient;
  const age = patient?.dob
    ? Math.floor((Date.now() - new Date(patient.dob).getTime()) / (365.25 * 24 * 60 * 60 * 1000))
    : null;

  const narrativeFilled = !!trip.narrative && trip.narrative.trim().length > 0;
  const narrativeLen = (trip.narrative || "").trim().length;
  const meetsMinimum = narrativeFilled && (minChars == null || narrativeLen >= minChars);

  // Track the last "baseline" — either the most recently generated text
  // or the last text the biller explicitly marked as saved. Anything
  // that drifts from this baseline is considered an unsaved manual edit.
  const [baseline, setBaseline] = useState<string>(trip.narrative || "");
  const [manuallySaved, setManuallySaved] = useState<boolean>(false);
  const initialized = useRef(false);

  // Re-seed baseline only when narrative arrives from the server for the
  // first time (avoid resetting it on every keystroke / autosave).
  useEffect(() => {
    if (!initialized.current && trip.narrative) {
      setBaseline(trip.narrative);
      initialized.current = true;
    }
  }, [trip.narrative]);

  const current = trip.narrative || "";
  const isDirty = narrativeFilled && current !== baseline;

  const doGenerate = () => {
    // Resolve ICD-10 codes to descriptions for natural-prose mentions in the
    // diagnosis clause. We keep the lookup local to the picker's well-known
    // codes; unknown codes still surface in the narrative as bare codes so
    // billers can see them but won't anchor the prose sentence.
    const assessment = trip.assessment_json || {};
    const icd10Codes: string[] = Array.isArray(trip.icd10_codes) ? trip.icd10_codes : [];
    const text = generateNarrative({
      truckName,
      transportType: clinicalTransportType(trip, trip.trip_type || trip.pcr_type || "dialysis") || "dialysis",
      patientName: patient ? `${patient.first_name} ${patient.last_name}` : "Unknown",
      patientAge: age,
      patientSex: patient?.sex || "",
      pickupAddress: trip.pickup_location || "",
      destination: trip.destination_location || "",
      originType: trip.origin_type || null,
      destinationType: trip.destination_type || null,
      dispatchTime: trip.dispatch_time,
      atSceneTime: trip.at_scene_time,
      patientContactTime: trip.patient_contact_time,
      leftSceneTime: trip.left_scene_time,
      atDestinationTime: trip.arrived_dropoff_at,
      inServiceTime: trip.in_service_time,
      chiefComplaint: trip.chief_complaint,
      chiefComplaintOther: assessment.chief_complaint_other || null,
      primaryImpression: trip.primary_impression,
      primaryImpressionOther: assessment.primary_impression_other || null,
      medicalNecessityReason: trip.medical_necessity_reason,
      levelOfConsciousness: trip.level_of_consciousness,
      skinCondition: trip.skin_condition,
      vitals: trip.vitals_json || [],
      physicalExam: trip.physical_exam_json || {},
      equipment: trip.equipment_used_json || {},
      conditionOnArrival: trip.condition_on_arrival || {},
      transportCondition: trip.transport_condition,
      disposition: trip.disposition,
      mobility: patient?.mobility || null,
      bariatric: !!patient?.bariatric,
      stairChairRequired: !!patient?.stair_chair_required || !!trip.stair_chair_required,
      oxygenDuringTransport: !!trip.oxygen_during_transport || !!patient?.oxygen_required,
      oxygenLpm: (trip.equipment_used_json || {}).oxygen_flow_rate || patient?.oxygen_lpm || null,
      icd10: icd10Codes.map((c) => ({ code: c, description: ICD10_DESCRIPTIONS[c] || "" })),
      pcsOnFile: !!patient?.pcs_on_file,
      pcsSignedDate: patient?.pcs_signed_date || null,
      sendingFacility: trip.sending_facility_json || {},
      hospitalOutcome: trip.hospital_outcome_json || {},
      attendingMedicName: trip.attending_medic_name,
      wc_unsafe_positioning: !!trip.wc_unsafe_positioning,
      wc_sterile_dressing: !!trip.wc_sterile_dressing,
      wc_wound_vac_drainage: !!trip.wc_wound_vac_drainage,
      wc_dehiscence_risk: !!trip.wc_dehiscence_risk,
      wc_stretcher_required: !!trip.wc_stretcher_required,
    });
    updateField("narrative", text);
    setBaseline(text);
    setManuallySaved(false);
  };

  const saveEdit = async () => {
    // Narrative is already autosaved on each keystroke via updateField.
    // This button locks the current text in as the new baseline so the
    // "unsaved edit" indicator clears and Generate will warn before
    // overwriting it again.
    await updateField("narrative", current);
    setBaseline(current);
    setManuallySaved(true);
    toast({ title: "Narrative edit saved", description: "Your edited narrative is locked in. Generate will ask before overwriting." });
  };

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <p className="text-xs text-muted-foreground flex items-center">
          Auto-generated from your PCR entries. You can edit below.
          {required && <PCRFieldDot filled={meetsMinimum} className="ml-2" />}
          {minChars != null && (required || narrativeFilled) && (
            <span className={cn("ml-2 text-[10px] font-bold", meetsMinimum ? "text-emerald-600 dark:text-emerald-400" : "text-destructive")}>
              {narrativeLen}/{minChars} characters
            </span>
          )}
          {manuallySaved && !isDirty && (
            <span className="ml-2 inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3 w-3" /> Manually edited
            </span>
          )}
          {isDirty && (
            <span className="ml-2 text-[10px] font-medium text-amber-600 dark:text-amber-400">
              · Unsaved edit
            </span>
          )}
        </p>
        <div className="flex gap-1.5">
          {isDirty && (
            <Button
              size="sm"
              className="gap-1.5 text-xs"
              onClick={saveEdit}
            >
              <Save className="h-3.5 w-3.5" /> Save Edit
            </Button>
          )}
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" className="gap-1.5 text-xs" disabled={!trip.narrative}>
                <Trash2 className="h-3.5 w-3.5" /> Clear
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear Narrative</AlertDialogTitle>
                <AlertDialogDescription>Clear the narrative? This cannot be undone.</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={() => { updateField("narrative", ""); setBaseline(""); setManuallySaved(false); }} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                  Clear
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          {isDirty || manuallySaved ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button variant="outline" size="sm" className="gap-1.5 text-xs">
                  <RefreshCw className="h-3.5 w-3.5" /> Generate
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>Overwrite edited narrative?</AlertDialogTitle>
                  <AlertDialogDescription>
                    This narrative has been manually edited. Regenerating will replace your edits with a fresh auto-generated version. This cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction onClick={doGenerate} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                    Overwrite
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : (
            <Button variant="outline" size="sm" className="gap-1.5 text-xs" onClick={doGenerate}>
              <RefreshCw className="h-3.5 w-3.5" /> Generate
            </Button>
          )}
        </div>
      </div>
      <Textarea
        value={trip.narrative || ""}
        onChange={(e) => updateField("narrative", e.target.value)}
        rows={12}
        className={`text-sm leading-relaxed ${required ? (narrativeFilled ? "border-emerald-400" : "border-destructive/50") : ""}`}
        placeholder="Click Generate to auto-create narrative from your PCR data, or type your own."
      />
    </div>
  );
}
