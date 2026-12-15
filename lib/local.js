// Spark's built-in assistant: no AI service needed.
// When no AI key is set (or the AI service is busy), Spark still sorts the
// person's mail and calendar into the same summary shape and answers simple
// questions by searching what it read.
import { clip } from './text.js';
import { hm } from './time.js';
import { pickLang, phrases } from './langs.js';

const EN = {
  quiet: 'A quiet day so far.',
  replyTo: (who) => `Reply to ${who}`,
  next: (title, time) => `Next: ${title} at ${time}`,
  newMail: (n) => `${n} new ${n === 1 ? 'email' : 'emails'} today.`,
  spoken: (m, e, c) => `You have ${e} ${e === 1 ? 'event' : 'events'} today, ${m} ${m === 1 ? 'email' : 'emails'} for you${c ? ` and ${c} chat ${c === 1 ? 'message' : 'messages'}` : ''}.`,
  spokenNext: (title, time) => ` Next is ${title} at ${time}.`,
  from: (who) => `From ${who}`,
  meeting: 'On your calendar',
  today: 'Today',
  none: "I don't see that in your last few days of mail and calendar.",
  found: 'Here is what I found:',
  events: 'Coming up:',
  noEvents: "I don't see anything on your calendar for the next week.",
  mailList: 'Latest mail for you:',
  noMail: "I don't see new mail for you in the last few days.",
  draft: 'Replies need the AI service to be switched on. For now, open the email to reply.',
  kw: { meet: null, mail: null, draft: null },
};

