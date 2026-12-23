/* Spark & Co: sign in, create an account, or reset a forgotten password with the recovery code. */
(() => {
  'use strict';
  const I18N = window.SparkI18n;
  const T = I18N.t;
  const KEY = window.SparkKey;
  const $ = (s, el = document) => el.querySelector(s);

  // Server error codes, in words people can act on.
  const ERRORS = {
    bad_email: 'Enter a valid email address.',
    bad_key: 'Use at least 8 characters.',
    email_taken: 'An account with this email already exists.',
    wrong: 'Email or password is wrong.',
    wrong_code: 'Email or recovery code is wrong.',
    mismatch: 'The passwords don’t match.',
    locked: 'Too many tries. Try again in 15 minutes.',
    rate_limited: 'Too many requests. Try again later.',
    accounts_down: 'Could not reach your Spark account. Try again.',
    network: 'Could not reach the Spark server.',
  };
  const TEXT = {
    in: ['Welcome back', 'Sign in to see your day. Your connected mail and calendar come with you on every device.'],
    new: ['Create your account', 'One account keeps your connected mail, calendar and settings on every device.'],
    reset: ['Reset password', 'Enter the recovery code you saved when you created your account.'],
    code: ['Save your recovery code', 'If you forget your password, this code is the only way back in. Spark can’t email you a reset link.'],
  };

  async function post(path, body) {
    let r;
    try {
      r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    } catch { return { error: 'network' }; }
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error || 'accounts_down' };
  }

  /* ---------- views ---------- */
  const forms = { in: $('#formIn'), new: $('#formNew'), reset: $('#formReset') };
  let view = 'in';
  function show(v, focus = true) {
    view = v;
    for (const [k, f] of Object.entries(forms)) f.hidden = k !== v;
    $('#codeView').hidden = v !== 'code';
    $('#tabs').hidden = v === 'reset' || v === 'code';
    $('#tabIn').setAttribute('aria-selected', String(v === 'in'));
    $('#tabNew').setAttribute('aria-selected', String(v === 'new'));
    $('#title').textContent = T(TEXT[v][0]);
    $('#lede').textContent = T(TEXT[v][1]);
    document.title = T(TEXT[v][0]) + ' · Spark & Co';
    if (forms[v]) {
      forms[v].querySelector('.msg').textContent = '';
      // Carry the email across views.
      const email = Object.values(forms).map((f) => f.email.value).find(Boolean) || '';
      if (email && !forms[v].email.value) forms[v].email.value = email;
      if (focus) {
        const first = [...forms[v].querySelectorAll('input.t')].find((i) => !i.value) || forms[v].querySelector('input.t');
        if (first && matchMedia('(pointer:fine)').matches) first.focus();
      }
    }
    history.replaceState(null, '', v === 'new' ? '#create' : v === 'reset' ? '#reset' : location.pathname);
  }
  $('#tabIn').addEventListener('click', () => show('in'));
  $('#tabNew').addEventListener('click', () => show('new'));
  $('#toForgot').addEventListener('click', () => show('reset'));
  $('#backIn').addEventListener('click', () => show('in'));
  // Arrow keys move between the two tabs.
  $('#tabs').addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const next = view === 'in' ? 'new' : 'in';
    show(next, false);
    $(next === 'in' ? '#tabIn' : '#tabNew').focus();
  });

  // Show or hide a password.
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.eye');
    if (!b) return;
    const input = b.parentElement.querySelector('input');
    const on = input.type === 'password';
    input.type = on ? 'text' : 'password';
    // The confirm field follows the same show/hide choice.
    const again = input.form && input.form.password2;
    if (again) again.type = input.type;
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', T(on ? 'Hide password' : 'Show password'));
  });

  function busy(form, on) {
    const b = form.querySelector('.go');
    b.disabled = on;
    form.querySelectorAll('input').forEach((i) => { i.readOnly = on; });
    if (on) form.querySelector('.msg').textContent = '';
  }
  // Say right away when the second password doesn't match the first.
  document.addEventListener('input', (e) => {
    const f = e.target.form;
    if (!f || !f.password2 || !['password', 'password2'].includes(e.target.name)) return;
    const a = f.password.value, b = f.password2.value, m = f.querySelector('.msg'), txt = T(ERRORS.mismatch);
    if (b && b.length >= a.length && a !== b) m.textContent = txt;
    else if (m.textContent === txt) m.textContent = '';
  });
  const say = (form, code) => { form.querySelector('.msg').textContent = T(ERRORS[code] || 'Something went wrong. Try again.'); };
  const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@.]{2,}$/.test(e);

  // The account's settings come to this device; this device's choices go to a new account.
  function adopt(user) {
    const s = (user && user.settings) || {};
    if (s.theme && window.SparkTheme) window.SparkTheme.set(s.theme, { quiet: true, animate: false });
    if (s.lang && s.lang !== I18N.lang) { try { localStorage.setItem('spark.lang', JSON.stringify(s.lang)); } catch { /* none */ } }
    if (user && user.name) { try { localStorage.setItem('spark.name', JSON.stringify(user.name)); } catch { /* none */ } }
  }
  const next = () => location.replace('/app');

  /* ---------- sign in ---------- */
  forms.in.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = forms.in;
    const email = KEY.normEmail(f.email.value);
    if (!validEmail(email)) { say(f, 'bad_email'); f.email.focus(); return; }
    if (!f.password.value) { f.password.focus(); return; }
    busy(f, true);
    const key = await KEY.derive(email, f.password.value);
    const r = await post('/api/account/login', { email, key, keep: f.keep.checked });
    busy(f, false);
    if (r.error) { say(f, r.error); if (r.error === 'wrong') f.password.select(); return; }
    adopt(r.user);
    next();
  });

  /* ---------- create account ---------- */
  forms.new.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = forms.new;
    const email = KEY.normEmail(f.email.value);
    if (!validEmail(email)) { say(f, 'bad_email'); f.email.focus(); return; }
    if (f.password.value.length < KEY.MIN) { say(f, 'bad_key'); f.password.focus(); return; }
    if (f.password2.value !== f.password.value) { say(f, 'mismatch'); f.password2.focus(); f.password2.select(); return; }
    busy(f, true);
    const key = await KEY.derive(email, f.password.value);
    const r = await post('/api/account/signup', { email, name: f.name.value.trim(), key, keep: f.keep.checked });
    if (r.error) { busy(f, false); say(f, r.error); return; }
    // Keep this device's look and language with the new account.
    const settings = { lang: I18N.lang };
    if (window.SparkTheme) settings.theme = window.SparkTheme.get();
    await post('/api/account/profile', { settings });
    busy(f, false);
    if (r.user.name) { try { localStorage.setItem('spark.name', JSON.stringify(r.user.name)); } catch { /* none */ } }
    showCode(r.code);
  });

  /* ---------- forgot password ---------- */
  forms.reset.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = forms.reset;
    const email = KEY.normEmail(f.email.value);
    if (!validEmail(email)) { say(f, 'bad_email'); f.email.focus(); return; }
    if (f.code.value.replace(/[^0-9a-z]/gi, '').length < 16) { say(f, 'wrong_code'); f.code.focus(); return; }
    if (f.password.value.length < KEY.MIN) { say(f, 'bad_key'); f.password.focus(); return; }
    if (f.password2.value !== f.password.value) { say(f, 'mismatch'); f.password2.focus(); f.password2.select(); return; }
    busy(f, true);
    const key = await KEY.derive(email, f.password.value);
    const r = await post('/api/account/recover', { email, code: f.code.value, key });
    busy(f, false);
    if (r.error) { say(f, r.error === 'wrong' ? 'wrong_code' : r.error); return; }
    adopt(r.user);
    showCode(r.code);
  });

  /* ---------- the recovery code ---------- */
  function showCode(code) {
    $('#codeOut').textContent = code;
    show('code');
    $('#doneB').focus();
  }
  $('#copyB').addEventListener('click', async () => {
    const code = $('#codeOut').textContent;
    try { await navigator.clipboard.writeText(code); } catch {
      const r = document.createRange(); r.selectNodeContents($('#codeOut'));
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
      try { document.execCommand('copy'); } catch { /* the code is selected for copying by hand */ }
    }
    $('#copyB').textContent = T('Copied');
    setTimeout(() => { $('#copyB').textContent = T('Copy'); }, 2500);
  });
  $('#doneB').addEventListener('click', next);

  /* ---------- start ---------- */
  I18N.ready.then(async () => {
    show(location.hash === '#create' ? 'new' : location.hash === '#reset' ? 'reset' : 'in', false);
    // Already signed in: straight on to Spark.
    try {
      const r = await fetch('/api/me', { credentials: 'same-origin' });
      const j = await r.json();
      if (j.user && view !== 'code') next();
    } catch { /* stay here */ }
  });
})();
