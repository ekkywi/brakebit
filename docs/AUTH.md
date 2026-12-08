# Brakebit auth, credits & payments (planning)

English-first. Read with [`ROADMAP.md`](./ROADMAP.md) and [`STRUCTURE.md`](./STRUCTURE.md).

This file is the **handoff** so another machine or agent session knows what was decided, what is already shipped, and what to build next for login / credits / crypto top-up.

Update the status table here whenever a phase ships.

---

## Product decisions (agreed)

- Pay-per-check preferred over subscription for now.
- **1 live check = 1 credit.** Cache hit within `CHECK_CACHE_TTL_MS` (default 5 minutes) is **free** (no spend, no RPC, no insert).
- **Force refresh** (bypass cache for a mint still inside the TTL): **1 credit**, same as a normal live check. Not a premium price. **Signed-in users only.** Guests cannot request force refresh (API rejects; no guest-quota consume). After TTL expires, a normal request is already live again without a special flag.
- Token search + recently-reviewed table remain free.
- Prefer **full crypto top-up** for user privacy; **USDC on Solana** first.
- Primary identity for MVP: **wallet sign-in** (Sign-In with Solana style). Email/password is **not** required.
- Email magic-link / OAuth may come later as optional recovery; not blocking Phase A–C.
- Brakebit does **not** custody user keys, does not swap/trade, and is not a wallet app. Credits are an **off-chain ledger** after a verified on-chain payment.
- **No separate `welcome_grant` type.** Welcome is just one **campaign** with trigger `first_login`. All free credits are `promo_grant` entries identified by `campaignId`.
- Promo credits **must expire**. The expiry duration is **dynamic** and managed by admins through campaigns (see "Credits model" below), not hard-coded.
- Purchased credits do not expire (unless product rules change later).
- A future **admin dashboard** will create and manage campaigns/events. It ships after the Phase B core and needs its own admin guard.

### Product decisions for session security (agreed 2 Dec 2026)

Session hardening for signed-in users. Complements Phase A (opaque hashed session + httpOnly cookie). **Not built yet.**

| Topic | Decision |
|---|---|
| Absolute TTL | **24 hours** from session creation (`SESSION_TTL_MS` = 86_400_000). Whichever limit hits first wins with idle. |
| Idle timeout | **30 minutes** without activity. Enforced on the **server** via `lastSeenAt` (not browser-only timers). |
| What counts as activity | Authenticated API requests that carry the session cookie (including `/auth/me`). Pure scroll / mousemove alone does **not** count. |
| Heartbeat (UX) | While the member app tab is focused, the web client may call `/auth/me` (or a tiny ping) about every **5 minutes** so reading a report does not idle-out. Throttle; do not ping on every scroll. |
| Expiry warning | About **2 minutes** before idle expiry, show a prompt to continue (one API call refreshes `lastSeenAt`). If a spend action gets `401` for a dead session, keep the mint/input and recover after re-login (same idea as resume-check). |
| Session metadata | On create (and not on every request): `userAgent`, salted `ipHash` (never store raw IP), `lastSeenAt`, optional **approx city + country** from a GeoIP lookup at session create only (nullable; show “Location unknown” when missing). Do not claim precise location. |
| Session list UI | Account area via **AccountMenu → Account** hub (`/dashboard/user`), not the sidebar. Sessions page: **`/dashboard/user/sessions`**. Future profile/settings live under `/dashboard/user/*` and get a row on the hub. |
| Revoke | Revoke **one** other session; **Sign out other devices** (all except current). Do **not** auto-revoke other sessions on every new login. Current logout still revokes only the current session. |
| Honesty | Reduces stolen-session window; does not remove phishing/malware risk. No “unhackable session” marketing. |

