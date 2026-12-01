# Pet Portrait Studio: V1

A customer uploads a photo of their dog or cat, picks a character (Royal, Viking, Astronaut, Renaissance) and gets an AI portrait that keeps their pet recognisable. They see a watermarked preview, pay through Stripe, and you print, pack and deliver the A3 print yourself.

This is the validation MVP from the V1 spec. Its job is to get the first 10 strangers to pay.

```
Ad → Landing → Upload → Photo check → Character → Generate → Quality check → (retry once)
   → Upscale → A3 print master → Watermarked preview → Order → Stripe → Webhook → PAID
   → Admin: approve → download print master → print → ready → delivered
```

---

## 1. Run it in 2 minutes (no accounts needed)

```bash
npm install
npm run dev            # http://localhost:3000
```

The defaults run a **complete demo with zero external services**:

| Piece | Demo default | Production |
|---|---|---|
| Database | PGlite (embedded Postgres in `.data/`), auto-migrated and seeded | Supabase Postgres |
| Storage | Local files in `.data/storage`, HMAC-signed URLs | Supabase Storage (private bucket) |
| Image generation | Mock (tinted, painterly version of the photo) | fal.ai, FLUX.1 Kontext [pro] |
| Upscaling | Lanczos resize | fal.ai ESRGAN (conservative, no redrawing) |
| Photo check / quality check | Sharpness + size / mock pass | Claude vision (structured yes/no checks) |
| Payments | `/dev/checkout` test page | Stripe Checkout + webhook |
| Email | Logged to console | Resend |
| Jobs | Inline, after the response | Inline or Trigger.dev |

- Admin: http://localhost:3000/admin (dev password: `admin-dev-password`, or set `ADMIN_PASSWORD`).
- To demo the retry and manual-review flows, set `MOCK_EVAL_MODE=fail_first` or `fail_all`.

---

## 2. Architecture

A modular monolith on Next.js 15 (App Router, TypeScript strict, Tailwind v4, shadcn-style components). No microservices.

```
src/
  app/                       pages + route handlers (thin: validate → call service → respond)
    api/uploads              signed direct upload → server-side validation
    api/artworks             create (async) + status polling + email link
    api/orders               create order + checkout session
    api/webhooks/stripe      signature-verified, idempotent
    api/admin/...            admin actions (role checked server-side)
    api/cron/sweep           re-enqueues stuck jobs
  server/
    ai/                      provider interfaces + fal / Claude / mock adapters
    generation/pipeline.ts   durable, idempotent generation pipeline
    jobs/                    inline runner (+ backoff) / Trigger.dev dispatch
    images/                  normalize (HEIC, EXIF strip), A3 renderer, watermark
    storage/                 StorageProvider: Supabase | local
    payments/                PaymentProvider: Stripe | mock
    orders/                  pricing, state machine, order service
    pets/ artworks/ catalog/ email/ analytics/ admin/ security/ session/
    db/schema.ts             Drizzle schema (all tables have RLS enabled)
trigger/                     Trigger.dev tasks (process-artwork, sweep)
drizzle/                     SQL migrations
tests/                       unit + integration (PGlite, no network)
e2e/                         Playwright full journey (mock providers)
```

### Key design decisions

**Generation is async and idempotent.** `POST /api/artworks` creates the record and enqueues a job, and the browser polls. Every pipeline step checks persisted state first, so a retried or duplicated job never pays twice:
- a provider job that was already submitted is polled, not resubmitted;
- an output that is already stored is not regenerated;
- an output that is already upscaled is not upscaled again.

Transient errors (network, 5xx, 429) are thrown so the runner retries with backoff. Permanent ones mark the attempt failed.

**One candidate, one automatic retry.** If the quality check fails, a second attempt runs. If that also fails, the artwork goes to `needs_review`: the admin is emailed, and the customer is told a person is checking it and is asked for an email address.

**The quality check uses yes/no answers, not scores.** The vision model answers questions like "same animal?", "broken eyes?" and "extra limbs?", and those answers decide pass or fail. The 0–1 scores are stored only to help you calibrate. Weak composition is recorded but doesn't block.

