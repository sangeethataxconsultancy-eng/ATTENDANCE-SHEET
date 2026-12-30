/* TimeTrack Team Edition — Zero-dependency Node.js server (Node v6.10.1+ compatible) */
'use strict';

var http = require('http');
var https = require('https');
var fs = require('fs');
var path = require('path');
var url = require('url');
var crypto = require('crypto');
var os = require('os');

var PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
var HOST = process.env.HOST || '0.0.0.0';
var ROOT = __dirname;
var DATA_DIR = path.join(ROOT, 'data');
var DB_FILE = path.join(DATA_DIR, 'db.json');

var MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.md': 'text/plain; charset=utf-8'
};

/* ===== Crypto & ID Helpers ===== */
function uid(prefix) {
  return prefix + '_' + Date.now() + '_' + crypto.randomBytes(3).toString('hex');
}

function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(String(password), salt, 10000, 32, 'sha256').toString('hex');
}

function verifyPassword(password, salt, storedHash) {
  var calc = hashPassword(password, salt);
  var a = new Buffer(calc, 'hex');
  var b = new Buffer(String(storedHash || ''), 'hex');
  if (a.length !== b.length) return false;
  if (typeof crypto.timingSafeEqual === 'function') {
    return crypto.timingSafeEqual(a, b);
  }
  var diff = 0;
  for (var i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

function cleanPhone(num) {
  return String(num || '').replace(/[^\d]/g, '');
}

function normEmail(email) {
  return String(email || '').trim().toLowerCase();
}

function pad2(n) {
  var s = String(Math.floor(Math.abs(n)));
  return s.length < 2 ? '0' + s : s;
}

function getDateKey(d) {
  var dt = d || new Date();
  return dt.getFullYear() + '-' + pad2(dt.getMonth() + 1) + '-' + pad2(dt.getDate());
}

/* ===== Database ===== */
function defaultUserData(user, teamSettings) {
  var ts = teamSettings || {};
  return {
    theme: 'light',
    settings: {
      name: user.name || '',
      role: user.empId ? (user.empId + (user.department ? ' / ' + user.department : '')) : (user.department || ''),
      waNumber: user.waNumber || '',
      email: user.email || '',
      waMode: '1click',
      callmebotKey: '',
      mailMode: '1click',
      scriptUrl: '',
      emailjsService: '',
      emailjsTemplate: '',
      emailjsKey: '',
      notifyTeamLead: true,
      showPopup: true,
      autoOpenWa: false,
      soundEnabled: true,
      shiftStartTime: ts.defaultShiftStart || '09:30'
    },
    lunchSchedule: {
      start: ts.defaultLunchStart || '13:00',
      end: ts.defaultLunchEnd || '13:45',
      note: 'Lunch break pora time. 45 mins-la return aagiduven.',
      enabled: true,
      autoSend: false
    },
    breaks: [
      { id: 'brk_morning', name: 'Morning Tea Break', start: '11:00', end: '11:15', enabled: true, autoSend: false },
      { id: 'brk_evening', name: 'Evening Coffee Break', start: '16:15', end: '16:30', enabled: true, autoSend: false }
    ],
    entries: [],
    leaves: [],
    messageLogs: [],
    firedReminders: {}
  };
}

var COMPANY_NAME = 'SangeethaTax Consultancy Services Private Limited';

function makeUser(opts) {
  var salt = crypto.randomBytes(16).toString('hex');
  return {
    id: opts.id || uid('usr'),
    name: opts.name,
    empId: opts.empId,
    email: normEmail(opts.email),
    department: opts.department || '',
    workMode: opts.workMode || 'Work From Office',
    avatarUrl: opts.avatarUrl || '',
    waNumber: cleanPhone(opts.waNumber || ''),
    role: opts.role || 'member',
    active: true,
    passwordSalt: salt,
    passwordHash: hashPassword(opts.password, salt),
    createdAt: new Date().toISOString()
  };
}

var SANGEETHA_TEAM_SEED = [
  {
    id: 'usr_stx_sakthi',
    name: 'Sakthi P',
    empId: 'STX-CEO',
    email: 'sakthi@sangeethatax.com',
    department: 'CEO',
    workMode: 'Work From Office',
    avatarUrl: './avatars/sakthi.jpg',
    waNumber: '919500001755',
    role: 'admin',
    password: 'sakthi123'
  },
  {
    id: 'usr_stx_sowmya',
    name: 'Sowmya Shree S',
    empId: 'STX-001',
    email: 'sowmya@sangeethatax.com',
    department: 'Digital Marketer, IT Developer, Customer Handler',
    workMode: 'Work From Home',
    avatarUrl: './avatars/sowmya.jpg',
    waNumber: '919360190776',
    role: 'member',
    password: 'sowmya123'
  },
  {
    id: 'usr_stx_krishnapriya',
    name: 'Krishna Priya',
    empId: 'STX-002',
    email: 'krishnapriya@sangeethatax.com',
    department: 'Telesales',
    workMode: 'Work From Office',
    avatarUrl: './avatars/krishnapriya.jpg',
    waNumber: '919884938823',
    role: 'member',
    password: 'priya123'
  },
  {
    id: 'usr_stx_santhiya',
    name: 'Santhiya',
    empId: 'STX-003',
    email: 'santhiyagurubabu@gmail.com',
    department: 'Telesales',
    workMode: 'Work From Home',
    avatarUrl: './avatars/santhiya.jpg',
    waNumber: '919344931755',
    role: 'member',
    password: 'santhiya123'
  }
];

var DEFAULT_WA_RECIPIENTS = [
  { name: 'Sakthi P (CEO)', phone: '919500001755', callmebotKey: '' },
  { name: 'Sowmya Shree S', phone: '919360190776', callmebotKey: '' }
];

function cloneRecipients(list) {
  return (list || DEFAULT_WA_RECIPIENTS).map(function (r) {
    return {
      name: String(r.name || '').trim(),
      phone: cleanPhone(r.phone || ''),
      callmebotKey: String(r.callmebotKey || '').trim()
    };
  });
}

function createEmptyDb() {
  var teamSettings = {
    teamName: COMPANY_NAME,
    allowSelfSignup: false,
    defaultShiftStart: '09:30',
    defaultLunchStart: '13:00',
    defaultLunchEnd: '13:45',
    adminName: 'Sakthi P (CEO)',
    adminWaNumber: '919500001755',
    adminEmail: 'sakthi@sangeethatax.com',
    waRecipients: cloneRecipients(DEFAULT_WA_RECIPIENTS),
    waMode: '1click',
    callmebotKey: '',
    mailMode: '1click',
    scriptUrl: 'https://script.google.com/macros/s/AKfycbwcKcFXBuucPOm6uudJ_s5lsSkAt-LiAFy7-9Yc4IsfPNFg0nJdC4AhqwYvHy2IAUo/exec'
  };

  var db = {
    users: [],
    sessions: {},
    teamSettings: teamSettings,
    userData: {}
  };
  for (var i = 0; i < SANGEETHA_TEAM_SEED.length; i++) {
    var u = makeUser(SANGEETHA_TEAM_SEED[i]);
    db.users.push(u);
    db.userData[u.id] = defaultUserData(u, teamSettings);
  }
  return db;
}

function ensureSeededTeam(parsed) {
  var changed = false;
  if (!parsed.teamSettings) {
    parsed.teamSettings = createEmptyDb().teamSettings;
    changed = true;
  }
  if (!parsed.teamSettings.teamName || parsed.teamSettings.teamName === 'My Team' || parsed.teamSettings.adminName === 'Team Admin') {
    parsed.teamSettings.teamName = COMPANY_NAME;
    parsed.teamSettings.allowSelfSignup = false;
    parsed.teamSettings.adminName = 'Sakthi P (CEO)';
    parsed.teamSettings.adminWaNumber = '919500001755';
    parsed.teamSettings.adminEmail = 'sakthi@sangeethatax.com';
    changed = true;
  }
  if (!Array.isArray(parsed.teamSettings.waRecipients) || parsed.teamSettings.waRecipients.length === 0) {
    parsed.teamSettings.waRecipients = cloneRecipients(DEFAULT_WA_RECIPIENTS);
    if (parsed.teamSettings.callmebotKey) {
      parsed.teamSettings.waRecipients[0].callmebotKey = parsed.teamSettings.callmebotKey;
    }
    changed = true;
  }
  if (!parsed.userData) parsed.userData = {};

  for (var i = 0; i < SANGEETHA_TEAM_SEED.length; i++) {
    var seed = SANGEETHA_TEAM_SEED[i];
    var existing = null;
    for (var j = 0; j < parsed.users.length; j++) {
      if (parsed.users[j].id === seed.id || normEmail(parsed.users[j].email) === normEmail(seed.email)) {
        existing = parsed.users[j];
        break;
      }
    }
    if (!existing) {
      var u = makeUser(seed);
      parsed.users.push(u);
      parsed.userData[u.id] = defaultUserData(u, parsed.teamSettings);
      changed = true;
    } else if (seed.avatarUrl && existing.avatarUrl !== seed.avatarUrl) {
      existing.avatarUrl = seed.avatarUrl;
      changed = true;
    }
  }

  // Remove old placeholder Team Admin if Sakthi P CEO account is present
  var hasSakthi = parsed.users.some(function (u) { return u.id === 'usr_stx_sakthi'; });
  if (hasSakthi) {
    var beforeLen = parsed.users.length;
    parsed.users = parsed.users.filter(function (u) { return u.email !== 'admin@team.local'; });
    if (parsed.users.length !== beforeLen) {
      delete parsed.userData['usr_admin_default'];
      if (parsed.sessions) {
        Object.keys(parsed.sessions).forEach(function (tok) {
          if (parsed.sessions[tok].userId === 'usr_admin_default') delete parsed.sessions[tok];
        });
      }
      changed = true;
    }
  }
  return changed;
}

function ensureDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR);
  }
}

