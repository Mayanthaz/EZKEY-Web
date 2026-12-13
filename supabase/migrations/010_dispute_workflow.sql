BEGIN;

-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 010: Dispute workflow (buyer claim -> seller reply -> admin decision)
--
-- Follows the procedure of G2G / Eldorado / Eneba:
--   1. While the money is still held in escrow (paid, or up to 72 hours after delivery) the buyer
--      opens a dispute from the order: reason, explanation and up to 5 screenshots.
--   2. The order and its escrow are frozen; the seller is notified and has 24 hours to reply in
--      the dispute chat (text + screenshots). Everyone talks in that chat, admins included.
--   3. An admin takes the dispute and refunds the buyer, pays the seller, or dismisses it.
--   4. If the seller does not reply in time and no admin has taken it, the buyer is refunded
--      automatically. Delivered orders nobody disputes within 72 hours are completed
--      automatically and the seller is paid.
--   5. No dispute once the buyer confirmed the order, the window has passed, or the order is
--      unpaid, cancelled or refunded.
--
-- Also closes holes that let clients write orders, escrow rows and disputes directly, makes
-- balance payments actually take the money, and stops clients confirming payments themselves.
-- ============================================================


-- ============================================================
-- 1. Orders, escrow and disputes only change through the functions
-- ============================================================
DROP POLICY IF EXISTS "Buyers can create orders" ON public.orders;
DROP POLICY IF EXISTS "Users can update own orders" ON public.orders;
DROP POLICY IF EXISTS "System can create escrow transactions" ON public.escrow_transactions;
DROP POLICY IF EXISTS "Users can create disputes" ON public.disputes;
DROP POLICY IF EXISTS "Admins manage disputes" ON public.disputes;

