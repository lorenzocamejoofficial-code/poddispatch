-- Creator-side exposure audit, step 3.

-- (9, C, B) Column-level read access: tenants keep every column except the
-- creator-side ones. Row rules are unchanged. Columns added to these tables
-- later must be granted explicitly.
DO $$
DECLARE
  r record;
  cols text;
BEGIN
  FOR r IN
    SELECT * FROM (VALUES
      ('companies',              ARRAY['approved_by', 'suspended_by', 'deleted_by', 'verified_by', 'oig_exclusion_details']),
      ('clearinghouse_settings', ARRAY['sftp_host', 'sftp_username', 'outbound_folder', 'inbound_folder', 'last_error']),
      ('email_send_log',         ARRAY['resend_email_id', 'error_message'])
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

CREATE OR REPLACE FUNCTION public.creator_companies()
RETURNS SETOF public.companies
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT * FROM public.companies WHERE public.is_system_creator() $$;

CREATE OR REPLACE FUNCTION public.creator_clearinghouse_settings()
RETURNS SETOF public.clearinghouse_settings
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT * FROM public.clearinghouse_settings WHERE public.is_system_creator() $$;

CREATE OR REPLACE FUNCTION public.creator_email_send_log()
RETURNS SETOF public.email_send_log
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT * FROM public.email_send_log WHERE public.is_system_creator() $$;

-- (A) Tenant audit trail: the event stays visible, but when the actor is a
-- system creator the tenant sees "PodDispatch Support" and no account id or IP.
CREATE OR REPLACE FUNCTION public.tenant_audit_logs()
RETURNS SETOF public.audit_logs
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT a.id, a.created_at,
         CASE WHEN sc.user_id IS NOT NULL THEN NULL ELSE a.actor_user_id END,
         CASE WHEN sc.user_id IS NOT NULL THEN 'PodDispatch Support' ELSE a.actor_email END,
         a.action, a.table_name, a.record_id, a.old_data, a.new_data,
         CASE WHEN sc.user_id IS NOT NULL THEN NULL ELSE a.ip_address END,
         a.notes, a.company_id
    FROM public.audit_logs a
    LEFT JOIN public.system_creators sc ON sc.user_id = a.actor_user_id
   WHERE a.company_id = public.get_my_company_id()
     AND (public.is_billing() OR public.is_admin());
$$;

-- Tenants read the audit trail only through tenant_audit_logs(); creators keep
-- direct access through their own policy.
DROP POLICY IF EXISTS "Billing/admin read company audit logs" ON public.audit_logs;

REVOKE ALL ON FUNCTION public.creator_companies() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.creator_clearinghouse_settings() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.creator_email_send_log() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.tenant_audit_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.creator_companies() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.creator_clearinghouse_settings() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.creator_email_send_log() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.tenant_audit_logs() TO authenticated, service_role;