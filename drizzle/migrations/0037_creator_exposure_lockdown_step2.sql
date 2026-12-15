-- Creator-side exposure audit, step 2: hide creator-only fields from tenants.

-- (8) Approval/suspension events carry the creator's email, account id and reason.
-- No tenant screen reads them.
DROP POLICY IF EXISTS "Admin read own onboarding events" ON public.onboarding_events;

-- (6, 7, 10, D) Column-level read access: tenants keep every column except the
-- creator-only ones. Row rules are unchanged. New columns added to these tables
-- later must be granted explicitly.
DO $$
DECLARE
  r record;
  cols text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('support_tickets',             ARRAY['creator_notes']),
      ('subscription_records',        ARRAY['comped_by', 'comped_reason']),
      ('subscription_status_history', ARRAY['changed_by']),
      ('system_announcements',        ARRAY['created_by']),
      ('remittance_quarantine',       ARRAY['importing_company_id', 'reviewed_by', 'resolution_notes'])
    ) AS t(tbl, hidden)
  LOOP
    SELECT string_agg(quote_ident(a.attname), ', ' ORDER BY a.attnum) INTO cols
      FROM pg_attribute a
     WHERE a.attrelid = format('public.%I', r.tbl)::regclass
       AND a.attnum > 0 AND NOT a.attisdropped
       AND NOT (a.attname = ANY (r.hidden));
    EXECUTE format('REVOKE SELECT ON public.%I FROM PUBLIC, anon, authenticated', r.tbl);
    EXECUTE format('GRANT SELECT (%s) ON public.%I TO authenticated', cols, r.tbl);
  END LOOP;
END $$;

-- Creator read paths for the full rows (creator-only fields included).
CREATE OR REPLACE FUNCTION public.creator_support_tickets()
RETURNS SETOF public.support_tickets
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT * FROM public.support_tickets WHERE public.is_system_creator() $$;

CREATE OR REPLACE FUNCTION public.creator_subscription_records()
RETURNS SETOF public.subscription_records
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT * FROM public.subscription_records WHERE public.is_system_creator() $$;

CREATE OR REPLACE FUNCTION public.creator_remittance_quarantine()
RETURNS SETOF public.remittance_quarantine
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT * FROM public.remittance_quarantine WHERE public.is_system_creator() $$;

-- Tenant lookup used when importing a routed remittance: returns only the id of
-- the caller's own quarantine item, never the creator's notes.
CREATE OR REPLACE FUNCTION public.find_routed_quarantine_id(p_file_id text)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT q.id
    FROM public.remittance_quarantine q
   WHERE p_file_id ~ '^[0-9a-fA-F-]{36}$'
     AND q.matched_company_id = public.get_my_company_id()
     AND (public.is_billing() OR public.is_admin())
     AND q.resolution_notes ILIKE '%' || p_file_id || '%'
   ORDER BY q.created_at DESC
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.creator_support_tickets() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.creator_subscription_records() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.creator_remittance_quarantine() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.find_routed_quarantine_id(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.creator_support_tickets() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.creator_subscription_records() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.creator_remittance_quarantine() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.find_routed_quarantine_id(text) TO authenticated, service_role;