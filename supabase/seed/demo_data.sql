-- ============================================================
-- Demo marketplace data (run after migrations 001-019)
-- ============================================================
-- Replaces the hard-coded demo products that used to live in lib/constants.ts.
-- Listings are attached to existing seller accounts (looked up by username), so run it
-- on a database that has sellers. Re-running it does not create duplicates.
--
-- Seeded listings use manual delivery: sellers deliver from their dashboard, so no
-- encrypted keys are needed. Seeded orders are marked delivery_data.seed = true.

-- ------------------------------------------------------------
-- 1. Categories used by the marketplace
-- ------------------------------------------------------------
INSERT INTO public.categories (name, slug, description, icon, sort_order, is_active) VALUES
  ('Digital Keys',     'digital-keys',     'Activation keys for apps, software, games, and subscriptions', 'key',       1, TRUE),
  ('Digital Apps',     'digital-apps',     'Apps, tools, subscriptions, and digital downloads',             'app',       2, TRUE),
  ('Vouchers',         'vouchers',         'Digital vouchers, prepaid codes, and wallet credits',           'gift',      3, TRUE),
  ('Digital Credits',  'digital-credits',  'Wallet credits, top-ups, and virtual balances',                 'coins',     4, TRUE),
  ('Accounts',         'accounts',         'Premium digital accounts and profiles',                         'user',      5, TRUE),
  ('Digital Services', 'digital-services', 'Setup, activation, and account support services',               'briefcase', 6, TRUE)
ON CONFLICT (slug) DO UPDATE
  SET description = EXCLUDED.description, icon = EXCLUDED.icon,
      sort_order = EXCLUDED.sort_order, is_active = TRUE;


-- ------------------------------------------------------------
-- 2. Listings
-- ------------------------------------------------------------
WITH data(seller, cat, title, slug, short_desc, price, original_price, platform, region, thumb, stock, sold, featured, tags) AS (
  VALUES
  ('gamerthmayako', 'digital-keys', 'Elden Ring - Standard Edition Steam Key (Global)', 'elden-ring-steam-key-global',
   'Steam activation key, global region.', 39.99, 59.99, 'steam', 'global', '/images/products/elden-ring.webp', 48, 1284, TRUE, ARRAY['rpg','souls-like']),
  ('gamerthmayako', 'digital-keys', 'Baldur''s Gate 3 - Steam Key (Global)', 'baldurs-gate-3-steam-key-global',
   'Steam activation key, global region.', 44.99, 59.99, 'steam', 'global', '/images/products/baldurs-gate-3.webp', 21, 742, FALSE, ARRAY['rpg']),
  ('mrnolka', 'digital-keys', 'Cyberpunk 2077 - GOG Key (Global)', 'cyberpunk-2077-gog-key-global',
   'GOG activation key, global region.', 24.50, 49.99, 'gog', 'global', '/images/products/cyberpunk-2077.webp', 32, 963, TRUE, ARRAY['rpg','open-world']),
  ('mrnolka', 'digital-keys', 'Grand Theft Auto V - Premium Edition Rockstar Key', 'gta-v-premium-edition-rockstar-key',
   'Rockstar Games Launcher key.', 14.99, 29.99, 'other', 'global', '/images/products/gta-v-cash.webp', 44, 3120, FALSE, ARRAY['action','open-world']),
  ('seller1', 'digital-keys', 'Xbox Game Pass Ultimate - 3 Month Key', 'xbox-game-pass-ultimate-3-month-key',
   'Three months of Game Pass Ultimate.', 29.99, 44.99, 'xbox', 'global', '/images/products/xbox-game-pass.webp', 60, 2105, FALSE, ARRAY['subscription']),
  ('seller1', 'digital-keys', 'Counter-Strike 2 - Prime Status Upgrade Key', 'cs2-prime-status-upgrade-key',
   'Prime Status upgrade for CS2.', 13.49, 14.99, 'steam', 'global', '/images/products/cs2-karambit.webp', 90, 2648, FALSE, ARRAY['fps']),
  ('gamerthmayako', 'digital-apps', 'Xbox Game Pass for PC - 1 Month Subscription', 'xbox-game-pass-pc-1-month',
   'One month of Game Pass for PC.', 9.99, 11.99, 'xbox', 'global', '/images/products/xbox-game-pass.webp', 80, 1530, FALSE, ARRAY['subscription']),
  ('mrnolka', 'vouchers', 'Steam Gift Card - $50 (US)', 'steam-gift-card-50-us',
   'Steam wallet gift card for US accounts.', 47.99, 50.00, 'steam', 'us', '/images/products/steam-gift-card.webp', 35, 1876, TRUE, ARRAY['gift-card']),
  ('seller1', 'vouchers', 'Steam Gift Card - $20 (Global)', 'steam-gift-card-20-global',
   'Steam wallet gift card, global.', 19.29, 20.00, 'steam', 'global', '/images/products/steam-gift-card.webp', 52, 2310, FALSE, ARRAY['gift-card']),
  ('gamerthmayako', 'digital-credits', 'GTA Online - 10M Shark Cash Top-up', 'gta-online-shark-cash-10m',
   'In-game cash delivered to your account.', 14.99, 19.99, 'other', 'global', '/images/products/gta-v-cash.webp', 25, 488, FALSE, ARRAY['currency']),
  ('seller1', 'digital-credits', 'Valorant Points - 1000 VP Top-up', 'valorant-points-1000-vp',
   '1000 Valorant Points top-up.', 9.49, 10.99, 'other', 'global', '/images/products/valorant-boost.webp', 70, 932, FALSE, ARRAY['currency']),
  ('mrnolka', 'accounts', 'CS2 Prime Account with Karambit Skin', 'cs2-prime-account-karambit',
   'Prime account with a Karambit skin in inventory.', 189.00, 229.00, 'steam', 'global', '/images/products/cs2-karambit.webp', 3, 57, FALSE, ARRAY['account','skins']),
  ('gamerthmayako', 'digital-services', 'Valorant Rank Boost - Gold to Platinum', 'valorant-rank-boost-gold-platinum',
   'Rank boost by a verified high-elo player.', 39.00, 49.00, 'other', 'global', '/images/products/valorant-boost.webp', 10, 316, FALSE, ARRAY['boosting']),
  ('seller1', 'digital-services', 'CS2 1-on-1 Coaching Session (2 Hours)', 'cs2-coaching-session-2-hours',
   'Two hours of coaching over Discord.', 25.00, NULL, 'steam', 'global', '/images/products/cs2-karambit.webp', 12, 94, FALSE, ARRAY['coaching'])
)
INSERT INTO public.listings (seller_id, category_id, title, slug, description, short_description, price,
                             original_price, currency, platform, region, delivery_type, status, images,
                             thumbnail_url, stock_count, sold_count, featured, tags)
