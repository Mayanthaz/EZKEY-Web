-- ============================================================
-- 012: Buyer balance, top-ups, dashboard summary and key vault
-- ============================================================
-- Checkout pays from profiles.balance through place_order (010). Buyers need a way to
-- add funds, see their balance and read the keys sellers delivered to them.
--
-- There is no live payment gateway yet, so buyer_top_up is a simulated deposit: it is
-- capped per call and per day and every top-up is recorded in balance_top_ups.

-- ------------------------------------------------------------
-- 1. Top-up ledger
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.balance_top_ups (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  amount DECIMAL(10, 2) NOT NULL CHECK (amount > 0),
  method TEXT NOT NULL DEFAULT 'card' CHECK (method IN ('card', 'paypal')),
  reference TEXT NOT NULL UNIQUE DEFAULT 'TOP-' || UPPER(LEFT(uuid_generate_v4()::TEXT, 8)),
  balance_after DECIMAL(12, 2) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_balance_top_ups_user ON public.balance_top_ups(user_id, created_at DESC);

ALTER TABLE public.balance_top_ups ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users read own top-ups" ON public.balance_top_ups;
CREATE POLICY "Users read own top-ups" ON public.balance_top_ups FOR SELECT TO authenticated
  USING (user_id = auth.uid());
-- No insert/update policies: rows are only written by buyer_top_up.


-- ------------------------------------------------------------
-- 2. buyer_top_up: simulated deposit into profiles.balance
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.buyer_top_up(p_amount NUMERIC, p_method TEXT DEFAULT 'card')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_amount NUMERIC(10, 2) := ROUND(COALESCE(p_amount, 0), 2);
  v_today NUMERIC(12, 2);
  v_profile public.profiles;
  v_ref TEXT;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  IF p_method NOT IN ('card', 'paypal') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Unknown payment method.');
  END IF;
  IF v_amount < 1 OR v_amount > 500 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Top-ups must be between $1 and $500.');
  END IF;

  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid() FOR UPDATE;
  IF NOT FOUND OR v_profile.status <> 'active' THEN
    PERFORM public.admin_internal_fail(403, 'ACCOUNT_RESTRICTED', 'Your account cannot add funds.');
  END IF;

  SELECT COALESCE(SUM(amount), 0) INTO v_today
    FROM public.balance_top_ups
   WHERE user_id = auth.uid() AND created_at > NOW() - INTERVAL '24 hours';
  IF v_today + v_amount > 1000 THEN
    PERFORM public.admin_internal_fail(409, 'LIMIT_REACHED',
      'You can add up to $1000 in 24 hours. $' || (1000 - v_today) || ' left today.');
  END IF;

  UPDATE public.profiles SET balance = balance + v_amount WHERE id = auth.uid()
  RETURNING * INTO v_profile;

  INSERT INTO public.balance_top_ups (user_id, amount, method, balance_after)
  VALUES (auth.uid(), v_amount, p_method, v_profile.balance)
  RETURNING reference INTO v_ref;

  PERFORM public.admin_internal_notify(auth.uid(), 'payment', 'Funds added',
    '$' || v_amount || ' was added to your EZKEY balance.', '/dashboard/buyer');

  RETURN jsonb_build_object('balance', v_profile.balance, 'amount', v_amount, 'reference', v_ref);
END;
$$;


-- ------------------------------------------------------------
-- 3. buyer_summary: balance and dashboard numbers
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.buyer_summary()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_profile public.profiles;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = auth.uid();

  RETURN jsonb_build_object(
    'balance', COALESCE(v_profile.balance, 0),
    'total_orders', (SELECT COUNT(*) FROM public.orders WHERE buyer_id = auth.uid()),
    'active_orders', (SELECT COUNT(*) FROM public.orders WHERE buyer_id = auth.uid()
                        AND status IN ('pending', 'paid', 'processing', 'delivered', 'disputed')),
    'total_spent', (SELECT COALESCE(SUM(total_price), 0) FROM public.orders
                      WHERE buyer_id = auth.uid() AND status IN ('paid', 'processing', 'delivered', 'completed', 'disputed')),
    'keys_count', (SELECT COALESCE(SUM(jsonb_array_length(o.delivery_data->'keys')), 0)
                     FROM public.orders o
                    WHERE o.buyer_id = auth.uid() AND o.status IN ('delivered', 'completed', 'disputed')
                      AND jsonb_typeof(o.delivery_data->'keys') = 'array'),
    'recent_orders', COALESCE((
      SELECT jsonb_agg(x.r ORDER BY x.ts DESC) FROM (
        SELECT jsonb_build_object('id', o.id, 'order_number', o.order_number, 'title', l.title,
                                  'platform', l.platform, 'total_price', o.total_price,
                                  'status', o.status, 'created_at', o.created_at) AS r,
               o.created_at AS ts
          FROM public.orders o
          LEFT JOIN public.listings l ON l.id = o.listing_id
         WHERE o.buyer_id = auth.uid()
         ORDER BY o.created_at DESC
         LIMIT 5) x), '[]'::jsonb),
    'recent_top_ups', COALESCE((
      SELECT jsonb_agg(jsonb_build_object('reference', t.reference, 'amount', t.amount,
                                          'method', t.method, 'created_at', t.created_at)
                       ORDER BY t.created_at DESC)
        FROM (SELECT * FROM public.balance_top_ups WHERE user_id = auth.uid()
               ORDER BY created_at DESC LIMIT 5) t), '[]'::jsonb)
  );
END;
$$;


-- ------------------------------------------------------------
-- 4. buyer_list_keys: keys delivered to the buyer
-- ------------------------------------------------------------
-- Sellers deliver keys through the backend, which stores them in orders.delivery_data.keys.
-- Keys stay visible while the order is delivered, completed or disputed; refunded or
-- cancelled orders no longer show them.
CREATE OR REPLACE FUNCTION public.buyer_list_keys()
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
    SELECT jsonb_agg(jsonb_build_object(
             'id', o.id::TEXT || '-' || k.ord,
             'order_id', o.id, 'order_number', o.order_number,
             'title', l.title, 'platform', l.platform,
             'key', k.value, 'note', o.delivery_data->>'note',
             'status', o.status, 'delivered_at', o.delivered_at)
           ORDER BY o.delivered_at DESC NULLS LAST, k.ord)
      FROM public.orders o
      LEFT JOIN public.listings l ON l.id = o.listing_id
      CROSS JOIN LATERAL jsonb_array_elements_text(
        CASE WHEN jsonb_typeof(o.delivery_data->'keys') = 'array'
             THEN o.delivery_data->'keys' ELSE '[]'::jsonb END) WITH ORDINALITY AS k(value, ord)
     WHERE o.buyer_id = auth.uid() AND o.status IN ('delivered', 'completed', 'disputed')
  ), '[]'::jsonb));
END;
$$;


-- ------------------------------------------------------------
-- 5. Grants
-- ------------------------------------------------------------
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig
             FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('buyer_top_up', 'buyer_summary', 'buyer_list_keys')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.sig);
  END LOOP;
END;
$$;
