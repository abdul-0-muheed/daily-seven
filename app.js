const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), dlg = $('#counter'), sheet = $('#sheet');
const store = {
  get: k => { try { return JSON.parse(localStorage.getItem('d7_' + k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('d7_' + k, JSON.stringify(v)); } catch {} },
};

const TASKS = [
  { id: 'istighfar', title: 'Astaghfirullah', ar: 'أَسْتَغْفِرُ اللّٰه', max: 200 },
  { id: 'tasbih', title: 'SubhanAllahi wa bihamdihi', ar: 'سُبْحَانَ اللّٰهِ وَبِحَمْدِهِ', max: 100 },
  { id: 'quran', title: 'Read Quran' },
  { id: 'prayers', title: '5 daily prayers' },
  { id: 'salawat', title: 'Salawat upon Muhammad ﷺ', ar: 'اللَّهُمَّ صَلِّ عَلَىٰ مُحَمَّد', max: 10 },
  { id: 'baqarah', title: 'Last two verses of Al-Baqarah', html: '<span class="sub">At night. <a href="https://quran.com/2/285-286" target="_blank" rel="noopener">Read 2:285–286</a></span>' },
  { id: 'clean', title: 'No haram videos', html: '<span class="sub">Tick at the end of the day</span>' },
];
const PRAYERS = { F: 'Fajr', D: 'Dhuhr', A: 'Asr', M: 'Maghrib', I: 'Isha' };
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l5 5L19 7"/></svg>';

let me = store.get('me');            // { name, token }
let S = store.get('state');          // last state from the sheet
let dirty = store.get('dirty') || {}; // entries not saved yet, by date
const before = {};                    // counts to restore if a tick was a mistake
let tab = 'today', view = 'today', busy = false, failed = false, timer, ver = 0;

// ---------- talking to the sheet ----------

async function api(body) {
  const res = await fetch(window.API_URL, { method: 'POST', body: JSON.stringify(body) });
  const data = await res.json();
  if (!data.ok) throw Object.assign(new Error(data.error), { code: data.code });
  return data;
}

function setState(data) {
  S = data;
  store.set('state', S);
  if (view === 'yesterday' && !S.yesterdayOpen) view = 'today';
}

function signOut(message) {
  me = S = null; dirty = {};
  ['me', 'state', 'dirty'].forEach(k => localStorage.removeItem('d7_' + k));
  tab = view = 'today'; failed = false;
  [dlg, sheet].forEach(d => d.open && d.close());
  loginScreen();
  if (message) toast(message);
}

async function refresh() {
  if (!me || busy) return;
  if (Object.keys(dirty).length) return flush();
  busy = true;
  const who = me;
  try {
    const data = await api({ action: 'state', ...me });
    if (me !== who) { busy = false; return; }
    setState(data); failed = false;
  } catch (e) { if (me !== who) { busy = false; return; } if (e.code === 'auth') { busy = false; return signOut(e.message); } failed = true; }
  busy = false;
  if (Object.keys(dirty).length) queue();
  render();
}

function queue(ms = 800) { clearTimeout(timer); timer = setTimeout(flush, ms); }

async function flush() {
  clearTimeout(timer);
  const date = Object.keys(dirty)[0];
  if (!me || !date) return;
  if (busy) return queue();
  busy = true;
  const sent = ver, who = me;
  try {
    const data = await api({ action: 'save', ...me, date, entry: dirty[date] });
    if (me !== who) { busy = false; return; }
    if (sent === ver) delete dirty[date];
    setState(data);
    failed = false;
  } catch (e) {
    if (me !== who) { busy = false; return; }
    if (e.code === 'auth') { busy = false; return signOut(e.message); }
    if (e.code === 'closed') { delete dirty[date]; toast(e.message); }
    else failed = true;
  }
  store.set('dirty', dirty);
  busy = false;
  if (Object.keys(dirty).length) queue(failed ? 8000 : 300);
  render();
}

// ---------- today's entry ----------

const dateOf = () => S[view];
const entry = () => dirty[dateOf()] || S.mine[dateOf()] || {};
const isDone = (t, e) => t.max ? (e[t.id] || 0) >= t.max : t.id === 'prayers' ? (e.prayers || '').length === 5 : !!e[t.id];
const total = e => TASKS.filter(t => isDone(t, e)).length;

function change(patch) {
  const had = total(entry());
  dirty[dateOf()] = { ...entry(), ...patch };
  ver++;
  store.set('dirty', dirty);
  if (had < 7 && total(entry()) === 7) toast('All seven done. May Allah accept it.');
  render();
  queue();
}

// ---------- screens ----------

const fmt = (d, o) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', ...o });
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
const svg = d => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const ICON = {
  today: svg('<rect x="4" y="4" width="16" height="16" rx="5"/><path d="M8.5 12.5l2.5 2.5 4.5-5.5"/>'),
  friends: svg('<circle cx="9" cy="8.5" r="3.5"/><path d="M2.5 19.5c.6-3.4 3.2-5 6.500-5s5.900 1.600 6.500 5M16 5.200a3.500 3.500 0 010 6.600M18 14.900c1.900.700 3.100 2.200 3.500 4.600"/>'),
  sadaqah: svg('<path d="M12 20s-7.500-4.500-7.500-10A4.200 4.200 0 0112 7.300 4.200 4.200 0 0119.500 10c0 5.500-7.500 10-7.500 10z"/>'),
  user: svg('<circle cx="12" cy="8" r="4"/><path d="M4.500 20c.8-4 3.700-6 7.500-6s6.700 2 7.500 6"/>'),
};

// a ring of seven segments, one per task
function ring(n, size) {
  const r = 42, seg = 2 * Math.PI * r / 7, gap = 11;
  return `<span class="ring ${n === 7 ? 'full' : ''}" style="--s:${size}px"><svg viewBox="0 0 100 100" aria-hidden="true">${[...Array(7)].map((_, i) =>
    `<circle cx="50" cy="50" r="${r}" class="${i < n ? 'on' : ''}" stroke-dasharray="${seg - gap} 999" transform="rotate(${-90 + i * 360 / 7 + 7.5} 50 50)"/>`).join('')}</svg><b>${n}</b></span>`;
}

function taskRow(t, e) {
  const done = isDone(t, e), n = e[t.id] || 0;
  return `<li class="${done ? 'done' : ''}"><div class="task" data-row="${t.id}">
    <div class="what"><b>${t.title}</b>${t.ar ? `<span class="ar" lang="ar">${t.ar}</span>` : ''}${t.html || ''}</div>
    ${t.max ? `<button class="num" data-count="${t.id}" aria-label="Count ${t.title}, ${n} of ${t.max}">${done ? t.max : `${n}/${t.max}`}</button>` : ''}
    <button class="check" role="checkbox" aria-checked="${done}" aria-label="${t.title}" data-check="${t.id}"><span>${TICK}</span></button>
  </div>${t.max && n && !done ? `<div class="mini"><i style="width:${n / t.max * 100}%"></i></div>` : ''}
  ${t.id === 'prayers' ? `<div class="prayers">${Object.entries(PRAYERS).map(([k, p]) =>
    `<button data-prayer="${k}" aria-pressed="${(e.prayers || '').includes(k)}">${p}</button>`).join('')}</div>` : ''}</li>`;
}

function todayPage() {
  const e = entry(), n = total(e), date = dateOf(), unsaved = Object.keys(dirty).length;
  const status = failed ? (unsaved ? 'Not saved yet, retrying' : 'Offline') : unsaved ? 'Saving…' : 'Saved';
  const sub = date < S.start ? `Practice day. We start ${fmt(S.start, { day: 'numeric', month: 'long' })}.`
    : view === 'yesterday' ? 'Open until 12 noon today.'
    : n === 7 ? 'May Allah accept it.' : `${7 - n} to go`;
  return `<header class="top">
    <div class="bar-top"><span>${fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      <button class="icon" data-act="account" aria-label="${me.name}, account">${ICON.user}</button></div>
    <div class="hero">${ring(n, 104)}<div><h1>${n === 7 ? 'All seven done' : `Salam, ${me.name}`}</h1><p>${sub}</p>
      <p class="saved ${failed ? 'bad' : ''}" role="status">${status}</p></div></div>
    ${S.yesterdayOpen ? `<div class="seg"><button data-view="yesterday" aria-pressed="${view === 'yesterday'}">Yesterday</button><button data-view="today" aria-pressed="${view === 'today'}">Today</button></div>` : ''}
  </header>
  <ul class="tasks">${TASKS.map(t => taskRow(t, e)).join('')}</ul>`;
}

function friendsPage() {
  const from = shift(S.today, -13);
  const week = [...Array(7)].map((_, i) => `<span>${fmt(shift(from, i), { weekday: 'narrow' })}</span>`).join('');
  return `<header class="top small"><h1>Friends</h1><p>Last 14 days</p></header>
  <div class="page">${S.people.map(p => {
    const cells = [...Array(14)].map((_, i) => {
      const d = shift(from, i), n = p.days[d];
      const cls = d < S.start ? 'pre' : n === 7 ? 'full' : d >= S.start && d <= S.lastClosed ? 'miss' : '';
      const label = `${fmt(d, { day: 'numeric', month: 'short' })}, ${d < S.start ? 'before the challenge' : `${n || 0} of 7`}`;
      return `<span class="${cls}${d === S.today ? ' now' : ''}" role="img" aria-label="${label}">${+d.slice(8)}</span>`;
    }).join('');
    return `<section class="card"><div class="person">${ring(p.days[S.today] || 0, 56)}<div><h2>${p.name}</h2>
      <p class="soft">${p.streak ? `${p.streak}-day streak` : 'No streak yet'}</p></div></div>
      <div class="cal"><div class="wk" aria-hidden="true">${week}</div>${cells}</div></section>`;
  }).join('')}
  <p class="legend soft"><i class="full"></i>All 7 <i class="miss"></i>Missed <i class="now"></i>Today</p></div>`;
}

function sadaqahPage() {
  const mine = S.people.find(p => p.name === me.name);
  const given = S.people.reduce((a, p) => a + p.paid, 0);
  return `<header class="top small"><h1>Sadaqah</h1><p>₹${S.fine} for any day that isn't 7 of 7</p></header>
  <div class="page">
    <section class="card mine"><p class="soft">You have due</p><p class="money ${mine.owed ? 'owes' : ''}">₹${mine.owed}</p>
      ${mine.owed ? `<button class="btn" data-act="pay">I gave ₹${S.fine}</button>` : '<p>Nothing to give right now.</p>'}
      ${mine.paid ? `<button class="plain" data-act="undo">Undo my last ₹${S.fine}</button>` : ''}</section>
    <section class="card list">${S.people.map(p => `<div class="due"><div><h2>${p.name}</h2>
      <p class="soft">${p.missed} missed ${p.missed === 1 ? 'day' : 'days'}, ₹${p.paid} given</p></div>
      <strong class="${p.owed ? 'owes' : ''}">${p.owed ? `₹${p.owed} due` : 'Clear'}</strong></div>`).join('')}
      <div class="due"><h2>Given together</h2><strong>₹${given}</strong></div></section></div>`;
}

const PAGES = { today: todayPage, friends: friendsPage, sadaqah: sadaqahPage };

function render() {
  if (!me) return;
  if (!S) { app.innerHTML = failed ? message('Could not reach the sheet. Check your internet.', 'retry') : splash(); return; }
  const focus = document.activeElement?.dataset;
  const key = focus && Object.keys(focus)[0], val = key && focus[key];
  const owed = S.people.find(p => p.name === me.name).owed;
  app.innerHTML = PAGES[tab]() + `<nav class="nav">${[['today', 'Today'], ['friends', 'Friends'], ['sadaqah', 'Sadaqah']].map(([id, name]) =>
    `<button data-tab="${id}" ${tab === id ? 'aria-current="page"' : ''}><span>${ICON[id]}${id === 'sadaqah' && owed ? '<em></em>' : ''}</span>${name}</button>`).join('')}</nav>`;
  if (key) app.querySelector(`[data-${key}="${val}"]`)?.focus({ preventScroll: true });
}

const splash = () => '<div class="blue center"><img src="icon.svg" alt="" width="88" height="88"><p>Loading…</p></div>';
const message = (text, act) => `<div class="blue center"><img src="icon.svg" alt="" width="88" height="88"><p>${text}</p><button class="btn light" data-act="${act}">Try again</button></div>`;

async function loginScreen() {
  app.innerHTML = splash();
  try {
    const { names } = await api({ action: 'who' });
    app.innerHTML = `<div class="blue login"><img src="icon.svg" alt="" width="72" height="72"><h1>Daily Seven</h1>
      <p>Seven things a day. Miss any, give ₹20 sadaqah.</p>
      <div class="names">${names.map(p => `<button>${p.name}</button>`).join('')}</div></div>`;
    app.querySelectorAll('.names button').forEach((b, i) => { b.onclick = () => pinScreen(names[i]); });
  } catch { app.innerHTML = message('Could not reach the sheet. Check your internet.', 'relogin'); }
}

function pinScreen(p) {
  app.innerHTML = `<form class="blue login"><h1>Salam, ${p.name}</h1>
    <p>${p.hasPin ? 'Enter your PIN.' : 'First time here. Choose a PIN so only you can fill in your days.'}</p>
    <label for="pin">${p.hasPin ? 'PIN' : 'New PIN (4 to 8 digits)'}</label>
    <input id="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="${p.hasPin ? 'current' : 'new'}-password" required>
    <p class="err" role="alert"></p>
    <button class="btn light">${p.hasPin ? 'Open' : 'Set PIN and start'}</button>
    <button type="button" class="plain" data-act="relogin">Not ${p.name}?</button></form>`;
  const form = $('form'), btn = $('.btn'), label = btn.textContent;
  $('#pin').focus();
  form.onsubmit = async ev => {
    ev.preventDefault();
    btn.disabled = true; btn.textContent = 'Opening…';
    $('.err').textContent = '';
    try {
      const { token, ...data } = await api({ action: 'login', name: p.name, pin: $('#pin').value });
      me = { name: p.name, token }; store.set('me', me);
      failed = false;
      setState(data); render(); scrollTo(0, 0);
    } catch (e) {
      $('.err').textContent = e.code ? e.message : 'Could not reach the sheet. Check your internet.';
      btn.disabled = false; btn.textContent = label;
    }
  };
}

let installer;
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); installer = ev; });

