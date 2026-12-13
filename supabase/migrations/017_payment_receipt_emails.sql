-- ============================================================
-- Migration 017: payment receipt emails
-- ============================================================
-- When a PayHere payment succeeds, the backend emails the buyer an invoice / receipt at the
-- address they registered with (profiles.email). These columns make that exactly-once:
--
--   receipt_claimed_at  set while one backend instance is sending (a claim older than
--                       10 minutes is treated as abandoned and may be retried)
--   receipt_sent_at     set once the mail server accepted the email; never sent again
--   receipt_attempts    failed attempts; the retry job gives up after 5
--   receipt_error       last failure, for support (no email contents are stored)
--
-- Only the service role writes these (client writes on payments were revoked in 015).

BEGIN;

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS receipt_claimed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS receipt_sent_at    TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS receipt_attempts   SMALLINT NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS receipt_error      TEXT;

-- Payments that succeeded before this feature existed are not emailed now.
UPDATE public.payments
   SET receipt_sent_at = COALESCE(paid_at, updated_at, NOW())
 WHERE status = 'succeeded' AND receipt_sent_at IS NULL;

-- The retry job looks only at succeeded payments still waiting for their receipt.
CREATE INDEX IF NOT EXISTS payments_receipt_pending_idx
  ON public.payments (paid_at)
  WHERE status = 'succeeded' AND receipt_sent_at IS NULL;

COMMIT;
