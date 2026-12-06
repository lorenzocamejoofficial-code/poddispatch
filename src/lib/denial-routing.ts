/**
 * Denial routing (pure). Maps 835 CARC/RARC codes to a follow-up action using
 * ONLY the company's biller-configured rules. Ships with no rules: an
 * unmatched code always routes to "needs_mapping", never a guessed action.
 */
export type DenialAction = "corrected_claim" | "reopening" | "redetermination" | "write_off_review";

export interface DenialRoutingRule {
  id: string;
  /** CARC code, e.g. "50"; "*" not allowed — rules are explicit. */
  carc: string;
  /** Optional RARC; when set, the rule only matches if that RARC is present. */
  rarc?: string | null;
  action: DenialAction;
  /** Days from remit date the action must be taken by (biller-supplied). */
  deadlineDays?: number | null;
}

export interface DenialRoute {
  action: DenialAction | "needs_mapping";
  ruleId: string | null;
  /** YYYY-MM-DD or null when no deadline configured. */
  dueDate: string | null;
}

const norm = (c: string) => c.trim().toUpperCase().replace(/^(CO|PR|OA|PI|CR)-?/, "");

function addDays(iso: string, days: number): string | null {
  const t = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (isNaN(t)) return null;
  return new Date(t + days * 86_400_000).toISOString().slice(0, 10);
}

export function routeDenial(
  carcs: string[],
  rarcs: string[],
  rules: DenialRoutingRule[],
  remitDate: string,
): DenialRoute {
  const c = new Set(carcs.map(norm));
  const r = new Set(rarcs.map((x) => x.trim().toUpperCase()));
  // RARC-specific rules win over CARC-only rules.
  const ordered = [...rules].sort((a, b) => Number(!!b.rarc) - Number(!!a.rarc));
  for (const rule of ordered) {
    if (!c.has(norm(rule.carc))) continue;
    if (rule.rarc && !r.has(rule.rarc.trim().toUpperCase())) continue;
    return {
      action: rule.action,
      ruleId: rule.id,
      dueDate: rule.deadlineDays != null ? addDays(remitDate, rule.deadlineDays) : null,
    };
  }
  return { action: "needs_mapping", ruleId: null, dueDate: null };
}
