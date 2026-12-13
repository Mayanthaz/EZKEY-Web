// Simple, dependency-free build & run helpers for environments without Maven.
// Usage:  ./backend/mvnw clean package   (delegates to mvn if installed, else uses ./backend/mvnw wrapper)
// Requires: Java 17+ on PATH and either `mvn` on PATH or the wrapper jar in .mvn/wrapper/.


## Admin panel API

The admin panel lives in the Next.js app at **`/admin`** (visiting it without a session redirects to
`/admin/login`). Its data API is served by this backend under `/api/admin/**`; Next.js proxies
`/admin-api/*` to it (see `rewrites()` in `next.config.ts`), so set `BACKEND_URL` in `.env.local` if
the backend is not on `http://localhost:8080`.

- **Admins** are the rows of `public.admins` (the ER diagram's Admin entity: name, email, phone,
  role, status, last login). A buyer/seller profile is never an admin by itself; `profiles.role` is
  only `buyer` or `seller`.
- **Roles**: `super_admin` (everything, including the Admins page), `moderator` (users, seller KYC,
  listings, categories, reports), `finance` (withdrawals, disputes), `support` (disputes, reports).
  Every active admin can view every page.
- **Workflows run in the database**: each admin read and action is a Postgres function
  (`public.admin_*`, migration `supabase/migrations/009_admins_and_admin_workflows.sql`). The backend
  calls it through PostgREST RPC **with the admin's own access token**, so `auth.uid()` is the admin;
  the function checks the admin's role, changes the rows in one transaction (balances, escrow, keys,
  listings, notifications) and writes the `admin_audit_log` entry. The admin API does not use the
  service role key.
- **Login**: email + password are checked against Supabase Auth, and the account must be an active
  row in `admins`. Tokens are stored in HttpOnly, SameSite=Strict cookies
  (`ezkey_admin_at` / `ezkey_admin_rt`, 8h). Google/Discord-only accounts cannot log in here; the
  admin account needs a password.
- **Protection**: every `/api/admin/**` route (except login/refresh/logout) re-verifies the token and
  the admin (30s cache), state-changing calls need the `X-Requested-With: ezkey-admin` header,
  and login is locked for 15 minutes after 5 failed attempts per email + IP. Database errors come
  back with their HTTP status and a code (for example `409 DIDIT_NOT_APPROVED`).
- **Add admins** on the Admins page (super admin). The person signs up on EZKEY first. For the very
  first admin (Supabase SQL editor, after signing up normally):

  ```sql
  INSERT INTO public.admins (id, admin_name, email, role)
  SELECT id, 'Your name', email, 'super_admin' FROM auth.users WHERE email = 'you@example.com';
  ```

| Endpoint | Database function | Purpose |
|---|---|---|
| `POST /api/admin/auth/login`, `/refresh`, `/logout`, `GET /me` | `admin_record_login`, `admin_me` | Session |
| `GET /api/admin/stats` | `admin_dashboard` | Dashboard numbers and work queues |
| `GET /api/admin/users`, `PATCH /{id}`, `POST /{id}/status` | `admin_list_users`, `admin_update_user`, `admin_set_user_status` | Buyers and sellers: role, verified badge, suspend / ban / reactivate |
| `GET /api/admin/verifications`, `POST /{id}/decision` | `admin_list_verifications`, `admin_review_verification` | Seller KYC (approve only after Didit approved; reject needs a reason) |
| `GET /api/admin/withdrawals`, `POST /{id}/process` | `admin_list_withdrawals`, `admin_process_withdrawal` | Approve, mark paid, or reject (returns the money to the seller's balance) |
| `GET /api/admin/disputes`, `POST /{id}/assign`, `POST /{id}/resolve` | `admin_list_disputes`, `admin_assign_dispute`, `admin_resolve_dispute` | Take a dispute, then refund the buyer, release to the seller, or dismiss |
| `GET /api/admin/reports`, `POST /{id}/review` | `admin_list_reports`, `admin_review_report` | Review, dismiss, remove the listing, suspend or ban the user |
| `GET/POST /api/admin/categories`, `PUT/DELETE /{id}` | `admin_list_categories`, `admin_save_category`, `admin_delete_category` | Marketplace categories |
| `GET /api/admin/listings`, `PATCH /{id}` | `admin_list_listings`, `admin_moderate_listing` | Pause / remove (seller is told why), feature |
| `GET /api/admin/orders` | `admin_list_orders` | Orders with escrow, payment and dispute state |
| `GET /api/admin/audit-log` | `admin_list_audit` | Every admin login and change |
| `GET/POST /api/admin/admins` | `admin_list_admins`, `admin_save_admin` | Admin accounts and roles |

## Seller API

The seller dashboard, seller KYC (Didit) and listing images are served by this backend. Next.js
forwards these paths to it (`beforeFiles` rewrites in `next.config.ts`; the old TypeScript routes
were removed):

| Path | Purpose |
|---|---|
| `/api/seller/stats`, `/listings[/{id}[/keys]]`, `/orders[/{id}/deliver]`, `/payouts`, `/settings`, `/notifications`, `/upload` | Seller dashboard (same JSON as the old Next.js routes) |
| `/api/kyc/didit/session`, `/status` | Start / check Didit identity verification (`/approve` always returns 403) |
| `/api/webhooks/didit` | Didit webhook (signature checked) |
| `/uploads/listings/{file}` | Public listing images |

- **Data**: real Supabase tables (`listings`, `listing_keys`, `orders`, `escrow_transactions`,
  `withdrawals`, `vendor_details`, `notifications`, `profiles`). No migration file was changed.
- **Seller access** (two-stage verification): Didit approves the identity check, which only moves the
  application to `submitted`; an admin then approves it in the admin panel, which sets
  `application_status = verified` and `role = seller`. Admin approval is refused until Didit has
  approved. Suspended or banned accounts never get seller access.
- **Every request** needs the normal site login (Supabase cookie or `Authorization: Bearer`) and
  seller access; checks are cached for 30 seconds. Each seller only ever sees or changes their own rows.
- **Cross-site protection**: create/update/delete requests from another site are refused, using the
  browser's `Sec-Fetch-Site` / `Origin` headers. The frontend needs no extra header.
- **Rate limits** (per seller, per backend instance): 120 requests/minute overall, 20 uploads/minute,
  30 key additions/minute, 5 payout requests/hour.
- **Encryption**: game keys, payout destinations and bank details are encrypted (AES-256-GCM) before
  they are stored and only returned masked. Set `KEY_ENCRYPTION_SECRET` in `.env.local` (at least 32
  characters: `openssl rand -base64 32`). **Back it up**: if it is lost, stored keys cannot be read.
- **Payouts** are limited to `profiles.balance` (money released from escrow when buyers confirm),
  deducted atomically, and created as `withdrawals` with status `pending`.
- **Uploads**: PNG/JPEG/WEBP up to 5 MB, checked by content, saved as `listing_<uuid>.<ext>` in
  `public/uploads/listings` of the Next.js project (or `SELLER_UPLOAD_DIR`).
- **Audit**: payouts, key additions, deliveries, uploads and settings changes are logged under the
  logger `com.ezkey.seller.audit` (ids and amounts only, never key values).
- **Didit**: `DIDIT_API_KEY`, `DIDIT_WEBHOOK_SECRET`, optional `DIDIT_WORKFLOW_ID`.
