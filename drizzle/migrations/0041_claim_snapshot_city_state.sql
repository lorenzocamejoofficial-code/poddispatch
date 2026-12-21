-- City and state of a one-line US address, for the structured claim columns.
-- Mirrors the two comma formats of parseAddressString (transport-address-core.ts)
-- that carry a ZIP: "street, city, ST 12345" and "street, city ST 12345".
-- Returns no row when the text does not match or the state is not a US state,
-- so nothing is guessed. Keep in sync with the TypeScript parser.
CREATE OR REPLACE FUNCTION public.address_city_state(_addr text)
 RETURNS TABLE(city text, state text)
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $fn$
DECLARE
  m text[];
BEGIN
  IF _addr IS NULL OR btrim(_addr) = '' THEN RETURN; END IF;
  m := regexp_match(_addr, '^(.+?),\s*(.+?),\s*([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$');
  IF m IS NULL THEN
    m := regexp_match(_addr, '^(.+?),\s*(.+?)\s+([A-Za-z]{2})\s+(\d{5}(?:-\d{4})?)$');
  END IF;
  IF m IS NULL THEN RETURN; END IF;
  city := btrim(m[2]);
  state := upper(m[3]);
  IF city = '' OR state NOT IN (
    'AL','AK','AZ','AR','CA','CO','CT','DE','FL','GA','HI','ID','IL','IN','IA',
    'KS','KY','LA','ME','MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ',
    'NM','NY','NC','ND','OH','OK','OR','PA','RI','SC','SD','TN','TX','UT','VT',
    'VA','WA','WV','WI','WY','DC') THEN
    RETURN;
  END IF;
  RETURN NEXT;
END;
$fn$;

