BEGIN;

-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 009: Admin entity, admin workflows, duplicate cleanup
--
-- 1. admins                  - the ER diagram's Admin entity (one row per admin login)
-- 2. Admin foreign keys      - every "which admin did this" column now points to admins
-- 3. Duplicate cleanup       - keeps the tables/columns the app uses, drops unused copies:
--      kyc_submissions            -> seller_verifications
--      orders.total_amount        -> orders.total_price
--      roles, user_roles          -> profiles.role (+ admins)
--      wallets, withdrawals.wallet_id -> profiles.balance
--      vendor_details.status/phone/description -> profiles.status/phone/bio
--      seller_verifications.admin_review_status/admin_reviewed_at
--                                 -> application_status / approved_at / rejected_at
--      refund_order()             -> admin_resolve_dispute()
-- 4. Admin workflow functions - every admin read and action runs here, as the signed-in
--    admin (auth.uid()), inside one transaction, with role checks and an audit entry.
--
-- Errors use SQLSTATE PTxxx so PostgREST answers with HTTP status xxx; the HINT carries a
-- machine-readable code for the admin panel.
-- ============================================================


-- ============================================================
-- 1. Admin
-- ============================================================
CREATE TABLE IF NOT EXISTS public.admins (
  id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  admin_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  phone TEXT,
  role TEXT NOT NULL DEFAULT 'moderator'
    CHECK (role IN ('super_admin', 'moderator', 'finance', 'support')),
  status TEXT NOT NULL DEFAULT 'active'
    CHECK (status IN ('active', 'suspended', 'disabled')),
  last_login_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- No policies: admins is only read and written through the SECURITY DEFINER functions below.
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;

DROP TRIGGER IF EXISTS set_updated_at ON public.admins;
CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.admins
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- Current admins (profiles.role = 'admin') become super admins.
INSERT INTO public.admins (id, admin_name, email, role, status)
SELECT u.id,
       COALESCE(NULLIF(p.display_name, ''), p.username, split_part(u.email, '@', 1)),
       COALESCE(u.email, 'admin-' || u.id || '@invalid'),
       'super_admin',
       'active'
  FROM public.profiles p
  JOIN auth.users u ON u.id = p.id
 WHERE p.role = 'admin'
ON CONFLICT (id) DO NOTHING;

-- Anyone else who appears in the audit log keeps their history, but cannot sign in.
INSERT INTO public.admins (id, admin_name, email, role, status)
SELECT DISTINCT ON (u.id)
       u.id,
       COALESCE(NULLIF(p.display_name, ''), p.username, split_part(u.email, '@', 1)),
       COALESCE(u.email, 'admin-' || u.id || '@invalid'),
       'support',
       'disabled'
  FROM public.admin_audit_log l
  JOIN auth.users u ON u.id = l.admin_id
  LEFT JOIN public.profiles p ON p.id = u.id
ON CONFLICT (id) DO NOTHING;

-- profiles.role no longer stores admin: the admins table is the only admin marker.
UPDATE public.profiles p
   SET role = CASE
     WHEN EXISTS (SELECT 1 FROM public.seller_verifications v
                   WHERE v.user_id = p.id AND v.application_status = 'verified') THEN 'seller'
     ELSE 'buyer' END
 WHERE p.role = 'admin';

DO $$
DECLARE c TEXT;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint
            WHERE conrelid = 'public.profiles'::regclass AND contype = 'c'
              AND pg_get_constraintdef(oid) ILIKE '%role%'
  LOOP
    EXECUTE format('ALTER TABLE public.profiles DROP CONSTRAINT %I', c);
  END LOOP;
END $$;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_role_check CHECK (role IN ('buyer', 'seller'));

-- RLS helper used by existing policies: now backed by admins.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.admins WHERE id = auth.uid() AND status = 'active'
  );
$$;


-- ============================================================
-- 2. Admin foreign keys -> admins
-- ============================================================
ALTER TABLE public.seller_verifications
  ADD COLUMN IF NOT EXISTS admin_reviewed_by UUID,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS admin_notes TEXT;

DO $$
DECLARE
  r RECORD;
  c TEXT;
BEGIN
  FOR r IN SELECT * FROM (VALUES
      ('disputes', 'resolved_by'),
      ('disputes', 'assigned_admin_id'),
      ('withdrawals', 'processed_by'),
      ('reports', 'reviewed_by'),
      ('seller_verifications', 'admin_reviewed_by'),
      ('admin_audit_log', 'admin_id')
    ) AS v(tbl, col)
  LOOP
    FOR c IN SELECT con.conname
               FROM pg_constraint con
               JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ANY (con.conkey)
              WHERE con.conrelid = format('public.%I', r.tbl)::regclass
                AND con.contype = 'f' AND a.attname = r.col
    LOOP
      EXECUTE format('ALTER TABLE public.%I DROP CONSTRAINT %I', r.tbl, c);
    END LOOP;

    IF r.col <> 'admin_id' THEN
      EXECUTE format(
        'UPDATE public.%I SET %I = NULL WHERE %I IS NOT NULL AND %I NOT IN (SELECT id FROM public.admins)',
        r.tbl, r.col, r.col, r.col);
    END IF;

    EXECUTE format(
      'ALTER TABLE public.%I ADD CONSTRAINT %I FOREIGN KEY (%I) REFERENCES public.admins(id) %s',
      r.tbl, r.tbl || '_' || r.col || '_fkey', r.col,
      CASE WHEN r.col = 'admin_id' THEN 'ON DELETE CASCADE' ELSE 'ON DELETE SET NULL' END);
  END LOOP;
END $$;


-- ============================================================
-- 3. Duplicate cleanup (keep what the app uses)
-- ============================================================

-- orders.total_amount was a generated copy of total_price.
ALTER TABLE public.orders DROP COLUMN IF EXISTS total_amount;

-- kyc_submissions was never written to; seller identity checks live in seller_verifications.
DROP TABLE IF EXISTS public.kyc_submissions;

-- roles / user_roles mirrored profiles.role. Stop the signup trigger writing to them first.
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  INSERT INTO public.profiles (id, username, display_name, avatar_url, email)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'username', 'user_' || LEFT(NEW.id::TEXT, 8)),
    COALESCE(NEW.raw_user_meta_data->>'display_name', NEW.raw_user_meta_data->>'full_name', 'New User'),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', ''),
    NEW.email
  );
  RETURN NEW;
END;
$$;

DROP TABLE IF EXISTS public.user_roles;
DROP TABLE IF EXISTS public.roles;

-- wallets was never written to; withdrawable money is profiles.balance.
ALTER TABLE public.withdrawals DROP COLUMN IF EXISTS wallet_id;
DROP TABLE IF EXISTS public.wallets;

-- vendor_details.status/phone/description copied profiles.status/phone/bio and were never used.
CREATE OR REPLACE FUNCTION public.protect_vendor_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.id_verification_status := 'pending';
      NEW.total_revenue := 0;
      NEW.pending_payout := 0;
    ELSE
      NEW.id_verification_status := OLD.id_verification_status;
      NEW.total_revenue := OLD.total_revenue;
      NEW.pending_payout := OLD.pending_payout;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE public.vendor_details
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS phone,
  DROP COLUMN IF EXISTS description;