**The print master is deterministic.** The pipeline is upscale → place on A3 (297 × 420 mm @ 300 DPI = 3508 × 4961 px) with an 18 mm cream border → sRGB JPEG with 300 DPI metadata.
- Generation happens at 2:3, so the crop is minimal.
- The renderer **refuses to produce a print below `MIN_PRINT_DPI`** (200).
- Future products (A4, canvas, mug) are more render specs on the same master. They never need another AI call.

**The order pins the exact image.** `order_items` stores the print-file key and SHA-256 at checkout. The admin download re-verifies the hash. If you regenerate the artwork after payment, the order still prints what the customer paid for until you explicitly click "Use the new version".

**Payments are idempotent.**
- The order is created as `pending_payment` *before* the redirect.
- The Stripe session uses an idempotency key per order.
- The webhook inserts into `processed_events` **in the same transaction** as the order update. If processing fails, nothing is recorded and Stripe retries.
- An amount mismatch puts the order on hold.
- The success page waits for the webhook-confirmed status; the redirect itself is never trusted.

**Order states are enforced** (`src/server/orders/state.ts`):
`pending_payment → paid → approved → printing → ready → delivered`, plus `on_hold`, `cancelled` and `refunded`. Any other transition is rejected.

**Identity and security**
- Customers are anonymous. A signed httpOnly cookie maps to a `profiles` row, and artworks are visible only to their owner or to someone holding the unguessable share link.
- Admin sessions use a separate signed cookie (12 h, SameSite=strict), issued after a Supabase Auth or password check. Every admin API checks it server-side.
- Every table has **RLS enabled with no policies**, so the public Supabase REST API exposes nothing. The app talks to Postgres directly through Drizzle.
- All POSTs check the request Origin (CSRF protection) and validate input with Zod.
- Rate limits are stored in Postgres (no Redis), and Turnstile switches on when its keys are set.

**Privacy**
- Uploads are re-decoded from their magic bytes; the client-supplied MIME type is never trusted.
- Metadata (including GPS) is stripped, and the raw upload is deleted, so only the normalized copy is kept.
- All files are private and served only through short-lived signed URLs.

---

## 3. Data model

Tables: `profiles`, `pets`, `characters`, `character_recipes` (versioned and never edited in place), `artworks`, `generations` (one per attempt, recording provider job, model, recipe version, seed, cost and timing), `generation_outputs` (raw, upscaled, print and preview keys plus evaluation), `products`, `product_variants` (price and cost in cents, print spec), `delivery_methods`, `orders`, `order_items`, `shipments`, `order_events` (timeline), `processed_events`, `rate_limits`.

**Tracing a complaint:** order → order_items.generation_output_id → generation (provider_job_id, model, recipe version, duration, cost) → artwork → pet. All of this is visible on the admin artwork page.

**Changing prices or characters:** prices live on `product_variants` in the database and are not overwritten by re-seeding. Characters, prompts and the generation model live in `src/server/catalog/seed-data.ts`: every production deploy on Vercel re-seeds the catalog before building (`vercel-build`), so a changed prompt or model becomes a new active `character_recipes` version as soon as it is pushed. If the seed fails, the deploy fails and the previous version keeps serving.

---

## 4. Going live

### 4.1 Supabase
1. Create a project in an **EU region**.
2. Database: copy the **transaction pooler** URL (port 6543) into `DATABASE_URL`, and the **session/direct** URL into `DIRECT_DATABASE_URL`.
3. Run:
   ```bash
   npm run db:migrate && npm run db:seed && npm run storage:setup
   ```
4. Set `STORAGE_PROVIDER=supabase`, `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY` (server only, never in `NEXT_PUBLIC_*`).
5. Admin: either keep `ADMIN_AUTH=password` with a long `ADMIN_PASSWORD`, or set `ADMIN_AUTH=supabase`. For the Supabase option, create your user in Supabase Auth and put your email in `ADMIN_EMAILS`.

