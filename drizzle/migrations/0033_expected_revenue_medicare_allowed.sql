-- Expected revenue = expected PAYMENT. Medicare-class claims use the CMS ambulance
-- fee-schedule allowed amount (base HCPCS + ground mileage A0425 by pickup ZIP);
-- everything else falls back to the billed total, tagged 'billed_charge' (estimate).
-- Mirrors computeExpectedAllowed in src/lib/expected-payment.ts (integer cents,
-- miles in tenths, each line rounded half-up once).
CREATE OR REPLACE FUNCTION public.medicare_expected_allowed(p_hcpcs text[], p_origin_zip text, p_loaded_miles numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'public'
AS $fn$
DECLARE
  z record;
  r record;
  m record;
  v_rate numeric;
  v_cents numeric := 0;
  v_found boolean := false;
  v_rural boolean;
  v_tenths numeric;
  v_first numeric;
BEGIN
  IF p_hcpcs IS NULL OR p_origin_zip IS NULL OR btrim(p_origin_zip) = '' THEN RETURN NULL; END IF;
  -- Air mileage is not modelled here; never return a partial figure.
  IF EXISTS (SELECT 1 FROM unnest(p_hcpcs) x WHERE upper(btrim(x)) IN ('A0435', 'A0436')) THEN RETURN NULL; END IF;

  SELECT zl.carrier, zl.locality, zl.rural_flag, zl.effective_year INTO z
    FROM public.cms_zip_locality zl
   WHERE zl.zip5 = left(btrim(p_origin_zip), 5)
   ORDER BY zl.effective_year DESC LIMIT 1;
  IF NOT FOUND OR z.rural_flag IS NULL OR z.rural_flag NOT IN ('U', 'R', 'B') THEN RETURN NULL; END IF;
  v_rural := z.rural_flag <> 'U';

  FOR r IN
    SELECT DISTINCT ON (upper(f.hcpcs)) f.urban_rate, f.rural_rate, f.rural_lowest_quartile_rate
      FROM public.cms_ambulance_fee_schedule f
     WHERE f.carrier = z.carrier AND f.locality = z.locality AND f.effective_year = z.effective_year
       AND upper(f.hcpcs) <> 'A0425'
       AND upper(f.hcpcs) IN (SELECT upper(btrim(x)) FROM unnest(p_hcpcs) x)
     ORDER BY upper(f.hcpcs)
  LOOP
    v_rate := CASE WHEN z.rural_flag = 'B' THEN COALESCE(r.rural_lowest_quartile_rate, r.rural_rate)
                   WHEN v_rural THEN r.rural_rate
                   ELSE r.urban_rate END;
    IF v_rate IS NOT NULL THEN
      v_cents := v_cents + round(v_rate * 100);
      v_found := true;
    END IF;
  END LOOP;
  IF NOT v_found THEN RETURN NULL; END IF;

  -- Loaded ground mileage (A0425): required for a complete figure.
  IF p_loaded_miles IS NULL OR p_loaded_miles < 0 THEN RETURN NULL; END IF;
  SELECT f.urban_rate, f.rural_rate, f.rural_miles_1_17_rate INTO m
    FROM public.cms_ambulance_fee_schedule f
   WHERE f.carrier = z.carrier AND f.locality = z.locality AND f.effective_year = z.effective_year
     AND upper(f.hcpcs) = 'A0425'
   LIMIT 1;
  IF NOT FOUND THEN RETURN NULL; END IF;
  v_tenths := round(p_loaded_miles * 10);
  IF NOT v_rural THEN
    v_cents := v_cents + round(round(COALESCE(m.urban_rate, 0) * 100) * v_tenths / 10);
  ELSE
    v_first := LEAST(v_tenths, 170);
    v_cents := v_cents
      + round(round(COALESCE(m.rural_miles_1_17_rate, m.rural_rate, 0) * 100) * v_first / 10)
      + round(round(COALESCE(m.rural_rate, 0) * 100) * (v_tenths - v_first) / 10);
  END IF;

  RETURN v_cents / 100;
END;
$fn$;
REVOKE ALL ON FUNCTION public.medicare_expected_allowed(text[], text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.medicare_expected_allowed(text[], text, numeric) TO authenticated, service_role;

COMMENT ON COLUMN public.claim_records.expected_revenue_source IS
  'Where expected_revenue came from. medicare_fee_schedule = CMS ambulance fee-schedule allowed amount (base + loaded mileage). billed_charge = estimate mirroring total_charge (never an underpayment benchmark). NULL with a positive amount = a contracted figure entered deliberately.';

CREATE OR REPLACE FUNCTION public.sync_claim_expected_revenue()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $fn$
DECLARE
  v_allowed numeric;
  v_miles numeric;
BEGIN
  -- Only fill or refresh a figure we own; never overwrite a deliberate one.
  IF NEW.expected_revenue_source IN ('billed_charge', 'medicare_fee_schedule')
     OR (NEW.expected_revenue_source IS NULL AND COALESCE(NEW.expected_revenue, 0) = 0) THEN
    IF COALESCE(NEW.payer_class, public.normalize_payer_class(NEW.payer_type)) = 'medicare'::public.payer_class THEN
      IF NEW.trip_id IS NOT NULL THEN
        SELECT t.loaded_miles INTO v_miles
          FROM public.trip_records t
         WHERE t.id = NEW.trip_id AND t.company_id = NEW.company_id;
      END IF;
      IF v_miles IS NULL AND NEW.odometer_at_scene IS NOT NULL AND NEW.odometer_at_destination IS NOT NULL THEN
        v_miles := NEW.odometer_at_destination - NEW.odometer_at_scene;
      END IF;
      v_allowed := public.medicare_expected_allowed(NEW.hcpcs_codes, NEW.origin_zip, v_miles);
    END IF;

    IF COALESCE(v_allowed, 0) > 0 THEN
      NEW.expected_revenue := v_allowed;
      NEW.expected_revenue_source := 'medicare_fee_schedule';
    ELSIF COALESCE(NEW.total_charge, 0) > 0 THEN
      NEW.expected_revenue := NEW.total_charge;
      NEW.expected_revenue_source := 'billed_charge';
    ELSE
      NEW.expected_revenue := 0;
      NEW.expected_revenue_source := NULL;
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
REVOKE ALL ON FUNCTION public.sync_claim_expected_revenue() FROM PUBLIC, anon, authenticated;

-- Refresh existing claims onto the new basis (fires the trigger above; the
-- figure is display/benchmark only and changes no charge or claim output).
UPDATE public.claim_records
   SET expected_revenue_source = 'billed_charge'
 WHERE expected_revenue_source = 'billed_charge';