ALTER TABLE public.trip_records ADD COLUMN ga_nemsis_json jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.trip_records.ga_nemsis_json IS 'Georgia 3.5.0 PCR snapshot: national answers and correlated state custom results; existing trip RLS applies.';
CREATE OR REPLACE FUNCTION public.guard_ga_crew_assignment() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE levels text[]; primary_level text; company uuid;
BEGIN
 SELECT company_id INTO company FROM public.trucks WHERE id = NEW.truck_id;
 IF NOT EXISTS (SELECT 1 FROM public.company_settings WHERE company_id=company AND nemsis_export_target='ga-3.5.0') THEN RETURN NEW; END IF;
 IF NEW.company_id IS DISTINCT FROM company THEN RAISE EXCEPTION 'Georgia crew assignment requires same-company truck.'; END IF;
 IF EXISTS (SELECT 1 FROM unnest(ARRAY[NEW.member1_id,NEW.member2_id,NEW.member3_id]) AS m(id) WHERE m.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=m.id AND p.company_id=company)) THEN RAISE EXCEPTION 'Georgia crew assignment requires same-company members.'; END IF;
 SELECT array_agg(cert_level::text) FILTER (WHERE cert_level IS NOT NULL) INTO levels FROM public.profiles WHERE id=ANY(ARRAY[NEW.member1_id,NEW.member2_id,NEW.member3_id]) AND company_id=company;
 IF coalesce(cardinality(levels),0)<2 THEN RAISE EXCEPTION 'eCrew.02: Ground transports require at least 2 crew members with documented levels.'; END IF;
 SELECT cert_level::text INTO primary_level FROM public.profiles WHERE id=NEW.member1_id AND company_id=company;
 IF primary_level IS NULL OR primary_level='EMR' THEN RAISE EXCEPTION 'eCrew.02/eCrew.03: Primary caregiver must have a documented level above EMT-R (EMR).'; END IF;
 IF NOT EXISTS (SELECT 1 FROM unnest(levels) AS l WHERE l<>'EMR') THEN RAISE EXCEPTION 'eCrew.02: Both crew members may not be EMT-R (EMR).'; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.guard_ga_crew_assignment() FROM public, anon, authenticated;
CREATE TRIGGER guard_ga_crew_assignment BEFORE INSERT OR UPDATE OF member1_id,member2_id,member3_id,truck_id,company_id ON public.crews FOR EACH ROW EXECUTE FUNCTION public.guard_ga_crew_assignment();