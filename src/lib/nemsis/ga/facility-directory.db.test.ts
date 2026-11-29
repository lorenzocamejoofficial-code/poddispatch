import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { facilityDirectoryRows, loadGaFacilityDirectory } from './facility-directory';

const hasDb = !!process.env.PGHOST;
const run = (sql: string) => execFileSync('psql', ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1'], { input: sql, encoding: 'utf8', maxBuffer: 2_000_000 });
// Managed sandbox connections cannot impersonate service_role or authenticated.
const canTestRoles = hasDb && run("SELECT has_function_privilege(current_user,'public.import_ga_facilities(uuid,jsonb,text,boolean)','EXECUTE') AND pg_has_role(current_user,'authenticated','MEMBER');").trim() === 't';
const a = 'b4410000-0000-4000-8000-000000000001', b = 'b4410000-0000-4000-8000-000000000002';
const setup = `BEGIN;
 INSERT INTO public.companies(id,name,is_sandbox) VALUES ('${a}','Synthetic GA directory test A',true),('${b}','Synthetic GA directory test B',true);
 INSERT INTO public.company_settings(company_id,nemsis_export_target) VALUES ('${a}','ga-3.5.0'),('${b}','ga-3.5.0');`;
const hash = 'a'.repeat(64);
describe('Georgia directory database guarantees', () => {
  it.skipIf(!canTestRoles)('imports 2950 complete rows and makes initialization idempotent', () => {
    const rows = facilityDirectoryRows(loadGaFacilityDirectory(readFileSync('src/lib/nemsis/states/ga/GA_StateDataSet.xml', 'utf8')));
    const result = run(`${setup}
      SELECT public.import_ga_facilities('${a}', $rows$${JSON.stringify(rows)}$rows$::jsonb, '${hash}', false);
      SELECT public.import_ga_facilities('${a}', '[{"code":"OTHER","name":"Other"}]', '${hash}', true);
      SELECT count(*),count(*) FILTER(WHERE state_fips='45'),count(*) FILTER(WHERE state_fips='12') FROM public.ga_facilities WHERE company_id='${a}' AND active;
      SELECT geocode,latitude,longitude,cms_provider_number FROM public.ga_facilities WHERE company_id='${a}' AND code='OEMS0104';
      ROLLBACK;`);
    expect(result.trim().split('\n').slice(0, 2)).toEqual(['2950','2950']);
    expect(result).toContain('34.511562,-82.648597|34.511562|-82.648597|1244878');
    const counts = result.trim().split('\n')[2].split('|').map(Number);
    expect(counts[0]).toBe(2950); expect(counts[1]).toBeGreaterThan(0); expect(counts[2]).toBeGreaterThan(0);
  });
  it.skipIf(!canTestRoles)('refresh retires old codes without deleting history or touching another company', () => {
    const result = run(`${setup}
      SELECT public.import_ga_facilities('${a}','[{"code":"OLD","name":"Original"}]','${hash}',false);
      SELECT public.import_ga_facilities('${b}','[{"code":"OTHER","name":"Other company"}]','${hash}',false);
      SELECT public.import_ga_facilities('${a}','[{"code":"NEW","name":"Refreshed"}]','${hash}',false);
      SELECT code,active FROM public.ga_facilities WHERE company_id='${a}' ORDER BY code;
      SELECT code,active FROM public.ga_facilities WHERE company_id='${b}';
      ROLLBACK;`);
    expect(result).toContain('OLD|f'); expect(result).toContain('NEW|t'); expect(result).toContain('OTHER|t');
  });
  it.skipIf(!canTestRoles)('RLS exposes only the active Georgia company; 3.5.1 and anonymous access cannot read the list', () => {
    const result = run(`${setup}
      SELECT public.import_ga_facilities('${a}','[{"code":"A","name":"Reference A"}]','${hash}',false);
      SELECT public.import_ga_facilities('${b}','[{"code":"B","name":"Reference B"}]','${hash}',false);
      DO $$ DECLARE uid uuid; BEGIN
        SELECT user_id INTO uid FROM public.profiles WHERE user_id IS NOT NULL LIMIT 1;
        IF uid IS NULL THEN RAISE EXCEPTION 'An existing authenticated profile is required for the rollback-only RLS test'; END IF;
        UPDATE public.profiles SET active_company_id='${a}' WHERE user_id=uid;
        PERFORM set_config('request.jwt.claim.sub',uid::text,true);
      END $$;
      SET LOCAL ROLE authenticated;
      SELECT 'own=' || count(*) FROM public.ga_facilities WHERE company_id='${a}';
      SELECT 'other=' || count(*) FROM public.ga_facilities WHERE company_id='${b}';
      RESET ROLE;
      UPDATE public.company_settings SET nemsis_export_target='nemsis-3.5.1' WHERE company_id='${a}';
      SET LOCAL ROLE authenticated;
      SELECT 'certified=' || count(*) FROM public.ga_facilities WHERE company_id='${a}';
      RESET ROLE;
      SELECT 'anon=' || has_table_privilege('anon','public.ga_facilities','SELECT');
      SELECT 'authwrite=' || has_table_privilege('authenticated','public.ga_facilities','UPDATE');
      SELECT 'authimport=' || has_function_privilege('authenticated','public.import_ga_facilities(uuid,jsonb,text,boolean)','EXECUTE');
      ROLLBACK;`);
    expect(result).toContain('own=1'); expect(result).toContain('other=0'); expect(result).toContain('certified=0');
    expect(result).toContain('anon=false'); expect(result).toContain('authwrite=false'); expect(result).toContain('authimport=false');
  });
  it.skipIf(!hasDb)('deployed grants and policy restrict reference data to authenticated active-company reads', () => {
    const result = run(`SELECT relrowsecurity FROM pg_class WHERE oid='public.ga_facilities'::regclass;
      SELECT has_table_privilege('anon','public.ga_facilities','SELECT'),has_table_privilege('authenticated','public.ga_facilities','SELECT'),has_table_privilege('authenticated','public.ga_facilities','UPDATE');
      SELECT has_function_privilege('authenticated','public.import_ga_facilities(uuid,jsonb,text,boolean)','EXECUTE'),has_function_privilege('service_role','public.import_ga_facilities(uuid,jsonb,text,boolean)','EXECUTE');
      SELECT qual FROM pg_policies WHERE tablename='ga_facilities';`);
    expect(result).toContain('t\nf|t|f\nf|t');
    expect(result).toContain('get_my_company_id()');
    expect(result).toContain("'ga-3.5.0'");
  });
});