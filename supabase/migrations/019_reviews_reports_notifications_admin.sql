-- ============================================================
-- 019: Reviews, user reports, notifications and admin views
-- ============================================================
-- Review   : buyers review a completed order (Buyer writes M Review, ER diagram).
-- Report   : any signed-in user reports a seller or a listing (Buyer makes M Report).
-- Notify   : chat messages create notifications; the navbar bell reads and clears them.
-- Admin    : payment references (order payments + wallet top-ups) and listings by seller.
--
-- Safe to run more than once.

-- ------------------------------------------------------------
-- 1. Reviews
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_review(
  p_order_id UUID, p_rating INT, p_comment TEXT DEFAULT NULL, p_title TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_order public.orders;
  v_review public.reviews;
  v_comment TEXT := NULLIF(btrim(COALESCE(p_comment, '')), '');
  v_title TEXT := NULLIF(btrim(COALESCE(p_title, '')), '');
  v_is_new BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  IF p_rating IS NULL OR p_rating < 1 OR p_rating > 5 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Choose a rating from 1 to 5 stars.');
  END IF;
  IF length(COALESCE(v_comment, '')) > 1000 OR length(COALESCE(v_title, '')) > 120 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Your review is too long.');
  END IF;

  SELECT * INTO v_order FROM public.orders WHERE id = p_order_id;
  IF NOT FOUND OR v_order.buyer_id <> auth.uid() THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Order not found.');
  END IF;
  IF v_order.status <> 'completed' THEN
    PERFORM public.admin_internal_fail(409, 'NOT_COMPLETED',
      'You can review an order after you confirm delivery.');
  END IF;

  v_is_new := NOT EXISTS (SELECT 1 FROM public.reviews
                           WHERE order_id = p_order_id AND reviewer_id = auth.uid());

  INSERT INTO public.reviews (order_id, reviewer_id, seller_id, listing_id, rating, title, comment,
                              is_verified_purchase, reviewer_type, reviewee_id, reviewee_type)
  VALUES (p_order_id, auth.uid(), v_order.seller_id, v_order.listing_id, p_rating, v_title, v_comment,
          TRUE, 'buyer', v_order.seller_id, 'seller')
  ON CONFLICT (order_id, reviewer_id) DO UPDATE
    SET rating = EXCLUDED.rating, title = EXCLUDED.title, comment = EXCLUDED.comment,
        updated_at = NOW()
  RETURNING * INTO v_review;

  IF v_is_new THEN
    PERFORM public.admin_internal_notify(v_order.seller_id, 'review', 'New ' || p_rating || '-star review',
      COALESCE(LEFT(v_comment, 140), 'A buyer rated order ' || v_order.order_number || '.'),
      '/dashboard/seller/orders');
  END IF;

  RETURN jsonb_build_object('id', v_review.id, 'rating', v_review.rating, 'is_new', v_is_new);
END;
$$;

-- Public list of a listing's reviews with the reviewer's username.
CREATE OR REPLACE FUNCTION public.listing_reviews(p_listing_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', r.id, 'rating', r.rating, 'title', r.title, 'comment', r.comment,
           'created_at', r.created_at,
           'reviewer_name', COALESCE(p.display_name, p.username, 'Buyer'))
         ORDER BY r.created_at DESC), '[]'::jsonb)
    FROM public.reviews r
    LEFT JOIN public.profiles p ON p.id = r.reviewer_id
   WHERE r.listing_id = p_listing_id
     AND COALESCE(r.reviewer_type, 'buyer') = 'buyer';
$$;

-- Reviews a seller received, for the public store page.
CREATE OR REPLACE FUNCTION public.seller_reviews(p_seller_id UUID, p_limit INT DEFAULT 20)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
  SELECT COALESCE(jsonb_agg(x.r ORDER BY x.ts DESC), '[]'::jsonb) FROM (
    SELECT jsonb_build_object(
             'id', r.id, 'rating', r.rating, 'comment', r.comment, 'created_at', r.created_at,
             'listing_title', l.title, 'listing_slug', l.slug,
             'reviewer_name', COALESCE(p.display_name, p.username, 'Buyer')) AS r,
           r.created_at AS ts
      FROM public.reviews r
      LEFT JOIN public.profiles p ON p.id = r.reviewer_id
      LEFT JOIN public.listings l ON l.id = r.listing_id
     WHERE r.seller_id = p_seller_id AND COALESCE(r.reviewer_type, 'buyer') = 'buyer'
     ORDER BY r.created_at DESC
     LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100)) x;
$$;


