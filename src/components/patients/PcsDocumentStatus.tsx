import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { evaluatePcsDocument, pcsDocumentDatesFor } from "@/lib/pcs-document";
import { loadPcsDocumentIndex } from "@/lib/pcs-document-loader";

interface Props {
  /** null while the patient has not been saved yet. */
  patientId: string | null;
  companyId: string | null;
  signedDate?: string | null;
  /** Bump to re-check after a document is added or removed. */
  refreshKey?: number;
}

/**
 * Shows whether "PCS on file" is backed by an uploaded signed PCS document.
 * Advisory on the chart; the claim gate is what blocks billing.
 */
export function PcsDocumentStatus({ patientId, companyId, signedDate, refreshKey = 0 }: Props) {
  const { data: index, isLoading } = useQuery({
    queryKey: ["pcs-document-status", companyId, patientId, refreshKey],
    queryFn: () => loadPcsDocumentIndex(companyId, [patientId]),
    enabled: !!patientId && !!companyId,
  });

  const warn = "rounded-md border border-[hsl(var(--status-yellow))]/40 bg-[hsl(var(--status-yellow-bg))] px-2 py-1.5 text-xs text-[hsl(var(--status-yellow))] flex items-start gap-1.5";

  if (!patientId) {
    return (
      <p className={warn}>
        <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
        <span>PCS document missing. Save the patient, then attach the signed PCS under Documents. Claims that need a PCS stay blocked until it is attached.</span>
      </p>
    );
  }
  if (isLoading || index === undefined) return null;

  const check = evaluatePcsDocument({
    uploadDates: pcsDocumentDatesFor(index, patientId, null),
    referenceSignedDate: signedDate || null,
    // The chart has no claim date: treat as a new record.
    claimCreatedAt: null,
  });
  if (!check.severity) {
    return (
      <p className="text-xs font-medium text-emerald-600 flex items-center gap-1.5">
        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> Signed PCS document attached
      </p>
    );
  }
  return (
    <p className={warn}>
      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
      <span>
        {check.status === "missing"
          ? "PCS document missing. Attach the signed PCS (type \"PCS Form\") under Documents below. Claims that need a PCS stay blocked until it is attached."
          : check.message}
      </span>
    </p>
  );
}
