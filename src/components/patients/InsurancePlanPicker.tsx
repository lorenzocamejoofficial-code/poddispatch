import { useQuery } from "@tanstack/react-query";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { loadBillablePayerCatalog } from "@/lib/payer-directory-lookup";
import { catalogClassOf } from "@/lib/payer-catalog-core";

const DEFAULT_VALUE = "__default__";

/**
 * Picks the patient's specific insurance plan from the shared payer list.
 * Optional when the payer class has a standard payer (for example Medicare
 * Part B); needed for billing when it does not (commercial plans).
 */
export function InsurancePlanPicker({ payer, value, onChange, label = "Insurance plan", id = "insurance-plan" }: {
  payer: string; value: string; onChange: (catalogPayerId: string) => void; label?: string; id?: string;
}) {
  const payerClass = catalogClassOf(payer);
  const { data, isLoading, isError } = useQuery({
    queryKey: ["billable-payer-catalog"],
    queryFn: async () => {
      const r = await loadBillablePayerCatalog();
      if (!r.ok) throw new Error("The payer list could not be loaded.");
      return r.rows;
    },
    staleTime: 60_000,
  });

  if (!payerClass || payerClass === "self_pay" || payerClass === "facility") return null;
  const plans = (data ?? []).filter((r) => r.payer_class === payerClass);
  const standard = plans.find((r) => r.is_class_default === true);
  const others = plans.filter((r) => r.id !== standard?.id);
  // A saved plan that is no longer in the list still shows, so it is not lost on save.
  const savedMissing = !!value && !plans.some((r) => r.id === value);

  return (
    <div data-focus="insurance_plan">
      <Label htmlFor={id}>{label}{standard ? "" : " *"}</Label>
      <Select value={value || (standard ? DEFAULT_VALUE : "")} onValueChange={(v) => onChange(v === DEFAULT_VALUE ? "" : v)} disabled={isLoading || isError}>
        <SelectTrigger id={id} aria-label={label}>
          <SelectValue placeholder={isLoading ? "Loading plans…" : "Choose the plan"} />
        </SelectTrigger>
        <SelectContent>
          {standard && <SelectItem value={DEFAULT_VALUE}>{standard.payer_name} (standard)</SelectItem>}
          {others.map((r) => <SelectItem key={r.id} value={r.id}>{r.payer_name}</SelectItem>)}
          {savedMissing && <SelectItem value={value}>Saved plan (no longer listed)</SelectItem>}
        </SelectContent>
      </Select>
      {isError && <p className="text-xs text-destructive mt-1" role="alert">The plan list could not be loaded. Reload and try again.</p>}
      {!isError && !isLoading && !standard && !value && (
        <p className="text-xs text-muted-foreground mt-1">
          {others.length > 0
            ? "Needed before this patient's claims can be billed. If the plan isn't listed, contact PodDispatch support."
            : "No plans of this type are set up for electronic billing yet. Contact PodDispatch support."}
        </p>
      )}
    </div>
  );
}
