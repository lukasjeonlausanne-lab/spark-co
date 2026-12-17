# Security at Spark

Spark (https://sparkandco.app) reads a person's email, calendar and phone notifications, read-only, to write a short briefing. This page lists how that data is protected. It is written for security reviewers (including Google's CASA assessment for the Gmail scope) and for anyone who finds a problem.

## Reporting a problem

Email **snc.support@sparkandco.app** (also in [/.well-known/security.txt](https://sparkandco.app/.well-known/security.txt)). Please include steps to reproduce. We answer within 3 business days and do not take action against good-faith research that avoids other people's data and does not disrupt the service.

## What Spark handles, and where it goes

| Data | Where it lives | How long |
|---|---|---|
| Gmail / Outlook mail (sender, subject, date, labels, snippet), calendar events, Teams chats | Read from Google or Microsoft for one request, sent to an AI model on Cloudflare Workers AI to write the briefing, returned to the person | Not stored. Not logged. |
| Phone notifications (Android app) | On the phone, in the app's private storage | Deleted after 48 hours, or at once with "Clear phone messages" |
| Spark account: name, email, password check value, recovery-code check value, sealed links to connected accounts, theme, language | Cloudflare Durable Object (SQLite) for this Worker | Until the person deletes the account |
| Sign-in cookies | The person's browser, encrypted | Up to 90 days ("Keep me signed in"), otherwise the browser session |
| Request logs | Cloudflare (IP address, time, path); Spark's own logs hold error codes only, never message content | Cloudflare's retention |

Google user data is used only to show the briefing to the person who connected it, and its use follows the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including the Limited Use requirements. It is not used for advertising, not sold, not shown to other people and not used to train AI models.

## Controls

**Transport**
- HTTPS only. Cloudflare terminates TLS; `.app` is on the browser HSTS preload list and Spark also sends `Strict-Transport-Security: max-age=31536000; includeSubDomains`.

**Sign-in to Google and Microsoft (OAuth 2.0)**
- Authorization code flow with PKCE (S256) and a random `state`, both kept in a short-lived (10 minute) encrypted, HttpOnly cookie and checked on return.
- One registered redirect URI per provider, on sparkandco.app only.
- Least privilege: `gmail.readonly`, `calendar.events.readonly`, basic profile; Microsoft `Mail.Read`, `Calendars.Read`, `User.Read` (and `Chat.Read` only when Teams is turned on). Spark never asks for send, modify or delete scopes; a test fails if one is added.
- Refresh tokens are sealed with AES-256-GCM (`lib/crypto.js`) before they are stored in a cookie or in the account record. Disconnecting an account, or deleting the Spark account, revokes the token at Google.
- The Android app receives its sign-in as a sealed (AES-256-GCM) ticket that expires after 3 minutes and can only be redeemed over HTTPS with the secret verifier the app generated (PKCE-style), so an intercepted app link is useless on its own.

**Spark accounts**
- The password never leaves the device: the browser derives a key with PBKDF2-SHA256 (600,000 rounds, per-email salt) and sends only that key. The server stores a salted SHA-256 of it. Minimum length 8.
- 8 wrong passwords in a row pause sign-in for that account for 15 minutes.
- Recovery codes are 16 random characters (80 bits); only a check value is stored.
- Session cookies are AES-256-GCM sealed, `HttpOnly`, `Secure`, `SameSite=Lax`, and carry a session version that changes on password reset, which signs out every other device.
- Account deletion removes the record and revokes Google access.

**Requests**
- Every state-changing request checks that the `Origin` header is sparkandco.app (cross-site request forgery protection), on top of `SameSite` cookies.
- Per-IP request limits on sign-up, sign-in, recovery, briefings and questions (per Worker instance), plus the account lockout above.
- Request bodies are limited to 200 KB. Errors return a short code and message, never a stack trace.

**Browser protections** (checked by a test in `test/app.test.mjs`)
- `Content-Security-Policy`: `default-src 'self'`, scripts only from Spark itself (no inline scripts), `object-src 'none'`, `frame-ancestors 'none'`, `base-uri 'self'`, `form-action` limited to Spark and the two sign-in providers.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` (only the microphone, for speaking a question, and only for Spark itself).

**Code and dependencies**
- Small dependency set (Express, Helmet); `npm audit` reports 0 known vulnerabilities (December 2026). Tests run on every push (GitHub Actions) and a deploy only happens from `main`.
- Secrets (`GOOGLE_CLIENT_SECRET`, later `MS_CLIENT_SECRET`) are Cloudflare secrets, never in the repository.
- A scheduled live check (`.github/workflows/live-check.yml`) confirms the site, sign-in setup and AI are working.

## Known limits

- Per-IP request limits are counted per Worker instance, so they are approximate; the per-account lockout is stored centrally and is exact.
- `style-src` allows inline styles (no inline scripts).
- The briefing text is written by an AI model on Cloudflare Workers AI. Cloudflare processes the request content to produce the answer; Spark does not keep it.
