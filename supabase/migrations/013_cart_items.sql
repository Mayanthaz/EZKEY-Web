-- ============================================================
-- 013: Shopping cart (Cart entity in the ER diagram)
-- ============================================================
-- Buyer ──adds── Cart ──refers to── Listing, and Seller ──adds── Cart.
-- Buyers and sellers are both rows in public.profiles, so a single buyer_id column
-- (the user who owns the cart line) covers both relationships. A seller may add other
-- sellers' listings, but never their own.
--
-- Items can be added while a listing is out of stock; place_order still checks stock
-- at checkout.

-- ------------------------------------------------------------
-- 1. Table
-- ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.cart_items (
  cart_item_id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  buyer_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 100),
  added_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT cart_items_buyer_listing_key UNIQUE (buyer_id, listing_id)
);

CREATE INDEX IF NOT EXISTS idx_cart_items_buyer ON public.cart_items(buyer_id, added_at DESC);
CREATE INDEX IF NOT EXISTS idx_cart_items_listing ON public.cart_items(listing_id);


-- ------------------------------------------------------------
-- 2. Guard: no carting your own listing
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cart_items_guard()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.listings WHERE id = NEW.listing_id AND seller_id = NEW.buyer_id) THEN
    RAISE EXCEPTION 'You cannot add your own listing to the cart.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_cart_items_guard ON public.cart_items;
CREATE TRIGGER trg_cart_items_guard
  BEFORE INSERT OR UPDATE OF listing_id, buyer_id ON public.cart_items
  FOR EACH ROW EXECUTE FUNCTION public.cart_items_guard();


-- ------------------------------------------------------------
-- 3. RLS: each user sees and edits only their own cart
-- ------------------------------------------------------------
ALTER TABLE public.cart_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own cart" ON public.cart_items;
CREATE POLICY "Users read own cart" ON public.cart_items FOR SELECT TO authenticated
  USING (buyer_id = auth.uid());

DROP POLICY IF EXISTS "Users add to own cart" ON public.cart_items;
CREATE POLICY "Users add to own cart" ON public.cart_items FOR INSERT TO authenticated
  WITH CHECK (buyer_id = auth.uid());

DROP POLICY IF EXISTS "Users update own cart" ON public.cart_items;
CREATE POLICY "Users update own cart" ON public.cart_items FOR UPDATE TO authenticated
  USING (buyer_id = auth.uid()) WITH CHECK (buyer_id = auth.uid());

DROP POLICY IF EXISTS "Users remove from own cart" ON public.cart_items;
CREATE POLICY "Users remove from own cart" ON public.cart_items FOR DELETE TO authenticated
  USING (buyer_id = auth.uid());


-- ------------------------------------------------------------
-- 4. cart_add: insert, or add 1 to the quantity if already there
-- ------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.cart_add(p_listing_id UUID, p_quantity INTEGER DEFAULT 1)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = ''
AS $$
DECLARE
  v_listing public.listings;
  v_qty INTEGER := GREATEST(1, LEAST(COALESCE(p_quantity, 1), 100));
  v_row public.cart_items;
  v_new BOOLEAN;
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;

  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id;
  IF NOT FOUND OR v_listing.status IN ('draft', 'removed') THEN
    PERFORM public.admin_internal_fail(404, 'NOT_FOUND', 'This listing is not available.');
  END IF;
  IF v_listing.seller_id = auth.uid() THEN
    PERFORM public.admin_internal_fail(400, 'OWN_LISTING', 'You cannot add your own listing to the cart.');
  END IF;

  v_new := NOT EXISTS (SELECT 1 FROM public.cart_items
                        WHERE buyer_id = auth.uid() AND listing_id = p_listing_id);

  INSERT INTO public.cart_items (buyer_id, listing_id, quantity)
  VALUES (auth.uid(), p_listing_id, v_qty)
  ON CONFLICT (buyer_id, listing_id)
  DO UPDATE SET quantity = LEAST(public.cart_items.quantity + EXCLUDED.quantity, 100)
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('cart_item_id', v_row.cart_item_id, 'quantity', v_row.quantity,
                            'is_new', v_new);
END;
$$;

REVOKE ALL ON FUNCTION public.cart_add(UUID, INTEGER) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cart_add(UUID, INTEGER) TO authenticated;


-- ------------------------------------------------------------
-- 5. cart_list: cart lines with live listing price and stock
-- ------------------------------------------------------------
-- SECURITY DEFINER so a paused or sold-out listing still shows in the cart even if
-- listings RLS only exposes active ones.
CREATE OR REPLACE FUNCTION public.cart_list()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    PERFORM public.admin_internal_fail(401, 'UNAUTHORIZED', 'Please sign in.');
  END IF;
  RETURN COALESCE((
    SELECT jsonb_agg(jsonb_build_object(
             'cart_item_id', c.cart_item_id,
             'listing_id', l.id,
             'slug', l.slug,
             'title', l.title,
             'thumbnail_url', l.thumbnail_url,
             'platform', l.platform,
             'price', l.price,
             'stock_count', l.stock_count,
             'listing_status', l.status,
             'seller_id', l.seller_id,
             'quantity', c.quantity,
             'added_at', c.added_at)
           ORDER BY c.added_at DESC)
      FROM public.cart_items c
      JOIN public.listings l ON l.id = c.listing_id
     WHERE c.buyer_id = auth.uid()), '[]'::jsonb);
END;
$$;

REVOKE ALL ON FUNCTION public.cart_list() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cart_list() TO authenticated;
