BEGIN;

-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 007: Wallets, payments, invoices, reports, KYC and messaging
--
-- Adds:
--   roles, user_roles          - user role assignments
--   wallets, withdrawals       - seller/buyer balances and payouts
--   payments, invoices         - order payments and generated invoices
--   reports                    - user/listing reports for moderation
--   kyc_submissions            - seller identity documents
--   conversations              - message threads per listing
-- Extends:
--   profiles, vendor_details   - contact details and account status
--   orders, disputes, reviews, messages
-- ============================================================

-- Admin helper used by the policies below
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles WHERE id = auth.uid() AND role = 'admin'
  );
$$;


-- ============================================================
-- Buyer / Seller attributes
-- ============================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS email  TEXT,
  ADD COLUMN IF NOT EXISTS phone  TEXT,
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'active';

DO $$ BEGIN
  ALTER TABLE public.profiles
    ADD CONSTRAINT profiles_status_check CHECK (status IN ('active', 'suspended', 'banned'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

UPDATE public.profiles p
   SET email = u.email
  FROM auth.users u
 WHERE u.id = p.id AND p.email IS NULL;

ALTER TABLE public.vendor_details
  ADD COLUMN IF NOT EXISTS description TEXT,
  ADD COLUMN IF NOT EXISTS phone       TEXT,
  ADD COLUMN IF NOT EXISTS status      TEXT NOT NULL DEFAULT 'pending';

DO $$ BEGIN
  ALTER TABLE public.vendor_details
    ADD CONSTRAINT vendor_details_status_check CHECK (status IN ('pending', 'active', 'suspended', 'banned'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Users must not change their own status/email (extends the live protect_* triggers)
CREATE OR REPLACE FUNCTION public.protect_profile_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF current_user IN ('authenticated', 'anon') THEN
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'buyer';
      NEW.is_verified := FALSE;
      NEW.balance := 0;
      NEW.total_sales := 0;
      NEW.total_purchases := 0;
      NEW.rating := 0;
      NEW.status := 'active';
    ELSE
      NEW.role := OLD.role;
      NEW.is_verified := OLD.is_verified;
      NEW.balance := OLD.balance;
      NEW.total_sales := OLD.total_sales;
      NEW.total_purchases := OLD.total_purchases;
      NEW.rating := OLD.rating;
      NEW.status := OLD.status;
      NEW.email := OLD.email;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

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
      NEW.status := 'pending';
    ELSE
      NEW.id_verification_status := OLD.id_verification_status;
      NEW.total_revenue := OLD.total_revenue;
      NEW.pending_payout := OLD.pending_payout;
      NEW.status := OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

-- Keep profiles.email in sync for new signups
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
  INSERT INTO public.user_roles (user_id, role_id)
  SELECT NEW.id, r.id FROM public.roles r WHERE r.name = 'buyer'
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END;
$$;


-- ============================================================
-- User_Role
-- ============================================================
CREATE TABLE IF NOT EXISTS public.roles (
  id SMALLSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE
);

INSERT INTO public.roles (name) VALUES ('buyer'), ('seller'), ('admin')
ON CONFLICT (name) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.user_roles (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_id SMALLINT NOT NULL REFERENCES public.roles(id) ON DELETE CASCADE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, role_id)
);

-- Backfill from profiles.role (sellers and admins are also buyers)
INSERT INTO public.user_roles (user_id, role_id)
SELECT p.id, r.id
  FROM public.profiles p
  JOIN public.roles r ON r.name = p.role OR r.name = 'buyer'
ON CONFLICT DO NOTHING;


-- ============================================================
-- Wallet (Buyer has 1, Seller has 1)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.wallets (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wallet_type TEXT NOT NULL DEFAULT 'buyer' CHECK (wallet_type IN ('buyer', 'seller')),
  available_balance DECIMAL(12, 2) NOT NULL DEFAULT 0.00 CHECK (available_balance >= 0),
  pending_balance   DECIMAL(12, 2) NOT NULL DEFAULT 0.00 CHECK (pending_balance >= 0),
  hold_balance      DECIMAL(12, 2) NOT NULL DEFAULT 0.00 CHECK (hold_balance >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, wallet_type)
);


-- ============================================================
-- Withdrawal (Seller makes M)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.withdrawals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  wallet_id UUID REFERENCES public.wallets(id),
  amount DECIMAL(12, 2) NOT NULL CHECK (amount > 0),
  payment_method TEXT NOT NULL CHECK (payment_method IN ('stripe', 'paypal', 'bank_transfer')),
  account_reference TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'processing', 'paid', 'rejected', 'cancelled')),
  processed_by UUID REFERENCES public.profiles(id),
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_withdrawals_seller ON public.withdrawals(seller_id);
CREATE INDEX IF NOT EXISTS idx_withdrawals_status ON public.withdrawals(status);


-- ============================================================
-- Orders: total_amount
-- ============================================================
ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS total_amount DECIMAL(10, 2) GENERATED ALWAYS AS (total_price) STORED;


-- ============================================================
-- Payment (Order has M)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.payments (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  amount DECIMAL(10, 2) NOT NULL CHECK (amount > 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  payment_method TEXT NOT NULL CHECK (payment_method IN ('card', 'stripe', 'paypal', 'balance', 'bank_transfer')),
  gateway TEXT,
  transaction_ref TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded', 'cancelled')),
  paid_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_payments_order ON public.payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_status ON public.payments(status);


-- ============================================================
-- Invoice (Payment generates 1)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.invoices (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  payment_id UUID NOT NULL UNIQUE REFERENCES public.payments(id) ON DELETE CASCADE,
  order_id UUID NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  invoice_number TEXT NOT NULL UNIQUE DEFAULT 'INV-' || UPPER(LEFT(uuid_generate_v4()::TEXT, 8)),
  invoice_date DATE NOT NULL DEFAULT CURRENT_DATE,
  subtotal DECIMAL(10, 2) NOT NULL CHECK (subtotal >= 0),
  total_amount DECIMAL(10, 2) NOT NULL CHECK (total_amount >= 0),
  currency TEXT NOT NULL DEFAULT 'USD',
  invoice_url TEXT,
  status TEXT NOT NULL DEFAULT 'issued' CHECK (status IN ('draft', 'issued', 'paid', 'void')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_invoices_order ON public.invoices(order_id);


-- ============================================================
-- Dispute: 0..1 per order, opened_by_type, assigned admin
-- ============================================================
ALTER TABLE public.disputes
  ADD COLUMN IF NOT EXISTS opened_by_type TEXT NOT NULL DEFAULT 'buyer',
  ADD COLUMN IF NOT EXISTS assigned_admin_id UUID REFERENCES public.profiles(id);

DO $$ BEGIN
  ALTER TABLE public.disputes
    ADD CONSTRAINT disputes_opened_by_type_check CHECK (opened_by_type IN ('buyer', 'seller'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.disputes ADD CONSTRAINT disputes_order_id_key UNIQUE (order_id);
EXCEPTION WHEN duplicate_table OR duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_disputes_admin ON public.disputes(assigned_admin_id);


-- ============================================================
-- Review: Buyer and Seller both write reviews
-- ============================================================
ALTER TABLE public.reviews
  ADD COLUMN IF NOT EXISTS reviewer_type TEXT NOT NULL DEFAULT 'buyer',
  ADD COLUMN IF NOT EXISTS reviewee_id UUID REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS reviewee_type TEXT NOT NULL DEFAULT 'seller';

UPDATE public.reviews SET reviewee_id = seller_id WHERE reviewee_id IS NULL;
ALTER TABLE public.reviews ALTER COLUMN reviewee_id SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE public.reviews
    ADD CONSTRAINT reviews_reviewer_type_check CHECK (reviewer_type IN ('buyer', 'seller'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.reviews
    ADD CONSTRAINT reviews_reviewee_type_check CHECK (reviewee_type IN ('buyer', 'seller'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- One review per side of an order, instead of one per order
ALTER TABLE public.reviews DROP CONSTRAINT IF EXISTS reviews_order_id_key;
DO $$ BEGIN
  ALTER TABLE public.reviews ADD CONSTRAINT reviews_order_reviewer_key UNIQUE (order_id, reviewer_id);
EXCEPTION WHEN duplicate_table OR duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_reviews_reviewee ON public.reviews(reviewee_id);


-- ============================================================
-- Report (Buyer makes M)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.reports (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  reporter_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reported_user_id UUID REFERENCES public.profiles(id),
  listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  report_type TEXT NOT NULL CHECK (report_type IN ('user', 'listing', 'scam', 'abuse', 'other')),
  reason TEXT NOT NULL,
  description TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'under_review', 'actioned', 'dismissed')),
  reviewed_by UUID REFERENCES public.profiles(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (reported_user_id IS NOT NULL OR listing_id IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_reports_status ON public.reports(status);
CREATE INDEX IF NOT EXISTS idx_reports_reporter ON public.reports(reporter_id);


-- ============================================================
-- KYC_Submission (Seller opens)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.kyc_submissions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  document_type TEXT NOT NULL CHECK (document_type IN ('passport', 'national_id', 'driving_license', 'other')),
  document_id TEXT,
  document_url TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  rejection_reason TEXT,
  reviewed_by UUID REFERENCES public.profiles(id),
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kyc_submissions_seller ON public.kyc_submissions(seller_id);
CREATE INDEX IF NOT EXISTS idx_kyc_submissions_status ON public.kyc_submissions(status);


-- ============================================================
-- Conversation (Listing has M) / Message (Conversation contains M)
-- ============================================================
CREATE TABLE IF NOT EXISTS public.conversations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  listing_id UUID REFERENCES public.listings(id) ON DELETE SET NULL,
  buyer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  seller_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_conversations_listing ON public.conversations(listing_id);
CREATE INDEX IF NOT EXISTS idx_conversations_buyer ON public.conversations(buyer_id);
CREATE INDEX IF NOT EXISTS idx_conversations_seller ON public.conversations(seller_id);

-- Create a conversation row for any message thread that already exists
INSERT INTO public.conversations (id, buyer_id, seller_id, created_at)
SELECT DISTINCT ON (m.conversation_id) m.conversation_id, m.sender_id, m.receiver_id, m.created_at
  FROM public.messages m
 WHERE NOT EXISTS (SELECT 1 FROM public.conversations c WHERE c.id = m.conversation_id)
 ORDER BY m.conversation_id, m.created_at;

ALTER TABLE public.messages
  ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'sent';

DO $$ BEGIN
  ALTER TABLE public.messages
    ADD CONSTRAINT messages_status_check CHECK (status IN ('sent', 'delivered', 'read', 'deleted'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE public.messages
    ADD CONSTRAINT fk_messages_conversation
    FOREIGN KEY (conversation_id) REFERENCES public.conversations(id) ON DELETE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;


-- ============================================================
-- updated_at triggers
-- ============================================================
DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['wallets', 'withdrawals', 'payments', 'reports', 'conversations'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS set_updated_at ON public.%I', t);
    EXECUTE format('CREATE TRIGGER set_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.update_updated_at()', t);
  END LOOP;
END $$;


-- ============================================================
-- Row Level Security
-- ============================================================
ALTER TABLE public.roles           ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.withdrawals     ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices        ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reports         ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kyc_submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.conversations   ENABLE ROW LEVEL SECURITY;

-- Drop-then-create so the migration can be re-run
DROP POLICY IF EXISTS "Anyone can read roles" ON public.roles;
CREATE POLICY "Anyone can read roles" ON public.roles FOR SELECT USING (TRUE);

DROP POLICY IF EXISTS "Users read own roles" ON public.user_roles;
CREATE POLICY "Users read own roles" ON public.user_roles FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Users read own wallets" ON public.wallets;
CREATE POLICY "Users read own wallets" ON public.wallets FOR SELECT TO authenticated
  USING (auth.uid() = user_id OR public.is_admin());

DROP POLICY IF EXISTS "Sellers read own withdrawals" ON public.withdrawals;
CREATE POLICY "Sellers read own withdrawals" ON public.withdrawals FOR SELECT TO authenticated
  USING (auth.uid() = seller_id OR public.is_admin());

DROP POLICY IF EXISTS "Sellers request withdrawals" ON public.withdrawals;
CREATE POLICY "Sellers request withdrawals" ON public.withdrawals FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = seller_id AND status = 'pending' AND processed_by IS NULL);

DROP POLICY IF EXISTS "Order parties read payments" ON public.payments;
CREATE POLICY "Order parties read payments" ON public.payments FOR SELECT TO authenticated
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.orders o
     WHERE o.id = payments.order_id AND auth.uid() IN (o.buyer_id, o.seller_id)));

DROP POLICY IF EXISTS "Order parties read invoices" ON public.invoices;
CREATE POLICY "Order parties read invoices" ON public.invoices FOR SELECT TO authenticated
  USING (public.is_admin() OR EXISTS (
    SELECT 1 FROM public.orders o
     WHERE o.id = invoices.order_id AND auth.uid() IN (o.buyer_id, o.seller_id)));

DROP POLICY IF EXISTS "Users read own reports" ON public.reports;
CREATE POLICY "Users read own reports" ON public.reports FOR SELECT TO authenticated
  USING (auth.uid() = reporter_id OR public.is_admin());

DROP POLICY IF EXISTS "Users create reports" ON public.reports;
CREATE POLICY "Users create reports" ON public.reports FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = reporter_id AND status = 'open' AND reviewed_by IS NULL);

DROP POLICY IF EXISTS "Admins update reports" ON public.reports;
CREATE POLICY "Admins update reports" ON public.reports FOR UPDATE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Sellers read own KYC" ON public.kyc_submissions;
CREATE POLICY "Sellers read own KYC" ON public.kyc_submissions FOR SELECT TO authenticated
  USING (auth.uid() = seller_id OR public.is_admin());

DROP POLICY IF EXISTS "Sellers submit KYC" ON public.kyc_submissions;
CREATE POLICY "Sellers submit KYC" ON public.kyc_submissions FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = seller_id AND status = 'pending' AND reviewed_by IS NULL);

DROP POLICY IF EXISTS "Admins review KYC" ON public.kyc_submissions;
CREATE POLICY "Admins review KYC" ON public.kyc_submissions FOR UPDATE TO authenticated
  USING (public.is_admin());

DROP POLICY IF EXISTS "Participants read conversations" ON public.conversations;
CREATE POLICY "Participants read conversations" ON public.conversations FOR SELECT TO authenticated
  USING (auth.uid() IN (buyer_id, seller_id) OR public.is_admin());

DROP POLICY IF EXISTS "Buyers start conversations" ON public.conversations;
CREATE POLICY "Buyers start conversations" ON public.conversations FOR INSERT TO authenticated
  WITH CHECK (auth.uid() = buyer_id);

DROP POLICY IF EXISTS "Admins manage disputes" ON public.disputes;
CREATE POLICY "Admins manage disputes" ON public.disputes FOR ALL TO authenticated
  USING (public.is_admin()) WITH CHECK (public.is_admin());

COMMIT;
