import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import type { ValidationFinding, ValidationResult } from '@/lib/nemsis/validation';
import { GA_PASSING_SCORE, gaSeverity, type GaScore, type GaSeverity } from '@/lib/nemsis/ga/warning-results';
import { gaFirstLinkableElement } from '@/lib/nemsis/ga/field-targets';

const TONE: Record<GaSeverity, string> = {
  FATAL: 'border-destructive/60 bg-destructive/10',
  ERROR: 'border-destructive/40 bg-destructive/5',
  WARNING: 'border-[hsl(var(--status-yellow))]/40 bg-[hsl(var(--status-yellow-bg))]',
};
const HEADING: Record<GaSeverity, string> = { FATAL: 'Fatal — rejected by Georgia', ERROR: 'Errors — block finalization', WARNING: 'Warnings — lower the validation score' };

/** Georgia results split by severity with a score estimate; messages name elements only. */
export function GaValidationReport({ result, onGoTo }: { result: ValidationResult & { ga_score?: GaScore }; onGoTo: (element: string) => void }) {
  const groups: Record<GaSeverity, ValidationFinding[]> = { FATAL: [], ERROR: [], WARNING: [] };
  result.findings.forEach(f => groups[gaSeverity(f)].push(f));
  // A rule can fire once per repeated group; show it once with a count.
  const dedupe = (items: ValidationFinding[]) => {
    const map = new Map<string, { f: ValidationFinding; n: number }>();
    items.forEach(f => { const k = `${f.rule_id}|${f.message}`; const e = map.get(k); if (e) e.n++; else map.set(k, { f, n: 1 }); });
    return [...map.values()];
  };
  const s = result.ga_score;
  const blocking = groups.FATAL.length + groups.ERROR.length;
  return (
    <div className="space-y-3 rounded-lg border bg-card p-3" role="region" aria-label="Georgia validation results">
      <div className="flex flex-wrap items-center gap-2">
        {blocking ? <XCircle className="h-5 w-5 text-destructive" /> : s?.ready ? <CheckCircle2 className="h-5 w-5 text-primary" /> : <AlertTriangle className="h-5 w-5 text-[hsl(var(--status-yellow))]" />}
        <p className="font-semibold">Georgia pre-submit: {groups.FATAL.length} fatal · {groups.ERROR.length} error · {groups.WARNING.length} warning</p>
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between text-sm">
          <span>Estimated validation score</span>
          <span className="font-semibold">{s?.score ?? '—'}{s?.score != null ? ` / 100 (Georgia requires ${GA_PASSING_SCORE})` : ''}</span>
        </div>
        {s?.score != null && <Progress value={s.score} aria-label="Estimated Georgia validation score" />}
        <p className="text-xs text-muted-foreground">
          {s?.score == null ? 'Some warning rules could not run, so the score is unknown. Run the check again.'
            : `${s.totalWarningRules - s.failedWarningRules} of ${s.totalWarningRules} Georgia warning rules pass. `}
          {s?.score != null && (blocking ? 'Fix every fatal and error item first; they block finalization.'
            : s.ready ? 'Score meets Georgia\'s minimum.'
            : `Resolve ${s.failedWarningRules - Math.floor(s.totalWarningRules * (100 - GA_PASSING_SCORE) / 100)} more warning rule(s) to reach ${GA_PASSING_SCORE}.`)}
          {' '}This is PodDispatch's estimate (share of warning rules passed); Georgia's own scoring may differ.
        </p>
      </div>
      {(['FATAL', 'ERROR', 'WARNING'] as GaSeverity[]).map(sev => groups[sev].length > 0 && (
        <div key={sev}>
          <p className={`mb-1 text-xs font-semibold uppercase ${sev === 'WARNING' ? 'text-[hsl(var(--status-yellow))]' : 'text-destructive'}`}>{HEADING[sev]} ({groups[sev].length})</p>
          <ul className="space-y-2">{dedupe(groups[sev]).map(({ f, n }, i) => {
            const target = gaFirstLinkableElement(f.elements);
            return <li key={i} className={`flex flex-wrap items-start justify-between gap-2 rounded border p-2 ${TONE[sev]}`}>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-foreground">{f.message.replace(/^FATAL:\s*/, '')}</p>
                <p className="mt-1 text-xs text-muted-foreground">{f.source}{f.rule_id ? ` · ${f.rule_id}` : ''}{n > 1 ? ` · ${n} times` : ''}{!target && f.elements.length ? ' · entered in the main PCR sections' : ''}</p>
              </div>
              {target && <Button type="button" size="sm" variant="outline" onClick={() => onGoTo(target)}>Go to {target}</Button>}
            </li>;
          })}</ul>
        </div>
      ))}
      <p className="text-xs text-muted-foreground">Checked against all 326 Georgia rules (3.5.0.251001CP6_GA260904) and the 3.5.0 schema · {new Date(result.validated_at).toLocaleString()}</p>
    </div>
  );
}
