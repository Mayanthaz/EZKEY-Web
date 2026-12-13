-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 014: let place_order accept 'payhere'
--
-- The live place_order differs from 003_rpc_functions.sql (it was changed in the
-- dashboard). Its allowed-method check is:
--     IF p_payment_method NOT IN ('stripe', 'paypal', 'balance') THEN
-- This adds 'payhere' to exactly that list WITHOUT replacing the rest of the live
-- function: it reads the live definition, edits that one list, and re-creates the
-- function from the edited text. A PayHere order starts unpaid (v_paid is only true
-- for 'balance'); the backend marks it paid after PayHere confirms the payment.
--
-- Fails safely (changes nothing) if:
--   * place_order already accepts 'payhere', or
--   * the list does not appear exactly once.
-- Grants are kept (CREATE OR REPLACE keeps them).
-- ============================================================
DO $$
DECLARE
  v_oid  OID;
  v_def  TEXT;
  v_old  CONSTANT TEXT := '(''stripe'', ''paypal'', ''balance'')';
  v_new  CONSTANT TEXT := '(''stripe'', ''paypal'', ''balance'', ''payhere'')';
  v_hits INT;
BEGIN
  SELECT p.oid INTO v_oid
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'public' AND p.proname = 'place_order';

  IF v_oid IS NULL THEN
    RAISE EXCEPTION 'public.place_order not found';
  END IF;

  v_def := pg_get_functiondef(v_oid);

  IF position('''payhere''' IN v_def) > 0 THEN
    RAISE NOTICE 'place_order already accepts payhere - nothing to do';
    RETURN;
  END IF;

  v_hits := (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old);
  IF v_hits <> 1 THEN
    RAISE EXCEPTION 'Expected the method list % exactly once in place_order, found %. Not changed.',
      v_old, v_hits;
  END IF;

  EXECUTE replace(v_def, v_old, v_new);
  RAISE NOTICE 'place_order now accepts payhere';
END $$;