-- Admin review state is application_status + approved_at/rejected_at + admin_reviewed_by.
-- Keep the review time from the column being dropped, and the reviewer from the audit log.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'seller_verifications'
                AND column_name = 'admin_reviewed_at') THEN
    EXECUTE $q$
      UPDATE public.seller_verifications
         SET approved_at = CASE WHEN application_status = 'verified'
                                THEN COALESCE(approved_at, admin_reviewed_at) ELSE approved_at END,
             rejected_at = CASE WHEN application_status = 'rejected'
                                THEN COALESCE(rejected_at, admin_reviewed_at) ELSE rejected_at END
       WHERE admin_reviewed_at IS NOT NULL
    $q$;
  END IF;
END $$;

UPDATE public.seller_verifications v
   SET admin_reviewed_by = l.admin_id
  FROM (SELECT DISTINCT ON (target_id) target_id, admin_id
          FROM public.admin_audit_log
         WHERE target_type = 'seller_verification'
           AND action IN ('verification.approve', 'verification.reject')
         ORDER BY target_id, created_at DESC) l
 WHERE v.id::TEXT = l.target_id
   AND v.admin_reviewed_by IS NULL
   AND v.application_status IN ('verified', 'rejected');

ALTER TABLE public.seller_verifications
  DROP COLUMN IF EXISTS admin_review_status,
  DROP COLUMN IF EXISTS admin_reviewed_at;

-- refund_order() is replaced by admin_resolve_dispute(p_outcome => 'refund_buyer').
DROP FUNCTION IF EXISTS public.refund_order(UUID);

CREATE INDEX IF NOT EXISTS idx_seller_verifications_reviewer
  ON public.seller_verifications(admin_reviewed_by);
CREATE INDEX IF NOT EXISTS idx_reports_reviewed_by ON public.reports(reviewed_by);
CREATE INDEX IF NOT EXISTS idx_withdrawals_processed_by ON public.withdrawals(processed_by);


-- ============================================================
-- 4. Internal helpers (not callable through the API)
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_internal_fail(p_status INT, p_code TEXT, p_message TEXT)
RETURNS VOID
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  RAISE EXCEPTION USING ERRCODE = 'PT' || p_status::TEXT, MESSAGE = p_message, HINT = p_code;
END;
$$;

-- What each admin role may change. Every active admin may view.
CREATE OR REPLACE FUNCTION public.admin_permissions(p_role TEXT)
RETURNS TEXT[]
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT CASE p_role
    WHEN 'super_admin' THEN ARRAY['users', 'kyc', 'listings', 'categories', 'reports',
                                  'disputes', 'withdrawals', 'admins']
    WHEN 'moderator'   THEN ARRAY['users', 'kyc', 'listings', 'categories', 'reports']
    WHEN 'finance'     THEN ARRAY['withdrawals', 'disputes']
    WHEN 'support'     THEN ARRAY['disputes', 'reports']
    ELSE ARRAY[]::TEXT[]
  END;
$$;

-- The calling admin, or an error. p_area 'view' only needs an active admin.
CREATE OR REPLACE FUNCTION public.admin_internal_require(p_area TEXT)
RETURNS public.admins
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Admin authentication required.');
  END IF;
  SELECT * INTO v_admin FROM public.admins WHERE id = auth.uid();
  IF NOT FOUND OR v_admin.status <> 'active' THEN
    PERFORM public.admin_internal_fail(403, 'NOT_ADMIN', 'This account is not an active admin.');
  END IF;
  IF p_area <> 'view' AND NOT (p_area = ANY (public.admin_permissions(v_admin.role))) THEN
    PERFORM public.admin_internal_fail(403, 'FORBIDDEN',
      'Your admin role (' || replace(v_admin.role, '_', ' ') || ') cannot do this.');
  END IF;
  RETURN v_admin;
END;
$$;

