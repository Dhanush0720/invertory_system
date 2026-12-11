# Security Audit & Fixes: College Inventory

**Date:** 2026-12-07
**Scope:** `backend/` (Express + MongoDB), `frontend/` (React, Vercel), git history, deployment config.

This file is safe to commit: it names the leaked credentials only by type and location, never by value.

---

## 0. ACTION REQUIRED (only you can do these)

These cannot be fixed in code. Until they are done, the other fixes do not protect the database.

| # | What | Why | How |
|---|------|-----|-----|
| 1 | **Change the MongoDB Atlas password** | The full connection string (username + password) was committed to `backend/.env.render` in May 2026. The GitHub repo is **public**, so anyone can read it from history. Your current `backend/.env` **still uses that same password**, so it is live today. Anyone with it can read, change or delete all data. | Atlas → Database Access → edit the user → new password. Update `MONGODB_URI` in `backend/.env` and in the Render dashboard. Also check Atlas → Network Access: remove `0.0.0.0/0` if present and allow only Render's outbound IPs. |
| 2 | **Revoke 3 Google Gemini API keys** | Two keys were committed in `backend/.env.render` / `backend/.env.example`, and one was hard-coded in `backend/src/utils/agentService.js` (v1). Leaked keys can run up bills or exhaust your quota. | Google AI Studio / Cloud Console → API keys → delete all three, create a new one, and put it **only** in `.env` and the Render dashboard. |
| 3 | **Set a strong `JWT_SECRET` on Render** | The committed template used a well-known placeholder. If Render still uses it, anyone can forge an admin login token. (The server already refuses to start in production with a weak secret, so if it is running, check it anyway.) | `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`, then paste the result into Render → Environment → `JWT_SECRET`. Every user will need to log in again. |
| 4 | **Optional: remove secrets from git history** | Rotation (steps 1–2) is what actually protects you. Rewriting history only stops new people finding the dead values. It needs a **force-push** and every clone must re-clone. | `git filter-repo --path backend/.env.render --invert-paths` plus a `--replace-text` file for the key strings, then `git push --force`. Done only on your go-ahead. |

---

## 1. Secrets & environment

| ID | Severity | Finding | Fix applied |
|----|----------|---------|-------------|
| S1 | **Critical** | Real MongoDB credentials and 3 Gemini API keys in public git history (commits `ed49827`, `8fdee49`). Later "Remove sensitive data" commits only removed them from the *latest* version; history keeps them forever. | Cannot be fixed in code: see section 0. |
| S2 | High | `backend/.env.render` (committed) shipped the placeholder `JWT_SECRET=your_super_secret_key_change_this_in_production` and `JWT_EXPIRE=7d`. | Value blanked with instructions to generate one; lifetime reduced to `8h`; added `WA_APP_SECRET` / `WA_VERIFY_TOKEN` / `JOBS_API_KEY` slots. |
| S3 | High | Local `backend/.env` used the same placeholder JWT secret. | Replaced with a 96-character random secret (local only; it was never committed). Local sessions must log in again. |
| S4 | Medium | `.gitignore` only covered `.env`, so files like `.env.local`, `.env.production.local`, `*.pem`, `*.key` could be committed by accident. | Ignores `.env.*` and key files, keeping only the intended templates. |
| S5 | Medium | Production React build published source maps, which let anyone read the full original source in DevTools. | `GENERATE_SOURCEMAP=false` in `frontend/.env.production`. |
| S6 | Info | The `.env` files are gitignored and not in history. `backend/PyWhatKit_DB.txt` (phone numbers), `*.log` files, `version_*_backup/` folders are local-only and ignored. | No change. Keep the backup folders off any public host. |

## 2. Authentication & access control

