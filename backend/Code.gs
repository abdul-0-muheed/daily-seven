// Backend for the Daily Seven challenge. Lives inside the Google Sheet
// (Extensions > Apps Script) and is deployed as a web app.

const NAMES = ['Zahi', 'Mushi', 'Muheed'];
const START = '2026-12-23';   // first day that counts
const FINE = 20;              // rupees per missed day
const LOCK_HOUR = 12;         // yesterday can still be edited until this hour
const TZ = 'Asia/Kolkata';
const TASKS = 7;

const SHEETS = {
  Log: ['Date', 'Name', 'Astaghfirullah (200)', 'SubhanAllahi wa bihamdihi (100)', 'Quran',
        'Prayers (F D A M I)', 'Salawat (10)', 'Last 2 of Al-Baqarah', 'No haram videos',
        'Tasks done', 'Result', 'Updated'],
  Sadaqah: ['Time', 'Name', 'Amount'],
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
    return { names: NAMES.map(n => ({ name: n, hasPin: !!people[n].hash })) };
  }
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
  if (!/^\d{4,8}$/.test(pin)) fail_('pin', 'Use 4 to 8 digits.');
  const cache = CacheService.getScriptCache();
  const key = 'fails_' + req.name;
  const fails = Number(cache.get(key) || 0);
  if (fails >= 8) fail_('pin', 'Too many wrong tries. Wait 10 minutes.');

  const person = people_()[req.name];
  if (!person.hash) {
    person.salt = 's' + Utilities.getUuid();
    person.hash = 'h' + sha_(person.salt + pin);
    sheet_('People').getRange(person.row, 2, 1, 2).setValues([[person.hash, person.salt]]);
  } else if (person.hash !== 'h' + sha_(person.salt + pin)) {
    cache.put(key, String(fails + 1), 600);
    fail_('pin', 'That PIN is not right.');
  }
  return Object.assign({ token: token_(person) }, state_(req.name));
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
  rows.forEach((r, i) => {
    if (i && NAMES.indexOf(r[0]) >= 0) found[r[0]] = { name: r[0], hash: String(r[1]), salt: String(r[2]), row: i + 1 };
  });
  NAMES.forEach(n => {
    if (found[n]) return;
    const row = sh.getLastRow() + 1;
    sh.getRange(row, 1, 1, 3).setValues([[n, '', '']]);
    found[n] = { name: n, hash: '', salt: '', row: row };
  });
  return found;
}

// ---------- daily log ----------

function clean_(e) {
  const num = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
  const prayers = String(e.prayers || '');
  return {
    istighfar: num(e.istighfar, 200),
    tasbih: num(e.tasbih, 100),
    quran: !!e.quran,
    prayers: 'FDAMI'.split('').filter(p => prayers.indexOf(p) >= 0).join(''),
    salawat: num(e.salawat, 10),
    baqarah: !!e.baqarah,
    clean: !!e.clean,
  };
}

function count_(e) {
  return [e.istighfar >= 200, e.tasbih >= 100, e.quran, e.prayers.length === 5,
          e.salawat >= 10, e.baqarah, e.clean].filter(Boolean).length;
}

function log_() {
  const yes = v => v === 'Yes';
  return sheet_('Log').getDataRange().getValues().slice(1).map((r, i) => ({
    row: i + 2,
    date: day_(r[0]),
    name: r[1],
    entry: clean_({ istighfar: r[2], tasbih: r[3], quran: yes(r[4]), prayers: r[5],
                    salawat: r[6], baqarah: yes(r[7]), clean: yes(r[8]) }),
  }));
}

function save_(name, date, raw) {
  const c = clock_();
  if (date !== c.today && !(date === c.yesterday && c.yesterdayOpen)) {
    fail_('closed', 'That day is closed and can no longer be changed.');
  }
  const e = clean_(raw);
  const n = count_(e);
  const yn = v => (v ? 'Yes' : 'No');
  const sh = sheet_('Log');
  const old = log_().filter(r => r.date === date && r.name === name)[0];
  sh.getRange(old ? old.row : sh.getLastRow() + 1, 1, 1, 12).setValues([[
    date, name, e.istighfar, e.tasbih, yn(e.quran), e.prayers, e.salawat, yn(e.baqarah), yn(e.clean),
    n, n === TASKS ? 'Complete' : 'Incomplete', Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd HH:mm:ss'),
  ]]);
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
  const rows = log_();
  const paid = {};
  sheet_('Sadaqah').getDataRange().getValues().slice(1).forEach(r => {
    paid[r[1]] = (paid[r[1]] || 0) + (Number(r[2]) || 0);
  });
  const lastClosed = c.yesterdayOpen ? shift_(c.today, -2) : c.yesterday;

  const people = NAMES.map(n => {
    const days = {};
    rows.forEach(r => { if (r.name === n) days[r.date] = count_(r.entry); });
    let missed = 0;
    for (let d = START; d <= lastClosed; d = shift_(d, 1)) if (days[d] !== TASKS) missed++;
    let streak = 0;
    for (let d = c.today; d >= START; d = shift_(d, -1)) {
      if (days[d] === TASKS) streak++;
      else if (d <= lastClosed) break;
    }
    const recent = {};
    for (let i = 0; i < 28; i++) {
      const d = shift_(c.today, -i);
      if (d in days) recent[d] = days[d];
    }
    return { name: n, days: recent, missed: missed, streak: streak, paid: paid[n] || 0,
             owed: Math.max(0, missed * FINE - (paid[n] || 0)) };
  });

  const mine = {};
  rows.forEach(r => {
    if (r.name === name && (r.date === c.today || r.date === c.yesterday)) mine[r.date] = r.entry;
  });
  return { today: c.today, yesterday: c.yesterday, yesterdayOpen: c.yesterdayOpen,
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
    sh.getRange('A:A').setNumberFormat('@');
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
