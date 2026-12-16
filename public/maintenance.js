/* Spark & Co: the "Optimizing server" page. Checks every 20 seconds whether maintenance is
   over, and then opens the page the person was trying to reach. */
(() => {
  'use strict';
  const I18N = window.SparkI18n;
  I18N.ready.then(() => { document.title = I18N.t('Optimizing server') + ' · Spark & Co'; });
  async function check() {
    try {
      const r = await fetch('/healthz', { cache: 'no-store' });
      const j = await r.json();
      if (j && j.maintenance === false) { location.reload(); return; }
    } catch { /* still down: try again */ }
    setTimeout(check, 20000);
  }
  setTimeout(check, 20000);
})();
