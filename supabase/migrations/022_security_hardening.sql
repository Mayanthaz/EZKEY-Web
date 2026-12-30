-- ============================================================
-- 022: Security hardening (findings of the 2026-12-30 system scan)
-- ============================================================
-- Follows 021. The browser can call PostgREST directly with the user's own token, so anything
-- the app does not need to write or read there is closed here.
--
--  1. listings            : no direct INSERT/UPDATE/DELETE. Direct writes skipped the backend's
--                           validation, and a suspended seller could still insert live listings.
--  2. vendor_details      : no direct writes (they skipped validation, bank encryption, audit).
--  3. seller_verifications: applicants no longer read admin notes and raw provider payloads.
--  4. messages            : clients cannot forge "system" messages, timestamps or read state;
--                           length and rate limits; suspended/banned accounts cannot chat.
--  5. orders              : nothing can be bought from a suspended or banned seller.
--
-- The app needs no change: it writes listings and vendor details through the backend
-- (service role). Requires 021. Safe to run more than once.

BEGIN;

-- ------------------------------------------------------------
-- 1. Listings: only the backend and database functions write them
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Sellers can create listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers can update own listings" ON public.listings;
DROP POLICY IF EXISTS "Sellers can delete own listings" ON public.listings;
REVOKE INSERT, UPDATE, DELETE ON public.listings FROM anon, authenticated;

-- 021 left this callable by signed-in users because the listing guard ran as the caller. With no
-- direct writes left it is internal again (it reveals sellers' account status).
REVOKE ALL ON FUNCTION public.listing_internal_guard_context(UUID, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.listing_internal_guard_context(UUID, UUID) TO service_role;


-- ------------------------------------------------------------
-- 2. Vendor details: only the backend writes them
-- ------------------------------------------------------------
DROP POLICY IF EXISTS "Vendors can create own details" ON public.vendor_details;
DROP POLICY IF EXISTS "Vendors can update own details" ON public.vendor_details;
REVOKE INSERT, UPDATE, DELETE ON public.vendor_details FROM anon, authenticated;


-- ------------------------------------------------------------
-- 3. Seller verifications: applicants see their status, not staff notes
-- ------------------------------------------------------------
-- Hidden: admin_notes, admin_reviewed_by, raw_decision, provider_payload, webhook_payload, metadata.
REVOKE ALL ON public.seller_verifications FROM anon, authenticated;
GRANT SELECT (id, user_id, didit_session_id, status, application_status, verification_url,
              submitted_details, rejection_reason, approved_at, rejected_at, created_at, updated_at)
  ON public.seller_verifications TO authenticated;


-- ------------------------------------------------------------
-- 4. Chat
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.guard_new_message()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;  -- backend, seeds and scheduled jobs
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND status = 'active') THEN
    PERFORM public.admin_internal_fail(403, 'ACCOUNT_RESTRICTED', 'Your account cannot send messages.');
  END IF;
  IF length(btrim(NEW.content)) = 0 OR length(NEW.content) > 4000 THEN
    PERFORM public.admin_internal_fail(400, 'BAD_REQUEST', 'Messages must be 1 to 4000 characters.');
  END IF;
  IF (SELECT count(*) FROM public.messages
       WHERE sender_id = auth.uid() AND created_at > NOW() - INTERVAL '1 minute') >= 30 THEN
    PERFORM public.admin_internal_fail(429, 'RATE_LIMITED', 'You are sending messages too quickly.');
  END IF;
  NEW.message_type := 'text';
  NEW.status := 'sent';
  NEW.is_read := FALSE;
  NEW.created_at := NOW();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_new_message ON public.messages;
CREATE TRIGGER trg_guard_new_message
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.guard_new_message();

CREATE INDEX IF NOT EXISTS idx_messages_sender_created ON public.messages(sender_id, created_at DESC);

CREATE OR REPLACE FUNCTION public.guard_new_conversation()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND status = 'active') THEN
    PERFORM public.admin_internal_fail(403, 'ACCOUNT_RESTRICTED', 'Your account cannot start chats.');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_new_conversation ON public.conversations;
CREATE TRIGGER trg_guard_new_conversation
  BEFORE INSERT ON public.conversations
  FOR EACH ROW EXECUTE FUNCTION public.guard_new_conversation();


-- ------------------------------------------------------------
-- 5. Orders: the seller must be in good standing
-- ------------------------------------------------------------
-- A separate trigger, so 021's guard_order_changes stays as it is.
CREATE OR REPLACE FUNCTION public.guard_order_seller()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = NEW.seller_id AND status = 'active') THEN
    PERFORM public.admin_internal_fail(409, 'SELLER_RESTRICTED', 'This seller is not available right now.');
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_order_seller ON public.orders;
CREATE TRIGGER trg_guard_order_seller
  BEFORE INSERT ON public.orders
  FOR EACH ROW EXECUTE FUNCTION public.guard_order_seller();


REVOKE ALL ON FUNCTION public.guard_new_message() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_new_conversation() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_order_seller() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst, 'reload schema';

COMMIT;