-- Audit entry. The backend forwards the admin's IP in the x-admin-ip request header.
CREATE OR REPLACE FUNCTION public.admin_internal_log(
  p_admin_id UUID, p_action TEXT, p_target_type TEXT, p_target_id TEXT, p_details JSONB DEFAULT '{}'::jsonb
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_headers TEXT := NULLIF(current_setting('request.headers', TRUE), '');
BEGIN
  INSERT INTO public.admin_audit_log (admin_id, action, target_type, target_id, details, ip_address)
  VALUES (
    p_admin_id, p_action, p_target_type, p_target_id, COALESCE(p_details, '{}'::jsonb),
    NULLIF(LEFT(COALESCE(v_headers, '{}')::json ->> 'x-admin-ip', 64), '')
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_internal_notify(
  p_user_id UUID, p_type TEXT, p_title TEXT, p_body TEXT, p_link TEXT DEFAULT NULL
)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER SET search_path = ''
AS $$
  INSERT INTO public.notifications (user_id, type, title, body, link)
  VALUES (p_user_id, p_type, p_title, p_body, p_link);
$$;

CREATE OR REPLACE FUNCTION public.admin_internal_text(p_value TEXT, p_max INT, p_field TEXT, p_required BOOLEAN)
RETURNS TEXT
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v TEXT := NULLIF(btrim(COALESCE(p_value, '')), '');
BEGIN
  IF v IS NULL AND p_required THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', p_field || ' is required.');
  END IF;
  IF v IS NOT NULL AND length(v) > p_max THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST',
      p_field || ' is too long (max ' || p_max || ' characters).');
  END IF;
  RETURN v;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_internal_search(p_q TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT NULLIF(btrim(regexp_replace(LEFT(COALESCE(p_q, ''), 60), '[%_\\]', '', 'g')), '');
$$;

-- A real Didit approval: provider status Approved, and not a record from the removed
-- self-approval route (which wrote "Approved" without any Didit check).
CREATE OR REPLACE FUNCTION public.admin_internal_didit_ok(p_status TEXT, p_workflow_id TEXT, p_session_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT COALESCE(p_status, '') = 'Approved'
     AND COALESCE(p_workflow_id, '') <> 'inbuilt_biometric_kyc'
     AND COALESCE(p_session_id, '') NOT LIKE 'inbuilt\_%';
$$;

-- Suspends, bans or reactivates a buyer/seller account and its listings.
CREATE OR REPLACE FUNCTION public.admin_internal_set_account_status(
  p_admin public.admins, p_user_id UUID, p_status TEXT, p_reason TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_profile public.profiles;
  v_paused INT := 0;
  v_removed INT := 0;
BEGIN
  IF p_status NOT IN ('active', 'suspended', 'banned') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Invalid account status.');
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'User not found.');
  END IF;
  IF p_user_id = p_admin.id THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'You cannot change your own account status.');
  END IF;
  IF p_admin.role <> 'super_admin'
     AND EXISTS (SELECT 1 FROM public.admins WHERE id = p_user_id AND status = 'active') THEN
    PERFORM public.admin_internal_fail(403, 'FORBIDDEN', 'Only a super admin can restrict another admin''s account.');
  END IF;
  IF v_profile.status = p_status THEN
    PERFORM public.admin_internal_fail(409, 'NO_CHANGE', 'The account is already ' || p_status || '.');
  END IF;

  UPDATE public.profiles SET status = p_status WHERE id = p_user_id;

  IF p_status = 'suspended' THEN
    UPDATE public.listings SET status = 'paused' WHERE seller_id = p_user_id AND status = 'active';
    GET DIAGNOSTICS v_paused = ROW_COUNT;
  ELSIF p_status = 'banned' THEN
    UPDATE public.listings SET status = 'removed'
     WHERE seller_id = p_user_id AND status IN ('active', 'paused', 'draft');
    GET DIAGNOSTICS v_removed = ROW_COUNT;
  END IF;

  PERFORM public.admin_internal_notify(
    p_user_id, 'system',
    CASE p_status WHEN 'active' THEN 'Account reactivated'
                  WHEN 'suspended' THEN 'Account suspended'
                  ELSE 'Account banned' END,
    CASE p_status WHEN 'active' THEN 'Your account is active again.'
                  ELSE 'Your account was ' || p_status || ' by an administrator'
                       || COALESCE(': ' || p_reason, '.') END,
    NULL);

  RETURN jsonb_build_object('user_id', p_user_id, 'status', p_status,
                            'previous_status', v_profile.status,
                            'listings_paused', v_paused, 'listings_removed', v_removed);
END;
$$;


-- ============================================================
-- 5. Admin session
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_me()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
BEGIN
  RETURN jsonb_build_object(
    'id', v_admin.id, 'email', v_admin.email, 'adminName', v_admin.admin_name,
    'phone', v_admin.phone, 'role', v_admin.role, 'status', v_admin.status,
    'lastLoginAt', v_admin.last_login_at,
    'permissions', to_jsonb(public.admin_permissions(v_admin.role)));
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_record_login()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
BEGIN
  UPDATE public.admins SET last_login_at = NOW() WHERE id = v_admin.id;
  PERFORM public.admin_internal_log(v_admin.id, 'admin.login', 'session', v_admin.id::TEXT, '{}'::jsonb);
  RETURN public.admin_me();
END;
$$;


-- ============================================================
-- 6. Dashboard
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_dashboard()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
  v_paid TEXT[] := ARRAY['paid', 'processing', 'delivered', 'completed'];
  v_today DATE := (NOW() AT TIME ZONE 'UTC')::DATE;
BEGIN
  RETURN jsonb_build_object(
    'totalUsers',     (SELECT count(*) FROM public.profiles),
    'buyers',         (SELECT count(*) FROM public.profiles WHERE role = 'buyer'),
    'sellers',        (SELECT count(*) FROM public.profiles WHERE role = 'seller'),
    'restrictedUsers',(SELECT count(*) FROM public.profiles WHERE status <> 'active'),
    'admins',         (SELECT count(*) FROM public.admins WHERE status = 'active'),
    'newUsers7d',     (SELECT count(*) FROM public.profiles WHERE created_at >= NOW() - INTERVAL '7 days'),
    'totalListings',  (SELECT count(*) FROM public.listings),
    'activeListings', (SELECT count(*) FROM public.listings WHERE status = 'active'),
    'totalOrders',    (SELECT count(*) FROM public.orders),
    'grossRevenue',   (SELECT COALESCE(sum(total_price), 0) FROM public.orders WHERE status = ANY (v_paid)),
    'platformFees',   (SELECT COALESCE(sum(platform_fee), 0) FROM public.orders WHERE status = ANY (v_paid)),
    'escrowHeld',     (SELECT COALESCE(sum(amount), 0) FROM public.escrow_transactions
                        WHERE status IN ('held', 'disputed')),
    'queues', jsonb_build_object(
      'pendingVerifications', (SELECT count(*) FROM public.seller_verifications
                                WHERE application_status IN ('pending', 'submitted')),
      'readyVerifications',   (SELECT count(*) FROM public.seller_verifications v
                                WHERE v.application_status IN ('pending', 'submitted')
                                  AND public.admin_internal_didit_ok(v.status, v.workflow_id, v.didit_session_id)),
      'openDisputes',         (SELECT count(*) FROM public.disputes WHERE status IN ('open', 'under_review')),
      'unassignedDisputes',   (SELECT count(*) FROM public.disputes
                                WHERE status IN ('open', 'under_review') AND assigned_admin_id IS NULL),
      'myDisputes',           (SELECT count(*) FROM public.disputes
                                WHERE status IN ('open', 'under_review') AND assigned_admin_id = v_admin.id),
      'pendingWithdrawals',   (SELECT count(*) FROM public.withdrawals
                                WHERE status IN ('pending', 'approved', 'processing')),
      'pendingWithdrawalAmount', (SELECT COALESCE(sum(amount), 0) FROM public.withdrawals
                                WHERE status IN ('pending', 'approved', 'processing')),
      'openReports',          (SELECT count(*) FROM public.reports WHERE status IN ('open', 'under_review'))
    ),
    'ordersByDay', (
      SELECT jsonb_agg(jsonb_build_object('date', d.day, 'orders', COALESCE(o.cnt, 0),
                                          'revenue', COALESCE(o.rev, 0)) ORDER BY d.day)
        FROM (SELECT (v_today - g)::DATE AS day FROM generate_series(0, 13) g) d
        LEFT JOIN (
          SELECT (created_at AT TIME ZONE 'UTC')::DATE AS day, count(*) AS cnt, sum(total_price) AS rev
            FROM public.orders
           WHERE status = ANY (v_paid) AND created_at >= NOW() - INTERVAL '15 days'
           GROUP BY 1
        ) o ON o.day = d.day
    ),
    'recentOrders', (
      SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb)
        FROM (
          SELECT jsonb_build_object(
                   'id', o.id, 'order_number', o.order_number, 'total_price', o.total_price,
                   'status', o.status, 'created_at', o.created_at,
                   'buyer', jsonb_build_object('username', b.username),
                   'listing', jsonb_build_object('title', l.title)) AS r,
                 o.created_at AS ts
            FROM public.orders o
            LEFT JOIN public.profiles b ON b.id = o.buyer_id
            LEFT JOIN public.listings l ON l.id = o.listing_id
           ORDER BY o.created_at DESC
           LIMIT 6
        ) s
    )
  );
END;
$$;


-- ============================================================
-- 7. Buyers and sellers (Admin manages users)
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_users(
  p_q TEXT DEFAULT NULL, p_role TEXT DEFAULT NULL, p_status TEXT DEFAULT NULL,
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
  v_total BIGINT;
  v_rows JSONB;
BEGIN
  SELECT count(*) INTO v_total
    FROM public.profiles p
   WHERE (NULLIF(p_role, '') IS NULL OR p.role = p_role)
     AND (NULLIF(p_status, '') IS NULL OR p.status = p_status)
     AND (v_q IS NULL OR p.username ILIKE '%' || v_q || '%' OR p.display_name ILIKE '%' || v_q || '%'
          OR p.email ILIKE '%' || v_q || '%');

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', p.id, 'username', p.username, 'display_name', p.display_name,
               'avatar_url', p.avatar_url, 'email', p.email, 'phone', p.phone,
               'role', p.role, 'status', p.status, 'balance', p.balance,
               'is_verified', p.is_verified, 'total_sales', p.total_sales,
               'total_purchases', p.total_purchases, 'rating', p.rating, 'created_at', p.created_at,
               'is_admin', EXISTS (SELECT 1 FROM public.admins a WHERE a.id = p.id AND a.status = 'active'),
               'listings', (SELECT count(*) FROM public.listings l WHERE l.seller_id = p.id),
               'open_reports', (SELECT count(*) FROM public.reports r
                                 WHERE r.reported_user_id = p.id AND r.status IN ('open', 'under_review'))
             ) AS r,
             p.created_at AS ts
        FROM public.profiles p
       WHERE (NULLIF(p_role, '') IS NULL OR p.role = p_role)
         AND (NULLIF(p_status, '') IS NULL OR p.status = p_status)
         AND (v_q IS NULL OR p.username ILIKE '%' || v_q || '%' OR p.display_name ILIKE '%' || v_q || '%'
              OR p.email ILIKE '%' || v_q || '%')
       ORDER BY p.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

-- Role (buyer/seller) and the verified badge.
CREATE OR REPLACE FUNCTION public.admin_update_user(
  p_user_id UUID, p_role TEXT DEFAULT NULL, p_is_verified BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('users');
  v_profile public.profiles;
BEGIN
  IF p_role IS NULL AND p_is_verified IS NULL THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Nothing to update.');
  END IF;
  IF p_role IS NOT NULL AND p_role NOT IN ('buyer', 'seller') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Role must be buyer or seller. Admins are managed on the Admins page.');
  END IF;
  SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'User not found.');
  END IF;

  UPDATE public.profiles
     SET role = COALESCE(p_role, role),
         is_verified = COALESCE(p_is_verified, is_verified)
   WHERE id = p_user_id;

  IF p_role = 'buyer' AND v_profile.role = 'seller' THEN
    UPDATE public.listings SET status = 'paused' WHERE seller_id = p_user_id AND status = 'active';
  END IF;

  PERFORM public.admin_internal_log(v_admin.id, 'user.update', 'profile', p_user_id::TEXT,
    jsonb_strip_nulls(jsonb_build_object('role', p_role, 'previous_role', v_profile.role,
                                         'is_verified', p_is_verified)));
  RETURN jsonb_build_object('ok', TRUE, 'user_id', p_user_id);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_set_user_status(p_user_id UUID, p_status TEXT, p_reason TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('users');
  v_reason TEXT := public.admin_internal_text(p_reason, 500, 'Reason', p_status <> 'active');
  v_result JSONB;
BEGIN
  v_result := public.admin_internal_set_account_status(v_admin, p_user_id, p_status, v_reason);
  PERFORM public.admin_internal_log(v_admin.id, 'user.status', 'profile', p_user_id::TEXT,
    v_result || jsonb_strip_nulls(jsonb_build_object('reason', v_reason)));
  RETURN v_result;
END;
$$;


-- ============================================================
-- 8. Seller verification (Admin reviews KYC)
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_verifications(
  p_status TEXT DEFAULT NULL, p_page INT DEFAULT 1, p_page_size INT DEFAULT 20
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
  SELECT count(*) INTO v_total FROM public.seller_verifications v
   WHERE NULLIF(p_status, '') IS NULL OR v.application_status = p_status;

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', v.id, 'user_id', v.user_id, 'status', v.status,
               'application_status', v.application_status, 'verification_url', v.verification_url,
               'submitted_details', v.submitted_details, 'created_at', v.created_at,
               'approved_at', v.approved_at, 'rejected_at', v.rejected_at,
               'rejection_reason', v.rejection_reason, 'admin_notes', v.admin_notes,
               'didit_approved', public.admin_internal_didit_ok(v.status, v.workflow_id, v.didit_session_id),
               'user', jsonb_build_object('username', p.username, 'display_name', p.display_name,
                                          'role', p.role, 'email', p.email, 'status', p.status),
               'reviewer', CASE WHEN a.id IS NULL THEN NULL
                                ELSE jsonb_build_object('admin_name', a.admin_name) END
             ) AS r,
             v.created_at AS ts
        FROM public.seller_verifications v
        LEFT JOIN public.profiles p ON p.id = v.user_id
        LEFT JOIN public.admins a ON a.id = v.admin_reviewed_by
       WHERE NULLIF(p_status, '') IS NULL OR v.application_status = p_status
       ORDER BY v.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

-- Approve: needs a real Didit approval; makes the user a verified seller.
-- Reject: needs a reason; the user can apply again.
CREATE OR REPLACE FUNCTION public.admin_review_verification(
  p_id UUID, p_decision TEXT, p_reason TEXT DEFAULT NULL, p_notes TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('kyc');
  v_ver public.seller_verifications;
  v_reason TEXT := public.admin_internal_text(p_reason, 500, 'Rejection reason', p_decision = 'reject');
  v_notes TEXT := public.admin_internal_text(p_notes, 2000, 'Notes', FALSE);
  v_status TEXT;
BEGIN
  IF p_decision NOT IN ('approve', 'reject') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Decision must be approve or reject.');
  END IF;
  SELECT * INTO v_ver FROM public.seller_verifications WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Verification not found.');
  END IF;

  v_status := CASE p_decision WHEN 'approve' THEN 'verified' ELSE 'rejected' END;
  IF v_ver.application_status = v_status THEN
    PERFORM public.admin_internal_fail(409, 'NO_CHANGE', 'This application is already ' || v_status || '.');
  END IF;
  IF p_decision = 'approve'
     AND NOT public.admin_internal_didit_ok(v_ver.status, v_ver.workflow_id, v_ver.didit_session_id) THEN
    PERFORM public.admin_internal_fail(409, 'DIDIT_NOT_APPROVED',
      'Didit has not approved this identity check yet. Approve only after the provider status is Approved.');
  END IF;

  UPDATE public.seller_verifications
     SET application_status = v_status,
         approved_at = CASE WHEN p_decision = 'approve' THEN NOW() ELSE NULL END,
         rejected_at = CASE WHEN p_decision = 'reject' THEN NOW() ELSE NULL END,
         rejection_reason = CASE WHEN p_decision = 'reject' THEN v_reason ELSE NULL END,
         admin_notes = COALESCE(v_notes, admin_notes),
         admin_reviewed_by = v_admin.id
   WHERE id = p_id;

  IF p_decision = 'approve' THEN
    UPDATE public.profiles SET is_verified = TRUE, role = 'seller' WHERE id = v_ver.user_id;
  ELSE
    UPDATE public.profiles SET is_verified = FALSE WHERE id = v_ver.user_id;
  END IF;

  INSERT INTO public.vendor_details (user_id, id_verification_status)
  VALUES (v_ver.user_id, v_status)
  ON CONFLICT (user_id) DO UPDATE SET id_verification_status = EXCLUDED.id_verification_status;

  PERFORM public.admin_internal_notify(
    v_ver.user_id, 'system',
    CASE WHEN p_decision = 'approve' THEN 'Seller application approved' ELSE 'Seller application rejected' END,
    CASE WHEN p_decision = 'approve'
         THEN 'You can now list products on EZKEY.'
         ELSE 'Reason: ' || v_reason || '. You can submit a new application.' END,
    CASE WHEN p_decision = 'approve' THEN '/dashboard/seller' ELSE '/become-a-seller' END);

  -- Action names are read by SellerVerificationService to tell admin decisions from Didit's.
  PERFORM public.admin_internal_log(v_admin.id, 'verification.' || p_decision, 'seller_verification',
    p_id::TEXT, jsonb_strip_nulls(jsonb_build_object('user_id', v_ver.user_id, 'reason', v_reason)));

  RETURN jsonb_build_object('ok', TRUE, 'user_id', v_ver.user_id, 'application_status', v_status);
END;
$$;


-- ============================================================
-- 9. Withdrawals (Admin processes)
--    pending -> approved -> paid, or pending/approved -> rejected (money returned)
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_withdrawals(
  p_status TEXT DEFAULT NULL, p_page INT DEFAULT 1, p_page_size INT DEFAULT 20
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
  SELECT count(*) INTO v_total FROM public.withdrawals w
   WHERE NULLIF(p_status, '') IS NULL OR w.status = p_status;

  -- account_reference is encrypted; the backend decrypts it for admins allowed to pay out.
  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', w.id, 'seller_id', w.seller_id, 'amount', w.amount,
               'payment_method', w.payment_method, 'account_reference', w.account_reference,
               'status', w.status, 'created_at', w.created_at, 'updated_at', w.updated_at,
               'processed_at', w.processed_at,
               'seller', jsonb_build_object('username', p.username, 'display_name', p.display_name,
                                            'email', p.email, 'status', p.status,
                                            'balance', p.balance),
               'vendor', jsonb_build_object('business_name', vd.business_name,
                                            'pending_payout', vd.pending_payout),
               'processor', CASE WHEN a.id IS NULL THEN NULL
                                 ELSE jsonb_build_object('admin_name', a.admin_name) END
             ) AS r,
             w.created_at AS ts
        FROM public.withdrawals w
        LEFT JOIN public.profiles p ON p.id = w.seller_id
        LEFT JOIN public.vendor_details vd ON vd.user_id = w.seller_id
        LEFT JOIN public.admins a ON a.id = w.processed_by
       WHERE NULLIF(p_status, '') IS NULL OR w.status = p_status
       ORDER BY w.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_process_withdrawal(p_id UUID, p_action TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('withdrawals');
  v_w public.withdrawals;
  v_note TEXT := public.admin_internal_text(p_note, 500, 'Note', p_action = 'reject');
  v_new TEXT;
BEGIN
  SELECT * INTO v_w FROM public.withdrawals WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Withdrawal not found.');
  END IF;

  IF p_action = 'approve' THEN
    IF v_w.status <> 'pending' THEN
      PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'Only pending withdrawals can be approved.');
    END IF;
    v_new := 'approved';
    UPDATE public.withdrawals SET status = v_new, processed_by = v_admin.id WHERE id = p_id;
    PERFORM public.admin_internal_notify(v_w.seller_id, 'payout', 'Payout approved',
      'Your payout of $' || v_w.amount || ' was approved and is being sent.', '/dashboard/seller/payouts');

  ELSIF p_action = 'mark_paid' THEN
    IF v_w.status NOT IN ('approved', 'processing') THEN
      PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'Approve the withdrawal before marking it paid.');
    END IF;
    v_new := 'paid';
    UPDATE public.withdrawals SET status = v_new, processed_by = v_admin.id, processed_at = NOW()
     WHERE id = p_id;
    UPDATE public.vendor_details SET pending_payout = GREATEST(pending_payout - v_w.amount, 0)
     WHERE user_id = v_w.seller_id;
    PERFORM public.admin_internal_notify(v_w.seller_id, 'payout', 'Payout sent',
      'Your payout of $' || v_w.amount || ' has been sent.', '/dashboard/seller/payouts');

  ELSIF p_action = 'reject' THEN
    IF v_w.status NOT IN ('pending', 'approved', 'processing') THEN
      PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'This withdrawal is already ' || v_w.status || '.');
    END IF;
    v_new := 'rejected';
    UPDATE public.withdrawals SET status = v_new, processed_by = v_admin.id, processed_at = NOW()
     WHERE id = p_id;
    -- The amount was taken from the seller's balance when they requested the payout.
    UPDATE public.profiles SET balance = balance + v_w.amount WHERE id = v_w.seller_id;
    PERFORM public.admin_internal_notify(v_w.seller_id, 'payout', 'Payout rejected',
      'Your payout of $' || v_w.amount || ' was rejected and returned to your balance. Reason: ' || v_note,
      '/dashboard/seller/payouts');

  ELSE
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Action must be approve, mark_paid or reject.');
  END IF;

  PERFORM public.admin_internal_log(v_admin.id, 'withdrawal.' || p_action, 'withdrawal', p_id::TEXT,
    jsonb_strip_nulls(jsonb_build_object('seller_id', v_w.seller_id, 'amount', v_w.amount,
                                         'from', v_w.status, 'to', v_new, 'note', v_note)));
  RETURN jsonb_build_object('ok', TRUE, 'status', v_new);
END;
$$;


-- ============================================================
-- 10. Disputes (Admin handles)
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

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', d.id, 'order_id', d.order_id, 'reason', d.reason, 'description', d.description,
               'evidence_urls', d.evidence_urls, 'status', d.status, 'resolution', d.resolution,
               'opened_by_type', d.opened_by_type, 'created_at', d.created_at,
               'resolved_at', d.resolved_at, 'assigned_admin_id', d.assigned_admin_id,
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
       ORDER BY d.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

-- Assign to yourself (p_admin_id NULL) or, as super admin, to another admin who handles disputes.
CREATE OR REPLACE FUNCTION public.admin_assign_dispute(p_id UUID, p_admin_id UUID DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('disputes');
  v_target public.admins;
  v_d public.disputes;
BEGIN
  SELECT * INTO v_d FROM public.disputes WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Dispute not found.');
  END IF;
  IF v_d.status NOT IN ('open', 'under_review') THEN
    PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'This dispute is already ' || v_d.status || '.');
  END IF;

  IF p_admin_id IS NULL OR p_admin_id = v_admin.id THEN
    v_target := v_admin;
  ELSE
    IF v_admin.role <> 'super_admin' THEN
      PERFORM public.admin_internal_fail(403, 'FORBIDDEN', 'Only a super admin can assign disputes to someone else.');
    END IF;
    SELECT * INTO v_target FROM public.admins WHERE id = p_admin_id AND status = 'active';
    IF NOT FOUND OR NOT ('disputes' = ANY (public.admin_permissions(v_target.role))) THEN
      PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'That admin cannot handle disputes.');
    END IF;
  END IF;

  IF v_d.assigned_admin_id IS NOT NULL AND v_d.assigned_admin_id <> v_target.id
     AND v_admin.role <> 'super_admin' THEN
    PERFORM public.admin_internal_fail(409, 'ALREADY_ASSIGNED', 'Another admin is already handling this dispute.');
  END IF;

  UPDATE public.disputes SET assigned_admin_id = v_target.id, status = 'under_review' WHERE id = p_id;

  PERFORM public.admin_internal_log(v_admin.id, 'dispute.assign', 'dispute', p_id::TEXT,
    jsonb_build_object('assigned_admin_id', v_target.id, 'previous_admin_id', v_d.assigned_admin_id));
  RETURN jsonb_build_object('ok', TRUE, 'assigned_admin_id', v_target.id, 'status', 'under_review');
