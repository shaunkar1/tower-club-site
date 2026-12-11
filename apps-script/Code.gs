/**
 * Princeton Tower Club: member tools server (Google Apps Script web app).
 *
 * The site at www.princetontowerclub.com is static (GitHub Pages). Everything that changes
 * lives in one Google Sheet, and this script is the only thing that writes to it.
 *
 * Sign-in:
 *  - Members sign in with their NetID through Princeton's login page (CAS). This script checks
 *    the login with Princeton directly, so it can't be faked, and only lets in NetIDs on Members.
 *  - Club staff without a NetID (meal checkers, the house manager) sign in on the Staff tab with
 *    their name and an access code an officer gives them.
 *
 * Officers run most things straight from the sheet: settings, rooms, events, the blacklist, the
 * RCA/PAA list, who has which role. The site handles sign-ups, check-in and approvals.
 *
 * Roles (Members or Staff tab, "roles" column, comma separated):
 *   admin    everything below
 *   dining   approve family/professor requests, meal check-in
 *   checker  meal check-in
 *   rooms    approve room reservations
 *   door     party guest list check-in
 *   bicker   assign bickerees and see bicker results
 *
 * Deploy: Deploy > New deployment > Web app, Execute as: Me, Who has access: Anyone.
 */

const SHEET_ID = ''; // Filled in on the deployed copy only. Leave empty in the repo.
const TZ = 'America/New_York';
const CAS = 'https://fed.princeton.edu/cas';
// Princeton's login only sends people back to addresses it trusts, and it checks each login
// against the address it was for. Only these addresses are accepted here.
const SERVICES = ['https://www.princetontowerclub.com/members.html'];
const SESSION_DAYS = 30;
const MEALS = ['lunch', 'dinner'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/* ---------- Tabs ---------- */

// key: [tab name, columns]. Column headers are the keys with spaces ("mealsBlocked" -> "meals blocked").
const TABLES = {
  members: ['Members', 'netid name class roles mealsBlocked email'],
  staff: ['Staff', 'name roles code'],
  sessions: ['Sessions', 'tokenHash who created expires'],
  settings: ['Settings', 'key value about'],
  contacts: ['Contacts', 'to email'],
  weeks: ['Weeks', 'weekOf status note'],
  mealChanges: ['Meal changes', 'date meal spots note'],
  signups: ['Meal signups', 'id date meal netid member guest flag created changed status checkedIn checkedBy'],
  blacklist: ['Blacklist', 'name note'],
  famprof: ['Family & professors', 'id created netid member date meal guests count type relationship status decidedBy decidedAt flag checkedIn checkedBy'],
  rca: ['RCA PAA', 'name type active'],
  rcaChecks: ['RCA check-ins', 'date meal name time by'],
  notes: ['Meal notes', 'date meal note by time'],
  rooms: ['Rooms', 'id name about capacity needsApproval'],
  reservations: ['Reservations', 'id created room date start end netid name purpose status decidedBy'],
  events: ['Events', 'id show membersOnly category title date start end place about signups capacity guestLimit closes'],
  rsvps: ['Event signups', 'eventId netid name time'],
  guests: ['Party guests', 'id eventId netid member guest type detail flag created checkedIn checkedBy'],
  messages: ['Messages', 'id created to netid name subject message'],
  alumni: ['Alumni', 'created kind name class email phone details'],
  bickerees: ['Bickerees', 'created name netid class email status'],
  bickerMeals: ['Bicker meals', 'id date meal spots note'],
  bickerMealSignups: ['Bicker meal signups', 'created mealId name netid'],
  rounds: ['Bicker rounds', 'id name active perMember'],
  assignments: ['Bicker assignments', 'roundId netid bickeree'],
  votes: ['Bicker votes', 'roundId voter bickeree score note time'],
};
const label_ = (k) => k.replace(/[A-Z]/g, (m) => ' ' + m.toLowerCase());
const cols_ = (t) => TABLES[t][1].split(' ');

const SETTINGS = [
  ['signupsOpen', 'Sun 18:00', 'When next week’s meal sign-ups open: a day and a time. A week set to "closed" on Weeks never opens; "open" opens it now.'],
  ['lunchWeekday', '11:15-13:00', 'Lunch hours Monday to Friday (24-hour clock).'],
  ['lunchWeekend', '10:00-13:15', 'Lunch hours Saturday and Sunday.'],
  ['dinner', '17:30-19:15', 'Dinner hours.'],
  ['lunchDays', 'Mon Tue Wed Thu Fri Sat Sun', 'Days lunch is served.'],
  ['dinnerDays', 'Mon Tue Wed Fri Sat', 'Days dinner is served.'],
  ['lunchSpots', '10', 'Spots per lunch. A member and their guest share one spot.'],
  ['dinnerSpots', '10', 'Spots per dinner.'],
  ['guestLimit', '3', 'Guests each member can bring per week (Mon–Sun). 0 = no limit. Family/professor guests don’t count.'],
  ['rcaLimit', '9', 'Meals per week for each RCA/PAA. Check-in stops at the limit.'],
  ['requestDaysAhead', '90', 'How far ahead family/professor requests can be made.'],
  ['notifyEmails', '', 'Emails for blacklist matches, family/professor requests and late changes (comma separated).'],
  ['bickerMealsEach', '2', 'Bicker meals each bickeree can sign up for.'],
];
const CONTACTS = [
  ['House manager (Jim)', 'towerclubmanager@gmail.com'],
  ['President', ''],
  ['Social chair', ''],
  ['Intramurals chair', ''],
  ['Technology chair', ''],
];

/* ---------- Setup ---------- */

function setup() {
  const book = SHEET_ID ? SpreadsheetApp.openById(SHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  PropertiesService.getScriptProperties().setProperty('SHEET_ID', book.getId());
  Object.keys(TABLES).forEach((t) => {
    if (book.getSheetByName(TABLES[t][0])) return; // never overwrites a tab that's already there
    const sh = book.insertSheet(TABLES[t][0]);
    const cols = cols_(t);
    // Plain text, so Sheets keeps "2026-12-14" and "11:15" exactly as typed
    sh.getRange(1, 1, sh.getMaxRows(), cols.length).setNumberFormat('@');
    sh.getRange(1, 1, 1, cols.length).setValues([cols.map(label_)]).setFontWeight('bold');
    sh.setFrozenRows(1);
    const seed = t === 'settings' ? SETTINGS : t === 'contacts' ? CONTACTS : [];
    if (seed.length) sh.getRange(2, 1, seed.length, seed[0].length).setValues(seed);
  });
  const blank = book.getSheetByName('Sheet1');
  if (blank && blank.getLastRow() === 0 && book.getSheets().length > 1) book.deleteSheet(blank);
}

/* ---------- Web app ---------- */

function doGet() {
  return respond_(() => publicInfo_());
}

function doPost(e) {
  return respond_(() => {
    const b = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    const act = String(b.action || '');
    // Open to anyone
    if (act === 'public') return publicInfo_();
    if (act === 'login') return login_(b);
    if (act === 'staff-login') return locked_(() => staffLogin_(b));
    if (act === 'alumni') return locked_(() => alumni_(b));
    if (act === 'recruit') return locked_(() => recruit_(b));
    if (act === 'bicker-meal-signup') return locked_(() => bickerMealSignup_(b));
    // Signed in
    const me = who_(b.token);
    if (act === 'logout') return locked_(() => logout_(b.token));
    if (act === 'me') return state_(me);
    const need = (role) => {
      if (!has_(me, role)) throw fail_('forbidden');
    };
    const member = () => {
      if (!me.netid) throw fail_('members-only');
    };
    switch (act) {
      case 'meal-signup': member(); return locked_(() => mealSignup_(me, b));
      case 'meal-change': member(); return locked_(() => mealChange_(me, b));
      case 'famprof-request': member(); return locked_(() => famprofRequest_(me, b));
      case 'famprof-cancel': member(); return locked_(() => famprofCancel_(me, b));
      case 'room-request': member(); return locked_(() => roomRequest_(me, b));
      case 'room-cancel': member(); return locked_(() => roomCancel_(me, b));
      case 'rsvp': member(); return locked_(() => rsvp_(me, b));
      case 'party-guest': member(); return locked_(() => partyGuest_(me, b));
      case 'party-guest-remove': member(); return locked_(() => partyGuestRemove_(me, b));
      case 'message': member(); return message_(me, b);
      case 'bicker-vote': member(); return locked_(() => bickerVote_(me, b));
      case 'checkin-view': need('checker'); return checkinView_(b);
      case 'checkin': need('checker'); return locked_(() => checkin_(me, b));
      case 'meal-note': need('checker'); return locked_(() => mealNote_(me, b));
      case 'approvals': return approvals_(me);
      case 'famprof-decide': need('dining'); return locked_(() => famprofDecide_(me, b));
      case 'room-decide': need('rooms'); return locked_(() => roomDecide_(me, b));
      case 'door-view': need('door'); return doorView_(b);
      case 'door-checkin': need('door'); return locked_(() => doorCheckin_(me, b));
      case 'bicker-assign': need('bicker'); return locked_(() => bickerAssign_(b));
      case 'bicker-results': need('bicker'); return bickerResults_(b);
      default: throw fail_('bad-request');
    }
  });
}

function respond_(fn) {
  let out;
  try {
    out = Object.assign({ ok: true }, fn());
  } catch (err) {
    out = err && err.code ? { ok: false, error: err.code } : { ok: false, error: 'server', message: String((err && err.message) || err) };
  }
  out.now = Date.now();
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function fail_(code) {
  const e = new Error(code);
  e.code = code;
  return e;
}

// One writer at a time, so two people can't take the last spot
function locked_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------- Sheet access ---------- */

function book_() {
  const id = SHEET_ID || PropertiesService.getScriptProperties().getProperty('SHEET_ID');
  return id ? SpreadsheetApp.openById(id) : SpreadsheetApp.getActiveSpreadsheet();
}
const sheets_ = {};
function sheet_(t) {
  if (!sheets_[t]) {
    sheets_[t] = book_().getSheetByName(TABLES[t][0]);
    if (!sheets_[t]) throw fail_('setup');
  }
  return sheets_[t];
}
const cache_ = {};
function read_(t) {
  if (!cache_[t]) {
    const cols = cols_(t);
    cache_[t] = sheet_(t).getDataRange().getValues().slice(1).map((v, i) => {
      const o = { _row: i + 2 };
      // Everything as text (so an id Sheets turned into a number still matches), except dates
      cols.forEach((k, j) => {
        const x = v[j];
        o[k] = x === undefined || x === null ? '' : Object.prototype.toString.call(x) === '[object Date]' ? x : String(x);
      });
      return o;
    }).filter((o) => cols.some((k) => String(o[k]).trim() !== ''));
  }
  return cache_[t];
}
function add_(t, o) {
  const sh = sheet_(t);
  const cols = cols_(t);
  // Plain text, so Sheets never turns "2026-12-14", "11:15" or an id into a date or number
  sh.getRange(sh.getLastRow() + 1, 1, 1, cols.length).setNumberFormat('@')
    .setValues([cols.map((k) => (o[k] === undefined || o[k] === null ? '' : String(o[k])))]);
  delete cache_[t];
}
function set_(t, row, o) {
  const cols = cols_(t);
  Object.keys(o).forEach((k) => sheet_(t).getRange(row, cols.indexOf(k) + 1).setValue(o[k]));
  delete cache_[t];
}

/* ---------- Small helpers ---------- */

const str_ = (v) => String(v == null ? '' : v).trim();
const bool_ = (v) => v === true || /^(true|yes|y|1|x)$/i.test(str_(v));
const num_ = (v, d) => (str_(v) !== '' && Number.isFinite(Number(v)) ? Number(v) : d);
const id_ = () => Utilities.getUuid().slice(0, 8);
// User text: trimmed, capped, and never read by Sheets as a formula
function text_(v, max) {
  let s = String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, max || 200);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}
function need_(v, max) {
  const s = text_(v, max);
  if (!s) throw fail_('missing');
  return s;
}
const hash_ = (s) => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8)
  .map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
const fmt_ = (d, p) => Utilities.formatDate(d, TZ, p);
const today_ = () => fmt_(new Date(), 'yyyy-MM-dd');
function dateKey_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return fmt_(v, 'yyyy-MM-dd');
  const s = str_(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = s ? new Date(s) : null;
  return d && !isNaN(d) ? fmt_(d, 'yyyy-MM-dd') : '';
}
function hm_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return fmt_(v, 'HH:mm');
  const m = str_(v).match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
  if (!m) return '';
  let h = Number(m[1]);
  if (m[3]) h = (h % 12) + (/pm/i.test(m[3]) ? 12 : 0);
  return ('0' + h).slice(-2) + ':' + m[2];
}
// "2026-12-14" + "17:30" in Princeton time -> milliseconds
function at_(date, hm) {
  const [y, mo, d] = date.split('-').map(Number);
  const [h, mi] = (hm || '00:00').split(':').map(Number);
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  const off = (z) => {
    const s = fmt_(new Date(z), 'Z');
    return (s[0] === '-' ? -1 : 1) * (Number(s.slice(1, 3)) * 60 + Number(s.slice(3, 5)));
  };
  let t = guess - off(guess) * 60000;
  t = guess - off(t) * 60000; // second pass gets daylight-saving changeovers right
  return t;
}
const dow_ = (date) => new Date(Date.UTC(...date.split('-').map((n, i) => Number(n) - (i === 1 ? 1 : 0)))).getUTCDay();
function plusDays_(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return x.toISOString().slice(0, 10);
}
const monday_ = (date) => plusDays_(date, -((dow_(date) + 6) % 7));
const emailOf_ = (m) => str_(m.email) || (m.netid ? m.netid + '@princeton.edu' : '');
// For comparing names: no accents, case, or punctuation
const words_ = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z\s-]/g, ' ').split(/[\s-]+/).filter(Boolean);

