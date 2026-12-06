/**
 * Picks the UTN that goes on the 837P (REF*G1).
 * An affirmed Prior Auth tab request whose window covers the date of service wins;
 * otherwise the UTN typed on the patient chart is the fallback. Pure.
 */
export interface AffirmedAuth { status: string; utn: string | null; window_start: string | null; window_end: string | null; decision_at?: string | null }

export function selectClaimUtn(auths: AffirmedAuth[] | null | undefined, dateOfService: string | null | undefined, chartUtn: string | null | undefined): string | null {
  const dos = (dateOfService ?? "").slice(0, 10);
  if (dos) {
    const covering = (auths ?? [])
      .filter(a => a.status === "affirmed" && a.utn?.trim() && a.window_start && a.window_end
        && a.window_start <= dos && dos <= a.window_end)
      // Most recent decision first, then the latest-starting window.
      .sort((a, b) => (b.decision_at ?? "").localeCompare(a.decision_at ?? "") || (b.window_start ?? "").localeCompare(a.window_start ?? ""));
    if (covering.length) return covering[0].utn!.trim();
  }
  const chart = chartUtn?.trim();
  return chart ? chart : null;
}
