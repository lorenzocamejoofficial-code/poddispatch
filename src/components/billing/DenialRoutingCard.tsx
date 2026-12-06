import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { getActiveCompanyId, NO_COMPANY } from "@/lib/company-scope";
import { routeDenial, type DenialAction, type DenialRoutingRule } from "@/lib/denial-routing";
import { computeDenialClocks, daysUntil } from "@/lib/denial-clocks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { Route, Trash2 } from "lucide-react";

const ACTION_LABEL: Record<DenialAction | "needs_mapping", string> = {
  corrected_claim: "Corrected claim",
  reopening: "Reopening",
  redetermination: "Redetermination appeal",
  write_off_review: "Write-off review",
  needs_mapping: "Needs biller mapping",
};
const today = () => new Date().toISOString().slice(0, 10);

function Clock({ label, due }: { label: string; due: string | null }) {
  const d = daysUntil(due, today());
  return (
    <div className="flex justify-between text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className={d != null && d < 30 ? "text-destructive font-medium" : ""}>{due ? `${due} (${d} days)` : "—"}</span>
    </div>
  );
}

async function loadRules(companyId: string): Promise<(DenialRoutingRule & { active: boolean })[]> {
  const { data, error } = await supabase.from("denial_routing_rules").select("id, carc, rarc, action, deadline_days, active").eq("company_id", companyId).order("carc");
  if (error) throw error;
  return ((data ?? []) as any[]).map((r) => ({ id: r.id, carc: r.carc, rarc: r.rarc, action: r.action, deadlineDays: r.deadline_days, active: r.active }));
}

export function DenialRoutingCard({ claimId, denialCode, runDate }: { claimId: string; denialCode: string | null; runDate: string }) {
  const [editorOpen, setEditorOpen] = useState(false);
  const { data } = useQuery({
    queryKey: ["denial-routing", claimId],
    queryFn: async () => {
      const companyId = (await getActiveCompanyId()) ?? NO_COMPANY;
      const [rules, claim] = await Promise.all([
        loadRules(companyId),
        supabase.from("claim_records").select("adjustment_codes, rejection_codes, remittance_date").eq("company_id", companyId).eq("id", claimId).maybeSingle(),
      ]);
      const c: any = claim.data ?? {};
      const codes = [...(c.adjustment_codes ?? []), ...(denialCode ? [denialCode] : [])].map(String);
      const rarcs = ((c.rejection_codes ?? []) as any[]).map(String).filter((x) => /^[MN]A?\d+$/i.test(x));
      const remit = c.remittance_date ? String(c.remittance_date).slice(0, 10) : null;
      const route = routeDenial(codes, rarcs, rules.filter((r) => r.active), remit ?? today());
      return { route, clocks: computeDenialClocks(runDate, remit), remit, ruleCount: rules.length };
    },
  });
  if (!data) return null;
  return (
    <div className="rounded-md border p-3 space-y-2">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-sm font-semibold"><Route className="h-4 w-4" /> Routing</div>
        <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setEditorOpen(true)}>Manage rules</Button>
      </div>
      <Badge variant={data.route.action === "needs_mapping" ? "outline" : "default"}>{ACTION_LABEL[data.route.action]}</Badge>
      {data.route.action === "needs_mapping" && (
        <p className="text-xs text-muted-foreground">{data.ruleCount ? "No rule matches this code." : "No routing rules set up yet. Your biller adds them under Manage rules."}</p>
      )}
      <Clock label="Action due (rule)" due={data.route.dueDate} />
      <Clock label="Timely filing (12 months from service)" due={data.clocks.timelyFilingDue} />
      <Clock label="Reopening (1 year from decision)" due={data.clocks.reopeningDue} />
      <Clock label="Redetermination (120 days + 5 from notice)" due={data.clocks.redeterminationDue} />
      {!data.remit && <p className="text-xs text-muted-foreground">No remittance date on file, so appeal clocks can't start.</p>}
      <DenialRulesEditor open={editorOpen} onOpenChange={setEditorOpen} />
    </div>
  );
}

