-- ============================================================
-- 021: Security lockdown (findings of the 2026-12-13 system review)
-- ============================================================
-- The browser talks to Supabase directly with the public key + the user's JWT, so RLS
-- policies and grants are the security boundary. This migration closes the direct-write
-- paths that skipped the backend's checks, and adds database-side guards for money flows.
--
--  1. withdrawals   : no direct INSERT (it skipped the balance deduction).
--  2. listing_keys  : no direct INSERT/UPDATE (sellers could reset sold keys / swap keys).
--  3. profiles      : privileged-column triggers attached; email/phone/balance/status hidden
--                     from other users (public columns only).
--  4. vendor_details: privileged-column trigger attached.
--  5. listings      : sellers cannot undo admin pauses/removals, set featured/counters,
--                     or use a currency other than USD; instant listings' stock follows the
--                     vault (available keys).
--  6. reviews/reports/messages/conversations: direct writes limited to what the app uses.
--  7. orders        : at most 5 unpaid orders per buyer; "delivered" needs held escrow;
--                     "completed" needs delivered (buyer path).
--  8. escrow refunds: a refunded gateway (PayHere) payment is credited to the buyer's
--                     EZKEY balance instead of silently paying nothing.
--  9. disputes      : instant (vault) orders are never auto-refunded; they go to an admin.
-- 10. balance orders: the succeeded payment row is written in the same transaction.
-- 11. seller rejection: rejecting a verified seller removes seller access.
--
-- Safe to run more than once.

-- ------------------------------------------------------------
-- 1. Withdrawals: only the backend (service role) creates them
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Sellers request withdrawals" ON public.withdrawals;
REVOKE INSERT, UPDATE, DELETE ON public.withdrawals FROM anon, authenticated;


-- ------------------------------------------------------------
-- 2. Vault keys: only the backend writes them
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Sellers can add keys to own listings" ON public.listing_keys;
DROP POLICY IF EXISTS "Sellers can update own listing keys" ON public.listing_keys;
REVOKE INSERT, UPDATE, DELETE ON public.listing_keys FROM anon, authenticated;


-- ------------------------------------------------------------
-- 3/4. Profiles and vendor details
-- ------------------------------------------------------------
-- The functions exist since 007/009 but were never attached in a migration. Some databases
-- have them attached by hand under the function's own name; drop those so each runs once.
DROP TRIGGER IF EXISTS protect_profile_privileged_columns ON public.profiles;
DROP TRIGGER IF EXISTS protect_vendor_privileged_columns ON public.vendor_details;
DROP TRIGGER IF EXISTS trg_protect_profile_privileged_columns ON public.profiles;
CREATE TRIGGER trg_protect_profile_privileged_columns
  BEFORE INSERT OR UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_profile_privileged_columns();

DROP TRIGGER IF EXISTS trg_protect_vendor_privileged_columns ON public.vendor_details;
CREATE TRIGGER trg_protect_vendor_privileged_columns
  BEFORE INSERT OR UPDATE ON public.vendor_details
  FOR EACH ROW EXECUTE FUNCTION public.protect_vendor_privileged_columns();

-- Everyone may read public profile fields; email, phone, balance and status stay private
-- (the app reads its own balance through buyer_summary and the backend).
REVOKE SELECT ON public.profiles FROM anon, authenticated;
GRANT SELECT (id, username, display_name, avatar_url, bio, role, is_verified,
              total_sales, total_purchases, rating, created_at, updated_at)
  ON public.profiles TO anon, authenticated;
-- Users edit only their own public fields.
REVOKE UPDATE ON public.profiles FROM anon, authenticated;
GRANT UPDATE (username, display_name, avatar_url, bio, phone) ON public.profiles TO authenticated;


-- ------------------------------------------------------------
-- 5. Listings
-- ------------------------------------------------------------
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS paused_by_admin BOOLEAN NOT NULL DEFAULT FALSE;

-- Non-USD listings: balances, payouts and escrow are all USD. Pause existing ones.
UPDATE public.listings SET status = 'paused'
 WHERE upper(currency) <> 'USD' AND status IN ('active', 'sold_out');

