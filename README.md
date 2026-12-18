# Vértice Barbearia

A full web system for a barbershop: public site with real-time online booking, admin panel, barber area, customer area, payment tracking and a PostgreSQL database with Row Level Security.

Live at https://vertice-barbershop.vercel.app

![Public home of the Vértice Barbearia site](docs/images/home.jpg)

> **Demo environment:** everything created by the seed (brand, address, barbers, images, customers, appointments, payments and reviews) is fake data. Rows are marked with `is_demo = true` and the UI shows a demo notice while `settings.demo_mode` is on. No real customer data is used.

---

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Stack and architecture](#stack-and-architecture)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Database](#database)
- [Multi-establishment structure](#multi-establishment-structure)
- [Demo credentials](#demo-credentials)
- [Security](#security)
- [Revenue rule](#revenue-rule)
- [Tests](#tests)
- [Scripts](#scripts)
- [Production deployment (Supabase / managed PostgreSQL)](#production-deployment-supabase--managed-postgresql)
- [Hosted demo (Vercel + Neon, free tier)](#hosted-demo-vercel--neon-free-tier)
- [Backup and recovery](#backup-and-recovery)
- [LGPD and data minimization](#lgpd-and-data-minimization)

---

## Features

### Public site
- **Home**: hero with photo, booking CTA, services, about section, gallery, team, reviews, address/map, opening hours, floating WhatsApp button and a full footer with social links.
- **Services**: full list with name, description, price, duration and optional photo. Everything is edited from the admin panel.
- **Online booking in 4 steps**: service → barber → date and free times in real time → contact info → confirmation with code, summary and cancel/reschedule rules.
  - No double booking per barber: exclusion constraint in the database plus validation inside a transactional function.
  - Takes into account service duration, shop hours, barber schedule, breaks, days off, vacation, blocks, minimum lead time, advance booking limit and past times.
  - Availability is recalculated on every booking, cancel, reschedule or block.
- **My booking**: lookup by code + email/phone, with cancel and reschedule following the configured rules.
- **Barber public profile** (`/barbeiros/[slug]`): photo, name, bio, specialties, experience, offered services with original and promo price, average rating, work gallery and a booking button already tied to that barber.
- **Confirmation page** (`/agendamento/[code]`), **Privacy Policy** (`/privacidade`) and friendly error pages.

### Customer area (`/minha-conta`)
- **Sign up and login**: register at `/cadastro` (full name, phone, email, password), login at `/entrar`, password recovery at `/esqueci-senha` (single-use link, valid for 30 minutes, used at `/redefinir-senha`) and logout.
- **Dashboard**: greeting with the customer's name, next appointment, history, points balance, loyalty tier, available rewards, reviews written and a shortcut to book again.
- **My appointments**: upcoming, completed and cancelled, with reschedule and cancel subject to shop rules. Customers only see and change their own bookings.
- **My loyalty**: current balance, total earned, total redeemed, points about to expire, statement (earn, redeem, reversal, adjustment), reward catalog with availability, redemption validated on the server and a list of redemptions (code, expiry and status).
- **My reviews**: rate completed appointments (1-5 stars for the visit and for the barber, optional comment) and report reviews for moderation.
- **My profile**: edit name, email and phone, change password (current password required) and communication preferences (email, WhatsApp, promotions and whether the name appears on public reviews). Customers can't edit admin fields or anyone else's data.

### Loyalty program
- **Earning**: 1 point per R$ 1.00 actually paid (configurable by the admin), always on the paid amount after discounts, and only once the payment is confirmed. Cancellations, no-shows and unpaid visits earn nothing.
- **Reversal**: refunding a payment removes exactly the points that were credited. The balance never goes negative.
- **Idempotency**: earn, reversal, expiry and redemption use unique keys in the database, so replaying the same operation never duplicates points or debits.
- **Expiry**: earned points expire after N days (configurable). The statement shows the points closest to expiring.
- **Rewards**: fixed BRL discount, percentage discount, free service (haircut, beard or any other) and special services. Each reward has a name, description, optional image, point cost, validity period, availability and rules. Redemption checks balance, validity and availability, then returns a unique code. The admin marks it as used or cancels it (points go back).
- **Tiers**: Bronze, Silver and Gold, calculated from the confirmed paid total, with configurable thresholds and benefits and a progress bar to the next tier.

### Reviews
- Only the customer of a **completed** appointment can review, and only once per appointment.
- Overall rating (1-5), barber rating (1-5) and optional comment are stored in `appointment_reviews` through a transactional function. Ratings and comment are **immutable**; a database trigger blocks changes even from an admin.
- **Public**: shop average, total reviews, per-barber averages and verified comments on the home page, with a short name that follows the customer's privacy preference (`Cliente Vértice` when the name should be hidden).
- **Moderation**: the admin sees all reviews (filters by period, barber, rating and reported), hides or restores comments with a reason, replies publicly and handles reports with a history. Moderation only changes visibility, never ratings, so averages stay the same.

### Barber area (`/barber`)
- **Own login**: individual account linked to the barber record. The admin creates it, enables/disables it and resets the password. Disabling the barber revokes sessions and blocks login. Password recovery uses the same flow as customers.
- **Dashboard**: greeting, today's appointments, upcoming customers, completed visits, revenue and commissions, average rating and weekly/monthly summary.
- **My schedule** (`/barber/agenda`): day/week/month view with customer name, service, time, duration and notes. Complete a visit, mark a no-show or cancel with a reason. Barbers only see and change their own appointments and can't delete payment records.
- **Availability** (`/barber/disponibilidade`): view of working hours and requests for a day off, vacation or a one-off block. Anything that affects operations starts as pending and only takes effect after admin approval. Barbers can follow the status and cancel pending requests.
- **My performance** (`/barber/desempenho`): visits, revenue, commissions (individual rate or shop default, calculated on the backend), average ticket, average rating, monthly trend, most performed services, commission history and reviews received.
- **My profile** (`/barber/perfil`): professional data, photo, services, hours and password change.

#### Barber self-management
A module inside the barber area to manage their own presentation, services, prices, promotions and images. Each barber gets individual permissions from the admin, and every change is logged.
- **My Services** (`/barber/servicos`): the barber sees the services they offer, creates new ones (name, description, price, duration, category, photo if allowed by the admin), edits their own services and changes price, duration, description and photo, pauses a service temporarily and chooses which ones show on the public profile. They can also link services that already exist in the catalog. Every change shows up right away on the public site and in booking.
- **Prices and Discounts** (`/barber/promocoes`): edit the base price, create a percentage discount, fixed discount or promo price, set start and end dates/times and turn a promotion on or off. The system calculates the final price (for example, a R$ 40.00 haircut with 20% off becomes R$ 32.00) and rejects negative values, percentages outside 1-100, discounts larger than the price, end dates in the past, end before start and promotions that conflict with the current base price. The price agreed at booking is kept in the database (snapshot in `appointments.price_cents` and `duration_min`) even if the price changes later. Barbers can't change recorded payments or the value of confirmed appointments.
- **My Gallery** (`/barber/galeria`): upload photos (JPG/PNG/WebP up to 5 MB, binary signature check, 24 photos per barber max), edit description, category, featured flag and visibility, replace the image, pick the profile picture and delete their own photos. Photos from other barbers return 404 and are blocked by RLS.
- **My Public Profile** (`/barber/perfil`): photo, professional name (subject to the admin lock `name_locked` → 422 `NAME_LOCKED`), bio, specialties, experience, allowed social links (Instagram, Facebook, TikTok, website) and a live preview of the profile.
- **Availability** (`/barber/disponibilidade`): view the weekly schedule and send requests to change hours, take a day off or block specific times, with a reason. The server rejects requests that conflict with existing appointments (409 `SCHEDULE_CONFLICT` with the list of conflicts). Admin approval rechecks conflicts before applying. Barbers can cancel their own pending requests.
- **Change History** (`/barber/historico`): entries with old and new values, old/new price, old/new discount (structured), description, photo, profile, permissions and schedule changes, plus date/time and who made the change. Filter by category. The admin can view any barber's history.
- **Admin permission control**: the admin toggles each permission per barber: change prices, create discounts, edit services, add photos, edit public profile, manage gallery and manage availability (`PATCH /api/admin/barbers/[id]/permissions`). Every sensitive action is checked on the server (403 `PERMISSION_DENIED`) and backed by database triggers. Barbers never reach global settings, shop-wide financial data, commissions, other users' permissions or other barbers' data.

### Admin panel (`/admin`)
- **Overview**: today's and this month's revenue (recorded payments only), appointment counts by status, upcoming visits, top services, per-barber performance and charts (Recharts).
- **Appointments**: interactive calendar (month, week and day) built on react-big-calendar, manual creation, editing, rescheduling, status changes (confirmed, in progress, completed, cancelled, no-show) and filters by barber, service and status plus text search.
- **Customers**: CRUD, contact info (email/phone), visit history, last visit, total spent, points, loyalty tier, frequency and internal notes.
- **Services**: CRUD with price, duration, photo, sort order and active toggle.
- **Team (barbers)**: CRUD with photo, description, specialties, Instagram, linked services, weekly schedule per day (hours and break), blocks/days off/vacation, creating/enabling/disabling barber panel access, password reset, individual commission, schedule, day-off requests, individual revenue, commissions and reviews.
- **Loyalty** (`/admin/fidelidade`): program rules (enabled, points per real, point expiry), reward CRUD, tier thresholds and benefits, balances and movement history per customer, point adjustments with a reason (written to the audit log) and redemption handling (mark as used or cancel and refund points).
- **Reviews** (`/admin/avaliacoes`): full list with filters by period, barber, rating and reported; overall and per-barber averages; moderation (hide/restore with a reason), public replies and report history (resolve or dismiss with a note).
- **Day-off requests** (`/admin/solicitacoes`): approve or reject (with a reason) barber requests. Approving a day off or vacation creates the schedule block and reports the appointments inside that period. This page also lists schedule change requests from the self-management module, and approval rechecks conflicts.
- **Barber permissions and history**: in each barber's record the admin controls the seven self-management permissions and views the change history (prices, discounts, services, photos, profile, schedule and permissions), with a category filter.
- **Finance**: record payments (Pix, cash, credit card, debit card, other), refunds, confirmed revenue by period and by payment method, revenue per barber, list of amounts to be received and transaction history.
- **Gallery**, **Testimonials** (moderation/approval and featured) and **Settings** (name, logo, address, contact, WhatsApp, social links, description, cover image, three brand colors, individual page switches, opening hours, cancel/reschedule rules, lead time, slot interval, auto-confirm, demo mode and timezone).
- Image uploads check the binary signature (JPG/PNG/WEBP). Files go to Supabase Storage when configured, otherwise to local `public/uploads`.

---

## Screenshots

Captured from the hosted demo, so the numbers and photos are the seeded ones.

| | |
| --- | --- |
| ![Services page: duration, original price and promo price for each service](docs/images/services.jpg) | ![Booking step 1 of 4: choosing the service](docs/images/booking.jpg) |
| Services list and the first booking step. | The service cards carry the price the server will charge. |
| ![Booking step 3 of 4: 14 day picker with closed days disabled and free slots by period](docs/images/availability.jpg) | ![Admin dashboard with revenue cards and the 14 day chart](docs/images/admin.jpg) |
| Closed days are greyed out and the slots come from the availability function. | Revenue counts only payments actually registered, plus what is still to be received. |

---

## Stack and architecture

| Layer | Technology |
| --- | --- |
| Framework | Next.js 16 (App Router, Server Components, Route Handlers), React 19, TypeScript |
| Styling | Tailwind CSS v4 with custom tokens (ink, graphite, copper, bone, paper) |
| Data | PostgreSQL (tested on 17), `pg` driver, forced RLS and `SECURITY DEFINER` functions |
| Validation | Zod (client and server), React Hook Form |
| UI | lucide-react, sonner, recharts, react-big-calendar, date-fns + date-fns-tz |
| Auth | Own session store in the database, HttpOnly cookie, bcryptjs (cost 12) |

```
src/
  app/
    (site)/            public pages and customer account pages
    admin/             admin panel (role: admin)
    barber/            barber area (role: barber)
    api/               REST route handlers (auth, bookings, account, admin, barber, payments, uploads)
  components/
    site/              public site components
    admin/             admin panel components
    barber/            barber area components
    ui/                shared components (Button, Modal, ConfirmDialog...)
  lib/
    api.ts             response envelope, CSRF, error mapping, pagination
    auth.ts            sessions, password hashing, RBAC
    db.ts              pool and withContext (sets the RLS context per transaction)
    availability.ts    free slot calculation
    validation.ts      shared Zod schemas
    ...                audit log, rate limit, storage, formatting, links
db/migrations/001_initial.sql   base schema: tables, RLS, functions and grants
db/migrations/002_expansion.sql loyalty, reviews, barber login and password reset (tables, functions, RLS)
db/migrations/003_barber_management.sql barber self-management (offers, permissions, gallery, history, schedule)
db/migrations/004_barber_service_description_fix.sql fix for empty description in barber_create_service
db/migrations/005_revoke_sessions_on_password_change.sql session invalidation on password change
db/migrations/006_privilege_hardening.sql revokes public EXECUTE on helper and trigger functions
db/migrations/007_establishments.sql establishments table and establishment_id on catalog tables
scripts/               local database, migration, seed, tests
docs/estabelecimentos.md  multi-establishment groundwork notes (Portuguese)
```

Every API response uses the envelope `{ data }` on success and `{ error: { code, message, details? } }` on failure.

---

## Local setup

You need **Node.js 20+** (tested on Node 24) and **PostgreSQL 14+** (tested on 17). To use the local cluster through the scripts, set `PG_BIN` to the PostgreSQL `bin` folder (default: `C:\Users\Administrator\.tools\pgsql\bin`) and `PG_PORT` (default: `54329`).

1. Install dependencies:
   ```bash
   npm install
   ```
2. Create `.env.local` in the project root:
   ```env
   DATABASE_URL=postgresql://vertice_app:vertice_app_local_2026@localhost:54329/vertice
   DIRECT_DATABASE_URL=postgresql://postgres:vertice_local_dev@localhost:54329/vertice
   ```
   `DATABASE_URL` uses the runtime role `vertice_app`, which is subject to RLS. `DIRECT_DATABASE_URL` uses an admin role and is only used by migration and seed scripts.
3. Start the local database, apply migrations and load the demo data:
   ```bash
   npm run db:start
   npm run db:migrate
   npm run db:seed
   ```
   To start over (drops the `public` schema): `npm run db:reset`.
4. Start the dev server:
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

Production build:
```bash
npm run build
npm run start
```

---

## Environment variables

| Variable | Required | What it does |
| --- | --- | --- |
| `DATABASE_URL` | Yes | App database connection (runtime role with RLS, e.g. `vertice_app`). |
| `DIRECT_DATABASE_URL` | Scripts | Admin connection used only by `db:migrate`, `db:reset`/`db:seed` and test cleanup. |
| `APP_SECRET` | No | Reserved. Nothing reads it today: sessions use a random 32-byte token that is hashed with SHA-256 and stored in the database, so no app-wide secret is involved. |
| `DB_POOL_MAX` | No | Max connection pool size (default 10). |
| `SUPABASE_URL` | No | Supabase project URL for image uploads. |
| `SUPABASE_SERVICE_ROLE_KEY` | No | Supabase service key. Read on the server only. |
| `SUPABASE_STORAGE_BUCKET` | No | Public bucket for images. Without all three Supabase variables, uploads go to `public/uploads`. |
| `RESEND_API_KEY` | No | Resend API key for password reset emails. Without it (or without `MAIL_FROM`), the link is only written to the server log and never returned by the API. |
| `MAIL_FROM` | No | Verified Resend sender (e.g. `Vértice Barbearia <no-reply@yourdomain.com>`). |
| `APP_URL` | No | Public app URL used to build the password reset link (default: request origin). |
| `DEMO_CREDENTIALS` | No | Shows the demo logins on the sign-in page. Leave unset in a public site: the card hands out the administrator password. |
| `DEMO_PASSWORD` | No | Password for the demo accounts created by the seed (default `Vertice@2026`). Change it on any deployment you show to a client. |
| `EXPOSE_RESET_LINKS` | No | Dev/tests only. With `NODE_ENV !== 'production'` and `EXPOSE_RESET_LINKS=true`, the forgot-password API returns `resetUrl` for automated tests. Ignored in production. |
| `PG_BIN`, `PG_PORT` | No | Local PostgreSQL path and port used by the `db:*` scripts. |
| `TEST_BASE_URL` | No | Target URL for the integration tests (default `http://localhost:3000`). |

No sensitive variable reaches the frontend. Only `NEXT_PUBLIC_*` variables go into the bundle, and the project doesn't use any.

---

## Database

Migrations live in `db/migrations/` and are applied in order by `scripts/migrate.mjs`, tracked in the `schema_migrations` table:
- `001_initial.sql`: base structure (appointments, payments, barbers, customers, settings, RLS and booking functions).
- `002_expansion.sql`: loyalty, reviews, reports, barber availability requests and password reset.
- `003_barber_management.sql`: barber self-management. Per-barber offers in `barber_services` (price, duration, description, photo, visibility and promo), individual permissions, barber gallery, change history, schedule change requests and transactional functions to create/delete services and snapshot the price on booking.
- `004_barber_service_description_fix.sql`: fixes `barber_create_service` so an empty description is stored as `''` (the column is `NOT NULL`).
- `005_revoke_sessions_on_password_change.sql`: invalidates sessions when a password changes.
- `006_privilege_hardening.sql`: revokes `EXECUTE` from `public` on RLS helper and trigger functions, granting it back to `vertice_app` only.
- `007_establishments.sql`: creates `establishments`, moves profile/address/contact from `settings` into it, adds `establishment_id` to catalog tables and redefines `barber_create_service`. See [Multi-establishment structure](#multi-establishment-structure).

**Barber module (`003_barber_management.sql`)**
- New tables with RLS enabled and forced: `barber_permissions` (one row per barber; no row means all permissions are allowed), `barber_gallery` (photos with description, category, featured flag, visibility and profile photo), `barber_change_history` (insert/read only; the runtime role has no UPDATE/DELETE) and `schedule_change_requests` (`pending → approved/rejected/cancelled`).
- `barber_services` gets price (`price_cents`), duration (`duration_min`), its own description (`offer_description`), photo (`image_url`), `visible`, `active` and promotion fields (`promo_enabled`, `promo_type` `percent|fixed|price`, `promo_value`, `promo_starts_at`, `promo_ends_at`). Constraints reject negative values, percentages outside 1-100, fixed discounts or promo prices greater than or equal to the base price, and inconsistent or past dates.
- `barbers` gets `name_locked` and social link validation (Instagram, Facebook, TikTok, website). `services` gets `category` and `created_by_barber`.
- Pure calculation functions (`SECURITY INVOKER`): `barber_discount_price`, `barber_promo_active`, `barber_effective_price`, `barber_service_price`. Permission check: `barber_can`.
- `SECURITY DEFINER` functions: `barber_create_service`, `barber_delete_service` (`service_has_appointments` when appointments are linked) and an updated `create_public_booking` that requires an active, visible offer and stores the agreed price and duration snapshot.
- Guard triggers: `barbers_self_guard` (blocks name changes while `name_locked` is set and blocks admin fields from barbers), `barber_services_guard` (barbers can only touch their own links, promotions are validated and price changes are blocked without permission), `appointments_barber_guard` (barbers can't change values or payment data on appointments), `barber_gallery_guard` (photo ownership and the 24-photo limit), `schedule_change_requests_guard` (status flow and request ownership).

**Tables**: `users`, `clients`, `barbers`, `services`, `barber_services`, `business_hours`, `barber_schedules`, `schedule_blocks`, `appointments`, `payments`, `settings`, `reviews`, `gallery_items`, `sessions`, `audit_logs`, `rate_limits`, plus from the expansion: `password_reset_tokens`, `rewards`, `reward_redemptions`, `loyalty_transactions`, `appointment_reviews`, `review_reports`, `availability_requests`, plus from the establishments migration: `establishments`. The expansion also adds columns to existing tables: communication and privacy preferences on `users` (`pref_email_reminders`, `pref_whatsapp_reminders`, `pref_promotions`, `pref_public_reviews`), individual commission on `barbers` (`commission_percent`), and loyalty settings, tier thresholds/benefits and default commission on `settings`. The barber module adds `barber_permissions`, `barber_gallery`, `barber_change_history` and `schedule_change_requests`, plus the offer/promo columns on `barber_services` described above. Migration 007 adds `establishment_id` to `services`, `barbers`, `gallery_items`, `reviews`, `rewards`, `barber_gallery` and `business_hours`, and links `settings` to `establishments` (profile, address and contact columns moved to `establishments`).

**Expansion (`002_expansion.sql`)**
- Every new table has RLS enabled and forced.
- `loyalty_transactions`: immutable points ledger (`earn`, `redeem`, `reversal`, `expire`, `adjustment`) with unique idempotency keys, e.g. `earn:<payment_id>`, `reversal:<payment_id>`, `expire:<tx_id>`.
- `reward_redemptions`: snapshot of the reward (name, type, value, service, rules), unique code, expiry and status (`active`, `used`, `cancelled`, `expired`), with an idempotency key per customer.
- `appointment_reviews`: one per appointment (unique index on `appointment_id`), linked to customer, barber and service. Trigger `appointment_reviews_guard` blocks any change to ratings, comment or links (`review_immutable`).
- `review_reports`: review reports with status (`open`, `dismissed`, `upheld`), moderation history and a report count per review.
- `availability_requests`: barber requests for a day off, vacation or block with the flow `pending → approved/rejected/cancelled`. Approval creates a row in `schedule_blocks`.
- `password_reset_tokens`: only the SHA-256 hash of the token, 30-minute validity and single use (`used_at`).

**Expansion `SECURITY DEFINER` functions** (all with a fixed `search_path` and `EXECUTE` revoked from `public`): `loyalty_expire_points`, `loyalty_earn_for_payment`, `loyalty_reverse_for_payment`, `loyalty_adjust`, `loyalty_redeem_reward`, `loyalty_cancel_redemption`, `loyalty_client_spent`, `auth_password_reset_create`, `auth_password_reset_consume`, `create_appointment_review`, `report_review`, `public_shop_rating`, `public_barber_ratings`, `public_review_comments`.

**Integrity and performance**
- Foreign keys with explicit rules: `ON DELETE RESTRICT` for appointments/payments, `CASCADE` for barber links and schedules, `SET NULL` for audit/user references.
- Partial unique indexes for customer email and phone, and a unique booking code.
- `appointments_no_overlap`: exclusion constraint (`EXCLUDE USING gist`) stops active appointments from overlapping for the same barber.
- Trigger `appointments_prepare` computes `ends_at` and validates the range.
- Indexes for queries by period, barber, customer, status and payments.

**Row Level Security**
- RLS is enabled and **forced** (`FORCE ROW LEVEL SECURITY`) on every table.
- Context is set per transaction in `withContext` (`set_config('app.user_id', ...)` and `set_config('app.user_role', ...)`), always from the session verified on the server.
- Visitors can read only the public catalog: active services and barbers, hours, weekly schedules, active gallery, approved reviews and settings.
- Customers can read only their own user, customer record and appointments.
- Barbers can read only their own appointments, the customers they served, payments for their own appointments, their schedule and blocks.
- Admins have full access. `audit_logs` is read/insert only, no delete.
- `sessions` and `rate_limits` aren't reachable by the runtime role. They're only accessed through restricted `SECURITY DEFINER` functions.

**Base `SECURITY DEFINER` functions** (fixed `search_path`, `EXECUTE` revoked from `public`): `auth_find_user`, `auth_register_client`, `auth_session_create/lookup/touch/delete`, `rate_limit_hit`, `get_busy_intervals`, `create_public_booking`, `lookup_booking`, `cancel_public_booking`, `reschedule_public_booking`, `is_within_schedule`.

**Function privileges (migration `006_privilege_hardening.sql`)**. PostgreSQL grants `EXECUTE` on new functions to `public` by default, so the helper functions (`app_role`, `app_user_id`, `app_user_role`, `app_barber_id`, `app_client_id`, `normalize_digits`) and the trigger functions (`set_updated_at`, `appointments_prepare`, `appointments_barber_guard`, `appointment_reviews_guard`, `barbers_self_guard`, `barber_services_guard`, `barber_gallery_guard`, `schedule_change_requests_guard`) were left callable by any role until this migration. They are now revoked from `public` and granted to the runtime role only. Some of them are `SECURITY DEFINER`, and a trigger does not need the role that runs the statement to hold `EXECUTE` on the function, so normal writes are unaffected: the goal is that no other role in the database can call a definer function directly.

---

## Multi-establishment structure

The platform is prepared to host more than one barbershop inside the same application, repository and codebase. This is groundwork for a future step only: no individual establishment pages are published yet, and the Vértice site works as before.

- Migration `007_establishments.sql` creates the `establishments` table with slug, trade name, tagline, description, logo, cover image, three brand colors (`#rrggbb`), address fields, contact links, `public_page_enabled` and one presentation flag per section (`show_about`, `show_services`, `show_gallery`, `show_team`, `show_reviews`, `show_contact`). RLS is enabled and forced: visitors read active rows, only admins write, and the runtime role has `select` and `update`.
- The current Vértice data was copied into the default row `slug = 'vertice'`. Services, barbers, gallery items, reviews, rewards, barber gallery photos and business hours carry an `establishment_id` foreign key and are read filtered by it. `business_hours` uses `(establishment_id, weekday)` as primary key.
- `settings` keeps the operational rules (booking rules, hours, loyalty tiers, default commission) and links 1:1 to the establishment through `establishment_id`. Profile, address and contact columns moved to `establishments`.
- `src/lib/establishment.ts` resolves an establishment by slug or the default one. `getSiteData(establishmentSlug?)` and `getBookingData(establishmentSlug?)` accept an optional slug; without it they resolve the default establishment, so current pages behave the same. No public route passes a slug yet.
- `src/lib/theme.ts` turns the stored colors into inline CSS variables (`--color-copper`, `--color-copper-soft`, `--color-copper-deep`) applied by the public site layout. The seeded colors match the current palette, so the look does not change.
- The admin settings page has a new section "Aparência e página do estabelecimento" to edit description, cover image, the three colors, the public page switch and the section switches. Values are validated on the server and stored in the database; the UI states that the individual page is not live yet.
- Insert routes for services, barbers, gallery, reviews, rewards and barber gallery fill `establishment_id` from the current establishment.

Still open for the next stage: the public route by slug, the reusable page composition that reads `public_page_enabled` and the section flags, the transactional tables that are still global (appointments, clients, payments, loyalty, appointment reviews, blocks and related RPCs), admin CRUD for establishments and multi-establishment RLS tests. The full notes are in `docs/estabelecimentos.md` (Portuguese).

---

## Demo credentials

Created by `npm run db:seed`. All accounts share the password `Vertice@2026`.

| Role | Email | Area |
| --- | --- | --- |
| Admin | `admin@vertice.demo` | `/admin` |
| Barber | `rafael@vertice.demo` | `/barber` |
| Customer | `cliente@vertice.demo` | `/minha-conta` |

> These accounts exist only in the demo environment. In production, don't run the seed, change the admin password, turn off `demo_mode` in settings and remove the `is_demo` rows.

---

## Security

- **Passwords**: bcrypt with cost 12. Never stored in plain text and never returned by the API.
- **Sessions**: random 256-bit token; only its SHA-256 hash is stored in `sessions`. The `vertice_session` cookie is `HttpOnly`, `SameSite=Lax`, `Secure` in production, valid for 7 days. Logout invalidates it, and sessions are rejected when the user is disabled. Changing your own password keeps the current session and deletes the others (`auth_revoke_other_sessions`), so an old device is signed out.
- **RBAC**: roles `admin`, `barber` and `client` are checked on every route (`requireAuth`) and enforced again in the database by RLS. `/admin/*`, `/barber/*` and `/minha-conta` are protected in the server layouts/pages. A barber only reaches their own area, a customer only their own data, and an admin doesn't use the barber area or vice versa.
- **Barber login**: individual account linked to the `barbers` record. Disabling the barber (or the user) revokes active sessions and blocks login. An admin password reset invalidates the old password. Changing your own password requires the current one.
- **Password recovery**: random 256-bit token stored only as a SHA-256 hash in `password_reset_tokens` (not reachable by the runtime role), valid for 30 minutes, single use. The response is always generic and never reveals whether the email exists, the link is never returned by the API in production, and in production the log only records that a link was generated (not the token or the address).
- **Idempotency and financial integrity**: earning, reversing, expiring and redeeming points go through transactional database functions with unique keys. The balance never goes negative. Review ratings and comments are immutable (trigger). A reward with linked redemptions can't be deleted.
- **Barber self-management**: each operation requires the matching permission (checked by `requirePermission` in the route and by the triggers `barber_services_guard`, `barbers_self_guard`, `barber_gallery_guard` and `schedule_change_requests_guard` in the database) and runs under the barber's own RLS context (`app_barber_id()`), so they only read and change their own services, photos, profile, permissions and requests. Final price, discounts and promo dates are recalculated and validated on the server and in the database. The professional name only changes when `name_locked` is cleared. Barbers can't change payments or appointment values (`appointments_barber_guard` keeps `price_cents` and `duration_min` as a snapshot taken at booking time). `barber_change_history` is insert/read only for the runtime role and records old value, new value and who made the change. Image uploads check the binary signature and the 5 MB limit, and barber uploads are restricted to the `barbeiros` storage folder.
- **CSRF**: every mutation (`POST/PUT/PATCH/DELETE`) requires the `X-Requested-With: vertice-web` header and a same-host `Origin`/`Referer`.
- **Rate limiting**: stored in the database per IP/email/user for login (by IP and by email), registration, forgot/reset password, booking, lookup, cancel, reschedule, availability, reward redemption, reviews, reports and day-off requests.
- **Validation**: all input is validated on the server with Zod before anything runs. The browser is never the source of truth. Prices, durations, statuses and links are always recalculated or checked on the server and in the database.
- **Control characters at the entry point**: request bodies and query strings are scanned before validation and rejected with `400 BAD_REQUEST` when they contain a control character other than tab, CR and LF. PostgreSQL refuses to store a NUL byte, so a payload like `a\u0000b@x.com` used to abort the transaction and answer `500` instead of a clean rejection.
- **One query per connection**: `withContext` serializes the queries issued on a pooled client. Several server reads are written as `Promise.all` over the same transaction, which only works today because `pg` keeps an internal queue that it removes in version 9. The queue in `src/lib/db.ts` makes that behaviour explicit and costs nothing, since a single connection was always going to run them one at a time.
- **SQL injection**: parameterized queries everywhere, no string concatenation with user input.
- **XSS**: React escapes output by default, there is no `dangerouslySetInnerHTML`, and image URLs are limited to relative paths or `http(s)`.
- **Database transport**: the pool is built from the parsed fields of `DATABASE_URL` instead of a raw connection string, because `pg` lets the URL win over the `ssl` option and `sslmode=require` switches certificate checking off. Any host that isn't localhost connects with `rejectUnauthorized: true`, so a managed database can't be reached over an unverified TLS session.
- **Response headers**: `next.config.ts` sends a Content-Security-Policy that keeps everything on the own origin (`default-src 'self'`, `connect-src 'self'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'self'`, only the Google Maps iframe and Supabase Storage images as exceptions), plus `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` with camera/microphone/geolocation disabled, and `poweredByHeader: false`. `next/image` only accepts `*.supabase.co` and localhost.
- **Audit**: relevant actions (login, registration, CRUDs, status changes, payments, refunds, settings) are written to `audit_logs`.
- **Errors**: friendly messages without stack traces. Details stay in the server log.
- **Database audit (2026-12-17)**. Checked on the hosted database: RLS enabled and forced on all tables, no `SECURITY DEFINER` function without a fixed `search_path`, no customer without its user, no appointment in the past still open, no payment on an appointment that isn't completed, no duplicate payment, no overlapping active appointment, no expired session row, no negative loyalty balance, no earned point without a paid appointment, no redemption without the matching debit, no duplicate email or phone, and free-text columns bounded by length checks. The only gap found was the function privileges described above, closed by migration `006`.
- **Live checks (2026-12-17)**. About 150 black-box probes against the hosted deployment: unauthenticated calls to admin, barber and account routes, reading and cancelling another customer's appointment, editing another professional's service, gallery and payments, forged `role`/`priceCents`/`barberId` fields in the payload, four parallel bookings for the same slot, booking lookup with the wrong contact, SQL-shaped strings in login, lookup, availability and customer search, stored XSS through the customer form, mutations without the CSRF header and with a foreign `Origin`/`Referer`, rate limits with a spoofed `X-Forwarded-For`, `/_next/image` pointed at external and link-local addresses, `/.env`, source maps and the reset link in the response body. No probe crossed a boundary: price and role are taken from the server, only one of the parallel bookings succeeds, the source map and the environment files are not served, and the demo password and customer data do not appear in public HTML or JS. One real defect did come out of the probes: a NUL byte in a login, registration or recovery email answered `500` instead of a validation error, which is what the entry guard above closes.

---

## Revenue rule

An appointment **never** counts as confirmed revenue just because it's `confirmed` or `completed`. Confirmed revenue only includes payments with `status = 'paid'` in `payments`. Refunds (`status = 'refunded'`) leave revenue and show on their own line. Payments can only be recorded for `completed` appointments, one per appointment (unique index).

---

## Tests

With the server running (`npm run dev` or `npm run start`) and the database seeded:

```bash
npm run test           # end-to-end integration over HTTP, base system (87 checks)
npm run test:rls       # database security via direct connection as vertice_app (198 checks)
npm run test:expansion # end-to-end integration of the expansion over HTTP (287 checks)
npm run test:barber    # end-to-end integration of the barber module over HTTP (214 checks)
npm run typecheck      # TypeScript
npm run build          # production build
```

**`npm run test`** (`scripts/test-integration.mjs`) hits the real APIs (cookies, CSRF, RBAC) and removes its QA records at the end using `DIRECT_DATABASE_URL`:
1. auth, registration, session, CSRF, login, role permissions;
2. admin creates a customer, a service and a barber (with login and schedule);
3. public booking: availability, creation, conflict, past time, outside business hours, multiple barbers, lookup by code, reschedule and cancel;
4. admin schedule: manual creation, reschedule and status transitions;
5. payments, refunds and revenue integrity;
6. barber panel: status transitions and isolation;
7. schedule blocks (day off/vacation);
8. logout.

**`npm run test:rls`** (`scripts/test-rls.mjs`) connects directly as `vertice_app` and checks forced RLS (27 tables), isolation for visitor/customer/barber/admin, disallowed writes, role escalation, the surface of `SECURITY DEFINER` functions (loyalty, reviews, reports, requests, password reset), effects and idempotency of business functions in rolled-back transactions, and admin moderation that doesn't alter ratings. It also covers the barber module isolation: permissions, gallery (public reads only visible photos of active barbers), read/insert-only history and schedule requests. It leaves nothing behind in the database.

**`npm run test:expansion`** (`scripts/test-expansion.mjs`) runs every expansion flow over HTTP and removes its QA data at the end (restoring the original settings):
1. customer registration, login, logout, CSRF, forgot/reset password (hashed token, single use, expiry), preferences and password change;
2. customer appointments: own list, isolation between customers, reschedule and cancel under shop rules;
3. loyalty: earn after payment, duplicate earn blocked, reversal and duplicate reversal blocked, idempotent redemption, insufficient balance, inactive/unavailable reward, use/cancel redemption with refund, admin adjustments, tiers and progression, program disabled;
4. reviews: creation, one per appointment, blocked for incomplete/cancelled/other customers' appointments, validations, public and per-barber averages, moderation without changing averages, replies, reports, database immutability and anonymization by preference;
5. barber area: individual login, isolation of schedule and data between barbers, status transitions, day off/vacation/blocks with approval/rejection and effect on availability, profile, password change, disabling/reactivating and admin reset, 12 cross-RBAC checks, commissions and performance calculated on the backend.

**`npm run test:barber`** (`scripts/test-barber-management.mjs`) runs the self-management module over HTTP and removes its QA data at the end (restoring profile, permissions, schedule, prices and user name):
1. RBAC: a barber can't reach admin routes or another barber's data;
2. My Services: creation, validations, editing, linking a catalog service, hide/disable/re-enable;
3. Prices and Discounts: percentage, fixed, promo price, scheduled promo, invalid promos and promos that don't fit the base price;
4. Agreed price preserved: booking stores the price and duration snapshot; a later price change doesn't touch the appointment or lookup by code; a service with appointments can't be deleted; a hidden service disappears from the site and from booking;
5. Gallery: upload, edit, replace, profile photo kept in sync with the profile, visibility on the public page, other barber's photos blocked, 24-photo limit and delete;
6. Public profile: editing, link validations, admin name lock/unlock, public page with active promo, booking button and 404 for unknown profiles;
7. Individual permissions: invalid payload, all locked (403 on every operation), each permission unlocked on its own;
8. Availability: conflict with an existing appointment (409 with details), cancel, reject with reason and admin approval with conflict recheck;
9. Change history: old/new price, structured discount, description, name, photos, profile, schedule and actor, plus admin view filtered by category;
10. Pages: barber area, admin panel and public site (`/`, `/servicos`, `/agendar`, `/barbeiros/[slug]`).

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Dev server on port 3000. |
| `npm run build` / `npm run start` | Production build and start. |
| `npm run typecheck` | TypeScript type check. |
| `npm run db:start` / `db:stop` / `db:status` | Manage the local PostgreSQL cluster (`.pgdata`, port 54329). |
| `npm run db:migrate` | Apply pending migrations in `db/migrations`. |
| `npm run db:seed` | Load demo data. **Warning:** truncates content tables first. Don't use it in production. |
| `npm run db:reset` | Recreate the `public` schema, migrate and seed. |
| `npm run test` | End-to-end integration test (base system). |
| `npm run test:rls` | Security test (RLS and functions) directly on the database. |
| `npm run test:expansion` | End-to-end integration test of the expansion (customer, loyalty, reviews, barber). |
| `npm run test:barber` | End-to-end integration test of the barber self-management module. |

---

## Production deployment (Supabase / managed PostgreSQL)

1. **Database**: create the project (Supabase or another managed PostgreSQL) and apply `db/migrations/001_initial.sql`, `002_expansion.sql`, `003_barber_management.sql` and `004_barber_service_description_fix.sql` using an admin connection (`DIRECT_DATABASE_URL`). On Supabase, the migrations create policies for the role `vertice_app`. Create that role with a strong password and `NOBYPASSRLS`, or point `DATABASE_URL` at a user without bypass privileges and adjust the `GRANT`s and policies to that role name.
2. **Connections**: use the pooler URL (port 6543 on Supabase) for `DATABASE_URL` and the direct connection for `DIRECT_DATABASE_URL`, migrations only.
3. **Environment**: set `DATABASE_URL` and `DIRECT_DATABASE_URL` only, plus a `DB_POOL_MAX` that fits the pooler. For password reset emails, configure `RESEND_API_KEY`, `MAIL_FROM` and `APP_URL` (without them the link is only written to the server log). Never commit `.env.local`.
4. **Storage**: set `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` and `SUPABASE_STORAGE_BUCKET` for persistent uploads, since local disk is ephemeral on serverless hosts.
5. **Initial data**: don't run `db:seed` in production. Create the real admin and settings through the panel or your own script and keep `demo_mode = false`.
6. **Build**: `npm run build` then `npm run start` (or any Next.js-compatible host). Always serve over HTTPS; the session cookie switches to `Secure` automatically.
7. **Check**: run `npm run test:rls` against the new database (only with demo data in a staging environment) and `npm run test` against the staging URL.

---

## Hosted demo (Vercel + Neon, free tier)

Live at **https://vertice-barbershop.vercel.app**. Both services are on their free plans.

- **Database**: Neon Postgres in `aws-sa-east-1` (São Paulo). The four migrations are applied with an owner connection, then the demo seed runs, so the hosted site is a demo environment with `demo_mode = true`.
- **Runtime role**: `vertice_app` connects through the Neon pooled host, which is the only role with RLS applied. The owner connection never reaches the app.
- **App**: Vercel project `vertice-barbershop`, built from `main` on every push. Function region is `gru1` so the app sits next to the database.
- **Production variables**: `DATABASE_URL` (app role, pooled host) and `APP_URL`. Nothing else is set, which also keeps `DEMO_CREDENTIALS` off, so the sign-in page doesn't hand out the demo passwords.
- **Known limits of this setup**: image uploads are unavailable because `public/uploads` is read-only on Vercel and no Supabase storage is configured, and password reset links only reach the server log because no mail provider is configured. Booking, the customer/barber/admin areas and the loyalty and review flows work against the live database.
- **Treat the hosted data as disposable**: the seed passwords are published above, so anyone can reach the demo admin and change the seeded records. Resetting is a `db:reset` plus `db:seed` away.

---

## Backup and recovery

- **Logical dump** (before every migration and daily):
  ```bash
  pg_dump "$DIRECT_DATABASE_URL" --format=custom --file=backup-vertice-$(date +%Y%m%d).dump
  ```
- **Restore**:
  ```bash
  pg_restore --clean --if-exists --no-owner --role=postgres --dbname="$DIRECT_DATABASE_URL" backup-vertice-YYYYMMDD.dump
  ```
- **PITR and automated backups**: on Supabase, enable daily backups and Point-in-Time Recovery on your plan. On self-hosted PostgreSQL, enable `archive_mode`/`archive_command` (WAL) and run `pg_basebackup` regularly.
- **Operations advice**: keep encrypted backups off the server, test a restore now and then on a separate database, and keep at least 7 daily and 4 weekly copies.
- After a restore, run `npm run db:migrate` to confirm the schema is at the expected version and `npm run test:rls` to validate the policies.

---

## LGPD and data minimization

- Only the data needed to serve the customer is collected: name, email, phone and optional notes. Customers without an account have no password.
- Financial data is limited to admins and the barber who did the appointment.
- Public availability and block endpoints expose only intervals (`kind`, `start_at`, `end_at`), never customer data.
- Booking lookup requires the code plus the contact used at booking, and responses mask contact details.
- Audit logs don't store passwords or tokens. Session and password reset tokens are stored only as hashes.
- Communication preferences (email, WhatsApp, promotions) and privacy (`pref_public_reviews`) live on the user record and are respected by the backend. Customers can hide their short name on public reviews, which then show "Cliente Vértice".
- Public reviews show only ratings, comment, service, barber and date, never email, phone or full name. Comments hidden by moderation are no longer exposed.
- Deleting a customer with history is blocked by integrity rules (`ON DELETE RESTRICT`). The recommended path is to anonymize or deactivate instead, so financial records stay intact.
- Privacy policy page at `/privacidade`.
