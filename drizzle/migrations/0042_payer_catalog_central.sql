CREATE TABLE public.payer_catalog (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payer_name text NOT NULL CHECK (length(btrim(payer_name)) BETWEEN 1 AND 200),
  payer_class text CHECK (payer_class IS NULL OR payer_class IN ('medicare','medicaid','commercial','facility')),
  oa_payer_id text NOT NULL CHECK (length(btrim(oa_payer_id)) BETWEEN 1 AND 40),
  claim_filing_indicator text CHECK (claim_filing_indicator IS NULL OR claim_filing_indicator = ANY (ARRAY['MB','MA','MC','CI','16','BL','HM','WC','AM','CH','VA','ZZ'])),
  filing_indicator_needs_confirmation boolean NOT NULL DEFAULT false,
  is_class_default boolean NOT NULL DEFAULT false,
  aliases text[] NOT NULL DEFAULT '{}',
  enrollment_required boolean NOT NULL DEFAULT false,
  timely_filing_days integer CHECK (timely_filing_days IS NULL OR timely_filing_days > 0),
  source text NOT NULL DEFAULT 'manual',
  verified_at timestamptz,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT payer_catalog_default_needs_setup CHECK (NOT is_class_default OR (payer_class IS NOT NULL AND claim_filing_indicator IS NOT NULL))
);
COMMENT ON TABLE public.payer_catalog IS 'Central, creator-owned payer -> Office Ally payer ID -> claim filing indicator mapping shared by every company (single-submitter model). Per-company enrollment lives in customer_payer_enrollments.';

CREATE UNIQUE INDEX payer_catalog_id_name_key ON public.payer_catalog (upper(btrim(oa_payer_id)), lower(btrim(payer_name)));
CREATE UNIQUE INDEX payer_catalog_one_default_per_class ON public.payer_catalog (payer_class) WHERE is_class_default AND is_active;
CREATE INDEX payer_catalog_billable_idx ON public.payer_catalog (payer_name, id) WHERE is_active AND claim_filing_indicator IS NOT NULL;
CREATE INDEX payer_catalog_name_idx ON public.payer_catalog (payer_name, id);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.payer_catalog TO authenticated;
GRANT ALL ON public.payer_catalog TO service_role;
ALTER TABLE public.payer_catalog ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Signed-in users can read the payer catalog" ON public.payer_catalog
  FOR SELECT TO authenticated USING (true);
CREATE POLICY "Creators add catalog payers" ON public.payer_catalog
  FOR INSERT TO authenticated WITH CHECK ((select public.is_system_creator()));
CREATE POLICY "Creators edit catalog payers" ON public.payer_catalog
  FOR UPDATE TO authenticated USING ((select public.is_system_creator())) WITH CHECK ((select public.is_system_creator()));
CREATE POLICY "Creators remove catalog payers" ON public.payer_catalog
  FOR DELETE TO authenticated USING ((select public.is_system_creator()));

CREATE TRIGGER trg_payer_catalog_updated_at BEFORE UPDATE ON public.payer_catalog
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

INSERT INTO public.payer_catalog
  (payer_name, payer_class, oa_payer_id, claim_filing_indicator, filing_indicator_needs_confirmation, is_class_default, enrollment_required, source, verified_at)
VALUES
  ('Medicare Georgia', 'medicare', '10202', 'MB', false, true,  true,  'office_ally_payer_list', now()),
  ('Medicaid Georgia', 'medicaid', '77034', 'MC', false, true,  true,  'office_ally_payer_list', now()),
  ('Amerigroup (GA, NM, DC)', 'medicaid', '26375', 'MC', true, false, false, 'office_ally_payer_list', now()),
  ('Peach State Health Plan (Centene)', 'medicaid', '68069', 'MC', true, false, false, 'office_ally_payer_list', now()),
  ('CareSource of Georgia', 'medicaid', 'GACS1', 'MC', true, false, false, 'office_ally_payer_list', now());

