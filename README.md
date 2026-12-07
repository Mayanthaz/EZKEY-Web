<img width="1280" height="720" alt="WIN_20261203_11_31_33_Pro" src="https://github.com/user-attachments/assets/7dd9792f-7632-4f32-ad95-8eebab25315f" />
<a href="https://demo-nextjs-with-supabase.vercel.app/">
  <img alt="Next.js and Supabase Starter Kit - the fastest way to build apps with Next.js and Supabase" src="https://demo-nextjs-with-supabase.vercel.app/opengraph-image.png">
  <h1 align="center">Next.js and Supabase Starter Kit</h1>
</a>

<p align="center">
 The fastest way to build apps with Next.js and Supabase
</p>

<p align="center">
  <a href="#features"><strong>Features</strong></a> ·
  <a href="#demo"><strong>Demo</strong></a> ·
  <a href="#deploy-to-vercel"><strong>Deploy to Vercel</strong></a> ·
  <a href="#clone-and-run-locally"><strong>Clone and run locally</strong></a> ·
  <a href="#feedback-and-issues"><strong>Feedback and issues</strong></a>
  <a href="#more-supabase-examples"><strong>More Examples</strong></a>
</p>
<br/>

## EZKEY seller KYC

Seller onboarding uses Didit hosted verification for live document scanning,
liveness, and face matching. EZKEY creates a Didit session from
`/api/kyc/didit/session`, opens the returned URL in the Didit web SDK modal,
then records the result from `/api/webhooks/didit` or the callback refresh page.

## Supabase email confirmation

EZKEY uses a 6-digit OTP code for sign-up confirmation. In Supabase Dashboard,
open Authentication > Email Templates > Confirm signup and paste the HTML from
`supabase/templates/confirm-signup.html`.

Avoid using a raw `{{ .ConfirmationURL }}` link in the email body. Some email
clients and security scanners prefetch links, which can consume the one-time
token before the user clicks it and cause `otp_expired` redirects.

For hosted Supabase settings, set the Auth Site URL to the deployed app URL, and
add local/dev callback URLs such as `http://localhost:3000/**` to the redirect
allow list when testing locally.

## Supabase Google OAuth

Google sign-in requires Supabase and Google Cloud configuration before the
`Continue with Google` button can work.

1. In Google Cloud, create an OAuth Client ID with application type `Web application`.
2. Add authorized JavaScript origins for the app, such as `http://localhost:3000`
   and the production domain.
3. Add the Supabase callback URL as an authorized redirect URI. Supabase shows
   this URL on Authentication > Providers > Google, and it follows the shape
   `https://<project-ref>.supabase.co/auth/v1/callback`.
4. In Supabase Dashboard, open Authentication > Providers > Google.
5. Enable Google, then paste the Google Client ID and Client Secret.
6. In Supabase Authentication > URL Configuration, allow the app callback URLs,
   including `http://localhost:3000/auth/callback` for local development and the
   production `/auth/callback` URL.

Required environment variables:

```env
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
NEXT_PUBLIC_SITE_URL=https://your-domain.com
DIDIT_API_KEY=your-didit-api-key
DIDIT_WEBHOOK_SECRET=your-didit-webhook-secret
```

The Didit workflow id is per-session config, not a secret. The current seller
KYC workflow is configured in `lib/didit.ts`.

Didit console setup:

1. Keep the workflow configured for ID verification, liveness, and face match.
2. Add the webhook URL: `https://your-domain.com/api/webhooks/didit`.
3. Use the same webhook secret in Didit and `DIDIT_WEBHOOK_SECRET`.
4. Run the Supabase migrations, including `004_seller_verifications.sql` and `005_didit_webhook_events.sql`.

Approved Didit sessions update the user profile to `role = seller` and unlock
`/dashboard/seller`.

### Seller KYC flow

1. The seller fills out the onboarding form at `/become-a-seller`.
2. `DiditKycButton` posts the form data to `/api/kyc/didit/session`.
3. The API creates a Didit hosted verification session and returns the session URL.
4. The browser opens the session URL with `@didit-protocol/sdk-web`, where the user must allow camera access for document capture and liveness.
5. Didit calls back to `/become-a-seller/kyc-result`, and the status page refreshes the seller verification record from `/api/kyc/didit/status`.
6. The webhook at `/api/webhooks/didit` keeps Supabase in sync after the final decision.

Implementation notes:

1. Keep the flow on a secure origin. Use `https://` in production and `http://localhost:3000` for local development.
2. Do not move the camera capture into EZKEY. Didit hosts the scanner and handles the browser permission prompt.
3. If the redirect returns without query parameters, the result page still loads the latest verification status from the API.
4. Use the same `DIDIT_WEBHOOK_SECRET` in Didit and in the app environment.
5. Do not trust the SDK completion callback as proof of approval; it is only a UI signal.

### Access control

The landing page and auth pages are public. Marketplace browsing, category pages,
listing detail pages, seller onboarding, dashboards, and application APIs require
a logged-in Supabase user. The Didit webhook receiver remains public so Didit can
deliver signed server-to-server events.

### Didit webhook endpoint

EZKEY now accepts Didit POST webhooks at `/api/webhooks/didit`.

Implementation details:

