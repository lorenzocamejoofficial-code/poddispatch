/** Prior-auth lifecycle helpers (pure). */
export const PA_STATUSES = ["draft", "submitted", "pending", "affirmed", "non_affirmed", "expired", "withdrawn"] as const;
export type PaStatus = (typeof PA_STATUSES)[number];

const NEXT: Record<PaStatus, PaStatus[]> = {
  draft: ["submitted", "withdrawn"],
  submitted: ["pending", "affirmed", "non_affirmed", "withdrawn"],
  pending: ["affirmed", "non_affirmed", "withdrawn"],
  affirmed: ["expired"],
  non_affirmed: [],
  expired: [],
  withdrawn: [],
};
export const allowedNextStatuses = (s: PaStatus) => NEXT[s];

/** Affirming requires a UTN and a window; anything else is a data-entry error. */
export function validateTransition(to: PaStatus, f: { utn?: string | null; windowStart?: string | null; windowEnd?: string | null }): string | null {
  if (to !== "affirmed") return null;
  if (!f.utn?.trim()) return "Enter the UTN from the MAC decision letter.";
  if (!f.windowStart || !f.windowEnd) return "Enter the affirmed start and end dates.";
  if (f.windowEnd < f.windowStart) return "End date is before the start date.";
  return null;
}

export interface ReauthReminder { level: "none" | "soon" | "urgent" | "expired"; message: string | null }
/** Reminder when the window ends within 14 days or ≤4 round trips remain (matches existing cap warning). */
export function reauthReminder(windowEnd: string | null, today: string, remaining: number | null): ReauthReminder {
  if (windowEnd) {
    const days = Math.round((Date.parse(`${windowEnd}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
    if (days < 0) return { level: "expired", message: `Authorization ended ${-days} day(s) ago. Request a new one.` };
    if (days <= 7) return { level: "urgent", message: `Authorization ends in ${days} day(s). Request re-authorization now.` };
    if (days <= 14) return { level: "soon", message: `Authorization ends in ${days} days.` };
  }
  if (remaining != null && remaining <= 4) return { level: remaining <= 0 ? "expired" : "soon", message: `${Math.max(remaining, 0)} round trip(s) left on this authorization.` };
  return { level: "none", message: null };
}