-- ------------------------------------------------------------
-- 2. Reports (seller or listing)
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_report(
  p_report_type TEXT,
  p_reason TEXT,
  p_description TEXT DEFAULT NULL,
  p_reported_user_id UUID DEFAULT NULL,
  p_listing_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_reason TEXT := NULLIF(btrim(COALESCE(p_reason, '')), '');
  v_desc TEXT := NULLIF(btrim(COALESCE(p_description, '')), '');
  v_user UUID := p_reported_user_id;
  v_listing public.listings;
  v_id UUID;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in to report.');
  END IF;
  IF p_report_type NOT IN ('user', 'listing', 'scam', 'abuse', 'other') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Choose what you are reporting.');
  END IF;
  IF v_reason IS NULL OR length(v_reason) > 120 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Choose a reason.');
  END IF;
  IF length(COALESCE(v_desc, '')) > 2000 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'The details are too long (2000 characters max).');
  END IF;

  IF p_listing_id IS NOT NULL THEN
    SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id;
    IF NOT FOUND THEN
      PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Listing not found.');
    END IF;
    v_user := COALESCE(v_user, v_listing.seller_id);
  END IF;
  IF v_user IS NULL THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Choose a seller or listing to report.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_user) THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Seller not found.');
  END IF;
  IF v_user = auth.uid() THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'You cannot report yourself.');
  END IF;

  IF EXISTS (SELECT 1 FROM public.reports
              WHERE reporter_id = auth.uid() AND status IN ('open', 'under_review')
                AND reported_user_id = v_user
                AND listing_id IS NOT DISTINCT FROM p_listing_id) THEN
    PERFORM public.admin_internal_fail(409, 'ALREADY_REPORTED',
      'You already reported this. Our team is reviewing it.');
  END IF;
  IF (SELECT count(*) FROM public.reports
       WHERE reporter_id = auth.uid() AND created_at > NOW() - INTERVAL '24 hours') >= 10 THEN
    PERFORM public.admin_internal_fail(429, 'LIMIT_REACHED', 'You have sent too many reports today.');
  END IF;

  INSERT INTO public.reports (reporter_id, reported_user_id, listing_id, report_type, reason, description)
  VALUES (auth.uid(), v_user, p_listing_id, p_report_type, v_reason, v_desc)
  RETURNING id INTO v_id;

  PERFORM public.admin_internal_notify(auth.uid(), 'system', 'Report received',
    'Thanks. Our team will review your report and let you know the outcome.', NULL);

  RETURN jsonb_build_object('id', v_id);
END;
$$;


-- ------------------------------------------------------------
-- 3. Notifications
-- ------------------------------------------------------------
-- A new chat message notifies the receiver. While a message notification for the same
-- conversation is still unread it is updated instead, so a busy chat is one bell entry.
CREATE OR REPLACE FUNCTION public.notify_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_sender TEXT;
  v_body TEXT;
  v_link TEXT := '/chat?conversationId=' || NEW.conversation_id;
BEGIN
  IF NEW.receiver_id IS NULL OR NEW.receiver_id = NEW.sender_id
     OR COALESCE(NEW.message_type, 'text') = 'system' THEN
    RETURN NEW;
  END IF;

  SELECT COALESCE(display_name, username, 'Someone') INTO v_sender
    FROM public.profiles WHERE id = NEW.sender_id;
  v_body := CASE WHEN NEW.message_type = 'image' THEN 'Sent an image'
                 ELSE LEFT(NEW.content, 140) END;

  UPDATE public.notifications
     SET body = v_body, title = 'New message from ' || v_sender, created_at = NOW(),
         metadata = COALESCE(metadata, '{}'::jsonb)
                    || jsonb_build_object('count', COALESCE((metadata->>'count')::INT, 1) + 1)
   WHERE user_id = NEW.receiver_id AND type = 'message' AND NOT is_read AND link = v_link;

  IF NOT FOUND THEN
    INSERT INTO public.notifications (user_id, type, title, body, link, metadata)
    VALUES (NEW.receiver_id, 'message', 'New message from ' || v_sender, v_body, v_link,
            jsonb_build_object('conversation_id', NEW.conversation_id, 'count', 1));
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_new_message ON public.messages;
CREATE TRIGGER trg_notify_new_message
  AFTER INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.notify_new_message();

-- Reading a conversation clears its message notification.
CREATE OR REPLACE FUNCTION public.clear_message_notifications()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.is_read AND NOT OLD.is_read THEN
    UPDATE public.notifications SET is_read = TRUE
     WHERE user_id = NEW.receiver_id AND type = 'message' AND NOT is_read
       AND link = '/chat?conversationId=' || NEW.conversation_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_clear_message_notifications ON public.messages;
