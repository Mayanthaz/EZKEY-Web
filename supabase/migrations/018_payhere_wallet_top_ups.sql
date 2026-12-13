BEGIN;

-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 018: "Add funds" through PayHere
--
--   * wallet_top_ups: one row per PayHere top-up attempt. The backend creates it, sends the
--     buyer to PayHere with order_id 'TOPUP-<id>', and credits the balance only after PayHere's
--     signed notification (or its Retrieval API) confirms the money arrived.
--   * credit_wallet_top_up: adds the amount to profiles.balance exactly once and records it in
--     balance_top_ups (method 'payhere'). Backend (service role) only.
--   * buyer_top_up is REMOVED: it was a simulated deposit that let any signed-in user add
--     balance for free.
--
-- Safe to run more than once.
-- ============================================================


-- ------------------------------------------------------------
-- balance_top_ups: PayHere deposits ('card'/'paypal' stay for old simulated rows)
-- ------------------------------------------------------------
ALTER TABLE public.balance_top_ups
  DROP CONSTRAINT IF EXISTS balance_top_ups_method_check;
ALTER TABLE public.balance_top_ups
  ADD CONSTRAINT balance_top_ups_method_check CHECK (method IN ('card', 'paypal', 'payhere'));


-- ------------------------------------------------------------
-- wallet_top_ups
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wallet_top_ups (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reference TEXT NOT NULL UNIQUE
    DEFAULT 'TOP-' || UPPER(LEFT(REPLACE(uuid_generate_v4()::TEXT, '-', ''), 10)),
  amount DECIMAL(10, 2) NOT NULL CHECK (amount >= 1 AND amount <= 500),
  currency TEXT NOT NULL DEFAULT 'USD',
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'succeeded', 'cancelled', 'failed', 'refunded')),
  transaction_ref TEXT,                 -- PayHere payment_id
  gateway_status_code SMALLINT,         -- PayHere status_code (2, 0, -1, -2, -3)
  gateway_method TEXT,                  -- VISA, MASTER, EZCASH, ...
  status_message TEXT,
  needs_review BOOLEAN NOT NULL DEFAULT FALSE,
  review_reason TEXT,
  balance_top_up_id UUID REFERENCES public.balance_top_ups(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  credited_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_wallet_top_ups_user
  ON public.wallet_top_ups(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wallet_top_ups_pending
  ON public.wallet_top_ups(created_at) WHERE status = 'pending';
CREATE UNIQUE INDEX IF NOT EXISTS wallet_top_ups_transaction_ref
  ON public.wallet_top_ups(transaction_ref) WHERE transaction_ref IS NOT NULL;

-- Buyers may read their own rows; only the backend (service role) writes.
ALTER TABLE public.wallet_top_ups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own wallet top-ups" ON public.wallet_top_ups;
CREATE POLICY "Users read own wallet top-ups" ON public.wallet_top_ups FOR SELECT TO authenticated
  USING (user_id = auth.uid());
REVOKE INSERT, UPDATE, DELETE ON public.wallet_top_ups FROM anon, authenticated;


-- ------------------------------------------------------------
-- credit_wallet_top_up: credit a confirmed PayHere top-up once
-- Returns {outcome: credited | already_credited | not_found | not_creditable, balance, amount}.
-- A top-up the buyer cancelled (or that expired) is still credited if PayHere took the money.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.credit_wallet_top_up(
  p_top_up_id UUID,
  p_payment_id TEXT,
  p_method TEXT DEFAULT NULL,
  p_message TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_top public.wallet_top_ups;
  v_balance NUMERIC(12, 2);
  v_ledger UUID;
BEGIN
  SELECT * INTO v_top FROM public.wallet_top_ups WHERE id = p_top_up_id FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  IF v_top.status = 'succeeded' THEN
    SELECT balance INTO v_balance FROM public.profiles WHERE id = v_top.user_id;
    RETURN jsonb_build_object('outcome', 'already_credited', 'balance', v_balance,
                              'amount', v_top.amount);
  END IF;
  IF v_top.status NOT IN ('pending', 'cancelled', 'failed') THEN
    RETURN jsonb_build_object('outcome', 'not_creditable');
  END IF;

  UPDATE public.profiles SET balance = balance + v_top.amount
   WHERE id = v_top.user_id
  RETURNING balance INTO v_balance;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  INSERT INTO public.balance_top_ups (user_id, amount, method, reference, balance_after)
  VALUES (v_top.user_id, v_top.amount, 'payhere', v_top.reference, v_balance)
  RETURNING id INTO v_ledger;

  UPDATE public.wallet_top_ups
     SET status = 'succeeded',
         transaction_ref = LEFT(p_payment_id, 64),
         gateway_status_code = 2,
         gateway_method = COALESCE(LEFT(p_method, 30), gateway_method),
         status_message = COALESCE(LEFT(p_message, 200), status_message),
         balance_top_up_id = v_ledger,
         credited_at = NOW()
   WHERE id = v_top.id;

  PERFORM public.admin_internal_notify(v_top.user_id, 'payment', 'Funds added',
    '$' || v_top.amount || ' was added to your EZKEY balance (PayHere ref ' || v_top.reference || ').',
    '/dashboard/buyer');

  RETURN jsonb_build_object('outcome', 'credited', 'balance', v_balance, 'amount', v_top.amount);
END;
$$;

REVOKE ALL ON FUNCTION public.credit_wallet_top_up(UUID, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.credit_wallet_top_up(UUID, TEXT, TEXT, TEXT) TO service_role;


-- ------------------------------------------------------------
-- Remove the simulated deposit (SECURITY FIX: free balance for any signed-in user)
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.buyer_top_up(NUMERIC, TEXT);

COMMIT;
