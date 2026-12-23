// Cloudflare Workers entry point for Spark & Co.
// Cloudflare serves the files in public/ directly. Sign-in, the API and the
// Privacy and Terms pages run through the same Express app as `npm start`.
// The two main pages ("/" and "/app") pass through here so the visitor's
// country can be handed to the page, which picks the language from it.
import { handleAsNodeRequest } from 'cloudflare:node';
import { env as startEnv } from 'cloudflare:workers';
import { createApp } from './server.js';
import { moveTo } from './lib/move.js';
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
  'permissions-policy': 'camera=(), geolocation=(), microphone=(self), payment=(), usb=(), browsing-topics=()',
  'cross-origin-opener-policy': 'same-origin',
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

// Every page a person can open. During maintenance all of them show the "Optimizing server" page.
const OTHER_PAGES = new Set(['/apps', '/android', '/apps.html', '/android.html', '/app.html', '/login.html', '/index.html', '/privacy', '/terms', '/it', '/privacy.html', '/terms.html', '/it.html']);
const LEGAL = new Set(['/privacy', '/terms', '/privacy.html', '/terms.html']);
const maintenanceOn = (env) => String(env.MAINTENANCE || '').toLowerCase() === 'on';

async function maintenance(request, env, url, country) {
  // The API and sign-in answer with a short message; pages get the full "Optimizing server" page.
  if (url.pathname.startsWith('/api/') || request.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'maintenance', message: 'Spark is being updated. Try again in a few minutes.' }), {
      status: 503, headers: { 'content-type': 'application/json', 'retry-after': '300', 'cache-control': 'no-store' },
    });
  }
  const res = await env.ASSETS.fetch(new Request(new URL('/maintenance', url), { headers: request.headers }));
  const out = new Response(res.body, { status: 503, headers: res.headers });
  for (const [k, v] of Object.entries(PAGE_HEADERS)) out.headers.set(k, v);
  out.headers.set('retry-after', '300');
  out.headers.set('cache-control', 'no-store');
  if (country) out.headers.append('set-cookie', `spark_country=${country}; Path=/; Max-Age=86400; SameSite=Lax; Secure`);
  return out;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    // The old workers.dev address and www. move to the main address (SITE_URL); see lib/move.js.
    const move = moveTo({ method: request.method, url: request.url, userAgent: request.headers.get('user-agent') || '', main: env.SITE_URL });
    if (move) return new Response(null, { status: move.status, headers: { location: move.location, 'cache-control': 'no-store' } });
    const country = String(request.cf?.country || '').replace(/[^A-Za-z]/g, '').slice(0, 2).toUpperCase();
    // Maintenance: set MAINTENANCE to "on" in wrangler.jsonc (or the dashboard). /healthz keeps working.
    // The privacy policy and terms stay readable during maintenance (Google's reviewers check them).
    if (maintenanceOn(env) && env.ASSETS && url.pathname !== '/healthz' && !LEGAL.has(url.pathname)
      && (PAGES.has(url.pathname) || OTHER_PAGES.has(url.pathname) || url.pathname.startsWith('/api/') || url.pathname.startsWith('/auth/'))) {
      return maintenance(request, env, url, country);
    }
    if (OTHER_PAGES.has(url.pathname) && !['/privacy', '/terms', '/it', '/privacy.html', '/terms.html', '/it.html'].includes(url.pathname) && env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    if (PAGES.has(url.pathname) && env.ASSETS) {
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