-- Payments are confirmed by the server (payment provider webhook), never by the buyer.
REVOKE EXECUTE ON FUNCTION public.confirm_payment(UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.confirm_payment(UUID, TEXT) TO service_role;

-- The old one-step dispute function is replaced by dispute_open().
DROP FUNCTION IF EXISTS public.dispute_order(UUID, TEXT, TEXT);


-- ============================================================
-- 2. New columns and the dispute chat
-- ============================================================
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS delivered_at TIMESTAMPTZ;
UPDATE public.orders SET delivered_at = updated_at
 WHERE delivered_at IS NULL AND status IN ('delivered', 'completed');

ALTER TABLE public.disputes
  ADD COLUMN IF NOT EXISTS response_due_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS responded_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS auto_resolved BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE public.disputes SET evidence_urls = '{}' WHERE evidence_urls IS NULL;

CREATE TABLE IF NOT EXISTS public.dispute_messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id UUID NOT NULL REFERENCES public.disputes(id) ON DELETE CASCADE,
  sender_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  sender_role TEXT NOT NULL CHECK (sender_role IN ('buyer', 'seller', 'admin', 'system')),
  body TEXT NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  attachments TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_dispute_messages_dispute ON public.dispute_messages(dispute_id, created_at);
CREATE INDEX IF NOT EXISTS idx_disputes_response_due ON public.disputes(response_due_at)
  WHERE status IN ('open', 'under_review');
CREATE INDEX IF NOT EXISTS idx_orders_delivered_at ON public.orders(delivered_at) WHERE status = 'delivered';

-- No policies: read and written only through the functions below.
ALTER TABLE public.dispute_messages ENABLE ROW LEVEL SECURITY;


-- ============================================================
-- 3. Evidence files: private bucket, uploader's own folder, readable by the dispute's parties
--    and admins (through short-lived signed URLs).
-- ============================================================
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('dispute-evidence', 'dispute-evidence', FALSE, 5242880,
        ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO UPDATE
  SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit,
      allowed_mime_types = EXCLUDED.allowed_mime_types;

-- True when the file is attached to a dispute the caller is part of, or the caller is an admin.
CREATE OR REPLACE FUNCTION public.dispute_can_view_file(p_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
  SELECT public.is_admin() OR EXISTS (
    SELECT 1 FROM public.disputes d
     WHERE auth.uid() IN (d.initiated_by, d.against_user)
       AND (p_name = ANY (d.evidence_urls)
            OR EXISTS (SELECT 1 FROM public.dispute_messages m
                        WHERE m.dispute_id = d.id AND p_name = ANY (m.attachments))));
$$;

DROP POLICY IF EXISTS "Dispute evidence: upload to own folder" ON storage.objects;
CREATE POLICY "Dispute evidence: upload to own folder" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'dispute-evidence' AND (storage.foldername(name))[1] = auth.uid()::TEXT);

DROP POLICY IF EXISTS "Dispute evidence: parties and admins read" ON storage.objects;
CREATE POLICY "Dispute evidence: parties and admins read" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id = 'dispute-evidence'
         AND ((storage.foldername(name))[1] = auth.uid()::TEXT OR public.dispute_can_view_file(name)));


-- ============================================================
-- 4. Internal helpers (not callable through the API)
-- ============================================================

-- Rules in one place. Hours are used by the functions and shown to users.
CREATE OR REPLACE FUNCTION public.dispute_internal_settings()
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT jsonb_build_object('window_hours', 72, 'response_hours', 24, 'max_files', 5);
$$;

-- Checks that every file is the caller's own upload in the evidence bucket.
CREATE OR REPLACE FUNCTION public.dispute_internal_files(p_files TEXT[])
RETURNS TEXT[]
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_files TEXT[] := ARRAY(SELECT DISTINCT f FROM unnest(COALESCE(p_files, '{}'::TEXT[])) f
                           WHERE NULLIF(btrim(f), '') IS NOT NULL);
  v_max INT := (public.dispute_internal_settings()->>'max_files')::INT;
  v_file TEXT;
BEGIN
  IF cardinality(v_files) > v_max THEN
    PERFORM public.admin_internal_fail(400, 'TOO_MANY_FILES', 'Attach at most ' || v_max || ' screenshots.');
  END IF;
  FOREACH v_file IN ARRAY v_files LOOP
    IF v_file !~ ('^' || auth.uid()::TEXT || '/[A-Za-z0-9._-]{1,120}$')
       OR NOT EXISTS (SELECT 1 FROM storage.objects o
                       WHERE o.bucket_id = 'dispute-evidence' AND o.name = v_file) THEN
      PERFORM public.admin_internal_fail(400, 'BAD_FILE', 'One of the screenshots was not uploaded correctly. Please upload it again.');
    END IF;
  END LOOP;
  RETURN v_files;
END;
$$;

-- Pays the seller from escrow (buyer confirmation or automatic completion).
CREATE OR REPLACE FUNCTION public.order_internal_release(p_order_id UUID, p_buyer_confirmed BOOLEAN)
RETURNS NUMERIC
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_escrow public.escrow_transactions;
  v_payout NUMERIC(12, 2);
BEGIN
  SELECT * INTO v_escrow FROM public.escrow_transactions
   WHERE order_id = p_order_id AND status = 'held' FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(409, 'ESCROW_NOT_HELD', 'No payment is held for this order.');
  END IF;
  v_payout := v_escrow.amount - v_escrow.platform_fee;

  UPDATE public.escrow_transactions SET status = 'released', released_at = NOW() WHERE id = v_escrow.id;
  UPDATE public.orders SET status = 'completed', buyer_confirmed = p_buyer_confirmed WHERE id = p_order_id;
  UPDATE public.profiles SET balance = balance + v_payout, total_sales = total_sales + 1
   WHERE id = v_escrow.seller_id;
  UPDATE public.profiles SET total_purchases = total_purchases + 1 WHERE id = v_escrow.buyer_id;
  UPDATE public.vendor_details
     SET total_revenue = total_revenue + v_payout, pending_payout = pending_payout + v_payout
   WHERE user_id = v_escrow.seller_id;

  PERFORM public.admin_internal_notify(v_escrow.seller_id, 'escrow', 'Payment released',
    CASE WHEN p_buyer_confirmed THEN 'The buyer confirmed delivery. '
         ELSE 'The dispute window ended without a dispute. ' END
    || '$' || v_payout || ' has been added to your balance.', '/dashboard/seller/payouts');
  RETURN v_payout;
END;
$$;

-- The decision on a dispute: moves the escrow money, updates order and keys, posts the decision
-- in the dispute chat and notifies both sides. p_admin_id NULL = automatic decision.
CREATE OR REPLACE FUNCTION public.dispute_internal_resolve(
  p_id UUID, p_outcome TEXT, p_resolution TEXT, p_admin_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_d public.disputes;
  v_order public.orders;
  v_escrow public.escrow_transactions;
  v_payout NUMERIC(12, 2);
  v_released_keys INT := 0;
  v_revoked_keys INT := 0;
  v_restock INT := 0;
  v_status TEXT;
  v_title TEXT;
BEGIN
  IF p_outcome NOT IN ('refund_buyer', 'release_seller', 'dismiss') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Outcome must be refund_buyer, release_seller or dismiss.');
  END IF;
  SELECT * INTO v_d FROM public.disputes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Dispute not found.');
  END IF;
  IF v_d.status NOT IN ('open', 'under_review') THEN
    PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'This dispute is already ' || v_d.status || '.');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = v_d.order_id FOR UPDATE;
  SELECT * INTO v_escrow FROM public.escrow_transactions WHERE order_id = v_d.order_id FOR UPDATE;

  IF p_outcome IN ('refund_buyer', 'release_seller')
     AND (v_escrow.id IS NULL OR v_escrow.status NOT IN ('held', 'disputed')) THEN
    PERFORM public.admin_internal_fail(409, 'ESCROW_NOT_HELD',
      'No funds are held in escrow for this order (escrow status: '
      || COALESCE(v_escrow.status, 'none') || '). Use dismiss instead.');
  END IF;

  IF p_outcome = 'refund_buyer' THEN
    v_status := 'resolved_buyer';
    UPDATE public.escrow_transactions SET status = 'refunded', completed_at = NOW() WHERE id = v_escrow.id;
    UPDATE public.orders SET status = 'refunded' WHERE id = v_order.id;
    -- A key the buyer already received cannot be sold again.
    UPDATE public.listing_keys SET status = 'revoked' WHERE order_id = v_order.id AND status = 'sold';
    GET DIAGNOSTICS v_revoked_keys = ROW_COUNT;
    UPDATE public.listing_keys SET status = 'available', buyer_id = NULL, order_id = NULL, sold_at = NULL
     WHERE order_id = v_order.id AND status = 'reserved';
    GET DIAGNOSTICS v_released_keys = ROW_COUNT;
    -- Stock comes back for released keys, or for a manual/service order that was never delivered.
    v_restock := CASE
      WHEN v_released_keys > 0 THEN v_released_keys
      WHEN v_revoked_keys = 0 AND v_order.delivered_at IS NULL AND v_order.delivery_data IS NULL
       AND NOT EXISTS (SELECT 1 FROM public.listing_keys k WHERE k.order_id = v_order.id)
      THEN v_order.quantity
      ELSE 0 END;
    IF v_restock > 0 THEN
      UPDATE public.listings
         SET stock_count = stock_count + v_restock,
             status = CASE WHEN status = 'sold_out' THEN 'active' ELSE status END
       WHERE id = v_order.listing_id;
    END IF;
    IF v_escrow.payment_method = 'balance' THEN
      UPDATE public.profiles SET balance = balance + v_escrow.amount WHERE id = v_escrow.buyer_id;
    END IF;
    UPDATE public.payments SET status = 'refunded' WHERE order_id = v_order.id AND status = 'succeeded';
    v_title := 'Dispute resolved: buyer refunded';

  ELSIF p_outcome = 'release_seller' THEN
    v_status := 'resolved_seller';
    v_payout := v_escrow.amount - v_escrow.platform_fee;
    UPDATE public.escrow_transactions SET status = 'released', released_at = NOW() WHERE id = v_escrow.id;
    UPDATE public.orders SET status = 'completed' WHERE id = v_order.id;
    UPDATE public.profiles SET balance = balance + v_payout, total_sales = total_sales + 1
     WHERE id = v_escrow.seller_id;
    UPDATE public.profiles SET total_purchases = total_purchases + 1 WHERE id = v_escrow.buyer_id;
    UPDATE public.vendor_details
       SET total_revenue = total_revenue + v_payout, pending_payout = pending_payout + v_payout
     WHERE user_id = v_escrow.seller_id;
    v_title := 'Dispute resolved: payment released to seller';

  ELSE
    v_status := 'closed';
    IF v_escrow.id IS NOT NULL AND v_escrow.status = 'disputed' THEN
      UPDATE public.escrow_transactions SET status = 'held' WHERE id = v_escrow.id;
    END IF;
    IF v_order.status = 'disputed' THEN
      UPDATE public.orders
         SET status = CASE
           WHEN v_order.delivered_at IS NOT NULL OR v_order.delivery_data IS NOT NULL
             OR EXISTS (SELECT 1 FROM public.listing_keys k WHERE k.order_id = v_order.id AND k.status = 'sold')
           THEN 'delivered' ELSE 'paid' END
       WHERE id = v_order.id;
    END IF;
    v_title := 'Dispute closed';
  END IF;

  UPDATE public.disputes
     SET status = v_status, resolution = p_resolution, resolved_by = p_admin_id, resolved_at = NOW(),
         assigned_admin_id = COALESCE(assigned_admin_id, p_admin_id),
         auto_resolved = (p_admin_id IS NULL)
   WHERE id = p_id;

  INSERT INTO public.dispute_messages (dispute_id, sender_id, sender_role, body)
  VALUES (p_id, p_admin_id, CASE WHEN p_admin_id IS NULL THEN 'system' ELSE 'admin' END,
          LEFT(v_title || '. ' || p_resolution, 2000));

  PERFORM public.admin_internal_notify(v_order.buyer_id, 'order', v_title, p_resolution,
    '/dashboard/buyer/disputes/' || p_id);
  PERFORM public.admin_internal_notify(v_order.seller_id, 'order', v_title, p_resolution,
    '/dashboard/seller/disputes/' || p_id);

  RETURN jsonb_build_object('ok', TRUE, 'status', v_status, 'outcome', p_outcome,
    'order_id', v_order.id, 'escrow_amount', v_escrow.amount, 'seller_payout', v_payout,
    'keys_revoked', v_revoked_keys, 'keys_released', v_released_keys, 'restocked', v_restock,
    'order_status', (SELECT status FROM public.orders WHERE id = v_order.id));
END;
$$;

-- Shape of one dispute for the buyer, the seller or an admin.
CREATE OR REPLACE FUNCTION public.dispute_internal_detail(p_id UUID, p_viewer UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'id', d.id, 'reason', d.reason, 'description', d.description, 'status', d.status,
    'resolution', d.resolution, 'created_at', d.created_at, 'resolved_at', d.resolved_at,
    'response_due_at', d.response_due_at, 'responded_at', d.responded_at,
    'auto_resolved', d.auto_resolved, 'evidence', to_jsonb(COALESCE(d.evidence_urls, '{}')),
    'assigned_admin_id', d.assigned_admin_id,
    'order', jsonb_build_object('id', o.id, 'order_number', o.order_number, 'quantity', o.quantity,
                                'total_price', o.total_price, 'platform_fee', o.platform_fee,
                                'status', o.status, 'created_at', o.created_at,
                                'delivered_at', o.delivered_at),
    'listing', jsonb_build_object('title', l.title, 'platform', l.platform, 'delivery_type', l.delivery_type),
    'buyer', jsonb_build_object('id', b.id, 'username', b.username),
    'seller', jsonb_build_object('id', s.id, 'username', s.username),
    'escrow', CASE WHEN e.id IS NULL THEN NULL
                   ELSE jsonb_build_object('status', e.status, 'amount', e.amount,
                                           'payment_method', e.payment_method) END,
    'messages', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
               'id', m.id, 'sender_role', m.sender_role, 'body', m.body,
               'attachments', to_jsonb(m.attachments), 'created_at', m.created_at,
               'mine', m.sender_id IS NOT NULL AND m.sender_id = p_viewer,
               'sender_name', CASE m.sender_role
                                WHEN 'buyer' THEN b.username
                                WHEN 'seller' THEN s.username
                                WHEN 'admin' THEN 'EZKEY Support'
                                ELSE 'EZKEY' END)
             ORDER BY m.created_at)
        FROM public.dispute_messages m WHERE m.dispute_id = d.id), '[]'::jsonb)
  )
    FROM public.disputes d
    JOIN public.orders o ON o.id = d.order_id
    LEFT JOIN public.listings l ON l.id = o.listing_id
    LEFT JOIN public.profiles b ON b.id = o.buyer_id
    LEFT JOIN public.profiles s ON s.id = o.seller_id
    LEFT JOIN public.escrow_transactions e ON e.order_id = o.id
   WHERE d.id = p_id;
