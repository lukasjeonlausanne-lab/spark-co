// Cloudflare Workers entry point for Spark & Co.
// Cloudflare serves the files in public/ directly. Sign-in, the API and the
// Privacy and Terms pages run through the same Express app as `npm start`.
// The two main pages ("/" and "/app") pass through here so the visitor's
// country can be handed to the page, which picks the language from it.
import { handleAsNodeRequest } from 'cloudflare:node';
import { env as startEnv } from 'cloudflare:workers';
import { createApp } from './server.js';
import privacy from './public/privacy.html';
import terms from './public/terms.html';
import itPage from './public/it.html';

// Spark accounts live in this Durable Object (SQLite storage, on the free plan).
export { Accounts } from './lib/accounts-do.js';

// Same security headers as public/_headers, for the pages served from here.
const PAGE_HEADERS = {
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'strict-transport-security': 'max-age=31536000; includeSubDomains',
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
};
const PAGES = new Set(['/', '/app', '/login']);

// One app per site address (for example the workers.dev address and a custom domain),
// so sign-in always returns to the address the person started on.
const ports = new Map();
let nextPort = 3100;

function portFor(origin, env) {
  let port = ports.get(origin);
  if (!port) {
    const vars = Object.fromEntries(Object.entries(env).filter(([, v]) => typeof v === 'string'));
    // The AI binding (Cloudflare Workers AI) is passed on as well, so the app can use it without a key.
    const app = createApp({ ...vars, AI: env.AI, ACCOUNTS: env.ACCOUNTS, BASE_URL: vars.BASE_URL || origin }, {
      pages: { 'privacy.html': privacy, 'terms.html': terms, 'it.html': itPage },
      staticFiles: false,
    });
    port = nextPort++;
    app.listen(port);
    ports.set(origin, port);
  }
  return port;
}

// Build the app for the main address while the Worker starts up, so the first visitor after a
// quiet spell doesn't spend part of their request's CPU allowance on it.
try {
  if (startEnv?.SITE_URL) portFor(new URL(startEnv.SITE_URL).origin, startEnv);
} catch (e) {
  console.error('[startup]', e.message);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (PAGES.has(url.pathname) && env.ASSETS) {
      const country = String(request.cf?.country || '').replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();
      // Spark itself needs a Spark account: without a session cookie, go to the sign-in page.
      // (Whether the cookie is still valid is checked by /api/me once the page loads.)
      if (url.pathname === '/app' && !/(?:^|;\s*)spark_user\.0=[^;]/.test(request.headers.get('cookie') || '')) {
        const go = new Response(null, { status: 302, headers: { location: '/login', 'cache-control': 'no-store' } });
        if (country) go.headers.append('set-cookie', `spark_country=${country}; Path=/; Max-Age=86400; SameSite=Lax; Secure`);
        return go;
      }
      const res = await env.ASSETS.fetch(request);
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(PAGE_HEADERS)) out.headers.set(k, v);
      if (country) out.headers.append('set-cookie', `spark_country=${country}; Path=/; Max-Age=86400; SameSite=Lax; Secure`);
      out.headers.set('cache-control', 'no-cache');
      out.headers.append('vary', 'Cookie');
      return out;
    }
    return handleAsNodeRequest(portFor(url.origin, env), request);
  },
};