const fill = (tpl, vals) => String(tpl).replace(/\{(\w+)\}/g, (all, k) => (k in vals ? String(vals[k]) : all));
const escape = (w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const keywords = (list) => {
  const parts = String(list || '').split('|').map((w) => w.trim().toLowerCase()).filter(Boolean);
  return parts.length ? new RegExp(parts.map(escape).join('|'), 'iu') : null;
};

const cache = new Map();
// The wording for one language: English is written out above, the rest come from public/lang/*.json.
function wording(lang) {
  const code = pickLang(lang);
  if (cache.has(code)) return cache.get(code);
  const p = phrases(code);
  const t = !p ? EN : {
    quiet: p.s_quiet,
    replyTo: (who) => fill(p.s_reply, { who }),
    next: (title, time) => fill(p.s_next, { title, time }),
    newMail: (n) => fill(p.s_newmail, { n }),
    spoken: (m, e, c) => fill(c ? p.s_spoken_c : p.s_spoken, { m, e, c }),
    spokenNext: (title, time) => fill(p.s_spoken_next, { title, time }),
    from: (who) => fill(p.s_from, { who }),
    meeting: p.s_meeting,
    today: p.s_today,
    none: p.s_none,
    found: p.s_found,
    events: p.s_events,
    noEvents: p.s_noevents,
    mailList: p.s_maillist,
    noMail: p.s_nomail,
    draft: p.s_draft,
    kw: { meet: keywords(p.s_kw_meet), mail: keywords(p.s_kw_mail), draft: keywords(p.s_kw_draft) },
  };
  cache.set(code, t);
  return t;
}

// Newsletters, receipts and other automated mail.
const AUTO = /no-?reply|do-?not-?reply|newsletter|notification|mailer|digest|unsubscribe|receipt|% ?off|promo|deal|sale\b/i;
const isAuto = (m) => AUTO.test(`${m.from} ${m.subject}`);
const score = (m) => (m.flagged || m.important || m.starred ? 4 : 0) + (m.unread ? 2 : 0) - (isAuto(m) ? 5 : 0);
const short = (s, n) => {
  const t = String(s || '').replace(/^(re|fw|fwd|aw|wg|sv|vs|tr|rv|rif|enc|res|antw|odp|答复|回复|转发|回覆|轉寄|返信|転送|답장|전달)\s*[:：]\s*/iu, '').trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};
const timeKey = (e) => (e.start === 'All day' ? '' : e.start || '');

function rankedMail(mail) {
  return mail
    .map((m, i) => ({ m, i, s: score(m) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map((x) => x.m);
}

export function localSummary(data, ctx) {
  const t = wording(ctx.lang);
  const mail = rankedMail(data.mail || []);
  const people = mail.filter((m) => !isAuto(m));
  const events = [...(data.events || [])].sort((a, b) => timeKey(a).localeCompare(timeKey(b)));
  const chats = data.chats || [];
  const now = hm(new Date(), ctx.tz);
  const upcoming = events.filter((e) => e.start !== 'All day' && (e.end || e.start) > now);
  const next = upcoming[0];
  const urgent = people.find((m) => m.flagged || m.important || m.starred) || people.find((m) => m.unread);

  let headline = t.quiet;
  if (urgent) headline = t.replyTo(urgent.from);
  else if (next) headline = t.next(short(next.title, 40), next.start);
  else if (people.length) headline = t.newMail(people.length);

  const priorities = [];
  for (const m of people.filter((x) => x.flagged || x.important || x.starred).slice(0, 2)) {
    priorities.push({ title: short(m.subject, 40) || t.from(m.from), why: t.from(m.from), when: t.today, level: 'high' });
  }
  for (const e of upcoming.slice(0, 2)) {
    priorities.push({ title: short(e.title, 40), why: e.where ? `${t.meeting} · ${e.where}` : t.meeting, when: e.start, level: 'medium' });
  }
  for (const m of people.filter((x) => x.unread && !(x.flagged || x.important || x.starred)).slice(0, 5 - priorities.length)) {
    priorities.push({ title: short(m.subject, 40) || t.from(m.from), why: t.from(m.from), when: t.today, level: 'low' });
  }

  let spoken = t.spoken(people.length, events.length, chats.length);
  if (next) spoken += t.spokenNext(short(next.title, 40), next.start);

  return {
    headline: clip(headline, 140),
    spoken: clip(spoken, 600),
    stats: { mail: people.length, meetings: events.length, chat: chats.length },
    priorities: priorities.slice(0, 5),
    schedule: events.map((e) => ({ time: e.start, end: e.end || '', title: short(e.title, 60), where: clip(e.where, 40) })),
    mail: people.slice(0, 5).map((m) => ({ from: m.from, gist: short(m.subject, 80) || clip(m.preview, 80) })),
    chat: chats.slice(0, 5).map((c) => ({ from: c.from, gist: clip(c.preview, 100) })),
    notes: [...new Set(data.notes || [])].slice(0, 6),
    builtIn: true,
  };
}

const STOP = new Set(('the a an and or to of in on for at by with from about is are was were be do does did i me my you your it this that what when where who which how any have has '
  + 'there their them they please tell show find give need can could would should today tomorrow week email emails mail mails message messages meeting meetings calendar schedule event events '
  + '오늘 내일 메일 일정 회의 알려줘 있어 뭐야 뭐 어떤').split(/\s+/));

const words = (s) => String(s || '').toLowerCase().split(/[^\p{L}\p{N}@.]+/u).filter((w) => w.length >= 2 && !STOP.has(w));

// Scripts written without spaces between words are matched anywhere in the text; everything else
// is matched word by word, allowing endings ("budget" finds "budgets"), so short words such as
// "et" or "le" don't match inside "budget" or "please".
const NOSPACE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u;
const HANGUL = /\p{Script=Hangul}/u;
function matcher(text) {
  const low = String(text || '').toLowerCase();
  const toks = low.split(/[^\p{L}\p{N}@.]+/u).filter(Boolean);
  return (w) => {
    if (NOSPACE.test(w)) return low.includes(w);
    return toks.some((t) => t === w
      || (w.length >= 3 && t.startsWith(w))
      || ((t.length >= 3 || (HANGUL.test(t) && t.length >= 2)) && w.startsWith(t)));
  };
}

export function localAnswer(data, ctx, question) {
  const t = wording(ctx.lang);
  const q = String(question || '').toLowerCase();
  const mail = rankedMail(data.mail || []);
  const events = data.events || [];

  const has = (re) => Boolean(re && re.test(q));
  if (/\b(reply|respond|draft|write)\b/.test(q) || has(t.kw.draft)) return t.draft;

  const wantsMeet = /meet|calendar|schedule|event|busy|free/.test(q) || has(t.kw.meet);
  const wantsMail = /mail|inbox|email|message|unread/.test(q) || has(t.kw.mail);
  const kwWord = (w) => [t.kw.meet, t.kw.mail, t.kw.draft].some((re) => re && re.test(w));
  const terms = words(q).filter((w) => !kwWord(w));
  // A question about meetings or mail ("what did Mina send?") is matched on who and what it is
  // about, not on body text, so ordinary words in any language don't pull in unrelated mail.
  const narrow = wantsMeet || wantsMail;
  // Names are matched on their own too, since Japanese, Chinese or Thai questions have no spaces to split on.
  const inQ = matcher(q);
  const named = (who) => (String(who || '').toLowerCase().split(/[^\p{L}\p{N}]+/u)
    .some((w) => w.length >= 2 && !STOP.has(w) && (inQ(w) || (NOSPACE.test(q) && q.includes(w)))) ? 1 : 0);
  if (q) {
    const hits = [];
    for (const m of mail) {
      const hay = (narrow ? `${m.from} ${m.subject}` : `${m.from} ${m.subject} ${m.preview}`).toLowerCase();
      const hit = matcher(hay);
      const n = Math.max(terms.filter(hit).length, named(m.from));
      if (n) hits.push({ n, line: `${m.from} — ${short(m.subject, 70)}${m.preview ? `: ${clip(m.preview, 120)}` : ''} (${m.received})` });
    }
    for (const e of events) {
      const hay = (narrow ? `${e.title} ${e.organizer}` : `${e.title} ${e.where} ${e.organizer}`).toLowerCase();
      const hit = matcher(hay);
      const n = Math.max(terms.filter(hit).length, named(e.organizer));
      if (n) hits.push({ n: n + 0.5, line: `${e.day} ${e.start}${e.end ? `–${e.end}` : ''} · ${short(e.title, 70)}${e.where ? ` (${e.where})` : ''}` });
    }
    for (const c of data.chats || []) {
      const hay = (narrow ? `${c.from} ${c.chat}` : `${c.from} ${c.chat} ${c.preview}`).toLowerCase();
      const hit = matcher(hay);
      const n = Math.max(terms.filter(hit).length, named(c.from));
      if (n) hits.push({ n, line: `${c.from} (${c.chat}): ${clip(c.preview, 120)}` });
    }
    if (hits.length) {
      hits.sort((a, b) => b.n - a.n);
      return `${t.found}\n${hits.slice(0, 4).map((h) => `• ${h.line}`).join('\n')}`;
    }
  }

  if (wantsMeet) {
    if (!events.length) return t.noEvents;
    return `${t.events}\n${events.slice(0, 6).map((e) => `• ${e.day} ${e.start}${e.end ? `–${e.end}` : ''} · ${short(e.title, 70)}`).join('\n')}`;
  }
  if (wantsMail) {
    const people = mail.filter((m) => !isAuto(m));
    if (!people.length) return t.noMail;
    return `${t.mailList}\n${people.slice(0, 5).map((m) => `• ${m.from} — ${short(m.subject, 70)}`).join('\n')}`;
  }
  return t.none;
}