$$;


-- ============================================================
-- 5. Order functions (same signatures as before)
-- ============================================================

-- Balance payments are taken from the buyer's balance at once and held in escrow; other
-- methods wait for the payment provider (confirm_payment, server only).
CREATE OR REPLACE FUNCTION public.place_order(
  p_listing_id UUID, p_quantity INTEGER DEFAULT 1, p_payment_method TEXT DEFAULT 'stripe'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_listing public.listings;
  v_buyer public.profiles;
  v_order_id UUID;
  v_escrow_id UUID;
  v_total NUMERIC(10, 2);
  v_fee NUMERIC(10, 2);
  v_paid BOOLEAN := p_payment_method = 'balance';
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in to buy.');
  END IF;
  IF p_payment_method NOT IN ('stripe', 'paypal', 'balance') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Unknown payment method.');
  END IF;
  IF COALESCE(p_quantity, 0) < 1 OR p_quantity > 100 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Quantity must be between 1 and 100.');
  END IF;
  SELECT * INTO v_buyer FROM public.profiles WHERE id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR v_buyer.status <> 'active' THEN
    PERFORM public.admin_internal_fail(403, 'ACCOUNT_RESTRICTED', 'Your account cannot place orders.');
  END IF;

  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id AND status = 'active' FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'This listing is not available.');
  END IF;
  IF v_listing.seller_id = auth.uid() THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'You cannot buy your own listing.');
  END IF;
  IF v_listing.stock_count < p_quantity THEN
    PERFORM public.admin_internal_fail(409, 'NO_STOCK', 'Only ' || v_listing.stock_count || ' left in stock.');
  END IF;

  v_total := v_listing.price * p_quantity;
  v_fee := ROUND(v_total * 0.05, 2);

  IF v_paid THEN
    IF v_buyer.balance < v_total THEN
      PERFORM public.admin_internal_fail(409, 'INSUFFICIENT_BALANCE',
        'Your balance ($' || v_buyer.balance || ') is not enough for this order ($' || v_total || ').');
    END IF;
    UPDATE public.profiles SET balance = balance - v_total WHERE id = auth.uid();
  END IF;

  INSERT INTO public.orders (buyer_id, seller_id, listing_id, quantity, unit_price, total_price, platform_fee, status)
  VALUES (auth.uid(), v_listing.seller_id, p_listing_id, p_quantity, v_listing.price, v_total, v_fee,
          CASE WHEN v_paid THEN 'paid' ELSE 'pending' END)
  RETURNING id INTO v_order_id;

  INSERT INTO public.escrow_transactions (order_id, buyer_id, seller_id, amount, platform_fee, payment_method, status, held_at)
  VALUES (v_order_id, auth.uid(), v_listing.seller_id, v_total, v_fee, p_payment_method,
          CASE WHEN v_paid THEN 'held' ELSE 'pending' END, CASE WHEN v_paid THEN NOW() END)
  RETURNING id INTO v_escrow_id;

  IF v_listing.delivery_type = 'instant' THEN
    UPDATE public.listing_keys SET status = 'reserved', buyer_id = auth.uid(), order_id = v_order_id
     WHERE id IN (SELECT id FROM public.listing_keys
                   WHERE listing_id = p_listing_id AND status = 'available'
                   ORDER BY created_at LIMIT p_quantity FOR UPDATE SKIP LOCKED);
  END IF;
  UPDATE public.listings SET stock_count = stock_count - p_quantity WHERE id = p_listing_id;

  PERFORM public.admin_internal_notify(v_listing.seller_id, 'order', 'New order received',
    'You have a new ' || CASE WHEN v_paid THEN 'paid ' ELSE '' END || 'order for "' || v_listing.title || '".',
    '/dashboard/seller/orders');

  RETURN jsonb_build_object('order_id', v_order_id, 'escrow_id', v_escrow_id, 'total_price', v_total,
                            'platform_fee', v_fee, 'status', CASE WHEN v_paid THEN 'paid' ELSE 'pending' END);