### 4.2 AI
- `IMAGE_PROVIDER=fal`, `UPSCALER_PROVIDER=fal`, `FAL_KEY=…`
- `PHOTO_VALIDATOR=anthropic`, `EVALUATOR_PROVIDER=anthropic`, `ANTHROPIC_API_KEY=…`

> **Verify before launch:** the fal adapters use fal's queue API (`queue.fal.run`) with the request fields `image_url`, `prompt`, `aspect_ratio`, `seed`, `guidance_scale` (Kontext) and `image_url`, `scale`, `model` (ESRGAN). Check these against the current docs for the model you pick. The model is configurable (`FAL_GENERATION_MODEL`, and `character_recipes.model` / `params`).

### 4.3 Stripe
1. `PAYMENT_PROVIDER=stripe`, `STRIPE_SECRET_KEY=sk_live_…`
2. Webhook endpoint `https://yourdomain/api/webhooks/stripe` with these events:
   - `checkout.session.completed`
   - `checkout.session.async_payment_succeeded`
   - `checkout.session.async_payment_failed`
   - `checkout.session.expired`

   Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
3. In the Stripe dashboard, enable the payment methods you want (cards, MobilePay, Klarna). Checkout shows them automatically.
4. Local testing:
   ```bash
   stripe listen --forward-to localhost:3000/api/webhooks/stripe
   ```

### 4.4 Email, jobs, monitoring
- **Email:** `EMAIL_PROVIDER=resend`, `RESEND_API_KEY`, and `EMAIL_FROM` on a verified domain. Set `ADMIN_NOTIFY_EMAIL` to get new-order and needs-review alerts.
- **Jobs:** `JOB_RUNNER=inline` works on Vercel Pro, where the generation route has `maxDuration` 300 s and the cron in `vercel.json` sweeps stuck jobs (daily, the Vercel Hobby limit; on Pro you can use `*/10 * * * *`) (set `CRON_SECRET`). For more durability and visibility, set `JOB_RUNNER=trigger`, `TRIGGER_SECRET_KEY` and `TRIGGER_PROJECT_REF`, then run `npm run trigger:deploy`. The Trigger worker needs the same env vars.
- **Monitoring:** `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN`, `NEXT_PUBLIC_POSTHOG_KEY` (EU host by default), and optionally Turnstile keys.

### 4.5 Vercel
- Import the repo, set `APP_ENV=production`, `APP_URL=https://…`, `SESSION_SECRET` (`openssl rand -base64 48`) plus everything above, and deploy.
- **The app refuses to start in production with mock providers, local storage, PGlite or a default secret.**
- CI (`.github/workflows/ci.yml`) runs lint → typecheck → unit and integration tests → build → E2E.

---

### 4.6 Languages (English / Finnish)
- Customer pages live under `src/app/[locale]/` and are served at `/en/…` and `/fi/…` (`next-intl`, config in `src/i18n/`). Admin, API and dev routes are not localized.
- Text is in `messages/en.json` and `messages/fi.json`; both must have the same keys (a unit test checks this).
- `/` and un-prefixed links (e.g. in emails) go to Finnish (the default, whatever the browser language) unless the `NEXT_LOCALE` cookie says otherwise — it is set for a year when someone picks a language.
- Theme: dark by default; the sun/moon toggle in the header switches to light and remembers it in `localStorage` (`src/lib/theme.ts`, tokens in `globals.css`).
- Database records stay in English. Characters, products and delivery methods are translated by slug / SKU / code (`characters.<slug>`, `catalog.*`), falling back to the stored text. Add keys there when you add a catalog row.
- APIs return stable error `code`s; the UI translates them (`errors.<CODE>`). Stripe Checkout gets the visitor's language and translated line-item names.

## 5. Operating it

**Daily work happens in `/admin/orders` → "To fulfil":**
1. Open the order and compare the paid portrait with the original photo.
2. **Approve artwork** → **Download print master**. You get the exact paid file, hash-verified, named `order-N-A3-print.jpg`.
3. Print at 100% (no scaling) on A3 matte paper → **Mark printing** → **Mark ready**. This emails the customer → **Out for delivery** → **Mark delivered**.
4. Fill in "Notes & customer learning" (gift? reaction? what almost stopped them?) and the attributed ad cost, so the contribution margin is real.

