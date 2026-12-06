CREATE TABLE public.document_checklist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  label text NOT NULL,
  applies_to_transport_kind text,
  applies_to_payer_class text,
  severity text NOT NULL DEFAULT 'flag' CHECK (severity IN ('flag','block')),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.document_checklist_items TO authenticated;
GRANT ALL ON public.document_checklist_items TO service_role;
ALTER TABLE public.document_checklist_items ENABLE ROW LEVEL SECURITY;
CREATE INDEX document_checklist_items_company_idx ON public.document_checklist_items(company_id);

CREATE TABLE public.prior_auth_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted','pending','affirmed','non_affirmed','expired','withdrawn')),
  utn text,
  submission_channel text CHECK (submission_channel IN ('fax','eservices','esmd')),
  submitted_at timestamptz,
  decision_at timestamptz,
  window_start date,
  window_end date,
  authorized_round_trips integer CHECK (authorized_round_trips IS NULL OR authorized_round_trips > 0),
  esmd_transaction_id text,
  hih_id text,
  packet_snapshot jsonb,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.prior_auth_requests TO authenticated;
GRANT ALL ON public.prior_auth_requests TO service_role;
ALTER TABLE public.prior_auth_requests ENABLE ROW LEVEL SECURITY;
CREATE INDEX prior_auth_requests_company_patient_idx ON public.prior_auth_requests(company_id, patient_id, created_at DESC);
CREATE INDEX prior_auth_requests_patient_idx ON public.prior_auth_requests(patient_id);

CREATE TABLE public.prior_auth_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  request_id uuid NOT NULL REFERENCES public.prior_auth_requests(id) ON DELETE CASCADE,
  from_status text,
  to_status text NOT NULL,
  actor_user_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON public.prior_auth_events TO authenticated;
GRANT ALL ON public.prior_auth_events TO service_role;
ALTER TABLE public.prior_auth_events ENABLE ROW LEVEL SECURITY;
CREATE INDEX prior_auth_events_request_idx ON public.prior_auth_events(request_id, created_at);
CREATE INDEX prior_auth_events_company_idx ON public.prior_auth_events(company_id);

CREATE TABLE public.denial_routing_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  carc text NOT NULL,
  rarc text,
  action text NOT NULL CHECK (action IN ('corrected_claim','reopening','redetermination','write_off_review')),
  deadline_days integer CHECK (deadline_days IS NULL OR deadline_days > 0),
  active boolean NOT NULL DEFAULT true,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.denial_routing_rules TO authenticated;
GRANT ALL ON public.denial_routing_rules TO service_role;
ALTER TABLE public.denial_routing_rules ENABLE ROW LEVEL SECURITY;
CREATE INDEX denial_routing_rules_company_idx ON public.denial_routing_rules(company_id);

-- Policies: own company read; owner/admin/biller write; creators read.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['document_checklist_items','prior_auth_requests','denial_routing_rules'] LOOP
    EXECUTE format('CREATE POLICY "%1$s_select" ON public.%1$I FOR SELECT TO authenticated USING (company_id = (select public.get_my_company_id()) OR (select public.is_system_creator()))', t);
    EXECUTE format('CREATE POLICY "%1$s_insert" ON public.%1$I FOR INSERT TO authenticated WITH CHECK (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_billing()) OR (select public.is_owner_of_current_company())))', t);
    EXECUTE format('CREATE POLICY "%1$s_update" ON public.%1$I FOR UPDATE TO authenticated USING (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_billing()) OR (select public.is_owner_of_current_company()))) WITH CHECK (company_id = (select public.get_my_company_id()))', t);
    EXECUTE format('CREATE POLICY "%1$s_delete" ON public.%1$I FOR DELETE TO authenticated USING (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_owner_of_current_company())))', t);
  END LOOP;
END $$;
CREATE POLICY "prior_auth_events_select" ON public.prior_auth_events FOR SELECT TO authenticated
  USING (company_id = (select public.get_my_company_id()) OR (select public.is_system_creator()));
CREATE POLICY "prior_auth_events_insert" ON public.prior_auth_events FOR INSERT TO authenticated
  WITH CHECK (company_id = (select public.get_my_company_id()));

-- PA lifecycle history + same-company patient guard.
CREATE OR REPLACE FUNCTION public.guard_prior_auth_request()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.patients p WHERE p.id = NEW.patient_id AND p.company_id = NEW.company_id) THEN
    RAISE EXCEPTION 'patient does not belong to this company';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER prior_auth_requests_guard BEFORE INSERT OR UPDATE ON public.prior_auth_requests
  FOR EACH ROW EXECUTE FUNCTION public.guard_prior_auth_request();

CREATE OR REPLACE FUNCTION public.log_prior_auth_status()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.prior_auth_events(company_id, request_id, from_status, to_status, actor_user_id)
    VALUES (NEW.company_id, NEW.id, CASE WHEN TG_OP = 'UPDATE' THEN OLD.status END, NEW.status, auth.uid());
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prior_auth_requests_log AFTER INSERT OR UPDATE ON public.prior_auth_requests
  FOR EACH ROW EXECUTE FUNCTION public.log_prior_auth_status();
REVOKE EXECUTE ON FUNCTION public.guard_prior_auth_request() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.log_prior_auth_status() FROM public, anon, authenticated;