function loadDb() {
  ensureDir();
  if (!fs.existsSync(DB_FILE)) {
    var fresh = createEmptyDb();
    saveDb(fresh);
    return fresh;
  }
  try {
    var raw = fs.readFileSync(DB_FILE, 'utf8');
    var parsed = JSON.parse(raw);
    if (!parsed.users || !Array.isArray(parsed.users) || parsed.users.length === 0) {
      var reset = createEmptyDb();
      saveDb(reset);
      return reset;
    }
    if (!parsed.sessions) parsed.sessions = {};
    if (!parsed.userData) parsed.userData = {};
    if (!parsed.teamSettings) parsed.teamSettings = createEmptyDb().teamSettings;
    if (ensureSeededTeam(parsed)) {
      saveDb(parsed);
    }
    return parsed;
  } catch (err) {
    console.error('Failed to read DB file, recreating backup:', err.message);
    var backupPath = DB_FILE + '.bak-' + Date.now();
    try { fs.renameSync(DB_FILE, backupPath); } catch (e) {}
    var recreated = createEmptyDb();
    saveDb(recreated);
    return recreated;
  }
}

function saveDb(dbObj) {
  ensureDir();
  var tmpFile = DB_FILE + '.tmp';
  fs.writeFileSync(tmpFile, JSON.stringify(dbObj, null, 2), 'utf8');
  fs.renameSync(tmpFile, DB_FILE);
}

var db = loadDb();

function sanitizeUser(u) {
  return {
    id: u.id,
    name: u.name,
    empId: u.empId || '',
    email: u.email,
    department: u.department || '',
    workMode: u.workMode || 'Work From Office',
    avatarUrl: u.avatarUrl || '',
    waNumber: u.waNumber || '',
    role: u.role || 'member',
    active: u.active !== false,
    createdAt: u.createdAt
  };
}

function publicTeamMeta() {
  var ts = db.teamSettings || {};
  var recips = Array.isArray(ts.waRecipients) ? ts.waRecipients : [];
  var configuredRecips = recips.filter(function (r) { return r.phone && r.callmebotKey; });
  return {
    teamName: ts.teamName || COMPANY_NAME,
    allowSelfSignup: ts.allowSelfSignup === true,
    defaultShiftStart: ts.defaultShiftStart || '09:30',
    defaultLunchStart: ts.defaultLunchStart || '13:00',
    defaultLunchEnd: ts.defaultLunchEnd || '13:45',
    adminName: ts.adminName || 'Team Lead',
    adminWaNumber: ts.adminWaNumber || '919500001755',
    adminEmail: ts.adminEmail || '',
    hasTeamScript: Boolean(ts.scriptUrl),
    hasTeamWaKey: Boolean(configuredRecips.length > 0 || (ts.callmebotKey && ts.adminWaNumber)),
    waRecipientCount: configuredRecips.length,
    waNumbers: recips.map(function (r) { return r.phone; }),
    teamWaMode: ts.waMode || '1click',
    teamMailMode: ts.mailMode || '1click'
  };
}

/* ===== HTTP Helpers ===== */
function sendJson(res, status, obj, extraHeaders) {
  var body = JSON.stringify(obj);
  var headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  };
  if (extraHeaders) {
    Object.keys(extraHeaders).forEach(function (k) { headers[k] = extraHeaders[k]; });
  }
  res.writeHead(status, headers);
  res.end(body);
}

function readJsonBody(req, callback) {
  var chunks = [];
  var total = 0;
  var MAX_SIZE = 5 * 1024 * 1024; // 5MB

  req.on('data', function (chunk) {
    total += chunk.length;
    if (total > MAX_SIZE) {
      req.destroy();
      callback(new Error('Payload too large'));
      return;
    }
    chunks.push(chunk);
  });

  req.on('end', function () {
    try {
      var raw = Buffer.concat(chunks).toString('utf8');
      callback(null, raw ? JSON.parse(raw) : {});
    } catch (err) {
      callback(new Error('Invalid JSON body'));
    }
  });

  req.on('error', function (err) { callback(err); });
}

function getAuthToken(req) {
  var auth = req.headers.authorization || '';
  if (auth.indexOf('Bearer ') === 0) {
    return auth.slice(7).trim();
  }
  var cookie = req.headers.cookie || '';
  var m = cookie.match(/timetrack_token=([a-f0-9]+)/i);
  return m ? m[1] : '';
}

function getAuthUser(req) {
  var token = getAuthToken(req);
  if (!token) return null;
  var sess = db.sessions[token];
  if (!sess) return null;
  if (sess.expiresAt && new Date(sess.expiresAt).getTime() < Date.now()) {
    delete db.sessions[token];
    saveDb(db);
    return null;
  }
  var user = findUserById(sess.userId);
  if (!user || user.active === false) return null;
  return { user: user, token: token };
}

function findUserById(id) {
  for (var i = 0; i < db.users.length; i++) {
    if (db.users[i].id === id) return db.users[i];
  }
  return null;
}

function findUserByLogin(identifier) {
  var q = String(identifier || '').trim().toLowerCase();
  var qPhone = cleanPhone(q);
  if (!q) return null;
  for (var i = 0; i < db.users.length; i++) {
    var u = db.users[i];
    if (normEmail(u.email) === q) return u;
    if (u.id === 'usr_stx_santhiya' && (q === 'santhiyagurubabu@gmail.com' || q === 'santhiya@sangeethatax.com')) return u;
    if (u.empId && String(u.empId).trim().toLowerCase() === q) return u;
    if (qPhone.length >= 10) {
      var uPhone = cleanPhone(u.waNumber);
      if (uPhone && (uPhone === qPhone || uPhone.slice(-10) === qPhone.slice(-10))) {
        return u;
      }
    }
  }
  return null;
}

function createSession(userId) {
  var token = crypto.randomBytes(24).toString('hex');
  var expires = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();
  db.sessions[token] = { userId: userId, createdAt: new Date().toISOString(), expiresAt: expires };
  saveDb(db);
  return token;
}

