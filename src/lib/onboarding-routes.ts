/**
 * Pages an owner can open while the setup wizard is still incomplete.
 *
 * App.tsx renders exactly these paths in the onboarding route group; anything
 * else bounces back to /onboarding. Every wizard "Go to ..." button must point
 * at one of them, otherwise that step can never be completed (the facility
 * step is derived from the live facility count, so an unreachable Facilities
 * page deadlocks onboarding).
 */
export const ONBOARDING_REACHABLE_PATHS = [
  "/patients",
  "/trucks",
  "/employees",
  "/facilities",
  "/billing",
  "/settings",
] as const;

export type OnboardingReachablePath = (typeof ONBOARDING_REACHABLE_PATHS)[number];

/** Where each wizard step's "Go to ..." button sends the owner. */
export const ONBOARDING_STEP_ROUTES = {
  rates: "/billing?tab=charge-master",
  trucks: "/trucks",
  team: "/employees",
  facility: "/facilities",
  patients: "/patients",
} as const;

/** True when the route (query/hash ignored) is open during onboarding. */
export function isReachableDuringOnboarding(route: string): boolean {
  const path = route.split(/[?#]/)[0];
  return (ONBOARDING_REACHABLE_PATHS as readonly string[]).includes(path);
}
