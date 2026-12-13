BEGIN;

-- ============================================================
-- EZKEY Digital Marketplace
-- Migration 008: Chat Realtime, conversation timestamp trigger,
--                and participant safety constraints
-- ============================================================

-- 1. Automatically bump conversations.updated_at whenever a message is inserted
CREATE OR REPLACE FUNCTION public.touch_conversation_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.conversations
     SET updated_at = NEW.created_at
   WHERE id = NEW.conversation_id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_touch_conversation_updated_at ON public.messages;
CREATE TRIGGER trg_touch_conversation_updated_at
  AFTER INSERT ON public.messages
  FOR EACH ROW
  EXECUTE FUNCTION public.touch_conversation_updated_at();

-- 2. Prevent users from messaging or starting conversations with themselves
DO $$ BEGIN
  ALTER TABLE public.conversations
    ADD CONSTRAINT conversations_distinct_parties CHECK (buyer_id <> seller_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. Strengthen messages INSERT RLS so sender_id must be a participant of the conversation
DROP POLICY IF EXISTS "Users can send messages" ON public.messages;
CREATE POLICY "Users can send messages"
  ON public.messages FOR INSERT
  TO authenticated
  WITH CHECK (
    auth.uid() = sender_id
    AND sender_id <> receiver_id
    AND EXISTS (
      SELECT 1
      FROM public.conversations c
      WHERE c.id = messages.conversation_id
        AND (
          (c.buyer_id = auth.uid() AND c.seller_id = messages.receiver_id)
          OR
          (c.seller_id = auth.uid() AND c.buyer_id = messages.receiver_id)
        )
    )
  );

-- 4. Enable full row payloads & Realtime publication for live chat + read receipts
ALTER TABLE public.messages REPLICA IDENTITY FULL;
ALTER TABLE public.conversations REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'conversations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.conversations;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'messages'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.messages;
  END IF;
END $$;

COMMIT;
