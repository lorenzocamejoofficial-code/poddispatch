import { useCallback, useRef, useState } from "react";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { loadDispatchDocCheck, type GateLeg } from "@/lib/dispatch-doc-gate";
import type { DispatchDocResult } from "@/lib/document-sufficiency";
import { logAuditEvent } from "@/lib/audit-logger";

type Pending = { leg: GateLeg; result: DispatchDocResult; resolve: (ok: boolean) => void };

/** Pre-dispatch document gate: flags warn-and-allow; blocks need OVERRIDE + reason (audited). */
export function useDispatchDocGate() {
  const [pending, setPending] = useState<Pending | null>(null);
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const busy = useRef(false);

  const check = useCallback(async (leg: GateLeg, runDate: string): Promise<boolean> => {
    if (busy.current) return false;
    busy.current = true;
    try {
      const result = await loadDispatchDocCheck(leg, runDate);
      if (result.level === "ok") return true;
      return await new Promise<boolean>((resolve) => {
        setTyped(""); setReason("");
        setPending({ leg, result, resolve });
      });
    } finally { busy.current = false; }
  }, []);

  const close = (ok: boolean) => { pending?.resolve(ok); setPending(null); };
  const blocked = pending?.result.level === "block";
  const canOverride = typed === "OVERRIDE" && reason.trim().length >= 5;

  const proceed = async () => {
    if (!pending) return;
    if (blocked) {
      await logAuditEvent({
        action: "dispatch_doc_override", tableName: "scheduling_legs", recordId: pending.leg.id,
        newData: { codes: pending.result.issues.map((i) => i.code) }, notes: reason.trim(),
      });
    }
    close(true);
  };

  const dialog = (
    <AlertDialog open={!!pending} onOpenChange={(o) => { if (!o) close(false); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="flex items-center gap-2">
            {blocked ? <ShieldAlert className="h-5 w-5 text-destructive" /> : <AlertTriangle className="h-5 w-5 text-[hsl(var(--status-yellow))]" />}
            {blocked ? "Documents block this dispatch" : "Check documents before dispatch"}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {blocked ? "Fix these on the patient chart, or type OVERRIDE with a reason to assign anyway. The override is recorded in the audit log." : "These won't stop the assignment, but they can stop the claim from being paid."}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <ul className="space-y-1.5 text-sm">
          {pending?.result.issues.map((i) => (
            <li key={i.code} className={i.level === "block" ? "text-destructive" : "text-[hsl(var(--status-yellow))]"}>
              <span className="font-medium">{i.level === "block" ? "Blocks" : "Flag"}:</span> {i.message}
            </li>
          ))}
        </ul>
        {pending && !pending.result.checklistConfigured && (
          <p className="text-xs text-muted-foreground">Your biller's document checklist isn't set up yet, so only the PCS and prior-authorization rules were checked.</p>
        )}
        {blocked && (
          <div className="space-y-2">
            <Label htmlFor="doc-override-word">Type OVERRIDE</Label>
            <Input id="doc-override-word" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
            <Label htmlFor="doc-override-reason">Reason</Label>
            <Textarea id="doc-override-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Why this run must go now (no patient details)" />
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <Button variant={blocked ? "destructive" : "default"} disabled={blocked && !canOverride} onClick={proceed}>
            {blocked ? "Override and assign" : "Assign anyway"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { check, dialog };
}