/* ===== External Notification Proxies ===== */
function callCallMeBot(phone, apikey, text, callback) {
  var cleanP = cleanPhone(phone);
  var key = String(apikey || '').trim();
  if (!cleanP || !key || !text) {
    callback(new Error('phone, apikey, and text are required'));
    return;
  }

  var query = '?phone=' + encodeURIComponent(cleanP) +
              '&text=' + encodeURIComponent(text) +
              '&apikey=' + encodeURIComponent(key);

  var apiReq = https.request({
    hostname: 'api.callmebot.com',
    port: 443,
    path: '/whatsapp.php' + query,
    method: 'GET'
  }, function (apiRes) {
    var body = '';
    apiRes.on('data', function (chunk) { body += chunk; });
    apiRes.on('end', function () {
      callback(null, apiRes.statusCode, body.slice(0, 300));
    });
  });

  apiReq.on('error', function (e) { callback(e); });
  apiReq.end();
}

function postHttpsFollowRedirect(targetUrl, bodyStr, redirectsLeft, callback) {
  var parsed = url.parse(targetUrl);
  var host = (parsed.hostname || '').toLowerCase();
  var allowed = (host === 'script.google.com' || host === 'script.googleusercontent.com');
  if (parsed.protocol !== 'https:' || !allowed) {
    callback(new Error('Only https://script.google.com URLs are allowed'));
    return;
  }

  var req = https.request({
    hostname: parsed.hostname,
    port: parsed.port || 443,
    path: parsed.path || '/',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(bodyStr)
    }
  }, function (res) {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
      var nextUrl = res.headers.location;
      res.resume();
      https.get(nextUrl, function (getRes) {
        var out = '';
        getRes.on('data', function (c) { out += c; });
        getRes.on('end', function () { callback(null, getRes.statusCode, out); });
      }).on('error', function (err) { callback(err); });
      return;
    }
    var body = '';
    res.on('data', function (c) { body += c; });
    res.on('end', function () { callback(null, res.statusCode, body); });
  });

  req.on('error', function (err) { callback(err); });
  req.write(bodyStr);
  req.end();
}

/* ===== Team Stats Helper ===== */
function computeDaySummary(userData, dateKey) {
  var entries = (userData && Array.isArray(userData.entries)) ? userData.entries : [];
  var leaves = (userData && Array.isArray(userData.leaves)) ? userData.leaves : [];
  var todayEntries = entries.filter(function (e) { return e.dateKey === dateKey; })
    .sort(function (a, b) { return new Date(a.timestamp) - new Date(b.timestamp); });

  var presentEntry = null;
  var checkoutEntry = null;
  var activeBreak = null;
  var activeLunch = null;
  var breakMs = 0;
  var lunchMs = 0;
  var breakCount = 0;

  for (var i = 0; i < todayEntries.length; i++) {
    var e = todayEntries[i];
    if (e.type === 'present' && !presentEntry) presentEntry = e;
    if (e.type === 'checkout') checkoutEntry = e;
    if (e.type === 'break') {
      breakCount++;
      if (e.endTimestamp) {
        breakMs += (e.durationMs || (new Date(e.endTimestamp) - new Date(e.timestamp)));
        if (activeBreak && activeBreak.id === e.id) activeBreak = null;
      } else {
        activeBreak = e;
      }
    }
    if (e.type === 'lunch') {
      if (e.endTimestamp) {
        lunchMs += (e.durationMs || (new Date(e.endTimestamp) - new Date(e.timestamp)));
        if (activeLunch && activeLunch.id === e.id) activeLunch = null;
      } else {
        activeLunch = e;
      }
    }
  }

  var now = Date.now();
  if (activeBreak) breakMs += Math.max(0, now - new Date(activeBreak.timestamp).getTime());
  if (activeLunch) lunchMs += Math.max(0, now - new Date(activeLunch.timestamp).getTime());

  var grossMs = 0;
  if (presentEntry) {
    var endMs = checkoutEntry ? new Date(checkoutEntry.timestamp).getTime() : now;
    grossMs = Math.max(0, endMs - new Date(presentEntry.timestamp).getTime());
  }
  var netWorkMs = Math.max(0, grossMs - breakMs - lunchMs);

  var activeLeave = null;
  for (var j = 0; j < leaves.length; j++) {
    var lv = leaves[j];
    if (dateKey >= lv.fromDate && dateKey <= lv.toDate && lv.approvalStatus !== 'rejected') {
      activeLeave = lv;
      break;
    }
  }

  var status = 'absent';
  if (checkoutEntry) status = 'checkout';
  else if (activeLunch) status = 'lunch';
  else if (activeBreak) status = 'break';
  else if (presentEntry) status = 'present';
  else if (activeLeave) status = 'leave';

  return {
    status: status,
    checkInAt: presentEntry ? presentEntry.timestamp : null,
    checkOutAt: checkoutEntry ? checkoutEntry.timestamp : null,
    breakCount: breakCount,
    totalBreakMs: breakMs,
    totalLunchMs: lunchMs,
    netWorkMs: netWorkMs,
    todayLeave: activeLeave ? { type: activeLeave.type, duration: activeLeave.duration, approvalStatus: activeLeave.approvalStatus || 'pending' } : null,
    entryCountToday: todayEntries.length
  };
}

function csvEscape(v) {
  return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
}

function formatIstStamp(d) {
  var dt = d instanceof Date ? d : new Date(d || Date.now());
  var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var h = dt.getHours();
  var ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return pad2(dt.getDate()) + ' ' + months[dt.getMonth()] + ' ' + dt.getFullYear() + ', ' +
         pad2(h) + ':' + pad2(dt.getMinutes()) + ':' + pad2(dt.getSeconds()) + ' ' + ampm;
}

function getActiveWaRecipients() {
  var ts = db.teamSettings || {};
  var list = Array.isArray(ts.waRecipients) ? ts.waRecipients : [];
  var active = list.filter(function (r) {
    return cleanPhone(r.phone) && String(r.callmebotKey || '').trim();
  });
  if (active.length === 0 && cleanPhone(ts.adminWaNumber) && String(ts.callmebotKey || '').trim()) {
    active.push({ name: ts.adminName || 'Admin', phone: cleanPhone(ts.adminWaNumber), callmebotKey: String(ts.callmebotKey).trim() });
  }
  return active;
}

function autoDispatchTeamMessage(label, subject, message, member, callback) {
  var ts = db.teamSettings || {};
  var waTargets = getActiveWaRecipients();
  var result = {
    waStatus: 'not_configured',
    waDetail: 'CallMeBot API keys not set for 9500001755 / 9360190776',
    waResults: [],
    mailStatus: 'not_configured',
    mailDetail: 'Apps Script URL not set in Team Settings'
  };

  var needMail = Boolean(ts.scriptUrl);
  var pending = waTargets.length + (needMail ? 1 : 0);

  if (pending === 0) {
    callback(result);
    return;
  }

  function finishWaSummary() {
    if (waTargets.length === 0) return;
    var okCount = 0;
    var failCount = 0;
    var summaryParts = [];
    for (var i = 0; i < result.waResults.length; i++) {
      var wr = result.waResults[i];
      if (wr.status === 'sent') {
        okCount++;
        summaryParts.push(wr.phone.slice(-10) + ': Sent');
      } else {
        failCount++;
        summaryParts.push(wr.phone.slice(-10) + ': Failed');
      }
    }
    if (okCount === waTargets.length) result.waStatus = 'sent';
    else if (okCount > 0) result.waStatus = 'partial';
    else result.waStatus = 'failed';
    result.waDetail = summaryParts.join(', ');
  }

  function doneOne() {
    pending--;
    if (pending <= 0) {
      finishWaSummary();
      callback(result);
    }
  }

  for (var idx = 0; idx < waTargets.length; idx++) {
    (function (target) {
      callCallMeBot(target.phone, target.callmebotKey, message, function (err, status, body) {
        if (!err && status >= 200 && status < 300) {
          result.waResults.push({ name: target.name, phone: target.phone, status: 'sent', detail: 'OK' });
        } else {
          result.waResults.push({
            name: target.name,
            phone: target.phone,
            status: 'failed',
            detail: err ? err.message : ('HTTP ' + status + ' ' + String(body || '').slice(0, 60))
          });
        }
        doneOne();
      });
    })(waTargets[idx]);
  }

  if (needMail) {
    var payload = {
      label: label,
      subject: subject,
      message: message,
      toEmail: ts.adminEmail || (member && member.email) || '',
      ccEmail: (member && member.email && member.email !== ts.adminEmail) ? member.email : '',
      memberName: member ? member.name : '',
      empId: member ? (member.empId || '') : '',
      department: member ? (member.department || '') : '',
      sendEmail: true,
      sendWhatsApp: false
    };
    postHttpsFollowRedirect(ts.scriptUrl, JSON.stringify(payload), 3, function (err, status) {
      if (!err && status >= 200 && status < 300) {
        result.mailStatus = 'sent';
        result.mailDetail = 'Auto-sent via Apps Script (Gmail + Sheet)';
      } else {
        result.mailStatus = 'failed';
        result.mailDetail = err ? err.message : ('Apps Script HTTP ' + status);
      }
      doneOne();
    });
  }
}