END;
$$;

-- refund_buyer:   escrow refunded, order refunded, delivered keys revoked, reserved keys released.
-- release_seller: escrow released to the seller's balance, order completed.
-- dismiss:        no money moves; escrow goes back to held and the order resumes.
CREATE OR REPLACE FUNCTION public.admin_resolve_dispute(p_id UUID, p_outcome TEXT, p_resolution TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('disputes');
  v_resolution TEXT := public.admin_internal_text(p_resolution, 2000, 'Resolution', TRUE);
  v_d public.disputes;
  v_order public.orders;
  v_escrow public.escrow_transactions;
  v_payout NUMERIC(12, 2);
  v_released_keys INT := 0;
  v_revoked_keys INT := 0;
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
  IF v_d.assigned_admin_id IS NOT NULL AND v_d.assigned_admin_id <> v_admin.id
     AND v_admin.role <> 'super_admin' THEN
    PERFORM public.admin_internal_fail(403, 'FORBIDDEN', 'This dispute is assigned to another admin.');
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
    IF v_released_keys > 0 THEN
      UPDATE public.listings SET stock_count = stock_count + v_released_keys WHERE id = v_order.listing_id;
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
           WHEN v_order.delivery_data IS NOT NULL
             OR EXISTS (SELECT 1 FROM public.listing_keys k WHERE k.order_id = v_order.id AND k.status = 'sold')
           THEN 'delivered' ELSE 'paid' END
       WHERE id = v_order.id;
    END IF;
    v_title := 'Dispute closed';
  END IF;

  UPDATE public.disputes
     SET status = v_status, resolution = v_resolution, resolved_by = v_admin.id, resolved_at = NOW(),
         assigned_admin_id = COALESCE(assigned_admin_id, v_admin.id)
   WHERE id = p_id;

  PERFORM public.admin_internal_notify(v_d.initiated_by, 'order', v_title, v_resolution, NULL);
  PERFORM public.admin_internal_notify(v_d.against_user, 'order', v_title, v_resolution, NULL);

  PERFORM public.admin_internal_log(v_admin.id, 'dispute.resolve', 'dispute', p_id::TEXT,
    jsonb_strip_nulls(jsonb_build_object(
      'outcome', p_outcome, 'order_id', v_order.id, 'escrow_amount', v_escrow.amount,
      'seller_payout', v_payout, 'keys_revoked', v_revoked_keys, 'keys_released', v_released_keys)));

  RETURN jsonb_build_object('ok', TRUE, 'status', v_status, 'order_status',
                            (SELECT status FROM public.orders WHERE id = v_order.id));
END;
$$;


-- ============================================================
-- 11. Reports (Admin reviews)
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_reports(
  p_status TEXT DEFAULT NULL, p_page INT DEFAULT 1, p_page_size INT DEFAULT 20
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
  SELECT count(*) INTO v_total FROM public.reports r
   WHERE NULLIF(p_status, '') IS NULL OR r.status = p_status;

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', r.id, 'report_type', r.report_type, 'reason', r.reason,
               'description', r.description, 'status', r.status,
               'created_at', r.created_at, 'updated_at', r.updated_at,
               'reporter', jsonb_build_object('username', rp.username),
               'reported_user', CASE WHEN ru.id IS NULL THEN NULL
                                     ELSE jsonb_build_object('id', ru.id, 'username', ru.username,
                                                             'status', ru.status) END,
               'listing', CASE WHEN l.id IS NULL THEN NULL
                               ELSE jsonb_build_object('id', l.id, 'title', l.title, 'slug', l.slug,
                                                       'status', l.status) END,
               'reviewer', CASE WHEN a.id IS NULL THEN NULL
                                ELSE jsonb_build_object('admin_name', a.admin_name) END
             ) AS r,
             r.created_at AS ts
        FROM public.reports r
        LEFT JOIN public.profiles rp ON rp.id = r.reporter_id
        LEFT JOIN public.profiles ru ON ru.id = r.reported_user_id
        LEFT JOIN public.listings l ON l.id = r.listing_id
        LEFT JOIN public.admins a ON a.id = r.reviewed_by
       WHERE NULLIF(p_status, '') IS NULL OR r.status = p_status
       ORDER BY r.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

-- start_review | dismiss | remove_listing | suspend_user | ban_user
CREATE OR REPLACE FUNCTION public.admin_review_report(p_id UUID, p_action TEXT, p_note TEXT DEFAULT NULL)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('reports');
  v_note TEXT := public.admin_internal_text(p_note, 500, 'Note', p_action NOT IN ('start_review', 'dismiss'));
  v_r public.reports;
  v_listing public.listings;
  v_new TEXT;
  v_effect JSONB := '{}'::jsonb;
  v_account_status TEXT;
  v_current_status TEXT;
BEGIN
  SELECT * INTO v_r FROM public.reports WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Report not found.');
  END IF;
  IF v_r.status NOT IN ('open', 'under_review') THEN
    PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'This report is already ' || v_r.status || '.');
  END IF;

  IF p_action = 'start_review' THEN
    IF v_r.status <> 'open' THEN
      PERFORM public.admin_internal_fail(409, 'INVALID_STATE', 'This report is already under review.');
    END IF;
    v_new := 'under_review';

  ELSIF p_action = 'dismiss' THEN
    v_new := 'dismissed';

  ELSIF p_action = 'remove_listing' THEN
    IF v_r.listing_id IS NULL THEN
      PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'This report is not about a listing.');
    END IF;
    IF NOT ('listings' = ANY (public.admin_permissions(v_admin.role))) THEN
      PERFORM public.admin_internal_fail(403, 'FORBIDDEN', 'Your admin role cannot remove listings.');
    END IF;
    SELECT * INTO v_listing FROM public.listings WHERE id = v_r.listing_id FOR UPDATE;
    UPDATE public.listings SET status = 'removed' WHERE id = v_listing.id;
    PERFORM public.admin_internal_notify(v_listing.seller_id, 'system', 'Listing removed',
      '"' || v_listing.title || '" was removed after a report. Reason: ' || v_note, '/dashboard/seller/listings');
    v_effect := jsonb_build_object('listing_id', v_listing.id, 'previous_listing_status', v_listing.status);
    v_new := 'actioned';

  ELSIF p_action IN ('suspend_user', 'ban_user') THEN
    IF v_r.reported_user_id IS NULL THEN
      PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'This report is not about a user.');
    END IF;
    IF NOT ('users' = ANY (public.admin_permissions(v_admin.role))) THEN
      PERFORM public.admin_internal_fail(403, 'FORBIDDEN', 'Your admin role cannot suspend or ban users.');
    END IF;
    v_account_status := CASE p_action WHEN 'suspend_user' THEN 'suspended' ELSE 'banned' END;
    SELECT status INTO v_current_status FROM public.profiles WHERE id = v_r.reported_user_id;
    IF v_current_status = v_account_status OR v_current_status = 'banned' THEN
      -- Already restricted (for example by an earlier report): just close this one, never
      -- downgrade a ban to a suspension.
      v_effect := jsonb_build_object('user_id', v_r.reported_user_id, 'already_restricted', TRUE,
                                     'account_status', v_current_status);
    ELSE
      v_effect := public.admin_internal_set_account_status(
        v_admin, v_r.reported_user_id, v_account_status, v_note);
    END IF;
    v_new := 'actioned';

  ELSE
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Unknown report action.');
  END IF;

  UPDATE public.reports SET status = v_new, reviewed_by = v_admin.id WHERE id = p_id;

  IF v_new IN ('actioned', 'dismissed') THEN
    PERFORM public.admin_internal_notify(v_r.reporter_id, 'system', 'Your report was reviewed',
      CASE v_new WHEN 'actioned' THEN 'Thanks for your report. We took action.'
                 ELSE 'Thanks for your report. We reviewed it and took no action.' END, NULL);
  END IF;

  PERFORM public.admin_internal_log(v_admin.id, 'report.' || p_action, 'report', p_id::TEXT,
    v_effect || jsonb_strip_nulls(jsonb_build_object('from', v_r.status, 'to', v_new, 'note', v_note)));
  RETURN jsonb_build_object('ok', TRUE, 'status', v_new,
                            'reported_user_id', v_r.reported_user_id);
