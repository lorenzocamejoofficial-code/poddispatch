import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { NO_COMPANY } from "@/lib/company-scope";
import { PAYER_DIRECTORY_PATH, payerSetupSummary, type PayerSetupSummary } from "@/lib/payer-directory-rules";

/**
 * Prompts a company to finish payer setup before its first claim. Shown on
 * Billing & Claims and on the 837P export page. Renders nothing once every
 * directory entry is ready to bill, or when the directory could not be read.
 */
export function PayerSetupNotice({ onOpenDirectory }: { onOpenDirectory?: () => void }) {
  const { activeCompanyId } = useAuth();
  const [data, setData] = useState<PayerSetupSummary | null>(null);

  // Plain effect (like the sibling billing panels) so the notice also renders
  // on pages mounted without a query provider. Any read problem hides it.
  useEffect(() => {
    let cancelled = false;
    setData(null);
    if (!activeCompanyId) return;
    (async () => {
      try {
        const { data: rows, error } = await supabase
          .from("payer_directory")
          .select("payer_name, oa_payer_id, claim_filing_indicator")
          .eq("company_id", activeCompanyId ?? NO_COMPANY);
        if (!cancelled && !error) setData(payerSetupSummary((rows as any[]) ?? []));
      } catch {
        /* notice stays hidden */
      }
    })();
    return () => { cancelled = true; };
  }, [activeCompanyId]);

  if (!data || data.status === "ready") return null;

  return (
    <div
      className="rounded-md border border-[hsl(var(--status-yellow))]/40 bg-[hsl(var(--status-yellow-bg))] p-3 flex flex-wrap items-center justify-between gap-3"
      role="status"
      data-testid="payer-setup-notice"
    >
      <div className="text-sm">
        <p className="font-semibold text-[hsl(var(--status-yellow))]">{data.title}</p>
        <p className="text-xs text-muted-foreground mt-0.5">{data.body}</p>
      </div>
      {onOpenDirectory ? (
        <Button size="sm" variant="outline" onClick={onOpenDirectory}>Open Payer Directory</Button>
      ) : (
        <Button size="sm" variant="outline" asChild>
          <Link to={PAYER_DIRECTORY_PATH}>Open Payer Directory</Link>
        </Button>
      )}
    </div>
  );
}