-- Lookups the guard needs but a seller's own role may not do (admin check, vault count,
-- account status). Internal: only the guard calls it.
CREATE OR REPLACE FUNCTION public.listing_internal_guard_context(p_listing_id UUID, p_seller_id UUID)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
  SELECT jsonb_build_object(
    'is_admin', EXISTS (SELECT 1 FROM public.admins WHERE id = auth.uid() AND status = 'active'),
    'available_keys', (SELECT count(*) FROM public.listing_keys
                        WHERE listing_id = p_listing_id AND status = 'available'),
    'seller_status', (SELECT status FROM public.profiles WHERE id = p_seller_id));
$$;

-- Runs with the caller's role (not SECURITY DEFINER) so current_user tells a direct
-- PostgREST write ('authenticated') from database functions and the backend.
CREATE OR REPLACE FUNCTION public.guard_listing_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_ctx JSONB := public.listing_internal_guard_context(NEW.id, NEW.seller_id);
  v_admin BOOLEAN := (v_ctx->>'is_admin')::BOOLEAN;
  v_direct BOOLEAN := current_user IN ('authenticated', 'anon');
BEGIN
  IF upper(COALESCE(NEW.currency, 'USD')) <> 'USD'
     AND (TG_OP = 'INSERT' OR NEW.currency IS DISTINCT FROM OLD.currency) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT400', MESSAGE = 'Listings must be priced in USD.',
      HINT = 'CURRENCY_NOT_SUPPORTED';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF v_direct THEN
      NEW.featured := FALSE;
      NEW.sold_count := 0;
      NEW.view_count := 0;
      NEW.paused_by_admin := FALSE;
    END IF;
  ELSE
    IF v_admin THEN
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        NEW.paused_by_admin := NEW.status IN ('paused', 'removed');
      END IF;
    ELSE
      NEW.paused_by_admin := OLD.paused_by_admin;
      IF NEW.status IS DISTINCT FROM OLD.status THEN
        IF OLD.status = 'removed' THEN
          RAISE EXCEPTION USING ERRCODE = 'PT403', HINT = 'LISTING_REMOVED',
            MESSAGE = 'This listing was removed and cannot be changed.';
        END IF;
        IF OLD.paused_by_admin AND NEW.status <> 'removed' THEN
          RAISE EXCEPTION USING ERRCODE = 'PT403', HINT = 'PAUSED_BY_ADMIN',
            MESSAGE = 'This listing was paused by EZKEY staff. Contact support to make it live again.';
        END IF;
        IF NEW.status = 'active' AND OLD.status <> 'active'
           AND COALESCE(v_ctx->>'seller_status', 'active') <> 'active' THEN
          RAISE EXCEPTION USING ERRCODE = 'PT403', HINT = 'ACCOUNT_RESTRICTED',
            MESSAGE = 'Your account is restricted, so listings cannot go live.';
        END IF;
      END IF;
      IF v_direct THEN
        NEW.seller_id := OLD.seller_id;
        NEW.featured := OLD.featured;
        NEW.sold_count := OLD.sold_count;
        NEW.view_count := OLD.view_count;
        NEW.stock_count := OLD.stock_count;
      END IF;
    END IF;
  END IF;

  -- Instant listings can only sell what is in the vault.
  IF NEW.delivery_type = 'instant' THEN
    NEW.stock_count := (v_ctx->>'available_keys')::INT;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_listing_changes ON public.listings;
CREATE TRIGGER trg_guard_listing_changes
  BEFORE INSERT OR UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION public.guard_listing_changes();

-- Keep instant listings' stock in step with the vault whenever keys change.
CREATE OR REPLACE FUNCTION public.sync_instant_stock()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  UPDATE public.listings SET stock_count = stock_count
   WHERE id = COALESCE(NEW.listing_id, OLD.listing_id) AND delivery_type = 'instant';
  IF TG_OP = 'UPDATE' AND NEW.listing_id IS DISTINCT FROM OLD.listing_id THEN
    UPDATE public.listings SET stock_count = stock_count
     WHERE id = OLD.listing_id AND delivery_type = 'instant';
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_instant_stock ON public.listing_keys;
CREATE TRIGGER trg_sync_instant_stock
  AFTER INSERT OR DELETE OR UPDATE OF status, listing_id ON public.listing_keys
  FOR EACH ROW EXECUTE FUNCTION public.sync_instant_stock();