function setting_(key) {
  const row = read_('settings').find((r) => str_(r.key) === key);
  if (row) return str_(row.value);
  const d = SETTINGS.find((s) => s[0] === key);
  return d ? d[1] : '';
}

function notify_(subject, body, extra) {
  const to = setting_('notifyEmails').split(',').map(str_).filter(Boolean).concat(extra || []);
  if (!to.length) return;
  try {
    MailApp.sendEmail({ to: to.join(','), subject: '[Tower] ' + subject, body, name: 'Princeton Tower Club' });
  } catch (e) {
    console.warn('email failed', e);
  }
}
function mail_(to, subject, body, replyTo) {
  if (!to) return;
  try {
    const m = { to, subject: '[Tower] ' + subject, body, name: 'Princeton Tower Club' };
    if (replyTo) m.replyTo = replyTo;
    MailApp.sendEmail(m);
  } catch (e) {
    console.warn('email failed', e);
  }
}

// Called with the lock held. Too many tries from one key in 10 minutes -> locked out.
function limit_(key, max) {
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get('lim:' + key) || 0);
  if (n >= max) throw fail_('slow-down');
  cache.put('lim:' + key, String(n + 1), 600);
}

/* ---------- Signing in ---------- */

function login_(b) {
  const service = str_(b.service);
  const ticket = str_(b.ticket);
  if (SERVICES.indexOf(service) < 0 || !/^ST-[A-Za-z0-9._-]{4,250}$/.test(ticket)) throw fail_('bad-login');
  const url = CAS + '/serviceValidate?service=' + encodeURIComponent(service) + '&ticket=' + encodeURIComponent(ticket);
  const xml = UrlFetchApp.fetch(url, { muteHttpExceptions: true }).getContentText();
  const m = xml.match(/<cas:authenticationSuccess>[\s\S]*?<cas:user>\s*([^<\s]+)\s*<\/cas:user>/);
  if (!m) throw fail_('bad-login');
  const netid = m[1].toLowerCase();
  const member = read_('members').find((r) => str_(r.netid).toLowerCase() === netid);
  if (!member) return { signedIn: false, error: 'not-member', netid };
  return { token: locked_(() => newSession_(netid)) };
}

