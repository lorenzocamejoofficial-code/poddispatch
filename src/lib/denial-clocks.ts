/**
 * Separate Medicare clocks for a denied/rejected claim (pure).
 *  - Timely filing: 12 months after the date of service (42 CFR 424.44(a)).
 *  - Reopening: 1 year from the initial determination (42 CFR 405.980(b)(1)).
 *  - Redetermination: 120 days from receipt of the initial determination
 *    (42 CFR 405.942(a)); receipt is presumed 5 days after the notice date.
 * A biller-configured rule deadline (denial_routing_rules.deadline_days)
 * overrides the action clock; the timely-filing clock is never merged with it.
 */
export interface DenialClocks {
  timelyFilingDue: string | null;
  reopeningDue: string | null;
  redeterminationDue: string | null;
}

function add(iso: string | null | undefined, days = 0, years = 0): string | null {
  if (!iso) return null;
  const t = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (isNaN(t)) return null;
  const d = new Date(t);
  if (years) d.setUTCFullYear(d.getUTCFullYear() + years);
  return new Date(d.getTime() + days * 86_400_000).toISOString().slice(0, 10);
}

export function computeDenialClocks(dateOfService: string | null, determinationDate: string | null): DenialClocks {
  return {
    timelyFilingDue: add(dateOfService, 0, 1),
    reopeningDue: add(determinationDate, 0, 1),
    redeterminationDue: add(determinationDate, 125),
  };
}

export function daysUntil(due: string | null, today: string): number | null {
  if (!due) return null;
  return Math.round((Date.parse(`${due}T00:00:00Z`) - Date.parse(`${today.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
}
