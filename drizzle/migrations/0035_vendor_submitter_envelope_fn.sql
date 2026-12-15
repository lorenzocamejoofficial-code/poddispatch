-- Owners/billers generate 837P files in the browser, but vendor_clearinghouse_settings
-- is readable by system creators only, so the export saw an "unconfigured" vendor.
-- Expose ONLY the envelope fields that are printed in every 837P (ISA/GS/NM1*41/PER,
-- NM1*40) through a narrow function; the table policies stay creator-only.
CREATE OR REPLACE FUNCTION public.get_vendor_submitter_envelope()
RETURNS TABLE (
  submitter_id text,
  submitter_name text,
  contact_name text,
  contact_phone text,
  receiver_id text,
  receiver_name text,
  test_mode boolean
)
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  SELECT v.submitter_id, v.submitter_name, v.contact_name, v.contact_phone,
         v.receiver_id, v.receiver_name,
         -- The vendor test flag is a creator-only diagnostic.
         CASE WHEN public.is_system_creator() THEN v.test_mode ELSE NULL END
    FROM public.vendor_clearinghouse_settings v
   WHERE auth.uid() IS NOT NULL
     AND (public.is_billing() OR public.is_system_creator())
   ORDER BY v.created_at
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.get_vendor_submitter_envelope() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_vendor_submitter_envelope() TO authenticated, service_role;