-- ------------------------------------------------------------
-- 6. Reviews, reports, messages, conversations
-- ------------------------------------------------------------
-- Reviews and reports go through submit_review / submit_report (checks + rate limits).
DROP POLICY IF EXISTS "Buyers can review completed orders" ON public.reviews;
DROP POLICY IF EXISTS "Reviewers can update own reviews" ON public.reviews;
REVOKE INSERT, UPDATE, DELETE ON public.reviews FROM anon, authenticated;

DROP POLICY IF EXISTS "Users create reports" ON public.reports;
DROP POLICY IF EXISTS "Admins update reports" ON public.reports;
REVOKE INSERT, UPDATE, DELETE ON public.reports FROM anon, authenticated;

-- The receiver may only mark messages read; content and sender are fixed.
REVOKE UPDATE ON public.messages FROM anon, authenticated;
GRANT UPDATE (is_read, status) ON public.messages TO authenticated;

-- A buyer can start a chat only with a seller, about that seller's own listing (if any).
DROP POLICY IF EXISTS "Buyers start conversations" ON public.conversations;
CREATE POLICY "Buyers start conversations" ON public.conversations FOR INSERT TO authenticated
  WITH CHECK (
    auth.uid() = buyer_id
    AND seller_id <> auth.uid()
    AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = seller_id AND p.role = 'seller')
    AND (listing_id IS NULL
         OR EXISTS (SELECT 1 FROM public.listings l WHERE l.id = listing_id AND l.seller_id = conversations.seller_id))
  );


-- ------------------------------------------------------------
-- 7. Orders
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Users can update own orders" ON public.orders;
DROP POLICY IF EXISTS "Buyers can create orders" ON public.orders;

CREATE OR REPLACE FUNCTION public.guard_order_changes()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status = 'pending' THEN
      IF NEW.quantity > 10 THEN
        PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'You can buy at most 10 at a time.');
      END IF;
      IF (SELECT count(*) FROM public.orders
           WHERE buyer_id = NEW.buyer_id AND status = 'pending'
             AND created_at > NOW() - INTERVAL '2 hours') >= 5 THEN
        PERFORM public.admin_internal_fail(429, 'TOO_MANY_UNPAID_ORDERS',
          'You have unpaid orders. Complete or cancel them before starting a new one.');
      END IF;
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    -- Nothing is delivered (and no dispute clock starts) unless the money is in escrow.
    IF NEW.status = 'delivered' AND NOT EXISTS (
         SELECT 1 FROM public.escrow_transactions
          WHERE order_id = NEW.id AND status = 'held') THEN
      PERFORM public.admin_internal_fail(409, 'NOT_PAID', 'This order is not paid yet.');
    END IF;
    -- Buyers confirm only delivered orders (admins and scheduled jobs may settle others).
    IF NEW.status = 'completed' AND OLD.status <> 'delivered'
       AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
      PERFORM public.admin_internal_fail(409, 'NOT_DELIVERED',
        'You can confirm an order after it has been delivered.');
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_order_changes ON public.orders;
CREATE TRIGGER trg_guard_order_changes
  BEFORE INSERT OR UPDATE OF status ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_changes();


-- ------------------------------------------------------------
-- 8. Refunds of gateway payments go to the buyer's EZKEY balance
-- ------------------------------------------------------------
-- Balance-paid escrow is already credited back by the refund functions (009/010).
-- Chargebacks (gateway_status_code -3) are not credited: the bank already returned it.
CREATE OR REPLACE FUNCTION public.credit_gateway_refund()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.status = 'refunded' AND OLD.status IN ('held', 'disputed')
     AND COALESCE(NEW.payment_method, '') <> 'balance'
     AND NOT EXISTS (SELECT 1 FROM public.payments
                      WHERE order_id = NEW.order_id AND gateway_status_code = -3) THEN
    UPDATE public.profiles SET balance = balance + NEW.amount WHERE id = NEW.buyer_id;
    PERFORM public.admin_internal_notify(NEW.buyer_id, 'order', 'Refund added to your balance',
      '$' || NEW.amount || ' was added to your EZKEY balance. You can spend it on any listing.',
      '/dashboard/buyer');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_credit_gateway_refund ON public.escrow_transactions;
CREATE TRIGGER trg_credit_gateway_refund
  AFTER UPDATE OF status ON public.escrow_transactions
  FOR EACH ROW EXECUTE FUNCTION public.credit_gateway_refund();


