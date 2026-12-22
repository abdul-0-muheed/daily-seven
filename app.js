const $ = (s, el = document) => el.querySelector(s);
const app = $('#app'), dlg = $('#counter');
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
  { id: 'baqarah', title: 'Last two verses of Al-Baqarah', html: '<span class="soft">At night. <a href="https://quran.com/2/285-286" target="_blank" rel="noopener">Read 2:285–286</a></span>' },
  { id: 'clean', title: 'No haram videos', html: '<span class="soft">Tick at the end of the day</span>' },
];
const PRAYERS = { F: 'Fajr', D: 'Dhuhr', A: 'Asr', M: 'Maghrib', I: 'Isha' };
const TICK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l5 5L19 7"/></svg>';

let me = store.get('me');            // { name, token }
let S = store.get('state');          // last state from the sheet
let dirty = store.get('dirty') || {}; // entries not saved yet, by date
let view = 'today', busy = false, failed = false, timer, ver = 0;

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
  if (dlg.open) dlg.close();
  loginScreen();
  if (message) toast(message);
}

async function refresh() {
  if (!me || busy) return;
  if (Object.keys(dirty).length) return flush();
  busy = true;
  try { setState(await api({ action: 'state', ...me })); failed = false; }
  catch (e) { if (e.code === 'auth') { busy = false; return signOut(e.message); } failed = true; }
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
  const sent = ver;
  try {
    const data = await api({ action: 'save', ...me, date, entry: dirty[date] });
    if (sent === ver) delete dirty[date];
    setState(data);
    failed = false;
  } catch (e) {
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
  const before = total(entry());
  dirty[dateOf()] = { ...entry(), ...patch };
  ver++;
  store.set('dirty', dirty);
  if (before < 7 && total(entry()) === 7) toast('All seven done. May Allah accept it.');
  render();
  queue();
}

// ---------- screens ----------

const fmt = (d, o) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { timeZone: 'UTC', ...o });
const shift = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

function taskRow(t, e) {
  const done = isDone(t, e);
  const text = `<b>${t.title}</b>${t.ar ? `<span class="ar" lang="ar" dir="rtl" style="text-align:left">${t.ar}</span>` : ''}${t.html || ''}`;
  return `<li><div class="task">
    <div class="what">${text}</div>
    ${t.max ? `<button class="num" data-count="${t.id}" aria-label="Count ${t.title}, ${e[t.id] || 0} of ${t.max}">${e[t.id] || 0} / ${t.max}</button>` : ''}
    <button class="check" role="checkbox" aria-checked="${done}" aria-label="${t.title}" data-check="${t.id}"><span>${TICK}</span></button>
  </div>${t.id === 'prayers' ? `<div class="prayers">${Object.entries(PRAYERS).map(([k, n]) =>
    `<button data-prayer="${k}" aria-pressed="${(e.prayers || '').includes(k)}">${n}</button>`).join('')}</div>` : ''}</li>`;
}

function personRow(p) {
  const cells = [];
  for (let i = 13; i >= 0; i--) {
    const d = shift(S.today, -i), counts = d >= S.start, n = p.days[d];
    const cls = n === 7 ? 'full' : counts && d <= S.lastClosed ? 'miss' : '';
    const label = `${fmt(d, { day: 'numeric', month: 'short' })}: ${n ?? 0} of 7`;
    cells.push(`<span class="${cls}${i ? '' : ' now'}" role="img" aria-label="${label}" title="${label}">${n ?? (cls ? 0 : '')}</span>`);
  }
  return `<div class="person"><div class="row"><b>${p.name}</b><span class="soft">${p.days[S.today] || 0} of 7 today${p.streak ? `, ${p.streak}-day streak` : ''}</span></div>
    <div class="cells">${cells.join('')}</div></div>`;
}

function render() {
  if (!me) return;
  if (!S) { app.innerHTML = `<p class="loading">${failed ? 'Could not reach the sheet. Check your internet.<br><button class="plain" data-act="retry">Try again</button>' : 'Loading…'}</p>`; return; }
  const e = entry(), n = total(e), mine = S.people.find(p => p.name === me.name);
  const focus = document.activeElement?.dataset;
  const key = focus && Object.keys(focus)[0], val = key && focus[key];
  const unsaved = Object.keys(dirty).length;
  const pot = S.people.reduce((a, p) => a + p.paid, 0);

  app.innerHTML = `
  <header class="top">
    <div class="row"><span>${me.name}</span><button class="link" data-act="out">Switch person</button></div>
    <h1>${n === 7 ? 'All seven done' : `${n} of 7 done`}</h1>
    <p>${fmt(dateOf(), { weekday: 'long', day: 'numeric', month: 'long' })}${dateOf() < S.start ? `. Practice day: the challenge starts ${fmt(S.start, { day: 'numeric', month: 'long' })}.` : ''}</p>
    <div class="seven" aria-hidden="true">${TASKS.map(t => `<i class="${isDone(t, e) ? 'on' : ''}"></i>`).join('')}</div>
  </header>
  <div class="tabs" ${S.yesterdayOpen ? '' : 'hidden style="display:none"'}>
    <button data-view="yesterday" aria-pressed="${view === 'yesterday'}">Yesterday</button>
    <button data-view="today" aria-pressed="${view === 'today'}">Today</button>
  </div>
  ${view === 'yesterday' ? '<p class="soft" style="margin:0 4px 12px">You can finish filling this in until 12 noon.</p>' : ''}
  <ul class="tasks" ${S.yesterdayOpen ? '' : 'style="margin-top:18px"'}>${TASKS.map(t => taskRow(t, e)).join('')}</ul>
  <p class="soft saved ${failed ? 'bad' : ''}" role="status">${failed ? (unsaved ? 'Not saved yet. Trying again soon.' : 'Offline. Showing the last saved data.') : unsaved ? 'Saving…' : 'Saved'}</p>

  <section><h2>The three of us</h2>
    <div class="card">${S.people.map(personRow).join('')}</div>
    <p class="soft note">Last 14 days, today outlined. Blue is all 7, red is a missed day.</p>
  </section>

  <section><h2>Sadaqah</h2>
    <div class="card">${S.people.map(p => `<div class="due"><div class="row"><div><b>${p.name}</b><div class="soft">${p.missed} missed ${p.missed === 1 ? 'day' : 'days'}, ₹${p.paid} given</div></div>
      <strong class="${p.owed ? 'owes' : ''}">${p.owed ? `₹${p.owed} due` : 'Nothing due'}</strong></div></div>`).join('')}
      ${mine.owed ? `<div class="pay"><button class="btn" data-act="pay">I gave ₹${S.fine}</button></div>` : ''}
    </div>
    <p class="soft note">₹${S.fine} for each day that isn't 7 of 7, however many tasks were missed. ₹${pot} given together so far.</p>
    ${mine.paid ? '<button class="plain" data-act="undo">Undo my last ₹' + S.fine + '</button>' : ''}
  </section>`;
  if (key) app.querySelector(`[data-${key}="${val}"]`)?.focus({ preventScroll: true });
}

