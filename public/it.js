// Shows the IT page in English or Korean: the saved Spark language, else the browser's, else English.
(() => {
  const pick = (l) => {
    for (const b of document.querySelectorAll('.tabs button')) b.setAttribute('aria-pressed', String(b.dataset.l === l));
    document.getElementById('en').hidden = l !== 'en';
    document.getElementById('ko').hidden = l !== 'ko';
    document.documentElement.lang = l;
  };
  let saved = '';
  try { saved = JSON.parse(localStorage.getItem('spark.lang') || '""'); } catch { /* none */ }
  const country = (document.cookie.match(/(?:^|; )spark_country=([A-Z]{2})/) || [])[1];
  const first = saved || (country === 'KR' ? 'ko' : (navigator.language || '').slice(0, 2));
  pick(first === 'ko' ? 'ko' : 'en');
  for (const b of document.querySelectorAll('.tabs button')) b.addEventListener('click', () => pick(b.dataset.l));
})();