END;
$$;


-- ============================================================
-- 12. Categories (Admin handles)
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_categories()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
BEGIN
  RETURN jsonb_build_object('rows', (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'id', c.id, 'name', c.name, 'slug', c.slug, 'description', c.description,
             'icon', c.icon, 'image_url', c.image_url, 'sort_order', c.sort_order,
             'is_active', c.is_active, 'created_at', c.created_at,
             'listings', (SELECT count(*) FROM public.listings l WHERE l.category_id = c.id),
             'active_listings', (SELECT count(*) FROM public.listings l
                                  WHERE l.category_id = c.id AND l.status = 'active')
           ) ORDER BY c.sort_order, c.name), '[]'::jsonb)
      FROM public.categories c));
END;
$$;

-- Creates (p_id NULL) or updates a category.
CREATE OR REPLACE FUNCTION public.admin_save_category(
  p_id UUID DEFAULT NULL, p_name TEXT DEFAULT NULL, p_slug TEXT DEFAULT NULL,
  p_description TEXT DEFAULT NULL, p_icon TEXT DEFAULT NULL, p_image_url TEXT DEFAULT NULL,
  p_sort_order INT DEFAULT NULL, p_is_active BOOLEAN DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('categories');
  v_name TEXT := public.admin_internal_text(p_name, 60, 'Name', TRUE);
  v_slug TEXT;
  v_desc TEXT := public.admin_internal_text(p_description, 500, 'Description', FALSE);
  v_icon TEXT := public.admin_internal_text(p_icon, 60, 'Icon', FALSE);
  v_image TEXT := public.admin_internal_text(p_image_url, 500, 'Image URL', FALSE);
  v_id UUID;
BEGIN
  v_slug := COALESCE(public.admin_internal_text(p_slug, 60, 'Slug', FALSE),
                     btrim(regexp_replace(lower(v_name), '[^a-z0-9]+', '-', 'g'), '-'));
  IF v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Slug may only use a-z, 0-9 and single dashes.');
  END IF;
  IF v_image IS NOT NULL AND v_image !~ '^(https://|/)' THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Image URL must start with https:// or /.');
  END IF;

  BEGIN
    IF p_id IS NULL THEN
      INSERT INTO public.categories (name, slug, description, icon, image_url, sort_order, is_active)
      VALUES (v_name, v_slug, v_desc, v_icon, v_image, COALESCE(p_sort_order, 0), COALESCE(p_is_active, TRUE))
      RETURNING id INTO v_id;
    ELSE
      UPDATE public.categories
         SET name = v_name, slug = v_slug, description = v_desc, icon = v_icon, image_url = v_image,
             sort_order = COALESCE(p_sort_order, sort_order), is_active = COALESCE(p_is_active, is_active)
       WHERE id = p_id
      RETURNING id INTO v_id;
      IF v_id IS NULL THEN
        PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Category not found.');
      END IF;
    END IF;
  EXCEPTION WHEN unique_violation THEN
    PERFORM public.admin_internal_fail(409, 'DUPLICATE', 'A category with this name or slug already exists.');
  END;

  PERFORM public.admin_internal_log(v_admin.id,
    CASE WHEN p_id IS NULL THEN 'category.create' ELSE 'category.update' END, 'category', v_id::TEXT,
    jsonb_strip_nulls(jsonb_build_object('name', v_name, 'slug', v_slug, 'is_active', p_is_active)));
  RETURN jsonb_build_object('ok', TRUE, 'id', v_id);
END;
$$;

-- Only empty categories can be deleted; deactivate the others.
CREATE OR REPLACE FUNCTION public.admin_delete_category(p_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('categories');
  v_cat public.categories;
BEGIN
  SELECT * INTO v_cat FROM public.categories WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Category not found.');
  END IF;
  IF EXISTS (SELECT 1 FROM public.listings WHERE category_id = p_id) THEN
    PERFORM public.admin_internal_fail(409, 'IN_USE', 'This category has listings. Deactivate it instead.');
  END IF;
  DELETE FROM public.categories WHERE id = p_id;
  PERFORM public.admin_internal_log(v_admin.id, 'category.delete', 'category', p_id::TEXT,
    jsonb_build_object('name', v_cat.name, 'slug', v_cat.slug));
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;


-- ============================================================
-- 13. Listings and orders
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_listings(
  p_q TEXT DEFAULT NULL, p_status TEXT DEFAULT NULL, p_page INT DEFAULT 1, p_page_size INT DEFAULT 20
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
     AND (v_q IS NULL OR l.title ILIKE '%' || v_q || '%');

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', l.id, 'title', l.title, 'slug', l.slug, 'price', l.price, 'currency', l.currency,
               'status', l.status, 'featured', l.featured, 'stock_count', l.stock_count,
               'sold_count', l.sold_count, 'view_count', l.view_count, 'created_at', l.created_at,
               'seller', jsonb_build_object('username', p.username, 'status', p.status),
               'category', jsonb_build_object('name', c.name),
               'open_reports', (SELECT count(*) FROM public.reports r
                                 WHERE r.listing_id = l.id AND r.status IN ('open', 'under_review'))
             ) AS r,
             l.created_at AS ts
        FROM public.listings l
        LEFT JOIN public.profiles p ON p.id = l.seller_id
        LEFT JOIN public.categories c ON c.id = l.category_id
       WHERE (NULLIF(p_status, '') IS NULL OR l.status = p_status)
         AND (v_q IS NULL OR l.title ILIKE '%' || v_q || '%')
       ORDER BY l.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_moderate_listing(
  p_id UUID, p_status TEXT DEFAULT NULL, p_featured BOOLEAN DEFAULT NULL, p_reason TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('listings');
  v_reason TEXT := public.admin_internal_text(p_reason, 500, 'Reason', p_status IN ('paused', 'removed'));
  v_l public.listings;
  v_seller_status TEXT;
BEGIN
  IF p_status IS NULL AND p_featured IS NULL THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Nothing to update.');
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('active', 'paused', 'removed') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Status must be active, paused or removed.');
  END IF;
  SELECT * INTO v_l FROM public.listings WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'Listing not found.');
  END IF;
  IF p_status = 'active' THEN
    SELECT status INTO v_seller_status FROM public.profiles WHERE id = v_l.seller_id;
    IF v_seller_status <> 'active' THEN
      PERFORM public.admin_internal_fail(409, 'SELLER_RESTRICTED',
        'The seller is ' || v_seller_status || '. Reactivate the seller first.');
    END IF;
    IF v_l.stock_count <= 0 THEN
      PERFORM public.admin_internal_fail(409, 'NO_STOCK', 'This listing has no stock to sell.');
    END IF;
  END IF;

  UPDATE public.listings
     SET status = COALESCE(p_status, status),
         featured = CASE WHEN COALESCE(p_status, status) = 'active' THEN COALESCE(p_featured, featured)
                         ELSE FALSE END
   WHERE id = p_id;

  IF p_status IN ('paused', 'removed') AND p_status <> v_l.status THEN
    PERFORM public.admin_internal_notify(v_l.seller_id, 'system',
      CASE p_status WHEN 'paused' THEN 'Listing paused' ELSE 'Listing removed' END,
      '"' || v_l.title || '" was ' || p_status || ' by an administrator. Reason: ' || v_reason,
      '/dashboard/seller/listings');
  END IF;

  PERFORM public.admin_internal_log(v_admin.id, 'listing.moderate', 'listing', p_id::TEXT,
    jsonb_strip_nulls(jsonb_build_object('status', p_status, 'previous_status', v_l.status,
                                         'featured', p_featured, 'reason', v_reason)));
  RETURN jsonb_build_object('ok', TRUE);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_orders(
  p_q TEXT DEFAULT NULL, p_status TEXT DEFAULT NULL, p_page INT DEFAULT 1, p_page_size INT DEFAULT 20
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
  SELECT count(*) INTO v_total FROM public.orders o
   WHERE (NULLIF(p_status, '') IS NULL OR o.status = p_status)
     AND (v_q IS NULL OR o.order_number ILIKE '%' || v_q || '%');

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', o.id, 'order_number', o.order_number, 'quantity', o.quantity,
               'total_price', o.total_price, 'platform_fee', o.platform_fee, 'status', o.status,
               'buyer_confirmed', o.buyer_confirmed, 'created_at', o.created_at,
               'buyer', jsonb_build_object('username', b.username),
               'seller', jsonb_build_object('username', se.username),
               'listing', jsonb_build_object('title', l.title),
               'escrow_status', e.status,
               'payment_status', (SELECT py.status FROM public.payments py WHERE py.order_id = o.id
                                   ORDER BY py.created_at DESC LIMIT 1),
               'dispute', (SELECT jsonb_build_object('id', d.id, 'status', d.status)
                             FROM public.disputes d WHERE d.order_id = o.id LIMIT 1)
             ) AS r,
             o.created_at AS ts
        FROM public.orders o
        LEFT JOIN public.profiles b ON b.id = o.buyer_id
        LEFT JOIN public.profiles se ON se.id = o.seller_id
        LEFT JOIN public.listings l ON l.id = o.listing_id
        LEFT JOIN public.escrow_transactions e ON e.order_id = o.id
       WHERE (NULLIF(p_status, '') IS NULL OR o.status = p_status)
         AND (v_q IS NULL OR o.order_number ILIKE '%' || v_q || '%')
       ORDER BY o.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;


-- ============================================================
-- 14. Audit log and admin accounts
-- ============================================================

CREATE OR REPLACE FUNCTION public.admin_list_audit(p_page INT DEFAULT 1, p_page_size INT DEFAULT 25)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
  v_size INT := LEAST(GREATEST(COALESCE(p_page_size, 25), 1), 100);
  v_page INT := LEAST(GREATEST(COALESCE(p_page, 1), 1), 100000);
  v_total BIGINT;
  v_rows JSONB;
BEGIN
  SELECT count(*) INTO v_total FROM public.admin_audit_log;

  SELECT COALESCE(jsonb_agg(s.r ORDER BY s.ts DESC), '[]'::jsonb) INTO v_rows
    FROM (
      SELECT jsonb_build_object(
               'id', l.id, 'action', l.action, 'target_type', l.target_type, 'target_id', l.target_id,
               'details', l.details, 'ip_address', l.ip_address, 'created_at', l.created_at,
               'admin', jsonb_build_object('admin_name', a.admin_name, 'email', a.email, 'role', a.role)
             ) AS r,
             l.created_at AS ts
        FROM public.admin_audit_log l
        LEFT JOIN public.admins a ON a.id = l.admin_id
       ORDER BY l.created_at DESC
      OFFSET (v_page - 1) * v_size LIMIT v_size
    ) s;

  RETURN jsonb_build_object('rows', v_rows, 'total', v_total, 'page', v_page, 'pageSize', v_size);
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_admins()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('view');
BEGIN
  RETURN jsonb_build_object('rows', (
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
             'id', a.id, 'admin_name', a.admin_name, 'email', a.email, 'phone', a.phone,
             'role', a.role, 'status', a.status, 'last_login_at', a.last_login_at,
             'created_at', a.created_at,
             'open_disputes', (SELECT count(*) FROM public.disputes d
                                WHERE d.assigned_admin_id = a.id AND d.status IN ('open', 'under_review'))
           ) ORDER BY (a.status = 'active') DESC, a.admin_name), '[]'::jsonb)
      FROM public.admins a));
