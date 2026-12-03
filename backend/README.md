// Simple, dependency-free build & run helpers for environments without Maven.
// Usage:  ./backend/mvnw clean package   (delegates to mvn if installed, else uses ./backend/mvnw wrapper)
// Requires: Java 17+ on PATH and either `mvn` on PATH or the wrapper jar in .mvn/wrapper/.


## Admin panel API

The admin panel lives in the Next.js app at **`/admin`** (visiting it without a session redirects to
`/admin/login`). Its data API is served by this backend under `/api/admin/**`; Next.js proxies
`/admin-api/*` to it (see `rewrites()` in `next.config.ts`), so set `BACKEND_URL` in `.env.local` if
the backend is not on `http://localhost:8080`.

- **Login**: email + password are checked against Supabase Auth, and the account must have
  `profiles.role = 'admin'`. Tokens are stored in HttpOnly, SameSite=Strict cookies
  (`ezkey_admin_at` / `ezkey_admin_rt`, 8h). Google/Discord-only accounts cannot log in here; the
  admin account needs a password.
- **Protection**: every `/api/admin/**` route (except login/refresh/logout) re-verifies the token and
  the admin role (30s cache), state-changing calls need the `X-Requested-With: ezkey-admin` header,
  and login is locked for 15 minutes after 5 failed attempts per email + IP.
- **Needs** `SUPABASE_SERVICE_ROLE_KEY` (same variable the Next.js app already uses) and migration
  `supabase/migrations/006_admin_audit_log.sql`.
- **Create the first admin** (Supabase SQL editor, after signing up normally):

  ```sql
  UPDATE public.profiles SET role = 'admin'
  WHERE id = (SELECT id FROM auth.users WHERE email = 'you@example.com');
  ```

| Endpoint | Purpose |
|---|---|
| `POST /api/admin/auth/login`, `/refresh`, `/logout`, `GET /me` | Session |
| `GET /api/admin/stats` | Dashboard numbers |
| `GET/PATCH /api/admin/users[/{id}]` | List, change role, toggle verified |
| `GET /api/admin/verifications`, `POST /{id}/decision` | Approve / reject seller KYC |
| `GET/PATCH /api/admin/listings[/{id}]` | Moderate status, feature |
| `GET /api/admin/orders` | Read-only order list |
| `GET/PATCH /api/admin/disputes[/{id}]` | Review and record dispute decisions (does not move escrow funds) |
| `GET /api/admin/audit-log` | Every admin login and change |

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
