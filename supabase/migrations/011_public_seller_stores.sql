-- ============================================================
-- 011 — Public store names for the storefront pages
-- ============================================================
-- The store name a seller picks lives in vendor_details.business_name, but
-- vendor_details also holds payout and bank data, so its RLS only lets the
-- seller read their own row. Buyers need the store name (and nothing else) to
-- browse listings by store, so this view exposes just that one column.
--
-- The view runs with its owner's rights (security_invoker = false) so it can
-- read vendor_details past RLS; it only ever returns the id, username and
-- store name of sellers, never any private vendor column.

CREATE OR REPLACE VIEW public.seller_stores
WITH (security_invoker = false) AS
SELECT
  p.id       AS seller_id,
  p.username AS username,
  COALESCE(NULLIF(btrim(vd.business_name), ''), p.display_name, p.username) AS store_name
FROM public.profiles p
LEFT JOIN public.vendor_details vd ON vd.user_id = p.id
WHERE p.role = 'seller';

REVOKE ALL ON public.seller_stores FROM PUBLIC;
GRANT SELECT ON public.seller_stores TO anon, authenticated;

COMMENT ON VIEW public.seller_stores IS
  'Public store name per seller (vendor_details.business_name, falling back to the profile name). Read-only.';
