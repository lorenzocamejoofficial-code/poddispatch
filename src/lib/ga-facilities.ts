import { supabase } from '@/integrations/supabase/client';
import { getActiveCompanyId, NO_COMPANY } from '@/lib/company-scope';
import type { Tables } from '@/integrations/supabase/types';

export type GaDirectoryFacility = Tables<'ga_facilities'>;
async function activeCompany(expectedCompany?: string) {
  const company = (await getActiveCompanyId()) ?? NO_COMPANY;
  if (company === NO_COMPANY || (expectedCompany && company !== expectedCompany)) throw Error('Georgia facility directory unavailable for this company.');
  return company;
}

export async function loadGaFacilities(expectedCompany?: string): Promise<GaDirectoryFacility[]> {
  const company = await activeCompany(expectedCompany);
  const { data: initialized, error: initError } = await supabase.functions.invoke('ga-facilities', { body: { action: 'ensure', company_id: company } });
  if (initError || typeof initialized?.count !== 'number') throw Error('Georgia facility directory could not be loaded.');
  const rows: GaDirectoryFacility[] = [];
  // Explicit pagination prevents the 1,000-row API default from truncating the list.
  for (let start = 0; start < initialized.count; start += 500) {
    const { data, error } = await supabase.from('ga_facilities').select('*').eq('company_id', company).eq('active', true).order('code').range(start, start + 499);
    if (error || !data) throw Error('Georgia facility directory could not be loaded.');
    rows.push(...data);
  }
  if (rows.length !== initialized.count || new Set(rows.map(f => f.code)).size !== rows.length)
    throw Error('Georgia facility directory changed while loading. Try again.');
  if (company !== await activeCompany(expectedCompany)) throw Error('Company changed while loading.');
  return rows;
}

export async function refreshGaFacilities(xml?: string) {
  const company = await activeCompany();
  const { data, error } = await supabase.functions.invoke('ga-facilities', { body: { action: 'refresh', company_id: company, ...(xml === undefined ? {} : { xml }) } });
  if (error || typeof data?.count !== 'number') throw Error('Directory refresh failed. Check the saved Georgia target, your permissions, and the state file.');
  return data.count as number;
}