function staffLogin_(b) {
  const name = str_(b.name).toLowerCase();
  const code = str_(b.code);
  if (!name || !code) throw fail_('missing');
  limit_('staff:' + name, 5);
  const s = read_('staff').find((r) => str_(r.name).toLowerCase() === name);
  if (!s || !str_(s.code)) throw fail_('bad-code');
  const stored = str_(s.code);
  const salt = 'ptc-staff:' + name + ':';
  if (stored.indexOf('sha256:') === 0) {
    if (stored.slice(7) !== hash_(salt + code)) throw fail_('bad-code');
  } else {
    if (stored !== code) throw fail_('bad-code');
    // An officer typed the code in plain text: keep only a hash from now on
    set_('staff', s._row, { code: 'sha256:' + hash_(salt + code) });
  }
  return { token: newSession_('staff:' + str_(s.name)) };
}

function newSession_(who) {
  const token = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '');
  const now = Date.now();
  add_('sessions', { tokenHash: hash_(token), who, created: new Date(now).toISOString(), expires: new Date(now + SESSION_DAYS * 864e5).toISOString() });
  // Tidy up expired sessions now and then
  if (Math.random() < 0.05) {
    read_('sessions').filter((r) => Date.parse(r.expires) < now).reverse().forEach((r) => sheet_('sessions').deleteRow(r._row));
    delete cache_.sessions;
  }
  return token;
}

function logout_(token) {
  const h = hash_(str_(token));
  const s = read_('sessions').find((r) => r.tokenHash === h);
  if (s) sheet_('sessions').deleteRow(s._row);
  CacheService.getScriptCache().remove('who:' + h);
  return {};
}

// Who is calling: { netid?, staff?, name, roles[], email, blocked }
function who_(token) {
  const t = str_(token);
  if (!t) throw fail_('signed-out');
  const h = hash_(t);
  const cache = CacheService.getScriptCache();
  let whoKey = cache.get('who:' + h);
  if (!whoKey) {
    const s = read_('sessions').find((r) => r.tokenHash === h && Date.parse(r.expires) > Date.now());
    if (!s) throw fail_('signed-out');
    whoKey = s.who;
    cache.put('who:' + h, whoKey, 600);
  }
  if (whoKey.indexOf('staff:') === 0) {
    const name = whoKey.slice(6).toLowerCase();
    const s = read_('staff').find((r) => str_(r.name).toLowerCase() === name);
    if (!s) throw fail_('signed-out');
    return { staff: true, name: str_(s.name), roles: roles_(s.roles), email: '' };
  }
  const m = read_('members').find((r) => str_(r.netid).toLowerCase() === whoKey);
  if (!m) throw fail_('signed-out');
  return { netid: whoKey, name: str_(m.name) || whoKey, roles: roles_(m.roles), email: emailOf_(m), blocked: bool_(m.mealsBlocked) };
}
const roles_ = (s) => str_(s).toLowerCase().split(/[\s,]+/).filter(Boolean);
function has_(me, role) {
  const r = me.roles;
  if (r.indexOf('admin') >= 0 || r.indexOf(role) >= 0) return true;
  return role === 'checker' && r.indexOf('dining') >= 0; // dining managers can check people in too
}

/* ---------- Meals ---------- */

function range_(s) {
  const m = str_(s).match(/(\d{1,2}:\d{2})\s*[-–]\s*(\d{1,2}:\d{2})/);
  return m ? [hm_(m[1]), hm_(m[2])] : ['', ''];
}
function weekOpen_(monday) {
  const w = read_('weeks').find((r) => dateKey_(r.weekOf) === monday);
  const status = w ? str_(w.status).toLowerCase() : 'auto';
  if (status === 'closed') return false;
  if (status === 'open') return true;
  const [day, time] = setting_('signupsOpen').split(/\s+/);
  const back = (dow_(monday) - Math.max(0, DAYS.indexOf(day)) + 7) % 7 || 7;
  return Date.now() >= at_(plusDays_(monday, -back), hm_(time) || '18:00');
}
// Everything about one meal: when, how many spots, whether it's served and open
function meal_(date, meal) {
  const weekend = [0, 6].indexOf(dow_(date)) >= 0;
  const [start, end] = range_(setting_(meal === 'lunch' ? (weekend ? 'lunchWeekend' : 'lunchWeekday') : 'dinner'));
  const served = setting_(meal + 'Days').split(/[\s,]+/).indexOf(DAYS[dow_(date)]) >= 0;
  const change = read_('mealChanges').find((r) => dateKey_(r.date) === date && str_(r.meal).toLowerCase() === meal);
  const spots = change && str_(change.spots) !== '' ? num_(change.spots, 0) : num_(setting_(meal + 'Spots'), 10);
  const startAt = at_(date, start);
  const endAt = at_(date, end);
  return {
    date, meal, start, end, startAt, endAt, spots,
    served: change && str_(change.spots) !== '' ? spots > 0 : served && spots > 0,
    note: change ? str_(change.note) : '',
    weekOpen: weekOpen_(monday_(date)),
  };
}
const activeSignups_ = () => read_('signups').filter((r) => str_(r.status) === 'active');

