/* Spark & Co: passwords in the browser. A password never leaves this device: it is stretched
   here with PBKDF2-SHA256 (600,000 rounds, salted with the email address) and only the result
   is sent to Spark, which keeps a salted hash of that. See lib/accounts.js. */
(() => {
  'use strict';
  const ROUNDS = 600000;
  const enc = new TextEncoder();
  const normEmail = (e) => String(e ?? '').trim().toLowerCase();
  const b64url = (buf) => {
    let s = '';
    for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  async function derive(email, password) {
    const base = await crypto.subtle.importKey('raw', enc.encode(String(password).normalize('NFC')), 'PBKDF2', false, ['deriveBits']);
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('spark-co/v1/' + normEmail(email)), iterations: ROUNDS },
      base, 256);
    return b64url(bits);
  }
  window.SparkKey = { derive, normEmail, MIN: 8 };
})();