REVOKE ALL ON FUNCTION public.address_city_state(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.address_city_state(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.auto_create_claim_on_pcr_submit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_payer_type text;
  v_payer_class public.payer_class;
  v_leg_payer text;
  v_patient_payer text;
  v_rate_flag text;
  v_rate_found boolean := false;
  v_member_id  text;
  v_leg        record;
  v_origin_addr text;
  v_dest_addr text;
  v_origin_zip text;
  v_dest_zip text;
  v_pcs_on_file boolean;
  v_auth_number text;
  v_pcs_physician_name text;
  v_pcs_physician_npi text;
  v_pcs_cert_date date;
  v_patient_bariatric boolean := false;
  v_rate record;
  v_base_charge numeric := 0;
  v_mileage_charge numeric := 0;
  v_extras_charge numeric := 0;
  v_total_charge numeric := 0;
  v_hcpcs text;
  v_hcpcs_codes text[];
  v_origin_mod text;
  v_dest_mod text;
  v_modifiers text[];
  v_origin_fac_type text;
  v_origin_fac_subtype text;
  v_dest_fac_type text;
  v_dest_fac_subtype text;
  v_payer_name text;
  v_leg_pickup_fac uuid;
  v_leg_dest_fac uuid;
  v_fac_addr text;
  v_fac_zip text;
  v_origin_city text;
  v_origin_state text;
  v_dest_city text;
  v_dest_state text;
  v_sqlstate text;
  v_errmsg text;
BEGIN
  IF NEW.pcr_status IS DISTINCT FROM 'submitted' THEN RETURN NEW; END IF;
  IF OLD.pcr_status IS NOT DISTINCT FROM NEW.pcr_status THEN RETURN NEW; END IF;

  BEGIN
    -- RSNAT UTN (SSA 1834(l)(16); CMS RSNAT Prior Authorization Model): copy
    -- patients.prior_auth_utn into claim_records.auth_number exactly like the
    -- Billing-page build, so the 837P emits it as REF*G1 without a manual refresh.
    IF NEW.patient_id IS NOT NULL THEN
      SELECT p.primary_payer, lower(trim(COALESCE(p.primary_payer, 'default'))), p.member_id,
             COALESCE(p.pcs_on_file, false), COALESCE(p.bariatric, false),
             NULLIF(btrim(p.prior_auth_utn), ''),
             NULLIF(btrim(p.pcs_physician_name), ''), NULLIF(btrim(p.pcs_physician_npi), ''), p.pcs_signed_date
        INTO v_patient_payer, v_payer_type, v_member_id, v_pcs_on_file, v_patient_bariatric, v_auth_number,
             v_pcs_physician_name, v_pcs_physician_npi, v_pcs_cert_date
        FROM public.patients p WHERE p.id = NEW.patient_id;
    END IF;

    IF (v_payer_type IS NULL OR v_member_id IS NULL) AND NEW.leg_id IS NOT NULL THEN
      SELECT oneoff_primary_payer, oneoff_member_id, oneoff_pickup_address
        INTO v_leg FROM public.scheduling_legs WHERE id = NEW.leg_id;
      v_leg_payer := v_leg.oneoff_primary_payer;
      IF v_payer_type IS NULL THEN v_payer_type := lower(trim(COALESCE(v_leg.oneoff_primary_payer, 'default'))); END IF;
      IF v_member_id IS NULL THEN v_member_id := v_leg.oneoff_member_id; END IF;
    END IF;

    IF NEW.member_id IS NOT NULL AND length(trim(NEW.member_id)) > 0 THEN v_member_id := NEW.member_id; END IF;
    IF NEW.primary_payer IS NOT NULL AND length(trim(NEW.primary_payer)) > 0 THEN v_payer_type := lower(trim(NEW.primary_payer)); END IF;

    -- PCS details only travel with a PCS that is actually on file.
    IF NOT COALESCE(v_pcs_on_file, false) THEN
      v_pcs_physician_name := NULL; v_pcs_physician_npi := NULL; v_pcs_cert_date := NULL;
    END IF;

    v_payer_type := lower(trim(COALESCE(v_payer_type, 'default')));
    IF v_payer_type = '' THEN v_payer_type := 'default'; END IF;

    v_origin_addr := NEW.pickup_location;
    v_dest_addr   := NEW.destination_location;
    v_origin_zip := substring(coalesce(v_origin_addr, '') from '\d{5}');
    v_dest_zip   := substring(coalesce(v_dest_addr, '') from '\d{5}');

    IF NEW.pickup_location IS NOT NULL AND btrim(NEW.pickup_location) <> '' THEN
      SELECT f.facility_type, f.dialysis_subtype
        INTO v_origin_fac_type, v_origin_fac_subtype
        FROM public.facilities f
       WHERE f.company_id = NEW.company_id
         AND lower(btrim(f.name)) = lower(btrim(NEW.pickup_location))
       LIMIT 1;
    END IF;
    IF NEW.destination_location IS NOT NULL AND btrim(NEW.destination_location) <> '' THEN
      SELECT f.facility_type, f.dialysis_subtype
        INTO v_dest_fac_type, v_dest_fac_subtype
        FROM public.facilities f
       WHERE f.company_id = NEW.company_id
         AND lower(btrim(f.name)) = lower(btrim(NEW.destination_location))
       LIMIT 1;
    END IF;

    -- Address snapshot (837P Loops 2310E/2310F need street, city, state, ZIP).
    -- When the trip text carries no ZIP (it is only a facility name), store the
    -- facility's real address: the facility linked on the run first, then an
    -- exact name match in the same company. Trip text that already holds a ZIP
    -- is kept exactly as before. Mirror of src/lib/claim-transport-address.ts.
    IF NEW.leg_id IS NOT NULL THEN
      SELECT sl.pickup_facility_id, sl.destination_facility_id
        INTO v_leg_pickup_fac, v_leg_dest_fac
        FROM public.scheduling_legs sl WHERE sl.id = NEW.leg_id;
    END IF;
    IF v_origin_zip IS NULL THEN
      v_fac_addr := NULL;
      SELECT f.address INTO v_fac_addr FROM public.facilities f
       WHERE f.company_id = NEW.company_id
         AND (f.id = v_leg_pickup_fac
              OR (NEW.pickup_location IS NOT NULL AND btrim(NEW.pickup_location) <> ''
                  AND lower(btrim(f.name)) = lower(btrim(NEW.pickup_location))))
       ORDER BY (f.id = v_leg_pickup_fac) DESC NULLS LAST LIMIT 1;
      v_fac_zip := substring(coalesce(v_fac_addr, '') from '(\d{5})(?:-\d{4})?\s*$');
      IF v_fac_zip IS NOT NULL THEN v_origin_addr := btrim(v_fac_addr); v_origin_zip := v_fac_zip; END IF;
    END IF;
    IF v_dest_zip IS NULL THEN
      v_fac_addr := NULL;
      SELECT f.address INTO v_fac_addr FROM public.facilities f
       WHERE f.company_id = NEW.company_id
         AND (f.id = v_leg_dest_fac
              OR (NEW.destination_location IS NOT NULL AND btrim(NEW.destination_location) <> ''
                  AND lower(btrim(f.name)) = lower(btrim(NEW.destination_location))))
       ORDER BY (f.id = v_leg_dest_fac) DESC NULLS LAST LIMIT 1;
      v_fac_zip := substring(coalesce(v_fac_addr, '') from '(\d{5})(?:-\d{4})?\s*$');
      IF v_fac_zip IS NOT NULL THEN v_dest_addr := btrim(v_fac_addr); v_dest_zip := v_fac_zip; END IF;
    END IF;

    -- Structured city / state for the snapshot, parsed from the stored address
    -- (mirror of parseAddressString's comma formats). NULL when the address
    -- does not parse cleanly: readers then parse the address text themselves.
    SELECT a.city, a.state INTO v_origin_city, v_origin_state FROM public.address_city_state(v_origin_addr) a;
    SELECT a.city, a.state INTO v_dest_city, v_dest_state FROM public.address_city_state(v_dest_addr) a;

    -- Payer name as written on the trip, the patient chart or the one-off run,
    -- so the payer directory can match by name and not only by payer type.
    v_payer_name := NULLIF(btrim(COALESCE(NULLIF(btrim(NEW.primary_payer), ''),
                                          NULLIF(btrim(v_patient_payer), ''),
                                          NULLIF(btrim(v_leg_payer), ''))), '');

    v_hcpcs := public.derive_ambulance_hcpcs(NEW.service_level, COALESCE(NEW.is_emergency_pcr, false));
    -- Mirror of computeHcpcsCodes (billing-utils.ts): a ground base code with
    -- loaded miles always carries the A0425 mileage line, base code first.
    v_hcpcs_codes := ARRAY[v_hcpcs];
    IF COALESCE(NEW.loaded_miles, 0) > 0 THEN
      v_hcpcs_codes := v_hcpcs_codes || 'A0425'::text;
    END IF;
    v_origin_mod := public.derive_ambulance_modifier_letter(NEW.origin_type, v_origin_fac_type, v_origin_fac_subtype);
    v_dest_mod   := public.derive_ambulance_modifier_letter(NEW.destination_type, v_dest_fac_type, v_dest_fac_subtype);
    v_modifiers := ARRAY[v_origin_mod || v_dest_mod];

    -- Stage 5: payer_class decides pricing (trip > patient > one-off leg).
    v_payer_class := coalesce(NEW.payer_class,
                              public.normalize_payer_class(NEW.primary_payer),
                              public.normalize_payer_class(v_patient_payer),
                              public.normalize_payer_class(v_leg_payer));

    IF v_payer_class IS NULL THEN
      SELECT * INTO v_rate FROM public.charge_master cm
       WHERE cm.company_id = NEW.company_id AND lower(btrim(cm.payer_type)) = 'default'
       ORDER BY cm.updated_at DESC NULLS LAST LIMIT 1;
      v_rate_found := FOUND;
      v_rate_flag := 'no_payer: no payer recorded on trip or patient - priced at default rate, needs review';
      IF NOT v_rate_found THEN v_rate_flag := 'no_payer: no payer recorded and no default rate row - charges are $0'; END IF;
    ELSE
      SELECT * INTO v_rate FROM public.charge_master cm
       WHERE cm.company_id = NEW.company_id
         AND public.normalize_payer_class(cm.payer_type) = v_payer_class
       ORDER BY cm.updated_at DESC NULLS LAST LIMIT 1;
      v_rate_found := FOUND;
      IF NOT v_rate_found THEN
        -- Never silently fall back to the default rate.
        v_rate_flag := 'missing_rate: no ' || v_payer_class::text || ' rate in charge master - charges are $0 until a rate is added';
      END IF;
    END IF;

    IF v_rate_found THEN
      v_base_charge := COALESCE(v_rate.base_rate, 0);
      v_mileage_charge := COALESCE(v_rate.mileage_rate, 0) * COALESCE(NEW.loaded_miles, 0);
      v_total_charge := v_base_charge + v_mileage_charge + v_extras_charge;
    END IF;

    -- Every new claim starts in needs_review; only the TypeScript readiness
    -- gate may promote it to ready_to_bill once it is provably clean.
    INSERT INTO public.claim_records (
      trip_id, patient_id, run_date, company_id, origin_type, destination_type,
      origin_address, origin_zip, destination_address, destination_zip,
      origin_city, origin_state, destination_city, destination_state,
      pcs_document_on_file, payer_type, payer_name, member_id, icd10_codes,
      has_emergency_event, chief_complaint, primary_impression, medical_necessity_reason,
      service_level, status, base_charge, mileage_charge, extras_charge, total_charge,
      hcpcs_codes, hcpcs_modifiers, is_simulated, simulation_run_id,
      payer_class, rate_flag, auth_number,
      pcs_physician_name, pcs_physician_npi, pcs_certification_date
    ) VALUES (
      NEW.id, NEW.patient_id, NEW.run_date, NEW.company_id, NEW.origin_type, NEW.destination_type,
      v_origin_addr, v_origin_zip, v_dest_addr, v_dest_zip,
      v_origin_city, v_origin_state, v_dest_city, v_dest_state,
      COALESCE(v_pcs_on_file, false), v_payer_type, v_payer_name, v_member_id, NEW.icd10_codes,
      COALESCE(NEW.is_emergency_pcr, false),
      NEW.chief_complaint, NEW.primary_impression, NEW.medical_necessity_reason,
      NEW.service_level, 'needs_review'::claim_status,
      v_base_charge, v_mileage_charge, v_extras_charge, v_total_charge,
      v_hcpcs_codes, v_modifiers,
      COALESCE(NEW.is_simulated, false), NEW.simulation_run_id,
      v_payer_class, v_rate_flag, v_auth_number,
      v_pcs_physician_name, v_pcs_physician_npi, v_pcs_cert_date
    )
    ON CONFLICT (trip_id) WHERE trip_id IS NOT NULL AND original_claim_id IS NULL
    DO UPDATE SET
      icd10_codes = EXCLUDED.icd10_codes, member_id = EXCLUDED.member_id,
      payer_type = EXCLUDED.payer_type,
      -- A payer name the biller already set on the claim wins over the chart.
      payer_name = COALESCE(public.claim_records.payer_name, EXCLUDED.payer_name),
      payer_class = EXCLUDED.payer_class, rate_flag = EXCLUDED.rate_flag,
      origin_type = EXCLUDED.origin_type,
      destination_type = EXCLUDED.destination_type, origin_address = EXCLUDED.origin_address,
      origin_zip = EXCLUDED.origin_zip, destination_address = EXCLUDED.destination_address,
      destination_zip = EXCLUDED.destination_zip,
      origin_city = EXCLUDED.origin_city, origin_state = EXCLUDED.origin_state,
      destination_city = EXCLUDED.destination_city, destination_state = EXCLUDED.destination_state,
      pcs_document_on_file = EXCLUDED.pcs_document_on_file,
      has_emergency_event = EXCLUDED.has_emergency_event, chief_complaint = EXCLUDED.chief_complaint,
      primary_impression = EXCLUDED.primary_impression, medical_necessity_reason = EXCLUDED.medical_necessity_reason,
      service_level = EXCLUDED.service_level, base_charge = EXCLUDED.base_charge,
      mileage_charge = EXCLUDED.mileage_charge, extras_charge = EXCLUDED.extras_charge,
      total_charge = EXCLUDED.total_charge,
      hcpcs_codes = CASE WHEN COALESCE(public.claim_records.hcpcs_manually_set, false)
                         THEN public.claim_records.hcpcs_codes ELSE EXCLUDED.hcpcs_codes END,
      hcpcs_modifiers = CASE WHEN COALESCE(public.claim_records.hcpcs_manually_set, false)
                             THEN public.claim_records.hcpcs_modifiers ELSE EXCLUDED.hcpcs_modifiers END,
      is_simulated = EXCLUDED.is_simulated,
      simulation_run_id = COALESCE(EXCLUDED.simulation_run_id, public.claim_records.simulation_run_id),
      -- Keep a manually entered authorization number when the chart has no UTN.
      auth_number = COALESCE(EXCLUDED.auth_number, public.claim_records.auth_number),
      -- A PCS value the biller already entered on the claim wins over the chart.
      pcs_physician_name = COALESCE(public.claim_records.pcs_physician_name, EXCLUDED.pcs_physician_name),
      pcs_physician_npi = COALESCE(public.claim_records.pcs_physician_npi, EXCLUDED.pcs_physician_npi),
      pcs_certification_date = COALESCE(public.claim_records.pcs_certification_date, EXCLUDED.pcs_certification_date),
      updated_at = now();

    UPDATE public.trip_records
       SET claim_creation_status = 'created',
           status = CASE WHEN status = 'completed'::public.trip_status
                         THEN 'ready_for_billing'::public.trip_status
                         ELSE status END
     WHERE id = NEW.id;

  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS v_sqlstate = RETURNED_SQLSTATE, v_errmsg = MESSAGE_TEXT;
    RAISE WARNING 'auto_create_claim_on_pcr_submit failed for trip %: %', NEW.id, v_errmsg;
    BEGIN
      UPDATE public.trip_records SET claim_creation_status = 'failed' WHERE id = NEW.id;
      INSERT INTO public.claim_creation_failures (trip_id, company_id, error_message, sqlstate)
      VALUES (NEW.id, NEW.company_id, v_errmsg, v_sqlstate);
    EXCEPTION WHEN OTHERS THEN
      RAISE WARNING 'claim_creation_failures insert also failed for trip %: %', NEW.id, SQLERRM;
    END;
  END;

  RETURN NEW;
END;
$function$;
