BEGIN;

-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 012: PayHere payments
--
--   * 'payhere' becomes a valid payment method for escrow and payments.
--   * Escrow rows get a 'cancelled' status for unpaid orders that are abandoned.
--   * payments: PayHere status details, and at most one PayHere payment per order.
--   * payhere_notifications: log of every notification PayHere sends (service role only).
--   * confirm_payment: SECURITY FIX - only the backend (service role) may call it.
--     Before this, any signed-in user could mark an unpaid order as paid.
--   * cancel_unpaid_order: releases stock and reserved keys of an unpaid order
--     (service role only).
--
-- Safe to run more than once.
-- ============================================================


-- ------------------------------------------------------------
-- Payment method / status values
-- ------------------------------------------------------------
ALTER TABLE public.escrow_transactions
  DROP CONSTRAINT IF EXISTS escrow_transactions_payment_method_check;
ALTER TABLE public.escrow_transactions
  ADD CONSTRAINT escrow_transactions_payment_method_check
  CHECK (payment_method IN ('stripe', 'paypal', 'balance', 'payhere'));

ALTER TABLE public.escrow_transactions
  DROP CONSTRAINT IF EXISTS escrow_transactions_status_check;
ALTER TABLE public.escrow_transactions
  ADD CONSTRAINT escrow_transactions_status_check
  CHECK (status IN ('pending', 'held', 'released', 'completed', 'disputed', 'refunded', 'cancelled'));

ALTER TABLE public.payments
  DROP CONSTRAINT IF EXISTS payments_payment_method_check;
ALTER TABLE public.payments
  ADD CONSTRAINT payments_payment_method_check
  CHECK (payment_method IN ('card', 'stripe', 'paypal', 'balance', 'bank_transfer', 'payhere'));


-- ------------------------------------------------------------
-- payments: PayHere details
-- ------------------------------------------------------------
ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS gateway_status_code SMALLINT,  -- PayHere status_code (2, 0, -1, -2, -3)
  ADD COLUMN IF NOT EXISTS gateway_method      TEXT,      -- VISA, MASTER, EZCASH, ...
  ADD COLUMN IF NOT EXISTS status_message      TEXT,
  ADD COLUMN IF NOT EXISTS needs_review        BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS review_reason       TEXT;

-- One PayHere checkout per order: a retried "Buy" makes a new order instead.
CREATE UNIQUE INDEX IF NOT EXISTS payments_one_payhere_per_order
  ON public.payments(order_id) WHERE gateway = 'payhere';

CREATE INDEX IF NOT EXISTS idx_payments_needs_review
  ON public.payments(needs_review) WHERE needs_review;


-- ------------------------------------------------------------
-- payhere_notifications: every notify_url call, valid or not
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.payhere_notifications (
  id BIGSERIAL PRIMARY KEY,
  order_id TEXT,                     -- as posted (may be invalid if the call is forged)
  payment_id TEXT,
  status_code TEXT,
  amount TEXT,
  currency TEXT,
  method TEXT,
  signature_valid BOOLEAN NOT NULL,
  outcome TEXT,                      -- what the backend did with it
  remote_ip TEXT,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payhere_notifications_order ON public.payhere_notifications(order_id);

-- RLS on with no policies: only the service role (backend) can read or write.
ALTER TABLE public.payhere_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payhere_notifications FROM anon, authenticated;


-- ------------------------------------------------------------
-- confirm_payment: backend only (SECURITY FIX)
-- ------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.confirm_payment(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.confirm_payment(UUID, TEXT) TO service_role;


-- ------------------------------------------------------------
-- cancel_unpaid_order: release an unpaid order (backend only)
-- Returns TRUE if the order was cancelled, FALSE if it was no longer unpaid.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cancel_unpaid_order(
  p_order_id UUID,
  p_reason TEXT DEFAULT 'Payment was not completed'
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order RECORD;
BEGIN
  SELECT * INTO v_order
    FROM public.orders
    WHERE id = p_order_id
    FOR UPDATE;

  IF NOT FOUND OR v_order.status <> 'pending' THEN
    RETURN FALSE;
  END IF;

  -- Never cancel an order whose escrow already holds money.
  IF EXISTS (
    SELECT 1 FROM public.escrow_transactions
     WHERE order_id = p_order_id AND status <> 'pending'
  ) THEN
    RETURN FALSE;
  END IF;

  UPDATE public.orders SET status = 'cancelled' WHERE id = p_order_id;

  UPDATE public.escrow_transactions
     SET status = 'cancelled'
   WHERE order_id = p_order_id AND status = 'pending';

  -- Give reserved keys back to the seller's vault.
  UPDATE public.listing_keys
     SET status = 'available', buyer_id = NULL, order_id = NULL
   WHERE order_id = p_order_id AND status = 'reserved';

  -- place_order took the stock; return it.
  UPDATE public.listings
     SET stock_count = stock_count + v_order.quantity
   WHERE id = v_order.listing_id;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES (
    v_order.seller_id, 'order', 'Order cancelled',
    'Order ' || v_order.order_number || ' was cancelled: ' || LEFT(COALESCE(p_reason, ''), 200),
    '/dashboard/seller/orders'
  );

  RETURN TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.cancel_unpaid_order(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.cancel_unpaid_order(UUID, TEXT) TO service_role;

COMMIT;
