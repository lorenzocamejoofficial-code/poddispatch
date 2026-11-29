ALTER TABLE public.ga_facilities ADD COLUMN IF NOT EXISTS city_code text;
UPDATE public.ga_facilities SET city_code = cms_provider_number WHERE city_code IS NULL AND cms_provider_number IS NOT NULL;
COMMENT ON COLUMN public.ga_facilities.city_code IS 'sFacility.08 — facility city code (GNIS), e.g. 351615 = Atlanta';
COMMENT ON COLUMN public.ga_facilities.cms_provider_number IS 'DEPRECATED: mislabeled; holds sFacility.08 city code. Replaced by city_code';
CREATE OR REPLACE FUNCTION public.import_ga_facilities(p_company_id uuid, p_rows jsonb, p_source_hash text, p_initialize_only boolean DEFAULT false)
 RETURNS integer LANGUAGE plpgsql SET search_path TO 'public'
AS $function$
DECLARE n integer;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.company_settings WHERE company_id=p_company_id AND nemsis_export_target='ga-3.5.0') THEN
  RAISE EXCEPTION 'Georgia target required';
 END IF;
 IF jsonb_typeof(p_rows) IS DISTINCT FROM 'array' OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 20000 OR p_source_hash !~ '^[0-9a-f]{64}$' THEN
  RAISE EXCEPTION 'Invalid facility import';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(p_company_id::text, 0));
 IF p_initialize_only AND EXISTS (SELECT 1 FROM public.ga_facilities WHERE company_id=p_company_id AND active) THEN
  SELECT count(*) INTO n FROM public.ga_facilities WHERE company_id=p_company_id AND active;
  RETURN n;
 END IF;
 IF EXISTS (SELECT 1 FROM jsonb_array_elements(p_rows) r WHERE nullif(btrim(r->>'code'),'') IS NULL OR nullif(btrim(r->>'name'),'') IS NULL) OR
  (SELECT count(DISTINCT r->>'code') FROM jsonb_array_elements(p_rows) r) <> jsonb_array_length(p_rows) THEN
  RAISE EXCEPTION 'Invalid facility rows';
 END IF;
 UPDATE public.ga_facilities SET active=false WHERE company_id=p_company_id AND active;
 INSERT INTO public.ga_facilities(company_id,code,name,facility_type,address,state_fips,zip,county_fips,country,geocode,latitude,longitude,phone,city_code,cms_provider_number,source_hash)
 SELECT p_company_id,r.code,r.name,r.facility_type,r.address,r.state_fips,r.zip,r.county_fips,r.country,r.geocode,r.latitude,r.longitude,r.phone,coalesce(r.city_code,r.cms_provider_number),coalesce(r.city_code,r.cms_provider_number),p_source_hash
 FROM jsonb_to_recordset(p_rows) AS r(code text,name text,facility_type text,address text,state_fips text,zip text,county_fips text,country text,geocode text,latitude double precision,longitude double precision,phone text,city_code text,cms_provider_number text)
 ON CONFLICT(company_id,code) DO UPDATE SET name=EXCLUDED.name,facility_type=EXCLUDED.facility_type,address=EXCLUDED.address,state_fips=EXCLUDED.state_fips,zip=EXCLUDED.zip,county_fips=EXCLUDED.county_fips,country=EXCLUDED.country,geocode=EXCLUDED.geocode,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,phone=EXCLUDED.phone,city_code=EXCLUDED.city_code,cms_provider_number=EXCLUDED.cms_provider_number,source_hash=EXCLUDED.source_hash,imported_at=now(),active=true;
 GET DIAGNOSTICS n = ROW_COUNT;
 RETURN n;
END;
$function$;