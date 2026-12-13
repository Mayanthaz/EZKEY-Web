// ============================================================
// EZKEY — Constants & Configuration
// ============================================================

export const SITE_CONFIG = {
  name: "EZKEY",
  tagline: "Your Premium Digital Marketplace",
  description:
    "Buy and sell digital apps, vouchers, keys, accounts, and digital assets securely with escrow protection.",
  url: process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000",
  platformFeePercent: 5,
} as const;

export const PLATFORM_LABELS: Record<string, string> = {
  steam: "Steam",
  epic: "Epic Games",
  origin: "EA / Origin",
  uplay: "Ubisoft Connect",
  gog: "GOG",
  xbox: "Xbox",
  playstation: "PlayStation",
  nintendo: "Nintendo",
  battle_net: "Battle.net",
  other: "Other",
};

export const PLATFORM_COLORS: Record<string, string> = {
  steam: "#1b2838",
  epic: "#2a2a2a",
  origin: "#f56c2d",
  uplay: "#0070ff",
  gog: "#86328a",
  xbox: "#107c10",
  playstation: "#003087",
  nintendo: "#e60012",
  battle_net: "#00aeff",
  other: "#6b7280",
};

export const CATEGORY_ICONS: Record<string, string> = {
  "digital-keys": "🔑",
  "digital-apps": "📱",
  "vouchers": "🎟️",
  "digital-credits": "💳",
  "accounts": "👤",
  "digital-services": "🚀",
};

export const ORDER_STATUS_CONFIG: Record<
  string,
  { label: string; color: string; bgColor: string }
> = {
  pending: { label: "Pending", color: "text-yellow-400", bgColor: "bg-yellow-400/10" },
  paid: { label: "Paid", color: "text-neon-blue", bgColor: "bg-neon-blue/10" },
  processing: { label: "Processing", color: "text-neon-purple", bgColor: "bg-neon-purple/10" },
  delivered: { label: "Delivered", color: "text-neon-orange", bgColor: "bg-neon-orange/10" },
  completed: { label: "Completed", color: "text-neon-green", bgColor: "bg-neon-green/10" },
  cancelled: { label: "Cancelled", color: "text-gray-400", bgColor: "bg-gray-400/10" },
  refunded: { label: "Refunded", color: "text-red-400", bgColor: "bg-red-400/10" },
  disputed: { label: "Disputed", color: "text-red-400", bgColor: "bg-red-400/10" },
};

export const ESCROW_STATUS_CONFIG: Record<
  string,
  { label: string; color: string; icon: string }
> = {
  pending: { label: "Awaiting Payment", color: "text-yellow-400", icon: "⏳" },
  held: { label: "Funds Held", color: "text-neon-blue", icon: "🔒" },
  released: { label: "Released", color: "text-neon-green", icon: "🔓" },
  completed: { label: "Completed", color: "text-neon-green", icon: "✅" },
  disputed: { label: "Disputed", color: "text-red-400", icon: "⚠️" },
  refunded: { label: "Refunded", color: "text-red-400", icon: "↩️" },
};

export const NAV_LINKS = [
  { label: "Marketplace", href: "/marketplace" },
  { label: "Categories", href: "/categories" },
  { label: "Become a Seller", href: "/become-a-seller" },
] as const;

export const FOOTER_LINKS = {
  marketplace: [
    { label: "Browse All", href: "/marketplace" },
    { label: "Digital Apps", href: "/categories/digital-apps" },
    { label: "Vouchers", href: "/categories/vouchers" },
    { label: "Digital Keys", href: "/categories/digital-keys" },
  ],
  support: [
    { label: "Help Center", href: "/help" },
    { label: "Buyer Protection", href: "/buyer-protection" },
    { label: "Seller Guide", href: "/seller-guide" },
    { label: "Contact Us", href: "/contact" },
  ],
  company: [
    { label: "About EZKEY", href: "/about" },
    { label: "Terms of Service", href: "/terms" },
    { label: "Privacy Policy", href: "/privacy" },
    { label: "Blog", href: "/blog" },
  ],
} as const;