END;
$$;

CREATE OR REPLACE FUNCTION public.deliver_order(p_order_id UUID, p_delivery_data JSONB DEFAULT '{}')
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_order public.orders;
BEGIN
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND seller_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Order not found or unauthorized';
  END IF;
  IF v_order.status NOT IN ('paid', 'processing') THEN
    RAISE EXCEPTION 'Order not in a deliverable state';
  END IF;

  UPDATE public.listing_keys SET status = 'sold', sold_at = NOW()
   WHERE order_id = p_order_id AND status = 'reserved';
  UPDATE public.orders SET status = 'delivered', delivery_data = p_delivery_data, delivered_at = NOW()
   WHERE id = p_order_id;
  UPDATE public.listings SET sold_count = sold_count + v_order.quantity WHERE id = v_order.listing_id;

  PERFORM public.admin_internal_notify(v_order.buyer_id, 'order', 'Order delivered',
    'Your order has been delivered. Check it and confirm, or report a problem within '
    || (public.dispute_internal_settings()->>'window_hours') || ' hours.', '/dashboard/buyer/orders');
END;
$$;

CREATE OR REPLACE FUNCTION public.confirm_delivery(p_order_id UUID)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.orders WHERE id = p_order_id AND buyer_id = auth.uid()) THEN
    RAISE EXCEPTION 'Escrow not found or not in held status';
  END IF;
  PERFORM public.order_internal_release(p_order_id, TRUE);