-- Creator-only batch import of Office Ally's payer list. Never overwrites a
-- filing indicator, class, default flag or other names already set.
CREATE OR REPLACE FUNCTION public.import_payer_catalog(p_rows jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_inserted integer := 0;
  v_updated integer := 0;
  v_skipped integer := 0;
BEGIN
  IF NOT public.is_system_creator() THEN
    RAISE EXCEPTION 'Only the platform creator can import the payer list';
  END IF;
  IF p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array' THEN
    RAISE EXCEPTION 'Payer rows must be a list';
  END IF;
  IF jsonb_array_length(p_rows) > 1000 THEN
    RAISE EXCEPTION 'Send at most 1000 payer rows per batch';
  END IF;

  WITH parsed AS (
    SELECT btrim(r->>'payer_name') AS payer_name,
           btrim(r->>'oa_payer_id') AS oa_payer_id,
           COALESCE((r->>'enrollment_required')::boolean, false) AS enrollment_required
    FROM jsonb_array_elements(p_rows) r
  ), valid AS (
    SELECT DISTINCT ON (upper(oa_payer_id), lower(payer_name)) payer_name, oa_payer_id, enrollment_required
    FROM parsed
    WHERE payer_name IS NOT NULL AND oa_payer_id IS NOT NULL
      AND length(payer_name) BETWEEN 1 AND 200 AND length(oa_payer_id) BETWEEN 1 AND 40
    ORDER BY upper(oa_payer_id), lower(payer_name), enrollment_required DESC
  ), up AS (
    INSERT INTO public.payer_catalog (payer_name, oa_payer_id, enrollment_required, source, verified_at)
    SELECT payer_name, oa_payer_id, enrollment_required, 'office_ally_payer_list', now() FROM valid
    ON CONFLICT (upper(btrim(oa_payer_id)), lower(btrim(payer_name)))
    DO UPDATE SET enrollment_required = EXCLUDED.enrollment_required,
                  source = 'office_ally_payer_list',
                  verified_at = now()
    RETURNING (xmax = 0) AS was_insert
  )
  SELECT count(*) FILTER (WHERE was_insert), count(*) FILTER (WHERE NOT was_insert)
    INTO v_inserted, v_updated FROM up;

  v_skipped := jsonb_array_length(p_rows) - v_inserted - v_updated;
  RETURN jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'skipped', v_skipped);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.import_payer_catalog(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.import_payer_catalog(jsonb) TO authenticated, service_role;

-- Per-company enrollment now points at the shared catalog payer.
ALTER TABLE public.customer_payer_enrollments
  ADD COLUMN catalog_payer_id uuid REFERENCES public.payer_catalog(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX customer_payer_enrollments_company_catalog_key
  ON public.customer_payer_enrollments (company_id, catalog_payer_id);
CREATE INDEX customer_payer_enrollments_catalog_idx ON public.customer_payer_enrollments (catalog_payer_id);
COMMENT ON COLUMN public.customer_payer_enrollments.payer_id IS 'DEPRECATED: replaced by catalog_payer_id (central payer_catalog)';
GRANT SELECT, INSERT, UPDATE, DELETE ON public.customer_payer_enrollments TO authenticated;
GRANT ALL ON public.customer_payer_enrollments TO service_role;

DROP POLICY IF EXISTS cpe_insert ON public.customer_payer_enrollments;
DROP POLICY IF EXISTS cpe_update ON public.customer_payer_enrollments;
DROP POLICY IF EXISTS cpe_delete ON public.customer_payer_enrollments;
CREATE POLICY cpe_insert ON public.customer_payer_enrollments
  FOR INSERT TO authenticated WITH CHECK ((select public.is_system_creator()));
CREATE POLICY cpe_update ON public.customer_payer_enrollments
  FOR UPDATE TO authenticated USING ((select public.is_system_creator())) WITH CHECK ((select public.is_system_creator()));
CREATE POLICY cpe_delete ON public.customer_payer_enrollments
  FOR DELETE TO authenticated USING ((select public.is_system_creator()));

-- Chosen plan on the patient chart and its snapshot on the claim.
ALTER TABLE public.patients
  ADD COLUMN primary_catalog_payer_id uuid REFERENCES public.payer_catalog(id) ON DELETE SET NULL,
  ADD COLUMN secondary_catalog_payer_id uuid REFERENCES public.payer_catalog(id) ON DELETE SET NULL;
ALTER TABLE public.claim_records
  ADD COLUMN catalog_payer_id uuid REFERENCES public.payer_catalog(id) ON DELETE SET NULL;
CREATE INDEX patients_primary_catalog_payer_idx ON public.patients (primary_catalog_payer_id) WHERE primary_catalog_payer_id IS NOT NULL;
CREATE INDEX patients_secondary_catalog_payer_idx ON public.patients (secondary_catalog_payer_id) WHERE secondary_catalog_payer_id IS NOT NULL;
CREATE INDEX claim_records_catalog_payer_idx ON public.claim_records (catalog_payer_id) WHERE catalog_payer_id IS NOT NULL;

COMMENT ON COLUMN public.payer_directory.oa_payer_id IS 'DEPRECATED: replaced by payer_catalog.oa_payer_id';
COMMENT ON COLUMN public.payer_directory.claim_filing_indicator IS 'DEPRECATED: replaced by payer_catalog.claim_filing_indicator';

CREATE OR REPLACE FUNCTION public.set_claim_catalog_payer()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
BEGIN
  -- Primary claims take the plan chosen on the patient chart. Downstream
  -- (secondary/tertiary) claims carry whatever their creator set.
  IF NEW.catalog_payer_id IS NULL AND NEW.original_claim_id IS NULL AND NEW.patient_id IS NOT NULL THEN
    SELECT p.primary_catalog_payer_id INTO NEW.catalog_payer_id
    FROM public.patients p
    WHERE p.id = NEW.patient_id AND p.company_id = NEW.company_id;
  END IF;
  IF NEW.catalog_payer_id IS NOT NULL THEN
    SELECT c.payer_name INTO v_name FROM public.payer_catalog c WHERE c.id = NEW.catalog_payer_id;
    IF v_name IS NOT NULL THEN
      NEW.payer_name := v_name;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_claim_catalog_payer BEFORE INSERT ON public.claim_records
  FOR EACH ROW EXECUTE FUNCTION public.set_claim_catalog_payer();

CREATE OR REPLACE FUNCTION public.sync_patient_plan_to_unsent_claims()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text;
BEGIN
  IF NEW.primary_catalog_payer_id IS DISTINCT FROM OLD.primary_catalog_payer_id THEN
    SELECT c.payer_name INTO v_name FROM public.payer_catalog c WHERE c.id = NEW.primary_catalog_payer_id;
    UPDATE public.claim_records cr
       SET catalog_payer_id = NEW.primary_catalog_payer_id,
           payer_name = COALESCE(v_name, NEW.primary_payer, cr.payer_name)
     WHERE cr.patient_id = NEW.id
       AND cr.company_id = NEW.company_id
       AND cr.original_claim_id IS NULL
       AND cr.submitted_at IS NULL
       AND cr.status IN ('needs_review','ready_to_bill','needs_correction','pending','blocked_payer_mapping');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trg_patient_plan_to_unsent_claims AFTER UPDATE OF primary_catalog_payer_id ON public.patients
  FOR EACH ROW EXECUTE FUNCTION public.sync_patient_plan_to_unsent_claims();

REVOKE EXECUTE ON FUNCTION public.set_claim_catalog_payer() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_patient_plan_to_unsent_claims() FROM public, anon, authenticated;