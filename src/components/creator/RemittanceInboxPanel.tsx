import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { TablePagination } from "@/components/ui/table-pagination";
import { Inbox, RefreshCw, RotateCw, Upload } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";

interface InboxRow {
  id: string;
  filename: string;
  transaction_count: number;
  routed_count: number;
  posted_claims: number;
  quarantined_claims: number;
  parse_error: string | null;
  received_at: string;
  processed_at: string | null;
}

/**
 * Creator-only view of the single Office Ally payment inbox: every 835 is
 * stored once here, then split per payment and filed to one company. The raw
 * file is never loaded into this list.
 */
export function RemittanceInboxPanel() {
  const [rows, setRows] = useState<InboxRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [total, setTotal] = useState(0);
  const fileInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const from = (page - 1) * pageSize;
    const { data, error, count } = await supabase
      .from("clearinghouse_remittance_inbox" as any)
      .select("id, filename, transaction_count, routed_count, posted_claims, quarantined_claims, parse_error, received_at, processed_at", { count: "exact" })
      .order("received_at", { ascending: false })
      .order("id")
      .range(from, from + pageSize - 1);
    setFailed(!!error);
    setRows(error ? [] : ((data as unknown as InboxRow[]) ?? []));
    setTotal(error ? 0 : count ?? 0);
    setLoading(false);
  }, [page, pageSize]);

  useEffect(() => { load(); }, [load]);

  const send = async (body: Record<string, unknown>, label: string) => {
    setBusy(label);
    try {
      const { data, error } = await supabase.functions.invoke("ingest-acks-officeally", { body });
      let detail = error?.message ?? "";
      if (error) {
        try { detail = (await (error as any).context?.json?.())?.error ?? detail; } catch { /* keep message */ }
      }
      if (error || data?.ok === false) {
        toast.error(`${label} failed: ${detail || data?.error || "unknown error"}`, { duration: 9000 });
      } else if (data?.skipped) {
        toast.info("That file is already in the inbox. Nothing was posted twice.");
      } else {
        const routed = data?.routed ?? data?.routed_count ?? 0;
        const txs = data?.transactions ?? data?.transaction_count ?? 0;
        const posted = data?.posted ?? data?.posted_claims ?? 0;
        const held = data?.quarantined ?? data?.quarantined_claims ?? 0;
        toast.success(`${routed} of ${txs} payment(s) routed, ${posted} claim line(s) posted, ${held} sent to quarantine.`);
      }
      await load();
    } finally {
      setBusy(null);
    }
  };

  const onPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await send({ filename: file.name, content: await file.text(), file_type: "835" }, "Upload");
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2 pb-3">
        <div>
          <CardTitle className="text-base flex items-center gap-2">
            <Inbox className="h-4 w-4 text-primary" />
            Payment Files (835) Inbox
          </CardTitle>
          <p className="text-xs text-muted-foreground mt-1">
            One inbox for every company. Each file is kept once, split per payment and filed to the company its payee NPI or Tax ID names; anything unproven goes to Remittance Quarantine.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={load} disabled={loading} className="gap-1.5">
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
          </Button>
          <input ref={fileInput} type="file" accept=".835,.era,.txt,.edi" className="hidden" onChange={onPick} />
          <Button size="sm" onClick={() => fileInput.current?.click()} disabled={busy !== null} className="gap-1.5">
            <Upload className="h-3.5 w-3.5" /> Upload 835
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {failed ? (
          <p className="text-sm text-destructive py-6 text-center">The payment inbox couldn't be loaded. Refresh to try again.</p>
        ) : loading && rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-6 text-center">Loading…</p>
        ) : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center">No payment files received yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-muted-foreground border-b">
                  <th className="py-1.5 pr-3 font-medium">File</th>
                  <th className="py-1.5 pr-3 font-medium">Received</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Payments</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Routed</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Posted</th>
                  <th className="py-1.5 pr-3 font-medium text-right">Quarantined</th>
                  <th className="py-1.5 pr-3 font-medium">Status</th>
                  <th className="py-1.5 font-medium" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const unfinished = !r.processed_at;
                  return (
                    <tr key={r.id} className="border-b last:border-0 align-top">
                      <td className="py-1.5 pr-3 font-mono max-w-[260px] truncate" title={r.filename}>{r.filename}</td>
                      <td className="py-1.5 pr-3 text-muted-foreground">{formatDistanceToNow(new Date(r.received_at))} ago</td>
                      <td className="py-1.5 pr-3 text-right">{r.transaction_count}</td>
                      <td className="py-1.5 pr-3 text-right">{r.routed_count}</td>
                      <td className="py-1.5 pr-3 text-right">{r.posted_claims}</td>
                      <td className={`py-1.5 pr-3 text-right ${r.quarantined_claims > 0 ? "text-amber-600 dark:text-amber-400 font-medium" : ""}`}>{r.quarantined_claims}</td>
                      <td className="py-1.5 pr-3">
                        {r.parse_error ? (
                          <span className="text-destructive" title={r.parse_error}><Badge variant="destructive" className="text-[10px]">Failed</Badge> {r.parse_error}</span>
                        ) : unfinished ? (
                          <Badge variant="outline" className="text-[10px] border-amber-500 text-amber-700 dark:text-amber-300">Unfinished</Badge>
                        ) : (
                          <Badge variant="secondary" className="text-[10px]">Processed</Badge>
                        )}
                      </td>
                      <td className="py-1.5 text-right">
                        {(unfinished || r.parse_error) && (
                          <Button size="sm" variant="ghost" className="h-6 px-2 gap-1 text-xs" disabled={busy !== null}
                            onClick={() => send({ reprocess_remittance_id: r.id }, "Re-run")}>
                            <RotateCw className="h-3 w-3" /> Re-run
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
      {total > 0 && (
        <TablePagination page={page} pageSize={pageSize} totalItems={total} onPageChange={setPage}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }} />
      )}
    </Card>
  );
}
