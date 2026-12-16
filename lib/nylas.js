// Sign-in and reading through Nylas (https://www.nylas.com).
// Nylas is already registered with Microsoft and Google, so Spark needs no
// Azure app registration or Google Cloud project of its own. Each person who
// connects gets a Nylas "grant"; Spark keeps only the grant ID, sealed in the
// person's own cookie, and reads with the server-side API key.
import { clip } from './text.js';
import { hm, stamp, dayLabel } from './time.js';

export function nylasConfig(env) {
  const apiKey = env.NYLAS_API_KEY || '';
  const clientId = env.NYLAS_CLIENT_ID || '';
  return {
    // SIGN_IN=direct turns Nylas off: Google and Microsoft sign-in then use Spark's own registrations.
    enabled: Boolean(apiKey && clientId) && String(env.SIGN_IN || '').toLowerCase() !== 'direct',
    apiKey,
    clientId,
    api: String(env.NYLAS_API_URI || 'https://api.us.nylas.com').replace(/\/+$/, ''),
  };
}

// Read-only permissions, named in every sign-in so the provider never asks for more
// (without them Nylas uses its own defaults, which include changing mail and calendars).
export const READ_ONLY_SCOPES = {
  google: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/calendar.readonly',
  microsoft: 'Mail.Read Calendars.Read User.Read offline_access',
};

export function nylasAuthUrl(cfg, { provider, redirectUri, state }) {
  const url = new URL(`${cfg.api}/v3/connect/auth`);
  const params = { client_id: cfg.clientId, redirect_uri: redirectUri, response_type: 'code', provider, state, access_type: 'online', scope: READ_ONLY_SCOPES[provider] };
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  return url.toString();
}

async function call(cfg, path, { method = 'GET', body, auth = true } = {}) {
  const res = await fetch(cfg.api + path, {
    method,
    headers: {
      accept: 'application/json',
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(auth ? { authorization: `Bearer ${cfg.apiKey}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.error?.message || json.error_description || `Nylas returned ${res.status}`);
    err.status = res.status;
    err.code = json.error?.type || json.error || 'nylas_error';
    throw err;
  }
  return json;
}

// One-time code from the callback → grant ID and email.
export async function nylasExchange(cfg, { code, redirectUri }) {
  const t = await call(cfg, '/v3/connect/token', {
    method: 'POST',
    auth: false,
    body: { client_id: cfg.clientId, client_secret: cfg.apiKey, grant_type: 'authorization_code', code, redirect_uri: redirectUri },
  });
  let claims = {};
  try { claims = JSON.parse(Buffer.from(String(t.id_token).split('.')[1], 'base64url').toString('utf8')); } catch { /* no id token */ }
  return { grantId: t.grant_id, email: t.email || claims.email || '', name: claims.name || '' };
}

// Disconnect: delete the grant, which also frees the slot on Nylas's free plan.
export async function nylasDelete(cfg, grantId) {
  if (!grantId) return;
  try { await call(cfg, `/v3/grants/${encodeURIComponent(grantId)}`, { method: 'DELETE' }); } catch { /* best effort */ }
}

const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== undefined && v !== '')).toString();
const unix = (d) => Math.floor(d.getTime() / 1000);
// Labels and folders that are not worth a summary (Gmail label IDs; Outlook uses opaque IDs).
const SKIP = new Set(['SPAM', 'TRASH', 'SENT', 'DRAFT', 'DRAFTS', 'CATEGORY_PROMOTIONS', 'CATEGORY_SOCIAL', 'CATEGORY_FORUMS']);

// Ask Nylas only for the fields Spark uses. Full message bodies and long meeting invitations
// are large, and parsing them costs CPU time that the free Cloudflare plan limits per request.
const MAIL_FIELDS = 'id,subject,from,date,snippet,unread,starred,folders';
const EVENT_FIELDS = 'id,title,when,location,organizer,status,conferencing';
// If Nylas ever refuses the shorter request, fall back to the full one rather than show nothing.
async function callSlim(cfg, path, fields) {
  try {
    return await call(cfg, `${path}&select=${fields}`);
  } catch (e) {
    if (e.status === 400) {
      console.warn('[nylas] the shorter request was refused, using the full one:', e.message);
      return call(cfg, path);
    }
    throw e;
  }
}

export function grantGone(e) {
  return e && (e.status === 401 || e.status === 403 || e.status === 404);
}

export async function readNylas(cfg, grantId, { provider, tz, mailSince, calStart, calEnd, myEmail }) {
  const out = { mail: [], events: [], chats: [], notes: [] };
  const g = `/v3/grants/${encodeURIComponent(grantId)}`;
  const mailName = provider === 'google' ? 'Gmail' : 'Outlook';
  const calName = provider === 'google' ? 'Google Calendar' : 'Outlook Calendar';
  let gone = null;
  const fail = (what) => (e) => {
    if (grantGone(e)) gone = e;
    else out.notes.push(`${what} could not be read (${e.status || 'network error'}).`);
  };
  const me = String(myEmail || '').toLowerCase();

  await Promise.all([
    callSlim(cfg, `${g}/messages?${qs({ limit: 40, received_after: unix(mailSince) })}`, MAIL_FIELDS).then((j) => {
      out.mail = (j.data || [])
        .filter((m) => !(m.folders || []).some((f) => SKIP.has(String(f).toUpperCase())))
        .filter((m) => !me || String(m.from?.[0]?.email || '').toLowerCase() !== me)
        .map((m) => {
          const f = m.from?.[0] || {};
          const folders = (m.folders || []).map((x) => String(x).toUpperCase());
          return {
            source: mailName,
            from: f.name || f.email || 'Unknown',
            subject: clip(m.subject, 140),
            received: stamp(Number(m.date) * 1000, tz),
            at: Number(m.date) * 1000 || 0,
            unread: Boolean(m.unread),
            starred: Boolean(m.starred),
            important: folders.includes('IMPORTANT'),
            preview: clip(m.snippet, 280),
          };
        });
    }).catch(fail(mailName)),

    callSlim(cfg, `${g}/events?${qs({ calendar_id: 'primary', start: unix(calStart), end: unix(calEnd), limit: 60, expand_recurring: 'true' })}`, EVENT_FIELDS).then((j) => {
      out.events = (j.data || [])
        .filter((e) => e.status !== 'cancelled')
        .map((e) => {
          const w = e.when || {};
          const timed = w.start_time != null;
          const startIso = timed ? new Date(w.start_time * 1000).toISOString() : '';
          const endIso = w.end_time != null ? new Date(w.end_time * 1000).toISOString() : '';
          const conf = String(e.conferencing?.provider || '');
          return {
            source: calName,
            day: timed ? dayLabel(startIso, tz) : (w.date || w.start_date || ''),
            start: timed ? hm(startIso, tz) : 'All day',
            end: timed && endIso ? hm(endIso, tz) : '',
            title: clip(e.title, 120) || '(No title)',
            where: clip(e.location, 60) || (conf.includes('Teams') ? 'Teams' : conf.includes('Meet') ? 'Google Meet' : conf.includes('Zoom') ? 'Zoom' : ''),
            organizer: e.organizer?.name || e.organizer?.email || '',
            sortKey: timed ? w.start_time : 0,
          };
        })
        .sort((a, b) => a.sortKey - b.sortKey)
        .map(({ sortKey, ...rest }) => rest);
    }).catch(fail(calName)),
  ]);

  if (gone) {
    const err = new Error('Nylas grant is no longer valid');
    err.status = gone.status;
    err.grantGone = true;
    throw err;
  }
  return out;
}