END;
$$;


-- ============================================================
-- 6. Buyer and seller dispute functions
-- ============================================================

-- The buyer's orders with what they can do next.
CREATE OR REPLACE FUNCTION public.buyer_list_orders()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_window INTERVAL := make_interval(hours => (public.dispute_internal_settings()->>'window_hours')::INT);
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  RETURN jsonb_build_object('rows', COALESCE((
    SELECT jsonb_agg(x.r ORDER BY x.ts DESC) FROM (
      SELECT jsonb_build_object(
               'id', o.id, 'order_number', o.order_number, 'quantity', o.quantity,
               'total_price', o.total_price, 'status', o.status, 'created_at', o.created_at,
               'delivered_at', o.delivered_at,
               'listing', jsonb_build_object('title', l.title, 'platform', l.platform),
               'seller', jsonb_build_object('username', s.username),
               'escrow_status', e.status,
               'dispute', CASE WHEN d.id IS NULL THEN NULL
                               ELSE jsonb_build_object('id', d.id, 'status', d.status) END,
               'can_confirm', o.status = 'delivered' AND e.status = 'held',
               'can_dispute', d.id IS NULL AND e.status = 'held'
                              AND (o.status IN ('paid', 'processing')
                                   OR (o.status = 'delivered' AND o.delivered_at + v_window > NOW())),
               'dispute_deadline', CASE WHEN o.status = 'delivered' THEN o.delivered_at + v_window END
             ) AS r,
             o.created_at AS ts
        FROM public.orders o
        LEFT JOIN public.listings l ON l.id = o.listing_id
        LEFT JOIN public.profiles s ON s.id = o.seller_id
        LEFT JOIN public.escrow_transactions e ON e.order_id = o.id
        LEFT JOIN public.disputes d ON d.order_id = o.id
       WHERE o.buyer_id = auth.uid()
       ORDER BY o.created_at DESC
       LIMIT 200
    ) x), '[]'::jsonb));
END;
$$;

-- Step 1: the buyer reports a problem. Freezes the order and its escrow.
CREATE OR REPLACE FUNCTION public.dispute_open(
  p_order_id UUID, p_reason TEXT, p_description TEXT, p_evidence TEXT[] DEFAULT '{}'
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_settings JSONB := public.dispute_internal_settings();
  v_order public.orders;
  v_escrow public.escrow_transactions;
  v_description TEXT;
  v_files TEXT[];
  v_due TIMESTAMPTZ := NOW() + make_interval(hours => (v_settings->>'response_hours')::INT);
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id AND buyer_id = auth.uid() FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Order not found.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.disputes WHERE order_id = p_order_id) THEN
    PERFORM public.admin_internal_fail(409, 'ALREADY_DISPUTED', 'A dispute was already opened for this order.');
  END IF;
  IF v_order.status NOT IN ('paid', 'processing', 'delivered') THEN
    PERFORM public.admin_internal_fail(409, 'NOT_DISPUTABLE',
      CASE v_order.status
        WHEN 'completed' THEN 'You already confirmed this order, so it can no longer be disputed.'
        WHEN 'pending' THEN 'This order has not been paid yet.'
        ELSE 'This order is ' || v_order.status || ' and can no longer be disputed.' END);
  END IF;
  IF v_order.status = 'delivered'
     AND v_order.delivered_at + make_interval(hours => (v_settings->>'window_hours')::INT) < NOW() THEN
    PERFORM public.admin_internal_fail(409, 'WINDOW_CLOSED',
      'Problems must be reported within ' || (v_settings->>'window_hours') || ' hours of delivery.');
  END IF;
  SELECT * INTO v_escrow FROM public.escrow_transactions WHERE order_id = p_order_id FOR UPDATE;
  IF NOT FOUND OR v_escrow.status <> 'held' THEN
    PERFORM public.admin_internal_fail(409, 'ESCROW_NOT_HELD', 'The payment for this order is not held any more.');
  END IF;
  IF p_reason NOT IN ('not_delivered', 'wrong_item', 'invalid_key', 'fraud', 'other') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Choose what went wrong.');
  END IF;
  v_description := public.admin_internal_text(p_description, 2000, 'Explanation', TRUE);
  IF length(v_description) < 20 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Please explain the problem in at least 20 characters.');
  END IF;
  v_files := public.dispute_internal_files(p_evidence);

  INSERT INTO public.disputes (order_id, escrow_id, initiated_by, against_user, reason, description,
                               evidence_urls, status, opened_by_type, response_due_at)
  VALUES (p_order_id, v_escrow.id, auth.uid(), v_order.seller_id, p_reason, v_description,
          v_files, 'open', 'buyer', v_due)
  RETURNING id INTO v_id;

  UPDATE public.orders SET status = 'disputed' WHERE id = p_order_id;
  UPDATE public.escrow_transactions SET status = 'disputed' WHERE id = v_escrow.id;

  INSERT INTO public.dispute_messages (dispute_id, sender_id, sender_role, body)
  VALUES (v_id, NULL, 'system',
    'Dispute opened. The payment is on hold. The seller has ' || (v_settings->>'response_hours')
    || ' hours to reply here; if they do not, the buyer is refunded automatically. An EZKEY admin will review the case.');

  PERFORM public.admin_internal_notify(v_order.seller_id, 'order', 'A buyer reported a problem',
    'Order ' || v_order.order_number || ': reply within ' || (v_settings->>'response_hours')
    || ' hours or the buyer is refunded automatically.', '/dashboard/seller/disputes/' || v_id);

  RETURN jsonb_build_object('id', v_id, 'response_due_at', v_due);
