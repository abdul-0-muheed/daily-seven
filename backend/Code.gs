// Backend for the Daily Seven challenge. Lives inside the Google Sheet
// (Extensions > Apps Script) and is deployed as a web app.

const NAMES = ['Zahi', 'Mushi', 'Muheed'];
const START = '2026-12-23';   // first day that counts
const FINE = 20;              // rupees per missed day
const LOCK_HOUR = 12;         // yesterday can still be edited until this hour
const TZ = 'Asia/Kolkata';
const ADMIN = 'Admin';
const OWNER = 'Muheed';       // only this person can set the admin PIN the first time

// The starting tasks. Once the admin saves changes, the Tasks tab is used instead.
// type: tick (yes/no), count (tap counter up to target) or prayers (the five daily prayers)
const DEFAULT_TASKS = [
  { id: 'istighfar', title: 'Astaghfirullah', ar: 'أَسْتَغْفِرُ اللّٰه', note: '', link: '', type: 'count', target: 200 },
  { id: 'tasbih', title: 'SubhanAllahi wa bihamdihi', ar: 'سُبْحَانَ اللّٰهِ وَبِحَمْدِهِ', note: '', link: '', type: 'count', target: 100 },
  { id: 'quran', title: 'Read Quran', ar: '', note: '', link: '', type: 'tick', target: 1 },
  { id: 'prayers', title: '5 daily prayers', ar: '', note: '', link: '', type: 'prayers', target: 5 },
  { id: 'salawat', title: 'Salawat upon Muhammad ﷺ', ar: 'اللَّهُمَّ صَلِّ عَلَىٰ مُحَمَّد', note: '', link: '', type: 'count', target: 10 },
  { id: 'baqarah', title: 'Last two verses of Al-Baqarah', ar: '', note: 'At night', link: 'https://quran.com/2/285-286', type: 'tick', target: 1 },
  { id: 'clean', title: 'No haram videos', ar: '', note: 'Tick at the end of the day', link: '', type: 'tick', target: 1 },
];
// Log columns of the starting tasks. Tasks added later get their own column, headed "Title [id]".
const FIRST_COLS = { istighfar: 2, tasbih: 3, quran: 4, prayers: 5, salawat: 6, baqarah: 7, clean: 8 };

const SHEETS = {
  Log: ['Date', 'Name', 'Astaghfirullah (200)', 'SubhanAllahi wa bihamdihi (100)', 'Quran',
        'Prayers (F D A M I)', 'Salawat (10)', 'Last 2 of Al-Baqarah', 'No haram videos',
        'Tasks done', 'Result', 'Updated'],
  Sadaqah: ['Time', 'Name', 'Amount'],
  Tasks: ['From', 'ID', 'Title', 'Arabic', 'Note', 'Link', 'Type', 'Target'],
  People: ['Name', 'PIN (scrambled; clear this cell to reset)', 'Salt'],
};

function doGet() {
  return out_({ ok: true, app: 'Daily Seven' });
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    return out_(Object.assign({ ok: true }, handle_(JSON.parse(e.postData.contents))));
  } catch (err) {
    if (!err.code) console.error(err);
    return out_({ ok: false, code: err.code || 'server', error: err.code ? err.message : 'Something went wrong. Try again.' });
  } finally {
    lock.releaseLock();
  }
}

function handle_(req) {
  if (req.action === 'who') {
    const people = people_();
    return { names: NAMES.map(n => ({ name: n, hasPin: !!people[n].hash })), admin: { hasPin: !!people[ADMIN].hash }, owner: OWNER };
  }
  if (req.name === ADMIN) return admin_(req);
  if (NAMES.indexOf(req.name) < 0) fail_('bad', 'Pick your name first.');
  if (req.action === 'login') return login_(req);

  const person = people_()[req.name];
  if (!person.hash || req.token !== token_(person)) fail_('auth', 'Please enter your PIN again.');

  if (req.action === 'save') save_(req.name, req.date, req.entry || {});
  else if (req.action === 'pay') pay_(req.name, req.undo === true);
  else if (req.action !== 'state') fail_('bad', 'Unknown request.');
  return state_(req.name);
}

// ---------- sign in ----------

