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
 * Test company => OATEST file name. Any other company => live file name.
 * Nothing else takes part in the decision.
 *
 * ISA15 is "P" for EVERY file, test companies included. Office Ally's
 * companion guide: "ISA15 Usage Indicator P — Production File. For testing,
 * send OATEST in the filename." The OATEST file name is the only test signal.
 */
export function isTestCompanyRow(
  company: { is_sandbox?: boolean | null; creator_test_tenant?: boolean | null } | null | undefined,
): boolean {
  return !!(company?.is_sandbox || company?.creator_test_tenant);
}

/** ISA15 usage indicator for a company row: always "P" (see above). The
 *  company argument is kept so every path still asks the one shared rule. */
export function usageIndicatorFor(
  company: { is_sandbox?: boolean | null; creator_test_tenant?: boolean | null } | null | undefined,
): "T" | "P" {
  void company;
  return "P";
}
