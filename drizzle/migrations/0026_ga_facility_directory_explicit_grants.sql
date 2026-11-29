REVOKE ALL ON TABLE public.ga_facilities FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON TABLE public.ga_facilities FROM authenticated;
GRANT SELECT ON TABLE public.ga_facilities TO authenticated;
GRANT ALL ON TABLE public.ga_facilities TO service_role;