/**
 * KakiBudget: Google Sheet sync.
 *
 * Paste this whole file into Extensions → Apps Script of your Google Sheet, then
 * Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * Every request must carry the secret key: see the "KakiBudget" menu in the sheet.
 *
 * The sheet keeps two tabs: "Expenses" and "Funds". You can edit them directly;
 * the app picks up the changes the next time it syncs.
 *
 * Since KakiHome 2.2.0 there is a third tab, "QR codes" (made when the first code is saved):
 * one row per payment QR code. A picture is too long for one cell (50,000 characters at most),
 * so it is split over the columns image, image2, image3... Leave those cells as they are.
 * Every older action answers exactly as before, plus one extra field, qr.stamp, that changes
 * whenever the QR codes do (the older KakiBudget site ignores it).
 *
 * Since the fixed-costs sync update there is a fourth tab, "Fixed costs" (made when the first one is saved):
 * id, name, amount, category, dueDay, varies, updated. One row per monthly bill; you can edit it by hand.
 * Every answer of an updated script also carries fixedCosts: [...], which is how the app tells an
 * updated script from an old one (the older KakiBudget site ignores it).
 *
 * Since the savings-jars update there are two more tabs, made when the first jar is saved:
 * "Jars" (id, name, emoji, color, goal, created, updated: one row per jar) and "Jar moves"
 * (id, jarId, date, amount, note, updated: one row per deposit or spending, a spending is negative).
 * Every answer of an updated script also carries jars: [...], each jar with its moves nested.
 * Since the Sheet-first update there is a seventh tab, "Settings" (made when the first setting is saved): key, value,
 * updated. Four rows at most: defaultBudget, budgets (monthly limits), savedCategories and pinnedJar, each value as JSON
 * text. Every answer of an updated script also carries settings: {...}. Without this update the app pauses saving.
 * After pasting this file you must redeploy: Deploy → Manage deployments → Edit → Version: New version → Deploy.
 * Until you do, KakiBudget 2.4.4 and later shows "script is out of date" and pauses saving (nothing is lost).
 */

var ENTRY_TAB = 'Expenses';
var FUND_TAB = 'Funds';
var ENTRY_HEADERS = ['id', 'date', 'category', 'description', 'amount', 'note'];
var FUND_HEADERS = ['id', 'description', 'amount'];
var KEY_PROP = 'SECRET_KEY';
var QR_TAB = 'QR codes';
var QR_HEADERS = ['id', 'label', 'note', 'updated'];
var QR_CHUNK = 45000;     // characters of picture per cell (a cell holds at most 50,000)
var QR_MAX = 1000000;     // largest picture kept, in characters
var FIXED_TAB = 'Fixed costs';
var FIXED_HEADERS = ['id', 'name', 'amount', 'category', 'dueDay', 'varies', 'updated'];
var JAR_TAB = 'Jars';
var JAR_HEADERS = ['id', 'name', 'emoji', 'color', 'goal', 'created', 'updated'];
var MOVE_TAB = 'Jar moves';
var MOVE_HEADERS = ['id', 'jarId', 'date', 'amount', 'note', 'updated'];
var SETTINGS_TAB = 'Settings';
var SETTINGS_HEADERS = ['key', 'value', 'updated'];
var SETTING_KEYS = ['defaultBudget', 'budgets', 'savedCategories', 'pinnedJar'];
var SHEET_ID_PROP = 'SHEET_ID';   // which Sheet the secret key was made for
var MAX_AMOUNT = 999999999.99;

// ---------- menu in the sheet ----------
function onOpen() {
  SpreadsheetApp.getUi().createMenu('KakiBudget')
    .addItem('Show secret key', 'showSecretKey')
    .addItem('Make a new secret key', 'makeNewSecretKey')
    .addToUi();
}

/** The secret key of THIS Sheet. A copy of a Sheet may carry the original's key along: it is replaced, so copies never share one. */
function ownKey_(props) {
  var key = props.getProperty(KEY_PROP);
  var owner = props.getProperty(SHEET_ID_PROP);
  var id = SpreadsheetApp.getActive().getId();
  if (key && owner && owner !== id) return null;
  return key;
}