export function DenialRulesEditor({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ["denial-rules"], enabled: open,
    queryFn: async () => { const companyId = (await getActiveCompanyId()) ?? NO_COMPANY; return { companyId, rules: await loadRules(companyId) }; },
  });
  const [carc, setCarc] = useState(""); const [rarc, setRarc] = useState("");
  const [action, setAction] = useState<DenialAction | "">(""); const [days, setDays] = useState("");
  const refresh = () => { qc.invalidateQueries({ queryKey: ["denial-rules"] }); qc.invalidateQueries({ queryKey: ["denial-routing"] }); };

  const add = async () => {
    const c = carc.trim().toUpperCase().replace(/^(CO|PR|OA|PI|CR)-?/, "");
    if (!/^[A-Z]?\d{1,3}$/.test(c)) return toast.error("Enter a CARC code like 50 or 16.");
    if (rarc && !/^[MN]A?\d{1,3}$/i.test(rarc.trim())) return toast.error("RARC codes look like N386 or MA130.");
    if (!action) return toast.error("Choose an action.");
    const { data: u } = await supabase.auth.getUser();
    const { error } = await supabase.from("denial_routing_rules").insert({
      company_id: data!.companyId, carc: c, rarc: rarc.trim().toUpperCase() || null, action,
      deadline_days: days ? parseInt(days, 10) : null, created_by: u.user?.id,
    } as any);
    if (error) return toast.error(`Couldn't add rule: ${error.message}`);
    setCarc(""); setRarc(""); setAction(""); setDays(""); refresh();
  };
  const remove = async (id: string) => {
    const { error } = await supabase.from("denial_routing_rules").update({ active: false } as any).eq("id", id).eq("company_id", data!.companyId);
    if (error) return toast.error(`Couldn't turn off rule: ${error.message}`);
    refresh();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Denial routing rules</DialogTitle>
          <DialogDescription>Your biller decides which denial codes go to which follow-up. Codes with no rule show "Needs biller mapping".</DialogDescription>
        </DialogHeader>
        <div className="space-y-1 max-h-60 overflow-y-auto">
          {(data?.rules ?? []).filter((r) => r.active).map((r) => (
            <div key={r.id} className="flex items-center justify-between text-sm border rounded px-2 py-1">
              <span className="font-mono">{r.carc}{r.rarc ? ` + ${r.rarc}` : ""}</span>
              <span>{ACTION_LABEL[r.action]}{r.deadlineDays ? ` · ${r.deadlineDays}d` : ""}</span>
              <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Turn off rule" onClick={() => remove(r.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
            </div>
          ))}
          {data && !data.rules.some((r) => r.active) && <p className="text-sm text-muted-foreground">No rules yet.</p>}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div><Label htmlFor="rule-carc">CARC</Label><Input id="rule-carc" value={carc} onChange={(e) => setCarc(e.target.value)} placeholder="50" /></div>
          <div><Label htmlFor="rule-rarc">RARC (optional)</Label><Input id="rule-rarc" value={rarc} onChange={(e) => setRarc(e.target.value)} placeholder="N386" /></div>
          <div><Label>Action</Label>
            <Select value={action} onValueChange={(v) => setAction(v as DenialAction)}>
              <SelectTrigger><SelectValue placeholder="Choose" /></SelectTrigger>
              <SelectContent>{(["corrected_claim", "reopening", "redetermination", "write_off_review"] as DenialAction[]).map((a) => <SelectItem key={a} value={a}>{ACTION_LABEL[a]}</SelectItem>)}</SelectContent>
            </Select></div>
          <div><Label htmlFor="rule-days">Deadline days (optional)</Label><Input id="rule-days" type="number" min={1} value={days} onChange={(e) => setDays(e.target.value)} /></div>
        </div>
        <div className="flex justify-end"><Button onClick={add}>Add rule</Button></div>
      </DialogContent>
    </Dialog>
  );
}
