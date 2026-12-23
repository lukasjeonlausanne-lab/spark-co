# Spark & Co website: setup

Spark is a personal assistant on its own website. People sign in with **Microsoft 365** (Outlook, Calendar, Teams) or **Google** (Gmail, Calendar), press the blue spark, and Spark tells them what matters today, out loud if they like. They can then ask follow-up questions by typing or speaking.

- **AI:** works without any AI key, using Spark's built-in assistant. For AI-written summaries, add a free **GitHub Models** token, or **Microsoft Azure OpenAI**.
- **Read-only:** Spark can't send, change or delete anything.
- **No database:** nothing is stored on the server. Each person's sign-in is kept in an encrypted cookie in their own browser.
- **Hosting:** Cloudflare Workers (free plan), deployed automatically from this GitHub project. Live at https://sparkandco.app (the old address https://spark.sparkandco.workers.dev moves there).

---

## What you need

| | What | Cost |
|---|---|---|
| 1 | Optional AI: a **GitHub** token for GitHub Models, or an **Azure OpenAI** resource | GitHub Models: free, with daily limits. Azure: pay per use |
| 2 | **Sign-in**: either a **Nylas** account (easiest), or your own Microsoft Entra app and Google Cloud client | Nylas: free for up to 5 connected accounts |
| 3 | A **Cloudflare** account, where the site runs | Free plan |

---

## Step 1: AI (optional)

On Cloudflare, Spark uses **Cloudflare Workers AI** with no setup: `wrangler.jsonc` connects it (`"ai": { "binding": "AI" }`) and it needs no key. The free plan includes 10,000 "neurons" a day, which is roughly a hundred summaries with the default model, `@cf/google/gemma-4-26b-a4b-it` (change it with a `WORKERS_AI_MODEL` variable). The text runs in the same Cloudflare account that hosts the site; Cloudflare states it is not used for training and not kept after the answer. To turn it off, add a variable `WORKERS_AI` = `off`.

Spark's **built-in assistant** takes over whenever the AI is busy, out of its daily allowance or down, and it is what runs without any AI (for example with `npm start` on your own computer). It sorts mail and calendar into the summary and answers simple questions by searching them. The app's About panel shows which one wrote the latest answer.

To use a Microsoft-run AI instead of Workers AI, add one of these (used first, in this order: Azure OpenAI, then GitHub Models):

**Free: GitHub Models** (run by GitHub, a Microsoft company)
1. Open https://github.com/settings/personal-access-tokens/new.
2. Name it `Spark`, choose an expiry, and under **Permissions → Account permissions** set **Models** to **Read-only**.
3. Click **Generate token**, copy it, and add it in Cloudflare as a secret named `GITHUB_MODELS_TOKEN` (Step 5).

The free tier has daily request limits and smaller inputs, which is fine for a few people. Spark uses `openai/gpt-4.1-mini` unless you set `GITHUB_MODELS_MODEL`.

**Paid: Azure OpenAI** (used first if both are set)

1. In the Azure portal, create an **Azure OpenAI** resource (it may appear under **Azure AI Foundry**).
2. Deploy a chat model, for example a current GPT "mini" model, and note its **deployment name**.
3. From the resource's **Keys and Endpoint** page, copy the **endpoint** and a **key**.
4. Keep them for Step 5.

Spark calls the v1 Chat Completions API (`/openai/v1/chat/completions`) and asks for JSON output, so pick a model that supports JSON mode.

## Sign-in in use now: Spark's own Google sign-in

`SIGN_IN` is `"direct"` in `wrangler.jsonc`, so Nylas is off. Google sign-in uses the Google Cloud project **Spark** (`spark-517911`, account lukasjeonlausanne@gmail.com): Google Auth Platform → Clients → **Spark website**, with the redirect URI `https://sparkandco.app/auth/google/callback`. Sign-in always runs on sparkandco.app: starting it on the old address moves there (`lib/move.js`). Its client ID is `GOOGLE_CLIENT_ID` in `wrangler.jsonc`; its secret is the Cloudflare secret `GOOGLE_CLIENT_SECRET`. Google Cloud only shows a secret once; to replace it, add a new secret on the client, put it in Cloudflare, then delete the old one. Until Google reviews the app, people see an "unverified app" notice (Advanced → Go to Spark) before they connect, and at most 100 people can connect.

