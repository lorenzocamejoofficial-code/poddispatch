import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/hooks/useAuth";
import { NO_COMPANY } from "@/lib/company-scope";
import { payerAttentionSummary, type PayerAttention } from "@/lib/payer-directory-rules";
import { loadBillablePayerCatalog } from "@/lib/payer-directory-lookup";

/**
 * Tells a company's billing team only what THEY need to act on for payers:
 * a patient who needs a specific plan chosen, an enrollment that is not
 * confirmed yet, or a payer PodDispatch still has to add. It never asks for
 * payer IDs (the shared payer list is PodDispatch's). Renders nothing when
 * there is nothing to do, or when a lookup failed.
 */
export function PayerSetupNotice(_props: { onOpenDirectory?: () => void } = {}) {
  const { activeCompanyId } = useAuth();
  const [data, setData] = useState<PayerAttention | null>(null);

  // Plain effect (like the sibling billing panels) so the notice also renders
  // on pages mounted without a query provider. Any read problem hides it.
  useEffect(() => {
    let cancelled = false;
    setData(null);
    if (!activeCompanyId) return;
    (async () => {
      try {
        const companyId = activeCompanyId ?? NO_COMPANY;
        const [catalog, claims, enrollments] = await Promise.all([
          loadBillablePayerCatalog(),
          (supabase as any).from("claim_records")
            .select("id, catalog_payer_id, payer_name, payer_type")
            .eq("company_id", companyId)
            .is("submitted_at", null)
            .in("status", ["needs_review", "ready_to_bill", "needs_correction", "pending", "blocked_payer_mapping"])
            .order("id", { ascending: true })
            .limit(1000),
          (supabase as any).from("customer_payer_enrollments")
            .select("catalog_payer_id, edi_enrolled")
            .eq("company_id", companyId)
            .not("catalog_payer_id", "is", null),
        ]);
        if (cancelled || !catalog.ok || claims.error || enrollments.error) return;
        setData(payerAttentionSummary(claims.data ?? [], catalog.rows, enrollments.data ?? []));
      } catch {
        /* notice stays hidden */
      }
    })();
    return () => { cancelled = true; };
  }, [activeCompanyId]);

  if (!data || data.status === "ready") return null;

  return (
    <div
      className="rounded-md border border-[hsl(var(--status-yellow))]/40 bg-[hsl(var(--status-yellow-bg))] p-3"
      role="status"
      data-testid="payer-setup-notice"
    >
      <p className="text-sm font-semibold text-[hsl(var(--status-yellow))]">{data.title}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{data.body}</p>
    </div>
  );
}