/* ===== Route Handlers ===== */
function handleApi(req, res, pathname) {
  // Health
  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, {
      ok: true,
      app: COMPANY_NAME,
      mode: 'team',
      node: process.version,
      allowSelfSignup: db.teamSettings.allowSelfSignup === true,
      teamName: db.teamSettings.teamName || COMPANY_NAME
    });
    return;
  }

  // Register (Member self-signup — OFF by default; Admin manages team!)
  if (req.method === 'POST' && pathname === '/api/auth/register') {
    if (db.teamSettings.allowSelfSignup !== true) {
      sendJson(res, 403, { ok: false, error: 'Self signup disabled. Admin mattum team member accounts create panna mudiyum.' });
      return;
    }
    readJsonBody(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: err.message });
      var name = String(body.name || '').trim();
      var empId = String(body.empId || '').trim();
      var email = normEmail(body.email);
      var password = String(body.password || '');
      var department = String(body.department || '').trim();
      var waNumber = cleanPhone(body.waNumber);

      if (!name || !email || password.length < 4) {
        return sendJson(res, 400, { ok: false, error: 'Name, valid Email, and password (min 4 chars) required.' });
      }
      if (findUserByLogin(email)) {
        return sendJson(res, 409, { ok: false, error: 'Indha Email already register aairukku!' });
      }
      if (empId && findUserByLogin(empId)) {
        return sendJson(res, 409, { ok: false, error: 'Indha Employee ID already irrukku!' });
      }

      var salt = crypto.randomBytes(16).toString('hex');
      var user = {
        id: uid('usr'),
        name: name,
        empId: empId || ('EMP-' + String(db.users.length + 100)),
        email: email,
        department: department,
        waNumber: waNumber,
        role: 'member',
        active: true,
        passwordSalt: salt,
        passwordHash: hashPassword(password, salt),
        createdAt: new Date().toISOString()
      };
      db.users.push(user);
      db.userData[user.id] = defaultUserData(user, db.teamSettings);
      var token = createSession(user.id);
      sendJson(res, 201, {
        ok: true,
        token: token,
        user: sanitizeUser(user),
        data: db.userData[user.id],
        teamMeta: publicTeamMeta()
      });
    });
    return;
  }

  // Login
  if (req.method === 'POST' && pathname === '/api/auth/login') {
    readJsonBody(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: err.message });
      var identifier = body.identifier || body.email || '';
      var password = String(body.password || '');
      var user = findUserByLogin(identifier);
      if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
        return sendJson(res, 401, { ok: false, error: 'Email / Employee ID alladhu Password thappu!' });
      }
      if (user.active === false) {
        return sendJson(res, 403, { ok: false, error: 'Indha account disabled-la irrukku. Admin-ah contact pannunga.' });
      }
      if (!db.userData[user.id]) {
        db.userData[user.id] = defaultUserData(user, db.teamSettings);
      }
      var token = createSession(user.id);
      sendJson(res, 200, {
        ok: true,
        token: token,
        user: sanitizeUser(user),
        data: db.userData[user.id],
        teamMeta: publicTeamMeta()
      });
    });
    return;
  }

  // Logout
  if (req.method === 'POST' && pathname === '/api/auth/logout') {
    var tok = getAuthToken(req);
    if (tok && db.sessions[tok]) {
      delete db.sessions[tok];
      saveDb(db);
    }
    return sendJson(res, 200, { ok: true });
  }

  // Authenticated endpoints below
  var authCtx = getAuthUser(req);
  if (!authCtx) {
    return sendJson(res, 401, { ok: false, error: 'Login required' });
  }
  var currentUser = authCtx.user;

  // Me
  if (req.method === 'GET' && pathname === '/api/me') {
    if (!db.userData[currentUser.id]) {
      db.userData[currentUser.id] = defaultUserData(currentUser, db.teamSettings);
      saveDb(db);
    }
    return sendJson(res, 200, {
      ok: true,
      user: sanitizeUser(currentUser),
      data: db.userData[currentUser.id],
      teamMeta: publicTeamMeta()
    });
  }

  // Change own password
  if (req.method === 'POST' && pathname === '/api/me/password') {
    readJsonBody(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: err.message });
      var oldPwd = String(body.currentPassword || '');
      var newPwd = String(body.newPassword || '');
      if (newPwd.length < 4) {
        return sendJson(res, 400, { ok: false, error: 'New password minimum 4 characters venum.' });
      }
      if (!verifyPassword(oldPwd, currentUser.passwordSalt, currentUser.passwordHash)) {
        return sendJson(res, 403, { ok: false, error: 'Current password thappu!' });
      }
      var newSalt = crypto.randomBytes(16).toString('hex');
      currentUser.passwordSalt = newSalt;
      currentUser.passwordHash = hashPassword(newPwd, newSalt);
      saveDb(db);
      sendJson(res, 200, { ok: true });
    });
    return;
  }

  // Save own userData (preserve server-side leave approval statuses)
  if (req.method === 'PUT' && pathname === '/api/data') {
    readJsonBody(req, function (err, body) {
      if (err) return sendJson(res, 400, { ok: false, error: err.message });
      var existing = db.userData[currentUser.id] || defaultUserData(currentUser, db.teamSettings);
      var existingLeaveMap = {};
      (existing.leaves || []).forEach(function (lv) { existingLeaveMap[lv.id] = lv; });

      var nextLeaves = Array.isArray(body.leaves) ? body.leaves.map(function (lv) {
        var prev = existingLeaveMap[lv.id];
        if (prev && prev.approvalStatus) {
          lv.approvalStatus = prev.approvalStatus;
          lv.approvalNote = prev.approvalNote || '';
          lv.approvedBy = prev.approvedBy || '';
          lv.approvedAt = prev.approvedAt || '';
        } else if (!lv.approvalStatus) {
          lv.approvalStatus = currentUser.role === 'admin' ? 'approved' : 'pending';
        }
        return lv;
      }) : (existing.leaves || []);

      var incoming = {
        theme: body.theme === 'dark' ? 'dark' : 'light',
        settings: body.settings || existing.settings,
        lunchSchedule: body.lunchSchedule || existing.lunchSchedule,
        breaks: Array.isArray(body.breaks) ? body.breaks : existing.breaks,
        entries: Array.isArray(body.entries) ? body.entries : existing.entries,
        leaves: nextLeaves,
        messageLogs: Array.isArray(body.messageLogs) ? body.messageLogs.slice(0, 60) : existing.messageLogs,
        firedReminders: body.firedReminders && typeof body.firedReminders === 'object' ? body.firedReminders : existing.firedReminders
      };

      // Keep user's display name & WA synced for Team overview
      if (incoming.settings && incoming.settings.waNumber) {
        currentUser.waNumber = cleanPhone(incoming.settings.waNumber);
      }

      db.userData[currentUser.id] = incoming;
      saveDb(db);
      sendJson(res, 200, { ok: true, savedAt: new Date().toISOString(), leaves: nextLeaves });
    });
    return;
  }

  // CallMeBot proxy (supports personal OR broadcasting to ALL configured team recipients)
  if (req.method === 'POST' && pathname === '/api/callmebot') {
    readJsonBody(req, function (err, data) {
      if (err) return sendJson(res, 400, { ok: false, error: err.message });
      var text = String(data.text || '');

      if (data.useTeamAdmin) {
        var targets = getActiveWaRecipients();
        if (targets.length === 0) {
          return sendJson(res, 400, { ok: false, error: 'Team WhatsApp recipients API keys not configured.' });
        }
        var results = [];
        var rem = targets.length;
        targets.forEach(function (t) {
          callCallMeBot(t.phone, t.callmebotKey, text, function (apiErr, status) {
            results.push({ phone: t.phone, ok: Boolean(!apiErr && status >= 200 && status < 300) });
            rem--;
            if (rem <= 0) {
              var anyOk = results.some(function (r) { return r.ok; });
              sendJson(res, anyOk ? 200 : 502, { ok: anyOk, results: results });
            }
          });
        });
        return;
      }

      callCallMeBot(data.phone, data.apikey, text, function (apiErr, status, body) {
        if (apiErr) return sendJson(res, 502, { ok: false, error: apiErr.message });
        if (status >= 200 && status < 300) {
          sendJson(res, 200, { ok: true, status: status, response: body });
        } else {
          sendJson(res, 502, { ok: false, error: 'CallMeBot HTTP ' + status, response: body });
        }
      });
    });
    return;
  }

  // Google Apps Script webhook proxy (supports personal OR server-injected team defaults)
  if (req.method === 'POST' && pathname === '/api/webhook') {
    readJsonBody(req, function (err, data) {
      if (err) return sendJson(res, 400, { ok: false, error: err.message });
      var useTeam = Boolean(data.useTeamDefaults);
      var targetUrl = useTeam ? (db.teamSettings.scriptUrl || '') : String(data.url || '').trim();
      var payload = data.payload || {};

      if (useTeam) {
        payload.memberName = currentUser.name;
        payload.empId = currentUser.empId || '';
        payload.department = currentUser.department || '';
        if (data.copyToAdmin && db.teamSettings.adminEmail) {
          payload.ccEmail = db.teamSettings.adminEmail;
        }
        if (data.waViaTeamAdmin && db.teamSettings.adminWaNumber && db.teamSettings.callmebotKey) {
          payload.adminWaPhone = cleanPhone(db.teamSettings.adminWaNumber);
          payload.adminWaApiKey = db.teamSettings.callmebotKey;
        }
      }

      if (!targetUrl) {
        return sendJson(res, 400, { ok: false, error: 'Apps Script Web App URL configure pannala.' });
      }

      postHttpsFollowRedirect(targetUrl, JSON.stringify(payload), 3, function (reqErr, status, body) {
        if (reqErr) return sendJson(res, 502, { ok: false, error: reqErr.message });
        if (status >= 200 && status < 300) {
          sendJson(res, 200, { ok: true, status: status, response: String(body || '').slice(0, 300) });
        } else {
          sendJson(res, 502, { ok: false, error: 'Apps Script HTTP ' + status, response: String(body || '').slice(0, 300) });
        }
      });
    });
    return;
  }

  // ===== Admin-only routes =====
  if (pathname.indexOf('/api/team/') === 0) {
    if (currentUser.role !== 'admin') {
      return sendJson(res, 403, { ok: false, error: 'Admin access only!' });
    }

    // Team overview
    if (req.method === 'GET' && pathname === '/api/team/overview') {
      var dateKey = getDateKey();
      var query = url.parse(req.url, true).query || {};
      if (query.date && /^\d{4}-\d{2}-\d{2}$/.test(query.date)) {
        dateKey = query.date;
      }

      var members = [];
      var allLeaves = [];
      var counts = { total: 0, present: 0, breakOrLunch: 0, checkout: 0, leave: 0, absent: 0, pendingLeaves: 0 };

      for (var i = 0; i < db.users.length; i++) {
        var u = db.users[i];
        var ud = db.userData[u.id] || defaultUserData(u, db.teamSettings);
        var summary = computeDaySummary(ud, dateKey);
        counts.total++;
        if (summary.status === 'present') counts.present++;
        else if (summary.status === 'break' || summary.status === 'lunch') counts.breakOrLunch++;
        else if (summary.status === 'checkout') counts.checkout++;
        else if (summary.status === 'leave') counts.leave++;
        else counts.absent++;

        members.push({
          user: sanitizeUser(u),
          today: summary,
          lunchSchedule: ud.lunchSchedule,
          breakCountConfigured: (ud.breaks || []).filter(function (b) { return b.enabled; }).length
        });

        var uLeaves = ud.leaves || [];
        for (var j = 0; j < uLeaves.length; j++) {
          var lv = uLeaves[j];
          var st = lv.approvalStatus || 'pending';
          if (st === 'pending') counts.pendingLeaves++;
          allLeaves.push({
            userId: u.id,
            userName: u.name,
            empId: u.empId || '',
            department: u.department || '',
            avatarUrl: u.avatarUrl || '',
            waNumber: u.waNumber || (ud.settings && ud.settings.waNumber) || '',
            email: (ud.settings && ud.settings.email) || u.email,
            leave: lv
          });
        }
      }

      allLeaves.sort(function (a, b) {
        return new Date(b.leave.submittedAt || 0) - new Date(a.leave.submittedAt || 0);
      });

      return sendJson(res, 200, {
        ok: true,
        dateKey: dateKey,
        counts: counts,
        members: members,
        leaves: allLeaves,
        teamSettings: db.teamSettings
      });
    }

    // Create member
    if (req.method === 'POST' && pathname === '/api/team/members') {
      readJsonBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: err.message });
        var name = String(body.name || '').trim();
        var empId = String(body.empId || '').trim();
        var email = normEmail(body.email);
        var password = String(body.password || '');
        var department = String(body.department || '').trim();
        var workMode = String(body.workMode || 'Work From Office').trim();
        var waNumber = cleanPhone(body.waNumber);
        var role = body.role === 'admin' ? 'admin' : 'member';

        if (!name || !email || password.length < 4) {
          return sendJson(res, 400, { ok: false, error: 'Name, Email, and password (min 4 chars) required.' });
        }
        if (findUserByLogin(email)) {
          return sendJson(res, 409, { ok: false, error: 'Email already exists!' });
        }

        var newUser = makeUser({
          name: name,
          empId: empId || ('STX-' + String(db.users.length + 100)),
          email: email,
          department: department,
          workMode: workMode,
          waNumber: waNumber,
          role: role,
          password: password
        });
        db.users.push(newUser);
        db.userData[newUser.id] = defaultUserData(newUser, db.teamSettings);
        saveDb(db);
        sendJson(res, 201, { ok: true, user: sanitizeUser(newUser) });
      });
      return;
    }

    // Update member
    var memberMatch = pathname.match(/^\/api\/team\/members\/([^\/]+)$/);
    if (memberMatch && req.method === 'PUT') {
      var targetId = decodeURIComponent(memberMatch[1]);
      var target = findUserById(targetId);
      if (!target) return sendJson(res, 404, { ok: false, error: 'Member not found' });
      readJsonBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: err.message });
        if (typeof body.active === 'boolean') target.active = body.active;
        if (body.name) target.name = String(body.name).trim();
        if (typeof body.empId === 'string') target.empId = body.empId.trim();
        if (typeof body.department === 'string') target.department = body.department.trim();
        if (typeof body.workMode === 'string') target.workMode = body.workMode.trim();
        if (typeof body.waNumber === 'string') target.waNumber = cleanPhone(body.waNumber);
        if (body.role === 'admin' || body.role === 'member') {
          if (target.id === currentUser.id && body.role !== 'admin') {
            return sendJson(res, 400, { ok: false, error: 'Ungaloda admin role-ah neenga remove panna mudiyaadhu!' });
          }
          target.role = body.role;
        }
        if (body.newPassword && String(body.newPassword).length >= 4) {
          var newSalt = crypto.randomBytes(16).toString('hex');
          target.passwordSalt = newSalt;
          target.passwordHash = hashPassword(body.newPassword, newSalt);
        }
        saveDb(db);
        sendJson(res, 200, { ok: true, user: sanitizeUser(target) });
      });
      return;
    }

    // Delete member
    if (memberMatch && req.method === 'DELETE') {
      var delId = decodeURIComponent(memberMatch[1]);
      if (delId === currentUser.id) {
        return sendJson(res, 400, { ok: false, error: 'Ungaloda own account-ah delete panna mudiyaadhu!' });
      }
      var idx = -1;
      for (var k = 0; k < db.users.length; k++) {
        if (db.users[k].id === delId) { idx = k; break; }
      }
      if (idx === -1) return sendJson(res, 404, { ok: false, error: 'Member not found' });
      db.users.splice(idx, 1);
      delete db.userData[delId];
      Object.keys(db.sessions).forEach(function (t) {
        if (db.sessions[t].userId === delId) delete db.sessions[t];
      });
      saveDb(db);
      return sendJson(res, 200, { ok: true });
    }

    // Approve / Reject leave
    var leaveMatch = pathname.match(/^\/api\/team\/leaves\/([^\/]+)\/([^\/]+)\/decision$/);
    if (leaveMatch && req.method === 'POST') {
      var lvUserId = decodeURIComponent(leaveMatch[1]);
      var lvId = decodeURIComponent(leaveMatch[2]);
      var lvData = db.userData[lvUserId];
      var lvUser = findUserById(lvUserId);
      if (!lvData || !lvUser) return sendJson(res, 404, { ok: false, error: 'Member not found' });
      readJsonBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: err.message });
        var decision = body.decision === 'approved' ? 'approved' : 'rejected';
        var note = String(body.note || '').trim();
        var found = null;
        var list = lvData.leaves || [];
        for (var m = 0; m < list.length; m++) {
          if (list[m].id === lvId) { found = list[m]; break; }
        }
        if (!found) return sendJson(res, 404, { ok: false, error: 'Leave request not found' });
        found.approvalStatus = decision;
        found.approvalNote = note;
        found.approvedBy = currentUser.name;
        found.approvedAt = new Date().toISOString();
        saveDb(db);

        var decLabel = 'Leave ' + decision.toUpperCase() + ' - ' + lvUser.name;
        var decSubject = '[SangeethaTax] ' + decLabel + ' (' + found.fromDate + ')';
        var decMsg = '🏢 *' + (db.teamSettings.teamName || COMPANY_NAME).toUpperCase() + '*\n' +
                     '📅 *LEAVE ' + decision.toUpperCase() + '*\n' +
                     '👤 Member: ' + lvUser.name + ' (' + (lvUser.empId || '') + ')\n' +
                     '📌 Type: ' + found.type + '\n' +
                     '🗓️ Dates: ' + found.fromDate + ' → ' + found.toDate + '\n' +
                     '✅ Status: ' + decision.toUpperCase() + (note ? '\n💬 Note: ' + note : '') + '\n' +
                     '⏰ Time: ' + formatIstStamp(new Date());

        autoDispatchTeamMessage(decLabel, decSubject, decMsg, lvUser, function (notify) {
          sendJson(res, 200, { ok: true, leave: found, member: sanitizeUser(lvUser), message: decMsg, subject: decSubject, notify: notify });
        });
      });
      return;
    }

    // Test Admin Auto-WhatsApp (single number OR all configured recipients)
    if (req.method === 'POST' && pathname === '/api/team/test-whatsapp') {
      readJsonBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: err.message });

        // Save incoming recipients array if provided
        if (Array.isArray(body.waRecipients)) {
          db.teamSettings.waRecipients = cloneRecipients(body.waRecipients);
          if (db.teamSettings.waRecipients[0]) {
            db.teamSettings.adminWaNumber = db.teamSettings.waRecipients[0].phone;
            db.teamSettings.callmebotKey = db.teamSettings.waRecipients[0].callmebotKey;
          }
          saveDb(db);
        }

        var targets = [];
        if (body.phone && body.callmebotKey) {
          targets.push({ name: body.name || 'Recipient', phone: cleanPhone(body.phone), callmebotKey: String(body.callmebotKey).trim() });
        } else {
          targets = getActiveWaRecipients();
        }

        if (targets.length === 0) {
          return sendJson(res, 400, { ok: false, error: '9500001755 / 9360190776 - CallMeBot API Key podunga!' });
        }

        var testMsg = '🏢 *' + (db.teamSettings.teamName || COMPANY_NAME).toUpperCase() + '*\n' +
                      '✅ *AUTO WHATSAPP TEST SUCCESS*\n' +
                      '⏰ Time: ' + formatIstStamp(new Date()) + '\n' +
                      'Inimel ella team attendance, break, lunch & leave updates-um direct-a indha WhatsApp number-ku automatic-a varum! 🎉';

        var results = [];
        var remaining = targets.length;
        targets.forEach(function (t) {
          callCallMeBot(t.phone, t.callmebotKey, testMsg, function (apiErr, status, respBody) {
            if (!apiErr && status >= 200 && status < 300) {
              results.push({ name: t.name, phone: t.phone, ok: true, detail: 'Sent!' });
            } else {
              results.push({ name: t.name, phone: t.phone, ok: false, detail: apiErr ? apiErr.message : ('HTTP ' + status + ' ' + String(respBody || '').slice(0, 80)) });
            }
            remaining--;
            if (remaining <= 0) {
              var okCount = results.filter(function (r) { return r.ok; }).length;
              if (okCount > 0) {
                db.teamSettings.waMode = 'callmebot';
                saveDb(db);
              }
              var summary = results.map(function (r) { return r.phone.slice(-10) + ': ' + (r.ok ? 'Sent ✅' : 'Failed (' + r.detail + ')'); }).join(' | ');
              sendJson(res, okCount > 0 ? 200 : 502, {
                ok: okCount > 0,
                results: results,
                detail: summary,
                teamMeta: publicTeamMeta()
              });
            }
          });
        });
      });
      return;
    }

    // Update shared team settings
    if (req.method === 'PUT' && pathname === '/api/team/settings') {
      readJsonBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: err.message });
        var ts = db.teamSettings;
        if (typeof body.teamName === 'string') ts.teamName = body.teamName.trim() || 'My Team';
        if (typeof body.allowSelfSignup === 'boolean') ts.allowSelfSignup = body.allowSelfSignup;
        if (typeof body.defaultShiftStart === 'string') ts.defaultShiftStart = body.defaultShiftStart;
        if (typeof body.defaultLunchStart === 'string') ts.defaultLunchStart = body.defaultLunchStart;
        if (typeof body.defaultLunchEnd === 'string') ts.defaultLunchEnd = body.defaultLunchEnd;
        if (typeof body.adminName === 'string') ts.adminName = body.adminName.trim();
        if (typeof body.adminWaNumber === 'string') ts.adminWaNumber = cleanPhone(body.adminWaNumber);
        if (typeof body.adminEmail === 'string') ts.adminEmail = body.adminEmail.trim();
        if (Array.isArray(body.waRecipients)) {
          ts.waRecipients = cloneRecipients(body.waRecipients);
          if (ts.waRecipients[0]) {
            ts.adminWaNumber = ts.waRecipients[0].phone;
            ts.callmebotKey = ts.waRecipients[0].callmebotKey;
          }
        }
        if (typeof body.waMode === 'string') ts.waMode = body.waMode;
        if (typeof body.callmebotKey === 'string') ts.callmebotKey = body.callmebotKey.trim();
        if (typeof body.mailMode === 'string') ts.mailMode = body.mailMode;
        if (typeof body.scriptUrl === 'string') ts.scriptUrl = body.scriptUrl.trim();
        saveDb(db);
        sendJson(res, 200, { ok: true, teamSettings: ts, teamMeta: publicTeamMeta() });
      });
      return;
    }

    // Admin: Mark attendance / break / lunch / checkout on behalf of any member
    var adminAttMatch = pathname.match(/^\/api\/team\/members\/([^\/]+)\/attendance$/);
    if (adminAttMatch && req.method === 'POST') {
      var attUserId = decodeURIComponent(adminAttMatch[1]);
      var attUser = findUserById(attUserId);
      if (!attUser) return sendJson(res, 404, { ok: false, error: 'Member not found' });
      if (!db.userData[attUserId]) db.userData[attUserId] = defaultUserData(attUser, db.teamSettings);

      readJsonBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: err.message });
        var action = String(body.action || '');
        var note = String(body.note || '').trim();
        var now = new Date();
        var dateKey = getDateKey(now);
        var ud = db.userData[attUserId];
        ud.entries = Array.isArray(ud.entries) ? ud.entries : [];

        var createdEntry = null;
        var summary = computeDaySummary(ud, dateKey);

        if (action === 'present') {
          createdEntry = {
            id: uid('att'), dateKey: dateKey, type: 'present', actionLabel: 'Present (Check-In)',
            timestamp: now.toISOString(), endTimestamp: null, durationMs: 0,
            note: note || ('Marked by Admin (' + currentUser.name + ')'),
            waStatus: '1-click', mailStatus: '1-click'
          };
          ud.entries.push(createdEntry);
        } else if (action === 'break_start') {
          createdEntry = {
            id: uid('brk'), dateKey: dateKey, type: 'break', actionLabel: 'Break',
            timestamp: now.toISOString(), endTimestamp: null, durationMs: 0,
            note: note || ('Break started by Admin (' + currentUser.name + ')'),
            waStatus: '1-click', mailStatus: '1-click'
          };
          ud.entries.push(createdEntry);
        } else if (action === 'break_end') {
          for (var bIdx = ud.entries.length - 1; bIdx >= 0; bIdx--) {
            var bItem = ud.entries[bIdx];
            if (bItem.dateKey === dateKey && bItem.type === 'break' && !bItem.endTimestamp) {
              bItem.endTimestamp = now.toISOString();
              bItem.durationMs = Math.max(0, now.getTime() - new Date(bItem.timestamp).getTime());
              if (note) bItem.note = (bItem.note ? bItem.note + ' | ' : '') + note;
              createdEntry = bItem;
              break;
            }
          }
          if (!createdEntry) return sendJson(res, 400, { ok: false, error: 'Active break illa.' });
        } else if (action === 'lunch_start') {
          createdEntry = {
            id: uid('lch'), dateKey: dateKey, type: 'lunch', actionLabel: 'Lunch',
            timestamp: now.toISOString(), endTimestamp: null, durationMs: 0,
            note: note || ('Lunch started by Admin (' + currentUser.name + ')'),
            waStatus: '1-click', mailStatus: '1-click'
          };
          ud.entries.push(createdEntry);
        } else if (action === 'lunch_end') {
          for (var lIdx = ud.entries.length - 1; lIdx >= 0; lIdx--) {
            var lItem = ud.entries[lIdx];
            if (lItem.dateKey === dateKey && lItem.type === 'lunch' && !lItem.endTimestamp) {
              lItem.endTimestamp = now.toISOString();
              lItem.durationMs = Math.max(0, now.getTime() - new Date(lItem.timestamp).getTime());
              if (note) lItem.note = (lItem.note ? lItem.note + ' | ' : '') + note;
              createdEntry = lItem;
              break;
            }
          }
          if (!createdEntry) return sendJson(res, 400, { ok: false, error: 'Active lunch illa.' });
        } else if (action === 'checkout') {
          // Close open break/lunch first
          for (var cIdx = 0; cIdx < ud.entries.length; cIdx++) {
            var cItem = ud.entries[cIdx];
            if (cItem.dateKey === dateKey && (cItem.type === 'break' || cItem.type === 'lunch') && !cItem.endTimestamp) {
              cItem.endTimestamp = now.toISOString();
              cItem.durationMs = Math.max(0, now.getTime() - new Date(cItem.timestamp).getTime());
            }
          }
          summary = computeDaySummary(ud, dateKey);
          createdEntry = {
            id: uid('out'), dateKey: dateKey, type: 'checkout', actionLabel: 'Check-Out',
            timestamp: now.toISOString(), endTimestamp: null, durationMs: summary.netWorkMs,
            note: note || ('Checked out by Admin (' + currentUser.name + ')'),
            waStatus: '1-click', mailStatus: '1-click'
          };
          ud.entries.push(createdEntry);
        } else {
          return sendJson(res, 400, { ok: false, error: 'Invalid attendance action' });
        }

        var attLabelMap = {
          present: 'PRESENT (CHECK-IN)',
          break_start: 'BREAK START',
          break_end: 'BREAK ENDED',
          lunch_start: 'LUNCH START',
          lunch_end: 'LUNCH ENDED',
          checkout: 'CHECK-OUT'
        };
        var attSubject = '[SangeethaTax] ' + createdEntry.actionLabel + ' - ' + attUser.name;
        var updatedSum = computeDaySummary(ud, dateKey);
        var timeLines = action === 'checkout'
          ? ('🟢 Check-In: ' + (updatedSum.checkInAt ? formatIstStamp(updatedSum.checkInAt) : '--') + '\n' +
             '🔴 Check-Out: ' + formatIstStamp(createdEntry.timestamp) + '\n' +
             '☕ Total Break: ' + Math.round((updatedSum.totalBreakMs || 0) / 60000) + ' min\n' +
             '🍱 Total Lunch: ' + Math.round((updatedSum.totalLunchMs || 0) / 60000) + ' min\n' +
             '⏱️ Net Work: ' + Math.round((updatedSum.netWorkMs || 0) / 60000) + ' min\n')
          : ('⏰ Time: ' + formatIstStamp(createdEntry.timestamp) + '\n' +
             (createdEntry.durationMs ? ('⏱️ Duration: ' + Math.round(createdEntry.durationMs / 60000) + ' min\n') : ''));
        var attMsg = '🏢 *' + (db.teamSettings.teamName || COMPANY_NAME).toUpperCase() + '*\n' +
                     '✅ *' + (attLabelMap[action] || createdEntry.actionLabel.toUpperCase()) + '*\n' +
                     '👤 Member: ' + attUser.name + ' (' + (attUser.empId || '') + ' • ' + (attUser.workMode || 'WFO') + ')\n' +
                     timeLines +
                     '📌 Updated By: ' + currentUser.name;

        autoDispatchTeamMessage(createdEntry.actionLabel, attSubject, attMsg, attUser, function (notify) {
          createdEntry.waStatus = notify.waStatus === 'sent' ? 'sent' : (notify.waStatus === 'failed' ? 'failed' : '1-click');
          createdEntry.mailStatus = notify.mailStatus === 'sent' ? 'sent' : (notify.mailStatus === 'failed' ? 'failed' : '1-click');
          saveDb(db);
          sendJson(res, 200, {
            ok: true,
            entry: createdEntry,
            member: sanitizeUser(attUser),
            today: computeDaySummary(ud, dateKey),
            message: attMsg,
            subject: attSubject,
            notify: notify
          });
        });
      });
      return;
    }

    // Admin: Schedule Leave directly for any team member
    var adminLvMatch = pathname.match(/^\/api\/team\/members\/([^\/]+)\/leave$/);
    if (adminLvMatch && req.method === 'POST') {
      var lvTargetId = decodeURIComponent(adminLvMatch[1]);
      var lvTarget = findUserById(lvTargetId);
      if (!lvTarget) return sendJson(res, 404, { ok: false, error: 'Member not found' });
      if (!db.userData[lvTargetId]) db.userData[lvTargetId] = defaultUserData(lvTarget, db.teamSettings);

      readJsonBody(req, function (err, body) {
        if (err) return sendJson(res, 400, { ok: false, error: err.message });
        var leaveType = String(body.type || 'Casual Leave');
        var duration = String(body.duration || 'Full Day');
        var fromDate = String(body.fromDate || getDateKey());
        var toDate = String(body.toDate || fromDate);
        var reason = String(body.reason || '').trim();
        var now = new Date();

        var lv = {
          id: uid('lv'),
          type: leaveType,
          duration: duration,
          fromDate: fromDate,
          toDate: toDate,
          reason: reason || 'Scheduled by Admin',
          submittedAt: now.toISOString(),
          approvalStatus: 'approved',
          approvedBy: currentUser.name,
          approvedAt: now.toISOString(),
          approvalNote: 'Added by Admin',
          waStatus: '1-click',
          mailStatus: '1-click'
        };
        var ud = db.userData[lvTargetId];
        ud.leaves = Array.isArray(ud.leaves) ? ud.leaves : [];
        ud.entries = Array.isArray(ud.entries) ? ud.entries : [];
        ud.leaves.unshift(lv);
        ud.entries.push({
          id: uid('att'), dateKey: fromDate, type: 'leave', actionLabel: leaveType,
          timestamp: now.toISOString(), endTimestamp: null, durationMs: 0,
          note: fromDate + ' -> ' + toDate + ' | ' + duration + ' | ' + lv.reason,
          waStatus: '1-click', mailStatus: '1-click'
        });
        var lvSubject = '[SangeethaTax] Leave Scheduled - ' + lvTarget.name + ' (' + fromDate + ')';
        var lvMsg = '🏢 *' + (db.teamSettings.teamName || COMPANY_NAME).toUpperCase() + '*\n' +
                    '📅 *LEAVE SCHEDULED (APPROVED)*\n' +
                    '👤 Member: ' + lvTarget.name + ' (' + (lvTarget.empId || '') + ')\n' +
                    '📌 Type: ' + leaveType + ' (' + duration + ')\n' +
                    '🗓️ Dates: ' + fromDate + ' → ' + toDate + '\n' +
                    '📝 Reason: ' + lv.reason + '\n' +
                    '⏰ Time: ' + formatIstStamp(now);

        autoDispatchTeamMessage('Leave: ' + leaveType, lvSubject, lvMsg, lvTarget, function (notify) {
          lv.waStatus = notify.waStatus === 'sent' ? 'sent' : (notify.waStatus === 'failed' ? 'failed' : '1-click');
          lv.mailStatus = notify.mailStatus === 'sent' ? 'sent' : (notify.mailStatus === 'failed' ? 'failed' : '1-click');
          saveDb(db);
          sendJson(res, 201, { ok: true, leave: lv, member: sanitizeUser(lvTarget), message: lvMsg, subject: lvSubject, notify: notify });
        });
      });
      return;
    }

    // Admin: Full Team Activity History across all members
    if (req.method === 'GET' && pathname === '/api/team/activity') {
      var q = url.parse(req.url, true).query || {};
      var filterDate = (q.date && /^\d{4}-\d{2}-\d{2}$/.test(q.date)) ? q.date : '';
      var filterMember = q.memberId || '';
      var activity = [];

      for (var ai = 0; ai < db.users.length; ai++) {
        var au = db.users[ai];
        if (filterMember && au.id !== filterMember) continue;
        var aEntries = (db.userData[au.id] && db.userData[au.id].entries) || [];
        for (var ae = 0; ae < aEntries.length; ae++) {
          var item = aEntries[ae];
          if (filterDate && item.dateKey !== filterDate) continue;
          activity.push({
            userId: au.id,
            userName: au.name,
            empId: au.empId || '',
            department: au.department || '',
            avatarUrl: au.avatarUrl || '',
            entry: item
          });
        }
      }
      activity.sort(function (a, b) {
        return new Date(b.entry.timestamp || 0) - new Date(a.entry.timestamp || 0);
      });
      return sendJson(res, 200, { ok: true, activity: activity.slice(0, 200) });
    }

    // Export full team CSV
    if (req.method === 'GET' && pathname === '/api/team/export-csv') {
      var headers = ['Company', 'Member Name', 'Employee ID', 'Department', 'Email', 'Event', 'Date', 'Start Time', 'End Time', 'Duration (min)', 'Note', 'WA Status', 'Mail Status'];
      var rows = [headers.join(',')];
      for (var uIdx = 0; uIdx < db.users.length; uIdx++) {
        var usr = db.users[uIdx];
        var uEntries = (db.userData[usr.id] && db.userData[usr.id].entries) || [];
        for (var eIdx = 0; eIdx < uEntries.length; eIdx++) {
          var en = uEntries[eIdx];
          rows.push([
            db.teamSettings.teamName || COMPANY_NAME,
            usr.name,
            usr.empId || '',
            usr.department || '',
            usr.email,
            en.actionLabel || en.type,
            en.dateKey || '',
            en.timestamp ? new Date(en.timestamp).toLocaleString('en-IN') : '',
            en.endTimestamp ? new Date(en.endTimestamp).toLocaleString('en-IN') : '',
            en.durationMs ? Math.round(en.durationMs / 60000) : '',
            en.note || '',
            en.waStatus || '',
            en.mailStatus || ''
          ].map(csvEscape).join(','));
        }
      }
      var csvText = rows.join('\r\n');
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="sangeethatax-team-attendance-' + getDateKey() + '.csv"',
        'Content-Length': Buffer.byteLength(csvText)
      });
      res.end(csvText);
      return;
    }
  }

  sendJson(res, 404, { ok: false, error: 'API endpoint not found' });
}

