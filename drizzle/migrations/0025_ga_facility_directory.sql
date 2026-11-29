CREATE TABLE public.ga_facilities (
 company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
 code text NOT NULL, name text NOT NULL, facility_type text, address text,
 state_fips text, zip text, county_fips text, country text, geocode text,
 latitude double precision, longitude double precision, phone text, cms_provider_number text,
 source_hash text NOT NULL, imported_at timestamptz NOT NULL DEFAULT now(), active boolean NOT NULL DEFAULT true,
 PRIMARY KEY (company_id, code)
);
GRANT SELECT ON public.ga_facilities TO authenticated;
GRANT ALL ON public.ga_facilities TO service_role;
ALTER TABLE public.ga_facilities ENABLE ROW LEVEL SECURITY;
CREATE POLICY ga_facilities_company_read ON public.ga_facilities FOR SELECT TO authenticated
 USING (company_id = (select public.get_my_company_id()) AND EXISTS (
 SELECT 1 FROM public.company_settings s WHERE s.company_id = ga_facilities.company_id AND s.nemsis_export_target = 'ga-3.5.0'));
CREATE INDEX ga_facilities_company_name ON public.ga_facilities(company_id, active, name);

CREATE OR REPLACE FUNCTION public.import_ga_facilities(p_company_id uuid, p_rows jsonb, p_source_hash text, p_initialize_only boolean DEFAULT false)
RETURNS integer LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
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
 INSERT INTO public.ga_facilities(company_id,code,name,facility_type,address,state_fips,zip,county_fips,country,geocode,latitude,longitude,phone,cms_provider_number,source_hash)
 SELECT p_company_id,r.code,r.name,r.facility_type,r.address,r.state_fips,r.zip,r.county_fips,r.country,r.geocode,r.latitude,r.longitude,r.phone,r.cms_provider_number,p_source_hash
 FROM jsonb_to_recordset(p_rows) AS r(code text,name text,facility_type text,address text,state_fips text,zip text,county_fips text,country text,geocode text,latitude double precision,longitude double precision,phone text,cms_provider_number text)
 ON CONFLICT(company_id,code) DO UPDATE SET name=EXCLUDED.name,facility_type=EXCLUDED.facility_type,address=EXCLUDED.address,state_fips=EXCLUDED.state_fips,zip=EXCLUDED.zip,county_fips=EXCLUDED.county_fips,country=EXCLUDED.country,geocode=EXCLUDED.geocode,latitude=EXCLUDED.latitude,longitude=EXCLUDED.longitude,phone=EXCLUDED.phone,cms_provider_number=EXCLUDED.cms_provider_number,source_hash=EXCLUDED.source_hash,imported_at=now(),active=true;
 GET DIAGNOSTICS n = ROW_COUNT;
 RETURN n;
END;
$$;
REVOKE ALL ON FUNCTION public.import_ga_facilities(uuid,jsonb,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.import_ga_facilities(uuid,jsonb,text,boolean) TO service_role;