**Google review (status, December 17, 2026):** sparkandco.app is verified in Google Search Console (DNS TXT record `google-site-verification=…` in Cloudflare DNS; keep it). Brand verification passed (name Spark, logo, home/privacy/terms on sparkandco.app, authorized domain sparkandco.app only; developer contacts lukasjeonlausanne@gmail.com and snc.support@sparkandco.app). Data Access declares openid, userinfo.email, userinfo.profile, `calendar.events.readonly` (sensitive) and `gmail.readonly` (restricted, "Email productivity") with written justifications. **Submitted for data-access verification on December 17, 2026; under review.** On December 23, 2026 the demo video was replaced with https://youtu.be/8FAA478yWjI (channel 마인셀; built from real Chrome captures with demo mail and events in snc.support@sparkandco.app, script in the session notes) and Google's checklist email ("[Action Needed] Your Google APIs Verification Request") was answered item by item from lukasjeonlausanne@gmail.com. Because Gmail data passes through Spark's server, Google will also ask for a yearly CASA security assessment from an App Defense Alliance lab (paid), by email to the developer contacts. Microsoft sign-in needs `MS_CLIENT_ID` and the secret `MS_CLIENT_SECRET` from an app registration in Microsoft Entra (Step 2b; leave `MS_TENANT` unset to allow personal Outlook accounts).

## Step 2 (easiest): sign-in through Nylas (used before; set `SIGN_IN` to `"nylas"` to go back)

Nylas is a service that is already registered with Microsoft and Google, so you don't need an Azure app registration or a Google Cloud project for sign-in.

1. Sign up at https://dashboard-v3.nylas.com. A **Sandbox** application is created for you.
2. In that application, open **Hosted authentication → Callback URIs** and add both:
   - `https://YOUR-SITE/auth/microsoft/callback`
   - `https://YOUR-SITE/auth/google/callback`
3. Copy the application's **Client ID**, and create an **API key** under **API Keys**.
4. Put the Client ID in `wrangler.jsonc` as `NYLAS_CLIENT_ID`, and add the API key in Cloudflare as a secret named `NYLAS_API_KEY` (Step 5). Both sign-in buttons then work.

Things to know:
- The free Sandbox allows **5 connected accounts in total**. Disconnecting an account in Spark frees its slot. Paid Nylas plans remove the limit.
- Email and calendar pass through Nylas's servers on their way to Spark. Check this is acceptable for any company account.
- Nylas reads Outlook mail and calendar, but **not Teams chats**.
- If your Nylas account is in the EU region, set `NYLAS_API_URI` to `https://api.eu.nylas.com`.

When `NYLAS_API_KEY` is set, Spark uses Nylas and ignores Steps 2b and 3.

## Step 2b: your own Microsoft sign-in (instead of Nylas)

1. Azure portal → **Microsoft Entra ID** → **App registrations** → **New registration**.
2. **Name:** Spark.
3. **Supported account types:**
   - For your own company only, pick **single tenant**, then set `MS_TENANT` to your tenant ID.
   - For any company, pick **multitenant** and keep `MS_TENANT=organizations`.
4. **Redirect URI:** platform **Web**, address `https://YOUR-SITE/auth/microsoft/callback`. Add `http://localhost:3000/auth/microsoft/callback` too, for testing.
5. **Certificates & secrets** → **New client secret**. Keep the secret value and the **Application (client) ID** for Step 5.

Shortcut: `bash create-microsoft-signin.sh https://YOUR-SITE` in Azure Cloud Shell does steps 1 to 6 and prints both values.
6. **API permissions** → Microsoft Graph → **Delegated**. Add:
   - `User.Read`, `Mail.Read`, `Calendars.Read`, `Chat.Read`
   - `offline_access`, `openid`, `profile`, `email`
7. If your company's settings stop people approving apps themselves, select **Grant admin consent**.

Teams chats only work with work or school accounts, not personal Microsoft accounts.

## Step 3: your own Google sign-in (instead of Nylas, optional)

1. Google Cloud console → create a project.
2. **APIs & Services** → enable the **Gmail API** and the **Google Calendar API**.
3. **OAuth consent screen:**
   - Type **External**.
   - Add the scopes `gmail.readonly` and `calendar.events.readonly`.
   - Add your Privacy page (`https://YOUR-SITE/privacy`) and Terms page.