// Blacklist: "block" for the same first and last name (middle names ignored),
// "flag" for a near miss (same or one-letter-off last name, a one-word entry inside the name)
function blacklist_(guest) {
  const g = words_(guest);
  if (!g.length) return { level: '' };
  let flag = '';
  for (const row of read_('blacklist')) {
    const b = words_(row.name);
    if (!b.length) continue;
    if (b.length === 1) {
      if (g.length === 1 && g[0] === b[0]) return { level: 'block', entry: str_(row.name) };
      if (g.indexOf(b[0]) >= 0 || g.some((w) => w.length > 4 && lev_(w, b[0]) <= 1)) flag = flag || str_(row.name);
      continue;
    }
    const gf = g[0], gl = g[g.length - 1], bf = b[0], bl = b[b.length - 1];
    if (gf === bf && gl === bl) return { level: 'block', entry: str_(row.name) };
    // Same last name, or one letter off ("Smyth" for "Smith"), is worth a warning
    if (gl === bl || (Math.min(gl.length, bl.length) >= 4 && lev_(gl, bl) <= 1)) flag = flag || str_(row.name);
  }
  return flag ? { level: 'flag', entry: flag } : { level: '' };
}
function lev_(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 2;
  const d = [];
  for (let i = 0; i <= a.length; i++) d[i] = [i];
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function guestsThisWeek_(netid, date, skipId) {
  const mon = monday_(date);
  const sun = plusDays_(mon, 6);
  return activeSignups_().filter((r) => r.netid === netid && str_(r.guest) && r.id !== skipId && dateKey_(r.date) >= mon && dateKey_(r.date) <= sun).length;
}
function checkGuest_(me, guest, date, skipId) {
  if (!guest) return '';
  const limit = num_(setting_('guestLimit'), 3);
  if (limit > 0 && guestsThisWeek_(me.netid, date, skipId) >= limit) throw fail_('guest-limit');
  const hit = blacklist_(guest);
  if (hit.level === 'block') {
    notify_('Blocked guest at a meal', `${me.name} (${me.netid}) tried to bring "${guest}" to ${date}. It matches "${hit.entry}" on the blacklist, so the sign-up was refused.`);
    throw fail_('contact-admin');
  }
  if (hit.level === 'flag') {
    notify_('Possible blacklist match at a meal', `${me.name} (${me.netid}) is bringing "${guest}" on ${date}. It looks like "${hit.entry}" on the blacklist. The sign-up went through and is flagged on the check-in list.`);
    return 'Looks like ' + hit.entry;
  }
  return '';
}

function mealSignup_(me, b) {
  if (me.blocked) throw fail_('meals-blocked');
  const date = dateKey_(b.date);
  const meal = str_(b.meal).toLowerCase();
  if (!date || MEALS.indexOf(meal) < 0) throw fail_('bad-request');
  const m = meal_(date, meal);
  if (!m.served) throw fail_('no-meal');
  if (!m.weekOpen) throw fail_('not-open');
  if (Date.now() >= m.startAt) throw fail_('closed');
  const all = activeSignups_().filter((r) => dateKey_(r.date) === date && str_(r.meal) === meal);
  if (all.some((r) => r.netid === me.netid)) throw fail_('already');
  if (all.length >= m.spots) throw fail_('full');
  const guest = text_(b.guest, 80);
  const flag = checkGuest_(me, guest, date, null);
  const now = new Date().toISOString();
  add_('signups', { id: id_(), date, meal, netid: me.netid, member: me.name, guest, flag, created: now, changed: '', status: 'active', checkedIn: '', checkedBy: '' });
  return state_(me);
}

// Change the guest or cancel. Allowed until the meal ends; changes during the meal tell the admins.
function mealChange_(me, b) {
  const s = activeSignups_().find((r) => r.id === str_(b.id) && r.netid === me.netid);
  if (!s) throw fail_('not-found');
  const date = dateKey_(s.date);
  const m = meal_(date, str_(s.meal));
  if (Date.now() >= m.endAt) throw fail_('closed');
  const late = Date.now() >= m.startAt;
  const when = `${str_(s.meal)} on ${date}`;
  if (b.cancel) {
    set_('signups', s._row, { status: 'cancelled', changed: new Date().toISOString() });
    if (late) notify_('Late cancellation', `${me.name} cancelled their ${when} sign-up during the meal.`);
  } else {
    const guest = text_(b.guest, 80);
    const flag = checkGuest_(me, guest, date, s.id);
    set_('signups', s._row, { guest, flag, changed: new Date().toISOString() + (late ? ' (during meal)' : '') });
    if (late) notify_('Late guest change', `${me.name} changed their guest for ${when} during the meal: "${str_(s.guest)}" → "${guest || 'no guest'}".`);
  }
  return state_(me);
}

function famprofRequest_(me, b) {
  if (me.blocked) throw fail_('meals-blocked');
  const date = dateKey_(b.date);
  const meal = str_(b.meal).toLowerCase();
  if (!date || MEALS.indexOf(meal) < 0) throw fail_('bad-request');
  const m = meal_(date, meal);
  if (!m.served) throw fail_('no-meal');
  if (Date.now() >= m.startAt) throw fail_('closed');
  if (date > plusDays_(today_(), num_(setting_('requestDaysAhead'), 90))) throw fail_('too-far');
  const type = str_(b.type).toLowerCase() === 'professor' ? 'professor' : 'family';
  const guests = need_(b.guests, 300);
  const count = Math.max(1, Math.min(8, Math.round(num_(b.count, 1))));
  const relationship = type === 'family' ? need_(b.relationship, 80) : '';
  const hits = guests.split(/[,;\n]+/).map((g) => blacklist_(g)).filter((h) => h.level);
  const flag = hits.length ? 'Looks like ' + hits.map((h) => h.entry).join(', ') : '';
  const id = id_();
  add_('famprof', { id, created: new Date().toISOString(), netid: me.netid, member: me.name, date, meal, guests, count, type, relationship, status: 'pending', decidedBy: '', decidedAt: '', flag, checkedIn: '', checkedBy: '' });
  notify_(`New ${type} guest request`, `${me.name} asked to bring ${count} ${type} guest(s) to ${meal} on ${date}: ${guests}${relationship ? ' (' + relationship + ')' : ''}.${flag ? '\n\nFlag: ' + flag : ''}\n\nApprove or deny it under Approvals on the Members page.`);
  return state_(me);
}
function famprofCancel_(me, b) {
  const r = read_('famprof').find((x) => x.id === str_(b.id) && x.netid === me.netid && ['pending', 'approved'].indexOf(str_(x.status)) >= 0);
  if (!r) throw fail_('not-found');
  set_('famprof', r._row, { status: 'cancelled' });
  return state_(me);
}
function famprofDecide_(me, b) {
  const r = read_('famprof').find((x) => x.id === str_(b.id) && str_(x.status) === 'pending');
  if (!r) throw fail_('not-found');
  const status = b.approve ? 'approved' : 'denied';
  set_('famprof', r._row, { status, decidedBy: me.name, decidedAt: new Date().toISOString() });
  const member = read_('members').find((m) => str_(m.netid).toLowerCase() === r.netid);
  mail_(member ? emailOf_(member) : '', `Your guest request was ${status}`,
    `Hi ${str_(r.member)},\n\nYour request to bring ${str_(r.guests)} to ${str_(r.meal)} on ${dateKey_(r.date)} was ${status}.${status === 'approved' ? ' They’ll be on the check-in list.' : ''}\n\nPrinceton Tower Club`);
  return approvals_(me);
}

/* ---------- Meal check-in (meal checkers) ---------- */

function rcaCount_(name, date) {
  const mon = monday_(date);
  const sun = plusDays_(mon, 6);
  const key = words_(name).join(' ');
  return read_('rcaChecks').filter((r) => words_(r.name).join(' ') === key && dateKey_(r.date) >= mon && dateKey_(r.date) <= sun).length;
}
function checkinView_(b) {
  const date = dateKey_(b.date) || today_();
  const meal = MEALS.indexOf(str_(b.meal)) >= 0 ? str_(b.meal) : 'lunch';
  const m = meal_(date, meal);
  const same = (r) => dateKey_(r.date) === date && str_(r.meal).toLowerCase() === meal;
  const limit = num_(setting_('rcaLimit'), 9);
  return {
    meal: { date, meal, start: m.start, end: m.end, spots: m.spots, served: m.served, note: m.note },
    signups: activeSignups_().filter(same).map((r) => ({ id: r.id, member: str_(r.member), guest: str_(r.guest), flag: str_(r.flag), late: /during meal/.test(str_(r.changed)), checkedIn: !!str_(r.checkedIn) })),
    requests: read_('famprof').filter((r) => same(r) && str_(r.status) === 'approved').map((r) => ({ id: r.id, member: str_(r.member), guests: str_(r.guests), count: num_(r.count, 1), type: str_(r.type), flag: str_(r.flag), checkedIn: !!str_(r.checkedIn) })),
    rca: read_('rca').filter((r) => str_(r.name) && (str_(r.active) === '' || bool_(r.active))).map((r) => {
      const name = str_(r.name);
      const here = read_('rcaChecks').some((c) => same(c) && words_(c.name).join(' ') === words_(name).join(' '));
      return { name, type: str_(r.type), count: rcaCount_(name, date), limit, checkedIn: here };
    }),
    notes: read_('notes').filter(same).map((r) => ({ note: str_(r.note), by: str_(r.by), time: str_(r.time) })),
  };
}
function checkin_(me, b) {
  const kind = str_(b.kind);
  const stamp = new Date().toISOString();
  if (kind === 'signup' || kind === 'request') {
    const t = kind === 'signup' ? 'signups' : 'famprof';
    const r = read_(t).find((x) => x.id === str_(b.id));
    if (!r) throw fail_('not-found');
    set_(t, r._row, b.undo ? { checkedIn: '', checkedBy: '' } : { checkedIn: stamp, checkedBy: me.name });
  } else if (kind === 'rca') {
    const date = dateKey_(b.date);
    const meal = str_(b.meal);
    const name = need_(b.name, 80);
    const key = words_(name).join(' ');
    const mine = read_('rcaChecks').filter((c) => dateKey_(c.date) === date && str_(c.meal) === meal && words_(c.name).join(' ') === key);
    if (b.undo) {
      mine.reverse().forEach((c) => sheet_('rcaChecks').deleteRow(c._row));
      delete cache_.rcaChecks;
    } else if (!mine.length) {
      if (rcaCount_(name, date) >= num_(setting_('rcaLimit'), 9)) throw fail_('rca-limit');
      add_('rcaChecks', { date, meal, name, time: stamp, by: me.name });
    }
  } else throw fail_('bad-request');
  return checkinView_(b);
}
function mealNote_(me, b) {
  add_('notes', { date: dateKey_(b.date), meal: str_(b.meal), note: need_(b.note, 500), by: me.name, time: new Date().toISOString() });
  return checkinView_(b);
}

/* ---------- Rooms ---------- */

function rooms_() {
  return read_('rooms').filter((r) => str_(r.id) && str_(r.name)).map((r) => ({ id: str_(r.id), name: str_(r.name), about: str_(r.about), capacity: str_(r.capacity), needsApproval: str_(r.needsApproval) === '' || bool_(r.needsApproval) }));
}
const liveRes_ = () => read_('reservations').filter((r) => ['pending', 'approved'].indexOf(str_(r.status)) >= 0);
function roomRequest_(me, b) {
  const room = rooms_().find((r) => r.id === str_(b.room));
  if (!room) throw fail_('bad-request');
  const date = dateKey_(b.date);
  const start = hm_(b.start);
  const end = hm_(b.end);
  if (!date || !start || !end || end <= start) throw fail_('bad-time');
  if (at_(date, start) < Date.now()) throw fail_('past');
  if (date > plusDays_(today_(), 180)) throw fail_('too-far');
  const clash = liveRes_().some((r) => str_(r.room) === room.id && dateKey_(r.date) === date && hm_(r.start) < end && start < hm_(r.end));
  if (clash) throw fail_('taken');
  const status = room.needsApproval ? 'pending' : 'approved';
  add_('reservations', { id: id_(), created: new Date().toISOString(), room: room.id, date, start, end, netid: me.netid, name: me.name, purpose: need_(b.purpose, 200), status, decidedBy: '' });
  if (status === 'pending') {
    const to = read_('contacts').filter((c) => /house|manager/i.test(str_(c.to))).map((c) => str_(c.email)).filter(Boolean);
    notify_('Room request', `${me.name} asked for ${room.name} on ${date}, ${start}–${end}: ${text_(b.purpose, 200)}\n\nApprove or deny it under Approvals on the Members page.`, to);
  }
  return state_(me);
}
function roomCancel_(me, b) {
  const r = liveRes_().find((x) => x.id === str_(b.id) && x.netid === me.netid);
  if (!r) throw fail_('not-found');
  set_('reservations', r._row, { status: 'cancelled' });
  return state_(me);
}
function roomDecide_(me, b) {
  const r = read_('reservations').find((x) => x.id === str_(b.id) && str_(x.status) === 'pending');
  if (!r) throw fail_('not-found');
  const status = b.approve ? 'approved' : 'denied';
  set_('reservations', r._row, { status, decidedBy: me.name });
  const member = read_('members').find((m) => str_(m.netid).toLowerCase() === r.netid);
  const room = rooms_().find((x) => x.id === str_(r.room));
  mail_(member ? emailOf_(member) : '', `Your room request was ${status}`,
    `Hi ${str_(r.name)},\n\nYour request for ${room ? room.name : 'a room'} on ${dateKey_(r.date)}, ${hm_(r.start)}–${hm_(r.end)} was ${status}.\n\nPrinceton Tower Club`);
  return approvals_(me);
}

/* ---------- Events, RSVPs and party guest lists ---------- */

function events_(member) {
  const from = plusDays_(today_(), -1);
  return read_('events').filter((r) => str_(r.id) && str_(r.title) && (str_(r.show) === '' || bool_(r.show)) && dateKey_(r.date) >= from && (member || !bool_(r.membersOnly)))
    .map((r) => ({
      id: str_(r.id), category: str_(r.category) || 'Event', title: str_(r.title), date: dateKey_(r.date), start: hm_(r.start), end: hm_(r.end),
      place: str_(r.place), about: str_(r.about), membersOnly: bool_(r.membersOnly),
      signups: ['rsvp', 'guestlist'].indexOf(str_(r.signups).toLowerCase()) >= 0 ? str_(r.signups).toLowerCase() : '',
      capacity: num_(r.capacity, 0), guestLimit: num_(r.guestLimit, 1), closes: str_(r.closes),
    }))
    .sort((a, b) => (a.date + a.start < b.date + b.start ? -1 : 1));
}
function closesAt_(ev) {
  if (!ev.closes) return at_(ev.date, ev.start || '23:59');
  const m = ev.closes.match(/^(\d{4}-\d{2}-\d{2})?\s*(\d{1,2}:\d{2}\s*(am|pm)?)?$/i);
  return m ? at_(m[1] || ev.date, hm_(m[2] || '') || ev.start || '23:59') : at_(ev.date, ev.start || '23:59');
}
function rsvp_(me, b) {
  const ev = events_(true).find((e) => e.id === str_(b.id) && e.signups === 'rsvp');
  if (!ev) throw fail_('not-found');
  if (Date.now() >= closesAt_(ev)) throw fail_('closed');
  const all = read_('rsvps').filter((r) => str_(r.eventId) === ev.id);
  const mine = all.find((r) => r.netid === me.netid);
  if (mine) {
    sheet_('rsvps').deleteRow(mine._row);
    delete cache_.rsvps;
  } else {
    if (ev.capacity && all.length >= ev.capacity) throw fail_('full');
    add_('rsvps', { eventId: ev.id, netid: me.netid, name: me.name, time: new Date().toISOString() });
  }
  return state_(me);
}
function partyGuest_(me, b) {
  const ev = events_(true).find((e) => e.id === str_(b.id) && e.signups === 'guestlist');
  if (!ev) throw fail_('not-found');
  if (Date.now() >= closesAt_(ev)) throw fail_('closed');
  const mine = read_('guests').filter((r) => str_(r.eventId) === ev.id && r.netid === me.netid);
  if (mine.length >= ev.guestLimit) throw fail_('guest-limit');
  const guest = need_(b.guest, 80);
  const type = str_(b.type) === 'visitor' ? 'visitor' : 'princeton';
  const detail = need_(b.detail, 80); // NetID for Princeton students, school or hometown for visitors
  const hit = blacklist_(guest);
  if (hit.level === 'block') {
    notify_('Blocked party guest', `${me.name} (${me.netid}) tried to add "${guest}" to ${ev.title} on ${ev.date}. It matches "${hit.entry}" on the blacklist, so it was refused.`);
    throw fail_('contact-admin');
  }
  const flag = hit.level === 'flag' ? 'Looks like ' + hit.entry : '';
  if (flag) notify_('Possible blacklist match on a party list', `${me.name} (${me.netid}) added "${guest}" to ${ev.title} on ${ev.date}. It looks like "${hit.entry}" on the blacklist. It’s flagged for the door.`);
  add_('guests', { id: id_(), eventId: ev.id, netid: me.netid, member: me.name, guest, type, detail, flag, created: new Date().toISOString(), checkedIn: '', checkedBy: '' });
  return state_(me);
}
function partyGuestRemove_(me, b) {
  const r = read_('guests').find((x) => x.id === str_(b.id) && x.netid === me.netid);
  if (!r) throw fail_('not-found');
  sheet_('guests').deleteRow(r._row);
  delete cache_.guests;
  return state_(me);
}
function doorView_(b) {
  const parties = events_(true).filter((e) => e.signups === 'guestlist');
  const ev = parties.find((e) => e.id === str_(b.id)) || parties[0];
  if (!ev) return { parties: [], guests: [] };
  return {
    parties: parties.map((e) => ({ id: e.id, title: e.title, date: e.date })),
    event: ev,
    guests: read_('guests').filter((r) => str_(r.eventId) === ev.id)
      .map((r) => ({ id: r.id, guest: str_(r.guest), type: str_(r.type), detail: str_(r.detail), member: str_(r.member), flag: str_(r.flag), checkedIn: !!str_(r.checkedIn) }))
      .sort((x, y) => (x.guest.toLowerCase() < y.guest.toLowerCase() ? -1 : 1)),
  };
}
function doorCheckin_(me, b) {
  const r = read_('guests').find((x) => x.id === str_(b.guestId));
  if (!r) throw fail_('not-found');
  set_('guests', r._row, b.undo ? { checkedIn: '', checkedBy: '' } : { checkedIn: new Date().toISOString(), checkedBy: me.name });
  return doorView_({ id: r.eventId });
}

/* ---------- Messages to the manager and officers ---------- */

function message_(me, b) {
  const c = read_('contacts').find((x) => str_(x.to) === str_(b.to) && str_(x.email));
  if (!c) throw fail_('bad-request');
  locked_(() => {
    limit_('msg:' + me.netid, 10);
    add_('messages', { id: id_(), created: new Date().toISOString(), to: str_(c.to), netid: me.netid, name: me.name, subject: need_(b.subject, 120), message: need_(b.message, 3000) });
  });
  mail_(str_(c.email), text_(b.subject, 120), `${text_(b.message, 3000)}\n\n— ${me.name} (${me.email}), sent from the Members page`, me.email);
  return { sent: true };
}

/* ---------- Public forms: alumni, recruitment, bicker meals ---------- */

const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[a-z]{2,}$/i;
function alumni_(b) {
  if (str_(b.website)) return { saved: true }; // a bot filled the hidden field
  const kind = ['mailing', 'mentorship', 'update'].indexOf(str_(b.kind)) >= 0 ? str_(b.kind) : 'mailing';
  const email = need_(b.email, 120);
  if (!EMAIL.test(email)) throw fail_('bad-email');
  limit_('alumni:' + email.toLowerCase(), 5);
  limit_('alumni:all', 300);
  add_('alumni', {
    created: new Date().toISOString(), kind, name: need_(b.name, 100), class: text_(b.class, 10), email,
    phone: text_(b.phone, 40), details: text_(b.details, 1000),
  });
  if (kind !== 'mailing') notify_(`Alumni ${kind === 'mentorship' ? 'mentorship sign-up' : 'details update'}`, `${text_(b.name, 100)} '${text_(b.class, 10)} <${email}>\n\n${text_(b.details, 1000)}`);
  return { saved: true };
}
function recruit_(b) {
  if (str_(b.website)) return { saved: true };
  const netid = need_(b.netid, 20).toLowerCase().replace(/@princeton\.edu$/, '');
  if (!/^[a-z0-9]{2,12}$/.test(netid)) throw fail_('bad-netid');
  limit_('recruit:' + netid, 5);
  limit_('recruit:all', 400);
  const have = read_('bickerees').find((r) => str_(r.netid).toLowerCase() === netid);
  if (!have) add_('bickerees', { created: new Date().toISOString(), name: need_(b.name, 100), netid, class: text_(b.year, 6), email: netid + '@princeton.edu', status: 'interested' });
  return { saved: true };
}
function bickerMeals_() {
  const taken = {};
  read_('bickerMealSignups').forEach((r) => (taken[str_(r.mealId)] = (taken[str_(r.mealId)] || 0) + 1));
  return read_('bickerMeals').filter((r) => str_(r.id) && dateKey_(r.date) >= today_())
    .map((r) => ({ id: str_(r.id), date: dateKey_(r.date), meal: str_(r.meal), note: str_(r.note), left: Math.max(0, num_(r.spots, 0) - (taken[str_(r.id)] || 0)) }))
    .sort((a, b) => (a.date < b.date ? -1 : 1));
}
function bickerMealSignup_(b) {
  if (str_(b.website)) return { saved: true };
  const netid = need_(b.netid, 20).toLowerCase().replace(/@princeton\.edu$/, '');
  if (!/^[a-z0-9]{2,12}$/.test(netid)) throw fail_('bad-netid');
  limit_('bmeal:' + netid, 6);
  const opt = bickerMeals_().find((o) => o.id === str_(b.id));
  if (!opt) throw fail_('not-found');
  const mine = read_('bickerMealSignups').filter((r) => str_(r.netid).toLowerCase() === netid);
  if (mine.some((r) => str_(r.mealId) === opt.id)) throw fail_('already');
  if (mine.length >= num_(setting_('bickerMealsEach'), 2)) throw fail_('limit');
  if (opt.left <= 0) throw fail_('full');
  add_('bickerMealSignups', { created: new Date().toISOString(), mealId: opt.id, name: need_(b.name, 100), netid });
  return { saved: true, bickerMeals: bickerMeals_() };
}

/* ---------- Bicker: assignments, votes, results ---------- */

const activeRound_ = () => read_('rounds').find((r) => str_(r.id) && bool_(r.active));
const bickering_ = () => read_('bickerees').filter((r) => str_(r.status).toLowerCase() === 'bickering' && str_(r.netid));
function bickerVote_(me, b) {
  const round = activeRound_();
  if (!round || str_(round.id) !== str_(b.round)) throw fail_('closed');
  const bk = str_(b.bickeree).toLowerCase();
  const assigned = read_('assignments').some((a) => str_(a.roundId) === str_(round.id) && a.netid === me.netid && str_(a.bickeree).toLowerCase() === bk);
  if (!assigned) throw fail_('forbidden');
  const score = Math.round(num_(b.score, 0));
  if (score < 1 || score > 5) throw fail_('bad-request');
  const prev = read_('votes').find((v) => str_(v.roundId) === str_(round.id) && v.voter === me.netid && str_(v.bickeree).toLowerCase() === bk);
  const row = { score, note: text_(b.note, 500), time: new Date().toISOString() };
  if (prev) set_('votes', prev._row, row);
  else add_('votes', Object.assign({ roundId: str_(round.id), voter: me.netid, bickeree: bk }, row));
  return state_(me);
}
// Shuffles every bickeree with status "bickering" across all members, perMember each
function bickerAssign_(b) {
  const round = read_('rounds').find((r) => str_(r.id) === str_(b.round));
  if (!round) throw fail_('not-found');
  const people = bickering_().map((r) => str_(r.netid).toLowerCase());
  const voters = read_('members').map((m) => str_(m.netid).toLowerCase()).filter(Boolean);
  if (!people.length || !voters.length) throw fail_('nothing');
  const per = Math.max(1, Math.min(people.length, num_(round.perMember, 3)));
  const shuffle = (xs) => {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [xs[i], xs[j]] = [xs[j], xs[i]];
    }
    return xs;
  };
  // Deal bickerees round-robin from a shuffled deck so everyone is seen about the same number of times
  let deck = [];
  const rows = [];
  shuffle(voters.slice()).forEach((v) => {
    const mine = [];
    while (mine.length < per) {
      if (!deck.length) deck = shuffle(people.slice());
      const next = deck.findIndex((p) => mine.indexOf(p) < 0);
      if (next < 0) {
        deck = [];
        continue;
      }
      mine.push(deck.splice(next, 1)[0]);
    }
    mine.forEach((p) => rows.push([str_(round.id), v, p]));
  });
  // Rewrite the tab in one go: other rounds' rows stay, this round's are replaced
  const sh = sheet_('assignments');
  const keep = read_('assignments').filter((a) => str_(a.roundId) !== str_(round.id)).map((a) => [str_(a.roundId), str_(a.netid), str_(a.bickeree)]);
  const all = keep.concat(rows);
  if (sh.getLastRow() > 1) sh.getRange(2, 1, sh.getLastRow() - 1, 3).clearContent();
  if (all.length) sh.getRange(2, 1, all.length, 3).setNumberFormat('@').setValues(all);
  delete cache_.assignments;
  return bickerResults_(b);
}
function bickerResults_(b) {
  const round = read_('rounds').find((r) => str_(r.id) === str_(b.round)) || activeRound_();
  const rounds = read_('rounds').filter((r) => str_(r.id)).map((r) => ({ id: str_(r.id), name: str_(r.name), active: bool_(r.active) }));
  if (!round) return { rounds, results: [] };
  const rid = str_(round.id);
  const votes = read_('votes').filter((v) => str_(v.roundId) === rid);
  const assigned = read_('assignments').filter((a) => str_(a.roundId) === rid);
  const results = bickering_().map((p) => {
    const id = str_(p.netid).toLowerCase();
    const mine = votes.filter((v) => str_(v.bickeree).toLowerCase() === id);
    const scores = mine.map((v) => num_(v.score, 0));
    return {
      netid: id, name: str_(p.name), class: str_(p.class),
      assigned: assigned.filter((a) => str_(a.bickeree).toLowerCase() === id).length,
      votes: scores.length,
      average: scores.length ? Math.round((scores.reduce((a, x) => a + x, 0) / scores.length) * 100) / 100 : null,
      notes: mine.filter((v) => str_(v.note)).map((v) => str_(v.note)),
    };
  }).sort((x, y) => (y.average || 0) - (x.average || 0));
  return { rounds, round: { id: rid, name: str_(round.name) }, results };
}