function openAccount() {
  const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  sheet.innerHTML = `<div class="grab"></div><h2>${me.name}</h2>
    ${installed ? '' : installer ? '<button class="btn" data-s="install">Add to home screen</button>'
      : '<p class="soft">To use this like an app, open your browser\'s Share or ⋮ menu and choose "Add to Home Screen".</p>'}
    <button class="btn quiet" data-s="out">Switch person</button><button class="btn quiet" data-s="close">Close</button>`;
  sheet.showModal();
}
sheet.onclick = async ev => {
  const s = ev.target === sheet ? 'close' : ev.target.closest('[data-s]')?.dataset.s;
  if (!s) return;
  sheet.close();
  if (s === 'install') { installer.prompt(); installer = null; }
  if (s === 'out') {
    if (Object.keys(dirty).length) { flush(); toast('Still saving. Try again in a moment.'); } else signOut();
  }
};

function openCounter(id) {
  const t = TASKS.find(x => x.id === id);
  const draw = () => {
    const n = entry()[id] || 0;
    $('.big', dlg).textContent = n;
    $('.of', dlg).textContent = n >= t.max ? 'Complete' : `of ${t.max}. Tap anywhere`;
    $('.bar i', dlg).style.width = (n / t.max * 100) + '%';
  };
  dlg.innerHTML = `<div class="count"><div class="bar-top"><button data-c="minus">Take one back</button><button data-c="close">Done</button></div>
    <button class="tap" data-c="tap"><span id="c-title">${t.title}</span><span class="ar" lang="ar">${t.ar}</span><span class="big"></span><span class="of"></span></button>
    <div class="bar"><i></i></div></div>`;
  dlg.onclick = ev => {
    const c = ev.target.closest('[data-c]')?.dataset.c, n = entry()[id] || 0;
    if (c === 'close') return dlg.close();
    if (c === 'minus' && n > 0) change({ [id]: n - 1 });
    if (c === 'tap' && n < t.max) {
      change({ [id]: n + 1 });
      navigator.vibrate?.(n + 1 === t.max ? 200 : 12);
    }
    draw();
  };
  draw();
  dlg.showModal();
  $('.tap', dlg).focus();
}