function showSecretKey() {
  var props = PropertiesService.getScriptProperties();
  var key = ownKey_(props);
  if (!key) {
    key = Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, '').slice(0, 8);
    props.setProperty(KEY_PROP, key);
  }
  props.setProperty(SHEET_ID_PROP, SpreadsheetApp.getActive().getId());
  readTable_(ENTRY_TAB, ENTRY_HEADERS); // creates the tabs on first run
  readTable_(FUND_TAB, FUND_HEADERS);
  SpreadsheetApp.getUi().alert('KakiBudget secret key',
    'Paste this into the app\'s "Google Sheet" settings:\n\n' + key +
    '\n\nKeep it private: anyone with this key and the web app link can read and change your data.',
    SpreadsheetApp.getUi().ButtonSet.OK);
}

function makeNewSecretKey() {
  PropertiesService.getScriptProperties().deleteProperty(KEY_PROP);
  showSecretKey();
}

// ---------- web app ----------
function doGet() {
  return ContentService.createTextOutput('KakiBudget sync is running. The app talks to this link with POST requests.');
}

function doPost(e) {
  var req;
  try { req = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }

  var key = ownKey_(PropertiesService.getScriptProperties());
  if (!key) return json_({ ok: false, error: 'No secret key yet. In the sheet, open KakiBudget → Show secret key.' });
  if (req.key !== key) return json_({ ok: false, error: 'Wrong secret key' });

  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var entries = readTable_(ENTRY_TAB, ENTRY_HEADERS);
    var funds = readTable_(FUND_TAB, FUND_HEADERS);
    var changedEntries = false, changedFunds = false;
    var qrBefore = qrStamp_(), qrAfter = qrBefore, qrCodes = null, qrChanged = false;

    switch (req.action) {
      case 'list':
        break;
      case 'put':
        upsert_(entries, cleanEntry_(req.entry)); changedEntries = true; break;
      case 'del':
        entries = entries.filter(function (r) { return r.id !== req.id; }); changedEntries = true; break;
      case 'putFund':
        upsert_(funds, cleanFund_(req.fund)); changedFunds = true; break;
      case 'delFund':
        funds = funds.filter(function (r) { return r.id !== req.id; }); changedFunds = true; break;
      case 'replace':
        entries = (req.entries || []).map(cleanEntry_);
        funds = (req.funds || []).map(cleanFund_);
        changedEntries = changedFunds = true; break;
      case 'listQr':
        qrCodes = readQr_(); break;
      case 'putQr':
        var code = cleanQr_(req.code);
        var list = readQr_();
        upsert_(list, code);
        writeQr_(list); qrChanged = true; break;
      case 'delQr':
        writeQr_(readQr_().filter(function (q) { return q.id !== String(req.id); })); qrChanged = true; break;
      case 'putFixed':
        var fixed = cleanFixed_(req.fixed);
        var fixedList = readFixed_();
        upsert_(fixedList, fixed);
        writeFixed_(fixedList); break;
      case 'delFixed':
        writeFixed_(readFixed_().filter(function (f) { return f.id !== String(req.id); })); break;
      case 'putJar':
        var jar = cleanJar_(req.jar);
        var jarList = readJarRows_();
        upsert_(jarList, jar);
        writeTab_(JAR_TAB, JAR_HEADERS, jarList); break;
      case 'delJar':
        var jarId = String(req.id);
        writeTab_(JAR_TAB, JAR_HEADERS, readJarRows_().filter(function (j) { return j.id !== jarId; }));
        writeTab_(MOVE_TAB, MOVE_HEADERS, readMoveRows_().filter(function (m) { return m.jarId !== jarId; })); break;
      case 'putJarMove':
        var move = cleanJarMove_(req.move, req.jarId);
        var moveList = readMoveRows_();
        upsert_(moveList, move);
        writeTab_(MOVE_TAB, MOVE_HEADERS, moveList); break;
      case 'delJarMove':
        writeTab_(MOVE_TAB, MOVE_HEADERS, readMoveRows_().filter(function (m) { return m.id !== String(req.id); })); break;
      case 'putSettings':
        writeSettings_(req.settings); break;
      default:
        return json_({ ok: false, error: 'Unknown action: ' + req.action });
    }
    if (changedEntries) writeTable_(ENTRY_TAB, ENTRY_HEADERS, entries);
    if (changedFunds) writeTable_(FUND_TAB, FUND_HEADERS, funds);
    if (qrChanged) { SpreadsheetApp.flush(); qrAfter = qrStamp_(); }
    var out = { ok: true, entries: entries, funds: funds, qr: { stamp: qrAfter }, fixedCosts: readFixed_(), jars: readJars_(), settings: readSettings_() };
    if (qrChanged) out.qr.prev = qrBefore; // lets the app tell its own change from someone else's
    if (qrCodes) out.qrCodes = qrCodes;
    return json_(out);
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  } finally {
    lock.releaseLock();
  }
}