Defaults in API code are now 24h (`SESSION_TTL_MS`) and 30m idle (`SESSION_IDLE_TTL_MS`). GeoIP approx city/country is wired at session create (`approxLocation`; default provider `https://ipwho.is`, override with `GEOIP_BASE_URL`). Fail-open to null → UI “Location unknown”. Private/loopback client IPs are skipped; optional `GEOIP_DEV_IP` applies only when `NODE_ENV` is not `production` (local smoke test).

### Product decisions for Phase B (agreed)

| Topic | Decision |
|---|---|
| Guest (no login) | **1 free live check per day.** After that, show a prompt to sign in / register. Cache hits, search, and the recent table stay free and do not count. **No force refresh.** |
| Welcome campaign (seed) | **10 credits**, valid **7 days** from claim (`trigger = first_login`). Changeable later through the admin dashboard; existing lots keep their original expiry. |
| Balance UI | Two buckets: **Top-up credits** (purchased, no expiry) and **Promo credits** (all promo lots combined, show soonest expiry). Spend order is still soonest-expiring first, so promo is used before top-up. |
| Force refresh (P1 #7) | **1 credit** for signed-in users; skips cache; refund on system failure like other spends. Guests: capability denied (not available on public `/check`). Decided 2 Dec 2026. **API + member UI done** (body `fresh: true`; "Force live · 1 credit" on `/dashboard/check`). |
| Per-user check history | **Every run** (same mint may appear many times), newest first. Default **20** rows, max **50**. **Private to the signed-in user** (filter `CheckHistory.userId`). Global recently-reviewed stays on `/check` and `/dashboard/check`. Personal history: page **`/dashboard/user/history`**, linked from the **Account** hub (`/dashboard/user`). Decided 8 Dec 2026. **Done** (API `GET /checks/me/history` + UI). |
| Account hub | AccountMenu exposes a single **Account** link to **`/dashboard/user`** (`AccountHub`), which lists Your history, Sessions, and future account pages. Log out stays on the menu. Decided 8 Dec 2026. **Done.** |

#### Guest quota rules

- Identify guests by a **salted hash of the client IP** (never store the raw IP for this purpose). Store counts per `(ipHash, day)` in a small `GuestUsage` table; reset at 00:00 UTC.
- Only a **live (cache-miss) check** consumes the guest quota.
- Guests **must not** send a force-refresh / `fresh` flag. Reject before spend/quota with `401` and code `force_refresh_requires_sign_in`. Do not consume guest quota on that rejection. Verified by curl (2 Dec 2026).
- This is a soft limit: VPNs or shared IPs can bypass or collide. That is acceptable. The real gate is credits for signed-in users.
- When a guest is over quota, return `401` with code `guest_limit_reached` so the web app can show the sign-in prompt. Signed-in users with no credits get `402` with code `insufficient_credits`.
- Keep the existing per-IP throttler in place; it protects the API, while the daily quota is a product limit.
- Signed-in users do **not** also get the guest daily check; they use credits (welcome grant covers the first checks).

---

## Security posture (honest)

- No auth system is 100% guaranteed safe.
- Goal: make *our* side hard to exploit (one-time nonce, httpOnly sessions, server-side signature verify, idempotent payments).
- Residual risk always remains: phishing, malware on the user device, implementation bugs, XSS leading to session theft, vulnerable dependencies.
- Login must be **message signature only**. Never require token approve, unlimited allowance, or a transfer merely to sign in.
- Do not market “unhackable” or “fully anonymous guaranteed.”

### Phase A security checklist (must follow)

1. Auth message includes product name, fixed `AUTH_DOMAIN`, wallet address, nonce, issued-at, expiry.
2. Nonce stored server-side (hash), single use, short TTL (about 5–10 minutes).
3. Verify ed25519 signature on the server with a mature library; reject mutated messages / wrong domain / reused or expired nonce.
4. Session: opaque id, hashed at rest in DB; cookie `HttpOnly; Secure; SameSite=Lax` or `Strict`.
5. Do not treat “wallet connected in the browser” as logged in without a fresh verified signature.
6. Rate-limit nonce and verify endpoints; check `Origin` / CSRF posture on state-changing auth routes.
7. Never accept private keys or seed phrases.

---

## Current repo status

| Piece | Status |
|---|---|
| Anonymous checks + IP rate limit | Done (plus daily guest quota below) |
| Guest daily quota (1 free live check/day) | **Done** (Phase B Langkah 4; `GuestQuotaService`, atomic upsert, UTC day) |
| Credit gate on `POST /checks` (spend, 402, refund on system failure) | **Done** (Phase B Langkah 4; live check tested with guest flow, signed-in flow pending) |
| `GET /credits/me` (two buckets) | **Done** (Phase B Langkah 5) |
| Web dashboard `/dashboard` (overview, balance, guest modal, insufficient-credit link) | **Done** (Phase B Langkah 6; owner tested login redirect, logout, and guest limit to member confirm; signed-in check with credits not yet recorded; landing and check redesign not yet browser-tested) |
| `CheckHistory` persist + recent unique mints | Done |
| Check cache TTL (default 5m) | Done |
| Screener check UI (toolbar + table + report panel) | Done |
| `User` + `AuthNonce` + `Session` | Done (wallet-first; email optional) |
| Wallet login API (SIWS-style message) | **Done** (Phase A) |
| Web Sign in (Phantom message sign) + session cookie | **Done** (Phase A) |
| `SessionAuthGuard` (for later protected routes) | **Done** (not gating checks yet) |
| `Campaign` + `CreditLot` + `CreditLedger` + `GuestUsage` tables + seed `welcome` | **Done** (Phase B Langkah 1) |
| `CreditsService`: claim campaign, atomic spend, 100% refund, balance | **Done** (Phase B Langkah 2) |
| Welcome claim on first successful wallet login | **Done** (Phase B Langkah 3; manual test pending) |
| Admin guard + campaign dashboard | **Not started** (Phase B2) |
| Crypto top-up (Solana USDC / Solana Pay) | **Not started** (Phase C) |
| Basic observability (request id + structured logs) | **Done** (2 Dec 2026; ROADMAP P1 #6) |
| Force-refresh bypass cache | **Done** (2 Dec 2026; ROADMAP P1 #7): API `fresh` + guest reject verified; member UI "Force live" on `/dashboard/check` with spend confirm. Owner confirmed in browser |
| Session security (TTL 24h, idle 30m, list, revoke, approx city) | **Done** (8 Dec 2026; ROADMAP P1 #8): schema, TTL/idle, list/revoke API + UI, `/auth/me` returns `idleExpiresAt` / `sessionExpiresAt`, `SessionIdleGuard` heartbeat ~5m + warn ~2m, GeoIP approx city/country at session create (`ipwho.is` default; fail-open; `GEOIP_DEV_IP` local-only) |
| Email + password as required path | Explicitly **out of scope** for MVP |

---

## Build order (do in sequence)

### Phase A — Wallet login — **done**

1. Prisma: `User.walletAddress`, `AuthNonce`, `Session` — **done**
2. API `auth` module: nonce / verify / logout / me + httpOnly cookie — **done**
3. Env: `AUTH_DOMAIN`, `SESSION_TTL_MS` (default 24h), `SESSION_IDLE_TTL_MS` (default 30m), `AUTH_NONCE_TTL_MS` — **done**
4. Web header: Phantom connect → sign message → verify → short address + logout — **done**
5. Origin check on mutating auth routes; tighter throttle on `/auth/*`; `SessionAuthGuard` exported — **done**

**Out of scope for Phase A (still):** spending credits, payment UI, email auth, gating checks behind balance.

**How to try:** install Phantom, open the site, click **Sign in**, approve the message. You land on `/dashboard`, and `/auth/me` succeeds with credentials. **Log out** clears the cookie.

### Phase B — Credits (campaigns, lots, ledger)

#### Credits model

Balance is **not** a single mutable number. Because promo credits expire, balance is the sum of non-expired **lots**, and every change is recorded in an append-only ledger.

| Table | Purpose |
|---|---|
| `Campaign` | Admin-managed promo definition (see fields below) |
| `CreditLot` | One row per grant or purchase: `userId`, `source` (`promo` / `purchase`), `campaignId?`, `amount`, `remaining`, `expiresAt?` (null = never) |
| `CreditLedger` | Append-only audit log: `userId`, `type`, `delta`, `lotId?`, `refId?` (check id / payment id), `reason`, `createdAt` |

Ledger `type` values (small on purpose): `promo_grant`, `purchase`, `spend`, `refund`, `admin_adjust`, `expire` (optional, written by a cleanup job for audit). Feature-specific cost lives in config (`credits.pricing.ts`, e.g. `live_check = 1`) and the feature name goes into `reason`, so variable-cost features later do not need new enum values.

`Campaign` fields:
- `key` (stable lookup key), `name`, `credits`, `isActive`
- claim window: `startsAt`, `endsAt`
- credit lifetime, **exactly one** of: relative (`expiresInDays` after claim) or fixed (`fixedExpiresAt` date) — enforced by a DB `CHECK` constraint
- `maxClaims` (total quota) + `claimCount`, optional promo `code`
- `trigger`: `first_login` (this is the welcome campaign), `code`, or `manual`

#### Rules

1. **Snapshot expiry at grant time.** When a user receives a campaign grant, compute `expiresAt` and store it on the `CreditLot`. Editing the campaign later must not change lots already granted. Reject claims whose computed `expiresAt` is already in the past.
2. **One claim per campaign per user:** unique constraint on `(userId, campaignId)` so repeated requests cannot double-claim.
3. **Welcome is a seeded campaign** (`trigger = first_login`), created by migration/seed. No admin UI is needed for Phase B.
4. **Spend order:** consume lots that expire soonest first; lots with no expiry (purchased) are consumed last. Variable-amount spends may span several lots in one all-or-nothing transaction.
5. **Spend only on live (cache-miss) checks** when a session user is present. Cache hit = no spend.
6. Spend and grant run in **one DB transaction with atomic row locking** (`UPDATE ... RETURNING` on `Campaign`, conditional `remaining >= take` on `CreditLot`) so double-submit or concurrent admin edits cannot double-spend, double-claim, or grant from a just-disabled campaign.
7. Never grant from a client-only claim; claim eligibility is decided on the server.
8. Set `CheckHistory.userId` when a session user is present.
9. **100% refund on system-side failure:** when our system/provider fails an operation after credits were taken, refund 100% of the `spend` rows for that `refId` (idempotent). Abuse/exploits are handled separately via `admin_adjust`.

#### Phase B steps

1. Prisma: `Campaign`, `CreditLot`, `CreditLedger` + migration; seed the welcome campaign. — **done**
2. Service: grant (campaign claim), spend (transaction + lot ordering), refund, balance query (non-expired lots). — **done** (`apps/api/src/modules/credits/`)
3. Hook `first_login` campaign into successful wallet verify (idempotent). — **done** (`claimWelcome` in `auth.controller.ts`)
4. Prisma: `GuestUsage` (`ipHash`, `day`, `count`, unique on `ipHash + day`) — **done**; env `GUEST_IP_SALT` and `GUEST_DAILY_FREE_CHECKS` — **done**; gate on `POST /checks` — **done** (guest path tested; signed-in path pending).
5. Gate `POST /checks` (cache hit is always free):
   - Guest: consume daily quota, else `401 guest_limit_reached`.
   - Signed in: spend 1 credit, else `402 insufficient_credits`.
6. `GET /credits/me` behind `SessionAuthGuard`: `{ topup: { balance }, promo: { balance, soonestExpiresAt } }`. — **done** (Langkah 5)
7. Web (Langkah 6) — **done**; main flow tested manually by the owner:
   - Guests and signed-in users use **separate pages** because their access differs. Guests use `/check` (public, marketing chrome, one free live check per day). Signed-in users use `/dashboard/check` (app shell, 1 credit per live check). Both share `TokenCheckForm`; the access rules live in `GuestCheck` and `MemberCheck`.
   - The marketing header (`(site)` group) shows only a Sign in button for guests. It shows no Dashboard link, wallet, or Log out.
   - **Redirects happen on the server** (`apps/web/src/middleware.ts`), before any HTML is sent. A visitor with the session cookie who opens `/` or `/check` goes to `/dashboard` or `/dashboard/check` (query string kept). A visitor without it who opens `/dashboard` goes to `/`. The middleware checks only that the cookie exists. The API stays the authority.
   - **Stale cookies:** `GET /auth/me` clears the cookie when the session is invalid. If the dashboard still finds no session, it sends the visitor to `/?signedout=1`, which the middleware ignores. That breaks the loop with a stale cookie.
   - `RedirectIfSignedIn` (client) covers only the case where the user signs in while already on a public page. Routes are defined once in `features/auth/routes.ts` and shared by both.
   - Session cookie: `httpOnly`, `sameSite=lax`, `secure` in production, `Domain` from `SESSION_COOKIE_DOMAIN` (empty locally, `.brakebit.com` in production). Set and clear use the same options (`session-cookie.ts`).
   - Other public pages stay visible to everyone.
   - Sign-in from the marketing header lands on `/dashboard`.
   - `/dashboard` has no sign-in page of its own. Without a session (logout, expiry, or a guest opening the URL) `DashboardShell` redirects to `/`.
   - `/dashboard` is the user app, with its own sidebar and header and no marketing chrome. The header has an account icon. Opening it shows the wallet and the two buckets (top-up with no expiry, promo with soonest expiry), fetched from `/credits/me` only while the menu is open. It also has Log out.
   - `/dashboard` (Overview) shows the same buckets in larger cards and explains how credits are used. Future features get their own `/dashboard/<feature>` route and a line in `nav.ts`.
   - On small screens the sidebar opens in a drawer from the header.
   - `guest_limit_reached` opens a modal with **Sign in with Phantom**. After sign-in the mint is saved in `sessionStorage` (10 minute limit, read once), and the user is redirected to `/dashboard/check`, with the mint prefilled. A confirmation dialog asks "Continue your check?" and shows the cost and balance. The check does **not** run until the user confirms, because it spends a credit.
   - `insufficient_credits` shows an error on `/dashboard/check` with a link to `/dashboard`. Real top-up arrives in Phase C.
   - Web API calls send cookies (`credentials: "include"`) through one helper, `shared/api/client.ts`.
   - `/admin` is reserved for Phase B2. It has no page yet.

### Phase B2 — Admin campaign dashboard (after Phase B core)

> **Ditunda (26 Nov 2026, keputusan pemilik):** fase B2 dan C ditunda. Pekerjaan berikutnya adalah perbaikan UI. Mulai lagi hanya jika pemilik memintanya.

1. Admin role enforced **server-side** (e.g. wallet allowlist in env or `User.role`), with a guard separate from normal login.
2. Admin API + UI to create, edit, and deactivate campaigns (credits, claim window, expiry rule, quota, code).
3. Every admin action is audit-logged (who, when, what changed).
4. Admins cannot change a user's balance directly without a ledger entry (`admin_adjust`) and a stored reason.
5. Editing a campaign never rewrites lots already granted (see rule 1 above).

### Phase C — Crypto top-up

> **Ditunda (26 Nov 2026, keputusan pemilik):** lihat catatan di Phase B2.

1. `Payment` / `CryptoPaymentIntent`: pack size, amount, destination or Solana Pay reference, expiry, status.
2. Asset: **USDC on Solana** first (SOL quotes optional later; short-lived quote if used).
3. Watcher or webhook: required confirmations → idempotent ledger credit keyed by unique `txid`.
4. Never grant credits from a client-only “I paid” claim.
5. Pack SKUs example: 10 / 50 / 100 checks.

### Phase D — Hardening

- **Deployment (planned):** web on Vercel at `https://brakebit.com`, API on Render at `https://api.brakebit.com`. Required settings: `CORS_ORIGIN=https://brakebit.com`, `AUTH_DOMAIN=brakebit.com`, `SESSION_COOKIE_DOMAIN=.brakebit.com`, `TRUST_PROXY_HOPS=1` on the API, and `NEXT_PUBLIC_API_URL=https://api.brakebit.com` on the web. Vercel preview URLs are a different site, so they cannot use the cookie against the production API. Test previews separately. Verify that guest quota counts different IPs before launch.
- Force-refresh (P1 #7): API + `/dashboard/check` control shipped.
- **Session security (P1 #8):** API + sessions UI + idle heartbeat/warning + GeoIP approx city/country at session create shipped.
- Optional email link for recovery (still no required password).
- Observability: auth failures, payment anomalies, spend errors.
- External security review before strong security claims in marketing.

---

## API sketch (Phase A)

| Method | Path | Notes |
|---|---|---|
| `POST` | `/auth/solana/nonce` | Creates one-time nonce; rate limited |
| `POST` | `/auth/solana/verify` | Verifies signature; sets httpOnly session cookie |
| `POST` | `/auth/logout` | Revokes **current** session |
| `GET` | `/auth/me` | `{ user: { id, walletAddress }, idleExpiresAt, sessionExpiresAt }` or 401; refreshes `lastSeenAt`; enforces absolute + idle expiry (revokes on idle) |
| `GET` | `/auth/sessions` | List non-revoked, non-expired, non-idle sessions; marks `current` |
| `DELETE` | `/auth/sessions/:id` | Revoke one other session (`CANNOT_REVOKE_CURRENT` if self) |
| `POST` | `/auth/sessions/revoke-others` | Revoke all except current; returns `{ revoked }` |

### Checks (related)

| Method | Path | Notes |
|---|---|---|
| `GET` | `/checks/recent` | Global unique mints (latest per address); public |
| `GET` | `/checks/me/history` | Signed-in only; this user’s runs (every insert), newest first; `{ results }`; `limit` default 20, max 50 |

Reject verify when: wrong domain in message, reused nonce, expired nonce, bad signature, address mismatch.

---

## Explicit non-goals (near term)

- Email + password as the required login path
- “Connected wallet” without signature = authenticated
- Storing seeds / asking for private keys
- Custodial balances or in-app swap
- A separate `welcome_grant` ledger type (welcome is a campaign)
- Hard-coded promo expiry durations in code (durations live on campaigns)
- Subscription billing as the default (see ROADMAP P2)
- Multi-chain payments before Solana USDC top-up works
- KYC flows in MVP (business compliance may still apply to the operator; do not invent end-user KYC UI unless required later)

---

## Handoff checklist for the next agent / machine

1. Read [`AUTH.md`](./AUTH.md) (this file), [`ROADMAP.md`](./ROADMAP.md), [`STRUCTURE.md`](./STRUCTURE.md), [`DESIGN.md`](./DESIGN.md) for any UI.
2. Phase A–B core, P1 #5–#8 (including GeoIP), P0 #2 signal depth, per-user check history, and OG image are done in code. Phase B2 and Phase C remain postponed until the owner asks. **Next options:** Phase D deploy. Track status in [`continue-prompt.md`](./continue-prompt.md).
3. Do not invent trading, custody, or multi-chain payment stubs.
4. After shipping a phase: update the status table above and the matching ROADMAP rows.
5. Security: follow the Phase A checklist; do not weaken nonce/session rules for convenience.
6. Moving to another machine: commit and push first (`git add -A`, then `git push`). On the new machine run `git pull`, `pnpm install`, copy `.env` files by hand (they are not in git, and their values never go in `docs/`), then `pnpm dev`. Do not copy `apps/web/.next`; delete it if a build fails with odd errors.