-- ------------------------------------------------------------
-- 9. Disputes on instant (vault) orders are never auto-refunded
-- ------------------------------------------------------------
-- The key was shown to the buyer at delivery, so a refund by timeout would let them keep it.
CREATE OR REPLACE FUNCTION public.process_dispute_deadlines()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_window INTERVAL := make_interval(hours => (public.dispute_internal_settings()->>'window_hours')::INT);
  v_id UUID;
  v_refunded INT := 0;
  v_escalated INT := 0;
  v_completed INT := 0;
  v_failed INT := 0;
BEGIN
  UPDATE public.disputes d SET status = 'under_review'
   WHERE d.status = 'open' AND d.assigned_admin_id IS NULL
     AND d.responded_at IS NULL AND d.response_due_at < NOW()
     AND EXISTS (SELECT 1 FROM public.orders o JOIN public.listings l ON l.id = o.listing_id
                  WHERE o.id = d.order_id AND l.delivery_type = 'instant');
  GET DIAGNOSTICS v_escalated = ROW_COUNT;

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

  RETURN jsonb_build_object('refunded', v_refunded, 'escalated', v_escalated,
                            'completed', v_completed, 'failed', v_failed);
END;
$$;


-- ------------------------------------------------------------
-- 10. Balance orders record their payment in the same transaction
-- ------------------------------------------------------------
-- place_order('balance') deducts the balance and holds escrow; instant delivery requires a
-- succeeded payments row, so it is written here atomically instead of by a later call.
CREATE OR REPLACE FUNCTION public.record_balance_payment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.payment_method = 'balance' AND NEW.status = 'held' THEN
    INSERT INTO public.payments (order_id, amount, currency, payment_method, gateway, gateway_method,
                                 status, transaction_ref, paid_at)
    VALUES (NEW.order_id, NEW.amount, 'USD', 'balance', 'balance', 'EZKEY_BALANCE',
            'succeeded', 'BAL-' || NEW.order_id, NOW())
    ON CONFLICT (transaction_ref) DO NOTHING;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_record_balance_payment ON public.escrow_transactions;
CREATE TRIGGER trg_record_balance_payment
  AFTER INSERT ON public.escrow_transactions
  FOR EACH ROW EXECUTE FUNCTION public.record_balance_payment();


-- ------------------------------------------------------------
-- 11. Rejecting a verified seller removes seller access
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.revoke_seller_on_rejection()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NEW.application_status = 'rejected' AND OLD.application_status = 'verified'
     AND NOT EXISTS (SELECT 1 FROM public.seller_verifications
                      WHERE user_id = NEW.user_id AND id <> NEW.id AND application_status = 'verified') THEN
    UPDATE public.profiles SET role = 'buyer', is_verified = FALSE WHERE id = NEW.user_id;
    UPDATE public.listings SET status = 'paused', paused_by_admin = TRUE
     WHERE seller_id = NEW.user_id AND status IN ('active', 'sold_out', 'draft');
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_revoke_seller_on_rejection ON public.seller_verifications;
CREATE TRIGGER trg_revoke_seller_on_rejection
  AFTER UPDATE OF application_status ON public.seller_verifications
  FOR EACH ROW EXECUTE FUNCTION public.revoke_seller_on_rejection();


-- ------------------------------------------------------------
-- Helper functions are internal: nobody calls them directly
-- ------------------------------------------------------------
DO $$
DECLARE
  f RECORD;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p
            WHERE p.pronamespace = 'public'::regnamespace
              AND p.proname IN ('guard_listing_changes', 'sync_instant_stock', 'guard_order_changes',
                                'credit_gateway_refund', 'record_balance_payment',
                                'revoke_seller_on_rejection')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
  END LOOP;
END;
$$;
-- The listing guard runs as the caller, so its helper must stay callable by signed-in users.
-- It reveals only the caller's admin flag, a listing's stock and a seller's account status.
REVOKE ALL ON FUNCTION public.listing_internal_guard_context(UUID, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.listing_internal_guard_context(UUID, UUID) TO authenticated, service_role;

-- Payout method: bank transfer only.
ALTER TABLE public.vendor_details ALTER COLUMN payout_method SET DEFAULT 'bank_transfer';

NOTIFY pgrst, 'reload schema';
