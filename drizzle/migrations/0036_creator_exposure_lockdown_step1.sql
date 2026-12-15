-- Creator-side exposure audit, step 1 (access rules only).

-- (1) Verification snapshots hold the approving creator's email, account id and
-- internal notes. No tenant screen reads them; creators keep full access.
DROP POLICY IF EXISTS "Owner reads own verification" ON public.company_verifications;

-- (4) Founding slots are claimed only by server functions (service role).
REVOKE ALL ON FUNCTION public.try_claim_founding_slot() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.try_claim_founding_slot() TO service_role;

-- (5) Maintenance jobs run from the scheduler (database owner) only.
REVOKE ALL ON FUNCTION public.run_daily_proactive_alerts() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_biller_tasks() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_pcs_expiration_alerts() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.generate_rsnat_auth_alerts() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.purge_old_crew_locations() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_daily_proactive_alerts() TO service_role;
GRANT EXECUTE ON FUNCTION public.generate_biller_tasks() TO service_role;
GRANT EXECUTE ON FUNCTION public.generate_pcs_expiration_alerts() TO service_role;
GRANT EXECUTE ON FUNCTION public.generate_rsnat_auth_alerts() TO service_role;
GRANT EXECUTE ON FUNCTION public.purge_old_crew_locations() TO service_role;

-- (11) Yes/no helpers about other companies or users: no signed-out access.
-- Signed-in access stays because access rules and the crew app call them.
REVOKE ALL ON FUNCTION public.is_protected_record(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.is_user_owner_of_company(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crew_assignable(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.crew_assignable_for_role(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.sandbox_cert_bypass(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_protected_record(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_user_owner_of_company(uuid, uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crew_assignable(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.crew_assignable_for_role(uuid, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.sandbox_cert_bypass(uuid, uuid) TO authenticated, service_role;