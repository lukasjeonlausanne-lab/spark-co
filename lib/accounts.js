// Spark accounts: an email and password per person, plus their connected mail accounts and a few
// settings, so they can sign in again on any device.
//
// Where they are kept: on Cloudflare, in a Durable Object with SQLite storage (lib/accounts-do.js);
// when running locally or in tests, in memory. Both use this same code.
//
// Passwords never reach the server. The browser stretches each password with PBKDF2-SHA256
// (600,000 rounds, salted with the email address; see public/account.js) and sends only the
// result. The server keeps a salted SHA-256 of that, so checking a sign-in costs microseconds and
// stays inside the free plan's 10 ms CPU limit, while a stolen copy of the store is as slow to
// crack as passwords hashed with PBKDF2 on the server.
//
// There is no email service, so a forgotten password is reset with the recovery code that is
// shown once when the account is created.
import crypto from 'node:crypto';

export const OPS = ['signup', 'login', 'recover', 'user', 'setGrants', 'setProfile', 'password', 'remove'];

const LOCK_AFTER = 8; // wrong passwords in a row before the account pauses sign-ins
const LOCK_MS = 15 * 60 * 1000;
const KEY_RE = /^[A-Za-z0-9_-]{43}$/; // 32 bytes, base64url, as public/account.js sends it
const CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32: no I, L, O or U

export const normEmail = (e) => String(e ?? '').trim().toLowerCase();
export const validEmail = (e) => e.length >= 3 && e.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(e);
const cleanName = (n) => String(n ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 40);

