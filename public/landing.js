// Spark & Co landing page: reveal animations, smooth scrolling, nav background.
(window.SparkI18n ? window.SparkI18n.ready : Promise.resolve()).then(() => {
  document.documentElement.classList.add('js');
  const I18N = window.SparkI18n || { pieces: (x) => String(x).split(/(\s+)/) };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Split headings into words so each word can rise into view.
  for (const el of document.querySelectorAll('[data-split]')) {
    let i = 0;
    const wrap = (node) => {
      for (const child of [...node.childNodes]) {
        if (child.nodeType === 3) {
          const frag = document.createDocumentFragment();
          for (const part of I18N.pieces(child.textContent)) {
            if (!part) continue;
            if (/^\s+$/.test(part)) { if (I18N.spaced !== false) frag.append(' '); continue; }
            const w = document.createElement('span');
            w.className = 'w';
            const s = document.createElement('span');
            s.textContent = part;
            s.style.setProperty('--i', i++);
            w.append(s);
            frag.append(w);
          }
          child.replaceWith(frag);
        } else if (child.nodeType === 1) {
          wrap(child);
        }
      }
    };
    el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    wrap(el);
    for (const w of el.querySelectorAll('.w')) w.setAttribute('aria-hidden', 'true');
  }

  const targets = document.querySelectorAll('.mask, .rv, .hair');
  if (reduce || !('IntersectionObserver' in window)) {
    targets.forEach((t) => t.classList.add('in'));
  } else {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
      }
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.12 });
    targets.forEach((t) => io.observe(t));
  }

  // Nav gets a background once the page scrolls.
  const nav = document.getElementById('nav');
  const onScroll = () => nav.classList.toggle('solid', scrollY > 24);
  addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Smooth scrolling, including in-page links.
  let lenis = null;
  if (!reduce && window.Lenis) {
    lenis = new window.Lenis({ duration: 1.1, smoothWheel: true });
    const raf = (t) => { lenis.raf(t); requestAnimationFrame(raf); };
    requestAnimationFrame(raf);
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (!a) return;
    const target = document.querySelector(a.getAttribute('href'));
    if (!target) return;
    e.preventDefault();
    if (lenis) lenis.scrollTo(target, { offset: -90 });
    else target.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth' });
    if (target.id === 'main') target.focus?.();
  });

  const yr = document.getElementById('yr');
  if (yr) yr.textContent = `© ${new Date().getFullYear()} Spark & Co`;
});