1. The endpoint reads the raw body first and validates the `X-Timestamp` header within a 5 minute window.
2. The endpoint verifies `X-Signature-V2` against Didit's shortened-float, sorted canonical JSON, then `X-Signature` against the exact raw bytes, then the `X-Signature-Simple` fallback using constant-time comparison.
3. Every accepted event is logged to `didit_webhook_events` with an idempotency key derived from `event_id`, or from the best available resource ID plus `status + webhook_type`; duplicate deliveries return 2xx without reprocessing seller state.
4. Session-style verification events update `seller_verifications` and keep the seller dashboard state in sync.
5. Entity, business, activity, and transaction events are accepted and stored for auditing, even when they do not map to a seller verification row.

Environment:

1. Set `DIDIT_WEBHOOK_SECRET` to the destination secret from the Didit Business Console.
2. Keep the endpoint on HTTPS in production.
3. If your webhook receiver sits behind Cloudflare, whitelist `18.203.201.92`.

Testing:

1. Use Didit Console > API & Webhooks > Try Webhook to send approved, declined, in-review, KYB, entity, activity, and transaction payloads.
2. Confirm duplicate deliveries do not create duplicate state changes.

## Features

- Works across the entire [Next.js](https://nextjs.org) stack
  - App Router
  - Pages Router
  - Proxy
  - Client
  - Server
  - It just works!
- supabase-ssr. A package to configure Supabase Auth to use cookies
- Password-based authentication block installed via the [Supabase UI Library](https://supabase.com/ui/docs/nextjs/password-based-auth)
- Styling with [Tailwind CSS](https://tailwindcss.com)
- Components with [shadcn/ui](https://ui.shadcn.com/)
- Optional deployment with [Supabase Vercel Integration and Vercel deploy](#deploy-your-own)
  - Environment variables automatically assigned to Vercel project

## Demo

You can view a fully working demo at [demo-nextjs-with-supabase.vercel.app](https://demo-nextjs-with-supabase.vercel.app/).

## Deploy to Vercel

Vercel deployment will guide you through creating a Supabase account and project.

After installation of the Supabase integration, all relevant environment variables will be assigned to the project so the deployment is fully functioning.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fvercel%2Fnext.js%2Ftree%2Fcanary%2Fexamples%2Fwith-supabase&project-name=nextjs-with-supabase&repository-name=nextjs-with-supabase&demo-title=nextjs-with-supabase&demo-description=This+starter+configures+Supabase+Auth+to+use+cookies%2C+making+the+user%27s+session+available+throughout+the+entire+Next.js+app+-+Client+Components%2C+Server+Components%2C+Route+Handlers%2C+Server+Actions+and+Middleware.&demo-url=https%3A%2F%2Fdemo-nextjs-with-supabase.vercel.app%2F&external-id=https%3A%2F%2Fgithub.com%2Fvercel%2Fnext.js%2Ftree%2Fcanary%2Fexamples%2Fwith-supabase&demo-image=https%3A%2F%2Fdemo-nextjs-with-supabase.vercel.app%2Fopengraph-image.png)

The above will also clone the Starter kit to your GitHub, you can clone that locally and develop locally.

If you wish to just develop locally and not deploy to Vercel, [follow the steps below](#clone-and-run-locally).

## Clone and run locally

1. You'll first need a Supabase project which can be made [via the Supabase dashboard](https://database.new)

2. Create a Next.js app using the Supabase Starter template npx command

   ```bash
   npx create-next-app --example with-supabase with-supabase-app
   ```

   ```bash
   yarn create next-app --example with-supabase with-supabase-app
   ```

   ```bash
   pnpm create next-app --example with-supabase with-supabase-app
   ```

3. Use `cd` to change into the app's directory

   ```bash
   cd with-supabase-app
   ```

4. Rename `.env.example` to `.env.local` and update the following:

  ```env
  NEXT_PUBLIC_SUPABASE_URL=[INSERT SUPABASE PROJECT URL]
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=[INSERT SUPABASE PROJECT API PUBLISHABLE OR ANON KEY]
  ```
  > [!NOTE]
  > This example uses `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, which refers to Supabase's new **publishable** key format.
  > Both legacy **anon** keys and new **publishable** keys can be used with this variable name during the transition period. Supabase's dashboard may show `NEXT_PUBLIC_SUPABASE_ANON_KEY`; its value can be used in this example.
  > See the [full announcement](https://github.com/orgs/supabase/discussions/29260) for more information.

  Both `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` can be found in [your Supabase project's API settings](https://supabase.com/dashboard/project/_?showConnect=true)

5. You can now run the Next.js local development server:

   ```bash
   npm run dev
   ```

   The starter kit should now be running on [localhost:3000](http://localhost:3000/).

6. This template comes with the default shadcn/ui style initialized. If you instead want other ui.shadcn styles, delete `components.json` and [re-install shadcn/ui](https://ui.shadcn.com/docs/installation/next)

> Check out [the docs for Local Development](https://supabase.com/docs/guides/getting-started/local-development) to also run Supabase locally.

## Feedback and issues

Please file feedback and issues over on the [Supabase GitHub org](https://github.com/supabase/supabase/issues/new/choose).

## More Supabase examples

- [Next.js Subscription Payments Starter](https://github.com/vercel/nextjs-subscription-payments)
- [Cookie-based Auth and the Next.js 13 App Router (free course)](https://youtube.com/playlist?list=PL5S4mPUpp4OtMhpnp93EFSo42iQ40XjbF)
- [Supabase Auth and the Next.js App Router](https://github.com/supabase/supabase/tree/master/examples/auth/nextjs)
