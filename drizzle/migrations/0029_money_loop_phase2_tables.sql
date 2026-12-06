CREATE TABLE public.patient_checklist_status (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  patient_id uuid NOT NULL REFERENCES public.patients(id) ON DELETE CASCADE,
  item_id uuid NOT NULL REFERENCES public.document_checklist_items(id) ON DELETE CASCADE,
  satisfied boolean NOT NULL DEFAULT false,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (patient_id, item_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.patient_checklist_status TO authenticated;
GRANT ALL ON public.patient_checklist_status TO service_role;
ALTER TABLE public.patient_checklist_status ENABLE ROW LEVEL SECURITY;
CREATE INDEX patient_checklist_status_company_idx ON public.patient_checklist_status(company_id);
CREATE INDEX patient_checklist_status_item_idx ON public.patient_checklist_status(item_id);

CREATE TABLE public.fleet_service_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  truck_id uuid NOT NULL REFERENCES public.trucks(id) ON DELETE CASCADE,
  service_name text NOT NULL,
  interval_miles integer CHECK (interval_miles IS NULL OR interval_miles > 0),
  interval_days integer CHECK (interval_days IS NULL OR interval_days > 0),
  last_done_date date,
  last_done_odometer integer CHECK (last_done_odometer IS NULL OR last_done_odometer >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fleet_service_schedules TO authenticated;
GRANT ALL ON public.fleet_service_schedules TO service_role;
ALTER TABLE public.fleet_service_schedules ENABLE ROW LEVEL SECURITY;
CREATE INDEX fleet_service_schedules_company_truck_idx ON public.fleet_service_schedules(company_id, truck_id);
CREATE INDEX fleet_service_schedules_truck_idx ON public.fleet_service_schedules(truck_id);

CREATE TABLE public.fleet_service_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  truck_id uuid NOT NULL REFERENCES public.trucks(id) ON DELETE CASCADE,
  schedule_id uuid REFERENCES public.fleet_service_schedules(id) ON DELETE SET NULL,
  service_date date NOT NULL,
  odometer integer CHECK (odometer IS NULL OR odometer >= 0),
  cost_cents integer CHECK (cost_cents IS NULL OR cost_cents >= 0),
  notes text,
  performed_by text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fleet_service_records TO authenticated;
GRANT ALL ON public.fleet_service_records TO service_role;
ALTER TABLE public.fleet_service_records ENABLE ROW LEVEL SECURITY;
CREATE INDEX fleet_service_records_company_truck_idx ON public.fleet_service_records(company_id, truck_id, service_date DESC);
CREATE INDEX fleet_service_records_truck_idx ON public.fleet_service_records(truck_id);
CREATE INDEX fleet_service_records_schedule_idx ON public.fleet_service_records(schedule_id);

CREATE TABLE public.fleet_defects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id uuid NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
  truck_id uuid NOT NULL REFERENCES public.trucks(id) ON DELETE CASCADE,
  inspection_alert_id uuid REFERENCES public.vehicle_inspection_alerts(id) ON DELETE SET NULL,
  description text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','deferred','fixed')),
  reported_date date NOT NULL DEFAULT current_date,
  fixed_date date,
  notes text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (inspection_alert_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.fleet_defects TO authenticated;
GRANT ALL ON public.fleet_defects TO service_role;
ALTER TABLE public.fleet_defects ENABLE ROW LEVEL SECURITY;
CREATE INDEX fleet_defects_company_truck_idx ON public.fleet_defects(company_id, truck_id, status);
CREATE INDEX fleet_defects_truck_idx ON public.fleet_defects(truck_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fleet_service_schedules','fleet_service_records','fleet_defects'] LOOP
    EXECUTE format('CREATE POLICY "%1$s_select" ON public.%1$I FOR SELECT TO authenticated USING (company_id = (select public.get_my_company_id()) OR (select public.is_system_creator()))', t);
    EXECUTE format('CREATE POLICY "%1$s_insert" ON public.%1$I FOR INSERT TO authenticated WITH CHECK (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_dispatcher()) OR (select public.is_owner_of_current_company())))', t);
    EXECUTE format('CREATE POLICY "%1$s_update" ON public.%1$I FOR UPDATE TO authenticated USING (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_dispatcher()) OR (select public.is_owner_of_current_company()))) WITH CHECK (company_id = (select public.get_my_company_id()))', t);
    EXECUTE format('CREATE POLICY "%1$s_delete" ON public.%1$I FOR DELETE TO authenticated USING (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_owner_of_current_company())))', t);
  END LOOP;
END $$;
CREATE POLICY "patient_checklist_status_select" ON public.patient_checklist_status FOR SELECT TO authenticated
  USING (company_id = (select public.get_my_company_id()) OR (select public.is_system_creator()));
CREATE POLICY "patient_checklist_status_insert" ON public.patient_checklist_status FOR INSERT TO authenticated
  WITH CHECK (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_billing()) OR (select public.is_owner_of_current_company())));
CREATE POLICY "patient_checklist_status_update" ON public.patient_checklist_status FOR UPDATE TO authenticated
  USING (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_billing()) OR (select public.is_owner_of_current_company())))
  WITH CHECK (company_id = (select public.get_my_company_id()));
CREATE POLICY "patient_checklist_status_delete" ON public.patient_checklist_status FOR DELETE TO authenticated
  USING (company_id = (select public.get_my_company_id()) AND ((select public.is_admin()) OR (select public.is_owner_of_current_company())));

-- Same-company guard for truck/patient references.
CREATE OR REPLACE FUNCTION public.guard_fleet_truck_company()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.trucks t WHERE t.id = NEW.truck_id AND t.company_id = NEW.company_id) THEN
    RAISE EXCEPTION 'truck does not belong to this company';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fleet_service_schedules_guard BEFORE INSERT OR UPDATE ON public.fleet_service_schedules FOR EACH ROW EXECUTE FUNCTION public.guard_fleet_truck_company();
CREATE TRIGGER fleet_service_records_guard BEFORE INSERT OR UPDATE ON public.fleet_service_records FOR EACH ROW EXECUTE FUNCTION public.guard_fleet_truck_company();
CREATE TRIGGER fleet_defects_guard BEFORE INSERT OR UPDATE ON public.fleet_defects FOR EACH ROW EXECUTE FUNCTION public.guard_fleet_truck_company();

CREATE OR REPLACE FUNCTION public.guard_patient_checklist_company()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.patients p WHERE p.id = NEW.patient_id AND p.company_id = NEW.company_id)
     OR NOT EXISTS (SELECT 1 FROM public.document_checklist_items i WHERE i.id = NEW.item_id AND i.company_id = NEW.company_id) THEN
    RAISE EXCEPTION 'patient or checklist item does not belong to this company';
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER patient_checklist_status_guard BEFORE INSERT OR UPDATE ON public.patient_checklist_status FOR EACH ROW EXECUTE FUNCTION public.guard_patient_checklist_company();
REVOKE EXECUTE ON FUNCTION public.guard_fleet_truck_company() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.guard_patient_checklist_company() FROM public, anon, authenticated;