// ---------- helpers ----------
function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function upsert_(list, row) {
  for (var i = 0; i < list.length; i++) {
    if (list[i].id === row.id) { list[i] = row; return; }
  }
  list.push(row);
}

function cleanEntry_(e) {
  e = e || {};
  return {
    id: String(e.id || Utilities.getUuid()),
    date: cleanDate_(e.date),
    category: String(e.category || 'Other').trim(),
    description: String(e.description || '').trim(),
    amount: cleanAmount_(e.amount),
    note: String(e.note || '').trim()
  };
}

function cleanFund_(f) {
  f = f || {};
  return { id: String(f.id || Utilities.getUuid()), description: String(f.description || 'Funds').trim(), amount: cleanAmount_(f.amount) };
}

function cleanAmount_(v) {
  if (typeof v === 'number') return Math.round(v * 100) / 100;
  var n = Number(String(v || '').replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

/** Dates are kept as text: "YYYY-MM-DD", "YYYY-MM" (month only) or "YYYY" (year only). */
function cleanDate_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd');
  }
  var s = String(v == null ? '' : v).trim();
  var m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); // 29/11/2026 typed by hand (day first)
  if (m) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return s;
}

/** Reads a tab into objects. Creates the tab if missing, and gives an id to rows typed in by hand. */
function readTable_(name, headers) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
    writeTable_(name, headers, []);
    return [];
  }
  var values = sheet.getDataRange().getValues();
  if (values.length < 1) return [];
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var rows = [], missingId = false;
  for (var r = 1; r < values.length; r++) {
    var obj = {}, blank = true;
    headers.forEach(function (h) {
      var c = head.indexOf(h);
      var v = c >= 0 ? values[r][c] : '';
      if (v !== '' && v !== null) blank = false;
      obj[h] = v;
    });
    if (blank) continue;
    if (!obj.id) { obj.id = Utilities.getUuid(); missingId = true; }
    rows.push(headers === ENTRY_HEADERS ? cleanEntry_(obj) : cleanFund_(obj));
  }
  if (missingId) writeTable_(name, headers, rows);
  return rows;
}

function writeTable_(name, headers, rows) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(name);
  sheet.clearContents();
  var height = Math.max(rows.length + 1, 2);
  // Text format first, so "2025-08" or "2025" are not turned into dates or numbers.
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), height), headers.length).setNumberFormat('@');
  var amountCol = headers.indexOf('amount') + 1;
  sheet.getRange(2, amountCol, Math.max(sheet.getMaxRows() - 1, 1), 1).setNumberFormat('#,##0.00');
  var out = [headers].concat(rows.map(function (r) { return headers.map(function (h) { return r[h] == null ? '' : r[h]; }); }));
  sheet.getRange(1, 1, out.length, headers.length).setValues(out);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
}

// ---------- payment QR codes ----------
/** A code from the app, checked. Errors start with "Bad QR code" so the app knows not to retry. */
function cleanQr_(q) {
  q = q || {};
  var label = String(q.label || '').trim().slice(0, 60);
  var image = String(q.image || '');
  if (!label) throw new Error('Bad QR code: give it a label.');
  if (image.length > QR_MAX || !/^data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+\/=]+$/.test(image)) {
    throw new Error('Bad QR code: the picture must be a JPEG, PNG, WebP or GIF under 1 MB.');
  }
  return {
    id: String(q.id || Utilities.getUuid()).slice(0, 100),
    label: label,
    note: String(q.note || '').trim().slice(0, 120),
    image: image,
    updated: new Date().toISOString()
  };
}

/** Text that Sheets would read as a formula gets a leading apostrophe; reading takes it off again. */
function qrCell_(v) {
  var s = String(v == null ? '' : v);
  return /^[=+\-@']/.test(s) ? "'" + s : s;
}
function qrUncell_(v) {
  var s = String(v == null ? '' : v);
  return /^'[=+\-@']/.test(s) ? s.slice(1) : s;
}

/** Fingerprint of the QR codes tab ("none" when there is no tab yet). Cheap next to sending the pictures. */
function qrStamp_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(QR_TAB);
  if (!sheet) return 'none';
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, JSON.stringify(sheet.getDataRange().getValues()), Utilities.Charset.UTF_8);
  return Utilities.base64Encode(bytes);
}