// Real listings are loaded from the database. These demo products fill the
// category pages for previews and screenshots.
export const MOCK_LISTINGS: Array<{
  id: string;
  title: string;
  slug: string;
  price: number;
  original_price: number | null;
  platform: string;
  region?: string;
  category_slug: string;
  category_name: string;
  seller_name: string;
  seller_rating: number;
  seller_avatar: string;
  thumbnail_url: string;
  stock_count: number;
  sold_count: number;
  featured: boolean;
  delivery_type: string;
  tags: string[];
}> = [
  // Digital Keys
  { id: "demo-elden-ring", title: "Elden Ring - Standard Edition Steam Key (Global)", slug: "demo-elden-ring-steam-key", price: 39.99, original_price: 59.99, platform: "steam", region: "global", category_slug: "digital-keys", category_name: "Digital Keys", seller_name: "KeyVault", seller_rating: 4.9, seller_avatar: "", thumbnail_url: "/images/products/elden-ring.webp", stock_count: 48, sold_count: 1284, featured: true, delivery_type: "instant", tags: ["rpg", "souls-like"] },
  { id: "demo-cyberpunk", title: "Cyberpunk 2077 - GOG Key (Global)", slug: "demo-cyberpunk-2077-gog-key", price: 24.5, original_price: 49.99, platform: "gog", category_slug: "digital-keys", category_name: "Digital Keys", seller_name: "PixelKeys", seller_rating: 4.8, seller_avatar: "", thumbnail_url: "/images/products/cyberpunk-2077.webp", stock_count: 32, sold_count: 963, featured: true, delivery_type: "instant", tags: ["rpg", "open-world"] },
  { id: "demo-bg3", title: "Baldur's Gate 3 - Steam Key (Global)", slug: "demo-baldurs-gate-3-steam-key", price: 44.99, original_price: 59.99, platform: "steam", category_slug: "digital-keys", category_name: "Digital Keys", seller_name: "KeyVault", seller_rating: 4.9, seller_avatar: "", thumbnail_url: "/images/products/baldurs-gate-3.webp", stock_count: 21, sold_count: 742, featured: false, delivery_type: "instant", tags: ["rpg"] },
  { id: "demo-gamepass-key", title: "Xbox Game Pass Ultimate - 3 Month Key", slug: "demo-xbox-game-pass-ultimate-key", price: 29.99, original_price: 44.99, platform: "xbox", category_slug: "digital-keys", category_name: "Digital Keys", seller_name: "GameHub LK", seller_rating: 4.7, seller_avatar: "", thumbnail_url: "/images/products/xbox-game-pass.webp", stock_count: 60, sold_count: 2105, featured: false, delivery_type: "instant", tags: ["subscription"] },
  { id: "demo-gta-v-key", title: "Grand Theft Auto V - Premium Edition Rockstar Key", slug: "demo-gta-v-premium-key", price: 14.99, original_price: 29.99, platform: "other", category_slug: "digital-keys", category_name: "Digital Keys", seller_name: "PixelKeys", seller_rating: 4.8, seller_avatar: "", thumbnail_url: "/images/products/gta-v-cash.webp", stock_count: 44, sold_count: 3120, featured: false, delivery_type: "instant", tags: ["action", "open-world"] },
  { id: "demo-cs2-prime", title: "Counter-Strike 2 - Prime Status Upgrade Key", slug: "demo-cs2-prime-status-key", price: 13.49, original_price: 14.99, platform: "steam", category_slug: "digital-keys", category_name: "Digital Keys", seller_name: "SkinMarket", seller_rating: 4.8, seller_avatar: "", thumbnail_url: "/images/products/cs2-karambit.webp", stock_count: 90, sold_count: 2648, featured: false, delivery_type: "instant", tags: ["fps"] },
  { id: "demo-steam-wallet-key", title: "Steam Wallet Code - $10 (Global)", slug: "demo-steam-wallet-code-10", price: 9.79, original_price: 10, platform: "steam", category_slug: "digital-keys", category_name: "Digital Keys", seller_name: "CardCorner", seller_rating: 4.9, seller_avatar: "", thumbnail_url: "/images/products/steam-gift-card.webp", stock_count: 120, sold_count: 4210, featured: false, delivery_type: "instant", tags: ["wallet"] },
  // Digital Apps
  { id: "demo-gamepass-app", title: "Xbox Game Pass for PC - 1 Month Subscription", slug: "demo-xbox-game-pass-pc-subscription", price: 9.99, original_price: 11.99, platform: "xbox", category_slug: "digital-apps", category_name: "Digital Apps", seller_name: "GameHub LK", seller_rating: 4.7, seller_avatar: "", thumbnail_url: "/images/products/xbox-game-pass.webp", stock_count: 80, sold_count: 1530, featured: false, delivery_type: "instant", tags: ["subscription"] },
  { id: "demo-steam-app", title: "Steam Wallet Top-up App Code - $20", slug: "demo-steam-wallet-app-code-20", price: 19.49, original_price: null, platform: "steam", category_slug: "digital-apps", category_name: "Digital Apps", seller_name: "PixelKeys", seller_rating: 4.8, seller_avatar: "", thumbnail_url: "/images/products/steam-gift-card.webp", stock_count: 40, sold_count: 611, featured: false, delivery_type: "instant", tags: ["wallet"] },
  // Vouchers
  { id: "demo-steam-50", title: "Steam Gift Card - $50 (US)", slug: "demo-steam-gift-card-50-us", price: 47.99, original_price: 50, platform: "steam", category_slug: "vouchers", category_name: "Vouchers", seller_name: "CardCorner", seller_rating: 4.9, seller_avatar: "", thumbnail_url: "/images/products/steam-gift-card.webp", stock_count: 35, sold_count: 1876, featured: true, delivery_type: "instant", tags: ["gift-card"] },
  { id: "demo-steam-20", title: "Steam Gift Card - $20 (Global)", slug: "demo-steam-gift-card-20-global", price: 19.29, original_price: 20, platform: "steam", category_slug: "vouchers", category_name: "Vouchers", seller_name: "CardCorner", seller_rating: 4.9, seller_avatar: "", thumbnail_url: "/images/products/steam-gift-card.webp", stock_count: 52, sold_count: 2310, featured: false, delivery_type: "instant", tags: ["gift-card"] },
  // Digital Credits
  { id: "demo-gta-cash", title: "GTA Online - 10M Shark Cash Top-up", slug: "demo-gta-online-shark-cash-10m", price: 14.99, original_price: 19.99, platform: "other", category_slug: "digital-credits", category_name: "Digital Credits", seller_name: "CreditPoint", seller_rating: 4.6, seller_avatar: "", thumbnail_url: "/images/products/gta-v-cash.webp", stock_count: 25, sold_count: 488, featured: false, delivery_type: "manual", tags: ["currency"] },
  { id: "demo-valorant-points", title: "Valorant Points - 1000 VP Top-up", slug: "demo-valorant-points-1000", price: 9.49, original_price: 10.99, platform: "other", category_slug: "digital-credits", category_name: "Digital Credits", seller_name: "CreditPoint", seller_rating: 4.6, seller_avatar: "", thumbnail_url: "/images/products/valorant-boost.webp", stock_count: 70, sold_count: 932, featured: false, delivery_type: "instant", tags: ["currency"] },
  // Accounts
  { id: "demo-cs2-account", title: "CS2 Prime Account with Karambit Skin", slug: "demo-cs2-prime-account-karambit", price: 189, original_price: 229, platform: "steam", category_slug: "accounts", category_name: "Accounts", seller_name: "SkinMarket", seller_rating: 4.8, seller_avatar: "", thumbnail_url: "/images/products/cs2-karambit.webp", stock_count: 3, sold_count: 57, featured: false, delivery_type: "manual", tags: ["account", "skins"] },
  { id: "demo-gta-account", title: "GTA Online Modded Account - Level 200", slug: "demo-gta-online-account-level-200", price: 34.99, original_price: null, platform: "other", category_slug: "accounts", category_name: "Accounts", seller_name: "CreditPoint", seller_rating: 4.6, seller_avatar: "", thumbnail_url: "/images/products/gta-v-cash.webp", stock_count: 8, sold_count: 129, featured: false, delivery_type: "manual", tags: ["account"] },
  // Digital Services
  { id: "demo-valorant-boost", title: "Valorant Rank Boost - Gold to Platinum", slug: "demo-valorant-rank-boost", price: 39, original_price: 49, platform: "other", category_slug: "digital-services", category_name: "Digital Services", seller_name: "ProBoost", seller_rating: 4.7, seller_avatar: "", thumbnail_url: "/images/products/valorant-boost.webp", stock_count: 10, sold_count: 316, featured: false, delivery_type: "manual", tags: ["boosting"] },
  { id: "demo-cs2-coaching", title: "CS2 1-on-1 Coaching Session (2 Hours)", slug: "demo-cs2-coaching-session", price: 25, original_price: null, platform: "steam", category_slug: "digital-services", category_name: "Digital Services", seller_name: "SkinMarket", seller_rating: 4.8, seller_avatar: "", thumbnail_url: "/images/products/cs2-karambit.webp", stock_count: 12, sold_count: 94, featured: false, delivery_type: "manual", tags: ["coaching"] },
];