| ID | Severity | Finding | Fix applied |
|----|----------|---------|-------------|
| A1 | High | `jwt.verify` didn't pin an algorithm, so the token header chose how it was checked. | Verify accepts **HS256 only**; tokens are signed with HS256 explicitly (`middleware/auth.js`, `routes/auth.js`). |
| A2 | High | If `JWT_EXPIRE` was unset, the token lifetime was undefined. | Defaults to `8h`. |
| A3 | High | Password reset/change did not end existing sessions: a stolen token kept working after the victim changed their password. | New `passwordChangedAt` on `User`. It is set on reset and on admin password change, and tokens issued earlier are rejected. |
| A4 | High | `/api/auth/me` returned the user's `resetPasswordToken` hash and expiry (so did `GET/PUT /api/users`). | These fields are now excluded everywhere. |
| A5 | Medium | Only `/login` was rate-limited. `/register`, `/forgot-password` and `/reset-password` could be hammered (account spam, reset-link flooding to the admin's WhatsApp, token guessing). | The auth limiter (10 per 15 min per IP) now covers all four. |
| A6 | Medium | Account enumeration: `forgot-password` gave a different reply for existing vs unknown emails, and `login` revealed "pending approval" *before* checking the password. Unknown emails also answered faster (no bcrypt). | Identical reply for forgot-password; password is checked before account status; a dummy bcrypt compare evens out response time. |
| A7 | Medium | Password-reset links (password-equivalent) were printed to server logs, which Render keeps. | Logged only outside production. |
| A8 | Low | Login trimmed and collapsed spaces in the password while registration hashed it raw, so passwords with spaces could never log in. | The password is compared exactly as typed. |
| A9 | Low | The reset token was 20 bytes and accepted any string format. | 32 bytes; the format is validated before the DB lookup. |
| A10 | Info | Role-based access: every route already has `protect` plus `authorize(...)` where it matters; admin pages are guarded in the React router *and* (more importantly) on the server. Verified live: staff → `/api/users` = 403, mess_staff → `/api/audit` = 403, staff → create mess item = 403. Passwords use bcrypt with cost 12 and a strong-password rule. | `authorize` now also fails safe if called without `protect`, and its 403 message no longer echoes the role. |

**About "hiding admin routes":** hiding a URL is not security. Anyone can read the JS bundle. What protects admin endpoints is the server-side `protect` + `authorize('admin')` check, which every admin route has and which I verified.

## 3. Input & API protection

| ID | Severity | Finding | Fix applied |
|----|----------|---------|-------------|
| I1 | High | **Mass assignment:** `POST /api/mess/items` saved `req.body` directly, and `POST /api/mess/served-logs` spread `...req.body`. A caller could set any field (stock quantity, threshold mode, `recordedBy`, timestamps). | Explicit field whitelists; quantity/threshold validated as non-negative numbers; vendor id validated. |
| I2 | High | **ReDoS / regex injection:** user text went straight into `$regex` / `new RegExp` in `/api/audit`, `/api/distributions`, `/api/items/autocomplete` and 4 mess bulk-import routes. `(a+)+$` can freeze the server; `.*` matched *every* item, so an import row named `.*` updated the wrong item. | All escaped with `escapeRegex`; query params forced to bounded strings. Verified: `.*` now matches nothing. |
| I3 | High | **WhatsApp webhook accepted unsigned requests** whenever `WA_APP_SECRET` was missing and `NODE_ENV` wasn't exactly `production` (a common misconfiguration). Anyone could then pose as any staff phone number and log stock usage, approve orders, etc. | Fails closed. Unsigned traffic is allowed only with `WA_ALLOW_UNSIGNED_WEBHOOK=true` **and** not in production. |
| I4 | Medium | The webhook verification echoed `hub.challenge` as HTML (reflected XSS on the API domain). | Sent as `text/plain`. |
| I5 | Medium | **Prompt injection:** WhatsApp text goes to Gemini, whose JSON output was trusted for stock deductions. | The output is capped at 20 entries, quantity ≤ 5000, and short names; every name must still match a real catalog item. |
| I6 | Medium | Gemini endpoints (`/api/alerts/ask`, `/api/agents/vision`, `/api/agents/forecast`) were open to any logged-in user with no cap, so one account could burn your paid quota. | Separate limiter: 60 per hour per IP (`AI_RATE_LIMIT_MAX`). |
| I7 | Medium | **CSV formula injection:** exported CSVs wrote cells like `=HYPERLINK(...)` as-is, and these execute when opened in Excel. | Text cells starting with `= + - @` are prefixed with `'`. Numbers are untouched. |
| I8 | Low | Internal error messages (`err.message`) were returned to clients on several 500 paths (auth, AI, upload, audit). Malformed JSON returned 500. | Generic messages; details go to server logs; bad JSON → 400; unknown routes → JSON 404. |
| I9 | Low | Missing id/enum validation (`alerts/:id/resolve`, `users/:id`, `staff/:id` delete, `orders?status=`, `mess/adjustments?item=`, `distributions?itemId=`). Attendance `note` unbounded. | Validated; `status` is restricted to the schema's enum values; note capped at 300 chars. |
| I10 | Info | XSS in the UI: no `dangerouslySetInnerHTML`/`innerHTML`/`eval` anywhere. React escapes all rendered text. `express-mongo-sanitize` strips `$` operators from input. Uploads check MIME type and size, and file names are generated server-side. | No change needed. |

## 4. Configuration & headers

| ID | Severity | Finding | Fix applied |
|----|----------|---------|-------------|
| C1 | Medium | The frontend had no security headers at all (no CSP, clickjacking protection, etc.). | `frontend/vercel.json` now sends a strict CSP (scripts from own origin only, API limited to `*.onrender.com`), `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` (camera self-only for the QR scanner), HSTS and COOP. `INLINE_RUNTIME_CHUNK=false` so the CSP can ban inline scripts. **If you move the API off `onrender.com`, add its domain to `connect-src` and `img-src`.** |
| C2 | Low | The API used Helmet defaults. | API-only CSP (`default-src 'none'`), HSTS 1 year, `no-referrer`. |
| C3 | Low | CORS sent `credentials: true` though auth uses a Bearer header, not cookies. | `credentials: false`. |
| C4 | **Bug** | `FRONTEND_URL` in `.env.render` had a trailing `/`. Browsers send `Origin` without it, so CORS would reject the real site. | Trailing slashes are stripped when parsing; the template is fixed too. |
| C5 | Info | Debug mode: there is no debug flag in Express; "debug" is `NODE_ENV`. Production (`.env.render`) uses `NODE_ENV=production`, which disables LAN/any-origin CORS, the admin seed and unsigned webhooks, and refuses weak JWT secrets. Your **local** `.env` has `DEV_CORS_ALLOW_ALL=true`, which is fine on your PC but must never be on Render. | Verified live in production mode: unknown origin → 403, LAN origin → 403, real origin → allowed, unsigned webhook → 401. |

## 5. Database & dependencies

| ID | Severity | Finding | Fix applied |
|----|----------|---------|-------------|
| D1 | Critical | Backend: 7 vulnerable packages (mongoose 6 CVEs incl. sanitizeFilter bypass, multer 6× DoS, proxy-addr IP spoofing, path-to-regexp ReDoS, body-parser, qs). | `npm audit fix` + express 4.22.3, mongoose ≥ 8.24.12, multer ≥ 2.5.0, and a `qs ^6.17.1` override. **Production deps: 0 vulnerabilities.** (2 moderate remain in `nodemon`, which is dev-only and never deployed.) |
| D2 | High | Frontend: axios and other runtime packages were outdated. | `npm audit fix` (non-breaking). axios, jspdf, recharts, html5-qrcode now clean. |
| D3 | Medium | **Not auto-fixed, your decision:** `react-router-dom` 6.x advisories (open-redirect / ReDoS in path matching) are fixed only in v7, a major upgrade. Practical risk here is low (all links are static internal paths). | Recommended: upgrade to v7 in its own change and test navigation. |
| D4 | Medium | **Not auto-fixed:** `xlsx` 0.18.5 (frontend) has prototype-pollution and ReDoS bugs and has no fixed version on npm (SheetJS publishes only on its own CDN). Only logged-in admin/staff upload spreadsheets, so risk is limited. | Recommended: switch to `https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz` or `exceljs`. |
| D5 | Info | Remaining frontend audit items (webpack-dev-server, postcss, nth-check, websocket-driver, …) belong to `react-scripts`' **build tooling** and never ship to the browser. Fixing them needs `--force` (breaks CRA). | Long-term: migrate CRA → Vite. |
| D6 | Low | Unused code: backend `xlsx` devDependency, `utils/whatsapp_sender.py` (old pywhatkit sender), `utils/testAgent.js`. Nothing referenced them. | Removed. |
| D7 | Info | Database access: every query goes through Mongoose models; `express-mongo-sanitize` is active; ids validated with `isValidObjectId`. The real DB risk is S1 (the leaked password). | Use a DB user with `readWrite` on this database only (not Atlas admin), and restrict Network Access. |

## Known limitations (not changed, explained)

- **JWT in `localStorage`:** any XSS could read it. Moving to httpOnly cookies requires cross-site cookie + CSRF work between Vercel and Render. The new CSP is the main defence; worth doing later.
- **Logout doesn't revoke tokens server-side.** A token stays valid until it expires (now 8h) unless the password is changed or the account is deactivated (both checked on every request).
- **Race conditions in bulk imports** (`items/bulk-distribute`, mess bulk-import consumption) use read-modify-write. These are data-integrity issues, not attacker access. Worth converting to atomic `$inc` with a guard.
- **WhatsApp dedupe** is in-memory, so after a restart Meta retries can be processed twice.

## How this was verified

Ran against a local server (scheduler off, WhatsApp dry-run):
- Forged tokens (`alg:none`, old placeholder secret, HS512) → 401; real tokens → 200.
- `/auth/me` and `/users` contain no password/reset fields.
- Role checks → 403 for staff / mess_staff on admin routes.
- `(a+)+$` and `.*` searches return instantly and match nothing; `status[$ne]` ignored.
- 9th–12th bad logins → 429.
- Malformed JSON → 400; unknown route → JSON 404; unsigned webhook → 401.
- Production mode: CORS rejects unknown/LAN origins and accepts the configured one.
- All backend files pass `node --check`; `matcher.test.js` passes.
- Frontend production build served with the exact `vercel.json` headers: no CSP violations (see final notes).