SELECT p.id, c.id, d.title, d.slug,
       d.short_desc || ' Delivered by the seller from the EZKEY dashboard. Payment is held in escrow until you confirm delivery.',
       d.short_desc, d.price, d.original_price, 'USD', d.platform, d.region, 'manual', 'active',
       ARRAY[d.thumb], d.thumb, d.stock, d.sold, d.featured, d.tags
  FROM data d
  JOIN public.profiles p ON p.username = d.seller
  JOIN public.categories c ON c.slug = d.cat
ON CONFLICT (slug) DO NOTHING;


-- ------------------------------------------------------------
-- 3. Completed orders with reviews
-- ------------------------------------------------------------
WITH buyers AS (
  SELECT id, row_number() OVER (ORDER BY created_at) AS n
    FROM public.profiles p
   WHERE p.role = 'buyer'
     AND NOT EXISTS (SELECT 1 FROM public.listings l WHERE l.seller_id = p.id)
   LIMIT 4
),
data(buyer_n, slug, rating, comment, days_ago) AS (
  VALUES
  (1, 'elden-ring-steam-key-global', 5, 'Key arrived quickly and activated on Steam without any issues. Great price!', 4),
  (2, 'elden-ring-steam-key-global', 5, 'Second time buying from this store. Fast delivery and the escrow made me feel safe.', 9),
  (3, 'elden-ring-steam-key-global', 4, 'Worked perfectly. Took a few minutes but the seller replied in chat right away.', 16),
  (1, 'cyberpunk-2077-gog-key-global', 5, 'Redeemed on GOG in seconds. Recommended seller.', 6),
  (2, 'steam-gift-card-50-us', 4, 'Code worked on my US account. Good discount.', 12),
  (4, 'xbox-game-pass-ultimate-3-month-key', 5, 'Stacked onto my existing subscription with no problems.', 3),
  (3, 'valorant-rank-boost-gold-platinum', 4, 'Boost done in two days, booster kept me updated.', 20),
  (4, 'cs2-prime-status-upgrade-key', 5, 'Instant Prime upgrade. Thanks!', 8)
),
picked AS (
  SELECT b.id AS buyer_id, l.id AS listing_id, l.seller_id, l.price, d.rating, d.comment,
         NOW() - make_interval(days => d.days_ago) AS ts
    FROM data d
    JOIN buyers b ON b.n = d.buyer_n
    JOIN public.listings l ON l.slug = d.slug
),
new_orders AS (
  INSERT INTO public.orders (buyer_id, seller_id, listing_id, quantity, unit_price, total_price,
                             platform_fee, status, delivery_data, buyer_confirmed, created_at, updated_at)
  SELECT pk.buyer_id, pk.seller_id, pk.listing_id, 1, pk.price, pk.price, ROUND(pk.price * 0.05, 2),
         'completed', jsonb_build_object('seed', TRUE, 'note', 'Demo order'), TRUE, pk.ts, pk.ts
    FROM picked pk
   WHERE NOT EXISTS (SELECT 1 FROM public.orders o
                      WHERE o.buyer_id = pk.buyer_id AND o.listing_id = pk.listing_id
                        AND o.delivery_data->>'seed' = 'true')
  RETURNING id, buyer_id, seller_id, listing_id, created_at
)
INSERT INTO public.reviews (order_id, reviewer_id, seller_id, listing_id, rating, comment,
                            is_verified_purchase, reviewer_type, reviewee_id, reviewee_type,
                            created_at, updated_at)
SELECT o.id, o.buyer_id, o.seller_id, o.listing_id, pk.rating, pk.comment,
       TRUE, 'buyer', o.seller_id, 'seller', o.created_at, o.created_at
  FROM new_orders o
  JOIN picked pk ON pk.buyer_id = o.buyer_id AND pk.listing_id = o.listing_id
ON CONFLICT DO NOTHING;
