import { useEffect, useState, useCallback, useMemo, useRef } from "react";
import { FleetMaintenanceSection } from "@/components/fleet/FleetMaintenanceSection";
import { AdminLayout } from "@/components/layout/AdminLayout";
import { getLocalToday } from "@/lib/local-date";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Plus, Truck, Pencil, Trash2, Check, X,
  ChevronLeft, ChevronRight, CalendarDays, Copy,
  WrenchIcon, AlertOctagon, Users, Power,
} from "lucide-react";
import { toast } from "sonner";
import { PCRTooltip } from "@/components/pcr/PCRTooltip";
import { InspectionConfigPanel } from "@/components/inspection/InspectionConfigPanel";
import { TruckInspectionHistory } from "@/components/inspection/TruckInspectionHistory";
import { ADMIN_TOOLTIPS } from "@/lib/admin-tooltips";
import { useSchedulingStore } from "@/hooks/useSchedulingStore";
import type { CertLevel } from "@/lib/cert-levels";
import { evaluateCrewComposition, deriveUnitCapability } from "@/lib/crew-composition";
import { MEMBER3_ROLES, MEMBER3_ROLE_LABELS, member3RoleLabel } from "@/lib/crew-roles";
import { findTruckDuplicate } from "@/lib/truck-duplicates";
import type { Tables } from "@/integrations/supabase/types";
import { availableCrewOptions } from "@/lib/assignment-pool";
import { crewExtensionRange } from "@/lib/crew-extension-range";
import { isSandboxCertBypass } from "@/lib/sandbox-cert-bypass";
import { useNemsisTarget } from "@/hooks/useNemsisTarget";
import { gaAssignmentFindings } from "@/lib/nemsis/ga/pcr";

type TruckRow = Tables<"trucks">;

interface ProfileOption {
  id: string;
  full_name: string;
  assignable: boolean;
  blockedReason?: string;
  cert_level?: CertLevel | null;
  /** Sandbox-only: assignable via the test-email cert bypass, not real certs. */
  sandboxBypass?: boolean;
}

interface CrewRecord {
  id: string;
  truck_id: string;
  member1_id: string | null;
  member2_id: string | null;
  member3_id: string | null;
  member1_name: string | null;
  member2_name: string | null;
  member3_name: string | null;
  active_date: string;
  driver_member_id?: string | null;
  member3_role?: string | null;
  crew_override_reason?: string | null;
}

interface AvailabilityRecord {
  id: string;
  truck_id: string;
  status: "down_maintenance" | "down_out_of_service";
  start_date: string;
  end_date: string;
  reason: string | null;
}

function getWeekDates(refDate: string): string[] {
  const d = new Date(refDate + "T12:00:00");
  const day = d.getDay();
  const sun = new Date(d);
  sun.setDate(d.getDate() - day);
  const dates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const curr = new Date(sun);
    curr.setDate(sun.getDate() + i);
    dates.push(curr.toISOString().split("T")[0]);
  }
  return dates;
}

