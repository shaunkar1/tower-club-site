/* Members' hub: NetID sign-in and the member tools (meals, guests, rooms, events, requests, bicker,
   and the staff screens). Talks to the club's Apps Script server through ptcCall in js/config.js.
   Also fills the club calendar, and the bicker meal sign-up on the Join page. */
(function () {
  'use strict';
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = (s) => String(s || '').charAt(0).toUpperCase() + String(s || '').slice(1);

  /* ---------- Dates (always Princeton time) ---------- */
  const nyDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York' });
  const nyHour = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: 'numeric', hour12: false });
  const today = () => nyDate.format(new Date());
  const addDays = (d, n) => { const x = new Date(d + 'T12:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const fmtDay = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
  const fmtTime = (hm) => {
    if (!hm) return '';
    let [h, m] = hm.split(':').map(Number);
    const ap = h >= 12 ? 'pm' : 'am';
    h = h % 12 || 12;
    return h + ':' + String(m).padStart(2, '0') + ' ' + ap;
  };
  const span = (a, b) => (a ? fmtTime(a) + (b ? ' – ' + fmtTime(b) : '') : '');

  const ERR = {
    'signed-out': 'Your sign-in expired. Please sign in again.',
    forbidden: 'You don’t have access to that.',
    'members-only': 'That’s only for members signed in with a NetID.',
    full: 'That one just filled up.',
    already: 'You’re already signed up for that.',
    closed: 'Sign-ups for that have closed.',
    'not-open': 'Sign-ups for that week haven’t opened yet.',
    'no-meal': 'There’s no meal then.',
    'guest-limit': 'You’ve reached your guest limit for that week.',
    'contact-admin': 'Something went wrong. Please contact the dining manager.',
    'meals-blocked': 'Meal sign-ups are turned off for your account. Please contact the dining manager.',
    'too-far': 'That’s too far ahead.',
    'bad-time': 'Check the start and end times.',
    past: 'That time has already passed.',
    taken: 'That room is already booked then.',
    'rca-limit': 'They’ve reached their meal limit for this week.',
    missing: 'Please fill in every field.',
    'bad-code': 'That name and code don’t match.',
    'slow-down': 'Too many tries. Please wait a few minutes.',
    'bad-login': 'Princeton’s sign-in didn’t go through. Please try again.',
    'not-found': 'That has changed since you loaded the page. Please try again.',
    'bad-email': 'Please check the email address.',
    'bad-netid': 'Please check the NetID.',
    limit: 'You’ve signed up for as many as you can.',
    nothing: 'There’s no one to assign yet.',
    network: 'Couldn’t reach the club’s server. Check your connection and try again.',
    offline: 'Member tools aren’t connected yet.',
    setup: 'Member tools aren’t set up yet.',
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

  /* ---------- Session ---------- */
  const KEY = 'ptc-token';
  const store = {
    get() { try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; } },
    set(v) { try { if (v) localStorage.setItem(KEY, v); else localStorage.removeItem(KEY); } catch (e) {} },
  };
  let token = store.get();
  let S = null; // what the server says about the signed-in person
  function call(action, body) {
    return window.ptcCall(Object.assign({ action, token }, body || {})).catch((err) => {
      if (err.code === 'signed-out') signedOut();
      throw err;
    });
  }
  function signedOut() {
    token = '';
    S = null;
    store.set('');
    Object.keys(view).forEach((k) => (view[k] = null));
    paint();
  }

  /* ======================================================================
     Members page
     ====================================================================== */
  const root = $('[data-hub]');
  let tab = '';
  let open = ''; // which inline form is showing
  const view = { checkin: null, approvals: null, door: null, results: null };
  const loading = {};
  const ui = { ciDate: today(), ciMeal: Number(nyHour.format(new Date())) < 15 ? 'lunch' : 'dinner', doorId: '', doorQ: '', round: '' };

  function tabsFor() {
    if (!S) return [];
    const t = [];
    const can = (r) => S.can.indexOf(r) >= 0;
    if (S.me.netid) t.push(['meals', 'Meals'], ['family', 'Family & professors'], ['rooms', 'Rooms'], ['events', 'Events'], ['ask', 'Ask']);
    if (S.me.netid && S.bicker && S.bicker.people.length) t.push(['bicker', 'Bicker']);
    if (can('checker')) t.push(['checkin', 'Meal check-in']);
    if (can('dining') || can('rooms')) t.push(['approvals', 'Approvals']);
    if (can('door')) t.push(['door', 'Door list']);
    if (can('bicker')) t.push(['results', 'Bicker results']);
    return t;
  }

  /* ---------- Meals ---------- */
  function mealsPanel() {
    const g = S.guestWeeks || [];
    const allowance = g.length && g[0].limit ? `Guests: ${g[0].used} of ${g[0].limit} this week · ${g[1].used} of ${g[1].limit} next` : '';
    let h = `<div class="box"><div class="box__head"><h3>Meals</h3><span>${esc(allowance)}</span></div>`;
    if (S.me.blocked) h += `<p class="hub-alert">${ERR['meals-blocked']}</p>`;
    h += '<p class="hub-hint">One spot covers you and a guest. Sign up any time before the meal starts. You can change your guest or cancel until it ends.</p>';
    if (!S.meals.length) return h + '<p class="hub-empty">No meals are scheduled right now.</p></div>';
    const days = {};
    S.meals.forEach((m) => (days[m.date] = days[m.date] || []).push(m));
    Object.keys(days).forEach((d) => {
      h += `<div class="meal-day"><h4>${d === today() ? 'Today · ' : ''}${fmtDay(d)}</h4>${days[d].map(mealRow).join('')}</div>`;
    });
    return h + '</div>';
  }
  function mealRow(m) {
    const key = `meal:${m.date}:${m.meal}`;
    const mine = m.mine;
    let status;
    let act = '';
    if (mine) {
      status = `<span class="pill pill--ok">You’re in${mine.guest ? ' + ' + esc(mine.guest) : ''}</span>`;
      act = `<button class="mini" data-do="toggle" data-key="${key}">${mine.guest ? 'Change guest' : 'Add guest'}</button><button class="mini mini--ghost" data-do="meal-cancel" data-id="${esc(mine.id)}">Cancel</button>`;
    } else if (m.started) status = '<span class="pill">Started</span>';
    else if (!m.open) status = '<span class="pill">Not open yet</span>';
    else if (m.left <= 0) status = '<span class="pill pill--full">Full</span>';
    else {
      status = `<span class="pill">${m.left} of ${m.spots} left</span>`;
      if (!S.me.blocked) act = `<button class="mini mini--ink" data-do="toggle" data-key="${key}">Sign up</button>`;
    }
    const form = open === key
      ? `<form class="meal-form" data-submit="${mine ? 'meal-guest' : 'meal-signup'}" data-id="${mine ? esc(mine.id) : ''}" data-date="${m.date}" data-meal="${m.meal}">
          <label class="field"><input name="guest" maxlength="80" placeholder=" " autocomplete="off" value="${mine ? esc(mine.guest) : ''}" /><span>Guest’s full name (leave blank if none)</span></label>
          <button class="mini mini--ink" type="submit">${mine ? 'Save' : 'Confirm'}</button>
        </form>`
      : '';
    return `<div class="meal-row${mine ? ' is-mine' : ''}">
      <div class="meal-row__what"><b>${m.meal === 'lunch' ? 'Lunch' : 'Dinner'}</b><small>${span(m.start, m.end)}${m.note ? ' · ' + esc(m.note) : ''}</small></div>
      ${status}<div class="meal-row__act">${act}</div>${form}</div>`;
  }

  /* ---------- Family & professors ---------- */
  function familyPanel() {
    const t = today();
    const mine = S.famprof || [];
    return `<div class="hub-split">
      <form class="box hub-form" data-submit="famprof">
        <div class="box__head"><h3>Bring family or a professor</h3></div>
        <p class="hub-hint">These guests don’t use a meal spot or your weekly guest allowance. The dining manager approves each request, and you’ll get an email.</p>
        <div class="field-row">
          <label class="field"><input type="date" name="date" required min="${t}" max="${addDays(t, S.requestDaysAhead || 90)}" /><span>Day</span></label>
          <label class="field field--select"><select name="meal" required><option value="lunch">Lunch</option><option value="dinner">Dinner</option></select><span>Meal</span></label>
        </div>
        <div class="field-row">
          <label class="field field--select"><select name="type" data-change="famtype"><option value="family">Family</option><option value="professor">Professor</option></select><span>Guest type</span></label>
          <label class="field"><input type="number" name="count" min="1" max="8" value="1" required placeholder=" " /><span>How many guests</span></label>
        </div>
        <label class="field"><textarea name="guests" required maxlength="300" placeholder=" "></textarea><span>Guest names</span></label>
        <label class="field" data-relationship><input name="relationship" maxlength="80" required placeholder=" " /><span>How they’re related to you</span></label>
        <button class="btn btn--ink" type="submit"><span>Send request</span></button>
      </form>
      <div class="box"><div class="box__head"><h3>Your requests</h3></div>
        ${mine.length ? `<ul class="hub-list">${mine.map((r) => `<li>
          <div><b>${fmtDay(r.date)} · ${cap(r.meal)}</b><small>${esc(r.guests)} · ${r.count} ${esc(r.type)}</small></div>
          <span class="pill pill--${esc(r.status)}">${esc(cap(r.status))}</span>
          <button class="mini mini--ghost" data-do="famprof-cancel" data-id="${esc(r.id)}">Cancel</button></li>`).join('')}</ul>` : '<p class="hub-empty">No upcoming requests.</p>'}
      </div></div>`;
  }

  /* ---------- Rooms ---------- */
  function roomsPanel() {
    const rooms = S.rooms || [];
    if (!rooms.length) return '<div class="box"><div class="box__head"><h3>Rooms</h3></div><p class="hub-empty">Room reservations haven’t been set up yet.</p></div>';
    const name = (id) => (rooms.find((r) => r.id === id) || {}).name || id;
    const byDay = {};
    (S.bookings || []).forEach((b) => (byDay[b.date] = byDay[b.date] || []).push(b));
    const t = today();
    return `<div class="hub-split">
      <form class="box hub-form" data-submit="room">
        <div class="box__head"><h3>Book a room</h3></div>
        <label class="field field--select"><select name="room" required><option value="" disabled selected></option>${rooms.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}${r.capacity ? ' (up to ' + esc(r.capacity) + ')' : ''}</option>`).join('')}</select><span>Room</span></label>
        <label class="field"><input type="date" name="date" required min="${t}" max="${addDays(t, 180)}" /><span>Day</span></label>
        <div class="field-row">
          <label class="field"><input type="time" name="start" required step="900" /><span>From</span></label>
          <label class="field"><input type="time" name="end" required step="900" /><span>Until</span></label>
        </div>
        <label class="field"><input name="purpose" required maxlength="200" placeholder=" " /><span>What it’s for</span></label>
        <button class="btn btn--ink" type="submit"><span>Request room</span></button>
        ${rooms.some((r) => r.about) ? `<ul class="hub-rooms">${rooms.filter((r) => r.about).map((r) => `<li><b>${esc(r.name)}</b> ${esc(r.about)}</li>`).join('')}</ul>` : ''}
      </form>
      <div class="box"><div class="box__head"><h3>Your bookings</h3></div>
        ${(S.myRooms || []).length ? `<ul class="hub-list">${S.myRooms.map((r) => `<li>
          <div><b>${esc(name(r.room))}</b><small>${fmtDay(r.date)} · ${span(r.start, r.end)} · ${esc(r.purpose)}</small></div>
          <span class="pill pill--${esc(r.status)}">${esc(cap(r.status))}</span>
          <button class="mini mini--ghost" data-do="room-cancel" data-id="${esc(r.id)}">Cancel</button></li>`).join('')}</ul>` : '<p class="hub-empty">No upcoming bookings.</p>'}
        <div class="box__head hub-sub"><h3>Already booked</h3><span>Next two weeks</span></div>
        ${Object.keys(byDay).length ? Object.keys(byDay).sort().map((d) => `<div class="meal-day"><h4>${fmtDay(d)}</h4>${byDay[d].map((b) => `<p class="hub-slot">${esc(name(b.room))} · ${span(b.start, b.end)}${b.status === 'pending' ? ' <em>(pending)</em>' : ''}</p>`).join('')}</div>`).join('') : '<p class="hub-empty">Nothing booked yet.</p>'}
      </div></div>`;
  }

  /* ---------- Events ---------- */
  function eventsPanel() {
    const list = S.events || [];
    if (!list.length) return '<div class="box"><div class="box__head"><h3>Events</h3></div><p class="hub-empty">No events posted yet.</p></div>';
    return `<div class="box"><div class="box__head"><h3>Events</h3><span>RSVPs &amp; guest lists</span></div>${list.map(eventItem).join('')}</div>`;
  }
  function dateBlock(d) {
    const x = new Date(d + 'T12:00:00Z');
    return `<span class="agenda__date"><b>${String(x.getUTCDate()).padStart(2, '0')}</b><small>${x.toLocaleDateString('en-US', { month: 'short', timeZone: 'UTC' })}</small></span>`;
  }
  function eventItem(e) {
    let act = '';
    if (e.signups === 'rsvp') {
      const of = e.capacity ? ` of ${e.capacity}` : '';
      act = `<div class="ev__act">
        ${e.open ? `<button class="mini ${e.mine ? '' : 'mini--ink'}" data-do="rsvp" data-id="${esc(e.id)}" ${!e.mine && e.capacity && e.going >= e.capacity ? 'disabled' : ''}>${e.mine ? 'Not going' : 'I’m going'}</button>` : '<span class="pill">Sign-ups closed</span>'}
        ${e.mine ? '<span class="pill pill--ok">You’re going</span>' : ''}<span class="ev__meta">${e.going || 0}${of} going</span></div>`;
    }
    if (e.signups === 'guestlist') {
      const mine = e.myGuests || [];
      const room = mine.length < e.guestLimit;
      act = `<div class="ev__act"><span class="ev__meta">Guest list · up to ${e.guestLimit} guest${e.guestLimit === 1 ? '' : 's'} each</span></div>
        ${mine.length ? `<div class="chips">${mine.map((g) => `<span class="chip">${esc(g.guest)} <small>${esc(g.detail)}</small>${e.open ? `<button data-do="guest-remove" data-id="${esc(g.id)}" aria-label="Remove ${esc(g.guest)}">×</button>` : ''}</span>`).join('')}</div>` : ''}
        ${e.open && room ? `<form class="ev__form" data-submit="party-guest" data-id="${esc(e.id)}">
          <label class="field"><input name="guest" required maxlength="80" placeholder=" " autocomplete="off" /><span>Guest’s full name</span></label>
          <label class="field field--select"><select name="type"><option value="princeton">Princeton student</option><option value="visitor">From outside Princeton</option></select><span>Guest is</span></label>
          <label class="field"><input name="detail" required maxlength="80" placeholder=" " autocomplete="off" /><span>Their NetID, or school</span></label>
          <button class="mini mini--ink" type="submit">Add</button></form>` : ''}
        ${!e.open ? '<span class="pill">List closed</span>' : ''}`;
    }
    return `<div class="ev">${dateBlock(e.date)}<div>
      <span class="ev__tag">${esc(e.category)}${e.membersOnly ? ' · Members' : ''}</span>
      <h4>${esc(e.title)}</h4>
      <p class="ev__meta">${[span(e.start, e.end), e.place].filter(Boolean).map(esc).join(' · ')}</p>
      ${e.about ? `<p>${esc(e.about)}</p>` : ''}${act}</div></div>`;
  }

  /* ---------- Ask ---------- */
  function askPanel() {
    const to = S.contacts || [];
    if (!to.length) return '<div class="box"><div class="box__head"><h3>Ask</h3></div><p class="hub-empty">No contacts have been set up yet.</p></div>';
    return `<form class="box hub-form hub-narrow" data-submit="ask">
      <div class="box__head"><h3>Send a request</h3></div>
      <p class="hub-hint">Goes by email to the person you pick, with your name and Princeton email so they can reply.</p>
      <label class="field field--select"><select name="to" required><option value="" disabled selected></option>${to.map((c) => `<option>${esc(c)}</option>`).join('')}</select><span>To</span></label>
      <label class="field"><input name="subject" required maxlength="120" placeholder=" " /><span>Subject</span></label>
      <label class="field"><textarea name="message" required maxlength="3000" placeholder=" "></textarea><span>Message</span></label>
      <button class="btn btn--ink" type="submit"><span>Send</span></button></form>`;
  }

  /* ---------- Bicker (members' assignments) ---------- */
  function bickerPanel() {
    const b = S.bicker;
    return `<div class="box"><div class="box__head"><h3>Bicker</h3><span>${esc(b.round.name)}</span></div>
      <p class="hub-hint">Score each person you were assigned from 1 to 5. Only the bicker chairs see scores and notes. You can change a score until the round closes.</p>
      ${b.people.map((p) => `<form class="vote" data-submit="vote" data-bickeree="${esc(p.netid)}">
        <div class="vote__who"><b>${esc(p.name)}</b><small>${esc(p.class ? "'" + String(p.class).slice(-2) : '')}${p.score ? ' · scored' : ''}</small></div>
        <div class="scores" role="radiogroup" aria-label="Score for ${esc(p.name)}">${[1, 2, 3, 4, 5].map((n) => `<label><input type="radio" name="score" value="${n}" ${p.score === n ? 'checked' : ''} required /><span>${n}</span></label>`).join('')}</div>
        <label class="field vote__note"><input name="note" maxlength="500" placeholder=" " value="${esc(p.note)}" /><span>Note (optional)</span></label>
        <button class="mini mini--ink" type="submit">Save</button></form>`).join('')}</div>`;
  }

  /* ---------- Meal check-in (staff) ---------- */
  function checkinPanel() {
    const v = view.checkin;
    let h = `<div class="box"><div class="hub-controls">
      <label class="field"><input type="date" value="${ui.ciDate}" data-change="ci-date" /><span>Day</span></label>
      <div class="seg">${['lunch', 'dinner'].map((m) => `<button type="button" data-do="ci-meal" data-meal="${m}" aria-pressed="${ui.ciMeal === m}">${cap(m)}</button>`).join('')}</div>
      <button class="mini" data-do="ci-refresh">Refresh</button></div>`;
    if (!v) return h + '<p class="hub-empty">Loading…</p></div>';
    const m = v.meal;
    const ins = v.signups.filter((s) => s.checkedIn).length;
    h += `<div class="box__head"><h3>${fmtDay(m.date)} · ${cap(m.meal)}</h3><span>${m.served ? span(m.start, m.end) : 'No meal scheduled'}</span></div>`;
    if (m.note) h += `<p class="hub-hint">${esc(m.note)}</p>`;
    h += `<h4 class="hub-h4">Signed up <small>${v.signups.length} of ${m.spots} spots · ${ins} in</small></h4>`;
    h += v.signups.length ? `<ul class="hub-list">${v.signups.map((s) => `<li class="${s.checkedIn ? 'is-in' : ''}">
      <div><b>${esc(s.member)}</b><small>${s.guest ? '+ ' + esc(s.guest) : 'No guest'}${s.late ? ' · changed during the meal' : ''}</small>${s.flag ? `<span class="flag">${esc(s.flag)} (blacklist)</span>` : ''}</div>
      <span></span>${checkBtn('signup', s.id, s.checkedIn)}</li>`).join('')}</ul>` : '<p class="hub-empty">No one has signed up.</p>';
    if (v.requests.length) {
      h += `<h4 class="hub-h4">Family &amp; professors <small>approved</small></h4><ul class="hub-list">${v.requests.map((r) => `<li class="${r.checkedIn ? 'is-in' : ''}">
        <div><b>${esc(r.member)}</b><small>${esc(r.guests)} · ${r.count} ${esc(r.type)}</small>${r.flag ? `<span class="flag">${esc(r.flag)} (blacklist)</span>` : ''}</div>
        <span></span>${checkBtn('request', r.id, r.checkedIn)}</li>`).join('')}</ul>`;
    }
    if (v.rca.length) {
      h += `<h4 class="hub-h4">RCAs &amp; PAAs <small>meals this week</small></h4><ul class="hub-list">${v.rca.map((r) => {
        const max = r.count >= r.limit;
        return `<li class="${r.checkedIn ? 'is-in' : ''}"><div><b>${esc(r.name)}</b><small>${esc(r.type || 'RCA/PAA')}${max && !r.checkedIn ? ' · weekly limit reached' : ''}</small></div>
          <span class="count ${max ? 'is-max' : ''}">${r.count} / ${r.limit}</span>
          ${r.checkedIn ? `<button class="check is-on" data-do="ci" data-kind="rca" data-name="${esc(r.name)}" data-undo="1">✓ In</button>` : `<button class="check" data-do="ci" data-kind="rca" data-name="${esc(r.name)}" ${max ? 'disabled' : ''}>Check in</button>`}</li>`;
      }).join('')}</ul>`;
    }
    h += `<h4 class="hub-h4">Notes</h4>${v.notes.length ? `<ul class="hub-notes">${v.notes.map((n) => `<li>${esc(n.note)} <small>${esc(n.by)}</small></li>`).join('')}</ul>` : ''}
      <form class="meal-form" data-submit="note"><label class="field"><input name="note" required maxlength="500" placeholder=" " autocomplete="off" /><span>Add a note (door sign-ups, who still owes, …)</span></label><button class="mini mini--ink" type="submit">Add</button></form>`;
    return h + '</div>';
  }
  const checkBtn = (kind, id, on) => `<button class="check${on ? ' is-on' : ''}" data-do="ci" data-kind="${kind}" data-id="${esc(id)}" ${on ? 'data-undo="1"' : ''}>${on ? '✓ In' : 'Check in'}</button>`;

  /* ---------- Approvals (staff) ---------- */
  function approvalsPanel() {
    const v = view.approvals;
    if (!v) return '<div class="box"><p class="hub-empty">Loading…</p></div>';
    let h = '<div class="hub-split">';
    if (v.famprof) {
      h += `<div class="box"><div class="box__head"><h3>Family &amp; professors</h3><span>${v.famprof.length} waiting</span></div>${v.famprof.length ? `<ul class="hub-list">${v.famprof.map((r) => `<li>
        <div><b>${esc(r.member)}</b><small>${fmtDay(r.date)} · ${cap(r.meal)} · ${r.count} ${esc(r.type)}${r.relationship ? ' (' + esc(r.relationship) + ')' : ''}</small><small>${esc(r.guests)}</small>${r.flag ? `<span class="flag">${esc(r.flag)} (blacklist)</span>` : ''}</div>
        <button class="mini mini--ink" data-do="decide" data-what="famprof" data-id="${esc(r.id)}" data-yes="1">Approve</button>
        <button class="mini" data-do="decide" data-what="famprof" data-id="${esc(r.id)}">Deny</button></li>`).join('')}</ul>` : '<p class="hub-empty">Nothing waiting.</p>'}</div>`;
    }
    if (v.rooms) {
      h += `<div class="box"><div class="box__head"><h3>Rooms</h3><span>${v.rooms.length} waiting</span></div>${v.rooms.length ? `<ul class="hub-list">${v.rooms.map((r) => `<li>
        <div><b>${esc(r.room)}</b><small>${fmtDay(r.date)} · ${span(r.start, r.end)}</small><small>${esc(r.name)}: ${esc(r.purpose)}</small></div>
        <button class="mini mini--ink" data-do="decide" data-what="room" data-id="${esc(r.id)}" data-yes="1">Approve</button>
        <button class="mini" data-do="decide" data-what="room" data-id="${esc(r.id)}">Deny</button></li>`).join('')}</ul>` : '<p class="hub-empty">Nothing waiting.</p>'}</div>`;
    }
    return h + '</div>';
  }

  /* ---------- Party door list (staff) ---------- */
  function doorPanel() {
    const v = view.door;
    if (!v) return '<div class="box"><p class="hub-empty">Loading…</p></div>';
    if (!v.parties.length) return '<div class="box"><p class="hub-empty">No upcoming events have a guest list.</p></div>';
    const q = ui.doorQ.toLowerCase();
    const shown = v.guests.filter((g) => !q || (g.guest + ' ' + g.member + ' ' + g.detail).toLowerCase().indexOf(q) >= 0);
    const ins = v.guests.filter((g) => g.checkedIn).length;
    return `<div class="box"><div class="hub-controls">
      <label class="field field--select"><select data-change="door-party">${v.parties.map((p) => `<option value="${esc(p.id)}" ${v.event && p.id === v.event.id ? 'selected' : ''}>${fmtDay(p.date)} · ${esc(p.title)}</option>`).join('')}</select><span>Event</span></label>
      <label class="field"><input type="search" value="${esc(ui.doorQ)}" data-input="door-q" placeholder=" " autocomplete="off" /><span>Search names</span></label>
      <button class="mini" data-do="door-refresh">Refresh</button></div>
      <div class="box__head"><h3>${esc(v.event.title)}</h3><span>${ins} of ${v.guests.length} in</span></div>
      ${shown.length ? `<ul class="hub-list" data-door-list>${shown.map((g) => `<li class="${g.checkedIn ? 'is-in' : ''}">
        <div><b>${esc(g.guest)}</b><small>${g.type === 'visitor' ? 'Visitor · ' + esc(g.detail) : 'Princeton · ' + esc(g.detail)} · guest of ${esc(g.member)}</small>${g.flag ? `<span class="flag">${esc(g.flag)} (blacklist)</span>` : ''}</div>
        <span></span><button class="check${g.checkedIn ? ' is-on' : ''}" data-do="door-in" data-id="${esc(g.id)}" ${g.checkedIn ? 'data-undo="1"' : ''}>${g.checkedIn ? '✓ In' : 'Check in'}</button></li>`).join('')}</ul>` : '<p class="hub-empty">No guests match.</p>'}</div>`;
  }

  /* ---------- Bicker results (bicker chairs) ---------- */
  function resultsPanel() {
    const v = view.results;
    if (!v) return '<div class="box"><p class="hub-empty">Loading…</p></div>';
    if (!v.rounds.length) return '<div class="box"><div class="box__head"><h3>Bicker</h3></div><p class="hub-empty">Add a round on the “Bicker rounds” tab of the club sheet, and mark bickerees as “bickering” on the Bickerees tab.</p></div>';
    return `<div class="box"><div class="hub-controls">
      <label class="field field--select"><select data-change="round">${v.rounds.map((r) => `<option value="${esc(r.id)}" ${v.round && r.id === v.round.id ? 'selected' : ''}>${esc(r.name)}${r.active ? ' (open)' : ''}</option>`).join('')}</select><span>Round</span></label>
      <button class="mini mini--ink" data-do="assign">Assign bickerees</button>
      <button class="mini" data-do="results-refresh">Refresh</button></div>
      <p class="hub-hint">Assigning shuffles everyone marked “bickering” across all members, and replaces this round’s earlier assignments.</p>
      ${v.results.length ? `<div class="hub-scroll"><table class="hub-table"><thead><tr><th>Bickeree</th><th>Average</th><th>Votes</th><th>Assigned</th><th>Notes</th></tr></thead><tbody>
        ${v.results.map((r) => `<tr><td><b>${esc(r.name)}</b><small>${esc(r.netid)}${r.class ? ' · ' + esc(r.class) : ''}</small></td><td>${r.average == null ? '–' : r.average.toFixed(2)}</td><td>${r.votes}</td><td>${r.assigned}</td><td>${r.notes.map(esc).join('<br />')}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="hub-empty">No one is marked “bickering” yet.</p>'}</div>`;
  }

  const PANELS = { meals: mealsPanel, family: familyPanel, rooms: roomsPanel, events: eventsPanel, ask: askPanel, bicker: bickerPanel, checkin: checkinPanel, approvals: approvalsPanel, door: doorPanel, results: resultsPanel };

  /* ---------- Painting ---------- */
  function paint() {
    $$('[data-hub-hero]').forEach((el) => {
      el.innerHTML = S
        ? `<span class="signin__who">Signed in as <b>${esc(S.me.name)}</b></span><button type="button" class="btn btn--ghost" data-hub-signout><span>Sign out</span></button>`
        : '<button type="button" class="btn btn--light" data-hub-signin><span>Sign in with NetID</span></button><small>Meals, rooms and events need a member sign-in.</small>';
    });
    agenda(S ? S.events : publicEvents);
    if (!root) return;
    const gate = $('[data-hub-gate]', root);
    const app = $('[data-hub-app]', root);
    gate.hidden = !!S;
    app.hidden = !S;
    if (!S) return relayout();
    const tabs = tabsFor();
    if (!tabs.some((t) => t[0] === tab)) tab = tabs.length ? tabs[0][0] : '';
    const bar = $('[data-hub-tabs]', root);
    bar.innerHTML = '<span class="tabs__ink"></span>' + tabs.map((t) => `<button type="button" role="tab" aria-selected="${t[0] === tab}" data-tab="${t[0]}">${esc(t[1])}</button>`).join('');
    bar.hidden = tabs.length < 2;
    const on = $('[aria-selected="true"]', bar);
    const ink = $('.tabs__ink', bar);
    if (on) requestAnimationFrame(() => { ink.style.width = on.offsetWidth + 'px'; ink.style.transform = `translateX(${on.offsetLeft}px)`; });
    paintPanel();
  }
  function paintPanel() {
    const box = $('[data-hub-panel]', root);
    if (!tab) {
      box.innerHTML = '<div class="box"><p class="hub-empty">Your account doesn’t have any tools yet. Ask an officer to give you a role.</p></div>';
      return relayout();
    }
    box.innerHTML = PANELS[tab]();
    syncFamType();
    ensure();
    relayout();
  }
  function ensure() {
    const want = {
      checkin: ['checkin-view', { date: ui.ciDate, meal: ui.ciMeal }],
      approvals: ['approvals', {}],
      door: ['door-view', { id: ui.doorId }],
      results: ['bicker-results', { round: ui.round }],
    }[tab];
    if (!want || view[tab] || loading[tab]) return;
    const key = tab;
    loading[key] = true;
    call(want[0], want[1]).then((res) => { view[key] = res; if (tab === key) paintPanel(); }, fail).then(() => (loading[key] = false));
  }
  function syncFamType() {
    const f = $('form[data-submit="famprof"]', root);
    if (!f) return;
    const fam = f.elements.type.value === 'family';
    const rel = $('[data-relationship]', f);
    rel.hidden = !fam;
    f.elements.relationship.required = fam;
  }

  /* ---------- Club calendar on the Members page ---------- */
  let publicEvents = null;
  function agenda(events) {
    const el = $('[data-events]');
    if (!el) return;
    const label = $('[data-events-label]');
    if (!window.PTC_API) {
      el.innerHTML = '<li class="agenda__empty"><h4>Coming soon</h4><p>Events will show here once the club calendar is connected.</p></li>';
      return;
    }
    if (!events) return;
    const list = events.slice(0, 6);
    if (label) label.textContent = 'From the club calendar';
    el.innerHTML = list.length
      ? list.map((e) => `<li>${dateBlock(e.date)}<div><h4>${esc(e.title)}</h4><p>${[span(e.start, e.end), e.place].filter(Boolean).map(esc).join(' · ') || esc(e.category)}</p></div></li>`).join('')
      : '<li class="agenda__empty"><h4>Nothing on the calendar</h4><p>Check back soon.</p></li>';
  }

  /* ---------- Actions ---------- */
  function busy(el, on) {
    if (!el) return;
    $$('button', el.tagName === 'FORM' ? el : el.parentElement).forEach((b) => (b.disabled = on));
    if (el.tagName === 'BUTTON') el.disabled = on;
  }
  function act(el, promise, done) {
    busy(el, true);
    return promise.then((res) => {
      if (done) done(res);
    }, (err) => {
      busy(el, false);
      fail(err);
    });
  }
  const setState = (msg) => (res) => {
    S = res;
    open = '';
    paint();
    if (msg) toast(msg);
  };

  if (root) {
    root.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tab]');
      if (t) {
        tab = t.dataset.tab;
        open = '';
        paint();
        return;
      }
      const b = e.target.closest('[data-do]');
      if (!b || b.disabled) return;
      e.preventDefault();
      const d = b.dataset;
      switch (d.do) {
        case 'toggle':
          open = open === d.key ? '' : d.key;
          paintPanel();
          if (open) { const i = $('.meal-form input', root); if (i) i.focus(); }
          break;
        case 'meal-cancel':
          act(b, call('meal-change', { id: d.id, cancel: true }), setState('Cancelled.'));
          break;
        case 'famprof-cancel':
          act(b, call('famprof-cancel', { id: d.id }), setState('Request cancelled.'));
          break;
        case 'room-cancel':
          act(b, call('room-cancel', { id: d.id }), setState('Booking cancelled.'));
          break;
        case 'rsvp':
          act(b, call('rsvp', { id: d.id }), setState());
          break;
        case 'guest-remove':
          act(b, call('party-guest-remove', { id: d.id }), setState('Guest removed.'));
          break;
        case 'ci-meal':
          ui.ciMeal = d.meal;
          view.checkin = null;
          paintPanel();
          break;
        case 'ci-refresh':
          view.checkin = null;
          paintPanel();
          break;
        case 'ci': {
          const body = { kind: d.kind, id: d.id, name: d.name, undo: !!d.undo, date: ui.ciDate, meal: ui.ciMeal };
          act(b, call('checkin', body), (res) => {
            view.checkin = res;
            paintPanel();
            if (d.kind === 'rca' && !d.undo) {
              const r = res.rca.find((x) => x.name === d.name);
              if (r && r.count >= r.limit) toast(`${r.name} has now had ${r.count} of ${r.limit} meals this week. No more check-ins until Monday.`, true);
            }
          });
          break;
        }
        case 'decide':
          act(b, call(d.what === 'room' ? 'room-decide' : 'famprof-decide', { id: d.id, approve: !!d.yes }), (res) => {
            view.approvals = res;
            paintPanel();
            toast(d.yes ? 'Approved. They’ll get an email.' : 'Denied. They’ll get an email.');
          });
          break;
        case 'door-in':
          act(b, call('door-checkin', { guestId: d.id, undo: !!d.undo }), (res) => {
            view.door = res;
            paintPanel();
            const s = $('[data-input="door-q"]', root);
            if (s && ui.doorQ) { s.focus(); s.select(); }
          });
          break;
        case 'door-refresh':
          view.door = null;
          paintPanel();
          break;
        case 'results-refresh':
          view.results = null;
          paintPanel();
          break;
        case 'assign':
          if (!window.confirm('Assign bickerees for this round? This replaces any earlier assignments for the round.')) return;
          act(b, call('bicker-assign', { round: ui.round || (view.results && view.results.round && view.results.round.id) }), (res) => {
            view.results = res;
            paintPanel();
            toast('Bickerees assigned.');
          });
          break;
      }
    });

    root.addEventListener('change', (e) => {
      const c = e.target.closest('[data-change]');
      if (!c) return;
      const k = c.dataset.change;
      if (k === 'famtype') return syncFamType();
      if (k === 'ci-date') { ui.ciDate = c.value || today(); view.checkin = null; paintPanel(); }
      if (k === 'door-party') { ui.doorId = c.value; view.door = null; paintPanel(); }
      if (k === 'round') { ui.round = c.value; view.results = null; paintPanel(); }
    });

    root.addEventListener('input', (e) => {
      if (!e.target.matches('[data-input="door-q"]')) return;
      ui.doorQ = e.target.value;
      const pos = e.target.selectionStart;
      paintPanel();
      const s = $('[data-input="door-q"]', root);
      s.focus();
      s.setSelectionRange(pos, pos);
    });

    root.addEventListener('submit', (e) => {
      const f = e.target.closest('form');
      if (!f) return;
      e.preventDefault();
      if (f.matches('[data-hub-staff]')) return staffSignIn(f);
      const kind = f.dataset.submit;
      if (!kind) return;
      const bad = $$('[required]', f).filter((i) => !i.closest('[hidden]') && !String(i.value).trim() && i.type !== 'radio');
      $$('.field', f).forEach((x) => x.classList.remove('is-error'));
      bad.forEach((i) => { const fl = i.closest('.field'); if (fl) { void fl.offsetWidth; fl.classList.add('is-error'); } });
      if (bad.length) return;
      const data = Object.fromEntries(new FormData(f));
      const d = f.dataset;
      const when = (x) => `${x.meal} on ${fmtDay(x.date)}`;
      switch (kind) {
        case 'meal-signup':
          act(f, call('meal-signup', { date: d.date, meal: d.meal, guest: data.guest }), setState(`You’re signed up for ${when(d)}.`));
          break;
        case 'meal-guest':
          act(f, call('meal-change', { id: d.id, guest: data.guest }), setState('Guest updated.'));
          break;
        case 'famprof':
          act(f, call('famprof-request', data), setState('Request sent. You’ll get an email once it’s approved or denied.'));
          break;
        case 'room':
          act(f, call('room-request', data), (res) => {
            const room = (res.rooms || []).find((r) => r.id === data.room);
            setState(room && !room.needsApproval ? 'Booked.' : 'Request sent. You’ll get an email once it’s approved or denied.')(res);
          });
          break;
        case 'party-guest':
          act(f, call('party-guest', Object.assign({ id: d.id }, data)), setState(`${data.guest} is on the list.`));
          break;
        case 'ask':
          act(f, call('message', data), () => { busy(f, false); f.reset(); toast('Sent.'); });
          break;
        case 'vote':
          if (!data.score) return toast('Pick a score from 1 to 5 first.', true);
          act(f, call('bicker-vote', { round: S.bicker.round.id, bickeree: d.bickeree, score: Number(data.score), note: data.note }), setState('Saved.'));
          break;
        case 'note':
          act(f, call('meal-note', { date: ui.ciDate, meal: ui.ciMeal, note: data.note }), (res) => { view.checkin = res; paintPanel(); });
          break;
      }
    });
  }

  /* ---------- Signing in and out ---------- */
  function setMsg(text, bad) {
    const m = $('[data-hub-msg]');
    if (!m) return toast(text, bad);
    m.textContent = text;
    m.classList.toggle('is-bad', !!bad);
  }
  function staffSignIn(f) {
    const data = Object.fromEntries(new FormData(f));
    act(f, window.ptcCall({ action: 'staff-login', name: data.name, code: data.code }), (res) => {
      busy(f, false);
      f.reset();
      token = res.token;
      store.set(token);
      load();
    });
  }
  function load() {
    if (!token) return paint();
    return call('me').then((res) => { S = res; paint(); }, (err) => {
      if (err.code !== 'signed-out') fail(err);
      paint();
    });
  }
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-hub-signin]')) {
      e.preventDefault();
      location.href = window.PTC_CAS + '/login?service=' + encodeURIComponent(window.PTC_SERVICE);
    } else if (e.target.closest('[data-hub-signout]')) {
      e.preventDefault();
      const t = token;
      signedOut();
      if (t) window.ptcCall({ action: 'logout', token: t }).catch(() => {});
      toast('Signed out.');
    } else {
      const jump = e.target.closest('[data-hub-tab]');
      if (jump && S && tabsFor().some((t) => t[0] === jump.dataset.hubTab)) {
        tab = jump.dataset.hubTab;
        open = '';
        paint();
      }
    }
  });

  /* ---------- Start ---------- */
  if (root || $('[data-events]')) {
    const params = new URLSearchParams(location.search);
    const ticket = params.get('ticket');
    if (ticket) {
      // Princeton sent the member back with a one-time ticket: swap it for a session
      history.replaceState(null, '', location.pathname + location.hash);
      setMsg('Signing you in…');
      window.ptcCall({ action: 'login', ticket, service: window.PTC_SERVICE }).then((res) => {
        if (res.token) {
          token = res.token;
          store.set(token);
          setMsg('');
          load().then(() => { const h = $('#hub'); if (h) h.scrollIntoView({ behavior: 'smooth', block: 'start' }); });
        } else {
          setMsg(`You signed in as ${res.netid}, but that NetID isn’t on the member list yet. Ask the technology chair to add you.`, true);
          paint();
        }
      }, (err) => { setMsg(ERR[err.code] || ERR['bad-login'], true); paint(); });
    } else load();
    if (!token && window.PTC_API) window.ptcCall({ action: 'public' }).then((res) => { publicEvents = res.events || []; if (!S) agenda(publicEvents); }, () => {});
  }

  /* ======================================================================
     Join page: bicker meal sign-up
     ====================================================================== */
  const bm = $('[data-bicker-meals]');
  if (bm && window.PTC_API) {
    const form = $('form', bm);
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
      const data = Object.fromEntries(new FormData(form));
      act(form, window.ptcCall(Object.assign({ action: 'bicker-meal-signup' }, data)), (res) => {
        busy(form, false);
        toast('You’re signed up. See you at Tower!');
        form.elements.id.value = '';
        show(res.bickerMeals);
      });
    });
  }
})();
