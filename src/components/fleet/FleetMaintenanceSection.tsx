import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { serviceDue, type DueState } from "@/lib/fleet-maintenance";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Wrench, Download, Plus, Check } from "lucide-react";

const today = () => new Date().toISOString().slice(0, 10);
const DUE_LABEL: Record<DueState, string> = { ok: "OK", due_soon: "Due soon", overdue: "Overdue", unknown: "No baseline" };
const DUE_VARIANT: Record<DueState, "default" | "secondary" | "destructive" | "outline"> = { ok: "secondary", due_soon: "default", overdue: "destructive", unknown: "outline" };

export function FleetMaintenanceSection({ trucks }: { trucks: { id: string; name: string }[] }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["fleet-maintenance", trucks.map((t) => t.id).join(",")],
    enabled: trucks.length > 0,
    queryFn: async () => {
      const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
      const ids = trucks.map((t) => t.id);
      const [sch, def, odo] = await Promise.all([
        supabase.from("fleet_service_schedules").select("*").eq("company_id", companyId).eq("active", true),
        supabase.from("fleet_defects").select("*").eq("company_id", companyId).neq("status", "fixed").order("reported_date", { ascending: false }),
        supabase.from("trip_records").select("truck_id, odometer_at_destination, run_date").eq("company_id", companyId).in("truck_id", ids)
          .not("odometer_at_destination", "is", null).order("run_date", { ascending: false }).limit(500),
      ]);
      if (sch.error || def.error) throw sch.error ?? def.error;
      const odometer = new Map<string, number>();
      for (const r of (odo.data ?? []) as any[]) {
        const v = Number(r.odometer_at_destination);
        if (Number.isFinite(v) && v > (odometer.get(r.truck_id) ?? -1)) odometer.set(r.truck_id, v);
      }
      return { companyId, schedules: (sch.data ?? []) as any[], defects: (def.data ?? []) as any[], odometer };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["fleet-maintenance"] });
  const [addFor, setAddFor] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", miles: "", days: "", lastDate: "", lastOdo: "" });
  const [defectFor, setDefectFor] = useState<string | null>(null);
  const [defectText, setDefectText] = useState("");

  const importFromCheckoff = async () => {
    if (!data) return;
    const { data: alerts, error } = await supabase.from("vehicle_inspection_alerts")
      .select("id, truck_id, run_date, missing_item_label").eq("company_id", data.companyId).is("acknowledged_at", null).limit(200);
    if (error) return toast.error(`Couldn't read daily checkoffs: ${error.message}`);
    const rows = ((alerts ?? []) as any[]).map((a) => ({ company_id: data.companyId, truck_id: a.truck_id, inspection_alert_id: a.id, description: `Checkoff: ${a.missing_item_label ?? "missing item"}`, reported_date: a.run_date }));
    if (!rows.length) return toast.info("No open checkoff items to import.");
    const { error: insErr } = await supabase.from("fleet_defects").upsert(rows as any, { onConflict: "inspection_alert_id", ignoreDuplicates: true });
    if (insErr) return toast.error(`Couldn't import: ${insErr.message}`);
    toast.success(`Imported ${rows.length} checkoff item(s)`); refresh();
  };

  const addSchedule = async () => {
    if (!form.name.trim() || (!form.miles && !form.days)) return toast.error("Enter a service name and a miles or days interval.");
    const { error } = await supabase.from("fleet_service_schedules").insert({
      company_id: data!.companyId, truck_id: addFor, service_name: form.name.trim(),
      interval_miles: form.miles ? parseInt(form.miles, 10) : null, interval_days: form.days ? parseInt(form.days, 10) : null,
      last_done_date: form.lastDate || null, last_done_odometer: form.lastOdo ? parseInt(form.lastOdo, 10) : null,
    } as any);
    if (error) return toast.error(`Couldn't save: ${error.message}`);
    setAddFor(null); setForm({ name: "", miles: "", days: "", lastDate: "", lastOdo: "" }); refresh();
  };

  const markDone = async (s: any) => {
    const odo = data!.odometer.get(s.truck_id) ?? null;
    const { error } = await supabase.from("fleet_service_records").insert({ company_id: data!.companyId, truck_id: s.truck_id, schedule_id: s.id, service_date: today(), odometer: odo } as any);
    if (error) return toast.error(`Couldn't log service: ${error.message}`);
    const { error: uErr } = await supabase.from("fleet_service_schedules").update({ last_done_date: today(), last_done_odometer: odo, updated_at: new Date().toISOString() } as any).eq("id", s.id).eq("company_id", data!.companyId);
    if (uErr) return toast.error(`Service logged, but the schedule didn't update: ${uErr.message}`);
    toast.success(`${s.service_name} logged`); refresh();
  };

  const addDefect = async () => {
    if (!defectText.trim()) return;
    const { error } = await supabase.from("fleet_defects").insert({ company_id: data!.companyId, truck_id: defectFor, description: defectText.trim() } as any);
    if (error) return toast.error(`Couldn't save: ${error.message}`);
    setDefectFor(null); setDefectText(""); refresh();
  };
  const setDefectStatus = async (d: any, status: "fixed" | "deferred") => {
    const { error } = await supabase.from("fleet_defects").update({ status, fixed_date: status === "fixed" ? today() : null, updated_at: new Date().toISOString() } as any).eq("id", d.id).eq("company_id", data!.companyId);
    if (error) return toast.error(`Couldn't update: ${error.message}`);
    refresh();
  };

  return (
    <section>
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-2"><Wrench className="h-4 w-4" /> Maintenance</h3>
        <Button size="sm" variant="outline" className="gap-1.5" onClick={importFromCheckoff}><Download className="h-3.5 w-3.5" /> Import checkoff problems</Button>
      </div>
      <p className="mb-3 text-xs text-muted-foreground">Overdue service doesn't take a truck off the road by itself. To pull a truck, mark it Down – Out of Service in the Fleet section; suggestions and the day preview then skip it.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {trucks.map((t) => {
          const schedules = (data?.schedules ?? []).filter((s) => s.truck_id === t.id);
          const defects = (data?.defects ?? []).filter((d) => d.truck_id === t.id);
          const odo = data?.odometer.get(t.id) ?? null;
          return (
            <div key={t.id} className="rounded-md border p-3 space-y-2 text-sm">
              <div className="flex items-center justify-between">
                <span className="font-medium">{t.name}</span>
                <span className="text-xs text-muted-foreground">Last odometer: {odo ?? "—"}</span>
              </div>
              {schedules.map((s) => {
                const due = serviceDue(s, today(), odo);
                return (
                  <div key={s.id} className="flex items-center justify-between gap-2">
                    <span>{s.service_name}</span>
                    <div className="flex items-center gap-2">
                      <Badge variant={DUE_VARIANT[due.state]}>{DUE_LABEL[due.state]}</Badge>
                      <span className="text-xs text-muted-foreground">{due.milesLeft != null ? `${due.milesLeft} mi` : ""}{due.milesLeft != null && due.daysLeft != null ? " · " : ""}{due.daysLeft != null ? `${due.daysLeft} d` : ""}</span>
                      <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => markDone(s)}>Done today</Button>
                    </div>
                  </div>
                );
              })}
              {defects.map((d) => (
                <div key={d.id} className="flex items-center justify-between gap-2 text-xs">
                  <span className={d.status === "open" ? "text-destructive" : "text-muted-foreground"}>{d.description} · {d.reported_date}{d.status === "deferred" ? " (deferred)" : ""}</span>
                  <div className="flex gap-1">
                    {d.status === "open" && <Button size="sm" variant="ghost" className="h-6 text-xs" onClick={() => setDefectStatus(d, "deferred")}>Defer</Button>}
                    <Button size="sm" variant="ghost" className="h-6 text-xs gap-1" onClick={() => setDefectStatus(d, "fixed")}><Check className="h-3 w-3" /> Fixed</Button>
                  </div>
                </div>
              ))}
              <div className="flex gap-2">
                <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setAddFor(t.id)}><Plus className="h-3 w-3" /> Service interval</Button>
                <Button size="sm" variant="ghost" className="h-7 text-xs gap-1" onClick={() => setDefectFor(t.id)}><Plus className="h-3 w-3" /> Problem</Button>
              </div>
            </div>
          );
        })}
      </div>

      <Dialog open={!!addFor} onOpenChange={(o) => !o && setAddFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Add service interval</DialogTitle><DialogDescription>Use your own maintenance schedule, for example oil change every 5,000 miles or 90 days.</DialogDescription></DialogHeader>
          <div className="space-y-2">
            <Label htmlFor="svc-name">Service</Label><Input id="svc-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <div className="grid grid-cols-2 gap-2">
              <div><Label htmlFor="svc-miles">Every (miles)</Label><Input id="svc-miles" type="number" min={1} value={form.miles} onChange={(e) => setForm({ ...form, miles: e.target.value })} /></div>
              <div><Label htmlFor="svc-days">Every (days)</Label><Input id="svc-days" type="number" min={1} value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} /></div>
              <div><Label htmlFor="svc-last-date">Last done</Label><Input id="svc-last-date" type="date" value={form.lastDate} onChange={(e) => setForm({ ...form, lastDate: e.target.value })} /></div>
              <div><Label htmlFor="svc-last-odo">At odometer</Label><Input id="svc-last-odo" type="number" min={0} value={form.lastOdo} onChange={(e) => setForm({ ...form, lastOdo: e.target.value })} /></div>
            </div>
            <div className="flex justify-end"><Button onClick={addSchedule}>Save</Button></div>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={!!defectFor} onOpenChange={(o) => !o && setDefectFor(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader><DialogTitle>Report a problem</DialogTitle><DialogDescription>Describe the problem with the truck.</DialogDescription></DialogHeader>
          <Input aria-label="Problem" value={defectText} onChange={(e) => setDefectText(e.target.value)} />
          <div className="flex justify-end"><Button onClick={addDefect}>Save</Button></div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
