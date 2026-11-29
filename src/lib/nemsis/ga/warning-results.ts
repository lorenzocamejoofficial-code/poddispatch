import { GA_WARNING_RULES, GA_WARNING_RULE_TOTAL, GA_DESTINATION_DISCREPANCY_CODES } from './warning-rules.generated';
import { parseSvrl, type ValidationFinding } from '../validation';

/** SVRL text/locations are discarded (they can carry PHI); only official static rule text survives. */
export function sanitizeGaWarningResults(svrl: string): ValidationFinding[] {
  return parseSvrl(svrl, 'Georgia').map(f => {
    const rule = f.rule_id ? GA_WARNING_RULES[f.rule_id] : undefined;
    return rule
      ? { level: 'WARNING' as const, source: 'Georgia 3.5.0', message: `${rule.elements.join(', ') || 'PatientCareReport'}: ${rule.message}`, location: rule.elements[0] ?? null, elements: rule.elements, rule_id: f.rule_id }
      : { level: 'WARNING' as const, source: 'Georgia 3.5.0', message: 'PatientCareReport: a Georgia warning result could not be identified.', location: null, elements: [], rule_id: 'GA.WARNING.UNKNOWN' };
  });
}

export type GaSeverity = 'FATAL' | 'ERROR' | 'WARNING';
/** FATAL findings carry a "FATAL" prefix (Phase 3 convention); remaining ERRORs are blocking errors. */
export function gaSeverity(f: ValidationFinding): GaSeverity {
  if (f.level === 'WARNING') return 'WARNING';
  return /^FATAL\b/.test(f.message) ? 'FATAL' : 'ERROR';
}

export const GA_PASSING_SCORE = 95;
/**
 * PodDispatch ESTIMATE, not Georgia's official formula (the state files publish no weights):
 * share of the 254 official WARNING rules this record passes, rounded down. Each failed rule
 * counts once however many times it fires. Any incomplete warning unit makes the score unknown.
 */
export function gaValidationScore(findings: ValidationFinding[], warningUnitsComplete: boolean) {
  const failed = new Set(findings.filter(f => f.level === 'WARNING' && f.rule_id && f.rule_id in GA_WARNING_RULES).map(f => f.rule_id));
  const blocking = findings.filter(f => f.level === 'ERROR').length;
  const score = warningUnitsComplete ? Math.floor(((GA_WARNING_RULE_TOTAL - failed.size) / GA_WARNING_RULE_TOTAL) * 100) : null;
  return { score, failedWarningRules: failed.size, totalWarningRules: GA_WARNING_RULE_TOTAL, blocking,
    ready: blocking === 0 && score !== null && score >= GA_PASSING_SCORE };
}
export type GaScore = ReturnType<typeof gaValidationScore>;

/** The three state-listed codes the official destination rule rejects are surfaced, never dropped. */
export function isGaDestinationDiscrepancy(code: unknown): boolean {
  return typeof code === 'string' && GA_DESTINATION_DISCREPANCY_CODES.includes(code.trim());
}
export function gaDestinationDiscrepancyFindings(code: unknown): ValidationFinding[] {
  return isGaDestinationDiscrepancy(code) ? [{ level: 'WARNING', source: 'Georgia facility directory',
    message: 'eDisposition.02: This facility is in the Georgia StateDataSet but not in the Schematron destination list, so Georgia\'s destination rule may reject it. Confirm the code with Georgia OEMS or choose another facility.',
    location: 'eDisposition.02', elements: ['eDisposition.02'], rule_id: 'GA.DESTINATION_DISCREPANCY' }] : [];
}