async function loginScreen() {
  app.innerHTML = '<p class="loading">Loading…</p>';
  try {
    const { names } = await api({ action: 'who' });
    app.innerHTML = `<div class="login"><h1>Daily Seven</h1><p>Seven things a day. Miss any, give ₹20 sadaqah.</p>
      <div class="names">${names.map(p => `<button>${p.name}</button>`).join('')}</div></div>`;
    app.querySelectorAll('.names button').forEach((b, i) => { b.onclick = () => pinScreen(names[i]); });
  } catch {
    app.innerHTML = '<p class="loading">Could not reach the sheet. Check your internet.<br><button class="plain" data-act="relogin">Try again</button></p>';
  }
}

function pinScreen(p) {
  app.innerHTML = `<form class="login"><h1>Salam, ${p.name}</h1>
    <p>${p.hasPin ? 'Enter your PIN.' : 'First time here. Choose a PIN so only you can fill in your days.'}</p>
    <label for="pin">${p.hasPin ? 'PIN' : 'New PIN (4 to 8 digits)'}</label>
    <input id="pin" type="password" inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" autocomplete="${p.hasPin ? 'current' : 'new'}-password" required>
    <p class="err" role="alert"></p>
    <button class="btn">${p.hasPin ? 'Open' : 'Set PIN and start'}</button>
    <button type="button" class="plain" data-act="relogin">Not ${p.name}?</button></form>`;
  const form = $('form'), btn = $('.btn');
  $('#pin').focus();
  form.onsubmit = async ev => {
    ev.preventDefault();
    btn.disabled = true;
    $('.err').textContent = '';
    try {
      const { token, ...data } = await api({ action: 'login', name: p.name, pin: $('#pin').value });
      me = { name: p.name, token }; store.set('me', me);
      view = 'today'; failed = false;
      setState(data); render(); scrollTo(0, 0);
    } catch (e) {
      $('.err').textContent = e.code ? e.message : 'Could not reach the sheet. Check your internet.';
      btn.disabled = false;
    }
  };
}

function openCounter(id) {
  const t = TASKS.find(x => x.id === id);
  const draw = () => {
    const n = entry()[id] || 0;
    $('.big', dlg).textContent = n;
    $('.of', dlg).textContent = n >= t.max ? 'Complete' : `of ${t.max}. Tap anywhere here`;
    $('.bar i', dlg).style.width = (n / t.max * 100) + '%';
  };
  dlg.innerHTML = `<div class="count"><div class="row"><button data-c="close">Close</button><button data-c="minus">Take one back</button></div>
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

async function pay(undo) {
  if (busy) return toast('Still saving. Try again in a moment.');
  busy = true;
  app.querySelectorAll('[data-act=pay],[data-act=undo]').forEach(b => { b.disabled = true; });
  try {
    setState(await api({ action: 'pay', ...me, undo }));
    toast(undo ? 'Undone.' : 'Recorded. May Allah accept it.');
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
  const b = ev.target.closest('button');
  if (!b) return;
  const d = b.dataset;
  if (d.view) { view = d.view; render(); }
  if (d.count) openCounter(d.count);
  if (d.prayer) {
    const has = entry().prayers || '';
    change({ prayers: has.includes(d.prayer) ? has.replace(d.prayer, '') : has + d.prayer });
  }
  if (d.check) {
    const t = TASKS.find(x => x.id === d.check), done = isDone(t, entry());
    change({ [t.id]: t.max ? (done ? 0 : t.max) : t.id === 'prayers' ? (done ? '' : 'FDAMI') : !done });
  }
  if (d.act === 'pay') pay(false);
  if (d.act === 'undo') pay(true);
  if (d.act === 'retry') refresh();
  if (d.act === 'relogin') loginScreen();
  if (d.act === 'out') Object.keys(dirty).length ? (flush(), toast('Saving first. Try again in a moment.')) : signOut();
});

document.addEventListener('visibilitychange', () => { document.hidden ? flush() : refresh(); });
addEventListener('online', refresh);
setInterval(() => { if (!document.hidden && !dlg.open) refresh(); }, 60000);

if (me) { render(); refresh(); } else loginScreen();