4. **Credentials** → **Create OAuth client ID** → type **Web application**. Add the redirect URI `https://YOUR-SITE/auth/google/callback`, plus the `localhost` version.
5. Keep the client ID and secret for Step 5.

**Important:** while the app is in **Testing** mode, only the test users you add (up to 100) can sign in. To open Gmail access to everyone, Google requires app verification. Because Gmail is a restricted scope, that includes an independent security assessment, which takes time and costs money. Microsoft sign-in has no such step.

## Step 4: Run it on your computer (optional)

```bash
npm install
cp .env.example .env      # then fill in .env
npm start                 # open http://localhost:3000
npm test                  # optional: automated checks
```

The console shows whether Microsoft, Google and Azure OpenAI are ready. Anything not set up is shown as "Not set up yet" on the site.

## Step 5: Host it on Cloudflare

The site runs on **Cloudflare Workers** (`worker.js` and `wrangler.jsonc`). Cloudflare serves the page files itself and runs sign-in and the API through the same server code as `npm start`. The free plan doesn't go to sleep, and every push to GitHub deploys automatically.

1. Sign up at https://dash.cloudflare.com/sign-up.
2. **Workers & Pages → Create → Import a repository**, connect GitHub and pick this project. Keep the deploy command `npx wrangler deploy`.
3. In the new Worker, open **Settings → Variables and Secrets → Add variable**, tick **Secret**, and add:

| Name | Value |
|---|---|
| `NYLAS_API_KEY` | From Step 2 (Nylas). This is all sign-in needs |
| `GITHUB_MODELS_TOKEN` | Optional, free AI run by GitHub (Microsoft), used instead of Workers AI, from Step 1 |
| `WORKERS_AI` | Optional: `off` stops using Cloudflare Workers AI |
| `WORKERS_AI_MODEL` | Optional: another Workers AI model |
| `AZURE_OPENAI_ENDPOINT`, `AZURE_OPENAI_API_KEY`, `AZURE_OPENAI_DEPLOYMENT` | Optional, from Step 1 |
| `MS_CLIENT_ID`, `MS_CLIENT_SECRET`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Only without Nylas: from Steps 2b and 3 |

4. In Nylas, add the Worker's address to **Callback URIs** (Step 2).

Plain settings (`COMPANY_NAME`, `NYLAS_CLIENT_ID`, `NYLAS_API_URI`, and optionally `CONTACT_EMAIL` or `MS_TENANT`) go under `vars` in `wrangler.jsonc`. The cookie key is derived from `GOOGLE_CLIENT_SECRET` (or `MS_CLIENT_SECRET`), so no `SESSION_SECRET` is needed; adding one as a secret (48+ random characters) keeps people signed in when the Google secret is replaced.

**Permissions:** sign-in asks only for read-only permissions (`lib/nylas.js`, `READ_ONLY_SCOPES`): Gmail and Google Calendar read-only, and Microsoft `Mail.Read`, `Calendars.Read`, `User.Read`, `offline_access`. Without them Nylas would use its own defaults, which allow changing mail and calendars. The page `/it` explains this to IT teams in English and Korean.

**Address:** Spark's address is **sparkandco.app**, bought through Cloudflare Registrar (renews yearly; Domains → Registrations). It and `www.sparkandco.app` are attached to the Worker as custom domains (Worker → **Domains**), and `SITE_URL` in `wrangler.jsonc` names it. The free address `spark.sparkandco.workers.dev` still runs, but pages there move to sparkandco.app; only the Android app 1.2 and older keeps using it. If the address ever changes, update `SITE_URL`, the redirect URI and domains in Google Auth Platform, and the Android app's `SITE` (android/app/build.gradle.kts).

Any other Node.js host works too: run `npm ci --omit=dev` and `npm start`, and set `BASE_URL` to the site's address.

---

## Changing the live site (rule: maintenance first)

Every change to the live server goes up behind the maintenance page:

1. Set `"MAINTENANCE": "on"` in `wrangler.jsonc`, push, and check that sparkandco.app shows "Optimizing server".
2. Push the change (tests must pass: `npm test` shows `# fail 0`).
3. Set `"MAINTENANCE": "off"`, push, and check the site right away. If something is wrong, turn it back on.

