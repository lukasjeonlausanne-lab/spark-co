/* Spark cursor: a blue four-point spark with a ring that follows a little behind.
   Only for a real mouse or trackpad. Text fields keep the normal text cursor.
   Elements with data-cursor="LABEL" turn the ring into a blue disc with that label. */
(() => {
  if (!matchMedia('(hover:hover) and (pointer:fine)').matches) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const start = () => {
    let c = document.getElementById('spark-cursor');
    if (!c) {
      c = document.createElement('div');
      c.id = 'spark-cursor';
      c.setAttribute('aria-hidden', 'true');
      c.innerHTML = '<div class="sc-ring"><span class="sc-label"></span></div>'
        + '<svg class="sc-spark" viewBox="0 0 24 24" width="20" height="20"><path d="M12 1.5C12.8 8 16 11.2 22.5 12 16 12.8 12.8 16 12 22.5 11.2 16 8 12.8 1.5 12 8 11.2 11.2 8 12 1.5Z"/></svg>';
      document.body.appendChild(c);
    }
    const ring = c.querySelector('.sc-ring'), spark = c.querySelector('.sc-spark'), label = c.querySelector('.sc-label');
    document.documentElement.classList.add('spark-cur');

    let x = -200, y = -200, rx = -200, ry = -200, seen = false;
    const place = () => { spark.style.transform = `translate3d(${x}px,${y}px,0)`; };
    addEventListener('pointermove', (e) => {
      if (e.pointerType && e.pointerType !== 'mouse') return;
      x = e.clientX; y = e.clientY;
      if (!seen) { seen = true; rx = x; ry = y; c.classList.add('on'); }
      place();
    }, { passive: true });
    (function loop() {
      const k = reduce ? 1 : 0.2;
      rx += (x - rx) * k; ry += (y - ry) * k;
      ring.style.transform = `translate3d(${rx}px,${ry}px,0)`;
      requestAnimationFrame(loop);
    })();

    const TEXT = 'input:not([type=checkbox]):not([type=radio]):not([type=range]):not([type=button]):not([type=submit]),textarea,select,[contenteditable=""],[contenteditable=true]';
    const HOT = 'a[href],button:not(:disabled),label,summary,[role=button],[role=tab],[role=switch],input[type=checkbox],input[type=radio],input[type=range]';
    document.addEventListener('pointerover', (e) => {
      const t = e.target instanceof Element ? e.target : null;
      if (!t) return;
      const lab = t.closest('[data-cursor]');
      const txt = !lab && t.closest(TEXT);
      const hot = !lab && !txt && t.closest(HOT);
      c.classList.toggle('big', Boolean(lab));
      c.classList.toggle('txt', Boolean(txt));
      c.classList.toggle('hov', Boolean(hot));
      label.textContent = lab ? lab.dataset.cursor : '';
    });
    document.addEventListener('pointerdown', () => c.classList.add('down'));
    addEventListener('pointerup', () => c.classList.remove('down'));
    document.documentElement.addEventListener('pointerleave', () => c.classList.remove('on'));
    document.documentElement.addEventListener('pointerenter', () => { if (seen) c.classList.add('on'); });
    addEventListener('blur', () => c.classList.remove('down'));
  };

  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
