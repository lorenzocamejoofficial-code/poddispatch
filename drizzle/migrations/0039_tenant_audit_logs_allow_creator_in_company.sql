-- Creators working inside a company (simulation) use the same tenant audit read,
-- still scoped to that one company and still masked.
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
     AND (public.is_billing() OR public.is_admin() OR public.is_system_creator());
$$;