import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1';
import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { z } from 'npm:zod@3';
import { importGaDirectory } from '../_shared/nemsis/ga/directory-store.ts';
import { loadGaFacilityDirectory } from '../_shared/nemsis/ga/facility-directory.ts';

const Body = z.discriminatedUnion('action', [
  z.object({ action: z.literal('ensure'), company_id: z.string().uuid() }).strict(),
  z.object({ action: z.literal('refresh'), company_id: z.string().uuid(), xml: z.string().max(8_000_000).optional() }).strict(),
]);
const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return reply({ error: 'Method not allowed' }, 405);
  const auth = req.headers.get('Authorization');
  if (!auth?.startsWith('Bearer ')) return reply({ error: 'Unauthorized' }, 401);
  try {
    const url = Deno.env.get('SUPABASE_URL'), key = Deno.env.get('SUPABASE_ANON_KEY'), service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key || !service) return reply({ error: 'Georgia facility directory unavailable' }, 503);
    const client = createClient(url, key, { global: { headers: { Authorization: auth } } });
    const { data: user, error: authError } = await client.auth.getUser();
    if (authError || !user.user) return reply({ error: 'Unauthorized' }, 401);
    if (Number(req.headers.get('Content-Length') ?? 0) > 9_000_000) return reply({ error: 'File is too large' }, 413);
    const parsed = Body.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return reply({ error: 'Invalid facility request' }, 400);
    const body = parsed.data;
    const { data: company, error: scopeError } = await client.rpc('get_my_company_id');
    if (scopeError || company !== body.company_id) return reply({ error: 'Forbidden' }, 403);
    const { data: settings, error: settingsError } = await client.from('company_settings').select('nemsis_export_target').eq('company_id', company).maybeSingle();
    if (settingsError) return reply({ error: 'Company export settings unavailable' }, 503);
    if (settings?.nemsis_export_target !== 'ga-3.5.0') return reply({ error: 'Save Georgia 3.5.0 as the company export target first' }, 409);
    if (body.action === 'refresh') {
      const [{ data: admin }, { data: creator }] = await Promise.all([client.rpc('is_admin'), client.rpc('is_system_creator')]);
      if (admin !== true && creator !== true) return reply({ error: 'Only company administrators can refresh the directory' }, 403);
      if (body.xml !== undefined) {
        try { loadGaFacilityDirectory(body.xml); } catch { return reply({ error: 'Select a complete Georgia StateDataSet XML with unique facility codes. The existing directory was not changed.' }, 400); }
      }
    }
    const count = await importGaDirectory(createClient(url, service), company, body.action === 'ensure', body.action === 'refresh' ? body.xml : undefined);
    return reply({ count });
  } catch { return reply({ error: 'Georgia facility import could not complete. The existing directory was not changed.' }, 500); }
});