function toggle(id) {
  const t = TASKS.find(x => x.id === id), e = entry(), done = isDone(t, e), key = dateOf() + id;
  navigator.vibrate?.(12);
  if (t.max || id === 'prayers') {
    if (!done) before[key] = e[id];
    change({ [id]: done ? before[key] || (t.max ? 0 : '') : t.max || 'FDAMI' });
  } else change({ [id]: !done });
}

async function pay(undo) {
  if (busy) return toast('Still saving. Try again in a moment.');
  busy = true;
  const who = me;
  app.querySelectorAll('[data-act=pay],[data-act=undo]').forEach(b => { b.disabled = true; });
  try {
    const data = await api({ action: 'pay', ...me, undo });
    if (me === who) { setState(data); toast(undo ? 'Undone.' : 'Recorded. May Allah accept it.'); }
  } catch (e) { toast(e.code ? e.message : 'Could not save that. Check your internet.'); }
  busy = false;
  render();
}

let toastTimer;
function toast(text) {
  $('#toast').textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('#toast').textContent = ''; }, 3500);
}

app.addEventListener('click', ev => {
  if (ev.target.closest('a')) return;
  const b = ev.target.closest('button, [data-row]');
  if (!b) return;
  const d = b.dataset;
  if (d.tab) { tab = d.tab; render(); scrollTo(0, 0); }
  if (d.view) { view = d.view; render(); }
  if (d.count) openCounter(d.count);
  if (d.prayer) {
    const has = entry().prayers || '';
    change({ prayers: has.includes(d.prayer) ? has.replace(d.prayer, '') : has + d.prayer });
  }
  if (d.check) toggle(d.check);
  if (d.row) TASKS.find(t => t.id === d.row).max ? openCounter(d.row) : d.row !== 'prayers' && toggle(d.row);
  if (d.act === 'account') openAccount();
  if (d.act === 'pay') pay(false);
  if (d.act === 'undo') pay(true);
  if (d.act === 'retry') { failed = false; render(); refresh(); }
  if (d.act === 'relogin') loginScreen();
});

document.addEventListener('visibilitychange', () => { document.hidden ? flush() : refresh(); });
addEventListener('online', refresh);
setInterval(() => { if (!document.hidden && !dlg.open) refresh(); }, 60000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

if (me) { render(); refresh(); } else loginScreen();