function login_(req) {
  const pin = String(req.pin || '');
  const isAdmin = req.name === ADMIN;
  if (!(isAdmin ? /^\d{6,8}$/ : /^\d{4,8}$/).test(pin)) fail_('pin', isAdmin ? 'Use 6 to 8 digits.' : 'Use 4 to 8 digits.');
  const cache = CacheService.getScriptCache();
  const key = 'fails_' + req.name;
  const fails = Number(cache.get(key) || 0);
  if (fails >= 8) fail_('pin', 'Too many wrong tries. Wait 10 minutes.');

  const person = people_()[req.name];
  if (!person.hash) {
    if (isAdmin) {
      const owner = people_()[OWNER];
      if (!owner.hash || req.ownerToken !== token_(owner)) fail_('pin', 'Only ' + OWNER + ' can set the admin PIN.');
    }
    person.salt = 's' + Utilities.getUuid();
    person.hash = 'h' + sha_(person.salt + pin);
    sheet_('People').getRange(person.row, 2, 1, 2).setValues([[person.hash, person.salt]]);
  } else if (person.hash !== 'h' + sha_(person.salt + pin)) {
    cache.put(key, String(fails + 1), 600);
    fail_('pin', 'That PIN is not right.');
  }
  return Object.assign({ token: token_(person) }, isAdmin ? adminState_() : state_(req.name));
}

function token_(person) {
  const props = PropertiesService.getScriptProperties();
  let secret = props.getProperty('secret');
  if (!secret) {
    secret = Utilities.getUuid() + Utilities.getUuid();
    props.setProperty('secret', secret);
  }
  return sha_(secret + '|' + person.name + '|' + person.hash);
}

function sha_(text) {
  return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text)
    .map(b => ('0' + (b & 255).toString(16)).slice(-2)).join('');
}

function people_() {
  const sh = sheet_('People');
  const rows = sh.getDataRange().getValues();
  const found = {};
  const all = NAMES.concat(ADMIN);
  rows.forEach((r, i) => {
    if (i && all.indexOf(r[0]) >= 0) found[r[0]] = { name: r[0], hash: String(r[1]), salt: String(r[2]), row: i + 1 };
  });
  all.forEach(n => {
    if (found[n]) return;
    const row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 3).setValues([[n, '', '']]);
    found[n] = { name: n, hash: '', salt: '', row: row };
  });
  return found;
}

// ---------- admin and tasks ----------

function admin_(req) {
  if (req.action === 'login') return login_(req);
  const person = people_()[ADMIN];
  if (!person.hash || req.token !== token_(person)) fail_('auth', 'Please enter the admin PIN again.');
  if (req.action === 'saveTasks') saveTasks_(req.tasks);
  else if (req.action !== 'state') fail_('bad', 'Unknown request.');
  return adminState_();
}

// Changes never touch a day that has already begun, except before the challenge starts.
function changeDay_() {
  const today = clock_().today;
  return today < START ? today : shift_(today, 1);
}

function adminState_() {
  const from = changeDay_();
  return { from: from, today: clock_().today, tasks: tasksOn_(versions_(), from) };
}

// Every saved task list, oldest first: [{ from, tasks }]
function versions_() {
  const list = [];
  sheet_('Tasks').getDataRange().getValues().slice(1).forEach(r => {
    if (!r[1]) return;
    const from = day_(r[0]);
    let v = list.filter(x => x.from === from)[0];
    if (!v) list.push(v = { from: from, tasks: [] });
    v.tasks.push({ id: String(r[1]), title: String(r[2]), ar: String(r[3]), note: String(r[4]), link: String(r[5]),
                   type: String(r[6]), target: Number(r[7]) || 1 });
  });
  list.sort((a, b) => (a.from < b.from ? -1 : 1));
  return list.length ? list : [{ from: '2026-12-22', tasks: DEFAULT_TASKS }];
}

function tasksOn_(versions, date) {
  let found = versions[0];
  versions.forEach(v => { if (v.from <= date) found = v; });
  return found.tasks;
}