const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function formatShortDate(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00");
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

function getWeekLabel(weekDates: string[]): string {
  const start = new Date(weekDates[0] + "T12:00:00");
  const end = new Date(weekDates[6] + "T12:00:00");
  const mo = start.toLocaleString("default", { month: "short" });
  const mo2 = end.toLocaleString("default", { month: "short" });
  if (mo === mo2) return `${mo} ${start.getDate()}–${end.getDate()}, ${start.getFullYear()}`;
  return `${mo} ${start.getDate()} – ${mo2} ${end.getDate()}, ${end.getFullYear()}`;
}

interface TruckDayCellProps {
  target: ReturnType<typeof useNemsisTarget>;
  truck: TruckRow;
  date: string;
  crew: CrewRecord | undefined;
  downRecord: AvailabilityRecord | undefined;
  profiles: ProfileOption[];
  crews: CrewRecord[];
  onAssign: (truckId: string, date: string, m1: string, m2: string, m3: string, m3Role: string | null, overrideReason: string | null) => Promise<void>;
  onEdit: (crewId: string, m1: string, m2: string, m3: string, m3Role: string | null, overrideReason: string | null) => Promise<void>;
  onClear: (crewId: string) => Promise<void>;
  onMarkDown: (truckId: string) => void;
  onRemoveDown: (availId: string) => Promise<void>;
}

function TruckDayCell({
  truck, date, crew, downRecord, profiles, crews,
  onAssign, onEdit, onClear, onMarkDown, onRemoveDown, target,
}: TruckDayCellProps) {
  const [editing, setEditing] = useState(false);
  const [m1, setM1] = useState(crew?.member1_id ?? "");
  const [m2, setM2] = useState(crew?.member2_id ?? "");
  const [m3, setM3] = useState(crew?.member3_id ?? "");
  const [m3Role, setM3Role] = useState(crew?.member3_role ?? "");
  const [overrideText, setOverrideText] = useState("");
  const [overrideReason, setOverrideReason] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setM1(crew?.member1_id ?? "");
    setM2(crew?.member2_id ?? "");
    setM3(crew?.member3_id ?? "");
    setM3Role(crew?.member3_role ?? "");
    setOverrideText("");
    setOverrideReason("");
  }, [crew]);

  const isDown = !!downRecord;

  // Validity is judged on the PRIMARY two seats only — the third member never
  // counts as the certified attendant, whatever their role.
  const primaryMembers = [m1, m2]
    .filter((id) => id && id !== "none")
    .map((id) => profiles.find((p) => p.id === id))
    .filter((p): p is ProfileOption => !!p)
    .map((p) => ({ id: p.id, full_name: p.full_name, cert_level: p.cert_level ?? null }));
  const composition = evaluateCrewComposition(primaryMembers);
  const unitCapability = deriveUnitCapability(
    composition.crewCapability,
    ((truck as any).service_level ?? "BLS") as "BLS" | "ALS",
  );
  const hasThird = !!m3 && m3 !== "none";
  const missingThirdRole = hasThird && !m3Role;
  const overrideOk = overrideText.trim().toUpperCase() === "OVERRIDE" && overrideReason.trim().length >= 5;
  const gaFlags = target.target === "ga-3.5.0" ? gaAssignmentFindings([m1,m2,m3].map(id => profiles.find(p => p.id === id))) : [];
  const canSave = (composition.valid || overrideOk) && !missingThirdRole && gaFlags.length === 0 && !target.loading && !target.error;

  const handleSave = async () => {
    if (missingThirdRole) {
      toast.error("Select a role for the third crew member.");
      return;
    }
    if (!canSave) {
      if (gaFlags.length) { toast.error(gaFlags.join(" ")); return; }
      if (target.loading || target.error) { toast.error("Company export target could not be checked. Try again."); return; }
      toast.error("This crew doesn't meet the minimum-staffing rule. Fix it or type OVERRIDE with a reason.");
      return;
    }
    setSaving(true);
    try {
      const role = hasThird ? m3Role : null;
      const ovr = composition.valid ? null : overrideReason.trim();
      if (crew) {
        await onEdit(crew.id, m1, m2, m3, role, ovr);
      } else {
        if (!m1 && !m2 && !m3) { toast.error("Select at least one crew member"); return; }
        await onAssign(truck.id, date, m1, m2, m3, role, ovr);
      }
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  if (isDown) {
    return (
      <div className="rounded border border-destructive/30 bg-destructive/5 p-2 text-center">
        <Badge variant="destructive" className="text-[9px] px-1 py-0 mb-1">
          {downRecord.status === "down_maintenance" ? "MAINT" : "OUT OF SVC"}
        </Badge>
        {downRecord.reason && (
          <p className="text-[10px] text-muted-foreground truncate">{downRecord.reason}</p>
        )}
        <Button
          variant="ghost"
          size="sm"
          className="h-5 text-[10px] mt-1 text-muted-foreground hover:text-destructive px-1"
          onClick={() => onRemoveDown(downRecord.id)}
        >
          Remove
        </Button>
      </div>
    );
  }

  if (editing) {
    return (
      <div className="rounded border bg-card p-2 space-y-1.5">
        {target.target === "ga-3.5.0" && <p className="text-xs text-muted-foreground">Member 1 · Primary caregiver</p>}
        {gaFlags.map(flag => <p key={flag} role="alert" className="text-xs text-destructive">{flag}</p>)}
        <Select value={m1} onValueChange={setM1}>
          <SelectTrigger className="h-7 text-[11px]"><SelectValue placeholder="Member 1" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">— None —</SelectItem>
            {availableCrewOptions(profiles, crews, date, crew?.id, [m2, m3]).map((p) => (
              <SelectItem key={p.id} value={p.id} disabled={!p.assignable} title={p.blockedReason}>
                {p.full_name}{p.cert_level ? ` · ${p.cert_level}` : ""}{!p.assignable ? " 🚫" : ""}{p.sandboxBypass ? " 🧪 Sandbox cert bypass" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={m2} onValueChange={setM2}>
          <SelectTrigger className="h-7 text-[11px]"><SelectValue placeholder="Member 2" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">— None —</SelectItem>
            {availableCrewOptions(profiles, crews, date, crew?.id, [m1, m3]).map((p) => (
              <SelectItem key={p.id} value={p.id} disabled={!p.assignable} title={p.blockedReason}>
                {p.full_name}{p.cert_level ? ` · ${p.cert_level}` : ""}{!p.assignable ? " 🚫" : ""}{p.sandboxBypass ? " 🧪 Sandbox cert bypass" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={m3} onValueChange={setM3}>
          <SelectTrigger className="h-7 text-[11px]"><SelectValue placeholder="Member 3 (Optional)" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="none">— None —</SelectItem>
            {availableCrewOptions(profiles, crews, date, crew?.id, [m1, m2]).map((p) => (
              <SelectItem key={p.id} value={p.id} disabled={!p.assignable} title={p.blockedReason}>
                {p.full_name}{p.cert_level ? ` · ${p.cert_level}` : ""}{!p.assignable ? " 🚫" : ""}{p.sandboxBypass ? " 🧪 Sandbox cert bypass" : ""}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {hasThird && (
          <Select value={m3Role} onValueChange={setM3Role}>
            <SelectTrigger className="h-7 text-[11px]"><SelectValue placeholder="3rd member role (required)" /></SelectTrigger>
            <SelectContent>
              {MEMBER3_ROLES.map((r) => (
                <SelectItem key={r} value={r}>{MEMBER3_ROLE_LABELS[r]}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {missingThirdRole && (
          <p className="text-[9px] text-destructive leading-tight">Select a role for the third crew member.</p>
        )}
        <p className="text-[9px] text-muted-foreground leading-tight">
          The driver isn't chosen here — it's derived in the field from whoever isn't charting the PCR.
        </p>
        {composition.notes.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {composition.notes.map((n) => (
              <span key={n} className="text-[9px] rounded-full border border-[hsl(var(--status-yellow))] text-[hsl(var(--status-yellow))] px-1.5 py-0">{n}</span>
            ))}
          </div>
        )}
        {!composition.valid && primaryMembers.length > 0 && (
          <div className="rounded border border-destructive bg-destructive/10 p-1.5 space-y-1">
            {composition.errors.map((e) => (
              <p key={e} className="text-[9px] text-destructive leading-tight font-medium">{e}</p>
            ))}
            <Input
              value={overrideText}
              onChange={(ev) => setOverrideText(ev.target.value)}
              placeholder="Type OVERRIDE"
              className="h-6 text-[10px]"
            />
            <Input
              value={overrideReason}
              onChange={(ev) => setOverrideReason(ev.target.value)}
              placeholder="Reason (required)"
              className="h-6 text-[10px]"
            />
          </div>
        )}
        {composition.valid && (
          <p className="text-[9px] text-muted-foreground leading-tight">
            Unit capability: <strong>{unitCapability}</strong> (crew {composition.crewCapability} · truck {((truck as any).service_level ?? "BLS")})
          </p>
        )}
        <p className="text-[9px] text-muted-foreground leading-tight">
          🚫 = missing/expired certification — approve on Employees → Certifications.
        </p>
        {[m1, m2, m3].some((id) => profiles.find((p) => p.id === id)?.sandboxBypass) && (
          <p className="text-[9px] leading-tight rounded border border-[hsl(var(--status-yellow))]/40 bg-[hsl(var(--status-yellow-bg))] text-[hsl(var(--status-yellow))] px-1 py-0.5">
            🧪 Sandbox cert bypass in use — this crew is NOT certified. Test companies only.
          </p>
        )}
        <div className="flex gap-1 pt-0.5">
          <Button size="sm" className="h-6 text-[10px] flex-1" onClick={handleSave} disabled={saving || !canSave}>
            <Check className="h-3 w-3 mr-0.5" /> Save
          </Button>
          <Button size="sm" variant="ghost" className="h-6 text-[10px]" onClick={() => { setEditing(false); setM1(crew?.member1_id ?? ""); setM2(crew?.member2_id ?? ""); setM3(crew?.member3_id ?? ""); setM3Role(crew?.member3_role ?? ""); setOverrideText(""); setOverrideReason(""); }}>
            <X className="h-3 w-3" />
          </Button>
        </div>
      </div>
    );
  }

  if (crew) {
    const thirdRoleLabel = member3RoleLabel(crew.member3_role);
    return (
      <div className="rounded border bg-card p-2 group relative">
        {gaFlags.map(flag => <p key={flag} role="alert" className="text-xs text-destructive">{flag}</p>)}
        <div className="flex items-center gap-1 mb-1">
          <Badge variant="outline" className="text-[9px] px-1 py-0">{unitCapability === "NONE" ? "NO ATTENDANT" : unitCapability}</Badge>
          {crew.crew_override_reason && (
            <Badge variant="destructive" className="text-[9px] px-1 py-0" title={crew.crew_override_reason}>OVERRIDE</Badge>
          )}
        </div>
        <div className="flex items-center gap-1 text-[11px]">
          <Users className="h-3 w-3 text-muted-foreground shrink-0" />
          <span className="truncate text-card-foreground">{crew.member1_name ?? "—"}</span>
        </div>
        <div className="flex items-center gap-1 text-[11px] mt-0.5">
          <span className="w-3 shrink-0" />
          <span className="truncate text-muted-foreground">{crew.member2_name ?? "—"}</span>
        </div>
        {crew.member3_name && (
          <div className="flex items-center gap-1 text-[11px] mt-0.5">
            <span className="w-3 shrink-0" />
            <span className="truncate text-muted-foreground">{crew.member3_name}</span>
            {thirdRoleLabel && <span className="text-[9px] text-muted-foreground shrink-0">{thirdRoleLabel}</span>}
          </div>
        )}
        <div className="mt-1.5 flex gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setEditing(true)} title="Edit crew">
            <Pencil className="h-2.5 w-2.5" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => onClear(crew.id)} title="Clear assignment">
            <Trash2 className="h-2.5 w-2.5 text-destructive" />
          </Button>
          <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => onMarkDown(truck.id)} title="Mark truck down">
            <WrenchIcon className="h-2.5 w-2.5 text-[hsl(var(--status-yellow))]" />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded border border-dashed border-border bg-card/50 p-2 flex flex-col gap-1 items-center justify-center min-h-[56px]">
      <Button
        variant="ghost"
        size="sm"
        className="h-6 text-[10px] text-muted-foreground w-full"
        onClick={() => setEditing(true)}
      >
        <Plus className="h-3 w-3 mr-0.5" /> Assign
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-5 text-[10px] text-muted-foreground/60 w-full"
        onClick={() => onMarkDown(truck.id)}
      >
        <WrenchIcon className="h-2.5 w-2.5 mr-0.5" /> Mark Down
      </Button>
    </div>
  );
}

/** Rated patient weight: positive whole lbs, else null (unknown). */
function parseWeight(v: string): number | null {
  const n = Math.round(Number(v));
  return v.trim() && Number.isFinite(n) && n > 0 ? n : null;
}

export default function TrucksCrews() {
  const target = useNemsisTarget();
  const { refreshTrucks } = useSchedulingStore();
  const today = getLocalToday();

  const [trucks, setTrucks] = useState<TruckRow[]>([]);
  const [profiles, setProfiles] = useState<ProfileOption[]>([]);
  const [crews, setCrews] = useState<CrewRecord[]>([]);
  const [availability, setAvailability] = useState<AvailabilityRecord[]>([]);

  // Week navigation
  const [currentWeekRef, setCurrentWeekRef] = useState(today);
  const weekDates = useMemo(() => getWeekDates(currentWeekRef), [currentWeekRef]);

  // Dialogs
  const [truckDialog, setTruckDialog] = useState(false);
  const [truckName, setTruckName] = useState("");
  const [truckVehicleId, setTruckVehicleId] = useState("");
  const [truckMaxWeight, setTruckMaxWeight] = useState("");
  const [truckShiftStart, setTruckShiftStart] = useState("");
  const [truckShiftEnd, setTruckShiftEnd] = useState("");
  const [editShiftStart, setEditShiftStart] = useState("");
  const [editShiftEnd, setEditShiftEnd] = useState("");
  const [truckServiceLevel, setTruckServiceLevel] = useState<"BLS" | "ALS">("BLS");
  const [savingTruck, setSavingTruck] = useState(false);
  const [editingTruckId, setEditingTruckId] = useState<string | null>(null);
  const [editingTruckName, setEditingTruckName] = useState("");
  const [editingTruckVehicleId, setEditingTruckVehicleId] = useState("");
  const [editingTruckMaxWeight, setEditingTruckMaxWeight] = useState("");
  const [editingTruckServiceLevel, setEditingTruckServiceLevel] = useState<"BLS" | "ALS">("BLS");

  // Mark Down dialog
  const [downDialog, setDownDialog] = useState(false);
  const [downTruckId, setDownTruckId] = useState<string | null>(null);
  const [downForm, setDownForm] = useState({
    status: "down_maintenance" as "down_maintenance" | "down_out_of_service",
    start_date: today,
    end_date: today,
    reason: "",
  });

  // Copy week dialog – extrapolate current week's pattern forward
  const [copyDialog, setCopyDialog] = useState(false);
  const [copyHorizon, setCopyHorizon] = useState<"1m" | "3m" | "rest_of_year">("1m");
  const [copyMode, setCopyMode] = useState<"match" | "every_day">("match");
  const [copySourceWeekRef, setCopySourceWeekRef] = useState<string>("");
  const [copying, setCopying] = useState(false);
  const copyRange = crewExtensionRange(copySourceWeekRef || weekDates[0], copyHorizon);

  // Only the most recently started load may write state (see useSchedulingStore).
  const fetchAllSeq = useRef(0);
  const fetchAll = useCallback(async () => {
    const seq = ++fetchAllSeq.current;
    const startDate = weekDates[0];
    const endDate = weekDates[6];

    // Get company_id first to scope employee dropdown
    const { data: companyId } = await supabase.rpc("get_my_company_id");

    const [{ data: t }, { data: p }, { data: c }, { data: av }] = await Promise.all([
      supabase.from("trucks").select("*").eq("company_id", companyId).order("name"),
      supabase.from("profiles").select("id, full_name, user_id, cert_level, email").eq("active", true).eq("company_id", companyId).order("full_name"),
      supabase.from("crews")
        .select("*, member1:profiles!crews_member1_id_fkey(full_name, id), member2:profiles!crews_member2_id_fkey(full_name, id), member3:profiles!crews_member3_id_fkey(full_name, id)")
        .eq("company_id", companyId)
        .gte("active_date", startDate)
        .lte("active_date", endDate),
      supabase.from("truck_availability" as any)
        .select("*")
        .eq("company_id", companyId)
        .or(`start_date.lte.${endDate},end_date.gte.${startDate}`),
    ]);

    // Compute crew certification eligibility for each profile
    const profileRows = (p ?? []) as Array<{ id: string; full_name: string; user_id: string | null; cert_level?: CertLevel | null; email?: string | null }>;
    const { data: companyFlags } = await supabase
      .from("companies")
      .select("creator_test_tenant, is_sandbox")
      .eq("id", companyId ?? NO_COMPANY)
      .maybeSingle();
    const isSimCompany = Boolean((companyFlags as any)?.creator_test_tenant || (companyFlags as any)?.is_sandbox);
    const userIds = profileRows.map((r) => r.user_id).filter((x): x is string => !!x);
    const today = new Date().toISOString().split("T")[0];
    const certsByUser = new Map<string, Set<string>>();
    if (userIds.length > 0) {
      const { data: certs } = await supabase
        .from("crew_certifications")
        .select("user_id, cert_type, status, expiration_date, manually_verified, manual_verification_expires_at")
        .eq("company_id", (await getActiveCompanyId()) ?? NO_COMPANY)
        .in("user_id", userIds);
      for (const cert of (certs ?? []) as any[]) {
        if (cert.status !== "approved") continue;
        const expOk = cert.expiration_date && cert.expiration_date >= today;
        const manualOk =
          cert.manually_verified === true &&
          (!cert.manual_verification_expires_at || cert.manual_verification_expires_at >= today);
        if (!expOk && !manualOk) continue;
        if (!certsByUser.has(cert.user_id)) certsByUser.set(cert.user_id, new Set());
        certsByUser.get(cert.user_id)!.add(cert.cert_type);
      }
    }
    const REQUIRED = ["medic_number", "cpr", "drivers_license"];
    const profileOptions: ProfileOption[] = profileRows.map((r) => {
      const have = r.user_id ? certsByUser.get(r.user_id) ?? new Set<string>() : new Set<string>();
      const missing = REQUIRED.filter((c) => !have.has(c));
      const sandboxBypass = missing.length > 0 && isSandboxCertBypass(isSimCompany);
      return {
        id: r.id,
        full_name: r.full_name,
        cert_level: (r.cert_level ?? null) as CertLevel | null,
        assignable: missing.length === 0 || sandboxBypass,
        sandboxBypass,
        blockedReason: missing.length === 0 ? undefined : sandboxBypass
          ? "SANDBOX CERT BYPASS — not certified; allowed only in this test company"
          : missing.length === 0
          ? undefined
          : `Missing/expired: ${missing.map((m) => m === "medic_number" ? "Medic #" : m === "cpr" ? "CPR" : "Driver's License").join(", ")}`,
      };
    });

    if (seq !== fetchAllSeq.current) return;
    setTrucks(t ?? []);
    setProfiles(profileOptions);
    setCrews((c ?? []).map((cr: any) => ({
      id: cr.id,
      truck_id: cr.truck_id,
      member1_id: cr.member1_id ?? null,
      member2_id: cr.member2_id ?? null,
      member3_id: cr.member3_id ?? null,
      member1_name: cr.member1?.full_name ?? null,
      member2_name: cr.member2?.full_name ?? null,
      member3_name: cr.member3?.full_name ?? null,
      active_date: cr.active_date,
      driver_member_id: cr.driver_member_id ?? null,
      member3_role: cr.member3_role ?? null,
      crew_override_reason: cr.crew_override_reason ?? null,
    })));
    setAvailability((av ?? []) as unknown as AvailabilityRecord[]);
  }, [weekDates[0]]);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  const navigateWeek = (dir: number) => {
    const d = new Date(currentWeekRef + "T12:00:00");
    d.setDate(d.getDate() + dir * 7);
    setCurrentWeekRef(d.toISOString().split("T")[0]);
  };

  const goToToday = () => setCurrentWeekRef(today);

  const [truckNameError, setTruckNameError] = useState<string | null>(null);
  const [truckUnitError, setTruckUnitError] = useState<string | null>(null);
  const [editTruckNameError, setEditTruckNameError] = useState<string | null>(null);
  const [editTruckUnitError, setEditTruckUnitError] = useState<string | null>(null);

  // Truck CRUD
  const addTruck = async () => {
    if (!truckName.trim()) {
      setTruckNameError("Truck name is required");
      return;
    }
    if (savingTruck) return;
    setSavingTruck(true);
    try {
      const companyData = (await getActiveCompanyId()) ?? NO_COMPANY;
      // Duplicate truck names/unit numbers confuse dispatch board identity —
      // block them (trimmed, case-insensitive, per company).
      const dup = await findTruckDuplicate(companyData, truckName, truckVehicleId);
      if (dup.nameConflict || dup.unitConflict) {
        if (dup.nameConflict) setTruckNameError(`A truck named '${dup.nameConflict}' already exists`);
        if (dup.unitConflict) setTruckUnitError(`Unit number '${dup.unitConflict}' is already in use`);
        setSavingTruck(false);
        return;
      }
      const { error } = await supabase.from("trucks").insert({ name: truckName.trim(), company_id: companyData, vehicle_id: truckVehicleId.trim() || null, service_level: truckServiceLevel, max_patient_weight_lbs: parseWeight(truckMaxWeight), shift_start: truckShiftStart || null, shift_end: truckShiftEnd || null } as any);
      if (error) {
        if ((error.message ?? "").includes("TRUCK_CAP_EXCEEDED")) {
          toast.error("Starter plan is capped at 5 trucks. Upgrade to Pro to add more.", {
            action: { label: "Upgrade to Pro", onClick: () => { window.location.href = "/choose-plan"; } },
          });
        } else {
          toast.error("Failed to add truck");
        }
        return;
      }
      setTruckShiftStart(""); setTruckShiftEnd(""); setTruckName(""); setTruckVehicleId(""); setTruckMaxWeight(""); setTruckServiceLevel("BLS"); setTruckDialog(false);
      setTruckNameError(null); setTruckUnitError(null);
      toast.success("Truck added"); fetchAll(); refreshTrucks();
    } finally {
      setSavingTruck(false);
    }
  };

  const saveTruckEdit = async (id: string) => {
    const trimmed = editingTruckName.trim();
    if (!trimmed) { toast.error("Name cannot be empty"); return; }
    // Same duplicate guard on rename/unit change, excluding this row.
    const companyData = (await getActiveCompanyId()) ?? NO_COMPANY;
    const dup = await findTruckDuplicate(companyData, trimmed, editingTruckVehicleId, id);
    if (dup.nameConflict || dup.unitConflict) {
      if (dup.nameConflict) setEditTruckNameError(`A truck named '${dup.nameConflict}' already exists`);
      if (dup.unitConflict) setEditTruckUnitError(`Unit number '${dup.unitConflict}' is already in use`);
      return;
    }
    const { error } = await supabase.from("trucks").update({ name: trimmed, vehicle_id: editingTruckVehicleId.trim() || null, service_level: editingTruckServiceLevel, max_patient_weight_lbs: parseWeight(editingTruckMaxWeight), shift_start: editShiftStart || null, shift_end: editShiftEnd || null } as any).eq("id", id).eq("company_id", companyData);
    if (error) { toast.error("Failed to update truck"); return; }
    setEditingTruckId(null);
    setEditTruckNameError(null); setEditTruckUnitError(null);
    toast.success("Truck updated"); fetchAll(); refreshTrucks();
  };

  const [deleteTruckId, setDeleteTruckId] = useState<string | null>(null);
  const [deleteDialog, setDeleteDialog] = useState(false);

  // Deactivation warning state
  const [deactivateDialog, setDeactivateDialog] = useState(false);
  const [deactivateTruckId, setDeactivateTruckId] = useState<string | null>(null);
  const [deactivateAffectedRuns, setDeactivateAffectedRuns] = useState<{ patient_name: string; pickup_time: string | null }[]>([]);
  const [deactivating, setDeactivating] = useState(false);

  const confirmDeactivateTruck = async (truckId: string) => {
    // Check for today's assigned runs
    const { data: slots } = await supabase
      .from("truck_run_slots")
      .select("leg_id, leg:scheduling_legs!truck_run_slots_leg_id_fkey(pickup_time, is_oneoff, oneoff_name, patient:patients!scheduling_legs_patient_id_fkey(first_name, last_name))")
      .eq("truck_id", truckId)
      .eq("run_date", today);

    const affectedRuns = ((slots ?? []) as any[]).map((s: any) => {
      const leg = s.leg;
      const name = leg?.is_oneoff
        ? (leg?.oneoff_name ?? "One-Off")
        : (leg?.patient ? `${leg.patient.first_name} ${leg.patient.last_name}` : "Unknown");
      return { patient_name: name, pickup_time: leg?.pickup_time ?? null };
    });

    setDeactivateTruckId(truckId);
    setDeactivateAffectedRuns(affectedRuns);

    if (affectedRuns.length > 0) {
      setDeactivateDialog(true);
    } else {
      // No runs — deactivate immediately
      await executeDeactivateTruck(truckId);
    }
  };

  const executeDeactivateTruck = async (truckId: string) => {
    setDeactivating(true);
    const { error } = await supabase.from("trucks").update({ active: false } as any).eq("id", truckId);
    if (error) { toast.error("Failed to deactivate truck"); setDeactivating(false); return; }
    toast.success("Truck deactivated");
    setDeactivateDialog(false);
    setDeactivateTruckId(null);
    setDeactivating(false);
    fetchAll();
    refreshTrucks();
  };

  const reactivateTruck = async (truckId: string) => {
    const { error } = await supabase.from("trucks").update({ active: true } as any).eq("id", truckId);
    if (error) { toast.error("Failed to reactivate truck"); return; }
    toast.success("Truck reactivated");
    fetchAll();
    refreshTrucks();
  };

  const confirmDeleteTruck = (id: string) => {
    setDeleteTruckId(id);
    setDeleteDialog(true);
  };

  const deleteTruck = async () => {
    if (!deleteTruckId) return;

    // Prune this truck's ID from any saved template mappings so templates stay clean.
    // (Cascade on the FK handles truck_run_slots, crews, availability, share tokens automatically.)
    const { data: templates } = await supabase
      .from("truck_builder_templates" as any)
      .select("id, mapping");
    if (templates && templates.length > 0) {
      await Promise.all(
        (templates as any[])
          .filter((t: any) => Array.isArray(t.mapping) && t.mapping.some((r: any) => r.truck_id === deleteTruckId))
          .map((t: any) =>
            supabase
              .from("truck_builder_templates" as any)
              .update({ mapping: t.mapping.filter((r: any) => r.truck_id !== deleteTruckId) })
              .eq("id", t.id)
          )
      );
    }

    const { error } = await supabase.from("trucks").delete().eq("id", deleteTruckId);
    if (error) { toast.error("Failed to delete truck"); return; }
    toast.success("Truck deleted, crew assignments, run slots, and availability records removed");
    setDeleteDialog(false);
    setDeleteTruckId(null);
    fetchAll();
    refreshTrucks();
  };

  // Crew CRUD
  const assignCrew = async (
    truckId: string, date: string, m1: string, m2: string, m3: string,
    m3Role: string | null, overrideReason: string | null,
  ) => {
    const m1Val = m1 === "none" || !m1 ? null : m1;
    const m2Val = m2 === "none" || !m2 ? null : m2;
    const m3Val = m3 === "none" || !m3 ? null : m3;

    if (!m1Val && !m2Val && !m3Val) {
      toast.error("Select at least one crew member");
      return;
    }
    if (m3Val && !m3Role) {
      toast.error("Select a role for the third crew member");
      return;
    }

    const { data: result, error } = await supabase.rpc("safe_assign_crew", {
      p_truck_id: truckId,
      p_active_date: date,
      p_member1_id: m1Val,
      p_member2_id: m2Val,
      p_member3_id: m3Val,
      p_member3_role: m3Val ? m3Role : null,
    } as any);

    if (error) { toast.error(error.message.startsWith("eCrew.") ? error.message : "Failed to assign crew"); return; }
    const res = result as any;
    if (!res?.ok) {
      toast.error(res?.error ?? "Crew assignment conflict detected. Refresh and try again.");
      fetchAll();
      return;
    }
    const { data: authUser } = await supabase.auth.getUser();
    await supabase.from("crews").update({
      // Legacy column: only meaningful when the third member IS the driver.
      driver_member_id: m3Val && m3Role === "driver" ? m3Val : null,
      crew_override_reason: overrideReason,
      crew_override_by: overrideReason ? authUser?.user?.id ?? null : null,
      crew_override_at: overrideReason ? new Date().toISOString() : null,
    } as any).eq("truck_id", truckId).eq("active_date", date);
    toast.success(overrideReason ? "Crew assigned with override" : "Crew assigned"); fetchAll();
  };

  const editCrew = async (
    crewId: string, m1: string, m2: string, m3: string,
    m3Role: string | null, overrideReason: string | null,
  ) => {
    const m1Val = m1 === "none" || !m1 ? null : m1;
    const m2Val = m2 === "none" || !m2 ? null : m2;
    const m3Val = m3 === "none" || !m3 ? null : m3;

    if (m3Val && !m3Role) {
      toast.error("Select a role for the third crew member");
      return;
    }

    // Prevent assigning the same person to multiple slots
    const vals = [m1Val, m2Val, m3Val].filter(Boolean);
    if (new Set(vals).size < vals.length) {
      toast.error("Cannot assign the same employee to multiple crew slots");
      return;
    }

    // Prevent assigning someone already on another truck for this date
    const crew = crews.find((c) => c.id === crewId);
    if (crew) {
      const membersToCheck = vals as string[];
      for (const memberId of membersToCheck) {
        const existing = crews.find(
          (c) => c.active_date === crew.active_date && c.id !== crewId &&
            (c.member1_id === memberId || c.member2_id === memberId || c.member3_id === memberId)
        );
        if (existing) {
          const memberName = profiles.find((p) => p.id === memberId)?.full_name ?? "This employee";
          const otherTruck = trucks.find((t) => t.id === existing.truck_id)?.name ?? "another truck";
          toast.error(`${memberName} is already assigned to ${otherTruck} on this date`);
          return;
        }
      }
    }

    const { data: authUser } = await supabase.auth.getUser();
    const { error } = await supabase.from("crews").update({
      member1_id: m1Val,
      member2_id: m2Val,
      member3_id: m3Val,
      member3_role: m3Val ? m3Role : null,
      driver_member_id: m3Val && m3Role === "driver" ? m3Val : null,
      crew_override_reason: overrideReason,
      crew_override_by: overrideReason ? authUser?.user?.id ?? null : null,
      crew_override_at: overrideReason ? new Date().toISOString() : null,
    } as any).eq("id", crewId);
    if (error) { toast.error(error.message.startsWith("eCrew.") ? error.message : "Failed to update crew"); return; }
    toast.success(overrideReason ? "Crew updated with override" : "Crew updated"); fetchAll();
  };

  const clearCrew = async (crewId: string) => {
    await supabase.from("crews").delete().eq("id", crewId);
    toast.success("Crew assignment cleared"); fetchAll();
  };

  // Down / availability
  const openMarkDown = (truckId: string) => {
    setDownTruckId(truckId);
    setDownForm({ status: "down_maintenance", start_date: today, end_date: today, reason: "" });
    setDownDialog(true);
  };

  const saveDown = async () => {
    if (!downTruckId) return;
    if (downForm.end_date < downForm.start_date) {
      toast.error("End date must be on or after start date"); return;
    }
    const { data: companyId } = await supabase.rpc("get_my_company_id");
    const { error } = await supabase.from("truck_availability" as any).insert({
      truck_id: downTruckId,
      status: downForm.status,
      start_date: downForm.start_date,
      end_date: downForm.end_date,
      reason: downForm.reason || null,
      company_id: companyId,
    });
    if (error) { toast.error("Failed to mark truck down"); return; }
    toast.success("Truck marked as down"); setDownDialog(false); fetchAll();
  };

  const removeDown = async (availId: string) => {
    await supabase.from("truck_availability" as any).delete().eq("id", availId);
    toast.success("Truck availability restored"); fetchAll();
  };

  // Extrapolate the current week's crew pattern forward across a horizon.
  // Existing assignments on any target date are preserved (never overwritten),
  // so dispatchers can still tweak individual trucks/crews/days afterward.
  const copyWeekForward = async () => {
    setCopying(true);
    try {
      // Resolve source week (defaults to currently viewed week)
      const { sourceDates: sourceWeekDates, destinationDates } = copyRange;

      // Load source-week crews (use cached `crews` if it's the viewed week)
      const { data: companyId } = await supabase.rpc("get_my_company_id");
      let sourceCrews: CrewRecord[] = [];
      if (sourceWeekDates[0] === weekDates[0] && sourceWeekDates[6] === weekDates[6]) {
        sourceCrews = crews;
      } else {
        const { data: srcData, error: srcErr } = await supabase
          .from("crews")
          .select("*")
          .eq("company_id", companyId)
          .gte("active_date", sourceWeekDates[0])
          .lte("active_date", sourceWeekDates[6]);
        if (srcErr) throw srcErr;
        sourceCrews = (srcData ?? []).map((cr: any) => ({
          id: cr.id,
          truck_id: cr.truck_id,
          member1_id: cr.member1_id ?? null,
          member2_id: cr.member2_id ?? null,
          member3_id: cr.member3_id ?? null,
          member1_name: null,
          member2_name: null,
          member3_name: null,
          active_date: cr.active_date,
          member3_role: cr.member3_role ?? null,
        }));
      }
      if (sourceCrews.length === 0) {
        toast.error("No assignments on the selected source week");
        setCopying(false);
        return;
      }

      if (destinationDates.length === 0) { toast.error("Nothing to copy in selected horizon"); return; }
      const rangeStart = destinationDates[0];
      const rangeEnd = destinationDates[destinationDates.length - 1];

      const { data: existingCrews } = await supabase
        .from("crews").select("active_date, truck_id")
        .eq("company_id", companyId)
        .gte("active_date", rangeStart).lte("active_date", rangeEnd);
      const existingKeys = new Set((existingCrews ?? []).map((c) => `${c.active_date}_${c.truck_id}`));

      const newCrews: any[] = [];
      if (copyMode === "match") {
        // Replicate week exactly: only the days that have assignments get copied
        // to the matching day-of-week in each target week.
        for (const [index, targetDate] of destinationDates.entries()) {
          for (const crew of sourceCrews) {
            const srcIdx = sourceWeekDates.indexOf(crew.active_date);
            if (srcIdx === -1 || srcIdx !== index % 7) continue;
            const key = `${targetDate}_${crew.truck_id}`;
            if (existingKeys.has(key)) continue;
            existingKeys.add(key);
            newCrews.push({
              truck_id: crew.truck_id,
              member1_id: crew.member1_id,
              member2_id: crew.member2_id,
              member3_id: crew.member3_id,
              member3_role: crew.member3_id ? crew.member3_role ?? null : null,
              active_date: targetDate,
              company_id: companyId,
            });
          }
        }
      } else {
        // Every-day mode: for each truck that has ANY assignment in the source
        // week, use its latest source assignment as the template and apply it
        // to all 7 days of each target week.
        const templateByTruck = new Map<string, CrewRecord>();
        for (const crew of sourceCrews) {
          const existing = templateByTruck.get(crew.truck_id);
          if (!existing || crew.active_date > existing.active_date) {
            templateByTruck.set(crew.truck_id, crew);
          }
        }
        {
          for (const targetDate of destinationDates) {
            for (const [truckId, tmpl] of templateByTruck) {
              const key = `${targetDate}_${truckId}`;
              if (existingKeys.has(key)) continue;
              existingKeys.add(key);
              newCrews.push({
                truck_id: truckId,
                member1_id: tmpl.member1_id,
                member2_id: tmpl.member2_id,
                member3_id: tmpl.member3_id,
                member3_role: tmpl.member3_id ? tmpl.member3_role ?? null : null,
                active_date: targetDate,
                company_id: companyId,
              });
            }
          }
        }
      }

      if (newCrews.length > 0) {
        const { error } = await supabase.from("crews").insert(newCrews);
        if (error) throw error;
      }
      toast.success(
        `Extended crew assignments from ${rangeStart} through ${rangeEnd}: ${newCrews.length} new assignment${newCrews.length !== 1 ? "s" : ""} created (existing ones preserved).`
      );
      setCopyDialog(false);
      fetchAll();
    } catch { toast.error("Failed to copy week"); }
    finally { setCopying(false); }
  };

  // Helper: get down record for a truck on a given date
  const getDownRecord = (truckId: string, date: string): AvailabilityRecord | undefined =>
    availability.find(
      (a) => a.truck_id === truckId && date >= a.start_date && date <= a.end_date
    );

  // Helper: get crew for a truck on a given date
  const getCrewForDate = (truckId: string, date: string): CrewRecord | undefined =>
    crews.find((c) => c.truck_id === truckId && c.active_date === date);

  const nextWeekStart = (() => {
    const d = new Date(weekDates[6] + "T12:00:00");
    d.setDate(d.getDate() + 1);
    return d.toISOString().split("T")[0];
  })();

  return (
    <AdminLayout>
      <div className="space-y-6">
        {/* ── FLEET SECTION ── */}
        <section>
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Fleet</h3>
            <Dialog open={truckDialog} onOpenChange={(o) => { setTruckDialog(o); if (!o) { setTruckNameError(null); setTruckUnitError(null); } }}>
              <DialogTrigger asChild>
                <Button size="sm"><Plus className="mr-1.5 h-3.5 w-3.5" /> Add Truck</Button>
              </DialogTrigger>
              <DialogContent className="sm:max-w-sm" onInteractOutside={(e) => e.preventDefault()} onEscapeKeyDown={(e) => e.preventDefault()}>
                <DialogHeader><DialogTitle>Add Truck</DialogTitle><DialogDescription>Add a new truck to your fleet.</DialogDescription></DialogHeader>
                <div className="space-y-3 py-2">
                  <div><Label>Truck Name/Number<PCRTooltip text={ADMIN_TOOLTIPS.truck_name} /></Label>
                    <Input value={truckName} onChange={(e) => { setTruckName(e.target.value); if (truckNameError) setTruckNameError(null); }} placeholder="e.g. Truck 1" onKeyDown={(e) => e.key === "Enter" && addTruck()}
                      aria-invalid={!!truckNameError}
                      className={truckNameError ? "border-destructive focus-visible:ring-destructive" : ""} />
                    {truckNameError && <p className="text-xs text-destructive mt-1">{truckNameError}</p>}
                  </div>
                  <div><Label>Vehicle ID / Unit #<PCRTooltip text={ADMIN_TOOLTIPS.vehicle_id} /></Label>
                    <Input value={truckVehicleId} onChange={(e) => { setTruckVehicleId(e.target.value); if (truckUnitError) setTruckUnitError(null); }} placeholder="e.g. G7T-101" onKeyDown={(e) => e.key === "Enter" && addTruck()}
                      aria-invalid={!!truckUnitError}
                      className={truckUnitError ? "border-destructive focus-visible:ring-destructive" : ""} />
                    {truckUnitError && <p className="text-xs text-destructive mt-1">{truckUnitError}</p>}
                  </div>
                  <div><Label>Rated patient weight (lbs, optional)<PCRTooltip text={ADMIN_TOOLTIPS.rated_patient_weight} /></Label>
                    <Input type="number" min={1} inputMode="numeric" value={truckMaxWeight} onChange={(e) => setTruckMaxWeight(e.target.value)} placeholder="e.g. 500" />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div><Label>Shift start (optional)</Label><Input type="time" value={truckShiftStart} onChange={e => setTruckShiftStart(e.target.value)} /></div>
                    <div><Label>Shift end (optional)</Label><Input type="time" value={truckShiftEnd} onChange={e => setTruckShiftEnd(e.target.value)} /></div>
                  </div>
                  <div>
                    <Label>Service Level</Label>
                    <RadioGroup
                      value={truckServiceLevel}
                      onValueChange={(v) => setTruckServiceLevel(v as "BLS" | "ALS")}
                      className="flex gap-4 pt-1"
                    >
                      <label className="flex items-center gap-1.5 cursor-pointer text-sm">
                        <RadioGroupItem value="BLS" id="add-bls" />
                        <span>BLS <span className="text-xs text-muted-foreground">(EMT-B and up)</span></span>
                      </label>
                      <label className="flex items-center gap-1.5 cursor-pointer text-sm">
                        <RadioGroupItem value="ALS" id="add-als" />
                        <span>ALS <span className="text-xs text-muted-foreground">(EMT-A / Medic)</span></span>
                      </label>
                    </RadioGroup>
                  </div>
                  <Button onClick={addTruck} className="w-full" disabled={savingTruck}>
                    {savingTruck ? "Adding..." : "Add Truck"}
                  </Button>
                </div>
              </DialogContent>
            </Dialog>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {trucks.map((t) => (
              <div key={t.id} className={`rounded-lg border bg-card p-3 space-y-2 ${!t.active ? "opacity-60 border-muted" : ""}`}>
                {((t as any).shift_start || (t as any).shift_end) && <p className="text-xs text-muted-foreground">Shift {(t as any).shift_start?.slice(0, 5) ?? "—"} → {(t as any).shift_end?.slice(0, 5) ?? "—"}</p>}
                <div className="flex items-center gap-2">
                  <Truck className={`h-4 w-4 shrink-0 ${t.active ? "text-primary" : "text-muted-foreground"}`} />
                  {editingTruckId === t.id ? (
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center gap-2">
                        <Input className={`h-7 text-sm flex-1 ${editTruckNameError ? "border-destructive focus-visible:ring-destructive" : ""}`} value={editingTruckName}
                          onChange={(e) => { setEditingTruckName(e.target.value); if (editTruckNameError) setEditTruckNameError(null); }}
                          onKeyDown={(e) => { if (e.key === "Enter") saveTruckEdit(t.id); if (e.key === "Escape") setEditingTruckId(null); }}
                          placeholder="Truck name"
                          aria-invalid={!!editTruckNameError}
                          autoFocus />
                        <Input className={`h-7 text-sm w-24 ${editTruckUnitError ? "border-destructive focus-visible:ring-destructive" : ""}`} value={editingTruckVehicleId}
                          onChange={(e) => { setEditingTruckVehicleId(e.target.value); if (editTruckUnitError) setEditTruckUnitError(null); }}
                          onKeyDown={(e) => { if (e.key === "Enter") saveTruckEdit(t.id); if (e.key === "Escape") setEditingTruckId(null); }}
                          placeholder="Unit #"
                          aria-invalid={!!editTruckUnitError} />
                        <Input type="number" min={1} inputMode="numeric" className="h-7 text-sm w-20" value={editingTruckMaxWeight}
                          onChange={(e) => setEditingTruckMaxWeight(e.target.value)} placeholder="Max lbs" aria-label="Rated patient weight (lbs)" />
                        <Select value={editingTruckServiceLevel} onValueChange={(v) => setEditingTruckServiceLevel(v as "BLS" | "ALS")}>
                          <SelectTrigger className="h-7 w-[72px] text-xs"><SelectValue /></SelectTrigger>
                          <SelectContent>
                            <SelectItem value="BLS">BLS</SelectItem>
                            <SelectItem value="ALS">ALS</SelectItem>
                          </SelectContent>
                        </Select>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => saveTruckEdit(t.id)}><Check className="h-3 w-3 text-[hsl(var(--status-green))]" /></Button>
                        <Button variant="ghost" size="icon" className="h-6 w-6" onClick={() => { setEditingTruckId(null); setEditTruckNameError(null); setEditTruckUnitError(null); }}><X className="h-3 w-3" /></Button>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <div><Label>Shift start</Label><Input type="time" value={editShiftStart} onChange={e => setEditShiftStart(e.target.value)} /></div>
                        <div><Label>Shift end</Label><Input type="time" value={editShiftEnd} onChange={e => setEditShiftEnd(e.target.value)} /></div>
                      </div>
                      {(editTruckNameError || editTruckUnitError) && (
                        <p className="text-xs text-destructive pl-1">{editTruckNameError ?? editTruckUnitError}</p>
                      )}
                    </div>
                  ) : (
                    <>
                      <span className="font-medium text-card-foreground flex-1 truncate">{t.name}</span>
                      <Badge
                        variant="outline"
                        className={`text-[9px] px-1.5 py-0 ${((t as any).service_level ?? "BLS") === "ALS" ? "border-[hsl(var(--status-blue,210_90%_50%))] text-[hsl(var(--status-blue,210_90%_50%))]" : "border-muted-foreground/30 text-muted-foreground"}`}
                      >
                        {(t as any).service_level ?? "BLS"}
                      </Badge>
                      {!t.active && <Badge variant="outline" className="text-[9px] px-1.5 py-0 border-muted-foreground/30 text-muted-foreground">Inactive</Badge>}
                      {(t as any).vehicle_id && <span className="text-[10px] text-muted-foreground shrink-0">#{(t as any).vehicle_id}</span>}
                      <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => { setEditShiftStart((t as any).shift_start?.slice(0, 5) ?? ""); setEditShiftEnd((t as any).shift_end?.slice(0, 5) ?? ""); setEditingTruckId(t.id); setEditingTruckName(t.name); setEditingTruckVehicleId((t as any).vehicle_id ?? ""); setEditingTruckMaxWeight((t as any).max_patient_weight_lbs != null ? String((t as any).max_patient_weight_lbs) : ""); setEditingTruckServiceLevel(((t as any).service_level ?? "BLS") as "BLS" | "ALS"); setEditTruckNameError(null); setEditTruckUnitError(null); }}>
                        <Pencil className="h-3 w-3" />
                      </Button>
                      {t.active ? (
                        <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => confirmDeactivateTruck(t.id)} title="Deactivate truck">
                          <Power className="h-3 w-3 text-[hsl(var(--status-yellow))]" />
                        </Button>
                      ) : (
                        <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => reactivateTruck(t.id)} title="Reactivate truck">
                          <Power className="h-3 w-3 text-[hsl(var(--status-green))]" />
                        </Button>
                      )}
                      <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0" onClick={() => confirmDeleteTruck(t.id)}>
                        <Trash2 className="h-3 w-3 text-destructive" />
                      </Button>
                    </>
                  )}
                </div>
                {/* Equipment flags */}
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground pl-6">
                  {[
                    { key: "has_power_stretcher", label: "Power Stretcher / Bariatric", tooltip: ADMIN_TOOLTIPS.power_stretcher },
                    { key: "has_stair_chair", label: "Stair Chair", tooltip: ADMIN_TOOLTIPS.stair_chair_equip },
                    { key: "has_oxygen_mount", label: "Oxygen Mount", tooltip: ADMIN_TOOLTIPS.oxygen_mount },
                  ].map(({ key, label, tooltip }) => (
                    <label key={key} className="flex items-center gap-1.5 cursor-pointer hover:text-foreground transition-colors">
                      <input
                        type="checkbox"
                        className="h-3.5 w-3.5 rounded border-border accent-primary"
                        checked={(t as any)[key] ?? false}
                        onChange={async (e) => {
                          // Power stretcher = bariatric capable; sync all related flags
                          const updates: Record<string, boolean> = { [key]: e.target.checked };
                          if (key === "has_power_stretcher") {
                            updates.has_bariatric_kit = e.target.checked;
                            updates.has_bariatric_stretcher = e.target.checked;
                          }
                          const { error } = await supabase.from("trucks").update(updates as any).eq("id", t.id);
                          if (error) { toast.error("Failed to update equipment"); return; }
                          fetchAll();
                          refreshTrucks();
                        }}
                      />
                      {label}<PCRTooltip text={tooltip} />
                    </label>
                  ))}
                </div>
                {/* Vehicle Inspection Config */}
                <InspectionConfigPanel truckId={t.id} companyId={(t as any).company_id ?? ""} />
                <TruckInspectionHistory truckId={t.id} />
              </div>
            ))}
            {trucks.length === 0 && <p className="text-sm text-muted-foreground col-span-full">No trucks yet</p>}
          </div>
        </section>

        <FleetMaintenanceSection trucks={trucks.map((t) => ({ id: t.id, name: t.name }))} />

        {/* ── WEEKLY CREW CALENDAR ── */}
        <section>
          <div className="mb-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">Weekly Crew Assignments</h3>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => navigateWeek(-1)}><ChevronLeft className="h-4 w-4" /></Button>
              <Button variant="outline" size="sm" className="h-8" onClick={goToToday}><CalendarDays className="mr-1.5 h-3.5 w-3.5" /> Today</Button>
              <Button variant="outline" size="icon" className="h-8 w-8" onClick={() => navigateWeek(1)}><ChevronRight className="h-4 w-4" /></Button>
              <span className="text-sm font-semibold text-foreground">{getWeekLabel(weekDates)}</span>
              <Button variant="outline" size="sm" className="h-8" onClick={() => { setCopyHorizon("1m"); setCopySourceWeekRef(weekDates[0]); setCopyDialog(true); }}>
                <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy Week
              </Button>
            </div>
          </div>

          {/* Legend — hide on mobile to save space */}
          <div className="mb-3 hidden sm:flex items-center gap-4 text-[11px] text-muted-foreground">
            <span className="flex items-center gap-1"><WrenchIcon className="h-3 w-3 text-[hsl(var(--status-yellow))]" /> Hover a cell to assign or mark down</span>
            <span className="flex items-center gap-1"><AlertOctagon className="h-3 w-3 text-destructive" /> Red = truck is down (crew cannot be assigned)</span>
          </div>

          <div className="overflow-x-auto rounded-lg border bg-card">
            <table className="w-full min-w-[700px]">
              <thead>
                <tr className="border-b">
                  <th className="w-28 px-3 py-2 text-left text-xs font-semibold uppercase text-muted-foreground">Truck</th>
                  {weekDates.map((date, idx) => {
                    const isToday = date === today;
                    return (
                      <th key={date} className={`px-2 py-2 text-center text-xs font-semibold ${isToday ? "text-primary" : "text-muted-foreground"}`}>
                        <div className="uppercase">{DAY_LABELS[idx]}</div>
                        <div className={`text-base font-bold ${isToday ? "text-primary" : "text-foreground"}`}>{formatShortDate(date)}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {trucks.map((truck, tIdx) => (
                  <tr key={truck.id} className={tIdx % 2 === 0 ? "bg-background/30" : ""}>
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <Truck className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                        <span className="text-sm font-medium text-card-foreground truncate max-w-[80px]">{truck.name}</span>
                      </div>
                    </td>
                    {weekDates.map((date) => {
                      const crew = getCrewForDate(truck.id, date);
                      const downRecord = getDownRecord(truck.id, date);
                      const isToday = date === today;
                      return (
                        <td key={date} className={`px-1.5 py-1.5 min-w-[110px] ${isToday ? "bg-primary/5" : ""}`}>
                          <TruckDayCell
                            target={target}
                            truck={truck}
                            date={date}
                            crew={crew}
                            downRecord={downRecord}
                            profiles={profiles}
                            crews={crews}
                            onAssign={assignCrew}
                            onEdit={editCrew}
                            onClear={clearCrew}
                            onMarkDown={openMarkDown}
                            onRemoveDown={removeDown}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
                {trucks.length === 0 && (
                  <tr><td colSpan={8} className="px-4 py-8 text-center text-sm text-muted-foreground">No trucks in fleet. Add trucks above.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Mark Down Dialog */}
        <Dialog open={downDialog} onOpenChange={setDownDialog}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <WrenchIcon className="h-4 w-4 text-destructive" /> Mark Truck as Down
              </DialogTitle>
              <DialogDescription>
                {downTruckId && trucks.find(t => t.id === downTruckId)?.name} will be blocked from crew assignment during this period.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-3 py-2">
              <div>
                <Label>Status</Label>
                <Select value={downForm.status} onValueChange={(v) => setDownForm((f) => ({ ...f, status: v as any }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="down_maintenance">Down – Maintenance</SelectItem>
                    <SelectItem value="down_out_of_service">Down – Out of Service</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div><Label>From Date</Label>
                  <Input type="date" value={downForm.start_date} onChange={(e) => setDownForm((f) => ({ ...f, start_date: e.target.value }))} />
                </div>
                <div><Label>To Date</Label>
                  <Input type="date" value={downForm.end_date} onChange={(e) => setDownForm((f) => ({ ...f, end_date: e.target.value }))} />
                </div>
              </div>
              <div>
                <Label>Reason (optional)</Label>
                <Textarea value={downForm.reason} onChange={(e) => setDownForm((f) => ({ ...f, reason: e.target.value }))} placeholder="e.g. Brake inspection" rows={2} />
              </div>
              <Button onClick={saveDown} className="w-full" variant="destructive">
                <WrenchIcon className="mr-1.5 h-4 w-4" /> Confirm – Mark Down
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Copy Week Dialog – extend current week's pattern forward */}
        <Dialog open={copyDialog} onOpenChange={setCopyDialog}>
          <DialogContent className="sm:max-w-md max-h-[90dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>Extend Week Forward</DialogTitle>
              <DialogDescription>
                Repeat crew assignments from <strong>{formatShortDate(copyRange.sourceDates[0])}–{formatShortDate(copyRange.sourceDates[6])}</strong> immediately forward. Scheduled patient runs are not copied.
                Any existing assignments are preserved — you can still adjust individual days, trucks, or crews afterward.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-2">
              <div className="rounded-md border bg-muted/30 p-3">
                <Label className="text-xs text-muted-foreground">Source range (7 days)</Label>
                <div className="mt-1 flex items-center justify-between gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => {
                      const d = new Date((copySourceWeekRef || weekDates[0]) + "T12:00:00");
                      d.setDate(d.getDate() - 7);
                      setCopySourceWeekRef(d.toISOString().split("T")[0]);
                    }}
                  >
                    ‹ Prev
                  </Button>
                  <p className="text-sm font-semibold text-foreground text-center flex-1">
                    {getWeekLabel(copyRange.sourceDates)}
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-7 px-2"
                    onClick={() => {
                      const d = new Date((copySourceWeekRef || weekDates[0]) + "T12:00:00");
                      d.setDate(d.getDate() + 7);
                      setCopySourceWeekRef(d.toISOString().split("T")[0]);
                    }}
                  >
                    Next ›
                  </Button>
                </div>
                <div className="mt-2 flex items-center justify-between gap-2">
                  <Input
                    type="date"
                    aria-label="Source range start"
                    value={copySourceWeekRef || weekDates[0]}
                    onChange={(e) => setCopySourceWeekRef(e.target.value)}
                    className="h-7 text-xs"
                  />
                  {(copySourceWeekRef && copySourceWeekRef !== currentWeekRef) && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-7 px-2 text-xs"
                      onClick={() => setCopySourceWeekRef(weekDates[0])}
                    >
                      Reset
                    </Button>
                  )}
                </div>
              </div>
              <div className="border-l-2 border-primary pl-3 text-sm space-y-1">
                <p className="font-medium">Destination range</p>
                <p>{copyRange.destinationDates.length ? `${copyRange.destinationDates[0]} → ${copyRange.destinationDates[copyRange.destinationDates.length - 1]}` : "No remaining dates in the source year"}</p>
                <p className="text-xs text-muted-foreground">Starts the day after the source range. Match mode preserves empty weekdays; every-day mode fills every date. Existing assignments stay unchanged.</p>
              </div>
              <div>
                <Label className="mb-2 block">Extend pattern for</Label>
                <RadioGroup value={copyHorizon} onValueChange={(v) => setCopyHorizon(v as any)} className="space-y-2">
                  <label className="flex items-center gap-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="1m" id="hz-1m" />
                    <div className="text-sm">
                      <div className="font-medium">Next 1 month</div>
                      <div className="text-xs text-muted-foreground">Repeat the week for ~4 weeks forward</div>
                    </div>
                  </label>
                  <label className="flex items-center gap-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="3m" id="hz-3m" />
                    <div className="text-sm">
                      <div className="font-medium">Next 3 months</div>
                      <div className="text-xs text-muted-foreground">Repeat the week for ~13 weeks forward</div>
                    </div>
                  </label>
                  <label className="flex items-center gap-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="rest_of_year" id="hz-rest" />
                    <div className="text-sm">
                      <div className="font-medium">Rest of the year</div>
                      <div className="text-xs text-muted-foreground">Repeat through Dec 31 of the source year</div>
                    </div>
                  </label>
                </RadioGroup>
              </div>
              <div>
                <Label className="mb-2 block">How should days fill in?</Label>
                <RadioGroup value={copyMode} onValueChange={(v) => setCopyMode(v as any)} className="space-y-2">
                  <label className="flex items-center gap-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="match" id="mode-match" />
                    <div className="text-sm">
                      <div className="font-medium">Match this week exactly</div>
                      <div className="text-xs text-muted-foreground">Only the days assigned here get copied to the same day each week (empty days stay empty)</div>
                    </div>
                  </label>
                  <label className="flex items-center gap-2 rounded-md border p-2.5 cursor-pointer hover:bg-muted/40">
                    <RadioGroupItem value="every_day" id="mode-every" />
                    <div className="text-sm">
                      <div className="font-medium">Apply to every day</div>
                      <div className="text-xs text-muted-foreground">Each assigned truck/crew here fills all 7 days of every upcoming week</div>
                    </div>
                  </label>
                </RadioGroup>
              </div>
              <Button onClick={copyWeekForward} disabled={copying || copyRange.destinationDates.length === 0} className="w-full">
                <Copy className="mr-1.5 h-4 w-4" /> {copying ? "Extending..." : "Extend Schedule Forward"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Delete Truck Confirmation Dialog */}
        <Dialog open={deleteDialog} onOpenChange={setDeleteDialog}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle>Delete Truck</DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    Are you sure you want to permanently delete{" "}
                    <strong className="text-foreground">{trucks.find(t => t.id === deleteTruckId)?.name}</strong>?
                  </p>
                  <p>This will also remove:</p>
                  <ul className="list-disc list-inside space-y-0.5 text-xs">
                    <li>All crew assignments for this truck</li>
                    <li>All run slot assignments (scheduling)</li>
                    <li>All maintenance / availability records</li>
                    <li>All crew share links for this truck</li>
                    <li>This truck from any saved default setup templates</li>
                  </ul>
                  <p className="text-destructive/80 text-xs font-medium">This action cannot be undone.</p>
                </div>
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setDeleteDialog(false)}>Cancel</Button>
              <Button variant="destructive" className="flex-1" onClick={deleteTruck}>
                <Trash2 className="mr-1.5 h-4 w-4" /> Delete Truck
              </Button>
            </div>
          </DialogContent>
        </Dialog>

        {/* Deactivate Truck Warning Dialog */}
        <Dialog open={deactivateDialog} onOpenChange={setDeactivateDialog}>
          <DialogContent className="sm:max-w-sm">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <AlertOctagon className="h-4 w-4 text-[hsl(var(--status-yellow))]" />
                Deactivate Truck
              </DialogTitle>
              <DialogDescription asChild>
                <div className="space-y-2 text-sm text-muted-foreground">
                  <p>
                    <strong className="text-foreground">{trucks.find(t => t.id === deactivateTruckId)?.name}</strong> has runs assigned today.
                    Deactivating it will hide it from the dispatch board. The following runs will need to be reassigned:
                  </p>
                  <ul className="list-disc list-inside space-y-0.5 text-xs">
                    {deactivateAffectedRuns.map((run, idx) => (
                      <li key={idx}>
                        <span className="font-medium text-foreground">{run.patient_name}</span>
                        {run.pickup_time && <span className="font-mono ml-1">({run.pickup_time})</span>}
                      </li>
                    ))}
                  </ul>
                </div>
              </DialogDescription>
            </DialogHeader>
            <div className="flex gap-2 pt-2">
              <Button variant="outline" className="flex-1" onClick={() => setDeactivateDialog(false)}>Cancel</Button>
              <Button
                variant="destructive"
                className="flex-1"
                disabled={deactivating}
                onClick={() => deactivateTruckId && executeDeactivateTruck(deactivateTruckId)}
              >
                <Power className="mr-1.5 h-4 w-4" /> {deactivating ? "Deactivating…" : "Deactivate Anyway"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </AdminLayout>
  );
}