During maintenance every page and the API answer with the maintenance page (`/healthz` keeps working). The privacy policy and terms stay readable, because Google's reviewers check them.

## How it works

| Address | What it does |
|---|---|
| `/` | The landing page |
| `/login` | Sign in, create a Spark account, or reset a forgotten password with the recovery code |
| `/app` | The assistant itself (sends signed-out visitors to `/login`) |
| `/api/account/…` | `signup`, `login`, `logout`, `recover`, `password`, `profile` (name, theme, language), `delete` |
| `/auth/microsoft`, `/auth/google` | Sign in (OAuth with PKCE). The refresh token is sealed with AES-256-GCM into an HttpOnly cookie |
| `/auth/<provider>/disconnect` | Clears the cookie; for Google, also revokes access |
| `/api/me` | The signed-in Spark account and its connected accounts (it also brings this browser's sign-in cookies in step with the account) |
| `/api/brief` | Reads the last 24 hours of mail and chats plus today's calendar, then writes the summary (with AI if set, otherwise the built-in assistant) |
| `/api/ask` | Answers a question from the last 3 days of mail and chats plus the next 7 days of calendar |
| `/privacy`, `/terms` | Legal pages, filled in with `COMPANY_NAME` and `CONTACT_EMAIL` |

**Security**
- Read-only permissions only.
- Sign-in uses state and PKCE checks.
- Cookies are encrypted, HttpOnly and SameSite=Lax.
- Requests from other sites are rejected.
- Strict security headers (CSP), and rate limits on the AI endpoints.
- Email text is treated as data. The AI has no tools, so it cannot act on instructions hidden in an email.

**Spark accounts:** each person makes a Spark account (email and password) and then connects Google or Microsoft. The connected accounts are kept with the Spark account, so signing in on another phone or computer brings them along; disconnecting on one device disconnects everywhere. Accounts are kept in a Cloudflare Durable Object with SQLite storage (`lib/accounts.js`, `lib/accounts-do.js`), which the free plan includes (5 GB) and which `wrangler deploy` creates by itself from the `migrations` entry in `wrangler.jsonc`. Without that binding (on your own computer, in tests) accounts are kept in memory and vanish when the server stops.
- The password never leaves the person's device: `public/account.js` stretches it with PBKDF2-SHA256 (600,000 rounds, salted with the email) and the server keeps a salted SHA-256 of the result. Doing the slow part on the device keeps each sign-in well under the free plan's 10 ms CPU limit.
- Eight wrong passwords in a row pause that account's sign-ins for 15 minutes.
- There is no email service, so there are no reset emails: a recovery code is shown once when the account is made (and a new one after each reset). Changing the password, or resetting it, signs out every other device.
- The links to connected accounts are sealed with the same key as the cookies (from `SESSION_SECRET`, or from `GOOGLE_CLIENT_SECRET` when that is not set). If that key changes, accounts stay but each person connects Google or Microsoft again.
- Deleting a Spark account (Settings → Spark account) also removes Spark's access to the connected mail accounts.

**Light and dark:** `public/theme.js` (loaded in each page's `<head>`, so there is no flash) sets `data-theme` on the page from the saved choice: Dark (the default), Light or Auto (follows the device). The light colours are in `public/theme.css`. The sun/moon button on every page switches; Settings → Appearance has all three. When signed in, the choice is saved with the Spark account. Spark for Android 1.2 also colours the phone's status bar to match.

**Language:** the site speaks 32 languages: English, Korean, Japanese, Simplified and Traditional Chinese, Spanish, French, German, Portuguese, Italian, Dutch, Russian, Arabic, Hindi, Bengali, Indonesian, Malay, Vietnamese, Thai, Turkish, Polish, Ukrainian, Swedish, Norwegian, Danish, Finnish, Greek, Czech, Hungarian, Romanian, Hebrew and Persian. On Cloudflare, `worker.js` passes the visitor's country to the page (cookie `spark_country`), and `public/i18n.js` picks that country's language. Where a country has several (Switzerland, Canada, India…), the browser's language decides if it is one of them. Without a country (for example on another host) it follows the browser language, and anything else falls back to English. Arabic, Hebrew and Persian are shown right to left, and each script gets its own Noto font. People can switch with the language menu on the landing page or in Spark's Settings, and the choice is remembered. Spark's spoken and written summaries follow the same setting. The Privacy and Terms pages stay in English.

The translations are machine-made. Before launching in a country, have a native speaker read that language's file in `public/lang/` (one file per language, same keys as the others). After editing a file, run `npm run strings` so the server's own phrases (the `s_` keys) are copied into `lib/strings.js`, then `npm test`, which checks that every file has every key and the same `{placeholders}`.

**Voice:** reading aloud and speaking questions use the browser's built-in speech features. Voice input works in Chrome, Edge and Safari; the mic button is hidden where it isn't supported.

## Files

```
server.js            web server and routes
lib/nylas.js         sign-in and reading through Nylas
lib/providers.js     Microsoft and Google sign-in (without Nylas)
lib/microsoft.js     reads Outlook mail, calendar and Teams chats (Microsoft Graph)
lib/google.js        reads Gmail and Google Calendar
lib/ai.js            AI summary and answers (Azure OpenAI or GitHub Models)
lib/local.js         built-in assistant, used when no AI is set or it fails
lib/crypto.js        cookie encryption
lib/accounts.js      Spark accounts: sign-up, sign-in, recovery codes, password changes
lib/accounts-do.js   the Cloudflare Durable Object that keeps the accounts
public/login.html    sign-in, create account and forgot password (with login.js)
public/account.js    stretches passwords on the device before they are sent
public/theme.js      light and dark (with theme.css)
public/i18n.js       English text, language detection, fonts and right-to-left
public/lang/         the other 31 languages, one JSON file each
lib/langs.js         the language list the server accepts
lib/strings.js       server phrases copied from public/lang (npm run strings)
worker.js            Cloudflare Workers entry point
wrangler.jsonc       Cloudflare settings
android/             Spark for Android (Kotlin): phone messages, sign-in handoff, voice
public/              the website (index.html landing page, app.html and app.js assistant, privacy.html, terms.html, it.html for IT teams, manifest and icons for installing, og-image.jpg for link previews)
test/                automated tests with simulated services
```

## Android app (Spark for Android)

The app lives in `android/` (Kotlin). It shows Spark's site and adds **phone messages**: with the person's permission it reads message notifications from KakaoTalk, WhatsApp, LINE, Instagram, Messenger, Telegram, SMS and others, keeps them on the phone for 48 hours, and sends them only with a summary or question. Sign-in opens in Chrome (Google blocks sign-in inside apps) and comes back through `sparkco://signed-in` with a sealed one-time ticket that only the app can redeem (it holds the matching key).

**Build** (Java 17+, Android SDK with platform 36):

```
cd android
gradle testDebugUnitTest assembleDebug      # tests + a debug build
gradle assembleRelease                      # signed build, needs the key below
```

**Signing key.** Releases are signed with `spark-release.jks`, kept outside this repository. Put its path and passwords in `~/.gradle/gradle.properties` as `sparkStoreFile`, `sparkStorePassword`, `sparkKeyAlias`, `sparkKeyPassword`. Every update must use the same key, or phones refuse to install it over the old version. Keep a safe copy.

**Release a new version.** Raise `versionCode` and `versionName` in `android/app/build.gradle.kts`, run `gradle assembleRelease`, copy `app/build/outputs/apk/release/app-release.apk` to `public/download/spark-android.apk`, and update the version, size and SHA-256 on `public/android.html`.

**Before 2027: developer verification.** Google is rolling out a requirement that apps installed on certified Android phones come from verified developers (worldwide from 2027). Create an account in the Android Developer Console, verify your identity, and register the package name `co.sparkand.spark` with the signing key's SHA-256 fingerprint. Otherwise people will need Android's slower "advanced" install flow.

**Notification access on Android 13+.** Android blocks notification access for apps installed outside an app store until the person allows it: Settings → Apps → Spark → ⋮ → Allow restricted settings. `/android` explains this in English and Korean. Publishing on Google Play would remove this step.

## Safety nets

- **Tests before every publish.** Cloudflare's build runs `npm test` before `npx wrangler deploy` (Worker → Settings → Builds → Build command). If a test fails, nothing is published and the live site keeps the last working version.
- **Tests on GitHub.** `.github/workflows/test.yml` runs the tests and a trial Cloudflare build on every push and pull request.
- **Live check every 6 hours.** `.github/workflows/live-check.yml` opens the main pages and `/healthz?deep=1`, which asks both AI models a one-word question. If anything is wrong it opens a GitHub issue labelled `live-check` (GitHub emails the owner) and closes it once the check passes. Run it by hand under **Actions → Live check → Run workflow**.
- **Safe updates.** Dependabot (`.github/dependabot.yml`) suggests small library updates once a month as pull requests. Merge one when its Tests check is green. Big (major) version jumps are skipped on purpose.

## If something goes wrong

| What you see | Likely cause | What to do |
|---|---|---|
| An issue titled “Spark live check found a problem” | The scheduled check failed | Read the issue: it says which part failed. It closes by itself when fixed. |
| Sign-in fails for everyone | The `NYLAS_API_KEY` secret is missing or was changed | Cloudflare → Worker → Settings → Variables and Secrets. Create a new key in Nylas (API keys) if needed. |
| Sign-in fails after changing the address | Nylas doesn’t know the new address | Nylas → Hosted authentication → Callback URIs: add `https://NEW-ADDRESS/auth/google/callback` and `/auth/microsoft/callback`. Also update `SITE_URL` in `wrangler.jsonc`. |
| A new person can’t connect | The free Nylas plan holds 5 accounts in total | Ask people who stopped using Spark to press Disconnect (it frees the slot), or delete old entries in Nylas → Grants. More accounts need a paid Nylas plan. |
| Everyone was signed out at once | The Google client secret changed; the cookie key comes from it | People sign in again and connect Google or Microsoft again (their Spark accounts are kept). To avoid this, add a `SESSION_SECRET` secret (any 48+ random characters) before changing keys. |
| Someone forgot their password and lost the recovery code | There is no other way back in, by design | They make a new Spark account. The old one can be found and deleted in Cloudflare → Durable Objects → Accounts if needed. |
| “Could not reach your Spark account” | The account store (Durable Object) is unreachable, or its free daily allowance is used up | It usually passes; the free allowance resets at 00:00 UTC. People already signed in keep working with their own cookies meanwhile. |
| One person is asked to sign in again | Sign-ins last 90 days, or they removed access | Connect again. |
| About shows “Built-in assistant” | The free AI allowance (10,000 neurons a day) is used up, or the AI failed | It resets at 00:00 UTC (09:00 in Korea). Open `/healthz?deep=1`: if `main` is false for days, set a `WORKERS_AI_MODEL` variable to a current Workers AI model. |
| Error 1102 “Worker exceeded resource limits” | The free plan’s CPU limit per request | Upgrade to Workers Paid ($5 a month), which raises the limit. |
| A Cloudflare build failed | A test failed, so nothing was published | Worker → Deployments → the failed build → log. Fix, push again. |
| The live check stopped running | GitHub pauses scheduled checks after 60 days without commits | GitHub → Actions → Live check → Enable workflow. |
| Google or Microsoft asks for more than read access | The read-only list was changed | `READ_ONLY_SCOPES` in `lib/nylas.js`. |
| A translation changed but Spark still says the old text | Server phrases are copied at build time | Run `npm run strings`, then `npm test`. |

## Before you launch

- `CONTACT_EMAIL` is snc.support@sparkandco.app (Google Workspace). Mail records in Cloudflare DNS: MX `smtp.google.com`, SPF `v=spf1 include:_spf.google.com ~all`, DKIM `google._domainkey`. DMARC `_dmarc` = `v=DMARC1; p=quarantine; adkim=r; aspf=r` (added December 17, 2026), so mail that pretends to be from @sparkandco.app goes to spam. If another service ever sends mail as @sparkandco.app, add it to the SPF record first. Security reviewers can read `SECURITY.md`; problems are reported via `/.well-known/security.txt`. The sitemap is submitted in Google Search Console. Have someone qualified review the Privacy and Terms pages for your country.
- Payments are not included yet. Stripe can be added later for the $10 a month plan.
- Third-party code: Lenis smooth scrolling (MIT licence, `public/vendor/LENIS-LICENSE.txt`).