END;
$$;

-- Steps 2 and 3: buyer and seller talk in the dispute chat. The seller's first message is their reply.
CREATE OR REPLACE FUNCTION public.dispute_send_message(p_dispute_id UUID, p_body TEXT, p_attachments TEXT[] DEFAULT '{}')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_d public.disputes;
  v_order public.orders;
  v_role TEXT;
  v_body TEXT := public.admin_internal_text(p_body, 2000, 'Message', TRUE);
  v_files TEXT[];
  v_other UUID;
BEGIN
  SELECT * INTO v_d FROM public.disputes WHERE id = p_dispute_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Dispute not found.');
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_d.order_id;
  v_role := CASE auth.uid() WHEN v_order.buyer_id THEN 'buyer' WHEN v_order.seller_id THEN 'seller' END;
  IF v_role IS NULL THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Dispute not found.');
  END IF;
  IF v_d.status NOT IN ('open', 'under_review') THEN
    PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'This dispute is closed.');
  END IF;
  v_files := public.dispute_internal_files(p_attachments);

  INSERT INTO public.dispute_messages (dispute_id, sender_id, sender_role, body, attachments)
  VALUES (p_dispute_id, auth.uid(), v_role, v_body, v_files);

  IF auth.uid() = v_d.against_user AND v_d.responded_at IS NULL THEN
    UPDATE public.disputes SET responded_at = NOW() WHERE id = p_dispute_id;
  END IF;

  v_other := CASE v_role WHEN 'buyer' THEN v_order.seller_id ELSE v_order.buyer_id END;
  PERFORM public.admin_internal_notify(v_other, 'message', 'New message in a dispute',
    'Order ' || v_order.order_number || ': ' || LEFT(v_body, 120),
    CASE v_role WHEN 'buyer' THEN '/dashboard/seller/disputes/' ELSE '/dashboard/buyer/disputes/' END || p_dispute_id);

  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- p_role: 'buyer' = disputes I opened, 'seller' = disputes about my sales.
CREATE OR REPLACE FUNCTION public.dispute_list_mine(p_role TEXT DEFAULT 'buyer')
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  RETURN jsonb_build_object('rows', COALESCE((
    SELECT jsonb_agg(x.r ORDER BY x.ts DESC) FROM (
      SELECT jsonb_build_object(
               'id', d.id, 'reason', d.reason, 'status', d.status, 'created_at', d.created_at,
               'response_due_at', d.response_due_at, 'responded_at', d.responded_at,
               'resolution', d.resolution, 'resolved_at', d.resolved_at,
               'order', jsonb_build_object('order_number', o.order_number, 'total_price', o.total_price),
               'listing', jsonb_build_object('title', l.title),
               'other_party', CASE WHEN p_role = 'seller' THEN b.username ELSE s.username END,
               'last_message_at', (SELECT max(m.created_at) FROM public.dispute_messages m WHERE m.dispute_id = d.id)
             ) AS r,
             d.created_at AS ts
        FROM public.disputes d
        JOIN public.orders o ON o.id = d.order_id
        LEFT JOIN public.listings l ON l.id = o.listing_id
        LEFT JOIN public.profiles b ON b.id = o.buyer_id
        LEFT JOIN public.profiles s ON s.id = o.seller_id
       WHERE (p_role = 'seller' AND o.seller_id = auth.uid())
          OR (p_role IS DISTINCT FROM 'seller' AND o.buyer_id = auth.uid())
       ORDER BY d.created_at DESC
       LIMIT 200
    ) x), '[]'::jsonb));
END;
$$;

