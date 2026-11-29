import bundled from './facilities.json' with { type: 'json' };
import { facilityDirectoryRows, loadGaFacilityDirectory } from './facility-directory.ts';
import type { SupabaseClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';

/** Every call is company-scoped; only validated reference fields reach the database. */
export async function importGaDirectory(admin: SupabaseClient, companyId: string, initializeOnly: boolean, xml?: string) {
  let rows = bundled.rows;
  let sourceHash = bundled.source_hash;
  if (xml !== undefined) {
    rows = facilityDirectoryRows(loadGaFacilityDirectory(xml));
    const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(xml));
    sourceHash = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('');
  }
  const { data, error } = await admin.rpc('import_ga_facilities', {
    p_company_id: companyId, p_rows: rows, p_source_hash: sourceHash, p_initialize_only: initializeOnly,
  });
  if (error || typeof data !== 'number') throw Error('Georgia facility import failed.');
  return data;
}