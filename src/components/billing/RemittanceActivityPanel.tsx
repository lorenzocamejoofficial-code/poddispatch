import { useEffect, useState, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { RefreshCw, AlertTriangle, CheckCircle2, FileDown, Inbox } from "lucide-react";
import { formatDistanceToNow } from "date-fns";

interface Props {
  companyId: string;
  refreshKey?: number;
}

interface RemittanceFile {
  id: string;
  file_name: string | null;
  file_identifier: string | null;
  imported_at: string;
  claims_matched: number | null;
  claims_updated: number | null;
  total_paid: number | null;
  status: string | null;
}

/** Platform connection state. Creator-only: tenants never see it. */
interface PlatformConnection {
  last_receive_at: string | null;
  last_error: string | null;
}

const STATUS_LABEL: Record<string, string> = {
  imported: "Posted",
  quarantined: "Under review",
  unmatched: "Unmatched",
  no_claims: "No claims",
  processing: "Processing",
};

/**
 * This company's payment files. Payments arrive through the one platform
 * Office Ally inbox and are filed here per company; the list is always scoped
 * to the active company.
 */
export function RemittanceActivityPanel({ companyId, refreshKey }: Props) {
  const { isSystemCreator } = useAuth();
  const [files, setFiles] = useState<RemittanceFile[]>([]);
  const [platform, setPlatform] = useState<PlatformConnection | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    const [filesRes, vendorRes] = await Promise.all([
      supabase
        .from("remittance_files" as any)
        .select("id, file_name, file_identifier, imported_at, claims_matched, claims_updated, total_paid, status")
        .eq("company_id", companyId)
        .order("imported_at", { ascending: false })
        .limit(10),
      isSystemCreator
        ? supabase
            .from("vendor_clearinghouse_settings" as any)
            .select("last_receive_at, last_error")
            .order("created_at")
            .limit(1)
            .maybeSingle()
        : Promise.resolve({ data: null }),
    ]);
    setLoadFailed(!!filesRes.error);
    setFiles((filesRes.data as unknown as RemittanceFile[]) ?? []);
    setPlatform((vendorRes.data as unknown as PlatformConnection) ?? null);
    setLoading(false);
  }, [companyId, isSystemCreator]);

  useEffect(() => {
    load();
  }, [load, refreshKey]);

  return (
    <div className="rounded-lg border bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2">
          <Inbox className="h-4 w-4 text-muted-foreground" />
          <h3 className="text-sm font-semibold">Remittance Activity</h3>
        </div>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          {isSystemCreator && platform && (
            <span>
              Platform inbox last received:{" "}
              {platform.last_receive_at ? `${formatDistanceToNow(new Date(platform.last_receive_at))} ago` : "Never"}
            </span>
          )}
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={load} disabled={loading} aria-label="Refresh payment files">
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {isSystemCreator && platform?.last_error && (
        <Alert variant="destructive" className="py-2">
          <AlertTriangle className="h-4 w-4" />
          <AlertDescription className="text-xs">
            <span className="font-medium">Platform connection error (creator only):</span> {platform.last_error}
          </AlertDescription>
        </Alert>
      )}

      {loadFailed ? (
        <p className="text-xs text-destructive py-2">Payment files couldn't be loaded. Refresh to try again.</p>
      ) : files.length === 0 ? (
        <p className="text-xs text-muted-foreground py-2">
          No 835 payment files yet. Payments from Office Ally post here automatically as they arrive; a file you received another way can be added with <span className="font-medium">835 Import</span>.
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground border-b">
                <th className="py-1.5 pr-3 font-medium">File</th>
                <th className="py-1.5 pr-3 font-medium">Imported</th>
                <th className="py-1.5 pr-3 font-medium text-right">Matched</th>
                <th className="py-1.5 pr-3 font-medium text-right">Updated</th>
                <th className="py-1.5 pr-3 font-medium text-right">Total Paid</th>
                <th className="py-1.5 pr-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {files.map((f) => {
                const status = f.status ?? "imported";
                const statusColor =
                  status === "imported"
                    ? "text-emerald-600"
                    : status === "unmatched" || status === "quarantined"
                    ? "text-amber-600"
                    : status === "no_claims"
                    ? "text-muted-foreground"
                    : "text-foreground";
                return (
                  <tr key={f.id} className="border-b last:border-0">
                    <td className="py-1.5 pr-3 font-mono truncate max-w-[200px]" title={f.file_name ?? ""}>
                      <FileDown className="inline h-3 w-3 mr-1 text-muted-foreground" />
                      {f.file_name ?? f.file_identifier ?? "—"}
                    </td>
                    <td className="py-1.5 pr-3 text-muted-foreground">
                      {formatDistanceToNow(new Date(f.imported_at))} ago
                    </td>
                    <td className="py-1.5 pr-3 text-right">{f.claims_matched ?? 0}</td>
                    <td className="py-1.5 pr-3 text-right">{f.claims_updated ?? 0}</td>
                    <td className="py-1.5 pr-3 text-right">
                      ${Number(f.total_paid ?? 0).toFixed(2)}
                    </td>
                    <td className={`py-1.5 pr-3 ${statusColor}`}>
                      {status === "imported" && <CheckCircle2 className="inline h-3 w-3 mr-1" />}
                      {STATUS_LABEL[status] ?? status.replace(/_/g, " ")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