END;
$$;

-- Adds or updates an admin. The person must already have an EZKEY login (sign up first).
CREATE OR REPLACE FUNCTION public.admin_save_admin(
  p_email TEXT, p_admin_name TEXT DEFAULT NULL, p_phone TEXT DEFAULT NULL,
  p_role TEXT DEFAULT NULL, p_status TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_admin public.admins := public.admin_internal_require('admins');
  v_email TEXT := lower(public.admin_internal_text(p_email, 254, 'Email', TRUE));
  v_name TEXT := public.admin_internal_text(p_admin_name, 80, 'Name', FALSE);
  v_phone TEXT := public.admin_internal_text(p_phone, 40, 'Phone', FALSE);
  v_user_id UUID;
  v_existing public.admins;
BEGIN
  IF p_role IS NOT NULL AND p_role NOT IN ('super_admin', 'moderator', 'finance', 'support') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Invalid admin role.');
  END IF;
  IF p_status IS NOT NULL AND p_status NOT IN ('active', 'suspended', 'disabled') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Invalid admin status.');
  END IF;

  SELECT id INTO v_user_id FROM auth.users WHERE lower(email) = v_email LIMIT 1;
  IF v_user_id IS NULL THEN
    PERFORM public.admin_internal_fail(404, 'NO_ACCOUNT',
      'No EZKEY account uses this email. Ask them to sign up first, then add them here.');
  END IF;

  SELECT * INTO v_existing FROM public.admins WHERE id = v_user_id FOR UPDATE;

  IF v_user_id = v_admin.id
     AND (COALESCE(p_role, v_admin.role) <> v_admin.role OR COALESCE(p_status, v_admin.status) <> 'active') THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'You cannot change your own role or status.');
  END IF;

  IF v_existing.id IS NULL THEN
    INSERT INTO public.admins (id, admin_name, email, phone, role, status)
    VALUES (v_user_id,
            COALESCE(v_name, (SELECT COALESCE(NULLIF(display_name, ''), username)
                                FROM public.profiles WHERE id = v_user_id), split_part(v_email, '@', 1)),
            v_email, v_phone, COALESCE(p_role, 'moderator'), COALESCE(p_status, 'active'));
  ELSE
    UPDATE public.admins
       SET admin_name = COALESCE(v_name, admin_name), phone = COALESCE(v_phone, phone),
           role = COALESCE(p_role, role), status = COALESCE(p_status, status), email = v_email
     WHERE id = v_user_id;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.admins WHERE role = 'super_admin' AND status = 'active') THEN
    PERFORM public.admin_internal_fail(409, 'LAST_SUPER_ADMIN', 'At least one active super admin must remain.');
  END IF;

  -- Disputes of an admin who can no longer handle them go back to the queue.
  UPDATE public.disputes d SET assigned_admin_id = NULL
    FROM public.admins a
   WHERE a.id = v_user_id AND d.assigned_admin_id = a.id AND d.status IN ('open', 'under_review')
     AND (a.status <> 'active' OR NOT ('disputes' = ANY (public.admin_permissions(a.role))));

  PERFORM public.admin_internal_log(v_admin.id,
    CASE WHEN v_existing.id IS NULL THEN 'admin.create' ELSE 'admin.update' END, 'admin', v_user_id::TEXT,
    jsonb_strip_nulls(jsonb_build_object('email', v_email, 'role', p_role, 'status', p_status,
                                         'previous_role', v_existing.role,
                                         'previous_status', v_existing.status)));
  RETURN jsonb_build_object('ok', TRUE, 'id', v_user_id);
END;
$$;


-- ============================================================
-- 15. Permissions: the API may call only the admin_* workflow functions, and only as a
--     signed-in user (each one checks that user is an active admin).
-- ============================================================
DO $$
DECLARE f RECORD;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig, p.proname
             FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND (p.proname LIKE 'admin\_%' OR p.proname = 'admin_permissions')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
    IF f.proname NOT LIKE 'admin\_internal\_%' THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f.sig);
    END IF;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f.sig);
  END LOOP;
END $$;

-- Make PostgREST pick up the new functions immediately.
NOTIFY pgrst, 'reload schema';

COMMIT;
