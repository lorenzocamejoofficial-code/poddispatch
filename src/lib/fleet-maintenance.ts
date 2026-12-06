/**
 * Fleet service due status (pure). Intervals are whatever the operator enters;
 * nothing here invents a PM schedule. Overdue never takes a truck out of
 * service by itself — out-of-service stays an explicit truck_availability entry.
 */
export interface ServiceSchedule {
  interval_miles: number | null;
  interval_days: number | null;
  last_done_date: string | null;
  last_done_odometer: number | null;
}
export type DueState = "ok" | "due_soon" | "overdue" | "unknown";
export interface DueResult { state: DueState; milesLeft: number | null; daysLeft: number | null }

export const DUE_SOON_MILES = 500;
export const DUE_SOON_DAYS = 14;

export function serviceDue(s: ServiceSchedule, today: string, currentOdometer: number | null): DueResult {
  let daysLeft: number | null = null;
  let milesLeft: number | null = null;
  if (s.interval_days && s.last_done_date) {
    const next = Date.parse(`${s.last_done_date}T00:00:00Z`) + s.interval_days * 86_400_000;
    daysLeft = Math.round((next - Date.parse(`${today}T00:00:00Z`)) / 86_400_000);
  }
  if (s.interval_miles && s.last_done_odometer != null && currentOdometer != null) {
    milesLeft = s.last_done_odometer + s.interval_miles - currentOdometer;
  }
  if (daysLeft == null && milesLeft == null) return { state: "unknown", milesLeft, daysLeft };
  if ((daysLeft != null && daysLeft < 0) || (milesLeft != null && milesLeft < 0)) return { state: "overdue", milesLeft, daysLeft };
  if ((daysLeft != null && daysLeft <= DUE_SOON_DAYS) || (milesLeft != null && milesLeft <= DUE_SOON_MILES)) return { state: "due_soon", milesLeft, daysLeft };
  return { state: "ok", milesLeft, daysLeft };
}