/** Every code in the tab, pictures joined back together. Rows typed in without an id get one. */
function readQr_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(QR_TAB);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var imageCols = [];
  head.forEach(function (h, c) {
    var m = h.match(/^image(\d*)$/);
    if (m) imageCols.push({ c: c, n: m[1] ? Number(m[1]) : 1 });
  });
  imageCols.sort(function (a, b) { return a.n - b.n; });
  var col = function (name) { return head.indexOf(name); };
  var out = [], missingId = false;
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var get = function (name) { var c = col(name); return c >= 0 ? qrUncell_(row[c]).trim() : ''; };
    var image = imageCols.map(function (ic) { return qrUncell_(row[ic.c]); }).join('');
    if (!image && !get('label')) continue;
    var id = get('id');
    if (!id) { id = Utilities.getUuid(); missingId = true; }
    out.push({ id: id, label: get('label'), note: get('note'), image: image, updated: get('updated') });
  }
  if (missingId) writeQr_(out);
  return out;
}

/** Rewrite the tab: one row per code, the picture over as many image columns as it needs. */
function writeQr_(list) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(QR_TAB) || ss.insertSheet(QR_TAB);
  var parts = list.map(function (q) {
    var chunks = [];
    for (var i = 0; i < q.image.length; i += QR_CHUNK) chunks.push(q.image.slice(i, i + QR_CHUNK));
    return chunks;
  });
  var n = Math.max(1, Math.max.apply(null, parts.map(function (p) { return p.length; }).concat([1])));
  var headers = QR_HEADERS.slice();
  for (var k = 1; k <= n; k++) headers.push(k === 1 ? 'image' : 'image' + k);
  var rows = list.map(function (q, i) {
    var row = QR_HEADERS.map(function (h) { return qrCell_(q[h]); });
    for (var k = 0; k < n; k++) row.push(qrCell_(parts[i][k] || ''));
    return row;
  });
  sheet.clearContents();
  var out = [headers].concat(rows);
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), out.length), Math.max(sheet.getMaxColumns(), headers.length)).setNumberFormat('@');
  sheet.getRange(1, 1, out.length, headers.length).setValues(out);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
}

// ---------- fixed costs ----------
/** A fixed cost from the app, checked. Errors start with "Bad fixed cost" so the app knows not to retry. */
function cleanFixed_(f) {
  f = f || {};
  var name = String(f.name || '').trim().slice(0, 100);
  var varies = f.varies === true || String(f.varies).toLowerCase() === 'yes';
  var amount = cleanAmount_(f.amount);
  if (!name) throw new Error('Bad fixed cost: give it a name.');
  if (amount < 0 || amount > 999999999.99 || (amount === 0 && !varies)) throw new Error('Bad fixed cost: the amount must be more than 0.');
  var day = f.dueDay === '' || f.dueDay == null ? null : Number(f.dueDay);
  if (day !== null && (!isFinite(day) || Math.floor(day) !== day || day < 1 || day > 31)) throw new Error('Bad fixed cost: the due day must be 1 to 31.');
  return {
    id: String(f.id || Utilities.getUuid()).slice(0, 100),
    name: name,
    amount: amount,
    category: String(f.category || 'Other').trim().slice(0, 100) || 'Other',
    dueDay: day,
    varies: varies,
    updated: new Date().toISOString()
  };
}

/** Every fixed cost in the tab (none when there is no tab yet). Bad rows typed by hand are skipped; rows without an id get one. */
function readFixed_() {
  var sheet = SpreadsheetApp.getActive().getSheetByName(FIXED_TAB);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var out = [], fixedUp = false;
  for (var r = 1; r < values.length; r++) {
    var obj = {};
    FIXED_HEADERS.forEach(function (h) {
      var c = head.indexOf(h.toLowerCase());
      obj[h] = c >= 0 ? qrUncell_(values[r][c]).trim() : '';
    });
    if (!obj.name && !obj.amount) continue;
    if (!obj.id) { obj.id = Utilities.getUuid(); fixedUp = true; }
    try {
      var row = cleanFixed_(obj);
      row.updated = obj.updated;
      out.push(row);
    } catch (err) { /* a hand-typed row that makes no sense: leave it out, leave it in the tab */ }
  }
  if (fixedUp) writeFixed_(out);
  return out;
}

