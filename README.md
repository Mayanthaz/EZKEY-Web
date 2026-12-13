<img width="1280" height="720" alt="WIN_20261203_11_31_33_Pro" src="https://github.com/user-attachments/assets/7dd9792f-4175-4f32-ad95-8eebab25315f" />

# EZKEY — Digital Game Key Marketplace

EZKEY is a full-stack digital game key marketplace featuring escrow-protected orders, encrypted key delivery, live buyer–seller chat, an AI support chatbot, Didit-powered seller KYC verification, and a dedicated admin moderation panel.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | Next.js 16 (App Router, Turbopack), React 19, TypeScript 5, Tailwind CSS 3.4, shadcn/ui, Radix UI, Lucide React, Zod, Sonner |
| **Backend** | Java 17+, Spring Boot 3.3.5 (Spring Web, Spring Validation), Maven, AES-256-GCM encryption |
| **Database & Auth** | Supabase (PostgreSQL, Supabase Auth with 6-digit OTP & Google OAuth, `@supabase/ssr`, `@supabase/supabase-js`) |
| **Seller KYC** | Didit (`@didit-protocol/sdk-web`, hosted verification, HMAC-signed webhooks) |

---

## System Architecture

```text
Browser (http://localhost:3000)
   │
   ▼
Next.js Frontend (App Router)
   ├── Public & Buyer routes, Supabase SSR Auth
   └── Rewrites (next.config.ts) ──────────────────────┐
        /api/seller/*, /api/kyc/*,                     │
        /api/webhooks/didit, /uploads/*,               ▼
        /admin-api/*  ──────────────────────►  Spring Boot Backend (http://localhost:8080)
                                                  ├── Seller API (listings, AES-256-GCM key vault, orders, payouts)
                                                  ├── Admin API (/api/admin/**)
                                                  ├── Didit KYC & Webhook Verification
                                                  └── Supabase PostgreSQL & Auth
```

- **Same-origin proxying:** `next.config.ts` forwards seller, KYC, webhook, upload, and admin API requests to the Spring Boot backend (`BACKEND_URL`, defaulting to `http://localhost:8080`) so login cookies work without CORS issues.
- **Shared environment:** `DotEnvEnvironmentPostProcessor` in the Spring Boot backend reads `.env.local` / `.env` from the repository root automatically.

---

## System Overview & Screenshots

### 1. Marketplace & Support
Browse game categories, inspect product listings, message sellers directly, or get help from the support chatbot.

| Category Listing | Product Detail |
|---|---|
| ![Category Listing Page](docs/screenshots/4.2.2-marketplace/03-category-listing-page.jpg) | ![Product Detail Page](docs/screenshots/4.2.2-marketplace/04-product-detail-page.jpg) |

| Buyer–Seller Chat | Support Chatbot |
|---|---|
| ![Chat Page](docs/screenshots/4.2.2-marketplace/05-chat-page.jpg) | ![Support Chatbot](docs/screenshots/4.2.2-marketplace/06-support-chatbot.jpg) |

### 2. Buyer Dashboard
Buyers can track order history, access delivered keys in their digital keys vault, and manage account settings.

| Dashboard Overview | Order History |
|---|---|
| ![Buyer Dashboard Overview](docs/screenshots/4.2.3-buyer-dashboard/01-buyer-dashboard-overview.jpg) | ![Buyer Order History](docs/screenshots/4.2.3-buyer-dashboard/02-buyer-order-history.jpg) |

| Digital Keys Vault | Buyer Settings |
|---|---|
| ![Digital Keys Vault](docs/screenshots/4.2.3-buyer-dashboard/03-digital-keys-vault.jpg) | ![Buyer Settings](docs/screenshots/4.2.3-buyer-dashboard/05-buyer-settings.jpg) |

### 3. Seller Dashboard
Verified sellers can monitor sales, create and manage listings, store encrypted game keys, fulfill orders, and request payouts.

| Seller Dashboard Overview | Create New Listing |
|---|---|
| ![Seller Dashboard Overview](docs/screenshots/4.2.5-seller-dashboard/01-seller-dashboard-overview.jpg) | ![Create New Listing](docs/screenshots/4.2.5-seller-dashboard/03-create-new-listing.jpg) |

