import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { countRsnatRoundTrips } from "@/lib/rsnat-trip-count";
import { RSNAT_DEFAULT_CAP } from "@/lib/document-sufficiency";
import { allowedNextStatuses, reauthReminder, validateTransition, type PaStatus } from "@/lib/pa-status";
import { buildPaPacketPdf } from "@/lib/pa-packet";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { FileDown, Plus } from "lucide-react";

const LABEL: Record<PaStatus, string> = {
  draft: "Draft", submitted: "Submitted", pending: "Pending decision", affirmed: "Affirmed",
  non_affirmed: "Non-affirmed", expired: "Expired", withdrawn: "Withdrawn",
};
const today = () => new Date().toISOString().slice(0, 10);

export function PriorAuthPanel({ patientId }: { patientId: string }) {
  const qc = useQueryClient();
  const key = ["prior-auth", patientId];
  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: async () => {
      const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
      const { data: rows, error } = await supabase.from("prior_auth_requests")
        .select("id, status, utn, submission_channel, submitted_at, window_start, window_end, authorized_round_trips, created_at")
        .eq("company_id", companyId).eq("patient_id", patientId).order("created_at", { ascending: false });
      if (error) throw error;
      const current = (rows ?? []).find((r: any) => r.status === "affirmed") as any;
      let used: number | null = null;
      if (current?.window_start && current?.window_end) used = await countRsnatRoundTrips(patientId, current.window_start, current.window_end, today());
      return { rows: (rows ?? []) as any[], current, used, companyId };
    },
  });

  const [edit, setEdit] = useState<Record<string, { status?: PaStatus; utn?: string; start?: string; end?: string; trips?: string; channel?: string }>>({});
  const reminder = useMemo(() => {
    if (!data?.current) return null;
    const cap = data.current.authorized_round_trips ?? RSNAT_DEFAULT_CAP;
    return reauthReminder(data.current.window_end, today(), data.used != null ? cap - data.used : null);
  }, [data]);

  const createDraft = async () => {
    if (!data) return;
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("prior_auth_requests").insert({ company_id: data.companyId, patient_id: patientId, status: "draft", created_by: u.user?.id } as any);
    if (error) return toast.error(`Couldn't start the request: ${error.message}`);
    qc.invalidateQueries({ queryKey: key });
  };

  const save = async (row: any) => {
    const e = edit[row.id] ?? {};
    const to = (e.status ?? row.status) as PaStatus;
    const utn = e.utn ?? row.utn; const start = e.start ?? row.window_start; const end = e.end ?? row.window_end;
    const msg = validateTransition(to, { utn, windowStart: start, windowEnd: end });
    if (msg) return toast.error(msg);
    const trips = e.trips !== undefined ? (e.trips ? parseInt(e.trips, 10) : null) : row.authorized_round_trips;
    const patch: any = { status: to, utn: utn || null, window_start: start || null, window_end: end || null, authorized_round_trips: trips, submission_channel: e.channel ?? row.submission_channel };
    if (to === "submitted" && row.status !== "submitted") patch.submitted_at = new Date().toISOString();
    if ((to === "affirmed" || to === "non_affirmed") && row.status !== to) patch.decision_at = new Date().toISOString();
    const { error } = await supabase.from("prior_auth_requests").update(patch).eq("id", row.id).eq("company_id", data!.companyId);
    if (error) return toast.error(`Couldn't save: ${error.message}`);
    toast.success("Prior authorization saved");
    setEdit((s) => ({ ...s, [row.id]: {} }));
    qc.invalidateQueries({ queryKey: key });
  };

  const downloadPacket = async (row: any) => {
    const companyId = data!.companyId;
    const [p, c, items, st] = await Promise.all([
      supabase.from("patients").select("first_name, last_name, dob, member_id, pickup_address, transport_type, pcs_on_file, pcs_signed_date, pcs_physician_name, pcs_physician_npi").eq("company_id", companyId).eq("id", patientId).maybeSingle(),
      supabase.from("companies").select("name, npi_number, address_street, address_city, address_state, address_zip, state_ems_agency_number").eq("id", companyId).maybeSingle(),
      supabase.from("document_checklist_items").select("id, label").eq("company_id", companyId).eq("active", true),
      supabase.from("patient_checklist_status").select("item_id, satisfied").eq("company_id", companyId).eq("patient_id", patientId),
    ]);
    if (p.error || c.error || !p.data || !c.data) return toast.error("Couldn't load the packet details.");
    const pt: any = p.data; const co: any = c.data;
    const sat = new Map(((st.data ?? []) as any[]).map((s) => [s.item_id, s.satisfied]));
    const doc = buildPaPacketPdf({
      patient: { name: `${pt.first_name ?? ""} ${pt.last_name ?? ""}`.trim(), dob: pt.dob, memberId: pt.member_id, address: pt.pickup_address },
      supplier: { name: co.name, npi: co.npi_number, address: [co.address_street, co.address_city, co.address_state, co.address_zip].filter(Boolean).join(", "), stateLicense: co.state_ems_agency_number },
      requestor: { name: pt.pcs_physician_name, npi: pt.pcs_physician_npi },
      pcs: { onFile: !!pt.pcs_on_file, signedDate: pt.pcs_signed_date, physicianName: pt.pcs_physician_name, physicianNpi: pt.pcs_physician_npi },
      request: { requestedRoundTrips: row.authorized_round_trips, windowStart: row.window_start, windowEnd: row.window_end, transportKind: pt.transport_type },
      checklist: ((items.data ?? []) as any[]).map((i) => ({ label: i.label, satisfied: sat.get(i.id) === true })),
      generatedOn: today(),
    });
    doc.save("prior-authorization-request.pdf");
  };

  if (isLoading) return <Skeleton className="h-32 w-full" />;
  if (error) return <p className="text-sm text-destructive">Couldn't load prior authorizations.</p>;
  const cap = data?.current?.authorized_round_trips ?? RSNAT_DEFAULT_CAP;

  return (
    <div className="space-y-4">
      {data?.current ? (
        <div className="rounded-md border p-3 text-sm space-y-1">
          <div className="flex items-center gap-2"><Badge>Affirmed</Badge><span className="font-mono">UTN {data.current.utn}</span></div>
          <div>Window: {data.current.window_start} → {data.current.window_end}</div>
          <div>Round trips used: {data.used ?? "—"} of {cap} · remaining {data.used != null ? Math.max(cap - data.used, 0) : "—"}</div>
          {reminder?.message && (
            <div className={reminder.level === "soon" ? "text-[hsl(var(--status-yellow))]" : "text-destructive"}>{reminder.message}</div>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">No affirmed prior authorization tracked here. The first 3 round trips may run without one; after that, dispatch is flagged.</p>
      )}
      <p className="text-xs text-muted-foreground">Tracking here does not yet change the claim. The UTN on the chart's billing fields is still what reaches the claim.</p>
      <Button size="sm" variant="outline" onClick={createDraft} className="gap-1.5"><Plus className="h-3.5 w-3.5" /> New request</Button>
      {data?.rows.map((row) => {
        const e = edit[row.id] ?? {};
        const next = allowedNextStatuses(row.status as PaStatus);
        const locked = next.length === 0;
        return (
          <div key={row.id} className="rounded-md border p-3 space-y-2 text-sm">
            <div className="flex items-center justify-between">
              <Badge variant="outline">{LABEL[row.status as PaStatus]}</Badge>
              <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => downloadPacket(row)}><FileDown className="h-3.5 w-3.5" /> Packet PDF</Button>
            </div>
            {!locked && (
              <div className="grid grid-cols-2 gap-2">
                <div><Label>Status</Label>
                  <Select value={e.status ?? row.status} onValueChange={(v) => setEdit((s) => ({ ...s, [row.id]: { ...e, status: v as PaStatus } }))}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>{[row.status, ...next].map((s: PaStatus) => <SelectItem key={s} value={s}>{LABEL[s]}</SelectItem>)}</SelectContent>
                  </Select></div>
                <div><Label>Sent by</Label>
                  <Select value={e.channel ?? row.submission_channel ?? ""} onValueChange={(v) => setEdit((s) => ({ ...s, [row.id]: { ...e, channel: v } }))}>
                    <SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
                    <SelectContent><SelectItem value="fax">Fax</SelectItem><SelectItem value="eservices">MAC portal (manual)</SelectItem></SelectContent>
                  </Select></div>
                <div><Label>UTN</Label><Input value={e.utn ?? row.utn ?? ""} onChange={(ev) => setEdit((s) => ({ ...s, [row.id]: { ...e, utn: ev.target.value } }))} /></div>
                <div><Label>Round trips authorized</Label><Input type="number" min={1} value={e.trips ?? row.authorized_round_trips ?? ""} onChange={(ev) => setEdit((s) => ({ ...s, [row.id]: { ...e, trips: ev.target.value } }))} /></div>
                <div><Label>Start</Label><Input type="date" value={e.start ?? row.window_start ?? ""} onChange={(ev) => setEdit((s) => ({ ...s, [row.id]: { ...e, start: ev.target.value } }))} /></div>
                <div><Label>End</Label><Input type="date" value={e.end ?? row.window_end ?? ""} onChange={(ev) => setEdit((s) => ({ ...s, [row.id]: { ...e, end: ev.target.value } }))} /></div>
                <div className="col-span-2 flex justify-end"><Button size="sm" onClick={() => save(row)}>Save</Button></div>
              </div>
            )}
            {locked && row.utn && <div className="font-mono text-xs">UTN {row.utn} · {row.window_start} → {row.window_end}</div>}
          </div>
        );
      })}
    </div>
  );
}