**`/admin/artworks` → "Needs review":** approve the best attempt, or **Regenerate**.

**A paid customer dislikes the print preview:** regenerate on the artwork page, check it with the customer, then click **Use the new version** on the order.

**Refunds:** issue the refund in the Stripe dashboard, then click **Mark refunded**.

**Funnel:** in PostHog, the events are:
- `landing_view`, `upload_started`, `upload_completed`;
- `quality_check_passed` / `quality_check_failed`, `character_selected`;
- `generation_started`, `generation_completed` / `generation_failed` (with character, pet_type, model, cost, retry_used, generation_time);
- `artwork_viewed`, `order_clicked`, `checkout_started`, `purchase_completed`.

Server and client events are joined on the profile id. First-touch UTM / fbclid is stored on the order and shown in admin.

---

## 6. Tests

```bash
npm run lint && npm run typecheck
npm test                 # 40 unit + integration tests, in-memory Postgres, no network
npm run build && npm run test:e2e
```

**Integration tests cover:**
- upload normalization, EXIF/GPS stripping, and rejection of blurry, non-image and oversized files;
- the generation pipeline: happy path, idempotent re-runs, retry-once, manual review plus admin approval, admin regeneration, permanent provider failure, and transient failure that resumes without resubmitting;
- per-session limits and cross-customer access denial;
- DB-side pricing, print-file pinning and the delivery-area check;
- duplicate and concurrent webhooks producing exactly one paid order and one email;
- rollback when processing fails, amount-mismatch hold, and checkout expiry;
- the full admin fulfilment state machine, and the pinned print surviving a regeneration.

**E2E (Playwright, phone viewport) covers:**
- landing → upload → refresh keeps progress → character → generation → result;
- a stranger gets a 404 on the artwork;
- out-of-area address rejected → mock checkout → webhook-confirmed "Thank you";
- admin login (wrong, then right) → print-master download → approve → printing → ready → out for delivery → delivered;
- a blurry photo rejected;
- admin API returns 403 without a session.

---

## 7. Deliberate deviations from the spec

| Spec | Built | Why |
|---|---|---|
| `carts`, `cart_items` | Not built; one artwork → one order item | V1 sells one item per order, and a cart is extra failure surface. Add it with the second product. |
| 4:5 character aspect | 2:3 generation + A3 with a cream border | A3 is 1:√2. 4:5 would crop ears and crowns or leave uneven bars. |
| "Customer details → address" own form *and* Stripe | Own form only (Stripe gets the email) | Needed to block out-of-area postal codes **before** payment. |
| `MockPaymentProvider` | `/dev/checkout` + `/api/dev/mock-payment` feeding the real webhook handler | Tests exercise the same idempotent code path as Stripe. |
| No marketing email | Plus an optional "email me my portrait" link (transactional) | Covers the manual-review case and lets people come back on another device. |
| Extra tables | `delivery_methods`, `order_events`, `rate_limits` | Configurable delivery fees and costs, an audit timeline, and Redis-free rate limits. |

---

## 8. What's left for you

Things only you can do:
- **API keys** for Supabase, fal, Anthropic, Stripe and Resend (plus optional PostHog, Sentry, Turnstile and Trigger.dev), and a domain.
- **Legal pages:** `/terms` and `/privacy` are clearly marked drafts. Fill in your processors, and get them reviewed. A cookie banner is needed before you add any non-essential tracking (PostHog runs cookieless by default).
- **Real example images:** put your best before/after pairs in `/public/examples` and list them in `src/config/site.ts`. Add sample portraits per character by setting `characters.card_image`. Until then, the landing page shows placeholder emblems. Your best real results are the most important conversion asset you have.
- **Calibration:** run 20+ real pet photos through each character, look at the stored evaluations, and tune the prompts (as new recipe versions) and the evaluator threshold before spending on ads.
- **Print tests:** print several masters on your actual paper and printer before launch.
- **Brand name:** set it in `src/config/site.ts`.