/* ===== Static Server ===== */
function serveStatic(req, res, pathname) {
  var safePath = pathname === '/' ? '/index.html' : pathname;
  safePath = path.normalize(safePath).replace(/^(\.\.[\/\\])+/, '');
  var filePath = path.join(ROOT, safePath);

  if (filePath.indexOf(ROOT) !== 0 || filePath.indexOf(DATA_DIR) === 0) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.stat(filePath, function (err, stats) {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
      return;
    }
    var ext = path.extname(filePath).toLowerCase();
    var headers = { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' };
    if (ext === '.html' || ext === '.js' || ext === '.css' || ext === '.json') {
      headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
    }
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  });
}

function getLanIp() {
  var nets = os.networkInterfaces();
  var keys = Object.keys(nets);
  for (var i = 0; i < keys.length; i++) {
    var list = nets[keys[i]];
    for (var j = 0; j < list.length; j++) {
      var addr = list[j];
      if (addr.family === 'IPv4' && !addr.internal) return addr.address;
    }
  }
  return null;
}

var server = http.createServer(function (req, res) {
  var parsed = url.parse(req.url);
  var pathname = parsed.pathname || '/';

  if (pathname.indexOf('/api/') === 0) {
    handleApi(req, res, pathname);
    return;
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    serveStatic(req, res, pathname);
    return;
  }
  sendJson(res, 405, { ok: false, error: 'Method not allowed' });
});

server.listen(PORT, HOST, function () {
  var lanIp = getLanIp();
  console.log('');
  console.log('=========================================================');
  console.log('  ' + COMPANY_NAME);
  console.log('  Admin Attendance & Leave Tracker (Node ' + process.version + ')');
  console.log('  This PC:       http://localhost:' + PORT);
  if (lanIp) {
    console.log('  Office Wi-Fi:  http://' + lanIp + ':' + PORT);
  }
  console.log('  Data file:     ' + DB_FILE);
  console.log('  Admin (CEO):   Sakthi P | 9500001755 | sakthi@sangeethatax.com / sakthi123');
  console.log('  Press Ctrl+C to stop.');
  console.log('=========================================================');
  console.log('');
});
