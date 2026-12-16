// Messages from the Spark Android app. The app reads notifications from messaging apps the
// person chose (KakaoTalk, WhatsApp, LINE, SMS…) and keeps them on the phone for 48 hours.
// It sends them only with a summary or a question; the server uses them for that answer and
// keeps nothing. Everything here is untrusted input, so it is checked and trimmed.
import { stamp } from './time.js';

const MAX_ITEMS = 200;
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function phoneChats(list, { tz, sinceMs, now = Date.now() }) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const m of list.slice(0, MAX_ITEMS)) {
    if (!m || typeof m !== 'object') continue;
    const at = Number(m.at);
    if (!Number.isFinite(at) || at < sinceMs || at > now + 5 * 60 * 1000) continue;
    const text = clip(m.text, 400);
    if (!text) continue;
    const app = clip(m.app, 30) || 'Phone';
    const from = clip(m.from, 80) || 'Someone';
    out.push({
      source: app,
      chat: clip(m.conv, 60) || from,
      from,
      time: stamp(new Date(at).toISOString(), tz),
      preview: text,
      at,
    });
  }
  // Newest first, at most 80 for the AI; the phone already drops anything older than 48 hours.
  return out.sort((a, b) => b.at - a.at).slice(0, 80).map(({ at, ...rest }) => rest);
}
