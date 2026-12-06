CREATE OR REPLACE FUNCTION public.generate_pa_reauth_notifications()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record; v_days int; v_used int; v_left int; v_msg text; v_recipient uuid;
BEGIN
  FOR r IN
    SELECT DISTINCT ON (pa.patient_id, pa.company_id) pa.patient_id, pa.company_id, pa.window_start, pa.window_end,
           COALESCE(pa.authorized_round_trips, 40) AS cap
      FROM public.prior_auth_requests pa
     WHERE pa.status = 'affirmed' AND pa.window_start IS NOT NULL AND pa.window_end IS NOT NULL
       AND pa.window_end >= CURRENT_DATE AND pa.window_start <= CURRENT_DATE
     ORDER BY pa.patient_id, pa.company_id, pa.decision_at DESC NULLS LAST, pa.created_at DESC
  LOOP
    v_days := r.window_end - CURRENT_DATE;
    -- Mirrors countRsnatRoundTrips: floor(linked, furnished trips / 2), through today.
    SELECT count(*) / 2 INTO v_used FROM public.trip_records t
     WHERE t.company_id = r.company_id AND t.patient_id = r.patient_id
       AND t.run_date BETWEEN r.window_start AND LEAST(CURRENT_DATE, r.window_end)
       AND t.leg_id IS NOT NULL AND t.status::text NOT IN ('cancelled','no_show');
    v_left := GREATEST(r.cap - v_used, 0);
    IF v_days > 14 AND v_left > 4 THEN CONTINUE; END IF;
    v_msg := CASE WHEN v_days <= 14
      THEN format('A prior authorization ends in %s day(s) (%s round trip(s) left). Open the patient''s Prior Auth tab to request re-authorization.', v_days, v_left)
      ELSE format('A prior authorization has %s round trip(s) left. Open the patient''s Prior Auth tab to request re-authorization.', v_left) END;
    FOR v_recipient IN
      SELECT user_id FROM public.company_memberships
       WHERE company_id = r.company_id AND role IN ('owner','creator','manager','biller')
    LOOP
      IF NOT EXISTS (SELECT 1 FROM public.notifications n
        WHERE n.user_id = v_recipient AND n.notification_type = 'pa_reauth'
          AND n.related_patient_id = r.patient_id AND n.created_at > now() - interval '7 days') THEN
        INSERT INTO public.notifications (user_id, message, notification_type, related_patient_id)
        VALUES (v_recipient, v_msg, 'pa_reauth', r.patient_id);
      END IF;
    END LOOP;
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'generate_pa_reauth_notifications failed: %', SQLERRM;
END; $$;
REVOKE EXECUTE ON FUNCTION public.generate_pa_reauth_notifications() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.generate_pa_reauth_notifications() TO service_role;

CREATE OR REPLACE FUNCTION public.run_daily_proactive_alerts()
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE
  t record;
  v_recipient uuid;
BEGIN
  PERFORM public.generate_biller_tasks();
  PERFORM public.generate_pcs_expiration_alerts();
  PERFORM public.generate_rsnat_auth_alerts();
  PERFORM public.generate_pa_reauth_notifications();

  FOR t IN
    SELECT bt.id, bt.company_id, bt.claim_id, bt.description, c.patient_id
      FROM public.biller_tasks bt
      JOIN public.claim_records c ON c.id = bt.claim_id
     WHERE bt.task_type = 'timely_filing_ready_to_bill'
       AND bt.created_at >= now() - interval '1 day'
  LOOP
    FOR v_recipient IN
      SELECT user_id FROM public.company_memberships
       WHERE company_id = t.company_id AND role IN ('owner','creator','manager','biller')
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.user_id = v_recipient AND n.notification_type = 'timely_filing_risk'
          AND n.related_patient_id IS NOT DISTINCT FROM t.patient_id
          AND n.created_at > now() - interval '7 days'
      ) THEN
        INSERT INTO public.notifications (user_id, message, notification_type, related_patient_id)
        VALUES (v_recipient, t.description, 'timely_filing_risk', t.patient_id);
      END IF;
    END LOOP;
  END LOOP;
END;
$function$;