CREATE OR REPLACE FUNCTION public.dispute_get(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_order public.orders;
  v_detail JSONB;
BEGIN
  SELECT o.* INTO v_order FROM public.disputes d JOIN public.orders o ON o.id = d.order_id WHERE d.id = p_id;
  IF NOT FOUND OR auth.uid() IS NULL OR auth.uid() NOT IN (v_order.buyer_id, v_order.seller_id) THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Dispute not found.');
  END IF;
  v_detail := public.dispute_internal_detail(p_id, auth.uid());
  RETURN v_detail || jsonb_build_object(
    'my_role', CASE WHEN auth.uid() = v_order.buyer_id THEN 'buyer' ELSE 'seller' END,
    'can_reply', v_detail->>'status' IN ('open', 'under_review'),
    'settings', public.dispute_internal_settings());
END;
$$;


-- ============================================================
-- 7. Admin side
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_disputes(
  p_status TEXT DEFAULT NULL, p_scope TEXT DEFAULT NULL, p_page INT DEFAULT 1, p_page_size INT DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
  v_size INT := LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100);
  v_page INT := LEAST(GREATEST(COALESCE(p_page, 1), 1), 100000);
  v_total BIGINT;
  v_rows JSONB;
BEGIN
  SELECT count(*) INTO v_total FROM public.disputes d
   WHERE (NULLIF(p_status, '') IS NULL OR d.status = p_status)
     AND (COALESCE(p_scope, '') = ''
          OR (p_scope = 'mine' AND d.assigned_admin_id = v_admin.id)
          OR (p_scope = 'unassigned' AND d.assigned_admin_id IS NULL));

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.open_first, s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', d.id, 'order_id', d.order_id, 'reason', d.reason, 'description', d.description,
               'evidence_urls', to_jsonb(COALESCE(d.evidence_urls, '{}')), 'status', d.status,
               'resolution', d.resolution, 'opened_by_type', d.opened_by_type, 'created_at', d.created_at,
               'resolved_at', d.resolved_at, 'assigned_admin_id', d.assigned_admin_id,
               'response_due_at', d.response_due_at, 'responded_at', d.responded_at,
               'auto_resolved', d.auto_resolved,
               'seller_overdue', d.status IN ('open', 'under_review') AND d.responded_at IS NULL
                                 AND d.response_due_at < NOW(),
               'message_count', (SELECT count(*) FROM public.dispute_messages m
                                  WHERE m.dispute_id = d.id AND m.sender_role <> 'system'),
               'initiator', jsonb_build_object('username', pi.username),
               'against', jsonb_build_object('username', pa.username),
               'order', jsonb_build_object('order_number', o.order_number, 'total_price', o.total_price,
                                           'platform_fee', o.platform_fee, 'status', o.status),
               'escrow', CASE WHEN e.id IS NULL THEN NULL
                              ELSE jsonb_build_object('status', e.status, 'amount', e.amount,
                                                      'payment_method', e.payment_method) END,
               'assigned', CASE WHEN aa.id IS NULL THEN NULL
                                ELSE jsonb_build_object('id', aa.id, 'admin_name', aa.admin_name) END,
               'resolver', CASE WHEN ar.id IS NULL THEN NULL
                                ELSE jsonb_build_object('admin_name', ar.admin_name) END
             ) AS r,
             CASE WHEN d.status IN ('open', 'under_review') THEN 0 ELSE 1 END AS open_first,
             d.created_at AS ts
        FROM public.disputes d
        LEFT JOIN public.orders o ON o.id = d.order_id
        LEFT JOIN public.escrow_transactions e ON e.order_id = d.order_id
        LEFT JOIN public.profiles pi ON pi.id = d.initiated_by
        LEFT JOIN public.profiles pa ON pa.id = d.against_user
        LEFT JOIN public.admins aa ON aa.id = d.assigned_admin_id
        LEFT JOIN public.admins ar ON ar.id = d.resolved_by
       WHERE (NULLIF(p_status, '') IS NULL OR d.status = p_status)
         AND (COALESCE(p_scope, '') = ''
              OR (p_scope = 'mine' AND d.assigned_admin_id = v_admin.id)
              OR (p_scope = 'unassigned' AND d.assigned_admin_id IS NULL))
       ORDER BY CASE WHEN d.status IN ('open', 'under_review') THEN 0 ELSE 1 END, d.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

