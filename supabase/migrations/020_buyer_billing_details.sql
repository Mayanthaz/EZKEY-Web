-- ============================================================
-- 020: Saved billing details for PayHere payments
-- ============================================================
-- PayHere needs a name, phone and address with every payment (checkout and Add funds).
-- The backend saves what the buyer last paid with, so the next payment does not ask again.
--
-- profiles is readable by everyone, so these details live in their own table: the owner can
-- read their row, only the backend (service role) writes it.
--
-- Safe to run more than once.

CREATE TABLE IF NOT EXISTS public.buyer_billing_details (
  user_id    UUID PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL CHECK (length(first_name) BETWEEN 1 AND 50),
  last_name  TEXT NOT NULL CHECK (length(last_name) BETWEEN 1 AND 50),
  phone      TEXT NOT NULL CHECK (length(phone) BETWEEN 7 AND 20),
  address    TEXT NOT NULL CHECK (length(address) BETWEEN 1 AND 100),
  city       TEXT NOT NULL CHECK (length(city) BETWEEN 1 AND 50),
  country    TEXT NOT NULL CHECK (length(country) BETWEEN 1 AND 50),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.buyer_billing_details ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own billing details" ON public.buyer_billing_details;
CREATE POLICY "Users read own billing details" ON public.buyer_billing_details
  FOR SELECT TO authenticated USING (user_id = auth.uid());

REVOKE ALL ON public.buyer_billing_details FROM anon;
REVOKE INSERT, UPDATE, DELETE ON public.buyer_billing_details FROM authenticated;
GRANT SELECT ON public.buyer_billing_details TO authenticated;
GRANT ALL ON public.buyer_billing_details TO service_role;

NOTIFY pgrst, 'reload schema';