const salt = () => crypto.randomBytes(16).toString('base64url');
const digest = (s, secret) => crypto.createHash('sha256').update(Buffer.from(s, 'base64url')).update(String(secret)).digest('base64url');
function same(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
function newCode() {
  let s = '';
  for (const b of crypto.randomBytes(16)) s += CODE_ALPHABET[b & 31]; // 16 characters, 80 bits
  return s.match(/.{4}/g).join('-');
}
// People type codes in many ways: ignore case, spaces and dashes, and read O as 0 and I or L as 1.
const normCode = (c) => String(c ?? '').toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');

// What leaves the store: never the password check or the recovery check.
const pub = (r) => ({ id: r.id, email: r.email, name: r.name, sv: r.sv, grants: r.grants || '', settings: r.settings || {}, created: r.created });

// Settings an account carries between devices. Anything else is ignored.
const SETTINGS = {
  theme: (v) => ['dark', 'light', 'auto'].includes(v),
  lang: (v) => typeof v === 'string' && /^[a-z]{2,3}(-[A-Z]{2})?$/.test(v),
};

export class AccountBook {
  // storage: anything with async get(key), put(key, value) and delete(key), such as a Durable
  // Object's ctx.storage or memoryStorage() below.
  constructor(storage) { this.s = storage; }

  async #byEmail(email) {
    const id = await this.s.get(`e:${email}`);
    return id ? (await this.s.get(`u:${id}`)) || null : null;
  }
  async #byId(id) { return typeof id === 'string' && id ? (await this.s.get(`u:${id}`)) || null : null; }
  async #save(r) { await this.s.put(`u:${r.id}`, r); }

  // Wrong secrets count towards a short pause, so a password can't be guessed by trying many.
  async #checked(r, ok) {
    const now = Date.now();
    if (r.lock && r.lock > now) return { error: 'locked' };
    if (ok) {
      if (r.fails || r.lock) { r.fails = 0; r.lock = 0; await this.#save(r); }
      return null;
    }
    r.fails = (r.fails || 0) + 1;
    if (r.fails >= LOCK_AFTER) { r.fails = 0; r.lock = now + LOCK_MS; }
    await this.#save(r);
    return { error: r.lock > now ? 'locked' : 'wrong' };
  }

  async signup({ email, name, key }) {
    email = normEmail(email);
    if (!validEmail(email)) return { error: 'bad_email' };
    if (!KEY_RE.test(String(key))) return { error: 'bad_key' };
    if (await this.s.get(`e:${email}`)) return { error: 'email_taken' };
    const code = newCode();
    const r = {
      id: crypto.randomBytes(12).toString('base64url'),
      email,
      name: cleanName(name),
      created: Date.now(),
      salt: salt(),
      rsalt: salt(),
      sv: 1,
      grants: '',
      settings: {},
      fails: 0,
      lock: 0,
    };
    r.hash = digest(r.salt, key);
    r.rhash = digest(r.rsalt, normCode(code));
    await this.s.put(`e:${email}`, r.id);
    await this.#save(r);
    return { user: pub(r), code };
  }

  async login({ email, key }) {
    const r = await this.#byEmail(normEmail(email));
    if (!r) { digest(salt(), String(key)); return { error: 'wrong' }; } // same work either way
    const bad = await this.#checked(r, same(digest(r.salt, key), r.hash));
    return bad || { user: pub(r) };
  }

  // Forgotten password: the recovery code sets a new one. It also signs out every other device
  // and gives a new recovery code, since the old one has now been used.
  async recover({ email, code, key }) {
    const r = await this.#byEmail(normEmail(email));
    if (!r) { digest(salt(), normCode(code)); return { error: 'wrong' }; }
    if (!KEY_RE.test(String(key))) return { error: 'bad_key' };
    const bad = await this.#checked(r, same(digest(r.rsalt, normCode(code)), r.rhash));
    if (bad) return bad;
    const fresh = newCode();
    Object.assign(r, { salt: salt(), rsalt: salt(), sv: r.sv + 1 });
    r.hash = digest(r.salt, key);
    r.rhash = digest(r.rsalt, normCode(fresh));
    await this.#save(r);
    return { user: pub(r), code: fresh };
  }

  // The signed-in person, if their session is still current (a password change ends old ones).
  async user({ id, sv }) {
    const r = await this.#byId(id);
    if (!r) return { error: 'gone' };
    if (sv !== undefined && sv !== r.sv) return { error: 'signed_out' };
    return { user: pub(r) };
  }

  // grants: the connected mail accounts, already sealed by the server (opaque here).
  async setGrants({ id, grants }) {
    const r = await this.#byId(id);
    if (!r) return { error: 'gone' };
    r.grants = typeof grants === 'string' ? grants.slice(0, 16000) : '';
    await this.#save(r);
    return { ok: true };
  }

  async setProfile({ id, name, settings }) {
    const r = await this.#byId(id);
    if (!r) return { error: 'gone' };
    if (name !== undefined) r.name = cleanName(name);
    if (settings && typeof settings === 'object') {
      r.settings = { ...(r.settings || {}) };
      for (const [k, ok] of Object.entries(SETTINGS)) if (k in settings && ok(settings[k])) r.settings[k] = settings[k];
    }
    await this.#save(r);
    return { user: pub(r) };
  }

  async password({ id, key, newKey }) {
    const r = await this.#byId(id);
    if (!r) return { error: 'gone' };
    if (!KEY_RE.test(String(newKey))) return { error: 'bad_key' };
    const bad = await this.#checked(r, same(digest(r.salt, key), r.hash));
    if (bad) return bad;
    r.salt = salt();
    r.hash = digest(r.salt, newKey);
    r.sv += 1;
    await this.#save(r);
    return { user: pub(r) };
  }

  // Deleting needs the password. Returns the sealed connected accounts so the server can also
  // remove Spark's access to them.
  async remove({ id, key }) {
    const r = await this.#byId(id);
    if (!r) return { error: 'gone' };
    const bad = await this.#checked(r, same(digest(r.salt, key), r.hash));
    if (bad) return bad;
    await this.s.delete(`e:${r.email}`);
    await this.s.delete(`u:${r.id}`);
    return { ok: true, grants: r.grants || '' };
  }
}

// In-memory storage, for running locally and for tests. Values are copied in and out, as a real
// store would.
export function memoryStorage() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : undefined; },
    async put(k, v) { m.set(k, structuredClone(v)); },
    async delete(k) { return m.delete(k); },
    get size() { return m.size; },
  };
}

// The same calls, made on the Cloudflare Durable Object.
export function durableBook(namespace) {
  const stub = () => namespace.get(namespace.idFromName('accounts'));
  return Object.fromEntries(OPS.map((op) => [op, (args) => stub().run(op, args)]));
}
