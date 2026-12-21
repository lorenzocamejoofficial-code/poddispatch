// GENERATED FILE — DO NOT EDIT.
// Source of truth: src/lib/submission-mode-rule.ts — regenerate with scripts/sync-billing-to-edge.sh
/**
 * submission-mode-rule — the ONE test-vs-live rule for 837P files.
 *
 * Dependency-free on purpose: scripts/sync-billing-to-edge.sh copies this file
 * into supabase/functions/_shared so the Simulation Lab OATEST runner applies
 * the same rule as the download and submit paths. Keep it import-free.
 *
 * A company is a TEST company when it is a sandbox or a creator test tenant.
 * Test company => OATEST file name + ISA15 "T". Any other company => live
 * file name + ISA15 "P". Nothing else takes part in the decision.
 */
export function isTestCompanyRow(
  company: { is_sandbox?: boolean | null; creator_test_tenant?: boolean | null } | null | undefined,
): boolean {
  return !!(company?.is_sandbox || company?.creator_test_tenant);
}

/** ISA15 usage indicator for a company row. */
export function usageIndicatorFor(
  company: { is_sandbox?: boolean | null; creator_test_tenant?: boolean | null } | null | undefined,
): "T" | "P" {
  return isTestCompanyRow(company) ? "T" : "P";
}