/** Rewrite the tab: one row per fixed cost. Creates it when missing. */
function writeFixed_(list) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(FIXED_TAB) || ss.insertSheet(FIXED_TAB);
  var rows = list.map(function (f) {
    return FIXED_HEADERS.map(function (h) {
      if (h === 'varies') return f.varies ? 'yes' : '';
      if (h === 'dueDay') return f.dueDay == null ? '' : String(f.dueDay);
      return qrCell_(f[h]);
    });
  });
  sheet.clearContents();
  var out = [FIXED_HEADERS].concat(rows);
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), out.length), Math.max(sheet.getMaxColumns(), FIXED_HEADERS.length)).setNumberFormat('@');
  sheet.getRange(1, 1, out.length, FIXED_HEADERS.length).setValues(out);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, FIXED_HEADERS.length).setFontWeight('bold');
}

// ---------- savings jars ----------
/** A jar from the app (its fields only), checked. Errors start with "Bad jar" so the app knows not to retry. */
function cleanJar_(j) {
  j = j || {};
  var name = String(j.name || '').trim().slice(0, 40);
  if (!name) throw new Error('Bad jar: give it a name.');
  var goal = j.goal === '' || j.goal == null ? null : cleanAmount_(j.goal);
  if (goal !== null && (goal <= 0 || goal > MAX_AMOUNT)) throw new Error('Bad jar: the goal must be more than 0.');
  var color = String(j.color || '').trim();
  var created = String(j.created || '').trim();
  return {
    id: String(j.id || Utilities.getUuid()).slice(0, 100),
    name: name,
    emoji: Array.from(String(j.emoji || '').trim()).slice(0, 4).join('') || '🫙',
    color: /^#[0-9a-fA-F]{6}$/.test(color) ? color.toLowerCase() : '#22c495',
    goal: goal,
    created: /^\d{4}-\d{2}-\d{2}$/.test(created) ? created : Utilities.formatDate(new Date(), SpreadsheetApp.getActive().getSpreadsheetTimeZone(), 'yyyy-MM-dd'),
    updated: new Date().toISOString()
  };
}

/** One deposit (+) or spending (-) of a jar, checked. Errors start with "Bad jar". */
function cleanJarMove_(m, jarId) {
  m = m || {};
  var jar = String(jarId || m.jarId || '').trim().slice(0, 100);
  if (!jar) throw new Error('Bad jar move: it belongs to no jar.');
  var date = cleanDate_(m.date);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Bad jar move: the date must be YYYY-MM-DD.');
  var amount = cleanAmount_(m.amount);
  if (amount === 0 || Math.abs(amount) > MAX_AMOUNT) throw new Error('Bad jar move: the amount must not be 0.');
  return {
    id: String(m.id || Utilities.getUuid()).slice(0, 100),
    jarId: jar,
    date: date,
    amount: amount,
    note: String(m.note || '').trim().slice(0, 120),
    updated: new Date().toISOString()
  };
}

/** Rows of a tab as plain objects keyed by header (blank rows skipped). Nothing is created. */
function readRawRows_(tab, headers) {
  var sheet = SpreadsheetApp.getActive().getSheetByName(tab);
  if (!sheet) return [];
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var head = values[0].map(function (h) { return String(h).trim().toLowerCase(); });
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var obj = {}, blank = true;
    headers.forEach(function (h) {
      var c = head.indexOf(h.toLowerCase());
      obj[h] = c >= 0 ? qrUncell_(values[r][c]).trim() : '';
      if (obj[h] !== '') blank = false;
    });
    if (!blank) out.push(obj);
  }
  return out;
}

/** Every jar row (fields only). Bad hand-typed rows are skipped; rows without an id get one. */
function readJarRows_() {
  var out = [], fixedUp = false;
  readRawRows_(JAR_TAB, JAR_HEADERS).forEach(function (obj) {
    if (!obj.id) { obj.id = Utilities.getUuid(); fixedUp = true; }
    try {
      var row = cleanJar_(obj);
      row.updated = obj.updated;
      out.push(row);
    } catch (err) { /* a hand-typed row that makes no sense: leave it out, leave it in the tab */ }
  });
  if (fixedUp) writeTab_(JAR_TAB, JAR_HEADERS, out);
  return out;
}

