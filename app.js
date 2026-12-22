const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), dlg = $('#counter'), sheet = $('#sheet');
const store = {
  get: k => { try { return JSON.parse(localStorage.getItem('d7_' + k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('d7_' + k, JSON.stringify(v)); } catch {} },
};

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const PRAYERS = { F: 'Fajr', D: 'Dhuhr', A: 'Asr', M: 'Maghrib', I: 'Isha' };
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l5 5L19 7"/></svg>';

let me = store.get('me');            // { name, token }
let S = store.get('state');          // last state from the sheet
if (!S?.tasks) S = null;              // saved by an older version of the app
let dirty = store.get('dirty') || {}; // entries not saved yet, by date
const before = {};                    // counts to restore if a tick was a mistake
let A = null;                         // the admin screen, while it is open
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
  me = S = A = null; dirty = {};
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
const list = () => S.tasks[dateOf()];
const task = id => list().find(t => t.id === id);
const isDone = (t, e) => t.type === 'count' ? (e[t.id] || 0) >= t.target : t.type === 'prayers' ? (e[t.id] || '').length === 5 : !!e[t.id];
const total = e => list().filter(t => isDone(t, e)).length;

function change(patch) {
  const had = total(entry());
  dirty[dateOf()] = { ...entry(), ...patch };
  ver++;
  store.set('dirty', dirty);
  if (had < list().length && total(entry()) === list().length) toast('All done. May Allah accept it.');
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

// a ring with one segment per task
function ring(n, of, size) {
  const r = 42, seg = 2 * Math.PI * r / of, dash = Math.max(seg - 11, 1), turn = 360 / of;
  return `<span class="ring ${n === of ? 'full' : ''}" style="--s:${size}px"><svg viewBox="0 0 100 100" aria-hidden="true">${[...Array(of)].map((_, i) =>
    `<circle cx="50" cy="50" r="${r}" class="${i < n ? 'on' : ''}" stroke-dasharray="${dash} 999" transform="rotate(${-90 + i * turn + 7.5} 50 50)"/>`).join('')}</svg><b>${n}</b></span>`;
}

// when a prayer was marked: a tap time not saved yet, or "05:42" / "00:20 next day" from the sheet
function prayerTime(e, k) {
  const t = (e.prayers || '').includes(k) && e.prayerTimes?.[k];
  if (!t) return '';
  const [time, late] = typeof t === 'number'
    ? [new Date(t), new Date(t).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) !== dateOf()]
    : [new Date(`2000-01-01T${t.slice(0, 5)}:00+05:30`), t.length > 5];
  const text = time.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
  return `<small>${text}</small>${late ? '<small>next day</small>' : ''}`;
}

function setPrayers(marked) {
  const e = entry(), times = {};
  for (const k of marked) times[k] = (e.prayers || '').includes(k) ? e.prayerTimes?.[k] : Date.now();
  change({ prayers: marked, prayerTimes: times });
}

function taskRow(t, e) {
  const done = isDone(t, e), n = e[t.id] || 0;
  return `<li class="${done ? 'done' : ''}"><div class="task" data-row="${t.id}">
    <div class="what"><b>${esc(t.title)}</b>${t.ar ? `<span class="ar" lang="ar">${esc(t.ar)}</span>` : ''}${
      t.note || t.link ? `<span class="sub">${esc(t.note)} ${t.link ? `<a href="${esc(t.link)}" target="_blank" rel="noopener">Open link</a>` : ''}</span>` : ''}</div>
    ${t.type === 'count' ? `<button class="num" data-count="${t.id}" aria-label="Count ${esc(t.title)}, ${n} of ${t.target}">${done ? t.target : `${n}/${t.target}`}</button>` : ''}
    <button class="check" role="checkbox" aria-checked="${done}" aria-label="${esc(t.title)}" data-check="${t.id}"><span>${TICK}</span></button>
  </div>${t.type === 'count' && n && !done ? `<div class="mini"><i style="width:${n / t.target * 100}%"></i></div>` : ''}
  ${t.type === 'prayers' ? `<div class="prayers">${Object.entries(PRAYERS).map(([k, p]) =>
    `<button data-prayer="${k}" aria-pressed="${(e.prayers || '').includes(k)}">${p}${prayerTime(e, k)}</button>`).join('')}</div>` : ''}</li>`;
}

function todayPage() {
  const e = entry(), n = total(e), of = list().length, date = dateOf(), unsaved = Object.keys(dirty).length;
  const status = failed ? (unsaved ? 'Not saved yet, retrying' : 'Offline') : unsaved ? 'Saving…' : 'Saved';
  const sub = date < S.start ? `Practice day. We start ${fmt(S.start, { day: 'numeric', month: 'long' })}.`
    : view === 'yesterday' ? 'Open until 12 noon today.'
    : n === of ? 'May Allah accept it.' : `${of - n} to go`;
  return `<header class="top">
    <div class="bar-top"><span>${fmt(date, { weekday: 'long', day: 'numeric', month: 'long' })}</span>
      <button class="icon" data-act="account" aria-label="${me.name}, account">${ICON.user}</button></div>
    <div class="hero">${ring(n, of, 104)}<div><h1>${n === of ? 'All done' : `Salam, ${me.name}`}</h1><p>${sub}</p>
      <p class="saved ${failed ? 'bad' : ''}" role="status">${status}</p></div></div>
    ${S.yesterdayOpen ? `<div class="seg"><button data-view="yesterday" aria-pressed="${view === 'yesterday'}">Yesterday</button><button data-view="today" aria-pressed="${view === 'today'}">Today</button></div>` : ''}
  </header>
  ${S.nextFrom ? `<p class="soft notice">The task list changes on ${fmt(S.nextFrom, { day: 'numeric', month: 'long' })}.</p>` : ''}
  <ul class="tasks">${list().map(t => taskRow(t, e)).join('')}</ul>`;
}

function friendsPage() {
  const from = shift(S.today, -13), of = S.tasks[S.today].length;
  const week = [...Array(7)].map((_, i) => `<span>${fmt(shift(from, i), { weekday: 'narrow' })}</span>`).join('');
  return `<header class="top small"><h1>Friends</h1><p>Last 14 days</p></header>
  <div class="page">${S.people.map(p => {
    const cells = [...Array(14)].map((_, i) => {
      const d = shift(from, i), n = p.days[d];
      const cls = d < S.start ? 'pre' : p.full[d] ? 'full' : d >= S.start && d <= S.lastClosed ? 'miss' : '';
      const label = `${fmt(d, { day: 'numeric', month: 'short' })}, ${d < S.start ? 'before the challenge' : p.full[d] ? 'all done' : `${n || 0} done`}`;
      return `<span class="${cls}${d === S.today ? ' now' : ''}" role="img" aria-label="${label}">${+d.slice(8)}</span>`;
    }).join('');
    return `<section class="card"><div class="person">${ring(p.days[S.today] || 0, of, 56)}<div><h2>${p.name}</h2>
      <p class="soft">${p.streak ? `${p.streak}-day streak` : 'No streak yet'}</p></div></div>
      <div class="cal"><div class="wk" aria-hidden="true">${week}</div>${cells}</div></section>`;
  }).join('')}
  <p class="legend soft"><i class="full"></i>All done <i class="miss"></i>Missed <i class="now"></i>Today</p></div>`;
}

function sadaqahPage() {
  const mine = S.people.find(p => p.name === me.name);
  const given = S.people.reduce((a, p) => a + p.paid, 0);
  return `<header class="top small"><h1>Sadaqah</h1><p>₹${S.fine} for any day with a missed task</p></header>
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
  if (!me || A) return;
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
      <p>Finish every task, every day. Miss any, give ₹20 sadaqah.</p>
      <div class="names">${names.map(p => `<button>${p.name}</button>`).join('')}</div>
      <button class="plain" data-act="admin">Admin</button></div>`;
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
    <button class="btn quiet" data-s="admin">Admin: change tasks</button>
    <button class="btn quiet" data-s="out">Switch person</button><button class="btn quiet" data-s="close">Close</button>`;
  sheet.showModal();
}
sheet.onclick = async ev => {
  const above = ev.target === sheet && ev.clientY < sheet.getBoundingClientRect().top;
  const s = above ? 'close' : ev.target.closest('[data-s]')?.dataset.s;
  if (!s) return;
  sheet.close();
  if (s === 'admin') adminLogin();
  if (s === 'discard') closeAdmin();
  if (s === 'remove') { A.tasks.splice(A.editing, 1); A.changed = true; adminScreen(); }
  if (s === 'install') { installer.prompt(); installer = null; }
  if (s === 'out') {
    if (Object.keys(dirty).length) { flush(); toast('Still saving. Try again in a moment.'); } else signOut();
  }
};

function openCounter(id) {
  const t = task(id);
  const draw = () => {
    const n = entry()[id] || 0;
    $('.big', dlg).textContent = n;
    $('.of', dlg).textContent = n >= t.target ? 'Complete' : `of ${t.target}. Tap anywhere`;
    $('.bar i', dlg).style.width = (n / t.target * 100) + '%';
  };
  dlg.innerHTML = `<div class="count"><div class="bar-top"><button data-c="minus">Take one back</button><button data-c="close">Done</button></div>
    <button class="tap" data-c="tap"><span id="c-title">${t.title}</span><span class="ar" lang="ar">${t.ar}</span><span class="big"></span><span class="of"></span></button>
    <div class="bar"><i></i></div></div>`;
  dlg.onclick = ev => {
    const c = ev.target.closest('[data-c]')?.dataset.c, n = entry()[id] || 0;
    if (c === 'close') return dlg.close();
    if (c === 'minus' && n > 0) change({ [id]: n - 1 });
    if (c === 'tap' && n < t.target) {
      change({ [id]: n + 1 });
      navigator.vibrate?.(n + 1 === t.target ? 200 : 12);
    }
    draw();
  };
  draw();
  dlg.showModal();
  $('.tap', dlg).focus();
}

function toggle(id) {
  const t = task(id), e = entry(), done = isDone(t, e), key = dateOf() + id;
  navigator.vibrate?.(12);
  if (t.type === 'prayers') {
    if (!done) before[key] = { prayers: e.prayers || '', prayerTimes: e.prayerTimes };
    done ? change(before[key] || { prayers: '', prayerTimes: {} }) : setPrayers('FDAMI');
  } else if (t.type === 'count') {
    if (!done) before[key] = e[id];
    change({ [id]: done ? before[key] || 0 : t.target });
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

// ---------- admin ----------

function closeAdmin() {
  A = null;
  scrollTo(0, 0);
  if (me) { render(); refresh(); } else loginScreen();
}

async function adminLogin() {
  A = {};
  app.innerHTML = splash();
  let info;
  try { info = await api({ action: 'who' }); } catch { A = null; toast('Could not reach the sheet. Check your internet.'); return me ? render() : loginScreen(); }
  const isNew = !info.admin.hasPin;
  const blocked = isNew && me?.name !== info.owner;
  app.innerHTML = `<form class="blue login"><h1>Admin</h1>
    <p>${blocked ? `${info.owner} needs to set this up first: sign in as ${info.owner}, tap the person icon, then Admin.`
      : isNew ? 'Choose an admin PIN. Make it different from your own PIN.' : 'Enter the admin PIN to change the tasks.'}</p>
    ${blocked ? '' : `<label for="pin">${isNew ? 'New admin PIN (6 to 8 digits)' : 'Admin PIN'}</label>
    <input id="pin" type="password" inputmode="numeric" pattern="[0-9]{6,8}" maxlength="8" autocomplete="off" required>
    <p class="err" role="alert"></p>
    <button class="btn light">${isNew ? 'Set PIN and open' : 'Open'}</button>`}
    <button type="button" class="plain" data-act="admin-close">Go back</button></form>`;
  if (blocked) return;
  $('#pin').focus();
  $('form').onsubmit = async ev => {
    ev.preventDefault();
    const btn = $('.btn', ev.target);
    btn.disabled = true; $('.err').textContent = '';
    try {
      const data = await api({ action: 'login', name: 'Admin', pin: $('#pin').value, ownerToken: isNew ? me.token : undefined });
      if (!A) return;
      A = data; adminScreen(); scrollTo(0, 0);
    } catch (e) {
      if (!A) return;
      $('.err').textContent = e.code ? e.message : 'Could not reach the sheet. Check your internet.';
      btn.disabled = false;
    }
  };
}

const HOW = { tick: 'Tick when done', count: 'Counter', prayers: 'Five prayer buttons' };

function adminScreen() {
  const when = A.from === A.today ? 'Changes show at once, as the challenge has not started.'
    : `Changes start tomorrow, ${fmt(A.from, { day: 'numeric', month: 'long' })}. Today stays the same.`;
  const last = A.tasks.length - 1;
  app.innerHTML = `<header class="top small"><div class="bar-top"><h1>Tasks</h1><button class="link" data-act="admin-close">Close</button></div><p>${when}</p></header>
  <ul class="tasks">${A.tasks.map((t, i) => `<li><div class="task edit">
    <button class="what" data-edit="${i}"><b>${esc(t.title)}</b><span class="sub">${t.type === 'count' ? `Counter, ${t.target} times` : HOW[t.type]}</span></button>
    <button class="move" data-move="${i}>${i - 1}" ${i ? '' : 'disabled'} aria-label="Move ${esc(t.title)} up">${svg('<path d="M6 15l6-6 6 6"/>')}</button>
    <button class="move" data-move="${i}>${i + 1}" ${i < last ? '' : 'disabled'} aria-label="Move ${esc(t.title)} down">${svg('<path d="M6 9l6 6 6-6"/>')}</button>
  </div></li>`).join('')}</ul>
  <div class="page"><button class="btn quiet" data-act="add" ${last >= 14 ? 'disabled' : ''}>Add a task</button></div>
  <div class="nav savebar"><button class="btn" data-act="admin-save" ${A.changed ? '' : 'disabled'}>${A.changed ? 'Save changes' : 'No changes to save'}</button></div>`;
}

function editTask(i) {
  const isNew = i === A.tasks.length, t = A.tasks[i] || { title: '', ar: '', note: '', link: '', type: 'tick', target: 100 };
  const fresh = !t.id;                 // how a saved task is done stays fixed, so past days keep their meaning
  const types = Object.keys(HOW).filter(k => k !== 'prayers' || t.type === 'prayers' || !A.tasks.some(x => x.type === 'prayers'));
  A.editing = i;
  sheet.innerHTML = `<div class="grab"></div><h2>${isNew ? 'New task' : 'Edit task'}</h2><form class="fields">
    <label>Name<input name="title" maxlength="60" required value="${esc(t.title)}"></label>
    ${fresh ? `<fieldset><legend>How is it done?</legend>${types.map(k => `<label class="pick"><input type="radio" name="type" value="${k}" ${t.type === k ? 'checked' : ''}><span>${HOW[k]}</span></label>`).join('')}</fieldset>` : ''}
    <label class="target">How many times?<input name="target" type="number" inputmode="numeric" min="1" max="10000" value="${t.target}"></label>
    <label>Arabic (optional)<input name="ar" class="ar" dir="rtl" maxlength="200" value="${esc(t.ar)}"></label>
    <label>Note (optional)<input name="note" maxlength="80" value="${esc(t.note)}"></label>
    <label>Link (optional)<input name="link" type="url" pattern="https://.*" title="Start with https://" placeholder="https://" maxlength="300" value="${esc(t.link)}"></label>
    <button class="btn">${isNew ? 'Add task' : 'Done'}</button></form>
    ${isNew || A.tasks.length < 2 ? '' : '<button class="btn quiet danger" data-s="remove">Remove this task</button>'}
    <button class="btn quiet" data-s="close">Cancel</button>`;
  const f = $('form', sheet), type = () => fresh ? f.elements.type.value : t.type;
  const sync = () => { const c = type() === 'count'; $('.target', f).hidden = !c; f.elements.target.disabled = !c; };
  f.onchange = sync; sync();
  f.onsubmit = ev => {
    ev.preventDefault();
    const v = k => f.elements[k].value.trim();
    if (!v('title')) { f.elements.title.value = ''; return f.reportValidity(); }
    A.tasks[i] = { ...t, title: v('title'), ar: v('ar'), note: v('note'), link: v('link'), type: type(), target: type() === 'count' ? +v('target') : 1 };
    A.changed = true;
    sheet.close(); adminScreen();
  };
  sheet.showModal();
}

function askDiscard() {
  sheet.innerHTML = `<div class="grab"></div><h2>Leave without saving?</h2><p class="soft">Your task changes will be lost.</p>
    <button class="btn" data-s="close">Keep editing</button><button class="btn quiet danger" data-s="discard">Discard changes</button>`;
  sheet.showModal();
}

async function saveTasks(btn) {
  btn.disabled = true; btn.textContent = 'Saving…';
  const { token } = A;
  try {
    const data = await api({ action: 'saveTasks', name: 'Admin', token, tasks: A.tasks });
    if (!A) return;
    A = { ...data, token };
    toast(A.from === A.today ? 'Saved. The new list is live.' : 'Saved. The new list starts tomorrow.');
    adminScreen();
  } catch (e) {
    if (!A) return;
    toast(e.code ? e.message : 'Could not save that. Check your internet.');
    adminScreen();
  }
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
    setPrayers(has.includes(d.prayer) ? has.replace(d.prayer, '') : has + d.prayer);
  }
  if (d.check) toggle(d.check);
  if (d.row) ({ count: openCounter, tick: toggle })[task(d.row).type]?.(d.row);
  if (d.act === 'admin') adminLogin();
  if (d.act === 'admin-close') A.changed ? askDiscard() : closeAdmin();
  if (d.act === 'admin-save') saveTasks(b);
  if (d.act === 'add') editTask(A.tasks.length);
  if (d.edit) editTask(+d.edit);
  if (d.move) {
    const [i, to] = d.move.split('>').map(Number);
    [A.tasks[i], A.tasks[to]] = [A.tasks[to], A.tasks[i]];
    A.changed = true; adminScreen();
  }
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
