/* Spark & Co: light and dark. Loaded in <head> before the page draws, so it never flashes the
   wrong colours. The choice is "dark", "light" or "auto" (follow the device), kept on this
   device and, when signed in, with the Spark account (see app.js). */
(() => {
  'use strict';
  const KEY = 'spark.theme';
  const MODES = ['dark', 'light', 'auto'];
  const root = document.documentElement;
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  const get = () => { try { const v = JSON.parse(localStorage.getItem(KEY)); return MODES.includes(v) ? v : 'dark'; } catch { return 'dark'; } };
  const resolve = (mode) => (mode === 'auto' ? (mq && mq.matches ? 'light' : 'dark') : mode);
  const t = (s) => (window.SparkI18n && window.SparkI18n.t ? window.SparkI18n.t(s) : s);

  function logos(theme) {
    const want = theme === 'light' ? '/logo-light.webp' : '/logo-dark.webp';
    document.querySelectorAll('img[src*="/logo-dark.webp"], img[src*="/logo-light.webp"]').forEach((img) => {
      if (!img.getAttribute('src').endsWith(want)) img.setAttribute('src', want);
    });
  }
  function buttons(theme) {
    const label = t(theme === 'light' ? 'Switch to dark mode' : 'Switch to light mode');
    document.querySelectorAll('[data-theme-toggle]').forEach((b) => { b.setAttribute('aria-label', label); b.title = label; });
  }
  function apply(animate) {
    const mode = get();
    const theme = resolve(mode);
    if (animate) {
      root.classList.add('theming');
      clearTimeout(apply.timer);
      apply.timer = setTimeout(() => root.classList.remove('theming'), 600);
    }
    root.dataset.theme = theme;
    root.dataset.themeMode = mode;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f6f5f1' : '#0a0a0a');
    if (document.body) { logos(theme); buttons(theme); }
    // Spark for Android 1.2 and later colour the phone's status bar to match.
    try { if (window.SparkPhone) window.SparkPhone.postMessage(JSON.stringify({ id: 0, cmd: 'theme', args: { light: theme === 'light' } })); } catch { /* older app */ }
    document.dispatchEvent(new CustomEvent('sparktheme', { detail: { theme, mode } }));
  }
  function set(mode, opts = {}) {
    if (!MODES.includes(mode)) return;
    try { localStorage.setItem(KEY, JSON.stringify(mode)); } catch { /* storage unavailable */ }
    apply(opts.animate !== false);
    if (!opts.quiet) document.dispatchEvent(new CustomEvent('sparkthemechoice', { detail: { mode } }));
  }
  const toggle = () => set(resolve(get()) === 'light' ? 'dark' : 'light');

  apply(false);
  if (mq) {
    const onChange = () => { if (get() === 'auto') apply(true); };
    if (mq.addEventListener) mq.addEventListener('change', onChange); else if (mq.addListener) mq.addListener(onChange);
  }
  window.addEventListener('storage', (e) => { if (e.key === KEY) apply(true); });
  document.addEventListener('DOMContentLoaded', () => {
    logos(root.dataset.theme);
    buttons(root.dataset.theme);
    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('[data-theme-toggle]');
      if (b) { e.preventDefault(); toggle(); }
    });
    // Labels again once the page's language is loaded.
    if (window.SparkI18n && window.SparkI18n.ready) window.SparkI18n.ready.then(() => buttons(root.dataset.theme));
  });
  window.SparkTheme = { get, set, toggle, current: () => root.dataset.theme };
})();