function saveTasks_(raw) {
  if (!Array.isArray(raw) || !raw.length) fail_('bad', 'Keep at least one task.');
  if (raw.length > 15) fail_('bad', 'Use 15 tasks or fewer.');
  // a leading = + - @ would make the sheet treat the text as a formula
  const text = (v, max) => String(v || '').replace(/\s+/g, ' ').replace(/^[=+\-@'\s]+/, '').trim().slice(0, max);
  const versions = versions_();
  const types = {};
  versions.forEach(v => v.tasks.forEach(t => { types[t.id] = t.type; }));
  const seen = {};

  const tasks = raw.map(t => {
    const title = text(t.title, 60);
    if (!title) fail_('bad', 'Every task needs a name.');
    if (['tick', 'count', 'prayers'].indexOf(t.type) < 0) fail_('bad', 'Pick how "' + title + '" is done.');
    let id = String(t.id || '');
    if (!types[id]) id = t.type === 'prayers' ? 'prayers' : 't' + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    if (types[id] && types[id] !== t.type) fail_('bad', 'To change how "' + title + '" is done, remove it and add a new task.');
    if (seen[id]) fail_('bad', '"' + title + '" is in the list twice.');
    seen[id] = true;
    const target = Math.floor(Number(t.target));
    if (t.type === 'count' && !(target >= 1 && target <= 10000)) fail_('bad', 'The count for "' + title + '" must be 1 to 10000.');
    const link = String(t.link || '').trim();
    if (link && !/^https:\/\/[^\s"'<>]{3,300}$/.test(link)) fail_('bad', 'The link for "' + title + '" must start with https://');
    return { id: id, title: title, ar: text(t.ar, 200), note: text(t.note, 80), link: link, type: t.type,
             target: t.type === 'count' ? target : t.type === 'prayers' ? 5 : 1 };
  });

  const from = changeDay_();
  const rows = [];
  versions.filter(v => v.from !== from).concat({ from: from, tasks: tasks }).forEach(v =>
    v.tasks.forEach(t => rows.push([v.from, t.id, t.title, t.ar, t.note, t.link, t.type, String(t.target)])));
  const sh = sheet_('Tasks');
  const old = sh.getLastRow() - 1;
  sh.getRange(2, 1, rows.length, 8).setValues(rows);
  if (old > rows.length) sh.getRange(rows.length + 2, 1, old - rows.length, 8).clearContent();
}

// ---------- daily log ----------

function clean_(raw, tasks) {
  const e = {};
  tasks.forEach(t => {
    const v = raw[t.id];
    if (t.type === 'count') e[t.id] = Math.max(0, Math.min(t.target, Math.floor(Number(v) || 0)));
    else if (t.type === 'prayers') e[t.id] = 'FDAMI'.split('').filter(p => String(v || '').indexOf(p) >= 0).join('');
    else e[t.id] = v === true || v === 'Yes';
  });
  return e;
}

const PRAYERS = { F: 'Fajr', D: 'Dhuhr', A: 'Asr', M: 'Maghrib', I: 'Isha' };

// "Fajr 05:42, Isha 00:20 next day" <-> { F: '05:42', I: '00:20 next day' }
function readTimes_(cell) {
  const times = {};
  Object.keys(PRAYERS).forEach(k => {
    const m = new RegExp(PRAYERS[k] + ' (\\d\\d:\\d\\d( next day)?)').exec(String(cell || ''));
    if (m) times[k] = m[1];
  });
  return times;
}

// A prayer just marked arrives with its tap time in milliseconds. Others keep the time already saved.
function times_(date, marked, sent, old) {
  const now = Date.now();
  const show = ms => {
    const d = new Date(ms);
    const day = Utilities.formatDate(d, TZ, 'yyyy-MM-dd');
    const time = Utilities.formatDate(d, TZ, 'HH:mm');
    return day === date ? time : day === shift_(date, 1) ? time + ' next day' : '';
  };
  const times = {};
  marked.split('').forEach(k => {
    const ms = sent && sent[k];
    let t = typeof ms === 'number' && ms <= now + 120000 ? show(ms) : '';
    if (!t && old && old.prayers.indexOf(k) >= 0) t = old.prayerTimes[k] || '';
    else if (!t) t = show(now);
    if (t) times[k] = t;
  });
  return times;
}

function count_(e, tasks) {
  return tasks.filter(t => t.type === 'count' ? e[t.id] >= t.target
    : t.type === 'prayers' ? e[t.id].length === 5 : e[t.id]).length;
}

// which Log column (from 0) holds which task
function cols_(header) {
  const cols = Object.assign({}, FIRST_COLS);
  header.forEach((h, i) => {
    const m = /\[(\w+)\]$/.exec(String(h));
    if (m) cols[m[1]] = i;
  });
  return cols;
}

function log_(versions) {
  const rows = sheet_('Log').getDataRange().getValues();
  const cols = cols_(rows[0]);
  return rows.slice(1).map((r, i) => {
    const date = day_(r[0]);
    const tasks = tasksOn_(versions, date);
    const raw = {};
    tasks.forEach(t => { raw[t.id] = t.id in cols ? r[cols[t.id]] : ''; });
    const entry = clean_(raw, tasks);
    const n = count_(entry, tasks);
    if ('prayers' in entry) entry.prayerTimes = readTimes_(r[cols.prayerTimes]);
    return { row: i + 2, date: date, name: r[1], entry: entry, count: n, full: n === tasks.length, cells: r };
  });
}

function save_(name, date, raw) {
  const c = clock_();
  if (date !== c.today && !(date === c.yesterday && c.yesterdayOpen)) {
    fail_('closed', 'That day is closed and can no longer be changed.');
  }
  const versions = versions_();
  const tasks = tasksOn_(versions, date);
  const e = clean_(raw, tasks);
  const n = count_(e, tasks);
  const sh = sheet_('Log');

  const header = sh.getDataRange().getValues()[0];
  const cols = cols_(header);
  let width = Math.max(header.length, 12);
  const extra = 'prayers' in e ? [{ id: 'prayerTimes', title: 'Prayer times' }] : [];
  tasks.concat(extra).forEach(t => {
    if (t.id in cols) return;
    cols[t.id] = width++;
    if (width > sh.getMaxColumns()) sh.insertColumnsAfter(sh.getMaxColumns(), 1);
    sh.getRange(1, width, 1, 1).setValues([[t.title + ' [' + t.id + ']']]).setFontWeight('bold');
  });

  const old = log_(versions).filter(r => r.date === date && r.name === name)[0];
  const row = [];
  for (let i = 0; i < width; i++) row.push(old && old.cells[i] !== undefined ? old.cells[i] : '');
  row[0] = date;
  row[1] = name;
  tasks.forEach(t => { row[cols[t.id]] = t.type === 'tick' ? (e[t.id] ? 'Yes' : 'No') : e[t.id]; });
  if (extra.length) {
    const times = times_(date, e.prayers, raw.prayerTimes, old && old.entry);
    row[cols.prayerTimes] = Object.keys(times).map(k => PRAYERS[k] + ' ' + times[k]).join(', ');
  }
  row[9] = n;
  row[10] = n === tasks.length ? 'Complete' : 'Incomplete';
  row[11] = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss');
  sh.getRange(old ? old.row : sh.getLastRow() + 1, 1, 1, width).setValues([row]);
}

// ---------- sadaqah ----------

function pay_(name, undo) {
  const me = state_(name).people.filter(p => p.name === name)[0];
  if (undo ? me.paid < FINE : me.owed < FINE) {
    fail_('bad', undo ? 'There is nothing to undo.' : 'You have no sadaqah due.');
  }
  const sh = sheet_('Sadaqah');
  sh.getRange(sh.getLastRow() + 1, 1, 1, 3).setValues([[
    Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'), name, undo ? -FINE : FINE]]);
}

// ---------- everything the app shows ----------

function state_(name) {
  const c = clock_();
  const versions = versions_();
  const rows = log_(versions);
  const paid = {};
  sheet_('Sadaqah').getDataRange().getValues().slice(1).forEach(r => {
    paid[r[1]] = (paid[r[1]] || 0) + (Number(r[2]) || 0);
  });
  const lastClosed = c.yesterdayOpen ? shift_(c.today, -2) : c.yesterday;

  const people = NAMES.map(n => {
    const days = {}, full = {};
    rows.forEach(r => {
      if (r.name !== n) return;
      days[r.date] = r.count;
      if (r.full) full[r.date] = true;
    });
    let missed = 0;
    for (let d = START; d <= lastClosed; d = shift_(d, 1)) if (!full[d]) missed++;
    let streak = 0;
    for (let d = c.today; d >= START; d = shift_(d, -1)) {
      if (full[d]) streak++;
      else if (d <= lastClosed) break;
    }
    const recent = {};
    for (let i = 0; i < 28; i++) {
      const d = shift_(c.today, -i);
      if (d in days) recent[d] = days[d];
    }
    return { name: n, days: recent, full: full, missed: missed, streak: streak, paid: paid[n] || 0,
             owed: Math.max(0, missed * FINE - (paid[n] || 0)) };
  });

  const mine = {};
  rows.forEach(r => {
    if (r.name === name && (r.date === c.today || r.date === c.yesterday)) mine[r.date] = r.entry;
  });
  const tasks = {};
  tasks[c.today] = tasksOn_(versions, c.today);
  tasks[c.yesterday] = tasksOn_(versions, c.yesterday);
  const next = versions.filter(v => v.from > c.today)[0];
  return { tasks: tasks, nextFrom: next ? next.from : '', today: c.today, yesterday: c.yesterday, yesterdayOpen: c.yesterdayOpen,
           start: START, fine: FINE, lastClosed: lastClosed, mine: mine, people: people };
}

// ---------- helpers ----------

function clock_() {
  const now = new Date();
  const today = Utilities.formatDate(now, TZ, 'yyyy-MM-dd');
  return { today: today, yesterday: shift_(today, -1),
           yesterdayOpen: Number(Utilities.formatDate(now, TZ, 'H')) < LOCK_HOUR };
}

function shift_(date, by) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}

function day_(v) {
  return Object.prototype.toString.call(v) === '[object Date]'
    ? Utilities.formatDate(v, TZ, 'yyyy-MM-dd') : String(v);
}

function sheet_(name) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(name);
  if (!sh) {
    sh = ss.insertSheet(name);
    sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]).setFontWeight('bold');
    sh.getRange(name === 'Tasks' ? 'A:H' : 'A:A').setNumberFormat('@');
    sh.setFrozenRows(1);
  }
  return sh;
}

function fail_(code, message) {
  const e = new Error(message);
  e.code = code;
  throw e;
}

function out_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

// Run once from the editor: approves access and creates the tabs.
function setup() {
  Object.keys(SHEETS).forEach(sheet_);
  people_();
}