/** Every move row. Bad hand-typed rows are skipped; rows without an id get one. */
function readMoveRows_() {
  var out = [], fixedUp = false;
  readRawRows_(MOVE_TAB, MOVE_HEADERS).forEach(function (obj) {
    if (!obj.id) { obj.id = Utilities.getUuid(); fixedUp = true; }
    try {
      var row = cleanJarMove_(obj, obj.jarId);
      row.updated = obj.updated;
      out.push(row);
    } catch (err) { /* skipped, see readJarRows_ */ }
  });
  if (fixedUp) writeTab_(MOVE_TAB, MOVE_HEADERS, out);
  return out;
}

/** The answer's jars: each with its moves nested. Moves whose jar is gone are ignored. */
function readJars_() {
  var jars = readJarRows_(), byId = {};
  jars.forEach(function (j) { j.moves = []; byId[j.id] = j; });
  readMoveRows_().forEach(function (m) {
    if (byId[m.jarId]) byId[m.jarId].moves.push({ id: m.id, date: m.date, amount: m.amount, note: m.note });
  });
  return jars;
}

/** Rewrite a tab (one row per object, as text so dates stay dates-as-text). Creates it when missing. */
function writeTab_(tab, headers, list) {
  var ss = SpreadsheetApp.getActive();
  var sheet = ss.getSheetByName(tab) || ss.insertSheet(tab);
  var rows = list.map(function (r) {
    return headers.map(function (h) { return r[h] == null ? '' : typeof r[h] === 'number' ? r[h] : qrCell_(r[h]); });
  });
  sheet.clearContents();
  var out = [headers].concat(rows);
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), out.length), Math.max(sheet.getMaxColumns(), headers.length)).setNumberFormat('@');
  sheet.getRange(1, 1, out.length, headers.length).setValues(out);
  sheet.setFrozenRows(1);
  sheet.getRange(1, 1, 1, headers.length).setFontWeight('bold');
}

// ---------- settings ----------
/** One setting from the app, checked. Errors start with "Bad setting" so the app knows not to retry. */
function cleanSetting_(key, v) {
  var ok = function (n) { return typeof n === 'number' && isFinite(n) && n >= 0 && n <= MAX_AMOUNT; };
  if (key === 'defaultBudget') {
    if (v === null) return null;
    if (!ok(v)) throw new Error('Bad setting: the default limit must be an amount.');
    return Math.round(v * 100) / 100;
  }
  if (key === 'budgets') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Bad setting: budgets must be a list of months.');
    var out = {};
    Object.keys(v).forEach(function (m) {
      if (!/^\d{4}-\d{2}$/.test(m) || (v[m] !== null && !ok(v[m]))) throw new Error('Bad setting: a monthly limit is not valid.');
      out[m] = v[m] === null ? null : Math.round(v[m] * 100) / 100;
    });
    return out;
  }
  if (key === 'savedCategories') {
    if (!Array.isArray(v) || v.length > 200) throw new Error('Bad setting: saved categories must be a list.');
    return v.map(function (c) {
      if (typeof c !== 'string') throw new Error('Bad setting: a category must be text.');
      return c.trim().slice(0, 100);
    }).filter(function (c) { return c !== ''; });
  }
  if (key === 'pinnedJar') {
    if (v === null || v === '') return null;
    if (typeof v !== 'string' || v.length > 100) throw new Error('Bad setting: the pinned jar is not valid.');
    return v;
  }
  throw new Error('Bad setting: unknown setting ' + key + '.');
}

/** Every setting in the tab as {key: value}. Rows that make no sense are skipped (and left in the tab). Nothing is created. */
function readSettings_() {
  var out = {};
  readRawRows_(SETTINGS_TAB, SETTINGS_HEADERS).forEach(function (r) {
    if (SETTING_KEYS.indexOf(r.key) < 0) return;
    try { out[r.key] = cleanSetting_(r.key, JSON.parse(r.value)); } catch (err) { /* a hand-typed value that makes no sense */ }
  });
  return out;
}

/** Save the keys of a patch (all checked first: nothing is written when one is bad). Other keys stay as they were. */
function writeSettings_(patch) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Bad setting: nothing to save.');
  var clean = {};
  Object.keys(patch).forEach(function (k) { clean[k] = cleanSetting_(k, patch[k]); });
  var now = new Date().toISOString();
  var rows = readRawRows_(SETTINGS_TAB, SETTINGS_HEADERS).filter(function (r) { return SETTING_KEYS.indexOf(r.key) >= 0 && !(r.key in clean); });
  Object.keys(clean).forEach(function (k) { rows.push({ key: k, value: JSON.stringify(clean[k]), updated: now }); });
  writeTab_(SETTINGS_TAB, SETTINGS_HEADERS, rows);
}
