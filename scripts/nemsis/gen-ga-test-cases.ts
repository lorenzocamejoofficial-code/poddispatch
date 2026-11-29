/** Build Georgia Test Cases 6A/6B as 3.5.0 XML and validate offline (XSD + all 326 GA rules). Run with bun. */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { gunzipSync } from 'node:zlib';
import { parseGaStateDataset } from '../../src/lib/nemsis/ga/state-dataset';
import { GA_TEST_CASES, GA_TEST_CASE_EXTERNAL_INPUTS } from '../../src/lib/nemsis/ga/test-cases/cases';
import { buildGaTestCase } from '../../src/lib/nemsis/ga/test-cases/resolve';
import { GA_BLOCKING_UNITS } from '../../supabase/functions/ga-pcr-unit/blocking-assets.generated';
import { GA_WARNING_UNITS } from '../../supabase/functions/ga-pcr-warning-unit/warning-assets.generated';
import { sanitizeGaBlockingResults } from '../../src/lib/nemsis/ga/blocking-results';
import { sanitizeGaWarningResults, gaSeverity, gaValidationScore } from '../../src/lib/nemsis/ga/warning-results';
const SaxonJS = createRequire(import.meta.url)('saxon-js');
const out = 'tests/nemsis/ga-test-cases'; mkdirSync(out, { recursive: true });
const ds = parseGaStateDataset(readFileSync('src/lib/nemsis/states/ga/GA_StateDataSet.xml', 'utf8'));
// Placeholders are deliberately non-numeric so they can never pass as a Georgia-issued ID.
const agency = { state_unique_id: process.env.GA_TEST_STATE_ID ?? 'PENDING-GA-OEMS', agency_number: process.env.GA_TEST_AGENCY_NUMBER ?? 'PENDING-GA-OEMS' };
const software = { creator: 'PodDispatch', name: 'PodDispatch', version: process.env.GA_TEST_SOFTWARE_VERSION ?? '1.0' };
const run = (units: { sef: string }[], xml: string, sanitize: (s: string) => unknown[]) => units.flatMap(u =>
  sanitize(String(SaxonJS.transform({ stylesheetInternal: JSON.parse(gunzipSync(Buffer.from(u.sef, 'base64')).toString()), sourceText: xml, destination: 'serialized' }, 'sync').principalResult)));
const report: Record<string, unknown> = { generated_by: 'scripts/nemsis/gen-ga-test-cases.ts', agency, software, external_inputs: GA_TEST_CASE_EXTERNAL_INPUTS, cases: {} };
for (const tc of GA_TEST_CASES) {
  const b = buildGaTestCase(tc, { customConfiguration: ds.customConfiguration, agency, software });
  const file = `${out}/GA-Test-Case-${tc.id}.xml`; writeFileSync(file, b.xml);
  let xsd = 'valid';
  try { execFileSync('xmllint', ['--noout', '--schema', 'tests/nemsis/xsd-3.5.0/EMSDataSet_v3.xsd', file], { stdio: 'pipe' }); }
  catch (e) { xsd = String((e as { stderr?: Buffer }).stderr ?? '').split('\n').filter(Boolean).map(l => l.replace(/^[^:]*:\d+: /, '')).join(' | '); }
  const findings = [...run(GA_BLOCKING_UNITS, b.xml, sanitizeGaBlockingResults), ...run(GA_WARNING_UNITS, b.xml, sanitizeGaWarningResults)] as ReturnType<typeof sanitizeGaWarningResults>;
  const by = (sev: string) => [...new Set(findings.filter(f => gaSeverity(f) === sev).map(f => `${f.rule_id} — ${f.message.replace(/^FATAL:\s*/, '')}`))];
  (report.cases as Record<string, unknown>)[tc.id] = { xml: file, xsd, score: gaValidationScore(findings, true), fatal: by('FATAL'), error: by('ERROR'), warning: by('WARNING'),
    document_notes: tc.notes, not_recorded_fill: b.notRecordedFill, render_findings: b.renderFindings };
}
writeFileSync(`${out}/report.json`, JSON.stringify(report, null, 2) + '\n');
for (const [id, c] of Object.entries(report.cases as Record<string, any>)) console.log(id, 'xsd:', c.xsd === 'valid' ? 'valid' : 'INVALID', '| fatal', c.fatal.length, 'error', c.error.length, 'warning', c.warning.length, '| score', c.score.score);
