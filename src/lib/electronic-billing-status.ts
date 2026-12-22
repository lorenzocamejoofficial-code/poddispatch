/**
 * Whether one-click electronic billing is on for the signed-in user's company.
 *
 * PodDispatch holds ONE Office Ally connection for every company, so a company
 * never "configures" anything: the features appear when the platform
 * connection is active AND the company is approved. Both come from the
 * `electronic_billing_status()` database function (no connection details are
 * exposed to tenants).
 */
import { supabase } from "@/integrations/supabase/client";

export interface ElectronicBillingStatus {
  connectionActive: boolean;
  companyApproved: boolean;
  /** The platform also has real-time eligibility set up. */
  eligibilityAvailable: boolean;
}

export const ELECTRONIC_BILLING_OFF: ElectronicBillingStatus = {
  connectionActive: false,
  companyApproved: false,
  eligibilityAvailable: false,
};

/** Anything that is not an explicit `true` counts as off. */
export function parseElectronicBillingStatus(raw: unknown): ElectronicBillingStatus {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    connectionActive: r.connection_active === true,
    companyApproved: r.company_approved === true,
    eligibilityAvailable: r.eligibility_available === true,
  };
}

/** Submit to payers, Check for payments and the remittance panel. */
export function electronicBillingReady(s: ElectronicBillingStatus): boolean {
  return s.connectionActive && s.companyApproved;
}

/** Real-time insurance check: billing must be on and the product set up. */
export function eligibilityReady(s: ElectronicBillingStatus): boolean {
  return electronicBillingReady(s) && s.eligibilityAvailable;
}

/** A failed lookup reads as off — a feature is never shown on a guess. */
export async function loadElectronicBillingStatus(): Promise<ElectronicBillingStatus> {
  try {
    const { data, error } = await (supabase as any).rpc("electronic_billing_status");
    if (error) {
      console.error("[electronic-billing] status lookup failed:", error.message);
      return ELECTRONIC_BILLING_OFF;
    }
    return parseElectronicBillingStatus(data);
  } catch (err) {
    console.error("[electronic-billing] status lookup failed:", (err as Error)?.message);
    return ELECTRONIC_BILLING_OFF;
  }
}