// Demo reviews for the demo products above, keyed by listing id.
export const MOCK_REVIEWS: Record<
  string,
  Array<{ id: string; reviewer_name: string; rating: number; comment: string | null; created_at: string }>
> = {
  "demo-elden-ring": [
    { id: "demo-review-1", reviewer_name: "Kavindu", rating: 5, comment: "Key arrived instantly and activated on Steam without any issues. Great price!", created_at: "2026-12-09T10:15:00Z" },
    { id: "demo-review-2", reviewer_name: "Sachini", rating: 5, comment: "Second time buying from KeyVault. Fast delivery and the escrow made me feel safe.", created_at: "2026-12-04T16:40:00Z" },
    { id: "demo-review-3", reviewer_name: "Ravindu", rating: 4, comment: "Worked perfectly. Took a minute to show up in my orders but support was quick to reply.", created_at: "2026-11-27T08:05:00Z" },
  ],
};

export const MOCK_CATEGORIES = [
  { name: "Digital Keys", slug: "digital-keys", description: "Activation keys for apps, software, games, and subscriptions" },
  { name: "Digital Apps", slug: "digital-apps", description: "Apps, tools, subscriptions, and digital downloads" },
  { name: "Vouchers", slug: "vouchers", description: "Digital vouchers, prepaid codes, and wallet credits" },
  { name: "Digital Credits", slug: "digital-credits", description: "Wallet credits, top-ups, and virtual balances" },
  { name: "Accounts", slug: "accounts", description: "Premium digital accounts and profiles" },
  { name: "Digital Services", slug: "digital-services", description: "Setup, activation, and account support services" },
];

export const TRUST_BADGES = [
  { icon: "🔒", title: "Secure Escrow", description: "Funds held safely until delivery" },
  { icon: "⚡", title: "Instant Delivery", description: "Get your keys in seconds" },
  { icon: "🛡️", title: "Buyer Protection", description: "Full refund if issues arise" },
  { icon: "💬", title: "24/7 Support", description: "Always here to help you" },
];
