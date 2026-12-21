CREATE TABLE public.clearinghouse_remittance_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  filename text NOT NULL UNIQUE,
  content_sha256 text NOT NULL UNIQUE,
  raw_content text NOT NULL,
  transaction_count integer NOT NULL DEFAULT 0,
  routed_count integer NOT NULL DEFAULT 0,
  posted_claims integer NOT NULL DEFAULT 0,
  quarantined_claims integer NOT NULL DEFAULT 0,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  parse_error text,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE public.clearinghouse_remittance_inbox IS 'Platform-wide inbox of 835 files from the single Office Ally account. Creator-only; companies only ever see their own transactions via remittance_files.';
GRANT SELECT ON public.clearinghouse_remittance_inbox TO authenticated;
GRANT ALL ON public.clearinghouse_remittance_inbox TO service_role;
ALTER TABLE public.clearinghouse_remittance_inbox ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Creators view the remittance inbox" ON public.clearinghouse_remittance_inbox
  FOR SELECT TO authenticated USING ((select public.is_system_creator()));

ALTER TABLE public.remittance_files
  ADD COLUMN inbound_file_id uuid REFERENCES public.clearinghouse_remittance_inbox(id) ON DELETE SET NULL,
  ADD COLUMN inbound_transaction_index integer;
CREATE UNIQUE INDEX remittance_files_inbound_tx_key
  ON public.remittance_files (inbound_file_id, inbound_transaction_index) WHERE inbound_file_id IS NOT NULL;

ALTER TABLE public.remittance_quarantine
  ADD COLUMN inbound_file_id uuid REFERENCES public.clearinghouse_remittance_inbox(id) ON DELETE SET NULL,
  ADD COLUMN inbound_transaction_index integer;
CREATE INDEX remittance_quarantine_inbound_idx ON public.remittance_quarantine (inbound_file_id) WHERE inbound_file_id IS NOT NULL;

ALTER TABLE public.vendor_clearinghouse_settings
  ADD COLUMN sftp_host text,
  ADD COLUMN sftp_username text,
  ADD COLUMN connection_active boolean NOT NULL DEFAULT false,
  ADD COLUMN last_receive_at timestamptz,
  ADD COLUMN last_error text;

UPDATE public.vendor_clearinghouse_settings v
   SET sftp_host = s.sftp_host,
       sftp_username = s.sftp_username,
       connection_active = EXISTS (SELECT 1 FROM public.claim_submission_queue q WHERE q.status = 'submitted')
  FROM (SELECT sftp_host, sftp_username FROM public.clearinghouse_settings
         WHERE is_configured AND sftp_username IS NOT NULL ORDER BY updated_at DESC LIMIT 1) s
 WHERE v.sftp_username IS NULL;

-- What a tenant may know: is the platform connection on, is MY company approved.
CREATE OR REPLACE FUNCTION public.electronic_billing_status()
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN
    jsonb_build_object('connection_active', false, 'company_approved', false, 'eligibility_available', false)
  ELSE jsonb_build_object(
    'connection_active', COALESCE((SELECT v.connection_active FROM public.vendor_clearinghouse_settings v ORDER BY v.created_at LIMIT 1), false),
    'company_approved', COALESCE((SELECT c.onboarding_status = 'active' AND c.deleted_at IS NULL
                                     FROM public.companies c WHERE c.id = public.get_my_company_id()), false),
    'eligibility_available', COALESCE((SELECT v.connection_active
                                         AND COALESCE(CASE WHEN v.test_mode THEN v.eligibility_rest_url_test ELSE v.eligibility_rest_url_prod END, '') <> ''
                                         FROM public.vendor_clearinghouse_settings v ORDER BY v.created_at LIMIT 1), false)
  ) END;
$$;
REVOKE EXECUTE ON FUNCTION public.electronic_billing_status() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.electronic_billing_status() TO authenticated, service_role;

-- Retire the per-company connection tables: no owner access any more.
DROP POLICY IF EXISTS "Owners can insert clearinghouse settings" ON public.clearinghouse_settings;
DROP POLICY IF EXISTS "Owners can update clearinghouse settings" ON public.clearinghouse_settings;
DROP POLICY IF EXISTS "Owners can view clearinghouse settings" ON public.clearinghouse_settings;
CREATE POLICY "Creators view retired clearinghouse settings" ON public.clearinghouse_settings
  FOR SELECT TO authenticated USING ((select public.is_system_creator()));
DROP POLICY IF EXISTS "System creators can read clearinghouse credentials" ON public.clearinghouse_credentials;
COMMENT ON TABLE public.clearinghouse_settings IS 'DEPRECATED: replaced by the single creator-held connection on vendor_clearinghouse_settings';
COMMENT ON TABLE public.clearinghouse_credentials IS 'DEPRECATED: per-company passwords are no longer stored; the platform login is a backend secret';