/* Princeton Tower Club — interactions & motion */
(() => {
  const html = document.documentElement;
  const body = document.body;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const hasGsap = typeof window.gsap !== 'undefined' && typeof window.ScrollTrigger !== 'undefined';
  // Motion versions (set before paint by the script in <head>). "full" is the site as it was.
  const LEVEL = html.dataset.motion || 'full';
  const LEVELS = {
    full:      { loader: true,  pageTurn: 'curtain', lenis: true,  topbar: true,  headings: 'chars', words: true,  reveals: 'rise', heroScroll: 'all',   parallax: true,  lean: true,  setPieces: true,  ambient: true,  pointer: true },
    signature: { loader: true,  pageTurn: 'fade',    lenis: true,  topbar: false, headings: 'lines', words: false, reveals: 'rise', heroScroll: 'photo', parallax: true,  lean: false, setPieces: true,  ambient: true,  pointer: false },
    calm:      { loader: false, pageTurn: 'fade',    lenis: false, topbar: false, headings: 'fade',  words: false, reveals: 'soft', heroScroll: 'none',  parallax: false, lean: false, setPieces: false, ambient: false, pointer: false },
    still:     { loader: false, pageTurn: 'none',    lenis: false, topbar: false, headings: 'none',  words: false, reveals: 'none', heroScroll: 'none',  parallax: false, lean: false, setPieces: false, ambient: false, pointer: false },
  };
  const FX = LEVELS[LEVEL] || LEVELS.full;
  const motion = hasGsap && !reduced && LEVEL !== 'still';
  const finePointer = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const desktop = matchMedia('(min-width: 901px)');
  if (!motion) html.classList.add('reduced');
  if (hasGsap) {
    gsap.registerPlugin(ScrollTrigger);
    ScrollTrigger.config({ ignoreMobileResize: true });
  }

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const session = {
    get: (k) => { try { return sessionStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} },
  };
  const PAGE_LABELS = {
    'index.html': 'Home', 'history.html': 'History', '125.html': '125 Years', 'house.html': 'The House',
    'dining.html': 'Dining', 'leadership.html': 'Leadership', 'members.html': 'Members', 'join.html': 'Join Tower',
  };
  const fileOf = (path) => path.split('/').pop() || 'index.html';

  /* ---------- Text splitting ---------- */
  // Wraps each character in .char (inside a .word-mask per word), keeping <em>/<br>.
  function splitChars(el) {
    let i = 0;
    const chars = [];
    const walk = (node) => {
      [...node.childNodes].forEach((child) => {
        if (child.nodeType === 3) {
          const frag = document.createDocumentFragment();
          child.textContent.split(/(\s+)/).forEach((part) => {
            if (!part) return;
            if (/^\s+$/.test(part)) return frag.appendChild(document.createTextNode(' '));
            const word = document.createElement('span');
            word.className = 'word-mask';
            [...part].forEach((c) => {
              const s = document.createElement('span');
              s.className = 'char';
              s.textContent = c;
              s.style.setProperty('--i', i++);
              word.appendChild(s);
              chars.push(s);
            });
            frag.appendChild(word);
          });
          child.replaceWith(frag);
        } else if (child.nodeType === 1 && child.tagName !== 'BR') {
          walk(child);
        }
      });
    };
    el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    walk(el);
    return chars;
  }

  // Wraps each line (a .split child, or text between <br>s) in a mask so the whole line can rise
  function splitLines(el) {
    el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    const parts = $$(':scope > .split', el);
    const lines = [];
    const wrap = (host, inner) => {
      host.classList.add('line-mask');
      const span = document.createElement('span');
      span.className = 'line-in';
      span.style.setProperty('--i', lines.length);
      span.innerHTML = inner;
      host.innerHTML = '';
      host.appendChild(span);
      lines.push(span);
    };
    if (parts.length) parts.forEach((p) => wrap(p, p.innerHTML));
    else {
      const chunks = el.innerHTML.split(/<br\s*\/?>/i);
      el.innerHTML = '';
      chunks.forEach((c) => {
        const host = document.createElement('span');
        el.appendChild(host);
        wrap(host, c.trim());
      });
    }
    return lines;
  }

  $$('.rise').forEach((el) => {
    if (FX.headings === 'chars') splitChars(el);
    else if (FX.headings === 'lines') splitLines(el);
  });
  $$('[data-fade]').forEach((el, n) => {
    el.classList.add('fade-up');
    el.style.transitionDelay = LEVEL === 'calm' ? `${0.35 + n * 0.1}s` : `${0.75 + n * 0.12}s`;
  });

  /* ---------- Smooth scroll ---------- */
  let lenis = null;
  // Mouse and trackpad only: phones scroll natively, and Lenis's touch listeners can block scrolling there
  if (motion && FX.lenis && finePointer && typeof window.Lenis !== 'undefined') {
    lenis = new Lenis({ lerp: 0.12 });
    lenis.stop();
    lenis.on('scroll', ScrollTrigger.update);
    gsap.ticker.add((t) => lenis.raf(t * 1000));
    gsap.ticker.lagSmoothing(0);
  }
  function scrollToTarget(target, immediate = false) {
    const isNum = typeof target === 'number';
    if (lenis) return lenis.scrollTo(target, { offset: isNum ? 0 : -80, duration: 1.6, immediate });
    if (isNum) window.scrollTo({ top: target, behavior: reduced || immediate ? 'auto' : 'smooth' });
    else target.scrollIntoView({ behavior: reduced || immediate ? 'auto' : 'smooth' });
  }

  /* ---------- Intro: preloader on first visit, curtain afterwards ---------- */
  const loader = $('.loader');
  const curtain = $('.curtain');
  const returning = html.classList.contains('is-returning');
  session.set('ptc-visited', '1');
  if (curtain) curtain.style.animation = 'none';

  let isReady = false;
  function ready() {
    if (isReady) return;
    isReady = true;
    body.classList.remove('is-loading');
    body.classList.add('is-ready');
    lenis && lenis.start();
    if (hasGsap) ScrollTrigger.refresh();
    const target = location.hash && $(location.hash);
    if (target) setTimeout(() => scrollToTarget(target, true), 60);
  }

  if (!returning && loader && FX.loader) {
    if (!motion) {
      loader.remove();
      ready();
    } else {
      const count = $('.loader__count');
      const year = { v: 1902 };
      gsap.timeline({ onComplete: () => loader.remove() })
        .to(year, { v: 2027, duration: 1.9, ease: 'power2.inOut', onUpdate: () => (count.textContent = Math.round(year.v)) }, 0.3)
        .to('.loader__bar span', { scaleX: 1, duration: 1.9, ease: 'power2.inOut' }, 0.3)
        .to(count, { yPercent: -40, opacity: 0, duration: 0.3, ease: 'power2.in' })
        .add(() => {
          count.textContent = '125';
          count.classList.add('is-gold');
          loader.classList.add('is-125');
        })
        // immediateRender off, or this hides the year counter before it starts counting
        .fromTo(count, { yPercent: 40, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.7, ease: 'expo.out', immediateRender: false })
        .to(loader, { yPercent: -100, duration: 1.1, ease: 'expo.inOut' }, '+=0.35')
        .add(ready, '-=0.8');
      // Safety net: never leave the page covered and unscrollable if the intro stalls
      setTimeout(() => { if (!isReady) { loader.remove(); ready(); } }, 7000);
    }
  } else {
    loader && loader.remove();
    if (!motion || !curtain || FX.pageTurn !== 'curtain') {
      if (curtain) curtain.style.transform = 'translateY(100%)';
      ready();
    } else {
      gsap.timeline()
        .set(curtain, { yPercent: 0 })
        .to(curtain, { yPercent: -100, duration: 0.8, ease: 'expo.inOut', delay: 0.05 })
        .add(ready, 0.4)
        .set(curtain, { yPercent: 100 });
    }
  }

  /* ---------- Links: in-page glide, page-to-page curtain ---------- */
  function leaveTo(href, label) {
    $('.curtain__label').textContent = label;
    closeMenu();
    gsap.timeline({ onComplete: () => (location.href = href) })
      .fromTo(curtain, { yPercent: 100 }, { yPercent: 0, duration: 0.6, ease: 'expo.inOut' })
      .from('.curtain > *', { y: 30, opacity: 0, stagger: 0.05, duration: 0.4, ease: 'expo.out' }, '-=0.3');
  }
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.target === '_blank' || a.hasAttribute('download')) return;
    const url = new URL(a.getAttribute('href'), location.href);
    if (url.origin !== location.origin || !/^https?:$/.test(url.protocol)) return;
    const samePage = fileOf(url.pathname) === fileOf(location.pathname);
    if (samePage) {
      const target = url.hash && url.hash !== '#top' ? $(url.hash) : 0;
      if (target === null) return;
      e.preventDefault();
      closeMenu();
      scrollToTarget(target);
      return;
    }
    if (!motion) return;
    if (FX.pageTurn === 'fade') {
      // A short fade instead of the curtain
      e.preventDefault();
      closeMenu();
      body.classList.add('is-leaving');
      setTimeout(() => (location.href = url.href), 260);
      return;
    }
    if (FX.pageTurn !== 'curtain' || !curtain) return;
    e.preventDefault();
    leaveTo(url.href, PAGE_LABELS[fileOf(url.pathname)] || '');
  });
  window.addEventListener('pageshow', (e) => {
    if (!e.persisted) return;
    body.classList.remove('is-leaving');
    if (hasGsap && curtain) gsap.set(curtain, { yPercent: 100 });
  });

  /* ---------- Nav, progress bar ---------- */
  const nav = $('#nav');
  const heroEl = $('.hero, .page-hero, .anniv-hero');
  const progressBar = $('.progress span');
  let lastY = 0, threshold = 60, maxScroll = 1;
  function measure() {
    const heroBox = heroEl && heroEl.parentElement.classList.contains('pin-spacer') ? heroEl.parentElement : heroEl;
    threshold = heroBox ? Math.max(heroBox.offsetHeight - 90, 60) : 60;
    maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  }
  function onScroll() {
    const y = window.scrollY;
    nav.classList.toggle('is-scrolled', y > threshold);
    if (FX.topbar) {
      nav.classList.toggle('is-hidden', y > lastY + 2 && y > 500 && !body.classList.contains('menu-open'));
      if (y < lastY - 2) nav.classList.remove('is-hidden');
    }
    lastY = y;
    if (progressBar && FX.topbar) progressBar.style.transform = `scaleX(${Math.min(1, y / maxScroll)})`;
  }
  measure();
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', measure);
  window.addEventListener('load', measure);
  if (hasGsap) ScrollTrigger.addEventListener('refresh', measure);
  onScroll();

  const toggle = $('.nav__toggle');
  const menu = $('.menu');
  function closeMenu() {
    if (!body.classList.contains('menu-open')) return;
    body.classList.remove('menu-open');
    toggle.setAttribute('aria-expanded', 'false');
    menu.setAttribute('aria-hidden', 'true');
    lenis && lenis.start();
  }
  toggle.addEventListener('click', () => {
    if (body.classList.contains('menu-open')) return closeMenu();
    body.classList.add('menu-open');
    toggle.setAttribute('aria-expanded', 'true');
    menu.setAttribute('aria-hidden', 'false');
    lenis && lenis.stop();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeMenu());

  // Nav labels scramble on hover
  const GLYPHS = 'abcdefghijklmnopqrstuvwxyz';
  $$('[data-scramble]').forEach((a) => {
    const node = [...a.childNodes].find((n) => n.nodeType === 3);
    if (!node || !motion || !FX.topbar) return;
    const original = node.textContent;
    let raf;
    a.addEventListener('mouseenter', () => {
      let frame = 0;
      cancelAnimationFrame(raf);
      const tick = () => {
        node.textContent = [...original].map((c, i) => (c === ' ' || i < frame / 2 ? c : GLYPHS[(Math.random() * 26) | 0])).join('');
        if (++frame <= original.length * 2) raf = requestAnimationFrame(tick);
        else node.textContent = original;
      };
      tick();
    });
  });

  /* ---------- Clip-path image reveals + footer word ---------- */
  // IntersectionObserver ignores fully clipped elements, so watch each one's parent instead
  const revealIO = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      if (e.target.classList.contains('footer__word')) e.target.classList.add('is-in');
      else $$(':scope > .reveal-img', e.target).forEach((el) => el.classList.add('is-in'));
      revealIO.unobserve(e.target);
    });
  }, { threshold: 0.12 });
  new Set($$('.reveal-img').map((el) => el.parentElement)).forEach((p) => revealIO.observe(p));
  $$('.footer__word').forEach((el) => revealIO.observe(el));
  if (!motion) $$('.reveal-img').forEach((el) => el.classList.add('is-in'));

  /* ---------- Forms (front end only until a backend is connected) ---------- */
  $$('[data-form]').forEach((form) => {
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      let ok = true;
      $$('[required]', form).forEach((input) => {
        const field = input.closest('.field');
        field.classList.remove('is-error');
        if (!input.value.trim()) {
          void field.offsetWidth; // restart the shake animation
          field.classList.add('is-error');
          ok = false;
        }
      });
      if (!ok) return;
      const action = form.dataset.action;
      if (!action) return form.classList.add('is-done');
      // Save it on the club sheet (js/config.js)
      const btn = $('button[type="submit"]', form);
      const err = $('.form-error', form);
      if (err) err.textContent = '';
      btn.disabled = true;
      window.ptcCall(Object.assign({ action }, Object.fromEntries(new FormData(form))))
        .then(() => form.classList.add('is-done'))
        .catch((x) => {
          const why = { 'bad-email': 'Please check your email address.', 'bad-netid': 'Please check your NetID.', 'slow-down': 'Too many tries. Please wait a few minutes.', offline: 'Sign-ups aren’t open yet. Please check back soon.' };
          if (err) err.textContent = why[x.code] || 'Something went wrong. Please try again in a minute.';
        })
        .then(() => (btn.disabled = false));
    });
  });
  // "Get involved" links pick the right option on the alumni form
  $$('[data-kind]').forEach((a) => a.addEventListener('click', () => {
    const sel = $('#mailing-list select[name="kind"]');
    if (sel) sel.value = a.dataset.kind;
  }));

  /* ---------- FAQ accordion ---------- */
  $$('.faq__item').forEach((item) => {
    const q = $('.faq__q', item);
    q.addEventListener('click', () => {
      const open = !item.classList.contains('is-open');
      $$('.faq__item.is-open', item.parentElement).forEach((o) => {
        o.classList.remove('is-open');
        $('.faq__q', o).setAttribute('aria-expanded', 'false');
      });
      item.classList.toggle('is-open', open);
      q.setAttribute('aria-expanded', String(open));
      if (hasGsap) setTimeout(() => ScrollTrigger.refresh(), 650);
    });
  });

  /* ---------- Officer bios: click a name (or its row) to open a pop-up ---------- */
  const bioBox = $('dialog.bio');
  if (bioBox && typeof bioBox.showModal === 'function') {
    $$('.roster li').forEach((li) => {
      const bio = $('.roster__bio', li);
      if (!bio) return;
      li.addEventListener('click', () => {
        $('.bio__avatar', bioBox).innerHTML = $('.roster__avatar', li).innerHTML;
        $('.bio__role', bioBox).textContent = $('.roster__role', li).textContent;
        $('.bio__name', bioBox).textContent = $('.roster__name', li).textContent;
        $('.bio__text', bioBox).textContent = bio.textContent;
        bioBox.showModal();
        if (lenis) lenis.stop();
      });
    });
    $('.bio__close', bioBox).addEventListener('click', () => bioBox.close());
    // A click on the dimmed backdrop lands on the dialog itself, not the card
    bioBox.addEventListener('click', (e) => { if (e.target === bioBox) bioBox.close(); });
    bioBox.addEventListener('close', () => { if (lenis) lenis.start(); });
  } else {
    // Old browsers without <dialog>: show the bios under each name instead
    $$('.roster__bio').forEach((b) => (b.hidden = false));
  }

  /* ---------- Tabs (members' menu) ---------- */
  $$('[data-tabs]').forEach((root) => {
    const list = $('.tabs', root);
    const btns = $$('[role="tab"]', list);
    const ink = $('.tabs__ink', list);
    const select = (btn, animate = true) => {
      btns.forEach((b) => {
        const on = b === btn;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        document.getElementById(b.getAttribute('aria-controls')).hidden = !on;
      });
      ink.style.width = `${btn.offsetWidth}px`;
      ink.style.transform = `translateX(${btn.offsetLeft}px)`;
      const panel = document.getElementById(btn.getAttribute('aria-controls'));
      if (animate && motion && FX.reveals === 'rise') gsap.from(panel.children, { y: 18, opacity: 0, stagger: 0.07, duration: 0.8, ease: 'expo.out' });
    };
    btns.forEach((b) => b.addEventListener('click', () => select(b)));
    list.addEventListener('keydown', (e) => {
      const i = btns.findIndex((b) => b.getAttribute('aria-selected') === 'true');
      const next = e.key === 'ArrowRight' ? btns[(i + 1) % btns.length] : e.key === 'ArrowLeft' ? btns[(i - 1 + btns.length) % btns.length] : null;
      if (next) { e.preventDefault(); next.focus(); select(next); }
    });
    const today = btns.find((b) => Number(b.dataset.day) === new Date().getDay()) || btns[0];
    select(today, false);
    window.addEventListener('resize', () => select(btns.find((b) => b.getAttribute('aria-selected') === 'true'), false));
  });

  /* ---------- Accordion gallery ---------- */
  $$('.accordion-gallery').forEach((g) => {
    const panels = $$('.ag__panel', g);
    const activate = (p) => panels.forEach((x) => x.classList.toggle('is-active', x === p));
    panels.forEach((p) => {
      p.tabIndex = 0;
      p.addEventListener('mouseenter', () => finePointer && activate(p));
      p.addEventListener('click', () => activate(p));
      p.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(p); }
      });
    });
  });

  /* ---------- Then & now compare ---------- */
  $$('[data-compare]').forEach((c) => {
    const range = $('.compare__range', c);
    const set = (v) => c.style.setProperty('--pos', `${v}%`);
    range.addEventListener('input', () => set(range.value));
    if (!motion || !FX.setPieces) return;
    const o = { v: 92 };
    set(o.v);
    gsap.to(o, {
      v: 50, duration: 2.2, ease: 'expo.inOut',
      scrollTrigger: { trigger: c, start: 'top 65%' },
      onUpdate: () => { set(o.v); range.value = o.v; },
    });
  });

  /* ---------- Members: greeting + tile hover origin ---------- */
  $$('[data-greeting]').forEach((el) => {
    const h = new Date().getHours();
    el.textContent = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  });
  $$('.tile').forEach((t) => {
    t.addEventListener('mouseenter', (e) => {
      const r = t.getBoundingClientRect();
      t.style.setProperty('--mx', `${e.clientX - r.left}px`);
      t.style.setProperty('--my', `${e.clientY - r.top}px`);
    });
  });

  /* ---------- Gold sparkle canvas ---------- */
  function sparkle(canvas) {
    const ctx = canvas.getContext('2d');
    let w = 0, h = 0, running = false, looping = false, mx = -999, my = -999;
    const parts = [];
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = canvas.offsetWidth; h = canvas.offsetHeight;
      canvas.width = w * dpr; canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const make = (anywhere) => ({
      x: Math.random() * w, y: anywhere ? Math.random() * h : h + 10,
      r: Math.random() * 1.7 + 0.4, vy: -(Math.random() * 0.4 + 0.08), vx: (Math.random() - 0.5) * 0.15,
      t: Math.random() * Math.PI * 2, s: Math.random() * 0.02 + 0.006,
    });
    resize();
    window.addEventListener('resize', resize);
    for (let i = 0; i < Math.round(Math.min(90, (w * h) / 11000)); i++) parts.push(make(true));
    canvas.parentElement.addEventListener('mousemove', (e) => {
      const r = canvas.getBoundingClientRect();
      mx = e.clientX - r.left; my = e.clientY - r.top;
    });
    const frame = () => {
      if (!running) { looping = false; return; }
      ctx.clearRect(0, 0, w, h);
      for (const p of parts) {
        p.t += p.s;
        p.x += p.vx + Math.sin(p.t) * 0.15;
        p.y += p.vy;
        const dx = p.x - mx, dy = p.y - my, d = Math.hypot(dx, dy);
        if (d > 0 && d < 130) { p.x += (dx / d) * 1.4; p.y += (dy / d) * 1.4; }
        if (p.y < -10) Object.assign(p, make(false));
        ctx.beginPath();
        ctx.fillStyle = `rgba(236, 213, 159, ${0.3 + Math.sin(p.t * 3) * 0.28})`;
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(frame);
    };
    new IntersectionObserver(([en]) => {
      running = en.isIntersecting;
      if (running && !looping) { looping = true; requestAnimationFrame(frame); }
    }).observe(canvas);
  }
  if (motion && FX.ambient) $$('canvas[data-sparkle]').forEach(sparkle);

  /* ---------- Odometer numbers ---------- */
  $$('[data-odometer]').forEach((el) => {
    const target = el.textContent.trim();
    el.setAttribute('aria-label', target);
    el.textContent = '';
    const cols = [];
    [...target].forEach((ch) => {
      if (!/\d/.test(ch)) {
        const s = document.createElement('span');
        s.textContent = ch;
        return el.appendChild(s);
      }
      const wrap = document.createElement('span');
      wrap.className = 'odo';
      wrap.setAttribute('aria-hidden', 'true');
      const col = document.createElement('span');
      col.className = 'odo__col';
      for (let n = 0; n < 20; n++) {
        const d = document.createElement('span');
        d.textContent = n % 10;
        col.appendChild(d);
      }
      wrap.appendChild(col);
      el.appendChild(wrap);
      cols.push([col, Number(ch)]);
    });
    // 20 digits per column: land on the second lap so every column visibly spins
    if (!motion || !FX.setPieces) return cols.forEach(([col, d]) => (col.style.transform = `translateY(-${(d + 10) * 5}%)`));
    cols.forEach(([col, d], i) => {
      gsap.fromTo(col, { yPercent: 0 }, {
        yPercent: -(d + 10) * 5, duration: 2.2 + i * 0.3, ease: 'expo.out',
        scrollTrigger: { trigger: el, start: 'top 90%' },
      });
    });
  });

  /* ---------- Live hero: the clubhouse follows the real time on Prospect Avenue ---------- */
  $$('.hero[data-live]').forEach((hero) => {
    const media = $('.hero__media', hero);
    const photo = $('img', media);
    // Glass in the 1920×1080 hero photo that glows after dark: [x, y, width, height], measured to the panes
    // (not the white frames) and stopping where hedges cover them. The front door gets its arched shape.
    const IMG = [1920, 1080];
    const WINDOWS = [[367, 513, 136, 60], [345, 707, 187, 42], [345, 751, 28, 39], [687, 717, 46, 104], [790, 440, 53, 41], [1028, 441, 21, 39],
      [800, 557, 93, 58], [935, 559, 21, 54], [1027, 554, 22, 61], [803, 722, 90, 38], [1025, 735, 31, 26], [1263, 488, 34, 30],
      [1480, 488, 33, 29], [1149, 579, 79, 61], [1363, 579, 108, 61], [1553, 579, 52, 61], [1120, 734, 70, 30], [1439, 730, 135, 62],
      [1245, 731, 74, 119, 'door']];
    // Approximate sunrise and sunset in Princeton for each month, in local clock hours
    const SUN = [[7.25, 16.95], [6.9, 17.5], [7.1, 19.1], [6.4, 19.6], [5.75, 20.1], [5.45, 20.5], [5.6, 20.45], [6.1, 19.95], [6.6, 19.15], [7.15, 18.3], [6.75, 16.75], [7.15, 16.6]];
    const LABEL = { day: 'Daylight', dusk: 'Golden hour', night: 'After dark' };
    const zone = { timeZone: 'America/New_York' };
    const phaseNow = () => {
      const parts = new Intl.DateTimeFormat('en-US', { ...zone, hour: 'numeric', minute: 'numeric', month: 'numeric', hour12: false }).formatToParts(new Date());
      const get = (t) => Number(parts.find((p) => p.type === t).value);
      const h = (get('hour') % 24) + get('minute') / 60;
      const [rise, set] = SUN[get('month') - 1];
      if (h > set + 0.6 || h < rise - 0.6) return 'night';
      if (h > set - 0.9 || h < rise + 0.5) return 'dusk';
      return 'day';
    };

    const layer = document.createElement('div');
    layer.className = 'hero__layer live';
    layer.innerHTML = '<div class="live__dusk"></div><div class="live__night"></div><canvas class="live__stars"></canvas><div class="live__windows"></div>';
    media.appendChild(layer);
    const wins = WINDOWS.map((win) => {
      const w = document.createElement('span');
      w.className = win[4] ? `live__win live__win--${win[4]}` : 'live__win';
      w.style.transitionDelay = `${Math.random() * 1.6}s`;
      $('.live__windows', layer).appendChild(w);
      return w;
    });
    const chip = document.createElement('div');
    chip.className = 'live-chip';
    chip.innerHTML = `<span class="live-chip__dot"></span><span class="live-chip__text"><b>Live</b><span> from Prospect Ave</span><em></em></span>
      <span class="live-chip__modes" role="group" aria-label="Preview the clubhouse at different times of day">${['Now', 'Day', 'Dusk', 'Night']
        .map((m) => `<button type="button" data-m="${m === 'Now' ? 'auto' : m.toLowerCase()}">${m}</button>`).join('')}</span>`;
    hero.appendChild(chip);

    const place = () => {
      const W = media.offsetWidth, H = media.offsetHeight;
      // Follow the photo's object-position (phones crop toward the tower and front door)
      const [fx, fy] = getComputedStyle(photo).objectPosition.split(' ').map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : 0.5));
      const s = Math.max(W / IMG[0], H / IMG[1]), ox = (W - IMG[0] * s) * fx, oy = (H - IMG[1] * s) * fy;
      wins.forEach((w, i) => {
        const [x, y, ww, hh] = WINDOWS[i];
        Object.assign(w.style, { left: `${ox + x * s}px`, top: `${oy + y * s}px`, width: `${ww * s}px`, height: `${hh * s}px` });
      });
      const stars = $('.live__stars', layer);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      stars.width = W * dpr;
      stars.height = H * dpr;
      const c = stars.getContext('2d');
      c.scale(dpr, dpr);
      c.fillStyle = '#fff';
      for (let i = 0; i < 170; i++) {
        c.globalAlpha = Math.random() * 0.8 + 0.2;
        c.beginPath();
        c.arc(Math.random() * W, Math.random() * H * 0.42, Math.random() * 1.1 + 0.25, 0, Math.PI * 2);
        c.fill();
      }
    };
    const door = wins[WINDOWS.findIndex((win) => win[4] === 'door')];
    const panes = wins.filter((w) => w !== door);
    let mode = 'auto';
    const apply = () => {
      const phase = mode === 'auto' ? phaseNow() : mode;
      layer.dataset.phase = phase;
      photo.dataset.phase = phase;
      // Night: nearly every window lit. Dusk: about half, and the front door. Day: none.
      wins.forEach((w) => w.classList.toggle('is-lit', w === door ? phase !== 'day' : phase === 'night' ? Math.random() > 0.12 : phase === 'dusk' && Math.random() > 0.5));
      const time = new Intl.DateTimeFormat('en-US', { ...zone, hour: 'numeric', minute: '2-digit' }).format(new Date());
      $('.live-chip__text em', chip).textContent = mode === 'auto' ? ` · ${time} · ${LABEL[phase]}` : ` · Preview · ${LABEL[phase]}`;
      $$('[data-m]', chip).forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.m === mode)));
    };
    $$('[data-m]', chip).forEach((b) => b.addEventListener('click', () => { mode = b.dataset.m; apply(); }));
    window.addEventListener('resize', place);
    place();
    apply();
    setInterval(() => mode === 'auto' && !document.hidden && apply(), 30000);
    // After dark a window or two flicks on and off, like people coming and going
    if (FX.ambient) setInterval(() => layer.dataset.phase === 'night' && !document.hidden && panes[(Math.random() * panes.length) | 0].classList.toggle('is-lit'), 2200);
  });

  /* ---------- Photo strips: fit the screen when they don't slide ---------- */
  if (!motion || !FX.parallax) $$('.strip').forEach((s) => s.classList.add('strip--fit'));

  /* ---------- Photo trail as a still collage (calmer versions and reduced motion) ---------- */
  if (!motion || !FX.setPieces) {
    $$('[data-trail]').forEach((sec) => {
      sec.classList.add('trail--still');
      const title = $('.trail__title[data-still]', sec);
      if (title) title.innerHTML = title.dataset.still;
      const stage = $('.trail__stage', sec);
      const all = sec.dataset.trail.split(';').map((item) => item.split('|')[0].trim()).filter(Boolean);
      const count = Math.min(all.length, 7);
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const im = new Image();
        im.className = 'trail__img';
        im.alt = '';
        im.loading = 'lazy';
        im.decoding = 'async';
        im.src = all[Math.floor((k * all.length) / count)];
        im.style.left = `${14 + 72 * t}%`;
        im.style.top = `${50 + Math.sin(t * Math.PI * 3) * 24}%`;
        im.style.transform = `translate(-50%, -50%) rotate(${k % 2 ? 4 : -4}deg)`;
        stage.appendChild(im);
      }
    });
  }

  /* ---------- Motion version picker (only after opening a ?motion= link) ---------- */
  let previewing = false;
  try { previewing = localStorage.getItem('ptc-motion-preview') === '1'; } catch (e) {}
  if (previewing) {
    const picker = document.createElement('div');
    picker.className = 'mpick';
    picker.setAttribute('role', 'group');
    picker.setAttribute('aria-label', 'Motion version');
    const opts = [['calm', 'Calm'], ['full', 'Original'], ['signature', 'Signature'], ['still', 'Still']];
    picker.innerHTML = '<span class="mpick__label">Motion</span>'
      + opts.map(([v, label]) => `<button type="button" data-v="${v}" aria-pressed="${v === LEVEL}">${label}</button>`).join('')
      + '<button type="button" class="mpick__x" data-v="exit" aria-label="Close the version picker">×</button>';
    picker.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      // Replay the first-visit intro when switching to a version that has one
      if (b.dataset.v === 'full' || b.dataset.v === 'signature') { try { sessionStorage.removeItem('ptc-visited'); } catch (err) {} }
      const u = new URL(location.href);
      u.searchParams.set('motion', b.dataset.v);
      u.hash = '';
      location.href = u.href;
    });
    body.appendChild(picker);
  }

  if (!motion) return;

  /* ======================= GSAP-driven motion ======================= */

  // Scroll velocity, shared by the marquees and skewing images
  let velocity = 0;
  let lastScroll = window.scrollY;
  gsap.ticker.add(() => {
    const y = window.scrollY;
    velocity += (y - lastScroll - velocity) * 0.2;
    lastScroll = y;
  });

  // Tracks whether an element is on screen, so per-frame effects can rest when it isn't
  const onScreen = (el) => {
    const state = { visible: false };
    new IntersectionObserver(([e]) => (state.visible = e.isIntersecting), { rootMargin: '100px 0px' }).observe(el);
    return state;
  };
  // Only restart a smoothing tween when the target value actually moves
  const settle = (fn, step) => {
    let last = 0;
    return (v) => {
      v = Math.round(v / step) * step;
      if (v !== last) fn((last = v));
    };
  };

  // Marquees: drift, speed up and lean with the scroll, reverse on scroll-up
  $$('.marquee__track').forEach((track) => {
    let x = 0, dir = 1, half = track.scrollWidth / 2;
    window.addEventListener('resize', () => (half = track.scrollWidth / 2));
    const seen = onScreen(track.parentElement);
    const setX = gsap.quickSetter(track, 'x', 'px');
    const skew = settle(gsap.quickTo(track, 'skewX', { duration: 0.6, ease: 'power3' }), 0.25);
    gsap.ticker.add((time, delta) => {
      if (!seen.visible) return;
      if (FX.lean && Math.abs(velocity) > 0.6) dir = velocity > 0 ? 1 : -1;
      x -= (0.055 * delta + (FX.lean ? Math.abs(velocity) * 0.7 : 0)) * dir;
      if (x <= -half) x += half;
      if (x > 0) x -= half;
      setX(x);
      if (FX.lean) skew(gsap.utils.clamp(-14, 14, -velocity * 0.45));
    });
  });

  // Images that lean with fast scrolling
  if (FX.lean) $$('[data-skew]').forEach((el) => {
    const seen = onScreen(el);
    const skew = settle(gsap.quickTo(el, 'skewY', { duration: 0.6, ease: 'power3' }), 0.1);
    gsap.ticker.add(() => seen.visible && skew(gsap.utils.clamp(-5, 5, velocity * 0.12)));
  });

  // Headings: characters rise out of masks as they enter
  $$('.display, [data-split]').forEach((el) => {
    if (el.classList.contains('rise')) return;
    const scrollTrigger = { trigger: el, start: 'top 87%' };
    if (FX.headings === 'chars') {
      gsap.from(splitChars(el), { yPercent: 115, rotate: 8, duration: 1.2, ease: 'expo.out', stagger: 0.016, scrollTrigger });
    } else if (FX.headings === 'lines') {
      gsap.from(splitLines(el), { yPercent: 105, duration: 1.3, ease: 'expo.out', stagger: 0.1, scrollTrigger });
    } else {
      gsap.from(el, { opacity: 0, y: 14, duration: 1, ease: 'power2.out', scrollTrigger });
    }
  });

  // Generic fade-up reveals, batched so siblings stagger
  ScrollTrigger.batch('[data-reveal]', {
    start: 'top 89%',
    onEnter: (els) => gsap.to(els, FX.reveals === 'soft'
      ? { opacity: 1, y: 0, duration: 0.9, ease: 'power2.out', stagger: 0.06, overwrite: true }
      : { opacity: 1, y: 0, duration: 1.2, ease: 'expo.out', stagger: 0.09, overwrite: true }),
  });

  // Statements light up word by word as you read
  if (FX.words) $$('[data-words]').forEach((el) => {
    el.innerHTML = el.textContent.trim().split(/\s+/).map((w) => `<span class="w">${w}</span>`).join(' ');
    gsap.to($$('.w', el), {
      opacity: 1, stagger: 0.1, ease: 'none',
      scrollTrigger: { trigger: el, start: 'top 80%', end: 'bottom 45%', scrub: true },
    });
  });

  // Hero (home): photo sinks, copy lifts away
  if ($('.hero') && FX.heroScroll !== 'none') {
    gsap.to('.hero__media', { yPercent: FX.heroScroll === 'all' ? 18 : 10, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
    if (FX.heroScroll === 'all') {
      gsap.to('.hero__content', { yPercent: -30, opacity: 0, ease: 'none', scrollTrigger: { trigger: '.hero', start: 'top top', end: 'bottom top', scrub: true } });
      gsap.to('.seal__ring', { rotate: 540, ease: 'none', scrollTrigger: { start: 0, end: 'max', scrub: 1 } });
    }
  }

  // Inner-page heroes
  if (FX.heroScroll !== 'none') $$('.page-hero').forEach((hero) => {
    const media = $('.page-hero__media', hero);
    if (media) gsap.to(media, { yPercent: FX.heroScroll === 'all' ? 16 : 9, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true } });
    if (FX.heroScroll !== 'all') return;
    gsap.to($('.container', hero), { yPercent: -18, opacity: 0, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true } });
    const giant = $('.page-hero__giant', hero);
    if (giant) gsap.to(giant, { xPercent: -12, ease: 'none', scrollTrigger: { trigger: hero, start: 'top top', end: 'bottom top', scrub: true } });
  });

  // Parallax images inside their frames
  if (FX.parallax) $$('[data-parallax]').forEach((img) => {
    gsap.fromTo(img, { yPercent: -12 }, {
      yPercent: 0, ease: 'none',
      scrollTrigger: { trigger: img.parentElement, start: 'top bottom', end: 'bottom top', scrub: true },
    });
  });

  // Photo strips slide sideways with scroll
  if (FX.parallax) $$('.strip__row').forEach((row) => {
    const dir = Number(row.dataset.dir || -1);
    gsap.fromTo(row, { x: () => (dir > 0 ? -(row.scrollWidth - window.innerWidth) * 0.6 : 0) }, {
      x: () => (dir > 0 ? 0 : -(row.scrollWidth - window.innerWidth) * 0.6), ease: 'none',
      scrollTrigger: { trigger: row, start: 'top bottom', end: 'bottom top', scrub: true, invalidateOnRefresh: true },
    });
  });

  // Outline "125" fills with gold as you scroll past
  if (FX.setPieces) $$('.outline-num').forEach((el) => {
    gsap.to(el, { backgroundSize: '100% 100%', ease: 'none', scrollTrigger: { trigger: el, start: 'top 80%', end: 'bottom 35%', scrub: true } });
  });

  // Quote marks drift
  if (FX.lean) $$('.quote__mark').forEach((m) => gsap.from(m, { y: 70, rotate: -14, scrollTrigger: { trigger: m, start: 'top bottom', end: 'center center', scrub: true } }));

  // Process line draws across the steps
  if (FX.setPieces) $$('.process__line').forEach((l) => gsap.to(l, { scaleX: 1, ease: 'none', scrollTrigger: { trigger: l.parentElement, start: 'top 75%', end: 'bottom 55%', scrub: true } }));

  // Photo trail: scrolling (or moving the cursor) flips through Tower's photographs in order
  if (FX.setPieces) $$('[data-trail]').forEach((sec) => {
    const stage = $('.trail__stage', sec);
    const label = $('.trail__now', sec);
    const photos = sec.dataset.trail.split(';').map((item) => {
      const [src, year, name] = item.split('|').map((x) => x.trim());
      return { src, year, name };
    });
    new IntersectionObserver((entries, io) => {
      if (!entries[0].isIntersecting) return;
      io.disconnect();
      photos.forEach((p) => {
        const im = new Image();
        im.src = p.src;
        im.decode().catch(() => {});
      });
    }, { rootMargin: '150% 0px' }).observe(sec);
    let z = 1, shown = -1, next = 0, px = null, py = null, mx = -999, my = -999;
    const show = (k, x, y) => {
      const p = photos[k];
      const im = document.createElement('img');
      im.className = 'trail__img';
      im.alt = '';
      im.decoding = 'async';
      im.src = p.src;
      stage.appendChild(im);
      gsap.set(im, { x, y, xPercent: -50, yPercent: -50, zIndex: z++, rotate: gsap.utils.random(-12, 12), scale: 0.3, opacity: 0 });
      gsap.timeline({ onComplete: () => im.remove() })
        .to(im, { scale: 1, opacity: 1, duration: 0.5, ease: 'expo.out' })
        .to(im, { scale: 0.55, opacity: 0, y: y + 80, rotate: '+=10', duration: 0.9, ease: 'power3.in' }, '+=0.7');
      label.textContent = p.year;
      gsap.fromTo(label, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: 0.4, overwrite: true });
    };
    // Drop the next photo under the cursor if it's over the section, otherwise along a gentle path
    const spot = (t) => {
      const r = sec.getBoundingClientRect();
      if (px !== null && px >= r.left && px <= r.right && py >= r.top && py <= r.bottom) {
        return [px - r.left + gsap.utils.random(-40, 40), py - r.top + gsap.utils.random(-30, 30)];
      }
      return [sec.offsetWidth * (0.18 + 0.64 * t) + gsap.utils.random(-50, 50), sec.offsetHeight * (0.5 + Math.sin(t * Math.PI * 3) * 0.24)];
    };
    window.addEventListener('pointermove', (e) => { px = e.clientX; py = e.clientY; }, { passive: true });
    // Pinned while you scroll through it: each step of the scroll brings up the next photo
    ScrollTrigger.create({
      trigger: sec, start: 'top top', end: '+=160%', pin: true, refreshPriority: 1,
      onUpdate: (self) => {
        const k = Math.min(photos.length - 1, Math.floor(self.progress * photos.length));
        if (k === shown) return;
        shown = next = k;
        show(k, ...spot(self.progress));
      },
    });
    sec.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'mouse') return;
      const r = sec.getBoundingClientRect();
      const x = e.clientX - r.left, y = e.clientY - r.top;
      if (Math.hypot(x - mx, y - my) < 100) return;
      mx = x;
      my = y;
      show(next++ % photos.length, x, y);
    });
  });
  ScrollTrigger.sort();

  // 125: "Coming soon" rises out of its masks, then the rule draws
  if (FX.setPieces) $$('.soon').forEach((sec) => {
    gsap.timeline({ scrollTrigger: { trigger: sec, start: 'top 70%' } })
      .from($$('.soon__word', sec), { yPercent: 110, rotate: 4, duration: 1.4, ease: 'expo.out', stagger: 0.14 })
      .from($('.soon__dots', sec), { opacity: 0, x: -20, duration: 0.6, ease: 'power3.out' }, '-=0.7')
      .to($('.soon__rule', sec), { scaleX: 1, duration: 1.2, ease: 'expo.inOut' }, '-=0.6');
  });

  // 125: zoom out of the clubhouse photo into the numerals
  const ah = $('.anniv-hero');
  if (ah && FX.setPieces) {
    gsap.timeline({ scrollTrigger: { trigger: ah, start: 'top top', end: '+=170%', pin: true, scrub: 1 } })
      .to('.anniv-hero__intro', { opacity: 0, y: -80, duration: 0.25 }, 0)
      .to('.anniv-hero__scroll', { opacity: 0, duration: 0.1 }, 0)
      // Phones start the zoom smaller: a 5.5x photo-filled numeral is too heavy for a phone to draw
      .fromTo('.anniv-hero__num', { scale: desktop.matches && finePointer ? 5.5 : 3.2 }, { scale: 1, duration: 1, ease: 'power2.inOut' }, 0)
      .to('.anniv-hero__photo', { opacity: 0, duration: 0.45 }, 0.1)
      .to('.anniv-hero__glow', { opacity: 1, duration: 0.5 }, 0.5)
      .fromTo('.anniv-hero__after', { opacity: 0, y: 40 }, { opacity: 1, y: 0, duration: 0.3 }, 0.78);
  }

  // History timeline: pin and scroll sideways (desktop)
  const mm = gsap.matchMedia();
  if (FX.setPieces) mm.add('(min-width: 901px)', () => {
    $$('.timeline').forEach((tl) => {
      const track = $('.timeline__track', tl);
      const distance = () => track.scrollWidth - window.innerWidth;
      const tween = gsap.to(track, {
        x: () => -distance(), ease: 'none',
        scrollTrigger: { trigger: tl, start: 'top top', end: () => `+=${distance()}`, pin: $('.timeline__pin', tl), scrub: 1, invalidateOnRefresh: true, anticipatePin: 1 },
      });
      gsap.to($('.timeline__progress span', tl), { scaleX: 1, ease: 'none', scrollTrigger: { trigger: tl, start: 'top top', end: () => `+=${distance()}`, scrub: true } });
      $$('.era', tl).forEach((card) => {
        gsap.from(card, {
          opacity: 0.2, y: 60, rotate: 3, scale: 0.94, ease: 'none',
          scrollTrigger: { trigger: card, containerAnimation: tween, start: 'left 100%', end: 'left 70%', scrub: true },
        });
      });
    });

    // Archive photos fly out of a stack, then can be dragged around
    $$('[data-scatter]').forEach((wrap) => {
      const cards = $$('.polaroid', wrap);
      gsap.from(cards, {
        x: (i, el) => wrap.offsetWidth / 2 - el.offsetLeft - el.offsetWidth / 2,
        y: (i, el) => wrap.offsetHeight / 2 - el.offsetTop - el.offsetHeight / 2,
        rotate: (i) => (i % 2 ? 14 : -14), scale: 0.7, opacity: 0,
        duration: 1.5, ease: 'expo.out', stagger: 0.08,
        scrollTrigger: { trigger: wrap, start: 'top 70%' },
      });
      let z = 10;
      cards.forEach((card) => {
        card.addEventListener('pointerdown', (e) => {
          e.preventDefault();
          card.setPointerCapture(e.pointerId);
          card.classList.add('is-dragging');
          card.style.zIndex = ++z;
          const sx = e.clientX, sy = e.clientY;
          const ox = gsap.getProperty(card, 'x'), oy = gsap.getProperty(card, 'y');
          gsap.to(card, { scale: 1.07, rotate: 0, duration: 0.4, ease: 'power3.out' });
          const move = (ev) => gsap.to(card, { x: ox + ev.clientX - sx, y: oy + ev.clientY - sy, duration: 0.25, ease: 'power3.out' });
          const up = () => {
            card.classList.remove('is-dragging');
            gsap.to(card, { scale: 1, rotate: gsap.utils.random(-9, 9), duration: 1, ease: 'elastic.out(1, 0.5)' });
            card.removeEventListener('pointermove', move);
            card.removeEventListener('pointerup', up);
            card.removeEventListener('pointercancel', up);
          };
          card.addEventListener('pointermove', move);
          card.addEventListener('pointerup', up);
          card.addEventListener('pointercancel', up);
        });
      });
    });
  });

  /* ---------- Pointer niceties (desktop only) ---------- */
  if (!finePointer) return;

  // Magnetic buttons
  if (FX.pointer) $$('.magnetic').forEach((btn) => {
    const mx = gsap.quickTo(btn, 'x', { duration: 0.6, ease: 'power3.out' });
    const my = gsap.quickTo(btn, 'y', { duration: 0.6, ease: 'power3.out' });
    let box = null;
    btn.addEventListener('mouseenter', () => (box = btn.getBoundingClientRect()));
    btn.addEventListener('mousemove', (e) => {
      const r = box || btn.getBoundingClientRect();
      mx((e.clientX - r.left - r.width / 2) * 0.25);
      my((e.clientY - r.top - r.height / 2) * 0.35);
    });
    btn.addEventListener('mouseleave', () => {
      box = null;
      gsap.to(btn, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, 0.4)', overwrite: true });
    });
  });

  // 3D tilt cards
  if (FX.pointer) $$('.tilt').forEach((card) => {
    card.addEventListener('mousemove', (e) => {
      const r = card.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width - 0.5;
      const py = (e.clientY - r.top) / r.height - 0.5;
      card.style.transform = `rotateY(${px * 8}deg) rotateX(${-py * 8}deg) translateY(-6px)`;
    });
    card.addEventListener('mouseleave', () => (card.style.transform = ''));
  });

  // Hero photo follows the mouse a touch (x/y compose with the scroll yPercent)
  const heroMedia = $('.hero__media');
  if (heroMedia && FX.pointer) {
    const hx = gsap.quickTo(heroMedia, 'x', { duration: 1.4, ease: 'power3.out' });
    const hy = gsap.quickTo(heroMedia, 'y', { duration: 1.4, ease: 'power3.out' });
    $('.hero').addEventListener('mousemove', (e) => {
      hx((e.clientX / innerWidth - 0.5) * -26);
      hy((e.clientY / innerHeight - 0.5) * -18);
    });
  }

  // Hover lists: the row under the cursor stays bright, the rest dim
  $$('[data-hover-list]').forEach((list) => {
    const rows = $$('.hl__row', list);
    rows.forEach((row) => {
      row.addEventListener('mouseenter', () => {
        list.classList.add('is-hovering');
        rows.forEach((r) => r.classList.toggle('is-on', r === row));
      });
    });
    list.addEventListener('mouseleave', () => {
      list.classList.remove('is-hovering');
      rows.forEach((r) => r.classList.remove('is-on'));
    });
  });
})();
