CREATE OR REPLACE FUNCTION public.derive_ambulance_modifier_letter(_loc_type text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
DECLARE
  t text;
BEGIN
  IF _loc_type IS NULL OR btrim(_loc_type) = '' THEN
    RAISE EXCEPTION 'derive_ambulance_modifier_letter: unmappable origin/destination type: %, upstream did not populate location type', _loc_type;
  END IF;

  t := lower(btrim(_loc_type));

  -- Single-letter passthroughs (already CMS codes).
  IF t ~ '^[degghijnprsx]$' THEN
    RETURN upper(t);
  END IF;

  -- E — Hospital emergency room (check BEFORE generic "hospital").
  IF t LIKE '%emergency room%' OR t LIKE '%hospital er%' OR t = 'er' THEN
    RETURN 'E';
  END IF;

  -- G / J — dialysis never resolves to D. Mirrors src/lib/ambulance-modifier.ts:
  -- explicit freestanding / non-hospital-based → J, explicit hospital-based → G,
  -- subtype unknown → J (freestanding default; biller confirms J vs G).
  IF t LIKE '%dialysis%' THEN
    IF t LIKE '%non-hospital%' OR t LIKE '%non hospital%' OR t LIKE '%freestanding%'
       OR t LIKE '%free-standing%' OR t LIKE '%free standing%' THEN
      RETURN 'J';
    END IF;
    IF t LIKE '%hospital-based%' OR t LIKE '%hospital based%' THEN
      RETURN 'G';
    END IF;
    RETURN 'J';
  END IF;

  -- D — Diagnostic/therapeutic site other than dialysis.
  IF t LIKE '%diagnostic%' OR t LIKE '%therapeutic%' THEN
    RETURN 'D';
  END IF;

  -- H — Hospital (general, inpatient, outpatient). Must come AFTER ER check.
  IF t LIKE '%hospital%' THEN
    RETURN 'H';
  END IF;

  -- N — Skilled nursing facility.
  IF t LIKE '%nursing%' OR t LIKE '%snf%' OR t LIKE '%skilled nursing%' THEN
    RETURN 'N';
  END IF;

  -- S — Scene of accident / acute event.
  IF t LIKE '%scene%' THEN
    RETURN 'S';
  END IF;

  -- P — Physician's office.
  IF t LIKE '%physician%' OR t LIKE '%doctor%' OR t LIKE '%clinic%' THEN
    RETURN 'P';
  END IF;

  -- X — Intermediate stop at a physician's office en route to hospital.
  IF t LIKE '%intermediate%' AND t LIKE '%physician%' THEN
    RETURN 'X';
  END IF;

  -- I — Site of transfer (intermediate stop, generic).
  IF t LIKE '%site of transfer%' OR t LIKE '%ift%' OR t LIKE '%intermediate%' THEN
    RETURN 'I';
  END IF;

  -- R — Residence and residence-equivalents.
  IF t LIKE '%residence%' OR t LIKE '%home%' OR t LIKE '%assisted living%'
     OR t LIKE '%rehab%' OR t LIKE '%apartment%' OR t LIKE '%private%' THEN
    RETURN 'R';
  END IF;

  -- No silent fallback. Loud failure mirrors generator behavior.
  RAISE EXCEPTION 'derive_ambulance_modifier_letter: unmappable origin/destination type: %, add an explicit mapping to one of D/E/G/H/I/J/N/P/R/S/X', _loc_type;
END;
$function$;

CREATE OR REPLACE FUNCTION public.derive_ambulance_modifier_letter(_loc_type text, _facility_type text, _dialysis_subtype text)
 RETURNS text
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO 'public'
AS $function$
BEGIN
  -- Priority 1: facility metadata. A dialysis facility is always G or J, never D.
  IF _facility_type IS NOT NULL AND lower(btrim(_facility_type)) = 'dialysis' THEN
    IF _dialysis_subtype IS NOT NULL AND lower(btrim(_dialysis_subtype)) = 'hospital_based' THEN
      RETURN 'G';
    ELSIF _dialysis_subtype IS NOT NULL AND lower(btrim(_dialysis_subtype)) = 'freestanding' THEN
      RETURN 'J';
    ELSIF _loc_type IS NOT NULL AND lower(_loc_type) LIKE '%dialysis%' THEN
      -- Subtype unknown: an explicit type string decides, else freestanding J.
      RETURN public.derive_ambulance_modifier_letter(_loc_type);
    ELSE
      RETURN 'J';
    END IF;
  END IF;

  -- Priority 2: substring fallback — delegate to the single-arg overload.
  RETURN public.derive_ambulance_modifier_letter(_loc_type);
END;
$function$;