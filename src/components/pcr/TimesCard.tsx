import { Button } from "@/components/ui/button";
import { Clock, Check, RotateCcw, AlertTriangle, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useState } from "react";
import { useEffect, useRef } from "react";
import { PCRTooltip } from "@/components/pcr/PCRTooltip";
import { PCRFieldDot } from "@/components/pcr/PCRFieldIndicator";
import { PCR_TOOLTIPS } from "@/lib/pcr-tooltips";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { toast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { buildTimestampForRunDate, buildTimestampFromRunDateAndTime } from "@/lib/pcr-time";

// Deduplicated unique fields in chronological order

// Deduplicated for validation (unique fields in order)
const UNIQUE_TIME_FIELDS = [
  "dispatch_time",
  "at_scene_time",
  "patient_contact_time",
  "left_scene_time",
  "arrived_dropoff_at",
  "in_service_time",
];

/** Returns set of field names that are out of chronological order */
export function getTimeSequenceWarnings(trip: any): Set<string> {
  const warnings = new Set<string>();
  for (let i = 1; i < UNIQUE_TIME_FIELDS.length; i++) {
    const prevField = UNIQUE_TIME_FIELDS[i - 1];
    const currField = UNIQUE_TIME_FIELDS[i];
    const prevVal = trip?.[prevField];
    const currVal = trip?.[currField];
    if (!prevVal || !currVal) continue;
    const prevTime = new Date(prevVal).getTime();
    const currTime = new Date(currVal).getTime();
    if (currTime < prevTime) {
      warnings.add(currField);
    }
  }
  return warnings;
}

interface TimesCardProps {
  trip: any;
  recordTime: (field: string, status?: string) => Promise<boolean | void>;
  updateField: (field: string, value: any) => Promise<void>;
  updateMultipleFields?: (fields: Record<string, any>) => Promise<void>;
  isReadOnly?: boolean;
  /** Columns whose on-screen value has not been stored (a save failed). */
  unsavedFields?: Set<string>;
}

function hasSavedVitals(trip: any): boolean {
  const vitals = trip.vitals_json;
  if (!Array.isArray(vitals) || vitals.length === 0) return false;
  return vitals.some((v: any) => !!v.timestamp && v.saved !== false);
}

function fmtTime(ts: string | null): string {
  if (!ts) return "";
  try {
    return new Date(ts).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", hour12: true });
  } catch { return ""; }
}

const TOOLTIP_MAP: Record<string, string> = {
  dispatch_time: "dispatch_time",
  at_scene_time: "at_scene_time",
  patient_contact_time: "patient_contact_time",
  left_scene_time: "left_scene_time",
  arrived_dropoff_at: "arrived_destination_time",
  in_service_time: "in_service_time",
};

const LOCATION_TYPE_OPTIONS = [
  "Residence",
  "SNF",
  "Assisted Living",
  "Hospital",
  "Dialysis Facility",
  "Outpatient Specialty",
  "Other",
];

// Billing-mirror fields: when crew taps these time fields, also write the billing-gate equivalents
const BILLING_MIRROR: Record<string, string> = {
  left_scene_time: "loaded_at",
  arrived_dropoff_at: "dropped_at",
};

export function TimesCard({ trip, recordTime, updateField, updateMultipleFields, isReadOnly = false, unsavedFields }: TimesCardProps) {
  const [editingField, setEditingField] = useState<string | null>(null);
  const [odometerWarning, setOdometerWarning] = useState<string | null>(null);
  const [manualMilesOverride, setManualMilesOverride] = useState(false);

  // Auto-fill Vehicle / Unit # from the assigned truck's name when blank so the
  // crew doesn't have to retype what dispatch already knows. Crew can still edit.
  const vehicleAutoFilledRef = useRef(false);
  useEffect(() => {
    if (isReadOnly) return;
    if (vehicleAutoFilledRef.current) return;
    const truckName = (trip as any)?.truck_name;
    if (!trip?.vehicle_id && truckName) {
      vehicleAutoFilledRef.current = true;
      updateField("vehicle_id", truckName);
    }
  }, [trip?.vehicle_id, (trip as any)?.truck_name, isReadOnly, updateField]);

  const sequenceWarnings = getTimeSequenceWarnings(trip);
  const handleClearTimes = async () => {
    const fields = [
      "dispatch_time", "at_scene_time", "patient_contact_time",
      "left_scene_time", "arrived_dropoff_at", "in_service_time",
      "loaded_at", "dropped_at",
    ];
    for (const f of fields) {
      await updateField(f, null);
    }
    await updateField("status", "scheduled");
    await updateField("pcr_status", "not_started");
    toast({ title: "Times cleared" });
  };

  const buttons = [
    { field: "dispatch_time", label: "Dispatched", status: undefined },
    { field: "dispatch_time", label: "En Route", status: "en_route", displayField: "dispatch_time", tooltipKey: "enroute_time" },
    { field: "at_scene_time", label: "At Scene", status: "arrived_pickup" },
    { field: "patient_contact_time", label: "Patient Contact", status: undefined },
    { field: "left_scene_time", label: "Left Scene", status: "loaded" },
    { field: "arrived_dropoff_at", label: "At Destination", status: "arrived_dropoff" },
    { field: "in_service_time", label: "In Service", status: "completed" },
  ];

  const handleTimeTap = async (field: string, status?: string) => {
    // Gate At Destination behind saved vitals
    if (field === "arrived_dropoff_at" && !hasSavedVitals(trip)) {
      toast({
        title: "Vitals required",
        description: "At least one complete vitals set must be saved before marking At Destination.",
        variant: "destructive",
      });
      return;
    }
    const saved = await recordTime(field, status);
    // The tap did not reach the server: nothing else may be written for it.
    if (saved === false) return;
    // Write billing-mirror field with the same timestamp
    const mirrorField = BILLING_MIRROR[field];
    if (mirrorField) {
      const now = buildTimestampForRunDate(trip.run_date);
      await updateField(mirrorField, now);
    }

    // Auto-stop hold timers when relevant times are tapped
    // Patient Wait stops on patient_contact_time or left_scene_time
    // Offload Wait stops on arrived_dropoff_at or in_service_time
    const HOLD_STOP_MAP: Record<string, string[]> = {
      patient_contact_time: ["wait_patient"],
      left_scene_time: ["wait_patient"],
      arrived_dropoff_at: ["wait_offload"],
      in_service_time: ["wait_offload"],
    };
    const holdTypesToStop = HOLD_STOP_MAP[field];
    if (holdTypesToStop && trip.id) {
      try {
        const { data: timers } = await supabase
          .from("hold_timers")
          .select("id")
          .eq("trip_id", trip.id)
          .eq("is_active", true)
          .in("hold_type", holdTypesToStop);
        if (timers && timers.length > 0) {
          const timerIds = timers.map(t => t.id);
          await supabase
            .from("hold_timers")
            .update({ is_active: false, resolved_at: new Date().toISOString() } as any)
            .in("id", timerIds);
          // Accumulate wait minutes (fire-and-forget)
          try {
            const { accumulateWaitMinutesBatch } = await import("@/lib/hold-timer-utils");
            await accumulateWaitMinutesBatch(timerIds);
          } catch (e) { console.error("Wait accumulation failed (non-blocking):", e); }
          // Also auto-dismiss related alerts
          await supabase
            .from("alerts")
            .update({ dismissed: true } as any)
            .eq("dismissed", false)
            .ilike("message", `%hold timer%${trip.id}%`);
        }
      } catch (e) {
        console.error("Failed to stop hold timer:", e);
      }
    }
  };

  const handleOdometerBlur = async (field: string, rawValue: string) => {
    const val = rawValue !== "" && rawValue !== null && rawValue !== undefined 
      ? parseFloat(rawValue) 
      : null;

    const sceneVal = field === "odometer_at_scene" ? val : (trip.odometer_at_scene ?? null);
    const destVal = field === "odometer_at_destination" ? val : (trip.odometer_at_destination ?? null);

    // Build a single update payload to avoid debounce cancellation
    const updates: Record<string, any> = { [field]: val };

    // 0 is a valid scene reading (trip counter reset) — only null/undefined means missing
    const scenePresent = sceneVal !== null && sceneVal !== undefined;
    const destPresent = destVal !== null && destVal !== undefined;

    if (scenePresent && destPresent && destVal! > sceneVal!) {
      updates.loaded_miles = parseFloat((destVal! - sceneVal!).toFixed(1));
      setOdometerWarning(null);
    } else if (scenePresent && destPresent && destVal! <= sceneVal!) {
      setOdometerWarning("Check odometer values, destination reading is less than or equal to scene reading.");
    } else {
      setOdometerWarning(null);
    }

    if (updateMultipleFields) {
      await updateMultipleFields(updates);
    } else {
      for (const [k, v] of Object.entries(updates)) {
        await updateField(k, v);
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-sm font-semibold text-foreground">Times</h4>
          {!isReadOnly && (
            <ConfirmActionDialog
              trigger={
                <Button variant="ghost" size="sm" className="h-7 px-2 text-xs text-muted-foreground gap-1">
                  <RotateCcw className="h-3 w-3" />
                  Clear Times
                </Button>
              }
              title="Clear all times?"
              description="Clear all recorded times? This cannot be undone."
              confirmWord="CONFIRM"
              onConfirm={handleClearTimes}
              destructive
            />
          )}
        </div>
        {buttons.map((btn, idx) => {
          const value = trip[btn.field];
          const recorded = !!value;
          const isEditing = editingField === `${btn.field}-${idx}`;
          const ttKey = (btn as any).tooltipKey || TOOLTIP_MAP[btn.field];
          const tooltipText = ttKey ? PCR_TOOLTIPS[ttKey] : undefined;
          const hasSequenceWarning = recorded && sequenceWarnings.has(btn.field);
          // The value on screen is not stored: never show it as recorded.
          const notSaved = !!unsavedFields?.has(btn.field);
          const needsVitals = btn.field === "arrived_dropoff_at" && !recorded && !isReadOnly && !hasSavedVitals(trip);

          return (
            <div key={`${btn.field}-${idx}`} className="space-y-1">
              <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
                <Button
                  variant={recorded ? "outline" : "default"}
                  className={cn(
                    "flex-1 min-w-0 h-14 text-base justify-start gap-3",
                    notSaved && "border-destructive bg-destructive/10 text-destructive",
                    recorded && !notSaved && !hasSequenceWarning && "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400",
                    hasSequenceWarning && !notSaved && "border-destructive/60 bg-destructive/5 text-destructive dark:border-destructive/40 dark:bg-destructive/10 dark:text-destructive"
                  )}
                  onClick={() => {
                    if (!recorded) handleTimeTap(btn.field, btn.status);
                  }}
                  disabled={recorded}
                >
                  {recorded ? (
                    hasSequenceWarning || notSaved ? <AlertTriangle className="h-5 w-5 shrink-0" /> : <Check className="h-5 w-5 shrink-0" />
                  ) : (
                    <Clock className="h-5 w-5 shrink-0" />
                  )}
                  <span className="flex-1 text-left flex items-center truncate">
                    {btn.label}
                    {tooltipText && <PCRTooltip text={tooltipText} />}
                  </span>
                  {recorded && <span className="text-sm font-mono shrink-0">{fmtTime(value)}</span>}
                </Button>
              {recorded && !isReadOnly && (
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-xs text-muted-foreground"
                      onClick={() => setEditingField(isEditing ? null : `${btn.field}-${idx}`)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-muted-foreground hover:text-destructive"
                      title="Clear this time"
                      onClick={async () => {
                        await updateField(btn.field, null);
                        const mirrorField = BILLING_MIRROR[btn.field];
                        if (mirrorField) await updateField(mirrorField, null);
                        toast({ title: `${btn.label} cleared` });
                      }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>
              {notSaved && (
                <p className="ml-1 text-xs font-semibold text-destructive" role="alert">
                  Not saved — this {recorded ? "time" : "change"} has not reached the server. Tap Retry at the top of this page.
                </p>
              )}
              {needsVitals && (
                <p className="ml-1 text-xs text-muted-foreground">
                  Needs one saved set of vitals first.
                </p>
              )}
              {isEditing && (
                <div className="ml-1">
                  <Input
                    type="time"
                    className="w-32 h-10"
                    defaultValue={value ? new Date(value).toTimeString().slice(0, 5) : ""}
                    onChange={(e) => {
                      if (e.target.value) {
                        const iso = buildTimestampFromRunDateAndTime(trip.run_date, e.target.value);
                        if (!iso) return;
                        const mirrorField = BILLING_MIRROR[btn.field];
                        if (mirrorField && updateMultipleFields) {
                          updateMultipleFields({ [btn.field]: iso, [mirrorField]: iso });
                        } else {
                          updateField(btn.field, iso);
                          if (mirrorField) updateField(mirrorField, iso);
                        }
                      }
                    }}
                    onBlur={() => setEditingField(null)}
                  />
                </div>
              )}
              {hasSequenceWarning && (
                <p className="text-[11px] text-destructive/80 ml-1 flex items-center gap-1">
                  <AlertTriangle className="h-3 w-3 shrink-0" />
                  This time is out of sequence — check the recorded time.
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Mileage & Vehicle Section */}
      <div className="border-t border-border pt-4">
        <h4 className="text-sm font-semibold text-foreground mb-3">Mileage & Vehicle</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0">
            <label className="text-sm font-medium text-muted-foreground mb-1 block flex items-center">
              Vehicle / Unit # <PCRTooltip text={PCR_TOOLTIPS.vehicle_id} />
            </label>
            <Input
              key={`vehicle-${trip.vehicle_id ?? (trip as any).truck_name ?? ""}`}
              defaultValue={trip.vehicle_id || (trip as any).truck_name || ""}
              placeholder="Unit #"
              className="h-11"
              onBlur={(e) => updateField("vehicle_id", e.target.value || null)}
            />
          </div>
          <div className="min-w-0">
            <label className="text-sm font-medium text-muted-foreground mb-1 block flex items-center">
              Odometer at Scene <PCRFieldDot filled={trip.odometer_at_scene != null} /> <PCRTooltip text={PCR_TOOLTIPS.odometer_at_scene} />
            </label>
            <Input
              type="number"
              step="0.1"
              defaultValue={trip.odometer_at_scene ?? ""}
              placeholder="0.0"
              aria-invalid={!!unsavedFields?.has("odometer_at_scene")}
              className={cn("h-11", unsavedFields?.has("odometer_at_scene") && "border-destructive focus-visible:ring-destructive")}
              onBlur={(e) => handleOdometerBlur("odometer_at_scene", e.target.value)}
            />
            {unsavedFields?.has("odometer_at_scene") && (
              <p className="mt-1 text-xs text-destructive" role="alert">Not saved — tap Retry at the top of this page.</p>
            )}
          </div>
          <div className="min-w-0">
            <label className="text-sm font-medium text-muted-foreground mb-1 block flex items-center">
              Odometer at Destination <PCRFieldDot filled={trip.odometer_at_destination != null} /> <PCRTooltip text={PCR_TOOLTIPS.odometer_at_destination} />
            </label>
            <Input
              type="number"
              step="0.1"
              defaultValue={trip.odometer_at_destination ?? ""}
              placeholder="0.0"
              aria-invalid={!!unsavedFields?.has("odometer_at_destination")}
              className={cn("h-11", unsavedFields?.has("odometer_at_destination") && "border-destructive focus-visible:ring-destructive")}
              onBlur={(e) => handleOdometerBlur("odometer_at_destination", e.target.value)}
            />
            {unsavedFields?.has("odometer_at_destination") && (
              <p className="mt-1 text-xs text-destructive" role="alert">Not saved — tap Retry at the top of this page.</p>
            )}
          </div>
          <div className="min-w-0">
            <label className="text-sm font-medium text-muted-foreground mb-1 block flex items-center">
              Odometer at In Service <PCRTooltip text={PCR_TOOLTIPS.odometer_in_service} />
            </label>
            <Input
              type="number"
              step="0.1"
              defaultValue={trip.odometer_in_service ?? ""}
              placeholder="0.0"
              className="h-11"
              onBlur={(e) => updateField("odometer_in_service", e.target.value ? parseFloat(e.target.value) : null)}
            />
          </div>
        </div>

        {/* Odometer warning */}
        {odometerWarning && (
          <p className="text-xs text-destructive mt-2">{odometerWarning}</p>
        )}

        {/* Loaded Miles (calculated) */}
        <div className="mt-3">
          <div className="flex items-center gap-2">
            <label className="text-sm font-medium text-muted-foreground flex items-center">
              Loaded Miles (calculated)
            </label>
            {!manualMilesOverride && (
              <button
                type="button"
                className="text-xs text-primary underline underline-offset-2"
                onClick={() => setManualMilesOverride(true)}
              >
                Override
              </button>
            )}
          </div>
          {manualMilesOverride ? (
            <div className="mt-1">
              <Input
                type="number"
                step="0.1"
                defaultValue={trip.loaded_miles ?? ""}
                placeholder="Enter miles"
                className="h-11 w-40"
                onBlur={(e) => {
                  updateField("loaded_miles", e.target.value ? parseFloat(e.target.value) : null);
                }}
              />
              <p className="text-xs text-muted-foreground mt-1 italic">Manually entered</p>
            </div>
          ) : (
            <p className="text-sm font-mono text-foreground mt-1">
              {trip.loaded_miles != null ? `${trip.loaded_miles} mi` : "—"}
            </p>
          )}
        </div>
      </div>

      {/* Origin & Destination Type */}
      <div className="border-t border-border pt-4">
        <h4 className="text-sm font-semibold text-foreground mb-3">Location Types</h4>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="min-w-0" data-focus="origin_type">
            <label className="text-sm font-medium text-muted-foreground mb-1 block">Origin Type</label>
            <Select
              value={trip.origin_type || ""}
              onValueChange={(v) => updateField("origin_type", v)}
            >
              <SelectTrigger className="h-11"><SelectValue placeholder="Select origin type" /></SelectTrigger>
              <SelectContent>
                {LOCATION_TYPE_OPTIONS.map((opt) => (
                  <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="min-w-0" data-focus="destination_type">
            <label className="text-sm font-medium text-muted-foreground mb-1 block">Destination Type</label>
            <Select
              value={trip.destination_type || ""}
              onValueChange={(v) => updateField("destination_type", v)}
            >
              <SelectTrigger className="h-11"><SelectValue placeholder="Select destination type" /></SelectTrigger>
              <SelectContent>
                {LOCATION_TYPE_OPTIONS.map((opt) => (
                  <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </div>
    </div>
  );
}
