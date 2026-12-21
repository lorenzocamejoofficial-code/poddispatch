ALTER TABLE public.customer_payer_enrollments ALTER COLUMN payer_id DROP NOT NULL;
ALTER TABLE public.payer_directory ALTER COLUMN claim_filing_indicator DROP NOT NULL;