/* ---------- What the site reads ---------- */

function publicInfo_() {
  return { events: events_(false), bickerMeals: bickerMeals_() };
}

function approvals_(me) {
  const out = {};
  if (has_(me, 'dining')) {
    out.famprof = read_('famprof').filter((r) => str_(r.status) === 'pending').map((r) => ({
      id: r.id, member: str_(r.member), date: dateKey_(r.date), meal: str_(r.meal), guests: str_(r.guests), count: num_(r.count, 1),
      type: str_(r.type), relationship: str_(r.relationship), flag: str_(r.flag),
    }));
  }
  if (has_(me, 'rooms')) {
    const rooms = rooms_();
    out.rooms = read_('reservations').filter((r) => str_(r.status) === 'pending').map((r) => {
      const room = rooms.find((x) => x.id === str_(r.room));
      return { id: r.id, name: str_(r.name), room: room ? room.name : str_(r.room), date: dateKey_(r.date), start: hm_(r.start), end: hm_(r.end), purpose: str_(r.purpose) };
    });
  }
  return out;
}

// Everything a signed-in person's Members page needs
function state_(me) {
  const out = { me: { name: me.name, netid: me.netid || '', staff: !!me.staff, roles: me.roles, blocked: !!me.blocked } };
  out.can = ['checker', 'dining', 'rooms', 'door', 'bicker'].filter((r) => has_(me, r));
  out.events = events_(true);
  if (!me.netid) return out; // staff accounts only use the tools their roles allow

  // Meals from today to the end of next week
  const today = today_();
  const last = plusDays_(monday_(today), 13);
  const signups = activeSignups_();
  const meals = [];
  for (let d = today; d <= last; d = plusDays_(d, 1)) {
    MEALS.forEach((meal) => {
      const m = meal_(d, meal);
      if (!m.served || Date.now() >= m.endAt) return;
      const here = signups.filter((r) => dateKey_(r.date) === d && str_(r.meal) === meal);
      const mine = here.find((r) => r.netid === me.netid);
      meals.push({
        date: d, meal, start: m.start, end: m.end, note: m.note, left: Math.max(0, m.spots - here.length), spots: m.spots,
        open: m.weekOpen && Date.now() < m.startAt, started: Date.now() >= m.startAt,
        mine: mine ? { id: mine.id, guest: str_(mine.guest) } : null,
      });
    });
  }
  out.meals = meals;
  const thisMon = monday_(today);
  const limit = num_(setting_('guestLimit'), 3);
  out.guestWeeks = [thisMon, plusDays_(thisMon, 7)].map((mon) => ({ weekOf: mon, used: guestsThisWeek_(me.netid, mon, null), limit }));
  out.famprof = read_('famprof').filter((r) => r.netid === me.netid && dateKey_(r.date) >= today && str_(r.status) !== 'cancelled')
    .map((r) => ({ id: r.id, date: dateKey_(r.date), meal: str_(r.meal), guests: str_(r.guests), count: num_(r.count, 1), type: str_(r.type), status: str_(r.status) }));
  out.requestDaysAhead = num_(setting_('requestDaysAhead'), 90);

  // Rooms: the schedule for the next two weeks (no names), plus my own requests
  out.rooms = rooms_();
  const soon = plusDays_(today, 14);
  out.bookings = liveRes_().filter((r) => dateKey_(r.date) >= today && dateKey_(r.date) <= soon)
    .map((r) => ({ room: str_(r.room), date: dateKey_(r.date), start: hm_(r.start), end: hm_(r.end), status: str_(r.status) }));
  out.myRooms = read_('reservations').filter((r) => r.netid === me.netid && dateKey_(r.date) >= today && str_(r.status) !== 'cancelled')
    .map((r) => ({ id: r.id, room: str_(r.room), date: dateKey_(r.date), start: hm_(r.start), end: hm_(r.end), purpose: str_(r.purpose), status: str_(r.status) }));

  // Events: who's going counts, my RSVPs and my party guests
  const rsvps = read_('rsvps');
  const guests = read_('guests');
  out.events.forEach((e) => {
    if (e.signups === 'rsvp') {
      const all = rsvps.filter((r) => str_(r.eventId) === e.id);
      e.going = all.length;
      e.mine = all.some((r) => r.netid === me.netid);
    }
    if (e.signups === 'guestlist') {
      e.myGuests = guests.filter((g) => str_(g.eventId) === e.id && g.netid === me.netid).map((g) => ({ id: g.id, guest: str_(g.guest), type: str_(g.type), detail: str_(g.detail) }));
    }
    e.open = e.signups ? Date.now() < closesAt_(e) : false;
  });

  out.contacts = read_('contacts').filter((c) => str_(c.to) && str_(c.email)).map((c) => str_(c.to));

  // Bicker: my assignments in the open round
  const round = activeRound_();
  if (round) {
    const rid = str_(round.id);
    const people = {};
    read_('bickerees').forEach((p) => (people[str_(p.netid).toLowerCase()] = p));
    const votes = read_('votes').filter((v) => str_(v.roundId) === rid && v.voter === me.netid);
    out.bicker = {
      round: { id: rid, name: str_(round.name) },
      people: read_('assignments').filter((a) => str_(a.roundId) === rid && a.netid === me.netid).map((a) => {
        const id = str_(a.bickeree).toLowerCase();
        const p = people[id] || {};
        const v = votes.find((x) => str_(x.bickeree).toLowerCase() === id);
        return { netid: id, name: str_(p.name) || id, class: str_(p.class), score: v ? num_(v.score, 0) : 0, note: v ? str_(v.note) : '' };
      }),
    };
  }
  return out;
}
