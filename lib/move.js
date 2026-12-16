// Spark's main address is SITE_URL (https://sparkandco.app). Visits to other addresses of the
// same Worker move there, so sign-in, cookies and Google's checks all use one address.
//
// Returns the address to send the visitor to (with the status to use), or null to answer here.
//
// Kept on the old address (spark.sparkandco.workers.dev), so nothing in flight breaks:
// - the Android app 1.2 and older, which only knows the old address (its user agent has
//   "SparkAndroid/"); its sign-in still moves, because that starts in Chrome;
// - the API, sign-in returns already on their way back, and /healthz.
export function moveTo({ method = 'GET', url, userAgent = '', main }) {
  if (!main) return null;
  let target;
  try { target = new URL(main); } catch { return null; }
  const here = new URL(url);
  if (here.host === target.host) return null;
  const to = (status) => ({ status, location: `${target.origin}${here.pathname}${here.search}` });

  // www.sparkandco.app → sparkandco.app, for everything.
  if (here.host === `www.${target.host}`) return to(method === 'GET' || method === 'HEAD' ? 301 : 308);

  // Only the old workers.dev address moves; anything else (local testing, previews) stays.
  if (!here.host.endsWith('.workers.dev') || here.host.includes('-')) return null;
  if (method !== 'GET' && method !== 'HEAD') return null;
  const path = here.pathname;
  if (path === '/healthz' || path.startsWith('/api/')) return null;
  // Starting a sign-in always moves: Google only knows the main address.
  if (/^\/auth\/(google|microsoft)$/.test(path)) return to(302);
  if (path.startsWith('/auth/')) return null;
  if (/\bSparkAndroid\//.test(userAgent)) return null;
  return to(302);
}