> Additional interface screenshots and architecture/ER/sequence diagrams (`.drawio`) are available in [`docs/screenshots/`](docs/screenshots) and [`docs/diagrams/`](docs/diagrams).

---

## Getting Started (Local Development)

### Prerequisites
- **Node.js** (v20+) and **npm**
- **Java 17+** and **Maven** (`mvn`)
- A **Supabase** project and **Didit** developer account (for seller KYC)

### 1. Environment Variables
Copy `.env.example` to `.env` (or `.env.local`) and configure:

```env
NEXT_PUBLIC_SUPABASE_URL=your-project-url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-or-anon-key
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key

NEXT_PUBLIC_SITE_URL=http://localhost:3000
BACKEND_URL=http://localhost:8080

# At least 32 characters (e.g. openssl rand -base64 32). Back this up!
KEY_ENCRYPTION_SECRET=your-32-plus-character-secret

DIDIT_API_KEY=your-didit-api-key
DIDIT_WEBHOOK_SECRET=your-didit-webhook-secret
```

### 2. Run the Backend (Spring Boot)
```bash
mvn -f backend/pom.xml spring-boot:run
```
The backend starts on `http://localhost:8080`. See [`backend/README.md`](backend/README.md) for Admin and Seller API details.

### 3. Run the Frontend (Next.js)
```bash
npm install
npm run dev
```
The frontend starts on `http://localhost:3000`.

---

## Authentication & Access Control

### Access Control
The landing page and auth pages are public. Marketplace browsing, category pages, listing detail pages, seller onboarding, dashboards, and application APIs require a logged-in Supabase user. The Didit webhook receiver (`/api/webhooks/didit`) remains public so Didit can deliver signed server-to-server events.

### Supabase Email Confirmation (6-Digit OTP)
EZKEY uses a 6-digit OTP code for sign-up confirmation. In Supabase Dashboard, open **Authentication > Email Templates > Confirm signup** and paste the HTML from `supabase/templates/confirm-signup.html`.

Avoid using a raw `{{ .ConfirmationURL }}` link in the email body—some email clients and security scanners prefetch links, which can consume the one-time token before the user clicks it and cause `otp_expired` redirects.

For hosted Supabase settings, set the Auth Site URL to the deployed app URL and add local/dev callback URLs such as `http://localhost:3000/**` to the redirect allow list when testing locally.

### Supabase Google OAuth
1. In Google Cloud, create an OAuth Client ID (`Web application`).
2. Add authorized JavaScript origins (e.g. `http://localhost:3000` and your production domain).
3. Add the Supabase callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) as an authorized redirect URI.
4. In Supabase Dashboard (**Authentication > Providers > Google**), enable Google and paste the Client ID and Client Secret.
5. In **Authentication > URL Configuration**, allow `http://localhost:3000/auth/callback` and your production `/auth/callback` URL.

---

## EZKEY Seller KYC (Didit)

Seller onboarding uses Didit hosted verification for live document scanning, liveness, and face matching.

### Seller KYC Flow
1. The seller fills out the onboarding form at `/become-a-seller`.
2. `DiditKycButton` posts the form data to `/api/kyc/didit/session`.
3. The backend creates a Didit hosted verification session and returns the session URL.
4. The browser opens the session URL with `@didit-protocol/sdk-web`, where the user grants camera access for document capture and liveness.
5. Didit redirects to `/become-a-seller/kyc-result`, which refreshes the verification record from `/api/kyc/didit/status`.
6. The webhook at `/api/webhooks/didit` keeps Supabase in sync after the final decision.
7. An admin approves the submitted seller application in `/admin`, setting `role = seller` and unlocking `/dashboard/seller`.

### Didit Webhook Endpoint (`/api/webhooks/didit`)
- Reads the raw body first and validates the `X-Timestamp` header within a 5-minute window.
- Verifies `X-Signature-V2` (canonical JSON), `X-Signature` (exact raw bytes), and `X-Signature-Simple` using constant-time comparison.
- Logs every accepted event to `didit_webhook_events` with an idempotency key so duplicate deliveries return `2xx` without reprocessing seller state.
- Run the Supabase migrations in `supabase/migrations/` (including `004_seller_verifications.sql`, `005_didit_webhook_events.sql`, and `006_admin_audit_log.sql`).