CREATE TRIGGER trg_clear_message_notifications
  AFTER UPDATE OF is_read ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.clear_message_notifications();

-- Bell: newest notifications plus the unread count.
CREATE OR REPLACE FUNCTION public.my_notifications(p_limit INT DEFAULT 20)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  RETURN jsonb_build_object(
    'unread', (SELECT count(*) FROM public.notifications WHERE user_id = auth.uid() AND NOT is_read),
    'rows', COALESCE((
      SELECT jsonb_agg(to_jsonb(n) - 'user_id' ORDER BY n.created_at DESC)
        FROM (SELECT * FROM public.notifications WHERE user_id = auth.uid()
               ORDER BY created_at DESC
               LIMIT LEAST(GREATEST(COALESCE(p_limit, 20), 1), 100)) n), '[]'::jsonb));
END;
$$;

-- Marks the given notifications read, or all of them when p_ids is null.
CREATE OR REPLACE FUNCTION public.mark_notifications_read(p_ids UUID[] DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_count INT;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  UPDATE public.notifications SET is_read = TRUE
   WHERE user_id = auth.uid() AND NOT is_read AND (p_ids IS NULL OR id = ANY (p_ids));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN jsonb_build_object('updated', v_count);
END;
$$;

-- Live updates for the bell.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
     AND NOT EXISTS (SELECT 1 FROM pg_publication_tables
                      WHERE pubname = 'supabase_realtime' AND schemaname = 'public'
                        AND tablename = 'notifications') THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
  END IF;
END;
$$;


-- ------------------------------------------------------------
-- 4. Admin: payment references
-- ------------------------------------------------------------
-- Order payments (payments.transaction_ref is the gateway's payment id) and wallet
-- top-ups (wallet_top_ups from 018 when present, plus the older balance_top_ups ledger).
CREATE OR REPLACE FUNCTION public.admin_list_payments(
  p_q TEXT DEFAULT NULL, p_kind TEXT DEFAULT NULL, p_status TEXT DEFAULT NULL,
  p_page INT DEFAULT 1, p_page_size INT DEFAULT 20
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
  v_size INT := LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100);
  v_page INT := LEAST(GREATEST(COALESCE(p_page, 1), 1), 100000);
  v_q TEXT := public.admin_internal_search(p_q);
  v_sql TEXT;
  v_total BIGINT;
  v_rows JSONB;
BEGIN
  v_sql := $q$
    SELECT 'order'::TEXT AS kind, pm.id, pm.transaction_ref AS reference, o.order_number AS internal_ref,
           pm.amount, pm.currency, pm.payment_method AS method, pm.gateway, pm.status::TEXT AS status,
           pm.paid_at, pm.created_at, o.buyer_id AS user_id, o.id AS order_id, l.title AS item
      FROM public.payments pm
      JOIN public.orders o ON o.id = pm.order_id
      LEFT JOIN public.listings l ON l.id = o.listing_id
    UNION ALL
    SELECT 'balance_top_up', t.id, t.reference, t.reference, t.amount, 'USD', t.method, 'simulated',
           'succeeded', t.created_at, t.created_at, t.user_id, NULL::UUID, 'Wallet top-up'
      FROM public.balance_top_ups t
  $q$;
  IF to_regclass('public.wallet_top_ups') IS NOT NULL THEN
    v_sql := v_sql || $q$
    UNION ALL
    SELECT 'wallet_top_up', w.id, w.transaction_ref, w.reference, w.amount, w.currency, 'card', 'payhere',
           w.status::TEXT, w.credited_at, w.created_at, w.user_id, NULL::UUID, 'Wallet top-up'
      FROM public.wallet_top_ups w
    $q$;
  END IF;

  v_sql := 'WITH x AS (' || v_sql || '), f AS (
      SELECT x.*, p.username, p.email FROM x LEFT JOIN public.profiles p ON p.id = x.user_id
       WHERE ($1 IS NULL OR x.kind = $1)
         AND ($2 IS NULL OR x.status = $2)
         AND ($3 IS NULL OR x.reference ILIKE ''%'' || $3 || ''%''
                         OR x.internal_ref ILIKE ''%'' || $3 || ''%''
                         OR p.username ILIKE ''%'' || $3 || ''%''))
    SELECT (SELECT count(*) FROM f),
           COALESCE((SELECT jsonb_agg(to_jsonb(s) ORDER BY s.created_at DESC)
                       FROM (SELECT * FROM f ORDER BY created_at DESC OFFSET $4 LIMIT $5) s), ''[]''::jsonb)';

  EXECUTE v_sql INTO v_total, v_rows
    USING NULLIF(p_kind, ''), NULLIF(p_status, ''), v_q, (v_page - 1) * v_size, v_size;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;


-- ------------------------------------------------------------
-- 5. Admin: listings by seller / shop
-- ------------------------------------------------------------
DROP FUNCTION IF EXISTS public.admin_list_listings(TEXT, TEXT, INT, INT);
CREATE OR REPLACE FUNCTION public.admin_list_listings(
  p_q TEXT DEFAULT NULL, p_status TEXT DEFAULT NULL, p_page INT DEFAULT 1, p_page_size INT DEFAULT 20,
  p_seller_id UUID DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
  v_size INT := LEAST(GREATEST(COALESCE(p_page_size, 20), 1), 100);
  v_page INT := LEAST(GREATEST(COALESCE(p_page, 1), 1), 100000);
  v_q TEXT := public.admin_internal_search(p_q);
  v_total BIGINT;
  v_rows JSONB;
BEGIN
  SELECT count(*) INTO v_total FROM public.listings l
   WHERE (NULLIF(p_status, '') IS NULL OR l.status = p_status)
     AND (p_seller_id IS NULL OR l.seller_id = p_seller_id)
     AND (v_q IS NULL OR l.title ILIKE '%' || v_q || '%');

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', l.id, 'title', l.title, 'slug', l.slug, 'price', l.price, 'currency', l.currency,
               'status', l.status, 'featured', l.featured, 'stock_count', l.stock_count,
               'sold_count', l.sold_count, 'view_count', l.view_count, 'created_at', l.created_at,
               'seller', jsonb_build_object('id', p.id, 'username', p.username, 'status', p.status,
                                            'store_name', v.business_name),
               'category', jsonb_build_object('name', c.name),
               'open_reports', (SELECT count(*) FROM public.reports r
                                 WHERE r.listing_id = l.id AND r.status IN ('open', 'under_review'))
             ) AS r,
             l.created_at AS ts
        FROM public.listings l
        LEFT JOIN public.profiles p ON p.id = l.seller_id
        LEFT JOIN public.vendor_details v ON v.user_id = l.seller_id
        LEFT JOIN public.categories c ON c.id = l.category_id
       WHERE (NULLIF(p_status, '') IS NULL OR l.status = p_status)
         AND (p_seller_id IS NULL OR l.seller_id = p_seller_id)
         AND (v_q IS NULL OR l.title ILIKE '%' || v_q || '%')
       ORDER BY l.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

-- Sellers with at least one listing (or a store), with listing counts per status.
CREATE OR REPLACE FUNCTION public.admin_list_listing_sellers(p_q TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
  v_q TEXT := public.admin_internal_search(p_q);
BEGIN
  RETURN jsonb_build_object('rows', COALESCE((
    SELECT jsonb_agg(x.r ORDER BY x.total DESC, x.name)
      FROM (
        SELECT jsonb_build_object(
                 'id', p.id, 'username', p.username, 'status', p.status,
                 'store_name', v.business_name, 'rating', p.rating,
                 'total', count(l.id),
                 'active', count(l.id) FILTER (WHERE l.status = 'active'),
                 'paused', count(l.id) FILTER (WHERE l.status IN ('paused', 'sold_out')),
                 'removed', count(l.id) FILTER (WHERE l.status = 'removed'),
                 'open_reports', (SELECT count(*) FROM public.reports r
                                   WHERE r.reported_user_id = p.id AND r.status IN ('open', 'under_review'))
               ) AS r,
               count(l.id) AS total,
               COALESCE(v.business_name, p.username) AS name
          FROM public.profiles p
          LEFT JOIN public.vendor_details v ON v.user_id = p.id
          LEFT JOIN public.listings l ON l.seller_id = p.id
         WHERE (v.id IS NOT NULL OR l.id IS NOT NULL)
           AND (v_q IS NULL OR p.username ILIKE '%' || v_q || '%' OR v.business_name ILIKE '%' || v_q || '%')
         GROUP BY p.id, v.business_name
      ) x), '[]'::jsonb));
END;
$$;


-- ------------------------------------------------------------
-- 6. Grants
-- ------------------------------------------------------------
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname
             FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('submit_review', 'listing_reviews', 'seller_reviews', 'submit_report',
                                'my_notifications', 'mark_notifications_read', 'admin_list_payments',
                                'admin_list_listings', 'admin_list_listing_sellers',
                                'notify_new_message', 'clear_message_notifications')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f.sig);
    IF f.proname IN ('listing_reviews', 'seller_reviews') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated, service_role', f.sig);
    ELSIF f.proname NOT IN ('notify_new_message', 'clear_message_notifications') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f.sig);
    END IF;
  END LOOP;
END;
$$;

NOTIFY pgrst, 'reload schema';
