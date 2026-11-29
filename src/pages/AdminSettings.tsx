import { useEffect, useState } from "react";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { DEFAULT_DWELL_MINUTES } from "@/lib/dwell-defaults";
import { NEMSIS_TARGETS, resolveNemsisTarget, type NemsisTargetId } from "@/lib/nemsis/ga/targets";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { toast } from "sonner";
import { Settings2, Phone, Mail } from "lucide-react";
import { OnboardingChecklist } from "@/components/onboarding/OnboardingChecklist";
import { TrialBanner } from "@/components/onboarding/TrialBanner";
import { SubscriptionPanel } from "@/components/billing/SubscriptionPanel";
import { GaFacilityDirectorySettings } from "@/components/nemsis/GaFacilityDirectorySettings";

export default function AdminSettings() {
  const { role, isSystemCreator } = useAuth();
  const isOwner = role === "owner" || role === "creator";
  const isAdmin = isOwner || role === "manager";
  const [dwellDefaults, setDwellDefaults] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(DEFAULT_DWELL_MINUTES).map(([k, v]) => [k, v == null ? "" : String(v)])));
  const [dwellError, setDwellError] = useState<string | null>(null);
  const [settingsId, setSettingsId] = useState("");
  const [nemsisTarget, setNemsisTarget] = useState<NemsisTargetId>("nemsis-3.5.1");
  const [graceWindow, setGraceWindow] = useState("15");
  const [loadTime, setLoadTime] = useState("10");
  const [unloadTime, setUnloadTime] = useState("10");
  const [facilityDelay, setFacilityDelay] = useState("10");
  const [dialysisBuffer, setDialysisBuffer] = useState("15");
  const [dischargeBuffer, setDischargeBuffer] = useState("20");
  const [sessionTimeout, setSessionTimeout] = useState("30");
  const [sessionWarningEnabled, setSessionWarningEnabled] = useState(true);
  const [retentionYears, setRetentionYears] = useState("10");
  const [verifiedCallerId, setVerifiedCallerId] = useState("");
  const [enforceRunGap, setEnforceRunGap] = useState(false);
  const [trackingCurfewEnabled, setTrackingCurfewEnabled] = useState(true);
  const [trackingCurfewTime, setTrackingCurfewTime] = useState("21:00");
  const [saving, setSaving] = useState(false);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-test-email", {
        body: {},
      });
      if (error) {
        toast.error("Test email failed", { description: error.message });
        return;
      }
      if (!data?.ok) {
        toast.error("Test email failed", { description: data?.error ?? "Unknown error" });
        return;
      }
      toast.success("Test email sent", {
        description: `Sent to ${data.sent_to} from "${data.from_label}". Check your inbox (and spam).`,
      });
    } catch (e: any) {
      toast.error("Test email failed", { description: e?.message ?? "Unknown error" });
    } finally {
      setSendingTestEmail(false);
    }
  };

  useEffect(() => {
    void (async () => {
    const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const { data } = await supabase.from("company_settings").select("*").eq("company_id", companyId).maybeSingle();
      if (data) {
        setSettingsId(data.id);
        setNemsisTarget(resolveNemsisTarget(data.nemsis_export_target).id);
        const map = data.default_dwell_minutes as Record<string, number | null>;
        setDwellDefaults(Object.fromEntries(Object.entries({ ...DEFAULT_DWELL_MINUTES, ...map }).map(([k, v]) => [k, v == null ? "" : String(v)])));
        setGraceWindow(String((data as any).grace_window_minutes ?? 15));
        setLoadTime(String((data as any).load_time_minutes ?? 10));
        setUnloadTime(String((data as any).unload_time_minutes ?? 10));
        setFacilityDelay(String((data as any).facility_delay_minutes ?? 10));
        setDialysisBuffer(String((data as any).dialysis_b_leg_buffer_minutes ?? 15));
        setDischargeBuffer(String((data as any).discharge_buffer_minutes ?? 20));
        setSessionTimeout(String((data as any).session_timeout_minutes ?? 30));
        setSessionWarningEnabled((data as any).session_warning_enabled ?? true);
        setRetentionYears(String((data as any).retention_policy_years ?? 10));
        setVerifiedCallerId(String((data as any).verified_caller_id ?? ""));
        setEnforceRunGap(Boolean((data as any).enforce_run_gap_minutes ?? false));
        setTrackingCurfewEnabled((data as any).tracking_curfew_enabled ?? true);
        setTrackingCurfewTime(String((data as any).tracking_curfew_time ?? "21:00").slice(0, 5));
      }
    })();

  }, []);

  const save = async () => {
    if (Object.values(dwellDefaults).some(v => v !== "" && (!Number.isSafeInteger(Number(v)) || Number(v) < 0))) { setDwellError("Dwell minutes must be a non-negative whole number, or blank."); return; }
    setSaving(true);
    const payload: Record<string, unknown> = {
      nemsis_export_target: nemsisTarget,
      default_dwell_minutes: Object.fromEntries(Object.entries(dwellDefaults).map(([k, v]) => [k, v === "" ? null : Number(v)])),
      grace_window_minutes: parseInt(graceWindow),
      load_time_minutes: parseInt(loadTime),
      unload_time_minutes: parseInt(unloadTime),
      facility_delay_minutes: parseInt(facilityDelay),
      dialysis_b_leg_buffer_minutes: parseInt(dialysisBuffer),
      discharge_buffer_minutes: parseInt(dischargeBuffer),
      session_timeout_minutes: parseInt(sessionTimeout),
      session_warning_enabled: sessionWarningEnabled,
      verified_caller_id: verifiedCallerId.trim() || null,
      enforce_run_gap_minutes: enforceRunGap,
      tracking_curfew_enabled: trackingCurfewEnabled,
      tracking_curfew_time: `${trackingCurfewTime}:00`,
    };
    // Retention policy is owner-narrow (legal/compliance commitment).
    if (isOwner) payload.retention_policy_years = parseInt(retentionYears);
    const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
    const { error } = await supabase.from("company_settings").update(payload as any).eq("id", settingsId).eq("company_id", companyId);
    if (error) toast.error("Settings could not be saved");
    else toast.success("Settings saved");
    setSaving(false);
  };

  return (
    <AdminLayout>
      <div className="space-y-6">
        <TrialBanner />
        <OnboardingChecklist />

        <Tabs defaultValue="company" className="space-y-4">
          <TabsList>
            <TabsTrigger value="company" className="gap-1.5">
              <Settings2 className="h-3.5 w-3.5" /> Company
            </TabsTrigger>
            {isOwner && (
              <TabsTrigger value="subscription" className="gap-1.5">
                Subscription
              </TabsTrigger>
            )}
          </TabsList>

          <TabsContent value="company">
            <div className="max-w-lg space-y-8">
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">Company Settings</h3>
           <p className="text-sm text-muted-foreground">Manage operational parameters.</p>
          </div>
        </section>

        {/* Email Diagnostics */}
        {isAdmin && <section className="space-y-3"><h3 className="text-lg font-semibold text-foreground">NEMSIS Export</h3><Label htmlFor="nemsis-target">Company export target</Label><Select value={nemsisTarget} onValueChange={v => setNemsisTarget(resolveNemsisTarget(v).id)} disabled={!settingsId || saving}><SelectTrigger id="nemsis-target"><SelectValue /></SelectTrigger><SelectContent>{Object.values(NEMSIS_TARGETS).map(target => <SelectItem key={target.id} value={target.id}>{target.label}</SelectItem>)}</SelectContent></Select>{nemsisTarget === 'ga-3.5.0' && <GaFacilityDirectorySettings />}</section>}
        {isAdmin && (
          <section className="space-y-3 rounded-lg border border-border p-4 bg-muted/20">
            <div className="flex items-start gap-2">
              <Mail className="h-4 w-4 mt-0.5 text-muted-foreground" />
              <div className="flex-1">
                <h3 className="text-sm font-semibold text-foreground">Email Diagnostics</h3>
                <p className="text-xs text-muted-foreground mt-1">
                  Send a test email to your own address to verify deliverability and preview the
                  sender name your crews and patients will see.
                </p>
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={handleSendTestEmail}
              disabled={sendingTestEmail}
            >
              {sendingTestEmail ? "Sending…" : "Send test email to me"}
            </Button>
          </section>
        )}

        {/* Grace Window */}
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">On-Time Settings</h3>
            <p className="text-sm text-muted-foreground">Grace window for pickup arrivals and feasibility checks.</p>
          </div>
          <div>
            <Label>Late Threshold (Grace Window)</Label>
            <Select value={graceWindow} onValueChange={setGraceWindow}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="15">15 minutes</SelectItem>
                <SelectItem value="30">30 minutes</SelectItem>
                <SelectItem value="45">45 minutes</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center justify-between rounded-lg border bg-card p-4">
            <div className="pr-4">
              <p className="text-sm font-medium text-foreground">Enforce 45-min gap between runs</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                When on, the scheduler flags runs assigned to the same truck less than 45 minutes apart. When off, the On-Time tracker is your only signal for tight scheduling. Off by default.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{enforceRunGap ? "ON" : "OFF"}</span>
              <Checkbox
                id="enforceRunGap"
                checked={enforceRunGap}
                onCheckedChange={(v) => setEnforceRunGap(v === true)}
              />
            </div>
          </div>
        </section>

        <section className="space-y-3">
          <h3 className="text-lg font-semibold text-foreground">Default facility dwell (minutes)</h3>
          <div className="grid grid-cols-2 gap-3">
            {Object.keys(DEFAULT_DWELL_MINUTES).map(type => <div key={type}>
              <Label htmlFor={`dwell-${type}`}>{type.replace(/_/g, " ")}</Label>
              <Input id={`dwell-${type}`} type="number" min={0} step={1} disabled={!isAdmin} value={dwellDefaults[type] ?? ""} placeholder="No return wait" aria-invalid={!!dwellError} className={dwellError ? "border-destructive focus-visible:ring-destructive" : ""} onChange={e => { setDwellError(null); setDwellDefaults(d => ({ ...d, [type]: e.target.value })); }} />
            </div>)}
          </div>
          {dwellError && <p className="text-xs text-destructive">{dwellError}</p>}
        </section>
        {/* Service Time Defaults */}
        {/* Fleet Tracking */}
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">Fleet Tracking</h3>
            <p className="text-sm text-muted-foreground">
              Crew locations are only tracked while a crew member is assigned to a truck scheduled for that day, signed into the crew workspace, with location permission granted.
            </p>
          </div>
          <div className="flex items-center justify-between rounded-lg border bg-card p-4">
            <div className="pr-4">
              <p className="text-sm font-medium text-foreground">Nightly tracking cutoff</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {trackingCurfewEnabled
                  ? `Location tracking hard-stops at ${trackingCurfewTime} each night.`
                  : "Tracking continues around the clock (still only for crews assigned to a scheduled truck)."}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{trackingCurfewEnabled ? "ON" : "OFF"}</span>
              <Checkbox
                id="trackingCurfew"
                checked={trackingCurfewEnabled}
                onCheckedChange={(v) => setTrackingCurfewEnabled(v === true)}
              />
            </div>
          </div>
          {trackingCurfewEnabled && (
            <div>
              <Label>Cutoff time</Label>
              <Input
                type="time"
                value={trackingCurfewTime}
                onChange={(e) => setTrackingCurfewTime(e.target.value)}
                className="max-w-[160px]"
              />
            </div>
          )}
        </section>

        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">Service Time Defaults</h3>
            <p className="text-sm text-muted-foreground">Default times used in schedule feasibility calculations.</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label>Load Time (min)</Label>
              <Input type="number" value={loadTime} onChange={(e) => setLoadTime(e.target.value)} />
            </div>
            <div>
              <Label>Unload Time (min)</Label>
              <Input type="number" value={unloadTime} onChange={(e) => setUnloadTime(e.target.value)} />
            </div>
            <div>
              <Label>Facility Delay Buffer (min)</Label>
              <Input type="number" value={facilityDelay} onChange={(e) => setFacilityDelay(e.target.value)} />
            </div>
            <div>
              <Label>Dialysis B-Leg Buffer (min)</Label>
              <Input type="number" value={dialysisBuffer} onChange={(e) => setDialysisBuffer(e.target.value)} />
            </div>
            <div>
              <Label>Discharge Buffer (min)</Label>
              <Input type="number" value={dischargeBuffer} onChange={(e) => setDischargeBuffer(e.target.value)} />
            </div>
          </div>
        </section>

        {/* Session Security */}
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">Session Security</h3>
            <p className="text-sm text-muted-foreground">HIPAA-compliant session timeout for all users.</p>
          </div>
          <div className="flex items-center justify-between rounded-lg border bg-card p-4">
            <div>
              <p className="text-sm font-medium text-foreground">Session Timeout</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                {sessionWarningEnabled
                  ? "Auto-logout after 30 minutes of inactivity with a 5-minute warning"
                  : "Disabled, users stay logged in until they sign out manually (not recommended)"}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{sessionWarningEnabled ? "ON" : "OFF"}</span>
              <Checkbox
                id="sessionToggle"
                checked={sessionWarningEnabled}
                onCheckedChange={(v) => {
                  const enabled = v === true;
                  setSessionWarningEnabled(enabled);
                  setSessionTimeout(enabled ? "30" : "0");
                }}
              />
            </div>
          </div>
          {!sessionWarningEnabled && (
            <p className="text-xs text-destructive font-medium">⚠️ Disabling session timeout may violate HIPAA compliance requirements.</p>
          )}
        </section>

        {/* Data Retention Policy */}
        {isOwner && (
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">Data Retention Policy</h3>
            <p className="text-sm text-muted-foreground">PodDispatch retains records for 10 years, meeting or exceeding applicable Medicare and state retention requirements.</p>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-sm font-medium text-foreground">Retention Period</p>
                <p className="text-xs text-muted-foreground mt-0.5">
                  Trip records, PCR data, and billing documents are retained for {retentionYears} year{retentionYears !== "1" ? "s" : ""}.
                </p>
              </div>
              <div
                className="inline-flex h-9 items-center rounded-md border bg-muted/40 px-3 text-sm font-medium text-foreground"
                title="Retention is fixed at 10 years to meet HIPAA and Medicare audit requirements."
              >
                10 years
              </div>
            </div>
            <p className="text-[10px] text-muted-foreground mt-2 border-t pt-2">
              ℹ️ No records are automatically deleted. This setting documents your company's retention commitment for audit compliance.
            </p>
          </div>
        </section>
        )}

        {/* Limits info — operational caps are platform-level config, hidden
            from customer admins and shown only to the system creator. */}
        {isSystemCreator && (
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground">System Limits</h3>
            <p className="text-sm text-muted-foreground">Operational caps for this deployment.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg border bg-card p-3">
              <p className="text-muted-foreground">Max Admins</p>
              <p className="text-lg font-bold text-foreground">4</p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="text-muted-foreground">Max Crews</p>
              <p className="text-lg font-bold text-foreground">30</p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="text-muted-foreground">Max Trucks</p>
              <p className="text-lg font-bold text-foreground">30</p>
            </div>
            <div className="rounded-lg border bg-card p-3">
              <p className="text-muted-foreground">Runs per Truck</p>
              <p className="text-lg font-bold text-foreground">10</p>
            </div>
            <div className="rounded-lg border bg-card p-3 col-span-2">
              <p className="text-muted-foreground text-xs">Overload threshold (snapshot warning)</p>
              <p className="text-lg font-bold text-foreground">8 <span className="text-sm font-normal text-muted-foreground">runs/truck</span></p>
              <p className="text-xs text-muted-foreground mt-0.5">Trucks with &gt;8 runs show as "Overloaded" in the Daily Ops Snapshot. Green = 6–8, Yellow = 3–5, Red = 0–2 or &gt;10.</p>
            </div>
          </div>
        </section>
        )}

        {/* Communications */}
        <section className="space-y-3">
          <div>
            <h3 className="text-lg font-semibold text-foreground flex items-center gap-2">
              <Phone className="h-4 w-4 text-primary" /> Communications
            </h3>
            <p className="text-sm text-muted-foreground">
              Outbound caller ID for automated patient and facility calls.
            </p>
          </div>
          <div>
            <Label>Verified Caller ID</Label>
            <Input
              type="tel"
              value={verifiedCallerId}
              onChange={(e) => setVerifiedCallerId(e.target.value)}
              placeholder="+15555550123"
            />
            <p className="text-[11px] text-muted-foreground mt-1">
              Enter the business phone number you've verified with our calling provider as an outgoing caller ID. Use E.164 format (e.g. +15555550123). If left blank, our default outbound number will be used.
            </p>
          </div>
        </section>

        <Button onClick={save} disabled={saving} className="w-full">
          {saving ? "Saving..." : "Save Settings"}
        </Button>
            </div>
          </TabsContent>

          {isOwner && (
            <TabsContent value="subscription">
              <div className="max-w-lg">
                <SubscriptionPanel />
              </div>
            </TabsContent>
          )}
        </Tabs>
      </div>
    </AdminLayout>
  );
}
