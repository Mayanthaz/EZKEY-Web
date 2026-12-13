BEGIN;

-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 015: instant delivery from the seller's key vault
--
-- After PayHere confirms a payment, the backend delivers an "instant" listing's
-- keys / account details straight from the seller's encrypted vault:
--
--   1. claim_order_keys(order)          reserves vault entries for the paid order
--                                        (tops up if place_order reserved too few) and
--                                        returns them, still encrypted.
--   2. the backend decrypts them (only it holds KEY_ENCRYPTION_SECRET).
--   3. complete_instant_delivery(...)   marks exactly those entries sold to the buyer
--                                        and the order delivered, in one transaction.
--
-- The plain key is never written to orders.delivery_data: the buyer reads it through
-- the backend, which decrypts listing_keys rows sold to them.
--
-- Both functions are backend-only (service role). Escrow stays "held" until the buyer
-- confirms receipt, exactly as with a manual delivery.
--
-- Keys are only released for an order with a SUCCEEDED payment and HELD escrow. Order
-- status alone is not trusted: the old "Users can update own orders" policy lets a buyer
-- change their own order's status. payments is written only by the backend (enforced
-- below).
--
-- Requires 010_dispute_workflow (orders.delivered_at, which starts the buyer's
-- dispute window and the automatic release after it).
--
-- Safe to run more than once.
-- ============================================================


-- ------------------------------------------------------------
-- payments: written by the backend only
-- ------------------------------------------------------------
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.payments FROM anon, authenticated;


-- ------------------------------------------------------------
-- order_payment_received: the backend confirmed the money (internal helper)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.order_payment_received(p_order_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
           SELECT 1 FROM public.payments
            WHERE order_id = p_order_id AND status = 'succeeded')
     AND EXISTS (
           SELECT 1 FROM public.escrow_transactions
            WHERE order_id = p_order_id AND status = 'held');
$$;

REVOKE EXECUTE ON FUNCTION public.order_payment_received(UUID) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.order_payment_received(UUID) TO service_role;


-- ------------------------------------------------------------
-- claim_order_keys
-- Returns: {"state": ..., "quantity": n, "keys": [{id, listing_id, encrypted_key}, ...]}
--   state = ready              enough entries are reserved for the order
--           insufficient_keys  the vault is short; what was found stays reserved
--           not_instant        the listing is not instant delivery
--           not_paid           no succeeded payment / held escrow for the order
--           not_deliverable    the order is not paid / processing (e.g. already delivered)
--           not_found
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_order_keys(p_order_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order         RECORD;
  v_delivery_type TEXT;
  v_have          INTEGER;
  v_keys          JSONB;
BEGIN
  SELECT * INTO v_order
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('state', 'not_found');
  END IF;

  IF v_order.status NOT IN ('paid', 'processing') THEN
    RETURN jsonb_build_object('state', 'not_deliverable', 'status', v_order.status);
  END IF;

  IF NOT public.order_payment_received(p_order_id) THEN
    RETURN jsonb_build_object('state', 'not_paid');
  END IF;

  SELECT delivery_type INTO v_delivery_type
    FROM public.listings
   WHERE id = v_order.listing_id;

  IF v_delivery_type IS DISTINCT FROM 'instant' THEN
    RETURN jsonb_build_object('state', 'not_instant');
  END IF;

  SELECT COUNT(*) INTO v_have
    FROM public.listing_keys
   WHERE order_id = p_order_id AND status = 'reserved';

  -- place_order normally reserved them already; take any that are missing.
  IF v_have < v_order.quantity THEN
    UPDATE public.listing_keys
       SET status = 'reserved', buyer_id = v_order.buyer_id, order_id = p_order_id
     WHERE id IN (
       SELECT id FROM public.listing_keys
        WHERE listing_id = v_order.listing_id AND status = 'available'
        ORDER BY created_at, id
        LIMIT (v_order.quantity - v_have)
        FOR UPDATE SKIP LOCKED
     );

    SELECT COUNT(*) INTO v_have
      FROM public.listing_keys
     WHERE order_id = p_order_id AND status = 'reserved';
  END IF;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', k.id, 'listing_id', k.listing_id, 'encrypted_key', k.encrypted_key)), '[]'::jsonb)
    INTO v_keys
    FROM (
      SELECT id, listing_id, encrypted_key
        FROM public.listing_keys
       WHERE order_id = p_order_id AND status = 'reserved'
       ORDER BY created_at, id
       LIMIT v_order.quantity
    ) k;

  RETURN jsonb_build_object(
    'state', CASE WHEN v_have >= v_order.quantity THEN 'ready' ELSE 'insufficient_keys' END,
    'quantity', v_order.quantity,
    'keys', v_keys
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.claim_order_keys(UUID) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.claim_order_keys(UUID) TO service_role;


-- ------------------------------------------------------------
-- complete_instant_delivery
-- Marks exactly p_key_ids (reserved for this order) sold and the order delivered.
-- Returns FALSE when the order is no longer paid/processing (someone else delivered it).
-- Raises (and changes nothing) when the key ids do not match the order's reservation.
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.complete_instant_delivery(
  p_order_id UUID,
  p_key_ids UUID[],
  p_delivery_data JSONB
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order RECORD;
  v_title TEXT;
  v_sold  INTEGER;
BEGIN
  SELECT * INTO v_order
    FROM public.orders
   WHERE id = p_order_id
   FOR UPDATE;

  IF NOT FOUND OR v_order.status NOT IN ('paid', 'processing') THEN
    RETURN FALSE;
  END IF;

  IF NOT public.order_payment_received(p_order_id) THEN
    RAISE EXCEPTION 'Order % has no confirmed payment', p_order_id;
  END IF;

  IF COALESCE(array_length(p_key_ids, 1), 0) <> v_order.quantity THEN
    RAISE EXCEPTION 'Expected % key(s) for order %', v_order.quantity, p_order_id;
  END IF;

  UPDATE public.listing_keys
     SET status = 'sold', sold_at = NOW(), buyer_id = v_order.buyer_id
   WHERE id = ANY(p_key_ids)
     AND order_id = p_order_id
     AND status = 'reserved';
  GET DIAGNOSTICS v_sold = ROW_COUNT;

  IF v_sold <> v_order.quantity THEN
    RAISE EXCEPTION 'Reserved keys for order % changed; nothing delivered', p_order_id;
  END IF;

  UPDATE public.orders
     SET status = 'delivered',
         delivery_data = p_delivery_data,
         delivered_at = NOW(),  -- starts the dispute window (010_dispute_workflow)
         updated_at = NOW()
   WHERE id = p_order_id;

  UPDATE public.listings
     SET sold_count = sold_count + v_order.quantity
   WHERE id = v_order.listing_id
  RETURNING title INTO v_title;

  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES
    (v_order.buyer_id, 'order', 'Your order is ready!',
     'Order ' || v_order.order_number || ' (' || COALESCE(v_title, 'your purchase')
       || ') was delivered instantly. Open your key vault to view it.',
     '/dashboard/buyer/keys'),
    (v_order.seller_id, 'order', 'Order delivered automatically',
     'Order ' || v_order.order_number || ' was delivered from your key vault. '
       || 'Escrow is held until the buyer confirms.',
     '/dashboard/seller/orders');

  RETURN TRUE;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.complete_instant_delivery(UUID, UUID[], JSONB) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.complete_instant_delivery(UUID, UUID[], JSONB) TO service_role;


-- Lookups the delivery retry job and the buyer key vault use.
CREATE INDEX IF NOT EXISTS idx_listing_keys_order ON public.listing_keys(order_id);

COMMIT;