-- Everything about one dispute: both sides' explanations, screenshots and the chat.
CREATE OR REPLACE FUNCTION public.admin_get_dispute(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
  v_detail JSONB := public.dispute_internal_detail(p_id, v_admin.id);
BEGIN
  IF v_detail IS NULL THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Dispute not found.');
  END IF;
  RETURN v_detail || jsonb_build_object(
    'files', (SELECT to_jsonb(ARRAY(
                SELECT DISTINCT f FROM (
                  SELECT unnest(COALESCE(d.evidence_urls, '{}')) f FROM public.disputes d WHERE d.id = p_id
                  UNION ALL
                  SELECT unnest(m.attachments) FROM public.dispute_messages m WHERE m.dispute_id = p_id) x))),
    'assigned', (SELECT jsonb_build_object('id', a.id, 'admin_name', a.admin_name)
                   FROM public.disputes d JOIN public.admins a ON a.id = d.assigned_admin_id WHERE d.id = p_id),
    'resolver', (SELECT jsonb_build_object('admin_name', a.admin_name)
                   FROM public.disputes d JOIN public.admins a ON a.id = d.resolved_by WHERE d.id = p_id));
END;
$$;

-- An admin message in the dispute chat (questions to either side). Seen by buyer and seller.
CREATE OR REPLACE FUNCTION public.admin_dispute_message(p_id UUID, p_body TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('disputes');
  v_body TEXT := public.admin_internal_text(p_body, 2000, 'Message', TRUE);
  v_d public.disputes;
  v_order public.orders;
BEGIN
  SELECT * INTO v_d FROM public.disputes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Dispute not found.');
  END IF;
  IF v_d.status NOT IN ('open', 'under_review') THEN
    PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'This dispute is already ' || v_d.status || '.');
  END IF;
  SELECT * INTO v_order FROM public.orders WHERE id = v_d.order_id;

  INSERT INTO public.dispute_messages (dispute_id, sender_id, sender_role, body)
  VALUES (p_id, v_admin.id, 'admin', v_body);
  -- Writing in a dispute takes it, so the seller deadline no longer auto-refunds it.
  UPDATE public.disputes
     SET assigned_admin_id = COALESCE(assigned_admin_id, v_admin.id), status = 'under_review'
   WHERE id = p_id;

  PERFORM public.admin_internal_notify(v_order.buyer_id, 'message', 'EZKEY Support replied in your dispute',
    LEFT(v_body, 120), '/dashboard/buyer/disputes/' || p_id);
  PERFORM public.admin_internal_notify(v_order.seller_id, 'message', 'EZKEY Support replied in a dispute',
    LEFT(v_body, 120), '/dashboard/seller/disputes/' || p_id);
  PERFORM public.admin_internal_log(v_admin.id, 'dispute.message', 'dispute', p_id::TEXT,
    jsonb_build_object('length', length(v_body)));
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

-- Same rules and permission checks as before; the money logic lives in dispute_internal_resolve.
CREATE OR REPLACE FUNCTION public.admin_resolve_dispute(p_id UUID, p_outcome TEXT, p_resolution TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('disputes');
  v_resolution TEXT := public.admin_internal_text(p_resolution, 2000, 'Resolution', TRUE);
  v_d public.disputes;
  v_result JSONB;
BEGIN
  SELECT * INTO v_d FROM public.disputes WHERE id = p_id;
  IF FOUND AND v_d.assigned_admin_id IS NOT NULL AND v_d.assigned_admin_id <> v_admin.id
     AND v_admin.role <> 'super_admin' THEN
    PERFORM public.admin_internal_fail(403, 'FORBIDDEN', 'This dispute is assigned to another admin.');
  END IF;

  v_result := public.dispute_internal_resolve(p_id, p_outcome, v_resolution, v_admin.id);

  PERFORM public.admin_internal_log(v_admin.id, 'dispute.resolve', 'dispute', p_id::TEXT,
    jsonb_strip_nulls(v_result - 'ok' - 'status'));
  RETURN jsonb_build_object('ok', TRUE, 'status', v_result->'status', 'order_status', v_result->'order_status');
END;
$$;


-- ============================================================
-- 8. Deadlines (run every 10 minutes)
--    - seller did not reply in time and no admin took the case: refund the buyer
--    - delivered, nobody disputed it within the window: pay the seller
-- ============================================================
CREATE OR REPLACE FUNCTION public.process_dispute_deadlines()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_window INTERVAL := make_interval(hours => (public.dispute_internal_settings()->>'window_hours')::INT);
  v_id UUID;
  v_refunded INT := 0;
  v_completed INT := 0;
  v_failed INT := 0;
BEGIN
  FOR v_id IN
    SELECT d.id FROM public.disputes d
     WHERE d.status = 'open' AND d.assigned_admin_id IS NULL
       AND d.responded_at IS NULL AND d.response_due_at < NOW()
     ORDER BY d.response_due_at
     LIMIT 100
  LOOP
    BEGIN
      PERFORM public.dispute_internal_resolve(v_id, 'refund_buyer',
        'The seller did not reply within ' || (public.dispute_internal_settings()->>'response_hours')
        || ' hours, so the buyer was refunded automatically.', NULL);
      v_refunded := v_refunded + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
    END;
  END LOOP;

  FOR v_id IN
    SELECT o.id FROM public.orders o
      JOIN public.escrow_transactions e ON e.order_id = o.id AND e.status = 'held'
     WHERE o.status = 'delivered' AND o.delivered_at + v_window < NOW()
       AND NOT EXISTS (SELECT 1 FROM public.disputes d
                        WHERE d.order_id = o.id AND d.status IN ('open', 'under_review'))
     ORDER BY o.delivered_at
     LIMIT 200
  LOOP
    BEGIN
      PERFORM public.order_internal_release(v_id, FALSE);
      v_completed := v_completed + 1;
    EXCEPTION WHEN OTHERS THEN
      v_failed := v_failed + 1;
    END;
  END LOOP;

  RETURN jsonb_build_object('refunded', v_refunded, 'completed', v_completed, 'failed', v_failed);
END;
$$;

CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('ezkey-dispute-deadlines', '*/10 * * * *', 'SELECT public.process_dispute_deadlines()');


-- ============================================================
-- 9. Permissions
-- ============================================================
DO $$
DECLARE
  f RECORD;
  v_user_fns TEXT[] := ARRAY['place_order', 'deliver_order', 'confirm_delivery', 'buyer_list_orders',
                             'dispute_open', 'dispute_send_message', 'dispute_list_mine', 'dispute_get',
                             'admin_list_disputes', 'admin_get_dispute', 'admin_dispute_message',
                             'admin_resolve_dispute'];
  v_server_fns TEXT[] := ARRAY['dispute_internal_settings', 'dispute_internal_files', 'dispute_internal_resolve',
                               'dispute_internal_detail', 'order_internal_release', 'process_dispute_deadlines'];
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname
             FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname = ANY (v_user_fns || v_server_fns)
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    IF f.proname = ANY (v_user_fns) THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;

-- Storage policies call this as the signed-in user.
REVOKE ALL ON FUNCTION public.dispute_can_view_file(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dispute_can_view_file(TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
