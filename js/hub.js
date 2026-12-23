/* Members' hub: NetID sign-in, the member tools (room bookings, party guest list, meal check-in soon)
   and the club calendar. Signs in through ptcCall in js/config.js; the tool links are PTC_LINKS there,
   and the calendar is data/calendar.json (made by tools/calendar.py).
   Also runs the bicker meal sign-up on the Join page. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);

  /* ---------- Dates (always Princeton time) ---------- */
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' }).format(new Date());
  const utc = (d) => new Date(d + 'T12:00:00Z');
  const fmt = (d, o) => utc(d).toLocaleDateString('en-US', Object.assign({ timeZone: 'UTC' }, o));
  const fmtDay = (d) => fmt(d, { weekday: 'short', month: 'short', day: 'numeric' });
  function fmtTime(hm) {
    let [h, m] = hm.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    return (m ? h + ':' + String(m).padStart(2, '0') : String(h)) + ' ' + ap;
  }
  function range(s, e) {
    if (!s) return 'All day';
    const a = fmtTime(s);
    const b = e ? fmtTime(e) : '';
    if (!b || b === a) return a;
    const [at, ap] = a.split(' ');
    const [bt, bp] = b.split(' ');
    return ap === bp ? `${at}–${bt} ${bp}` : `${a} – ${b}`;
  }

  const ERR = {
    'signed-out': 'Your sign-in expired. Please sign in again.',
    'bad-login': 'Princeton’s sign-in didn’t go through. Please try again.',
    'slow-down': 'Too many tries. Please wait a few minutes.',
    network: 'Couldn’t reach the club’s server. Check your connection and try again.',
    offline: 'Member sign-in isn’t connected yet.',
    setup: 'Member sign-in isn’t set up yet.',
    full: 'That one just filled up.',
    already: 'You’re already signed up for that.',
    closed: 'Sign-ups for that have closed.',
    missing: 'Please fill in every field.',
    'bad-email': 'Please check the email address.',
    'bad-netid': 'Please check the NetID.',
    'not-found': 'That has changed since you loaded the page. Please try again.',
  };

  /* ---------- Toast ---------- */
  let toastEl;
  function toast(msg, bad) {
    if (!toastEl) {
      toastEl = document.createElement('div');
      toastEl.className = 'hub-toast';
      toastEl.setAttribute('role', 'status');
      document.body.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.classList.toggle('is-bad', !!bad);
    toastEl.classList.add('is-on');
    clearTimeout(toastEl._t);
    toastEl._t = setTimeout(() => toastEl.classList.remove('is-on'), bad ? 6000 : 4000);
  }
  const fail = (err) => toast(ERR[err && err.code] || 'Something went wrong. Please try again.', true);
  const relayout = () => window.ScrollTrigger && setTimeout(() => window.ScrollTrigger.refresh(), 60);

  /* ======================================================================
     Members page
     ====================================================================== */
  const root = $('[data-hub]');
  if (root) members();

  function members() {
    /* ---------- Session: the token, plus the member's name so the welcome shows at once ---------- */
    const read = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
    const write = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch (e) {} };
    let token = read('ptc-token');
    let me = null; // { name, netid }
    try { me = token ? JSON.parse(read('ptc-me') || 'null') : null; } catch (e) { me = null; }
    let pending = false; // swapping Princeton's ticket for a session
    let note = null; // { text, bad }: shown under both sign-in buttons

    function setMe(m) {
      me = m;
      write('ptc-me', m ? JSON.stringify(m) : '');
      paint();
    }
    function signOut() {
      const t = token;
      token = '';
      write('ptc-token', '');
      setMe(null);
      if (t) window.ptcCall({ action: 'logout', token: t }).catch(() => {});
    }
    function check() {
      return window.ptcCall({ action: 'me', token }).then(
        (res) => setMe({ name: res.me.name || res.me.netid, netid: res.me.netid }),
        (err) => {
          if (err.code === 'signed-out') { signOut(); setMsg(ERR['signed-out'], true); }
          else if (!me) fail(err);
        });
    }

    /* ---------- Hero: "Welcome, Shaun." once signed in ---------- */
    const hero = { title: $('[data-hub-title]'), lede: $('[data-hub-lede]'), row: $('[data-hub-hero]') };
    const plain = { title: hero.title.innerHTML, lede: hero.lede.innerHTML, row: hero.row.innerHTML };
    const greeting = () => { const h = new Date().getHours(); return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'; };
    function paintHero() {
      if (!me) {
        hero.title.innerHTML = plain.title;
        hero.lede.innerHTML = plain.lede;
        hero.row.innerHTML = pending ? '<span class="signin__who">Signing you in…</span>'
          : plain.row + (note ? `<small class="${note.bad ? 'is-bad' : ''}">${esc(note.text)}</small>` : '');
        return;
      }
      const first = esc(String(me.name).trim().split(/\s+/)[0]);
      hero.title.innerHTML = `Welcome, <br /><em>${first}.</em>`;
      hero.lede.textContent = `${greeting()}, ${String(me.name).trim().split(/\s+/)[0]}. Here’s the club calendar, room bookings and the party guest list.`;
      hero.row.innerHTML = `<span class="signin__who">Signed in as <b>${esc(me.name)}</b> · ${esc(me.netid)}</span>
        <button type="button" class="btn btn--ghost" data-hub-signout><span>Sign out</span></button>`;
    }

    /* ---------- The three tools ---------- */
    const ICON = {
      rooms: '<path d="M4 21V9l8-6 8 6v12M9 21v-6h6v6" />',
      meals: '<path d="M7 3v8a2 2 0 0 0 4 0V3M9 11v10M17 3c-2 0-3 2-3 5s1 4 3 4v9" />',
      party: '<circle cx="9" cy="8" r="3" /><path d="M3 20c0-3 3-5 6-5s6 2 6 5M17 8v6M14 11h6" />',
    };
    // A Google Sheets link, plus the address that shows it inside the page
    function sheet(url) {
      const m = /docs\.google\.com\/spreadsheets\/d\/([\w-]+)/.exec(url || '');
      if (!m) return url ? { open: url, embed: '' } : null;
      const gid = /[#&?]gid=(\d+)/.exec(url);
      return { open: url, embed: `https://docs.google.com/spreadsheets/d/${m[1]}/edit?rm=minimal${gid ? '&gid=' + gid[1] + '#gid=' + gid[1] : ''}` };
    }
    // A Google Form link, plus the address that shows it inside the page
    function form(url) {
      const m = /docs\.google\.com\/forms\/d\/e\/([\w-]+)/.exec(url || '');
      return m ? { open: `https://docs.google.com/forms/d/e/${m[1]}/viewform`, embed: `https://docs.google.com/forms/d/e/${m[1]}/viewform?embedded=true` } : null;
    }
    function formBox(id, title, text, url, note, wide) {
      const f = form(url);
      if (!f) return '';
      return `<div class="box hub-form${wide ? ' hub-form--wide' : ''}" id="${id}">
        <div class="box__head"><h3>${title}</h3><a class="link-arrow" href="${esc(f.open)}" target="_blank" rel="noopener">Open in Google Forms <span>↗</span></a></div>
        <p class="hub-form__text">${text}</p>
        <div class="hub-form__frame"><iframe src="${esc(f.embed)}" title="${title} form" loading="lazy"></iframe></div>
        ${note ? `<p class="hub-form__note">${note}</p>` : ''}
      </div>`;
    }
    function card(o) {
      const inner = `<span class="tool__icon"><svg viewBox="0 0 24 24">${ICON[o.icon]}</svg></span>
        <h3>${o.title}</h3><p>${o.text}</p>`;
      if (!o.href) return `<div class="tool is-soon">${inner}<span class="pill">Coming soon</span></div>`;
      const out = /^https?:/.test(o.href);
      return `<a class="tool" href="${esc(o.href)}"${out ? ' target="_blank" rel="noopener"' : ''}>${inner}<span class="tool__go">${o.go} <span>${out ? '↗' : '↓'}</span></span></a>`;
    }
    function paintTools() {
      const links = window.PTC_LINKS || {};
      const rooms = sheet(links.rooms);
      $('[data-hub-app]', root).innerHTML = `<div class="tools">
        ${card({ icon: 'rooms', title: 'Room reservations', text: 'See what’s booked and reserve a room in the house.', href: rooms ? (rooms.embed ? '#rooms' : rooms.open) : '', go: rooms && rooms.embed ? 'Book below' : 'Open the sheet' })}
        ${card({ icon: 'meals', title: 'Meal check-in', text: 'Check in for lunch and dinner from your phone.' })}
        ${card({ icon: 'party', title: 'Party guest list', text: 'Put a friend on the list for the next party.', href: links.partyGuests, go: 'Open the form' })}
      </div>
      ${rooms && rooms.embed ? `<div class="box rooms" id="rooms">
        <div class="box__head"><h3>Room reservations</h3><a class="link-arrow" href="${esc(rooms.open)}" target="_blank" rel="noopener">Open in Google Sheets <span>↗</span></a></div>
        <div class="rooms__frame"><iframe src="${esc(rooms.embed)}" title="Room reservation sheet" loading="lazy"></iframe></div>
      </div>` : ''}
      <div class="hub-forms">
        ${formBox('suggestions', 'Suggestions box', 'Ideas for events, food or the house? Tell the officers.', links.suggestions)}
        ${formBox('tech', 'Tech requests', 'Something broken on the website or a tool you’d like? Send it to the Technology Chair.', links.techRequests, `This form needs a Google sign-in. If it won’t load here, <a href="${esc(links.techRequests)}" target="_blank" rel="noopener">open it in Google Forms</a>.`)}
        ${formBox('confessions', 'Tower Confessions', 'Got a Tower secret? Send it in. The form doesn’t ask for your name or email.', links.confessions, '', true)}
      </div>`;
    }

    function paint() {
      paintHero();
      $('[data-hub-gate]', root).hidden = !!me;
      const app = $('[data-hub-app]', root);
      app.hidden = !me;
      if (me && !app.firstChild) paintTools();
      if (!me) app.innerHTML = '';
      calendar(!!me);
      relayout();
    }
    function setMsg(text, bad) {
      note = text ? { text, bad: !!bad } : null;
      const m = $('[data-hub-msg]', root);
      m.textContent = text;
      m.classList.toggle('is-bad', !!bad);
      paintHero();
    }

    /* ---------- Club calendar ---------- */
    const cal = { el: $('[data-cal]'), events: null, month: '', loading: false };
    const monthOf = (d) => d.slice(0, 7);
    function months() {
      const set = new Set(cal.events.map((e) => monthOf(e.d)));
      set.add(monthOf(today()));
      return Array.from(set).sort();
    }
    function calendar(show) {
      if (!cal.el) return;
      cal.el.hidden = !show;
      if (!show || cal.events || cal.loading) return;
      cal.loading = true;
      fetch('data/calendar.json', { cache: 'no-cache' }).then((r) => r.json()).then((data) => {
        cal.events = data.events || [];
        cal.month = monthOf(today());
        paintCalendar();
      }, () => {
        $('[data-cal-list]', cal.el).innerHTML = '<li class="cal__empty">Couldn’t load the calendar. Refresh the page to try again.</li>';
      }).then(() => { cal.loading = false; relayout(); });
    }
    function paintCalendar() {
      const all = months();
      const at = all.indexOf(cal.month);
      const [y, m] = cal.month.split('-');
      $('[data-cal-title]', cal.el).innerHTML = `${fmt(cal.month + '-15', { month: 'long' })} <em>${y}</em>`;
      $('[data-cal-step="-1"]', cal.el).disabled = at <= 0;
      $('[data-cal-step="1"]', cal.el).disabled = at >= all.length - 1;
      const strip = $('[data-cal-months]', cal.el);
      strip.innerHTML = all.map((k) => `<button type="button" role="tab" aria-selected="${k === cal.month}" data-cal-month="${k}">${fmt(k + '-15', { month: 'short' })} <small>’${k.slice(2, 4)}</small></button>`).join('');
      const on = $('[aria-selected="true"]', strip);
      if (on) strip.scrollLeft = on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2; // only the strip moves, never the page

      const t = today();
      const days = {};
      cal.events.filter((e) => monthOf(e.d) === cal.month).forEach((e) => (days[e.d] = days[e.d] || []).push(e));
      const keys = Object.keys(days).sort();
      $('[data-cal-list]', cal.el).innerHTML = keys.length ? keys.map((d) => `<li class="cal__day${d === t ? ' is-today' : ''}${d < t ? ' is-past' : ''}">
          <span class="cal__date"><b>${Number(d.slice(8))}</b><small>${d === t ? 'Today' : fmt(d, { weekday: 'short' })}</small></span>
          <ul class="cal__events">${days[d].map((e) => `<li>
            <span class="cal__time">${e.to ? 'Until ' + esc(fmtDay(e.to)) : range(e.s, e.e)}</span>
            <div><h4>${esc(e.t)}</h4>${e.p ? `<p>${esc(e.p)}</p>` : ''}</div></li>`).join('')}</ul></li>`).join('')
        : `<li class="cal__empty">Nothing on the calendar in ${fmt(cal.month + '-15', { month: 'long' })}${Number(m) >= 6 && Number(m) <= 8 ? '. Enjoy the summer.' : ' yet.'}</li>`;
      relayout();
    }
    if (cal.el) {
      cal.el.addEventListener('click', (e) => {
        const step = e.target.closest('[data-cal-step]');
        const pick = e.target.closest('[data-cal-month]');
        if (!cal.events || (!step && !pick)) return;
        const all = months();
        cal.month = pick ? pick.dataset.calMonth : all[Math.min(all.length - 1, Math.max(0, all.indexOf(cal.month) + Number(step.dataset.calStep)))];
        paintCalendar();
      });
    }

    /* ---------- Signing in and out ---------- */
    document.addEventListener('click', (e) => {
      if (e.target.closest('[data-hub-signin]')) {
        e.preventDefault();
        location.href = window.PTC_CAS + '/login?service=' + encodeURIComponent(window.PTC_SERVICE);
      } else if (e.target.closest('[data-hub-signout]')) {
        e.preventDefault();
        signOut();
        toast('Signed out.');
      }
    });

    const ticket = new URLSearchParams(location.search).get('ticket');
    if (ticket) {
      // Princeton sent the member back with a one-time ticket: swap it for a session
      history.replaceState(null, '', location.pathname + location.hash);
      pending = true;
      paint();
      window.ptcCall({ action: 'login', ticket, service: window.PTC_SERVICE }).then((res) => {
        if (!res.token) {
          pending = false;
          setMsg(`You signed in as ${res.netid}, but that NetID isn’t on the member list yet. Ask the technology chair to add you.`, true);
          return paint();
        }
        token = res.token;
        write('ptc-token', token);
        return check().then(() => { pending = false; paint(); });
      }, (err) => { pending = false; setMsg(ERR[err.code] || ERR['bad-login'], true); paint(); });
    } else {
      paint();
      if (token) check();
    }
  }

  /* ======================================================================
     Join page: bicker meal sign-up
     ====================================================================== */
  const bm = $('[data-bicker-meals]');
  if (bm && window.PTC_API) {
    const form = $('form', bm);
    const busy = (on) => $$('button', form).forEach((b) => (b.disabled = on));
    const show = (list) => {
      if (!list || !list.length) return;
      bm.hidden = false;
      form.elements.id.innerHTML = '<option value="" disabled selected></option>' + list.map((o) => `<option value="${esc(o.id)}" ${o.left ? '' : 'disabled'}>${fmtDay(o.date)} · ${esc(cap(o.meal))}${o.note ? ' · ' + esc(o.note) : ''} (${o.left ? o.left + ' left' : 'full'})</option>`).join('');
      relayout();
    };
    window.ptcCall({ action: 'public' }).then((res) => show(res.bickerMeals), () => {});
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const bad = $$('[required]', form).filter((i) => !String(i.value).trim());
      $$('.field', form).forEach((x) => x.classList.remove('is-error'));
      bad.forEach((i) => i.closest('.field').classList.add('is-error'));
      if (bad.length) return;
      busy(true);
      window.ptcCall(Object.assign({ action: 'bicker-meal-signup' }, Object.fromEntries(new FormData(form)))).then((res) => {
        toast('You’re signed up. See you at Tower!');
        form.elements.id.value = '';
        show(res.bickerMeals);
      }, fail).then(() => busy(false));
    });
  }
})();
