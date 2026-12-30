(() => {
  'use strict';

  const COMPANY_NAME = 'SangeethaTax Consultancy Services Private Limited';
  const COMPANY_SHORT = 'SangeethaTax';
  const STORAGE_KEY = 'timetrack_attendance_v1';
  const TOKEN_KEY = 'timetrack_auth_token_v1';
  const LOCAL_USER_KEY = 'timetrack_local_user_v1';
  const CLOUD_MEMBERS_KEY = 'stx_cloud_members_v1';

  const TEAM_DIRECTORY = [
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
      active: true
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
      active: true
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
      active: true
    },
    {
      id: 'usr_stx_santhiya',
      name: 'Santhiya',
      empId: 'STX-003',
      email: 'santhiya@sangeethatax.com',
      altEmails: ['santhiyagurubabu@gmail.com'],
      department: 'Telesales',
      workMode: 'Work From Home',
      avatarUrl: './avatars/santhiya.jpg',
      waNumber: '919344931755',
      role: 'member',
      active: true
    }
  ];

  function loadExtraMembers() {
    try {
      const raw = localStorage.getItem(CLOUD_MEMBERS_KEY);
      const list = raw ? JSON.parse(raw) : [];
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  function saveExtraMembers(list) {
    try {
      localStorage.setItem(CLOUD_MEMBERS_KEY, JSON.stringify(list));
    } catch (e) {}
  }

  function getAllAuthorizedMembers() {
    const map = {};
    TEAM_DIRECTORY.forEach((u) => {
      map[u.id] = { ...u, active: u.active !== false };
    });
    loadExtraMembers().forEach((m) => {
      if (!m || !m.id || !m.email) return;
      const isAct = !(m.active === false || String(m.active).toLowerCase() === 'false');
      if (map[m.id]) {
        map[m.id] = { ...map[m.id], ...m, active: isAct };
      } else {
        map[m.id] = { ...m, active: isAct };
      }
    });
    return Object.keys(map).map((k) => map[k]);
  }

  function findDirectoryUser(identifier) {
    const q = String(identifier || '').trim().toLowerCase();
    const qPhone = cleanPhone(q);
    if (!q) return null;
    const all = getAllAuthorizedMembers();
    for (const u of all) {
      if (u.email && u.email.toLowerCase() === q) return { ...u };
      if (Array.isArray(u.altEmails) && u.altEmails.some((ae) => ae.toLowerCase() === q)) return { ...u };
      if (u.empId && u.empId.toLowerCase() === q) return { ...u };
      if (qPhone.length >= 10 && u.waNumber && cleanPhone(u.waNumber).slice(-10) === qPhone.slice(-10)) {
        return { ...u };
      }
    }
    return null;
  }

  const DEFAULT_STATE = {
    theme: 'light',
    settings: {
      name: '',
      role: '',
      waNumber: '',
      email: '',
      waMode: '1click', // '1click' | 'callmebot' | 'apps_script'
      callmebotKey: '',
      mailMode: '1click', // '1click' | 'apps_script' | 'emailjs'
      scriptUrl: '',
      emailjsService: '',
      emailjsTemplate: '',
      emailjsKey: '',
      notifyTeamLead: true,
      showPopup: true,
      autoOpenWa: false,
      soundEnabled: true,
      shiftStartTime: '09:30'
    },
    lunchSchedule: {
      start: '13:00',
      end: '13:45',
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

  let state = clone(DEFAULT_STATE);
  let activeFilter = 'all';
  let hasLocalProxy = false;
  let isTeamServer = false;
  let authToken = localStorage.getItem(TOKEN_KEY) || '';
  let currentUser = null;
  let teamMeta = { teamName: COMPANY_NAME, allowSelfSignup: false };
  let teamOverviewCache = null;
  let syncTimer = null;
  let currentModalMsg = null;
  const CLOUD_URL_KEY = 'stx_cloud_sync_url_v1';
  const DEFAULT_CLOUD_SYNC_URL = 'https://script.google.com/macros/s/AKfycbwcKcFXBuucPOm6uudJ_s5lsSkAt-LiAFy7-9Yc4IsfPNFg0nJdC4AhqwYvHy2IAUo/exec';
  let cloudSyncUrl = localStorage.getItem(CLOUD_URL_KEY) || DEFAULT_CLOUD_SYNC_URL;
  let cloudSyncConnected = false;
  let cloudUseProxy = false;
  let cloudAutoWaCount = 0;

  async function cloudPost(payload) {
    if (!cloudUseProxy && !cloudSyncUrl) return null;
    try {
      const user = currentUser || {};
      const fullPayload = {
        userId: user.id || '',
        memberName: getDisplayName(user),
        empId: user.empId || '',
        workMode: user.workMode || '',
        ...payload
      };
      if (isTeamServer) {
        await apiFetch('/api/webhook', {
          method: 'POST',
          body: JSON.stringify({ url: cloudSyncUrl, payload: fullPayload, useTeamDefaults: true })
        });
        return { ok: true };
      }
      if (cloudUseProxy) {
        const res = await fetch('/api/cloud', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ url: cloudSyncUrl, payload: fullPayload })
        });
        return await res.json().catch(() => null);
      }
      await fetch(cloudSyncUrl, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(fullPayload)
      });
      return { ok: true };
    } catch (err) {
      console.warn('Cloud push error:', err.message);
      return null;
    }
  }

  function cloudPushEntry(entry, label, subject, message) {
    cloudPost({ action: 'sync_entry', entry, label, subject, message });
  }

  function cloudPushLeave(leave, label, subject, message) {
    cloudPost({ action: 'sync_leave', leave, label, subject, message });
  }

  let syncInFlight = false;

  function matchesUserRow(row, user) {
    if (!row || !user) return false;
    const rUid = String(row.userId || '').toLowerCase();
    const rEmp = String(row.empId || '').toLowerCase();
    const rName = String(row.memberName || '').toLowerCase();
    const uId = String(user.id || '').toLowerCase();
    const uEmp = String(user.empId || '').toLowerCase();
    const uName = String(user.name || '').toLowerCase();
    const uEmailPrefix = String(user.email || '').toLowerCase().split('@')[0];

    if (rUid && uId && rUid === uId) return true;
    if (rEmp && uEmp && rEmp === uEmp) return true;
    if (rName && uName && rName === uName) return true;
    // Match legacy fallback rows saved via personal Gmail (e.g., santhiyagurubabu -> Santhiya)
    if (uName && uName.length >= 4) {
      if (rName && rName.includes(uName)) return true;
      if (rUid && rUid.startsWith('local_') && rUid.includes(uName)) return true;
    }
    if (uEmailPrefix && uEmailPrefix.length >= 5) {
      if (rName && rName.includes(uEmailPrefix)) return true;
      if (rUid && rUid.includes(uEmailPrefix)) return true;
    }
    return false;
  }

  function mergeById(localList, cloudList, isLeave) {
    const map = {};
    (Array.isArray(localList) ? localList : []).forEach((item) => {
      if (item && item.id) map[item.id] = { ...item };
    });
    let changed = false;
    (Array.isArray(cloudList) ? cloudList : []).forEach((cItem) => {
      if (!cItem || !cItem.id) return;
      const clean = isLeave
        ? {
            ...cItem,
            fromDate: normalizeDateKey(cItem.fromDate),
            toDate: normalizeDateKey(cItem.toDate),
            approvalStatus: cItem.approvalStatus || 'pending'
          }
        : {
            ...cItem,
            dateKey: normalizeDateKey(cItem.dateKey),
            durationMs: Number(cItem.durationMs) || 0,
            endTimestamp: cItem.endTimestamp || null
          };
      const existing = map[cItem.id];
      if (!existing) {
        map[cItem.id] = clean;
        changed = true;
      } else if (isLeave) {
        if (clean.approvalStatus && clean.approvalStatus !== existing.approvalStatus) {
          map[cItem.id] = { ...existing, ...clean };
          changed = true;
        }
      } else {
        if (clean.endTimestamp && !existing.endTimestamp) {
          map[cItem.id] = { ...existing, ...clean };
          changed = true;
        } else if (clean.durationMs && !existing.durationMs) {
          map[cItem.id] = { ...existing, ...clean };
          changed = true;
        }
      }
    });
    return { list: Object.keys(map).map((k) => map[k]), changed };
  }

  async function syncCurrentUserFromCloud(forceRender) {
    if (!currentUser || !cloudSyncUrl || syncInFlight) return;
    syncInFlight = true;
    try {
      const cloudData = await cloudFetchOverview('');
      if (!cloudData || !cloudData.ok) return;

      const myCloudEntries = (cloudData.entries || []).filter((e) => matchesUserRow(e, currentUser));
      const myCloudLeaves = (cloudData.leaves || []).filter((lv) => matchesUserRow(lv, currentUser));

      const mergedEntries = mergeById(state.entries, myCloudEntries, false);
      const mergedLeaves = mergeById(state.leaves, myCloudLeaves, true);

      if (mergedEntries.changed || mergedLeaves.changed) {
        state.entries = mergedEntries.list;
        state.leaves = mergedLeaves.list;
        saveState(isTeamServer);
        renderAll();
      } else if (forceRender) {
        renderAll();
      }
    } catch (err) {
      console.warn('Cross-device sync warning:', err.message);
    } finally {
      syncInFlight = false;
    }
  }

  async function cloudFetchOverview(dateVal) {
    try {
      if (cloudUseProxy && !isTeamServer) {
        const url = `/api/cloud?action=overview&date=${encodeURIComponent(dateVal)}${cloudSyncUrl ? '&url=' + encodeURIComponent(cloudSyncUrl) : ''}`;
        const res = await fetch(url);
        const data = await res.json().catch(() => null);
        if (data && data.ok) return data;
      } else if (cloudSyncUrl) {
        const res = await fetch(`${cloudSyncUrl}?action=overview&date=${encodeURIComponent(dateVal)}`);
        const data = await res.json().catch(() => null);
        if (data && data.ok) return data;
      }
    } catch (err) {
      console.warn('Cloud fetch error:', err.message);
    }
    return null;
  }

  async function detectCloudSync() {
    if (isTeamServer) return;
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try {
        const qUrl = cloudSyncUrl ? `&url=${encodeURIComponent(cloudSyncUrl)}` : '';
        const res = await fetch(`/api/cloud?action=ping${qUrl}`);
        if (res.ok) {
          const data = await res.json().catch(() => null);
          if (data && data.connected) {
            cloudUseProxy = true;
            cloudSyncConnected = true;
            cloudAutoWaCount = Number(data.autoWaCount) || 0;
            return;
          }
        }
      } catch (e) {}
    }
    if (cloudSyncUrl) {
      try {
        const res = await fetch(`${cloudSyncUrl}?action=ping`);
        const data = await res.json().catch(() => null);
        if (data && data.ok) {
          cloudSyncConnected = true;
          cloudUseProxy = false;
          cloudAutoWaCount = Number(data.autoWaCount) || 0;
        }
      } catch (e) {}
    }
  }

  // ===== Helpers =====
  function clone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function mergeState(parsed) {
    const p = parsed || {};
    return {
      ...clone(DEFAULT_STATE),
      ...p,
      settings: { ...DEFAULT_STATE.settings, ...(p.settings || {}) },
      lunchSchedule: { ...DEFAULT_STATE.lunchSchedule, ...(p.lunchSchedule || {}) },
      breaks: Array.isArray(p.breaks) ? p.breaks : clone(DEFAULT_STATE.breaks),
      entries: Array.isArray(p.entries) ? p.entries : [],
      leaves: Array.isArray(p.leaves) ? p.leaves : [],
      messageLogs: Array.isArray(p.messageLogs) ? p.messageLogs : [],
      firedReminders: p.firedReminders && typeof p.firedReminders === 'object' ? p.firedReminders : {}
    };
  }

  function saveState(immediate) {
    try {
      const key = currentUser ? `${STORAGE_KEY}_${currentUser.id}` : STORAGE_KEY;
      localStorage.setItem(key, JSON.stringify(state));
    } catch (err) {
      console.error('Local cache save failed:', err);
    }

    if (isTeamServer && authToken && currentUser) {
      clearTimeout(syncTimer);
      if (immediate) {
        pushStateToServer();
      } else {
        syncTimer = setTimeout(() => {
          pushStateToServer();
        }, 250);
      }
    }
  }

  async function pushStateToServer() {
    if (!isTeamServer || !authToken) return;
    try {
      const res = await apiFetch('/api/data', {
        method: 'PUT',
        body: JSON.stringify(state)
      });
      if (res && Array.isArray(res.leaves)) {
        state.leaves = res.leaves;
      }
    } catch (err) {
      console.warn('Server sync warning:', err.message);
    }
  }

  async function apiFetch(endpoint, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;
    const res = await fetch(endpoint, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function uid(prefix) {
    return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function pad(n) {
    return String(Math.floor(Math.abs(n))).padStart(2, '0');
  }

  function getDateKey(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  function formatTime12(d, withSeconds = true) {
    const dt = d instanceof Date ? d : new Date(d);
    let h = dt.getHours();
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const m = pad(dt.getMinutes());
    return withSeconds ? `${pad(h)}:${m}:${pad(dt.getSeconds())} ${ampm}` : `${pad(h)}:${m} ${ampm}`;
  }

  function formatHHMMto12(hhmm) {
    if (!hhmm || !hhmm.includes(':')) return hhmm || '--:--';
    const [hs, ms] = hhmm.split(':');
    let h = parseInt(hs, 10);
    const ampm = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return `${pad(h)}:${ms} ${ampm}`;
  }

  function formatDatePretty(dateInput) {
    const dt = dateInput instanceof Date ? dateInput : new Date(dateInput);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    return `${days[dt.getDay()]}, ${pad(dt.getDate())} ${months[dt.getMonth()]} ${dt.getFullYear()}`;
  }

  function formatDateShort(dateKey) {
    if (!dateKey) return '';
    const [y, m, d] = dateKey.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${pad(d)} ${months[(m || 1) - 1]} ${y}`;
  }

  function formatDateTimeFull(d) {
    const dt = d instanceof Date ? d : new Date(d);
    return `${formatDateShort(getDateKey(dt))}, ${formatTime12(dt, true)}`;
  }

  function formatDuration(ms) {
    const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    return `${pad(h)}:${pad(m)}:${pad(s)}`;
  }

  function formatDurationShort(ms) {
    const totalMin = Math.max(0, Math.round((ms || 0) / 60000));
    const h = Math.floor(totalMin / 60);
    const m = totalMin % 60;
    if (h > 0 && m > 0) return `${h} hr ${m} min`;
    if (h > 0) return `${h} hr`;
    return `${m} min`;
  }

  function cleanPhone(num) {
    return String(num || '').replace(/[^\d]/g, '');
  }

  function buildWaLink(text, overridePhone) {
    const phone = cleanPhone(overridePhone || state.settings.waNumber);
    const encoded = encodeURIComponent(text);
    return phone ? `https://wa.me/${phone}?text=${encoded}` : `https://wa.me/?text=${encoded}`;
  }

  function buildMailLink(subject, body, overrideEmail) {
    const email = encodeURIComponent(overrideEmail || state.settings.email || '');
    return `mailto:${email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  }

  function getUserHeader() {
    const rawName = (state.settings.name || (currentUser && (currentUser.name || currentUser.full_name)) || '').trim();
    const name = (rawName && rawName.toLowerCase() !== 'offline user') ? rawName : getDisplayName(currentUser);
    const role = (state.settings.role || (currentUser && currentUser.empId) || '').trim();
    if (name && role) return `${name} (${role})`;
    return name || role || 'Team Member';
  }

  // ===== Audio Chime =====
  function playChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [587.33, 880].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + i * 0.18);
        gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + i * 0.18 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + i * 0.18 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + i * 0.18);
        osc.stop(ctx.currentTime + i * 0.18 + 0.38);
      });
    } catch (err) {}
  }

  // ===== Auth UI =====
  function showAuthError(msg) {
    const el = document.getElementById('authError');
    if (!msg) {
      el.classList.remove('show');
      el.textContent = '';
      return;
    }
    el.textContent = msg;
    el.classList.add('show');
  }

  function switchAuthTab(tab) {
    showAuthError('');
    document.querySelectorAll('[data-auth-tab]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-auth-tab') === tab);
    });
    document.getElementById('loginForm').style.display = tab === 'login' ? 'grid' : 'none';
    document.getElementById('registerForm').style.display = tab === 'register' ? 'grid' : 'none';
  }

  function resolveAvatarSrc(name, avatarUrl) {
    const map = window.STX_AVATARS || {};
    const hay = `${name || ''} ${avatarUrl || ''}`.toLowerCase();
    if (hay.includes('sakthi') && map.sakthi) return map.sakthi;
    if (hay.includes('sowmya') && map.sowmya) return map.sowmya;
    if ((hay.includes('krishnapriya') || hay.includes('krishna')) && map.krishnapriya) return map.krishnapriya;
    if (hay.includes('santhiya') && map.santhiya) return map.santhiya;
    if (!avatarUrl) return '';
    if (avatarUrl.startsWith('data:') || avatarUrl.startsWith('http://') || avatarUrl.startsWith('https://')) {
      return avatarUrl;
    }
    return avatarUrl.includes('?') ? avatarUrl : `${avatarUrl}?v=9`;
  }

  function applyEmbeddedLogoFallbacks() {
    const map = window.STX_AVATARS || {};
    if (!map.logo) return;
    document.querySelectorAll('img[src*="logo.png"]').forEach((img) => {
      img.addEventListener('error', () => {
        if (img.src !== map.logo) img.src = map.logo;
      }, { once: true });
      if (img.complete && img.naturalWidth === 0) {
        img.src = map.logo;
      }
    });
  }

  function renderAvatarHtml(name, avatarUrl, small) {
    const cls = small ? 'member-avatar member-avatar-sm' : 'member-avatar';
    const src = resolveAvatarSrc(name, avatarUrl);
    const ch = (name || 'U').trim().charAt(0).toUpperCase();
    if (src) {
      return `<div class="${cls}"><img src="${escapeHtml(src)}" alt="${escapeHtml(name || '')}" onerror="this.parentNode.textContent='${escapeHtml(ch)}';" /></div>`;
    }
    return `<div class="${cls}">${escapeHtml(ch)}</div>`;
  }

  function enterApp(user, userData, meta) {
    currentUser = user;
    const displayName = getDisplayName(user);
    user.name = displayName;
    if (meta) teamMeta = meta;
    state = mergeState(userData);
    if (!state.settings.name || state.settings.name.toLowerCase() === 'offline user') {
      state.settings.name = displayName;
    }
    if (!state.settings.email && user.email) state.settings.email = user.email;
    if (!state.settings.waNumber && user.waNumber) state.settings.waNumber = user.waNumber;

    const isAdmin = user.role === 'admin';
    document.body.classList.toggle('is-admin', isAdmin);
    document.getElementById('authScreen').style.display = 'none';
    document.getElementById('appShell').style.display = 'flex';

    document.getElementById('sidebarTeamName').textContent = 'Consultancy Services Pvt. Ltd.';
    document.getElementById('sidebarUserName').textContent = displayName;
    document.getElementById('sidebarUserRole').textContent = `${isAdmin ? 'Admin / CEO' : (user.workMode === 'Work From Home' ? 'WFH' : 'WFO')}${user.empId ? ' • ' + user.empId : ''}`;
    const resolvedSrc = resolveAvatarSrc(displayName, user.avatarUrl);
    const avatarEl = document.getElementById('userAvatar');
    const heroAvatarEl = document.getElementById('heroAvatar');
    if (resolvedSrc) {
      const imgHtml = `<img src="${escapeHtml(resolvedSrc)}" alt="${escapeHtml(displayName)}" />`;
      avatarEl.innerHTML = imgHtml;
      if (heroAvatarEl) heroAvatarEl.innerHTML = imgHtml;
    } else {
      const initial = displayName.charAt(0).toUpperCase();
      avatarEl.textContent = initial;
      if (heroAvatarEl) heroAvatarEl.textContent = initial;
    }

    document.getElementById('passwordCard').style.display = isTeamServer ? 'block' : 'none';
    const todayStr = getDateKey();
    document.getElementById('teamDateFilter').value = todayStr;
    document.getElementById('admLvFrom').value = todayStr;
    document.getElementById('admLvTo').value = todayStr;

    renderTheme();
    populateSettingsForm();
    renderAll();

    if (isAdmin) {
      switchTab('team');
    } else {
      switchTab('dashboard');
    }
    // Pull latest attendance & leaves for this login ID across all devices (phone <-> laptop)
    syncCurrentUserFromCloud(true);
  }

  function showLoginScreen() {
    currentUser = null;
    document.body.classList.remove('is-admin');
    document.getElementById('appShell').style.display = 'none';
    document.getElementById('authScreen').style.display = 'flex';
    document.getElementById('authTeamTitle').textContent = teamMeta.teamName || COMPANY_NAME;
    const allowSignup = teamMeta.allowSelfSignup === true;
    document.getElementById('authRegisterTabBtn').style.display = allowSignup ? 'block' : 'none';
    document.getElementById('authTabsBar').style.gridTemplateColumns = allowSignup ? '1fr 1fr' : '1fr';
    if (!allowSignup) switchAuthTab('login');
    if (!isTeamServer) {
      document.getElementById('authHintBox').innerHTML =
        '<strong>👑 SangeethaTax Attendance Login:</strong><br/>' +
        'Phone / Email / Emp ID podu login pannalam (e.g., <code>9500001755</code>, <code>9360190776</code>, <code>9884938823</code>, <code>9344931755</code>).';
    }
  }

  function getDisplayName(user, fallbackIdentifier) {
    const rawName = (user && (user.name || user.full_name)) || localStorage.getItem('userName') || '';
    if (rawName && rawName.trim() && rawName.trim().toLowerCase() !== 'offline user') {
      return rawName.trim();
    }
    const email = (user && user.email) || fallbackIdentifier || '';
    if (email && email.includes('@')) return email.split('@')[0];
    if (fallbackIdentifier && fallbackIdentifier.trim()) return fallbackIdentifier.trim();
    return 'Team Member';
  }

  async function refreshCloudMembersAllowlist() {
    if (!cloudSyncUrl) return;
    try {
      const res = await fetch(`${cloudSyncUrl}?action=members`);
      const data = await res.json().catch(() => null);
      if (data && data.ok && Array.isArray(data.members) && data.members.length > 0) {
        saveExtraMembers(data.members);
      }
    } catch (e) {}
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    showAuthError('');
    const identifier = document.getElementById('loginIdentifier').value.trim();
    const password = document.getElementById('loginPassword').value;

    if (!isTeamServer) {
      // Strictly check authorized SangeethaTax allowlist (+ Admin-added Cloud members)
      let matched = findDirectoryUser(identifier);
      if (!matched && cloudSyncUrl) {
        await refreshCloudMembersAllowlist();
        matched = findDirectoryUser(identifier);
      }

      if (!matched) {
        showAuthError('❌ Access Denied! Indha Email ID / Number authorize aagala. Only SangeethaTax team accounts & Admin add panna members mattum login panna mudiyum.');
        return;
      }

      if (matched.active === false || String(matched.active).toLowerCase() === 'false') {
        showAuthError('❌ Indha account disabled-la irrukku. Admin (Sakthi P)-ah contact pannunga.');
        return;
      }

      const storeKey = `${STORAGE_KEY}_${matched.id}`;
      const raw = localStorage.getItem(storeKey);
      const localData = raw ? JSON.parse(raw) : clone(DEFAULT_STATE);
      localData.settings = localData.settings || {};
      localData.settings.name = matched.name;
      if (matched.email) localData.settings.email = matched.email;
      if (matched.waNumber) localData.settings.waNumber = matched.waNumber;

      localStorage.setItem('userName', matched.name);
      localStorage.setItem(LOCAL_USER_KEY, JSON.stringify(matched));
      document.getElementById('loginPassword').value = '';
      enterApp(matched, localData, { teamName: COMPANY_NAME, allowSelfSignup: false });
      showToast(`Vanakkam ${matched.name}! Login success ✅`, 'success');
      return;
    }

    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ identifier, password })
      });
      authToken = res.token;
      localStorage.setItem(TOKEN_KEY, authToken);
      document.getElementById('loginPassword').value = '';
      enterApp(res.user, res.data, res.teamMeta);
      showToast(`Vanakkam ${res.user.name}! Login success ✅`, 'success');
    } catch (err) {
      showAuthError(err.message || 'Login failed');
    }
  }

  async function handleRegisterSubmit(e) {
    e.preventDefault();
    showAuthError('');
    const body = {
      name: document.getElementById('regName').value.trim(),
      empId: document.getElementById('regEmpId').value.trim(),
      email: document.getElementById('regEmail').value.trim(),
      department: document.getElementById('regDept').value.trim(),
      waNumber: cleanPhone(document.getElementById('regWa').value),
      password: document.getElementById('regPassword').value
    };
    try {
      const res = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(body)
      });
      authToken = res.token;
      localStorage.setItem(TOKEN_KEY, authToken);
      e.target.reset();
      enterApp(res.user, res.data, res.teamMeta);
      showToast(`Account ready! Vanakkam ${res.user.name} 🎉`, 'success');
    } catch (err) {
      showAuthError(err.message || 'Signup failed');
    }
  }

  async function handleLogout() {
    if (!isTeamServer) {
      await detectCloudSync();
      if (cloudSyncConnected) {
        document.getElementById('topServerBadge').textContent = 'Live Cloud';
        document.getElementById('topServerBadge').className = 'badge badge-ok';
      }
    }

    if (isTeamServer && authToken) {
      await pushStateToServer();
      try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch (e) {}
    }
    authToken = '';
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(LOCAL_USER_KEY);
    localStorage.removeItem('userName');
    switchTab('dashboard');
    showLoginScreen();
    showToast('Logout pannitinga!', '');
  }

  // ===== Today's Derived Stats =====
  function getTodaySummary(dateKey = getDateKey()) {
    const todayEntries = state.entries
      .filter((e) => e.dateKey === dateKey)
      .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

    let presentEntry = null;
    let checkoutEntry = null;
    let activeBreak = null;
    let activeLunch = null;
    let completedBreakMs = 0;
    let completedLunchMs = 0;
    let breakCount = 0;
    let lunchCount = 0;

    for (const e of todayEntries) {
      if (e.type === 'present' && !presentEntry) presentEntry = e;
      if (e.type === 'checkout') checkoutEntry = e;
      if (e.type === 'break') {
        breakCount++;
        if (e.endTimestamp) {
          completedBreakMs += (e.durationMs || (new Date(e.endTimestamp) - new Date(e.timestamp)));
          if (activeBreak && activeBreak.id === e.id) activeBreak = null;
        } else {
          activeBreak = e;
        }
      }
      if (e.type === 'lunch') {
        lunchCount++;
        if (e.endTimestamp) {
          completedLunchMs += (e.durationMs || (new Date(e.endTimestamp) - new Date(e.timestamp)));
          if (activeLunch && activeLunch.id === e.id) activeLunch = null;
        } else {
          activeLunch = e;
        }
      }
    }

    const now = Date.now();
    const ongoingBreakMs = activeBreak ? Math.max(0, now - new Date(activeBreak.timestamp).getTime()) : 0;
    const ongoingLunchMs = activeLunch ? Math.max(0, now - new Date(activeLunch.timestamp).getTime()) : 0;
    const totalBreakMs = completedBreakMs + ongoingBreakMs;
    const totalLunchMs = completedLunchMs + ongoingLunchMs;

    let grossWorkMs = 0;
    if (presentEntry) {
      const startMs = new Date(presentEntry.timestamp).getTime();
      const endMs = checkoutEntry ? new Date(checkoutEntry.timestamp).getTime() : now;
      grossWorkMs = Math.max(0, endMs - startMs);
    }
    const netWorkMs = Math.max(0, grossWorkMs - totalBreakMs - totalLunchMs);

    const todayLeaves = state.leaves.filter((lv) => dateKey >= lv.fromDate && dateKey <= lv.toDate && lv.approvalStatus !== 'rejected');

    return {
      dateKey, todayEntries, presentEntry, checkoutEntry, activeBreak, activeLunch,
      totalBreakMs, totalLunchMs, grossWorkMs, netWorkMs, breakCount, lunchCount, todayLeaves
    };
  }

  // ===== Message Formatter =====
  function buildEventMessage(kind, data = {}) {
    const dt = data.timestamp ? new Date(data.timestamp) : new Date();
    const dateStr = formatDatePretty(dt);
    const timeStr = formatTime12(dt, true);
    const who = getUserHeader();
    const noteLine = data.note ? `\nNote: ${data.note}` : '';
    const brandHeader = `🏢 *${(teamMeta.teamName || COMPANY_NAME).toUpperCase()}*\n`;

    switch (kind) {
      case 'present':
        return {
          label: 'Present (Check-In)',
          subject: `[${COMPANY_SHORT}] Present - ${who} (${formatDateShort(getDateKey(dt))})`,
          message:
`${brandHeader}✅ *ATTENDANCE UPDATE: PRESENT*
👤 Name: ${who}
📅 Date: ${dateStr}
⏰ Check-In Time: ${timeStr}
📌 Status: Work Start Pannitten${noteLine}`
        };

      case 'break_start':
        return {
          label: 'Break Start',
          subject: `[${COMPANY_SHORT}] Break Started - ${who} (${timeStr})`,
          message:
`${brandHeader}☕ *BREAK UPDATE: START*
👤 Name: ${who}
📅 Date: ${dateStr}
⏰ Break Start: ${timeStr}
${data.scheduleLabel ? `🗓️ Slot: ${data.scheduleLabel}\n` : ''}📌 Status: Short Break Poren${noteLine}`
        };

      case 'break_end':
        return {
          label: 'Break Mudinchu',
          subject: `[${COMPANY_SHORT}] Break Ended - ${who} (${timeStr})`,
          message:
`${brandHeader}☕ *BREAK UPDATE: BACK TO WORK*
👤 Name: ${who}
📅 Date: ${dateStr}
⏰ Start: ${formatTime12(data.startTimestamp, true)}
⏰ End: ${timeStr}
⏱️ Break Duration: ${formatDurationShort(data.durationMs)}${noteLine}`
        };

      case 'lunch_start':
        return {
          label: 'Lunch Start',
          subject: `[${COMPANY_SHORT}] Lunch Started - ${who} (${timeStr})`,
          message:
`${brandHeader}🍱 *LUNCH UPDATE: START*
👤 Name: ${who}
📅 Date: ${dateStr}
⏰ Lunch Start: ${timeStr}
🗓️ Schedule: ${formatHHMMto12(state.lunchSchedule.start)} - ${formatHHMMto12(state.lunchSchedule.end)}
📌 Status: Lunch Poren${noteLine}`
        };

      case 'lunch_end':
        return {
          label: 'Lunch Mudinchu',
          subject: `[${COMPANY_SHORT}] Lunch Ended - ${who} (${timeStr})`,
          message:
`${brandHeader}🍱 *LUNCH UPDATE: BACK TO WORK*
👤 Name: ${who}
📅 Date: ${dateStr}
⏰ Start: ${formatTime12(data.startTimestamp, true)}
⏰ End: ${timeStr}
⏱️ Lunch Duration: ${formatDurationShort(data.durationMs)}${noteLine}`
        };

      case 'checkout': {
        const lines = Array.isArray(data.activities)
          ? data.activities
          : String(data.activitiesText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const activityBlock = lines.length > 0
          ? `\n\n📝 *Innikku Panna Work / Activities:*\n${lines.map((l, i) => `${i + 1}. ${l}`).join('\n')}`
          : '';
        const nextBlock = data.tomorrowPlan
          ? `\n\n➡️ *Pending / Tomorrow Plan:*\n- ${data.tomorrowPlan}`
          : '';
        return {
          label: 'Check-Out (Work Mudinchu)',
          subject: `[${COMPANY_SHORT}] Daily Work Report & Check-Out - ${who} (${formatDateShort(getDateKey(dt))})`,
          message:
`${brandHeader}🏁 *DAILY WORK UPDATE & CHECK-OUT*
👤 Name: ${who}
📅 Date: ${dateStr}
🟢 Check-In: ${data.checkInTime || '--'}
🔴 Check-Out: ${timeStr}
☕ Total Break: ${formatDurationShort(data.totalBreakMs)} (${data.breakCount || 0}x)
🍱 Total Lunch: ${formatDurationShort(data.totalLunchMs)}
⏱️ Net Work Time: ${formatDurationShort(data.netWorkMs)}${activityBlock}${nextBlock}${noteLine}`
        };
      }

      case 'leave':
        return {
          label: `Leave: ${data.leaveType}`,
          subject: `[${COMPANY_SHORT}] Leave: ${data.leaveType} - ${who} (${formatDateShort(data.fromDate)})`,
          message:
`${brandHeader}📅 *LEAVE SCHEDULE UPDATE*
👤 Name: ${who}
📌 Type: ${data.leaveType} (${data.duration || 'Full Day'})
🗓️ Dates: ${formatDateShort(data.fromDate)} → ${formatDateShort(data.toDate)}
📝 Reason: ${data.reason || '-'}
⏰ Submitted Time: ${dateStr}, ${timeStr}`
        };

      case 'summary':
        return {
          label: 'Daily Summary',
          subject: `[${COMPANY_SHORT}] Daily Summary - ${who} (${formatDateShort(getDateKey(dt))})`,
          message:
`${brandHeader}📊 *DAILY ATTENDANCE SUMMARY*
👤 Name: ${who}
📅 Date: ${dateStr}
🟢 Check-In: ${data.checkInTime || 'Innum podala'}
🔴 Check-Out: ${data.checkOutTime || 'Innum work nadakudhu'}
☕ Break Total: ${formatDurationShort(data.totalBreakMs)} (${data.breakCount || 0} breaks)
🍱 Lunch Total: ${formatDurationShort(data.totalLunchMs)}
⏱️ Net Work Time: ${formatDurationShort(data.netWorkMs)}
⏰ Generated Time: ${timeStr}`
        };

      case 'reminder':
        return {
          label: `Reminder: ${data.title}`,
          subject: `[${COMPANY_SHORT}] Reminder: ${data.title} - ${who} (${timeStr})`,
          message:
`${brandHeader}⏰ *SCHEDULE REMINDER*
👤 Name: ${who}
📌 Alert: ${data.title}
📅 Date: ${dateStr}
⏰ Scheduled Time: ${data.scheduledText || timeStr}${noteLine}`
        };

      default:
        return {
          label: 'Test Alert',
          subject: `[${COMPANY_SHORT} Test] ${who} - Alert Check`,
          message:
`${brandHeader}✅ *TEST MESSAGE*
👤 Name: ${who}
📅 Date: ${dateStr}
⏰ Time: ${timeStr}
Unga attendance notification setup correct-a work aagudhu! 🎉`
        };
    }
  }

  // ===== Notification Dispatcher =====
  async function dispatchNotification(payload, opts = {}) {
    const s = state.settings;
    const forceChannel = opts.only || null;
    const silentPopup = opts.silentPopup || false;

    const wantWa = !forceChannel || forceChannel === 'wa';
    const wantMail = !forceChannel || forceChannel === 'mail';

    let waStatus = wantWa ? '1-click' : 'skipped';
    let waDetail = wantWa ? '1-Click ready (wa.me)' : 'Skipped';
    let mailStatus = wantMail ? '1-click' : 'skipped';
    let mailDetail = wantMail ? '1-Click ready (mailto:)' : 'Skipped';

    const canUseTeamScript = isTeamServer && teamMeta.hasTeamScript && s.notifyTeamLead;
    const effectiveMailMode = (s.mailMode === '1click' && canUseTeamScript) ? 'team_script' : s.mailMode;

    const canCombineScript =
      wantWa && wantMail &&
      s.waMode === 'apps_script' &&
      s.mailMode === 'apps_script' &&
      Boolean(s.scriptUrl);

    if (canCombineScript) {
      const res = await sendViaAppsScript({
        subject: payload.subject,
        message: payload.message,
        label: payload.label,
        toEmail: s.email,
        sendEmail: true,
        sendWhatsApp: true,
        waPhone: cleanPhone(s.waNumber),
        waApiKey: s.callmebotKey,
        meta: opts.meta || {}
      }, false);
      waStatus = res.ok ? 'sent' : 'failed';
      waDetail = res.ok ? 'Sent via Apps Script' : res.error;
      mailStatus = res.ok ? 'sent' : 'failed';
      mailDetail = res.ok ? 'Sent via Apps Script (Gmail)' : res.error;
    } else {
      if (wantWa) {
        if (s.waMode === 'callmebot') {
          if (!cleanPhone(s.waNumber) || !s.callmebotKey) {
            waStatus = 'failed';
            waDetail = 'Phone / CallMeBot API key missing';
          } else {
            const res = await sendWhatsAppCallMeBot(cleanPhone(s.waNumber), s.callmebotKey, payload.message, false);
            waStatus = res.ok ? (res.unverified ? 'queued' : 'sent') : 'failed';
            waDetail = res.detail;
          }
        } else if (s.waMode === 'apps_script') {
          if (!s.scriptUrl || !cleanPhone(s.waNumber) || !s.callmebotKey) {
            waStatus = 'failed';
            waDetail = 'Script URL / Phone / API key missing';
          } else {
            const res = await sendViaAppsScript({
              subject: payload.subject,
              message: payload.message,
              label: payload.label,
              toEmail: s.email,
              sendEmail: false,
              sendWhatsApp: true,
              waPhone: cleanPhone(s.waNumber),
              waApiKey: s.callmebotKey,
              meta: opts.meta || {}
            }, false);
            waStatus = res.ok ? 'sent' : 'failed';
            waDetail = res.ok ? 'Sent via Apps Script' : res.error;
          }
        } else {
          waStatus = '1-click';
          waDetail = 'Ready — click WhatsApp button';
        }
      }

      if (wantMail) {
        if (effectiveMailMode === 'team_script') {
          const res = await sendViaAppsScript({
            subject: payload.subject,
            message: payload.message,
            label: payload.label,
            toEmail: s.email,
            sendEmail: true,
            sendWhatsApp: Boolean(s.callmebotKey && cleanPhone(s.waNumber)),
            waPhone: cleanPhone(s.waNumber),
            waApiKey: s.callmebotKey,
            meta: opts.meta || {}
          }, true);
          mailStatus = res.ok ? 'sent' : 'failed';
          mailDetail = res.ok ? 'Sent via Team Apps Script (Gmail + Sheet)' : res.error;
        } else if (s.mailMode === 'apps_script') {
          if (!s.scriptUrl || !s.email) {
            mailStatus = 'failed';
            mailDetail = 'Script URL / Email ID missing';
          } else {
            const res = await sendViaAppsScript({
              subject: payload.subject,
              message: payload.message,
              label: payload.label,
              toEmail: s.email,
              sendEmail: true,
              sendWhatsApp: false,
              meta: opts.meta || {}
            }, false);
            mailStatus = res.ok ? 'sent' : 'failed';
            mailDetail = res.ok ? 'Sent via Apps Script (Gmail)' : res.error;
          }
        } else if (s.mailMode === 'emailjs') {
          if (!s.emailjsService || !s.emailjsTemplate || !s.emailjsKey || !s.email) {
            mailStatus = 'failed';
            mailDetail = 'EmailJS IDs / Email missing';
          } else {
            const res = await sendViaEmailJS(payload.subject, payload.message);
            mailStatus = res.ok ? 'sent' : 'failed';
            mailDetail = res.ok ? 'Sent via EmailJS' : res.error;
          }
        } else {
          mailStatus = '1-click';
          mailDetail = 'Ready — click Mail button';
        }
      }
    }

    // Optional copy to Team Admin WhatsApp (server-injected secret)
    if (!forceChannel && isTeamServer && s.notifyTeamLead && teamMeta.hasTeamWaKey) {
      sendWhatsAppCallMeBot('', '', payload.message, true).catch(() => {});
    }

    // If cloud Apps Script already has BOTH WhatsApp keys active, skip manual popup & mark auto-sent!
    const cloudAutoWaActive = !forceChannel && cloudAutoWaCount > 0;
    if (cloudAutoWaActive && waStatus === '1-click') {
      waStatus = 'sent';
      waDetail = `Auto-sent to ${cloudAutoWaCount} WhatsApp number${cloudAutoWaCount > 1 ? 's' : ''} (9500001755 / 9360190776)`;
    }

    const logItem = {
      id: uid('msg'),
      timestamp: new Date().toISOString(),
      eventLabel: payload.label,
      subject: payload.subject,
      message: payload.message,
      waStatus,
      waDetail,
      mailStatus,
      mailDetail
    };

    state.messageLogs.unshift(logItem);
    if (state.messageLogs.length > 50) state.messageLogs.length = 50;
    saveState();

    if (wantWa && s.waMode === '1click' && s.autoOpenWa) {
      window.open(buildWaLink(payload.message), '_blank', 'noopener');
    }

    const waOk = waStatus === 'sent' || waStatus === 'queued';
    const mailOk = mailStatus === 'sent';
    if (waOk && mailOk) {
      showToast(`${payload.label} — WhatsApp & Mail send panniten! ✅`, 'success');
    } else if (waStatus === 'failed' || mailStatus === 'failed') {
      showToast(`${payload.label} saved. Sila auto-send fail aachu — 1-click button use pannalam.`, 'warn');
    } else {
      showToast(`${payload.label} saved! Exact time message ready. 📨`, 'success');
    }

    if (!silentPopup && !cloudAutoWaActive && (s.showPopup || waStatus === 'failed' || mailStatus === 'failed')) {
      openMessageModal(logItem);
    }

    renderAll();
    return logItem;
  }

  async function sendWhatsAppCallMeBot(phone, apikey, text, useTeamAdmin) {
    if (hasLocalProxy) {
      try {
        const res = await apiFetch('/api/callmebot', {
          method: 'POST',
          body: JSON.stringify({ phone, apikey, text, useTeamAdmin: Boolean(useTeamAdmin) })
        });
        return { ok: Boolean(res.ok), detail: 'Sent via CallMeBot (Proxy)' };
      } catch (err) {
        return { ok: false, detail: `Proxy error: ${err.message}` };
      }
    }
    try {
      const url = `https://api.callmebot.com/whatsapp.php?phone=${encodeURIComponent(phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(apikey)}`;
      await fetch(url, { mode: 'no-cors' });
      return { ok: true, unverified: true, detail: 'Triggered (Browser direct)' };
    } catch (err) {
      return { ok: false, detail: `Direct error: ${err.message}` };
    }
  }

  async function sendViaAppsScript(payload, useTeamDefaults) {
    const url = (state.settings.scriptUrl || '').trim();
    try {
      if (hasLocalProxy) {
        const res = await apiFetch('/api/webhook', {
          method: 'POST',
          body: JSON.stringify({
            url,
            payload,
            useTeamDefaults: Boolean(useTeamDefaults),
            copyToAdmin: Boolean(state.settings.notifyTeamLead),
            waViaTeamAdmin: Boolean(useTeamDefaults && state.settings.notifyTeamLead && teamMeta.hasTeamWaKey)
          })
        });
        return { ok: Boolean(res.ok) };
      }
      await fetch(url, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload)
      });
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message || 'Apps Script error' };
    }
  }

  async function sendViaEmailJS(subject, message) {
    const s = state.settings;
    try {
      const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: s.emailjsService.trim(),
          template_id: s.emailjsTemplate.trim(),
          user_id: s.emailjsKey.trim(),
          template_params: {
            to_email: s.email.trim(),
            to_name: getUserHeader(),
            subject,
            message,
            time: formatDateTimeFull(new Date())
          }
        })
      });
      if (res.ok) return { ok: true };
      const txt = await res.text().catch(() => '');
      return { ok: false, error: txt || `EmailJS HTTP ${res.status}` };
    } catch (err) {
      return { ok: false, error: err.message || 'EmailJS error' };
    }
  }

  // ===== Attendance Actions =====
  function getQuickNote() {
    const el = document.getElementById('quickNoteInput');
    const val = (el.value || '').trim();
    el.value = '';
    return val;
  }

  async function handlePresent() {
    const today = getTodaySummary();
    if (today.presentEntry && !today.checkoutEntry) {
      showToast('Innikku already Present poditinga! 😊', 'warn');
      return;
    }
    const now = new Date();
    const note = getQuickNote();
    const payload = buildEventMessage('present', { timestamp: now, note });

    const entry = {
      id: uid('att'),
      dateKey: getDateKey(now),
      type: 'present',
      actionLabel: 'Present (Check-In)',
      timestamp: now.toISOString(),
      endTimestamp: null,
      durationMs: 0,
      note,
      subject: payload.subject,
      message: payload.message,
      waStatus: 'pending',
      mailStatus: 'pending'
    };
    state.entries.push(entry);
    saveState(true);
    cloudPushEntry(entry, 'Present (Check-In)', payload.subject, payload.message);

    const log = await dispatchNotification(payload, { meta: { type: 'present', dateKey: entry.dateKey } });
    entry.waStatus = log.waStatus;
    entry.mailStatus = log.mailStatus;
    saveState(true);
    renderAll();
  }

  async function handleBreakToggle() {
    const today = getTodaySummary();
    const now = new Date();
    const note = getQuickNote();

    if (today.activeLunch) {
      showToast('First Lunch mudichitu break edunga!', 'warn');
      return;
    }

    if (today.activeBreak) {
      const brk = state.entries.find((e) => e.id === today.activeBreak.id);
      const durationMs = Math.max(0, now.getTime() - new Date(brk.timestamp).getTime());
      brk.endTimestamp = now.toISOString();
      brk.durationMs = durationMs;
      if (note) brk.note = brk.note ? `${brk.note} | End: ${note}` : note;

      const payload = buildEventMessage('break_end', {
        timestamp: now,
        startTimestamp: brk.timestamp,
        durationMs,
        note
      });
      brk.subject = payload.subject;
      brk.message = payload.message;
      saveState(true);
      cloudPushEntry(brk, 'Break Ended', payload.subject, payload.message);

      const log = await dispatchNotification(payload, { meta: { type: 'break_end', dateKey: brk.dateKey } });
      brk.waStatus = log.waStatus;
      brk.mailStatus = log.mailStatus;
      saveState(true);
      renderAll();
    } else {
      if (today.checkoutEntry) {
        showToast('Work already mudinchu!', 'warn');
        return;
      }
      if (!today.presentEntry) {
        showToast('First "Present Podu" click panna nalla irrukkum — irundhaalum break log panren.', 'warn');
      }
      const matchedSlot = findClosestBreakSlot(now);
      const payload = buildEventMessage('break_start', {
        timestamp: now,
        scheduleLabel: matchedSlot ? `${matchedSlot.name} (${formatHHMMto12(matchedSlot.start)} - ${formatHHMMto12(matchedSlot.end)})` : '',
        note
      });
      const entry = {
        id: uid('brk'),
        dateKey: getDateKey(now),
        type: 'break',
        actionLabel: 'Break',
        timestamp: now.toISOString(),
        endTimestamp: null,
        durationMs: 0,
        note: note || (matchedSlot ? matchedSlot.name : 'Short break'),
        subject: payload.subject,
        message: payload.message,
        waStatus: 'pending',
        mailStatus: 'pending'
      };
      state.entries.push(entry);
      saveState(true);
      cloudPushEntry(entry, 'Break Start', payload.subject, payload.message);

      const log = await dispatchNotification(payload, { meta: { type: 'break_start', dateKey: entry.dateKey } });
      entry.waStatus = log.waStatus;
      entry.mailStatus = log.mailStatus;
      saveState(true);
      renderAll();
    }
  }

  async function handleLunchToggle() {
    const today = getTodaySummary();
    const now = new Date();
    const note = getQuickNote();

    if (today.activeBreak) {
      showToast('First Break mudichitu lunch start pannunga!', 'warn');
      return;
    }

    if (today.activeLunch) {
      const ln = state.entries.find((e) => e.id === today.activeLunch.id);
      const durationMs = Math.max(0, now.getTime() - new Date(ln.timestamp).getTime());
      ln.endTimestamp = now.toISOString();
      ln.durationMs = durationMs;
      if (note) ln.note = ln.note ? `${ln.note} | Return: ${note}` : note;

      const payload = buildEventMessage('lunch_end', {
        timestamp: now,
        startTimestamp: ln.timestamp,
        durationMs,
        note
      });
      ln.subject = payload.subject;
      ln.message = payload.message;
      saveState(true);
      cloudPushEntry(ln, 'Lunch Ended', payload.subject, payload.message);

      const log = await dispatchNotification(payload, { meta: { type: 'lunch_end', dateKey: ln.dateKey } });
      ln.waStatus = log.waStatus;
      ln.mailStatus = log.mailStatus;
      saveState(true);
      renderAll();
    } else {
      if (today.checkoutEntry) {
        showToast('Innikku work already mudinchu.', 'warn');
        return;
      }
      const lunchNote = note || state.lunchSchedule.note || 'Lunch break';
      const payload = buildEventMessage('lunch_start', { timestamp: now, note: lunchNote });
      const entry = {
        id: uid('lch'),
        dateKey: getDateKey(now),
        type: 'lunch',
        actionLabel: 'Lunch',
        timestamp: now.toISOString(),
        endTimestamp: null,
        durationMs: 0,
        note: lunchNote,
        subject: payload.subject,
        message: payload.message,
        waStatus: 'pending',
        mailStatus: 'pending'
      };
      state.entries.push(entry);
      saveState(true);
      cloudPushEntry(entry, 'Lunch Start', payload.subject, payload.message);

      const log = await dispatchNotification(payload, { meta: { type: 'lunch_start', dateKey: entry.dateKey } });
      entry.waStatus = log.waStatus;
      entry.mailStatus = log.mailStatus;
      saveState(true);
      renderAll();
    }
  }

  function getCheckoutDraftPayload() {
    const today = getTodaySummary();
    const now = new Date();
    const activitiesText = (document.getElementById('coActivitiesInput').value || '').trim();
    const tomorrowPlan = (document.getElementById('coTomorrowInput').value || '').trim();
    const quickNote = (document.getElementById('quickNoteInput').value || '').trim();
    return buildEventMessage('checkout', {
      timestamp: now,
      checkInTime: today.presentEntry ? formatTime12(today.presentEntry.timestamp, true) : '--',
      totalBreakMs: today.totalBreakMs,
      totalLunchMs: today.totalLunchMs,
      netWorkMs: today.netWorkMs,
      breakCount: today.breakCount,
      activitiesText,
      tomorrowPlan,
      note: quickNote
    });
  }

  function updateCheckoutPreview() {
    const box = document.getElementById('coPreviewBox');
    if (!box) return;
    box.textContent = getCheckoutDraftPayload().message;
  }

  function openCheckoutModal() {
    const today = getTodaySummary();
    if (!today.presentEntry) {
      showToast('Check-Out panna munnadi "Present Podu" click pannunga!', 'warn');
      return;
    }
    if (today.checkoutEntry) {
      showToast('Innikku Check-Out already poditinga! History-la report copy pannalam.', 'warn');
      return;
    }

    document.getElementById('coInTime').textContent = formatTime12(today.presentEntry.timestamp, false);
    document.getElementById('coBreakTime').textContent = `${formatDurationShort(today.totalBreakMs)} (${today.breakCount}x)`;
    document.getElementById('coLunchTime').textContent = formatDurationShort(today.totalLunchMs);
    document.getElementById('coNetTime').textContent = formatDurationShort(today.netWorkMs);

    const draftKey = `stx_co_draft_${currentUser ? currentUser.id : 'local'}_${getDateKey()}`;
    const savedDraft = localStorage.getItem(draftKey);
    if (savedDraft) {
      try {
        const d = JSON.parse(savedDraft);
        document.getElementById('coActivitiesInput').value = d.activities || '';
        document.getElementById('coTomorrowInput').value = d.tomorrow || '';
      } catch (e) {}
    }

    updateCheckoutPreview();
    document.getElementById('checkoutModal').classList.add('open');
  }

  function closeCheckoutModal() {
    document.getElementById('checkoutModal').classList.remove('open');
  }

  async function confirmCheckoutWithActivities() {
    const today = getTodaySummary();
    if (!today.presentEntry) {
      showToast('Check-Out panna munnadi "Present Podu" click pannunga!', 'warn');
      closeCheckoutModal();
      return;
    }
    if (today.checkoutEntry) {
      showToast('Innikku Check-Out already poditinga!', 'warn');
      closeCheckoutModal();
      return;
    }

    const activitiesText = (document.getElementById('coActivitiesInput').value || '').trim();
    const tomorrowPlan = (document.getElementById('coTomorrowInput').value || '').trim();
    if (!activitiesText) {
      const ok = confirm('Innikku panna work / activity innum podala. Apdiyae Check-Out podanuma?');
      if (!ok) return;
    }

    const now = new Date();
    if (today.activeBreak) {
      const b = state.entries.find((e) => e.id === today.activeBreak.id);
      b.endTimestamp = now.toISOString();
      b.durationMs = Math.max(0, now.getTime() - new Date(b.timestamp).getTime());
      cloudPushEntry(b, 'Break Ended', b.subject || 'Break Ended', b.message || '');
    }
    if (today.activeLunch) {
      const l = state.entries.find((e) => e.id === today.activeLunch.id);
      l.endTimestamp = now.toISOString();
      l.durationMs = Math.max(0, now.getTime() - new Date(l.timestamp).getTime());
      cloudPushEntry(l, 'Lunch Ended', l.subject || 'Lunch Ended', l.message || '');
    }

    const updatedToday = getTodaySummary();
    const note = getQuickNote();
    const lines = activitiesText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const payload = buildEventMessage('checkout', {
      timestamp: now,
      checkInTime: formatTime12(updatedToday.presentEntry.timestamp, true),
      totalBreakMs: updatedToday.totalBreakMs,
      totalLunchMs: updatedToday.totalLunchMs,
      netWorkMs: updatedToday.netWorkMs,
      breakCount: updatedToday.breakCount,
      activities: lines,
      tomorrowPlan,
      note
    });

    const summaryNoteParts = [];
    if (lines.length > 0) summaryNoteParts.push(`Work: ${lines.join(' | ')}`);
    if (tomorrowPlan) summaryNoteParts.push(`Tomorrow: ${tomorrowPlan}`);
    if (note) summaryNoteParts.push(note);
    if (summaryNoteParts.length === 0) summaryNoteParts.push(`Net work: ${formatDurationShort(updatedToday.netWorkMs)}`);

    const entry = {
      id: uid('out'),
      dateKey: getDateKey(now),
      type: 'checkout',
      actionLabel: 'Check-Out',
      timestamp: now.toISOString(),
      endTimestamp: null,
      durationMs: updatedToday.netWorkMs,
      note: summaryNoteParts.join(' • '),
      subject: payload.subject,
      message: payload.message,
      waStatus: 'pending',
      mailStatus: 'pending'
    };
    state.entries.push(entry);
    saveState(true);
    cloudPushEntry(entry, 'Check-Out', payload.subject, payload.message);

    // Clear draft
    const draftKey = `stx_co_draft_${currentUser ? currentUser.id : 'local'}_${getDateKey()}`;
    localStorage.removeItem(draftKey);
    document.getElementById('coActivitiesInput').value = '';
    document.getElementById('coTomorrowInput').value = '';
    closeCheckoutModal();

    const log = await dispatchNotification(payload, { meta: { type: 'checkout', dateKey: entry.dateKey } });
    entry.waStatus = log.waStatus;
    entry.mailStatus = log.mailStatus;
    saveState(true);
    renderAll();
  }

  async function handleCheckout() {
    openCheckoutModal();
  }

  async function handleSendDailySummary() {
    const today = getTodaySummary();
    const payload = buildEventMessage('summary', {
      timestamp: new Date(),
      checkInTime: today.presentEntry ? formatTime12(today.presentEntry.timestamp, true) : null,
      checkOutTime: today.checkoutEntry ? formatTime12(today.checkoutEntry.timestamp, true) : null,
      totalBreakMs: today.totalBreakMs,
      totalLunchMs: today.totalLunchMs,
      netWorkMs: today.netWorkMs,
      breakCount: today.breakCount
    });
    await dispatchNotification(payload, { meta: { type: 'summary', dateKey: today.dateKey } });
  }

  async function handleLeaveSubmit(e) {
    e.preventDefault();
    const leaveType = document.getElementById('leaveType').value;
    const duration = document.getElementById('leaveDuration').value;
    const fromDate = document.getElementById('leaveFrom').value;
    const toDate = document.getElementById('leaveTo').value;
    const reason = document.getElementById('leaveReason').value.trim();

    if (!fromDate || !toDate || toDate < fromDate) {
      showToast('Valid From & To dates select pannunga!', 'error');
      return;
    }

    const now = new Date();
    const payload = buildEventMessage('leave', {
      timestamp: now,
      leaveType,
      duration,
      fromDate,
      toDate,
      reason
    });

    const leave = {
      id: uid('lv'),
      type: leaveType,
      duration,
      fromDate,
      toDate,
      reason,
      submittedAt: now.toISOString(),
      approvalStatus: (currentUser && currentUser.role === 'admin') ? 'approved' : 'pending',
      subject: payload.subject,
      message: payload.message,
      waStatus: 'pending',
      mailStatus: 'pending'
    };

    const histEntry = {
      id: uid('att'),
      dateKey: fromDate,
      type: 'leave',
      actionLabel: leaveType,
      timestamp: now.toISOString(),
      endTimestamp: null,
      durationMs: 0,
      note: `${formatDateShort(fromDate)} → ${formatDateShort(toDate)} | ${duration} | ${reason}`,
      subject: payload.subject,
      message: payload.message,
      waStatus: 'pending',
      mailStatus: 'pending'
    };

    state.leaves.unshift(leave);
    state.entries.push(histEntry);
    saveState(true);
    cloudPushLeave(leave, `Leave: ${leaveType}`, payload.subject, payload.message);
    cloudPushEntry(histEntry, leaveType, payload.subject, payload.message);

    document.getElementById('leaveReason').value = '';
    const log = await dispatchNotification(payload, { meta: { type: 'leave', fromDate, toDate } });
    leave.waStatus = log.waStatus;
    leave.mailStatus = log.mailStatus;
    histEntry.waStatus = log.waStatus;
    histEntry.mailStatus = log.mailStatus;
    saveState();
    renderAll();
  }

  function findClosestBreakSlot(now) {
    const curMin = now.getHours() * 60 + now.getMinutes();
    let best = null;
    let bestDiff = 45;
    for (const b of state.breaks) {
      if (!b.enabled) continue;
      const [h, m] = b.start.split(':').map(Number);
      const diff = Math.abs(curMin - (h * 60 + m));
      if (diff <= bestDiff) {
        bestDiff = diff;
        best = b;
      }
    }
    return best;
  }

  // ===== Reminder Engine =====
  function checkReminders() {
    if (!currentUser) return;
    const now = new Date();
    const todayKey = getDateKey(now);
    const curHHMM = `${pad(now.getHours())}:${pad(now.getMinutes())}`;

    const todayLeaves = state.leaves.filter((lv) => todayKey >= lv.fromDate && todayKey <= lv.toDate && lv.approvalStatus !== 'rejected');
    if (todayLeaves.length > 0) return;

    const shiftTime = state.settings.shiftStartTime;
    if (shiftTime && curHHMM === shiftTime) {
      const key = `${todayKey}|shift_start`;
      if (!state.firedReminders[key] && !getTodaySummary().presentEntry) {
        state.firedReminders[key] = true;
        saveState();
        triggerReminderAlert({
          title: 'Office Time — Present Podunga!',
          scheduledText: formatHHMMto12(shiftTime),
          note: 'Innikku attendance innum podala.',
          autoSend: false
        });
      }
    }

    if (state.lunchSchedule.enabled && curHHMM === state.lunchSchedule.start) {
      const key = `${todayKey}|lunch_start`;
      if (!state.firedReminders[key]) {
        state.firedReminders[key] = true;
        saveState();
        triggerReminderAlert({
          title: 'Lunch Time! 🍱',
          scheduledText: `${formatHHMMto12(state.lunchSchedule.start)} - ${formatHHMMto12(state.lunchSchedule.end)}`,
          note: state.lunchSchedule.note || 'Lunch break time aachu!',
          autoSend: Boolean(state.lunchSchedule.autoSend)
        });
      }
    }

    for (const b of state.breaks) {
      if (!b.enabled) continue;
      if (curHHMM === b.start) {
        const key = `${todayKey}|${b.id}`;
        if (!state.firedReminders[key]) {
          state.firedReminders[key] = true;
          saveState();
          triggerReminderAlert({
            title: `${b.name} ☕`,
            scheduledText: `${formatHHMMto12(b.start)} - ${formatHHMMto12(b.end)}`,
            note: `Scheduled break time (${formatHHMMto12(b.start)} - ${formatHHMMto12(b.end)}).`,
            autoSend: Boolean(b.autoSend)
          });
        }
      }
    }
  }

  function triggerReminderAlert({ title, scheduledText, note, autoSend }) {
    if (state.settings.soundEnabled) playChime();
    showToast(`⏰ ${title} (${scheduledText})`, 'warn', 8000);
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(`${COMPANY_SHORT}: ${title}`, { body: `${scheduledText} — ${note}`, icon: './logo.png' });
      } catch (err) {}
    }
    if (autoSend) {
      const payload = buildEventMessage('reminder', { timestamp: new Date(), title, scheduledText, note });
      dispatchNotification(payload, { silentPopup: true, meta: { type: 'reminder', title } });
    }
  }

  // ===== Admin Team Overview =====
  function buildLocalTeamOverview(dateVal) {
    const members = [];
    const leaves = [];
    const counts = { total: 0, present: 0, breakOrLunch: 0, checkout: 0, leave: 0, absent: 0, pendingLeaves: 0 };

    TEAM_DIRECTORY.forEach((u) => {
      const raw = localStorage.getItem(`${STORAGE_KEY}_${u.id}`);
      const ud = raw ? mergeState(JSON.parse(raw)) : clone(DEFAULT_STATE);
      const dayEntries = (ud.entries || []).filter((e) => e.dateKey === dateVal)
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

      let presentEntry = null;
      let checkoutEntry = null;
      let activeBreak = null;
      let activeLunch = null;
      let totalBreakMs = 0;
      let totalLunchMs = 0;
      let breakCount = 0;

      dayEntries.forEach((e) => {
        if (e.type === 'present' && !presentEntry) presentEntry = e;
        if (e.type === 'checkout') checkoutEntry = e;
        if (e.type === 'break') {
          breakCount++;
          if (e.endTimestamp) {
            totalBreakMs += (e.durationMs || (new Date(e.endTimestamp) - new Date(e.timestamp)));
            if (activeBreak && activeBreak.id === e.id) activeBreak = null;
          } else {
            activeBreak = e;
          }
        }
        if (e.type === 'lunch') {
          if (e.endTimestamp) {
            totalLunchMs += (e.durationMs || (new Date(e.endTimestamp) - new Date(e.timestamp)));
            if (activeLunch && activeLunch.id === e.id) activeLunch = null;
          } else {
            activeLunch = e;
          }
        }
      });

      const now = Date.now();
      if (activeBreak) totalBreakMs += Math.max(0, now - new Date(activeBreak.timestamp).getTime());
      if (activeLunch) totalLunchMs += Math.max(0, now - new Date(activeLunch.timestamp).getTime());
      const grossMs = presentEntry ? Math.max(0, (checkoutEntry ? new Date(checkoutEntry.timestamp).getTime() : now) - new Date(presentEntry.timestamp).getTime()) : 0;
      const netWorkMs = Math.max(0, grossMs - totalBreakMs - totalLunchMs);
      const activeLeave = (ud.leaves || []).find((lv) => dateVal >= lv.fromDate && dateVal <= lv.toDate && lv.approvalStatus !== 'rejected') || null;

      let status = 'absent';
      if (checkoutEntry) status = 'checkout';
      else if (activeLunch) status = 'lunch';
      else if (activeBreak) status = 'break';
      else if (presentEntry) status = 'present';
      else if (activeLeave) status = 'leave';

      counts.total++;
      if (status === 'present') counts.present++;
      else if (status === 'break' || status === 'lunch') counts.breakOrLunch++;
      else if (status === 'checkout') counts.checkout++;
      else if (status === 'leave') counts.leave++;
      else counts.absent++;

      members.push({
        user: { ...u, active: true },
        today: { status, checkInAt: presentEntry ? presentEntry.timestamp : null, checkOutAt: checkoutEntry ? checkoutEntry.timestamp : null, breakCount, totalBreakMs, totalLunchMs, netWorkMs, todayLeave: activeLeave },
        lunchSchedule: ud.lunchSchedule,
        breakCountConfigured: (ud.breaks || []).filter((b) => b.enabled).length
      });

      (ud.leaves || []).forEach((lv) => {
        if ((lv.approvalStatus || 'pending') === 'pending') counts.pendingLeaves++;
        leaves.push({ userId: u.id, userName: u.name, empId: u.empId, department: u.department, avatarUrl: u.avatarUrl, waNumber: u.waNumber, email: u.email, leave: lv });
      });
    });

    return { ok: true, dateKey: dateVal, counts, members, leaves, teamSettings: { teamName: COMPANY_NAME, adminName: 'Sakthi P (CEO)', adminWaNumber: '919500001755', adminEmail: 'sakthi@sangeethatax.com', allowSelfSignup: false } };
  }

  function normalizeDateKey(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    const dt = new Date(s);
    if (!isNaN(dt.getTime())) return getDateKey(dt);
    return s.slice(0, 10);
  }

  function buildTeamOverviewFromRows(dateVal, allEntries, allLeaves) {
    const members = [];
    const leaves = [];
    const counts = { total: 0, present: 0, breakOrLunch: 0, checkout: 0, leave: 0, absent: 0, pendingLeaves: 0 };

    getAllAuthorizedMembers().forEach((u) => {
      const userEntries = (allEntries || []).filter((e) => matchesUserRow(e, u));
      const dayEntries = userEntries.filter((e) => normalizeDateKey(e.dateKey) === dateVal)
        .sort((a, b) => new Date(a.timestamp) - new Date(b.timestamp));

      let presentEntry = null;
      let checkoutEntry = null;
      let activeBreak = null;
      let activeLunch = null;
      let totalBreakMs = 0;
      let totalLunchMs = 0;
      let breakCount = 0;

      dayEntries.forEach((e) => {
        if (e.type === 'present' && !presentEntry) presentEntry = e;
        if (e.type === 'checkout') checkoutEntry = e;
        if (e.type === 'break') {
          breakCount++;
          if (e.endTimestamp) {
            totalBreakMs += (Number(e.durationMs) || (new Date(e.endTimestamp) - new Date(e.timestamp)));
            if (activeBreak && activeBreak.id === e.id) activeBreak = null;
          } else {
            activeBreak = e;
          }
        }
        if (e.type === 'lunch') {
          if (e.endTimestamp) {
            totalLunchMs += (Number(e.durationMs) || (new Date(e.endTimestamp) - new Date(e.timestamp)));
            if (activeLunch && activeLunch.id === e.id) activeLunch = null;
          } else {
            activeLunch = e;
          }
        }
      });

      const now = Date.now();
      if (activeBreak) totalBreakMs += Math.max(0, now - new Date(activeBreak.timestamp).getTime());
      if (activeLunch) totalLunchMs += Math.max(0, now - new Date(activeLunch.timestamp).getTime());
      const grossMs = presentEntry ? Math.max(0, (checkoutEntry ? new Date(checkoutEntry.timestamp).getTime() : now) - new Date(presentEntry.timestamp).getTime()) : 0;
      const netWorkMs = Math.max(0, grossMs - totalBreakMs - totalLunchMs);

      const userLeaves = (allLeaves || []).filter((lv) => matchesUserRow(lv, u));
      const activeLeave = userLeaves.find((lv) => dateVal >= normalizeDateKey(lv.fromDate) && dateVal <= normalizeDateKey(lv.toDate) && lv.approvalStatus !== 'rejected') || null;

      let status = 'absent';
      if (checkoutEntry) status = 'checkout';
      else if (activeLunch) status = 'lunch';
      else if (activeBreak) status = 'break';
      else if (presentEntry) status = 'present';
      else if (activeLeave) status = 'leave';

      counts.total++;
      if (status === 'present') counts.present++;
      else if (status === 'break' || status === 'lunch') counts.breakOrLunch++;
      else if (status === 'checkout') counts.checkout++;
      else if (status === 'leave') counts.leave++;
      else counts.absent++;

      members.push({
        user: { ...u, active: true },
        today: { status, checkInAt: presentEntry ? presentEntry.timestamp : null, checkOutAt: checkoutEntry ? checkoutEntry.timestamp : null, breakCount, totalBreakMs, totalLunchMs, netWorkMs, todayLeave: activeLeave },
        lunchSchedule: { start: '13:00', end: '13:45' },
        breakCountConfigured: 2
      });

      userLeaves.forEach((lv) => {
        const cleanLv = { ...lv, fromDate: normalizeDateKey(lv.fromDate), toDate: normalizeDateKey(lv.toDate) };
        if ((cleanLv.approvalStatus || 'pending') === 'pending') counts.pendingLeaves++;
        leaves.push({ userId: u.id, userName: u.name, empId: u.empId, department: u.department, avatarUrl: u.avatarUrl, waNumber: u.waNumber, email: u.email, leave: cleanLv });
      });
    });

    return { ok: true, dateKey: dateVal, counts, members, leaves, allEntries: allEntries || [], teamSettings: { teamName: COMPANY_NAME, adminName: 'Sakthi P (CEO)', adminWaNumber: '919500001755', adminEmail: 'sakthi@sangeethatax.com', scriptUrl: cloudSyncUrl, allowSelfSignup: false } };
  }

  async function loadTeamOverview() {
    if (!currentUser || currentUser.role !== 'admin') return;
    const dateVal = document.getElementById('teamDateFilter').value || getDateKey();
    const banner = document.getElementById('vercelSyncBanner');
    const bannerText = document.getElementById('vercelSyncText');
    const bannerCtrls = document.getElementById('vercelSyncControls');

    if (!isTeamServer) {
      if (cloudSyncConnected) {
        const cloudData = await cloudFetchOverview(dateVal);
        if (cloudData) {
          if (Array.isArray(cloudData.members) && cloudData.members.length > 0) {
            saveExtraMembers(cloudData.members);
          }
          if (banner) {
            banner.style.display = 'flex';
            banner.style.background = '#e6f8f0';
            banner.style.borderColor = '#059669';
            banner.style.color = '#065f46';
          }
          if (bannerText) bannerText.innerHTML = '✅ <strong>Live Cloud Sync Active!</strong> Ella staff phones-la irundhu podura attendance inga real-time-a sync aagudhu.';
          if (bannerCtrls) bannerCtrls.style.display = 'none';

          const ov = buildTeamOverviewFromRows(dateVal, cloudData.entries || [], cloudData.leaves || []);
          teamOverviewCache = ov;
          renderTeamTab(ov);
          const tbody = document.getElementById('teamActivityBody');
          if (tbody) {
            const memberId = (document.getElementById('admActivityMemberFilter') && document.getElementById('admActivityMemberFilter').value) || '';
            const act = (cloudData.entries || []).filter((e) => !memberId || String(e.userId) === memberId)
              .sort((a, b) => new Date(b.timestamp || 0) - new Date(a.timestamp || 0)).slice(0, 100);
            tbody.innerHTML = act.length === 0
              ? '<tr><td colspan="4" class="empty-state">Cloud Sheet-la innum entries illa.</td></tr>'
              : act.map((a) => `
                <tr>
                  <td><div class="member-cell">${renderAvatarHtml(a.memberName, a.empId, true)}<div><strong>${escapeHtml(a.memberName || 'Member')}</strong><div class="hint">${escapeHtml(a.empId || '')}</div></div></div></td>
                  <td><span class="badge badge-${escapeHtml(a.type)}">${escapeHtml(a.actionLabel || a.type)}</span></td>
                  <td style="font-family:var(--mono);font-size:0.76rem;white-space:nowrap;">${escapeHtml(formatDateTimeFull(a.timestamp))}</td>
                  <td style="font-size:0.78rem;">${escapeHtml(a.note || '-')}</td>
                </tr>`).join('');
          }
          return;
        }
      }

      if (banner) {
        banner.style.display = 'flex';
        banner.style.background = '#fef3c7';
        banner.style.borderColor = '#f59e0b';
        banner.style.color = '#92400e';
      }
      if (bannerCtrls) bannerCtrls.style.display = 'flex';
      const localOv = buildLocalTeamOverview(dateVal);
      teamOverviewCache = localOv;
      renderTeamTab(localOv);
      await loadTeamActivity();
      return;
    }

    if (banner) banner.style.display = 'none';
    try {
      const res = await apiFetch(`/api/team/overview?date=${encodeURIComponent(dateVal)}`);
      teamOverviewCache = res;
      renderTeamTab(res);
      await loadTeamActivity();
    } catch (err) {
      showToast(`Team data load error: ${err.message}`, 'error');
    }
  }

  async function loadTeamActivity() {
    if (!currentUser || currentUser.role !== 'admin') return;
    const memberId = (document.getElementById('admActivityMemberFilter') && document.getElementById('admActivityMemberFilter').value) || '';
    const tbody = document.getElementById('teamActivityBody');
    if (!tbody) return;

    if (!isTeamServer) {
      const activity = [];
      TEAM_DIRECTORY.forEach((u) => {
        if (memberId && u.id !== memberId) return;
        const raw = localStorage.getItem(`${STORAGE_KEY}_${u.id}`);
        const ud = raw ? mergeState(JSON.parse(raw)) : { entries: [] };
        (ud.entries || []).forEach((item) => {
          activity.push({ userName: u.name, empId: u.empId, avatarUrl: u.avatarUrl, entry: item });
        });
      });
      activity.sort((a, b) => new Date(b.entry.timestamp || 0) - new Date(a.entry.timestamp || 0));
      tbody.innerHTML = activity.length === 0
        ? '<tr><td colspan="4" class="empty-state">Indha browser-la innum activity logs illa.</td></tr>'
        : activity.map((a) => `
          <tr>
            <td><div class="member-cell">${renderAvatarHtml(a.userName, a.avatarUrl, true)}<div><strong>${escapeHtml(a.userName)}</strong><div class="hint">${escapeHtml(a.empId)}</div></div></div></td>
            <td><span class="badge badge-${escapeHtml(a.entry.type)}">${escapeHtml(a.entry.actionLabel || a.entry.type)}</span></td>
            <td style="font-family:var(--mono);font-size:0.76rem;white-space:nowrap;">${escapeHtml(formatDateTimeFull(a.entry.timestamp))}</td>
            <td style="font-size:0.78rem;">${escapeHtml(a.entry.note || '-')}</td>
          </tr>`).join('');
      return;
    }

    try {
      const res = await apiFetch(`/api/team/activity?memberId=${encodeURIComponent(memberId)}`);
      const tbody = document.getElementById('teamActivityBody');
      if (!tbody) return;
      const list = res.activity || [];
      tbody.innerHTML = list.length === 0
        ? '<tr><td colspan="4" class="empty-state">Innum activity logs illa.</td></tr>'
        : list.map((a) => `
          <tr>
            <td><div class="member-cell">${renderAvatarHtml(a.userName, a.avatarUrl, true)}<div><strong>${escapeHtml(a.userName)}</strong><div class="hint">${escapeHtml(a.empId)}</div></div></div></td>
            <td><span class="badge badge-${escapeHtml(a.entry.type)}">${escapeHtml(a.entry.actionLabel || a.entry.type)}</span></td>
            <td style="font-family:var(--mono);font-size:0.76rem;white-space:nowrap;">${escapeHtml(formatDateTimeFull(a.entry.timestamp))}</td>
            <td style="font-size:0.78rem;">${escapeHtml(a.entry.note || '-')}</td>
          </tr>`).join('');
    } catch (err) {
      console.warn('Team activity load warning:', err.message);
    }
  }

  function statusLabelTeam(status) {
    const map = {
      present: '<span class="badge badge-present">● Present</span>',
      break: '<span class="badge badge-break">☕ On Break</span>',
      lunch: '<span class="badge badge-lunch">🍱 On Lunch</span>',
      checkout: '<span class="badge badge-checkout">✓ Checked Out</span>',
      leave: '<span class="badge badge-leave">📅 On Leave</span>',
      absent: '<span class="badge badge-muted">○ Not Marked</span>'
    };
    return map[status] || map.absent;
  }

  function renderTeamTab(data) {
    if (!data) return;
    const c = data.counts || {};
    document.getElementById('tmStatTotal').textContent = c.total || 0;
    document.getElementById('tmStatPresent').textContent = c.present || 0;
    document.getElementById('tmStatBreak').textContent = c.breakOrLunch || 0;
    const coStatEl = document.getElementById('tmStatCheckout');
    if (coStatEl) coStatEl.textContent = c.checkout || 0;
    document.getElementById('tmStatLeave').textContent = c.leave || 0;
    document.getElementById('tmStatPending').textContent = c.pendingLeaves || 0;

    // Live status table with Admin Quick Track actions & exact Check-Out time
    const tbody = document.getElementById('teamStatusBody');
    const membersList = data.members || [];
    tbody.innerHTML = membersList.map((m) => {
      const u = m.user;
      const t = m.today;
      const checkInTxt = t.checkInAt ? formatTime12(t.checkInAt, false) : '--';
      const checkOutTxt = t.checkOutAt ? formatTime12(t.checkOutAt, false) : '--';
      const brkTxt = `${formatDurationShort(t.totalBreakMs)} / ${formatDurationShort(t.totalLunchMs)}`;
      const netTxt = t.checkInAt ? formatDurationShort(t.netWorkMs) : '--';
      const pingText = `🏢 *${teamMeta.teamName || COMPANY_NAME}*\nHi ${u.name}, attendance update pannunga (${formatDateShort(data.dateKey)}).`;

      let quickBtns = '';
      if (t.status === 'absent' || t.status === 'leave') {
        quickBtns += `<button class="btn btn-xs btn-present" type="button" data-adm-att="present" data-mem-id="${escapeHtml(u.id)}">Present</button>`;
      }
      if (t.status === 'present') {
        quickBtns += `<button class="btn btn-xs btn-break" type="button" data-adm-att="break_start" data-mem-id="${escapeHtml(u.id)}">Break</button>`;
        quickBtns += `<button class="btn btn-xs btn-lunch" type="button" data-adm-att="lunch_start" data-mem-id="${escapeHtml(u.id)}">Lunch</button>`;
        quickBtns += `<button class="btn btn-xs btn-checkout" type="button" data-adm-att="checkout" data-mem-id="${escapeHtml(u.id)}">Out</button>`;
      }
      if (t.status === 'break') {
        quickBtns += `<button class="btn btn-xs btn-break" type="button" data-adm-att="break_end" data-mem-id="${escapeHtml(u.id)}">End Break</button>`;
      }
      if (t.status === 'lunch') {
        quickBtns += `<button class="btn btn-xs btn-lunch" type="button" data-adm-att="lunch_end" data-mem-id="${escapeHtml(u.id)}">End Lunch</button>`;
      }
      if (t.status === 'checkout') {
        quickBtns = `<span class="badge badge-checkout" style="font-family:var(--mono);">Out: ${escapeHtml(checkOutTxt)}</span>`;
      }

      const wm = u.workMode === 'Work From Home'
        ? '<span class="badge badge-wfh">🏠 WFH</span>'
        : '<span class="badge badge-wfo">🏢 WFO</span>';
      return `
        <tr>
          <td>
            <div class="member-cell">
              ${renderAvatarHtml(u.name, u.avatarUrl, false)}
              <div>
                <strong>${escapeHtml(u.name)}</strong> ${wm}
                <div class="hint">${escapeHtml(u.empId || '')}${u.department ? ' • ' + escapeHtml(u.department) : ''}${u.waNumber ? ' • 📞 ' + escapeHtml(u.waNumber.slice(-10)) : ''}${u.active === false ? ' • <span style="color:var(--danger);">Disabled</span>' : ''}</div>
              </div>
            </div>
          </td>
          <td>${statusLabelTeam(t.status)}${t.checkOutAt ? `<div class="hint" style="color:var(--checkout);font-family:var(--mono);font-weight:700;">Out: ${escapeHtml(checkOutTxt)}</div>` : ''}${t.todayLeave ? `<div class="hint">${escapeHtml(t.todayLeave.type)}</div>` : ''}</td>
          <td style="font-family:var(--mono);font-size:0.78rem;white-space:nowrap;">
            <div style="color:var(--present);font-weight:700;">In: ${escapeHtml(checkInTxt)}</div>
            <div style="color:${t.checkOutAt ? 'var(--checkout)' : 'var(--text-muted)'};font-weight:700;">Out: ${escapeHtml(checkOutTxt)}</div>
            <div class="hint">Net: ${escapeHtml(netTxt)}</div>
          </td>
          <td style="font-size:0.78rem;">${escapeHtml(brkTxt)}</td>
          <td><div class="admin-quick-btns">${quickBtns}</div></td>
          <td>
            <div class="inline-actions">
              <a class="btn btn-xs btn-whatsapp" target="_blank" rel="noopener" href="${escapeHtml(buildWaLink(pingText, u.waNumber))}">WA</a>
              <a class="btn btn-xs btn-mail" href="${escapeHtml(buildMailLink(`${COMPANY_SHORT} Attendance Reminder`, pingText, u.email))}">Mail</a>
            </div>
          </td>
        </tr>`;
    }).join('') || '<tr><td colspan="6" class="empty-state">No team members yet.</td></tr>';

    // Populate Admin Leave dropdown & Activity member filter
    const admLvSel = document.getElementById('admLvMember');
    const actFilterSel = document.getElementById('admActivityMemberFilter');
    const prevFilterVal = actFilterSel.value;
    admLvSel.innerHTML = membersList.map((m) => `<option value="${escapeHtml(m.user.id)}">${escapeHtml(m.user.name)} (${escapeHtml(m.user.empId || m.user.email)})</option>`).join('');
    actFilterSel.innerHTML = '<option value="">All Members</option>' +
      membersList.map((m) => `<option value="${escapeHtml(m.user.id)}">${escapeHtml(m.user.name)}</option>`).join('');
    actFilterSel.value = prevFilterVal;

    // Leave approvals table
    const lvBody = document.getElementById('teamLeavesBody');
    const leaves = data.leaves || [];
    lvBody.innerHTML = leaves.length === 0
      ? '<tr><td colspan="5" class="empty-state">Leave requests innum illa.</td></tr>'
      : leaves.map((item) => {
          const lv = item.leave;
          const st = lv.approvalStatus || 'pending';
          const badge = st === 'approved'
            ? '<span class="badge badge-ok">Approved</span>'
            : st === 'rejected'
              ? '<span class="badge badge-fail">Rejected</span>'
              : '<span class="badge badge-warn">Pending</span>';
          return `
            <tr>
              <td><div class="member-cell">${renderAvatarHtml(item.userName, item.avatarUrl, true)}<div><strong>${escapeHtml(item.userName)}</strong><div class="hint">${escapeHtml(item.empId)}</div></div></div></td>
              <td>
                <span class="badge badge-leave">${escapeHtml(lv.type)}</span>
                <div style="font-family:var(--mono);font-size:0.78rem;margin-top:3px;">${escapeHtml(formatDateShort(lv.fromDate))} → ${escapeHtml(formatDateShort(lv.toDate))}</div>
              </td>
              <td>${escapeHtml(lv.reason || '-')}</td>
              <td>${badge}${lv.approvalNote ? `<div class="hint">${escapeHtml(lv.approvalNote)}</div>` : ''}</td>
              <td>
                <div class="inline-actions">
                  ${st !== 'approved' ? `<button class="btn btn-sm btn-present" type="button" data-leave-decision="approved" data-lv-user="${escapeHtml(item.userId)}" data-lv-id="${escapeHtml(lv.id)}">Approve</button>` : ''}
                  ${st !== 'rejected' ? `<button class="btn btn-sm btn-danger" type="button" data-leave-decision="rejected" data-lv-user="${escapeHtml(item.userId)}" data-lv-id="${escapeHtml(lv.id)}">Reject</button>` : ''}
                </div>
              </td>
            </tr>`;
        }).join('');

    // Manage members table
    const memBody = document.getElementById('teamMembersBody');
    memBody.innerHTML = (data.members || []).map((m) => {
      const u = m.user;
      const isSelf = currentUser && u.id === currentUser.id;
      const wm = u.workMode === 'Work From Home'
        ? '<span class="badge badge-wfh">🏠 WFH</span>'
        : '<span class="badge badge-wfo">🏢 WFO</span>';
      return `
        <tr>
          <td><div class="member-cell">${renderAvatarHtml(u.name, u.avatarUrl, false)}<div><strong>${escapeHtml(u.name)}</strong> ${wm}<div class="hint">${escapeHtml(u.empId || '')}${u.department ? ' • ' + escapeHtml(u.department) : ''}${u.waNumber ? ' • ' + escapeHtml(u.waNumber.slice(-10)) : ''}</div></div></div></td>
          <td style="font-size:0.82rem;">${escapeHtml(u.email)}</td>
          <td><span class="badge ${u.role === 'admin' ? 'badge-checkout' : 'badge-muted'}">${u.role === 'admin' ? 'Admin' : 'Member'}</span></td>
          <td><span class="badge ${u.active !== false ? 'badge-ok' : 'badge-fail'}">${u.active !== false ? 'Active' : 'Disabled'}</span></td>
          <td>
            <div class="inline-actions">
              <button class="btn btn-sm btn-outline" type="button" data-reset-pwd="${escapeHtml(u.id)}" data-mem-name="${escapeHtml(u.name)}">Reset Pwd</button>
              ${!isSelf ? `<button class="btn btn-sm btn-outline" type="button" data-toggle-active="${escapeHtml(u.id)}" data-next-active="${u.active !== false ? 'false' : 'true'}">${u.active !== false ? 'Disable' : 'Enable'}</button>` : ''}
              ${!isSelf ? `<button class="btn btn-sm btn-danger" type="button" data-delete-member="${escapeHtml(u.id)}" data-mem-name="${escapeHtml(u.name)}">Delete</button>` : ''}
            </div>
          </td>
        </tr>`;
    }).join('');

    // Fill Team Settings form
    const ts = data.teamSettings || {};
    document.getElementById('tsTeamName').value = ts.teamName || '';
    document.getElementById('tsAdminName').value = ts.adminName || '';
    document.getElementById('tsAdminWa').value = ts.adminWaNumber || '';
    document.getElementById('tsAdminEmail').value = ts.adminEmail || '';
    document.getElementById('tsDefaultShift').value = ts.defaultShiftStart || '09:30';
    document.getElementById('tsDefaultLunchStart').value = ts.defaultLunchStart || '13:00';
    document.getElementById('tsScriptUrl').value = ts.scriptUrl || '';
    const recips = Array.isArray(ts.waRecipients) && ts.waRecipients.length > 0
      ? ts.waRecipients
      : [
          { name: 'Sakthi P (CEO)', phone: ts.adminWaNumber || '919500001755', callmebotKey: ts.callmebotKey || '' },
          { name: 'Sowmya Shree S', phone: '919360190776', callmebotKey: '' }
        ];
    const r1 = recips[0] || { phone: '919500001755', callmebotKey: '' };
    const r2 = recips[1] || { phone: '919360190776', callmebotKey: '' };
    document.getElementById('tsWaNum1').value = r1.phone || '919500001755';
    document.getElementById('tsWaKey1').value = r1.callmebotKey || '';
    document.getElementById('tsWaNum2').value = r2.phone || '919360190776';
    document.getElementById('tsWaKey2').value = r2.callmebotKey || '';
    document.getElementById('tsAllowSignup').checked = ts.allowSelfSignup !== false;
  }

  // ===== Render Personal Tabs =====
  function renderAll() {
    if (!currentUser) return;
    renderChannelStatus();
    renderDashboard();
    renderScheduleTab();
    renderLeaveTab();
    renderHistoryTab();
    updateNotifHint();
  }

  function renderTheme() {
    document.documentElement.setAttribute('data-theme', state.theme === 'dark' ? 'dark' : 'light');
    const isDark = state.theme === 'dark';
    document.getElementById('themeIcon').textContent = isDark ? '☀️' : '🌙';
    document.getElementById('themeLabel').textContent = isDark ? 'Light Mode' : 'Dark Mode';
    document.getElementById('mobileThemeBtn').textContent = isDark ? '☀️' : '🌙';
  }

  function renderChannelStatus() {
    const s = state.settings;
    const waEl = document.getElementById('sidebarWaStatus');
    const mailEl = document.getElementById('sidebarMailStatus');

    if (s.waMode === 'callmebot' && s.callmebotKey && cleanPhone(s.waNumber)) {
      waEl.innerHTML = '<span class="dot dot-green"></span> Auto';
    } else if (s.waMode === 'apps_script' && s.scriptUrl && s.callmebotKey && cleanPhone(s.waNumber)) {
      waEl.innerHTML = '<span class="dot dot-green"></span> Script';
    } else if (s.notifyTeamLead && teamMeta.hasTeamWaKey) {
      waEl.innerHTML = '<span class="dot dot-green"></span> Team';
    } else {
      waEl.innerHTML = '<span class="dot dot-amber"></span> 1-Click';
    }

    if (s.mailMode === 'apps_script' && s.scriptUrl && s.email) {
      mailEl.innerHTML = '<span class="dot dot-green"></span> Gmail';
    } else if (s.mailMode === 'emailjs' && s.emailjsService && s.emailjsTemplate && s.emailjsKey && s.email) {
      mailEl.innerHTML = '<span class="dot dot-green"></span> EmailJS';
    } else if (s.notifyTeamLead && teamMeta.hasTeamScript) {
      mailEl.innerHTML = '<span class="dot dot-green"></span> Team';
    } else {
      mailEl.innerHTML = '<span class="dot dot-amber"></span> 1-Click';
    }

    const name = (s.name || (currentUser && currentUser.name) || '').trim();
    const hour = new Date().getHours();
    const greetWord = hour < 12 ? 'Kaalai Vanakkam' : hour < 17 ? 'Madhiya Vanakkam' : 'Maalai Vanakkam';
    document.getElementById('greetingTitle').textContent = name ? `${greetWord}, ${name}! 👋` : `${greetWord}! 👋`;

    const showSetup = !cleanPhone(s.waNumber) && !s.email;
    document.getElementById('setupBanner').style.display = showSetup ? 'flex' : 'none';
  }

  function renderTimersOnly() {
    if (!currentUser) return;
    const now = new Date();
    document.getElementById('liveClock').textContent = formatTime12(now, true);
    document.getElementById('liveDate').textContent = formatDatePretty(now);

    const today = getTodaySummary();
    document.getElementById('timerWork').textContent = formatDuration(today.netWorkMs);
    document.getElementById('timerBreak').textContent = formatDuration(today.totalBreakMs);
    document.getElementById('timerLunch').textContent = formatDuration(today.totalLunchMs);
  }

  function renderDashboard() {
    const today = getTodaySummary();
    const lvBanner = document.getElementById('todayLeaveBanner');
    if (today.todayLeaves.length > 0) {
      const lv = today.todayLeaves[0];
      lvBanner.style.display = 'flex';
      lvBanner.innerHTML = `<span>💜 Innikku ungaluku <strong>${escapeHtml(lv.type)}</strong> (${escapeHtml(lv.duration)}) schedule pannirukku — ${escapeHtml(lv.reason)}</span>
        <button class="btn btn-sm btn-leave" type="button" data-go-tab="leave">View</button>`;
    } else {
      lvBanner.style.display = 'none';
    }

    const heroDot = document.getElementById('heroDot');
    const heroBadge = document.getElementById('heroBadgeText');
    const heroTitle = document.getElementById('heroStatusTitle');
    const heroSub = document.getElementById('heroStatusSub');

    if (today.checkoutEntry) {
      heroDot.className = 'dot dot-green';
      heroBadge.textContent = 'DAY COMPLETED';
      heroTitle.textContent = 'Innikku Work Mudinchu! 🎉';
      heroSub.textContent = `Check-In ${formatTime12(today.presentEntry.timestamp, false)} → Check-Out ${formatTime12(today.checkoutEntry.timestamp, false)} | Net Work: ${formatDurationShort(today.netWorkMs)}`;
    } else if (today.activeLunch) {
      heroDot.className = 'dot dot-amber';
      heroBadge.textContent = 'ON LUNCH';
      heroTitle.textContent = 'Lunch-la Irrukkinga 🍱';
      heroSub.textContent = `Lunch started at ${formatTime12(today.activeLunch.timestamp, true)}.`;
    } else if (today.activeBreak) {
      heroDot.className = 'dot dot-amber';
      heroBadge.textContent = 'ON BREAK';
      heroTitle.textContent = 'Break-la Irrukkinga ☕';
      heroSub.textContent = `Break started at ${formatTime12(today.activeBreak.timestamp, true)}.`;
    } else if (today.presentEntry) {
      heroDot.className = 'dot dot-green';
      heroBadge.textContent = 'PRESENT — ACTIVE';
      heroTitle.textContent = 'Work Nadandhuttu Irrukku 💪';
      heroSub.textContent = `Present marked at ${formatTime12(today.presentEntry.timestamp, true)}.`;
    } else if (today.todayLeaves.length > 0) {
      heroDot.className = 'dot dot-gray';
      heroBadge.textContent = 'LEAVE DAY';
      heroTitle.textContent = 'Innikku Leave Schedule 📅';
      heroSub.textContent = 'Work panna vendi vandha "Present Podu" click pannalam.';
    } else {
      heroDot.className = 'dot dot-gray';
      heroBadge.textContent = 'NOT MARKED';
      heroTitle.textContent = 'Innum Present Podala';
      heroSub.textContent = 'Work start panna keezha "Present Podu" button click pannunga.';
    }

    const btnPresent = document.getElementById('btnPresent');
    const btnBreak = document.getElementById('btnBreakToggle');
    const btnLunch = document.getElementById('btnLunchToggle');
    const btnOut = document.getElementById('btnCheckout');

    document.getElementById('cardPresentTime').textContent = today.presentEntry ? formatTime12(today.presentEntry.timestamp, true) : '--:-- --';
    btnPresent.disabled = Boolean(today.presentEntry && !today.checkoutEntry);
    btnPresent.textContent = today.presentEntry ? '✓ Present Marked' : 'Present Podu';

    document.getElementById('cardBreakTime').textContent = today.activeBreak
      ? `Started ${formatTime12(today.activeBreak.timestamp, false)}`
      : `${today.breakCount} break${today.breakCount === 1 ? '' : 's'} (${formatDurationShort(today.totalBreakMs)})`;
    btnBreak.disabled = Boolean(today.checkoutEntry || today.activeLunch);
    btnBreak.textContent = today.activeBreak ? '⏹ Break Mudinchu' : 'Break Start';

    document.getElementById('cardLunchMeta').textContent = `Schedule: ${formatHHMMto12(state.lunchSchedule.start)}`;
    document.getElementById('cardLunchTime').textContent = today.activeLunch
      ? `Started ${formatTime12(today.activeLunch.timestamp, false)}`
      : today.lunchCount > 0 ? `${formatDurationShort(today.totalLunchMs)}` : '--:-- --';
    btnLunch.disabled = Boolean(today.checkoutEntry || today.activeBreak);
    btnLunch.textContent = today.activeLunch ? '⏹ Lunch Mudinchu' : 'Lunch Start';

    document.getElementById('cardCheckoutTime').textContent = today.checkoutEntry ? formatTime12(today.checkoutEntry.timestamp, true) : '--:-- --';
    btnOut.disabled = Boolean(!today.presentEntry || today.checkoutEntry);
    btnOut.textContent = today.checkoutEntry ? '✓ Checked Out' : 'Check-Out Podu';

    const tl = document.getElementById('todayTimeline');
    if (today.todayEntries.length === 0) {
      tl.innerHTML = '<div class="empty-state">Innikku innum entry illa. Mela "Present Podu" click pannunga!</div>';
    } else {
      const colorMap = { present: 'var(--present)', break: 'var(--break)', lunch: 'var(--lunch)', checkout: 'var(--checkout)', leave: 'var(--leave)' };
      tl.innerHTML = today.todayEntries.slice().reverse().map((e) => {
        const durTxt = e.endTimestamp ? ` • Duration: ${formatDurationShort(e.durationMs)}` : (e.type === 'break' || e.type === 'lunch' ? ' • Ongoing...' : '');
        const endTxt = e.endTimestamp ? ` → ${formatTime12(e.endTimestamp, true)}` : '';
        return `
          <div class="timeline-item">
            <div class="tl-dot-wrap"><span class="tl-dot" style="background:${colorMap[e.type] || 'var(--primary)'};"></span></div>
            <div class="tl-body">
              <div class="tl-top">
                <span class="tl-title">${escapeHtml(e.actionLabel)}</span>
                <span class="tl-time">${escapeHtml(formatTime12(e.timestamp, true) + endTxt)}</span>
              </div>
              <div class="tl-note">${escapeHtml((e.note || 'No note') + durTxt)}</div>
              <div class="tl-actions">
                ${statusBadge('WA', e.waStatus)} ${statusBadge('Mail', e.mailStatus)}
                <button class="btn btn-sm btn-ghost" type="button" data-preview-entry="${escapeHtml(e.id)}">Resend</button>
              </div>
            </div>
          </div>`;
      }).join('');
    }

    const schedList = document.getElementById('dashboardScheduleList');
    const items = [];
    if (state.settings.shiftStartTime) items.push({ name: '🟢 Office Shift Start', time: formatHHMMto12(state.settings.shiftStartTime), sub: 'Daily Check-In Reminder' });
    for (const b of state.breaks) {
      if (b.enabled) items.push({ name: `☕ ${b.name}`, time: `${formatHHMMto12(b.start)} - ${formatHHMMto12(b.end)}`, sub: b.autoSend ? 'Auto WA & Mail ON' : 'Reminder only' });
    }
    if (state.lunchSchedule.enabled) {
      items.push({ name: '🍱 Lunch Break', time: `${formatHHMMto12(state.lunchSchedule.start)} - ${formatHHMMto12(state.lunchSchedule.end)}`, sub: state.lunchSchedule.autoSend ? 'Auto WA & Mail ON' : 'Reminder only' });
    }
    items.sort((a, b) => a.time.localeCompare(b.time));
    schedList.innerHTML = items.length === 0
      ? '<div class="empty-state">No active schedules.</div>'
      : items.map((it) => `
        <div class="schedule-item" style="margin-bottom:8px;padding:10px 12px;">
          <div class="schedule-info">
            <div class="schedule-name" style="font-size:0.86rem;">${escapeHtml(it.name)}</div>
            <div class="hint">${escapeHtml(it.sub)}</div>
          </div>
          <span class="schedule-time">${escapeHtml(it.time)}</span>
        </div>`).join('');

    const lastBox = document.getElementById('lastMessageCard');
    if (state.messageLogs.length === 0) {
      lastBox.innerHTML = '<div class="empty-state">Innum message send pannala.</div>';
    } else {
      const m = state.messageLogs[0];
      lastBox.innerHTML = `
        <div class="msg-log-head">
          <strong style="font-size:0.88rem;">${escapeHtml(m.eventLabel)}</strong>
          <span class="tl-time">${escapeHtml(formatDateTimeFull(m.timestamp))}</span>
        </div>
        <div class="msg-preview-box">${escapeHtml(m.message)}</div>
        <div class="inline-actions">
          <a class="btn btn-sm btn-whatsapp" target="_blank" rel="noopener" href="${escapeHtml(buildWaLink(m.message))}">WhatsApp</a>
          <a class="btn btn-sm btn-mail" href="${escapeHtml(buildMailLink(m.subject, m.message))}">Mail</a>
          <button class="btn btn-sm btn-outline" type="button" data-copy-msg="${escapeHtml(m.id)}">Copy</button>
        </div>`;
    }
    renderTimersOnly();
  }

  function renderScheduleTab() {
    document.getElementById('lunchStartTime').value = state.lunchSchedule.start;
    document.getElementById('lunchEndTime').value = state.lunchSchedule.end;
    document.getElementById('lunchDefaultNote').value = state.lunchSchedule.note || '';
    document.getElementById('lunchEnabled').checked = Boolean(state.lunchSchedule.enabled);
    document.getElementById('lunchAutoSend').checked = Boolean(state.lunchSchedule.autoSend);
    document.getElementById('settingSound').checked = Boolean(state.settings.soundEnabled);
    document.getElementById('shiftStartTime').value = state.settings.shiftStartTime || '';

    const list = document.getElementById('breakScheduleList');
    list.innerHTML = state.breaks.length === 0
      ? '<div class="empty-state">Break schedule innum add pannala.</div>'
      : state.breaks.map((b) => `
        <div class="schedule-item">
          <div class="schedule-info">
            <div class="schedule-name">${escapeHtml(b.name)} ${b.autoSend ? '<span class="badge badge-ok">Auto WA+Mail</span>' : '<span class="badge badge-muted">Reminder</span>'}</div>
            <div class="schedule-time">${escapeHtml(formatHHMMto12(b.start))} → ${escapeHtml(formatHHMMto12(b.end))}</div>
          </div>
          <div class="schedule-controls">
            <label class="toggle"><input type="checkbox" data-toggle-break="${escapeHtml(b.id)}" ${b.enabled ? 'checked' : ''} /><span class="slider"></span></label>
            <button class="btn btn-sm btn-outline" type="button" data-trigger-break="${escapeHtml(b.id)}">Send Now</button>
            <button class="btn btn-sm btn-danger" type="button" data-delete-break="${escapeHtml(b.id)}">Delete</button>
          </div>
        </div>`).join('');
  }

  function renderLeaveTab() {
    const todayKey = getDateKey();
    const upcoming = state.leaves.filter((l) => l.toDate >= todayKey).length;
    document.getElementById('statTotalLeaves').textContent = state.leaves.length;
    document.getElementById('statUpcomingLeaves').textContent = upcoming;

    const tbody = document.getElementById('leaveTableBody');
    if (state.leaves.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="empty-state">Innum leave schedule pannala.</td></tr>';
      return;
    }
    tbody.innerHTML = state.leaves.map((lv) => {
      const isActive = todayKey >= lv.fromDate && todayKey <= lv.toDate && lv.approvalStatus !== 'rejected';
      const st = lv.approvalStatus || 'pending';
      const stBadge = st === 'approved'
        ? '<span class="badge badge-ok">Approved</span>'
        : st === 'rejected'
          ? '<span class="badge badge-fail">Rejected</span>'
          : '<span class="badge badge-warn">Pending</span>';
      return `
        <tr>
          <td>
            <span class="badge badge-leave">${escapeHtml(lv.type)}</span>
            ${isActive ? ' <span class="badge badge-ok">Today</span>' : ''}
            <div class="hint" style="margin-top:3px;">${escapeHtml(lv.duration)}</div>
          </td>
          <td style="font-family:var(--mono);font-size:0.8rem;white-space:nowrap;">${escapeHtml(formatDateShort(lv.fromDate))}<br/>→ ${escapeHtml(formatDateShort(lv.toDate))}</td>
          <td>${escapeHtml(lv.reason)}</td>
          <td>${stBadge}${lv.approvalNote ? `<div class="hint">${escapeHtml(lv.approvalNote)}</div>` : `<div class="hint">${escapeHtml(formatDateTimeFull(lv.submittedAt))}</div>`}</td>
          <td>
            <div class="inline-actions">
              <a class="btn btn-sm btn-whatsapp" target="_blank" rel="noopener" href="${escapeHtml(buildWaLink(lv.message))}">WA</a>
              <a class="btn btn-sm btn-mail" href="${escapeHtml(buildMailLink(lv.subject, lv.message))}">Mail</a>
              <button class="btn btn-sm btn-danger" type="button" data-delete-leave="${escapeHtml(lv.id)}">Del</button>
            </div>
          </td>
        </tr>`;
    }).join('');
  }

  function renderHistoryTab() {
    const presentDays = new Set(state.entries.filter((e) => e.type === 'present').map((e) => e.dateKey)).size;
    const totalBreaks = state.entries.filter((e) => e.type === 'break').length;
    document.getElementById('statPresentDays').textContent = presentDays;
    document.getElementById('statTotalBreaks').textContent = totalBreaks;
    document.getElementById('statTotalEntries').textContent = state.entries.length;
    document.getElementById('statTotalMsgs').textContent = state.messageLogs.length;

    const filtered = state.entries
      .filter((e) => activeFilter === 'all' || e.type === activeFilter)
      .slice()
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

    const tbody = document.getElementById('historyTableBody');
    tbody.innerHTML = filtered.length === 0
      ? '<tr><td colspan="5" class="empty-state">Indha filter-la entries illa.</td></tr>'
      : filtered.map((e) => {
          const dur = e.endTimestamp ? `<div class="hint">End: ${escapeHtml(formatTime12(e.endTimestamp, true))} (${escapeHtml(formatDurationShort(e.durationMs))})</div>` : '';
          return `
            <tr>
              <td><span class="badge badge-${escapeHtml(e.type)}">${escapeHtml(e.actionLabel)}</span></td>
              <td style="font-family:var(--mono);font-size:0.8rem;white-space:nowrap;">${escapeHtml(formatDateTimeFull(e.timestamp))}${dur}</td>
              <td>${escapeHtml(e.note || '-')}</td>
              <td><div class="inline-actions">${statusBadge('WA', e.waStatus)} ${statusBadge('Mail', e.mailStatus)}</div></td>
              <td><button class="btn btn-sm btn-outline" type="button" data-preview-entry="${escapeHtml(e.id)}">Preview / Send</button></td>
            </tr>`;
        }).join('');

    const logList = document.getElementById('messageLogList');
    logList.innerHTML = state.messageLogs.length === 0
      ? '<div class="empty-state">Message log innum empty-a irrukku.</div>'
      : state.messageLogs.slice(0, 30).map((m) => `
        <div class="msg-log-item">
          <div class="msg-log-head">
            <div><strong style="font-size:0.9rem;">${escapeHtml(m.eventLabel)}</strong><span class="tl-time" style="margin-left:8px;">${escapeHtml(formatDateTimeFull(m.timestamp))}</span></div>
            <div class="inline-actions">${statusBadge('WA', m.waStatus)} ${statusBadge('Mail', m.mailStatus)}</div>
          </div>
          <div class="msg-preview-box">${escapeHtml(m.message)}</div>
          <div class="inline-actions">
            <a class="btn btn-sm btn-whatsapp" target="_blank" rel="noopener" href="${escapeHtml(buildWaLink(m.message))}">WhatsApp</a>
            <a class="btn btn-sm btn-mail" href="${escapeHtml(buildMailLink(m.subject, m.message))}">Mail</a>
            <button class="btn btn-sm btn-outline" type="button" data-copy-msg="${escapeHtml(m.id)}">Copy</button>
          </div>
        </div>`).join('');
  }

  function populateSettingsForm() {
    const s = state.settings;
    document.getElementById('cfgName').value = s.name || '';
    document.getElementById('cfgRole').value = s.role || '';
    document.getElementById('cfgWaNumber').value = s.waNumber || '';
    document.getElementById('cfgEmail').value = s.email || '';
    document.getElementById('cfgWaMode').value = s.waMode || '1click';
    document.getElementById('cfgCallmebotKey').value = s.callmebotKey || '';
    document.getElementById('cfgMailMode').value = s.mailMode || '1click';
    document.getElementById('cfgScriptUrl').value = s.scriptUrl || '';
    document.getElementById('cfgEmailjsService').value = s.emailjsService || '';
    document.getElementById('cfgEmailjsTemplate').value = s.emailjsTemplate || '';
    document.getElementById('cfgEmailjsKey').value = s.emailjsKey || '';
    document.getElementById('cfgShowPopup').checked = Boolean(s.showPopup);
    document.getElementById('cfgAutoOpenWa').checked = Boolean(s.autoOpenWa);
    document.getElementById('cfgNotifyTeamLead').checked = s.notifyTeamLead !== false;
  }

  function statusBadge(prefix, status) {
    if (status === 'sent') return `<span class="badge badge-ok">${prefix}: Sent</span>`;
    if (status === 'queued') return `<span class="badge badge-warn">${prefix}: Triggered</span>`;
    if (status === 'failed') return `<span class="badge badge-fail">${prefix}: Failed</span>`;
    if (status === '1-click') return `<span class="badge badge-mail">${prefix}: 1-Click</span>`;
    return `<span class="badge badge-muted">${prefix}: —</span>`;
  }

  function updateNotifHint() {
    const hint = document.getElementById('notifPermissionHint');
    if (!('Notification' in window)) {
      hint.textContent = 'Browser notifications support illa.';
      return;
    }
    const perm = Notification.permission;
    hint.textContent = perm === 'granted'
      ? 'Status: Allowed ✅ (Reminders pop up aagum)'
      : perm === 'denied'
        ? 'Status: Blocked ❌ (Browser settings-la allow pannunga)'
        : 'Status: Not enabled yet';
  }

  // ===== Modal & Toasts =====
  function openMessageModal(item) {
    currentModalMsg = item;
    document.getElementById('modalTitle').textContent = `📨 ${item.eventLabel || 'Message Ready'}`;
    document.getElementById('modalMsgBody').textContent = item.message || '';
    document.getElementById('modalWaLink').href = buildWaLink(item.message || '', item.targetWa);
    document.getElementById('modalMailLink').href = buildMailLink(item.subject || 'Attendance Update', item.message || '', item.targetEmail);

    const row = document.getElementById('modalStatusRow');
    row.innerHTML = `${statusBadge('WhatsApp', item.waStatus || '1-click')} ${statusBadge('Email', item.mailStatus || '1-click')}` +
      (item.waDetail ? `<span class="hint">WA: ${escapeHtml(item.waDetail)}</span>` : '') +
      (item.mailDetail ? `<span class="hint">Mail: ${escapeHtml(item.mailDetail)}</span>` : '');

    document.getElementById('messageModal').classList.add('open');
  }

  function closeMessageModal() {
    document.getElementById('messageModal').classList.remove('open');
  }

  function showToast(text, kind = '', duration = 4200) {
    const box = document.getElementById('toastContainer');
    const el = document.createElement('div');
    el.className = `toast ${kind ? `toast-${kind}` : ''}`;
    el.innerHTML = `<span>${escapeHtml(text)}</span><button type="button" style="border:none;background:transparent;color:inherit;cursor:pointer;font-weight:800;">✕</button>`;
    el.querySelector('button').addEventListener('click', () => el.remove());
    box.appendChild(el);
    setTimeout(() => el.remove(), duration);
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      showToast('Message copy panniten! 📋', 'success');
    } catch (err) {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast('Message copy panniten! 📋', 'success');
    }
  }

  // ===== CSV Exports =====
  function csvCell(v) {
    return `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  }

  function exportCsv() {
    if (state.entries.length === 0) {
      showToast('Export panna history entries illa!', 'warn');
      return;
    }
    const headers = ['Company', 'Member', 'Type', 'Date', 'Start Time', 'End Time', 'Duration (min)', 'Note', 'WA Status', 'Mail Status'];
    const who = getUserHeader();
    const rows = state.entries.map((e) => [
      COMPANY_NAME, who, e.actionLabel || e.type, normalizeDateKey(e.dateKey),
      formatTime12(e.timestamp, true),
      e.endTimestamp ? formatTime12(e.endTimestamp, true) : '',
      e.durationMs ? Math.round(e.durationMs / 60000) : '',
      e.note || '', e.waStatus || '', e.mailStatus || ''
    ].map(csvCell).join(','));

    downloadBlob([headers.join(','), ...rows].join('\r\n'), `sangeethatax-my-attendance-${getDateKey()}.csv`);
    showToast('CSV download aachu! ⬇️', 'success');
  }

  async function exportTeamCsv() {
    // 1. Local Team Server mode
    if (isTeamServer && authToken) {
      try {
        const res = await fetch('/api/team/export-csv', {
          headers: { Authorization: `Bearer ${authToken}` }
        });
        if (!res.ok) throw new Error('Export failed');
        const text = await res.text();
        downloadBlob(text, `sangeethatax-team-attendance-${getDateKey()}.csv`);
        showToast('Full Team CSV download aachu! ⬇️', 'success');
        return;
      } catch (err) {
        console.warn('Server CSV fallback to browser:', err.message);
      }
    }

    // 2. Vercel / Cloud Sheet mode — build CSV directly from live Google Sheet + local cache
    try {
      let allEntries = [];
      let allLeaves = [];
      if (cloudSyncConnected) {
        const cloudData = await cloudFetchOverview('');
        if (cloudData) {
          allEntries = Array.isArray(cloudData.entries) ? cloudData.entries : [];
          allLeaves = Array.isArray(cloudData.leaves) ? cloudData.leaves : [];
        }
      }
      if (allEntries.length === 0 && teamOverviewCache && Array.isArray(teamOverviewCache.allEntries)) {
        allEntries = teamOverviewCache.allEntries;
      }
      if (allEntries.length === 0) {
        TEAM_DIRECTORY.forEach((u) => {
          const raw = localStorage.getItem(`${STORAGE_KEY}_${u.id}`);
          const ud = raw ? mergeState(JSON.parse(raw)) : { entries: [], leaves: [] };
          (ud.entries || []).forEach((e) => allEntries.push({ ...e, memberName: u.name, empId: u.empId, workMode: u.workMode }));
          (ud.leaves || []).forEach((lv) => allLeaves.push({ ...lv, memberName: u.name, empId: u.empId }));
        });
      }

      if (allEntries.length === 0 && allLeaves.length === 0) {
        showToast('Export panna attendance entries innum illa!', 'warn');
        return;
      }

      const headers = ['Company', 'Member Name', 'Employee ID', 'Work Mode', 'Event', 'Date', 'Start Time', 'End Time', 'Duration (min)', 'Note', 'WA Status', 'Mail Status'];
      const rows = allEntries.map((e) => [
        COMPANY_NAME,
        e.memberName || '',
        e.empId || '',
        e.workMode || '',
        e.actionLabel || e.type || '',
        normalizeDateKey(e.dateKey),
        e.timestamp ? formatTime12(e.timestamp, true) : '',
        e.endTimestamp ? formatTime12(e.endTimestamp, true) : '',
        e.durationMs ? Math.round(Number(e.durationMs) / 60000) : '',
        e.note || '',
        e.waStatus || '',
        e.mailStatus || ''
      ].map(csvCell).join(','));

      // Append Leave records section if any exist
      if (allLeaves.length > 0) {
        rows.push('');
        rows.push(['Company', 'Member Name', 'Employee ID', 'Leave Type', 'Duration', 'From Date', 'To Date', 'Reason', 'Status'].map(csvCell).join(','));
        allLeaves.forEach((lv) => {
          rows.push([
            COMPANY_NAME,
            lv.memberName || '',
            lv.empId || '',
            lv.type || '',
            lv.duration || '',
            normalizeDateKey(lv.fromDate),
            normalizeDateKey(lv.toDate),
            lv.reason || '',
            lv.approvalStatus || 'pending'
          ].map(csvCell).join(','));
        });
      }

      downloadBlob([headers.join(','), ...rows].join('\r\n'), `sangeethatax-team-attendance-${getDateKey()}.csv`);
      showToast('Full Team CSV download aachu! ⬇️', 'success');
    } catch (err) {
      showToast(`CSV download error: ${err.message}`, 'error');
    }
  }

  function downloadBlob(text, filename) {
    const bom = '\uFEFF'; // UTF-8 BOM so Microsoft Excel opens cleanly
    const blob = new Blob([bom + text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      try { document.body.removeChild(a); } catch (e) {}
      try { URL.revokeObjectURL(url); } catch (e) {}
    }, 2500);
  }

  // ===== Navigation =====
  function switchTab(tabName) {
    if ((tabName === 'team' || tabName === 'history') && (!currentUser || currentUser.role !== 'admin')) {
      tabName = 'dashboard';
    }
    document.querySelectorAll('.tab-panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${tabName}`));
    document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tabName));
    if (tabName === 'settings') populateSettingsForm();
    if (tabName === 'team') loadTeamOverview();
    if (tabName === 'dashboard' || tabName === 'leave' || tabName === 'history') {
      syncCurrentUserFromCloud(false);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ===== Wire Events =====
  function bindEvents() {
    // Auth tabs & forms
    document.querySelectorAll('[data-auth-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchAuthTab(btn.getAttribute('data-auth-tab')));
    });
    document.getElementById('loginForm').addEventListener('submit', handleLoginSubmit);
    document.getElementById('registerForm').addEventListener('submit', handleRegisterSubmit);
    document.getElementById('btnLogout').addEventListener('click', handleLogout);
    document.getElementById('mobileLogoutBtn').addEventListener('click', handleLogout);

    // Navigation
    document.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
    });

    // Delegated actions
    document.body.addEventListener('click', async (e) => {
      const goTab = e.target.closest('[data-go-tab]');
      if (goTab) return switchTab(goTab.getAttribute('data-go-tab'));

      const previewBtn = e.target.closest('[data-preview-entry]');
      if (previewBtn) {
        const entry = state.entries.find((x) => x.id === previewBtn.getAttribute('data-preview-entry'));
        if (entry) {
          openMessageModal({
            eventLabel: entry.actionLabel,
            subject: entry.subject || `Attendance: ${entry.actionLabel}`,
            message: entry.message || `${entry.actionLabel} at ${formatDateTimeFull(entry.timestamp)}`,
            waStatus: entry.waStatus,
            mailStatus: entry.mailStatus
          });
        }
        return;
      }

      const copyBtn = e.target.closest('[data-copy-msg]');
      if (copyBtn) {
        const msg = state.messageLogs.find((x) => x.id === copyBtn.getAttribute('data-copy-msg'));
        if (msg) copyText(msg.message);
        return;
      }

      const delBreak = e.target.closest('[data-delete-break]');
      if (delBreak) {
        state.breaks = state.breaks.filter((b) => b.id !== delBreak.getAttribute('data-delete-break'));
        saveState();
        renderAll();
        showToast('Break slot delete panniten.', 'success');
        return;
      }

      const trigBreak = e.target.closest('[data-trigger-break]');
      if (trigBreak) {
        const b = state.breaks.find((x) => x.id === trigBreak.getAttribute('data-trigger-break'));
        if (b) {
          const payload = buildEventMessage('break_start', {
            timestamp: new Date(),
            scheduleLabel: `${b.name} (${formatHHMMto12(b.start)} - ${formatHHMMto12(b.end)})`,
            note: `${b.name} start panniten.`
          });
          dispatchNotification(payload, { meta: { type: 'break_schedule', name: b.name } });
        }
        return;
      }

      const delLeave = e.target.closest('[data-delete-leave]');
      if (delLeave) {
        state.leaves = state.leaves.filter((l) => l.id !== delLeave.getAttribute('data-delete-leave'));
        saveState();
        renderAll();
        showToast('Leave entry delete panniten.', 'success');
        return;
      }

      // Admin: Approve / Reject leave
      const lvDec = e.target.closest('[data-leave-decision]');
      if (lvDec) {
        const decision = lvDec.getAttribute('data-leave-decision');
        const userId = lvDec.getAttribute('data-lv-user');
        const lvId = lvDec.getAttribute('data-lv-id');
        const note = prompt(decision === 'approved' ? 'Optional approval note:' : 'Rejection reason (optional):', '') || '';
        try {
          let res;
          if (isTeamServer) {
            res = await apiFetch(`/api/team/leaves/${encodeURIComponent(userId)}/${encodeURIComponent(lvId)}/decision`, {
              method: 'POST',
              body: JSON.stringify({ decision, note })
            });
          } else {
            await cloudPost({ action: 'leave_decision', leaveId: lvId, decision, note, approvedBy: currentUser.name });
            const member = TEAM_DIRECTORY.find((m) => m.id === userId) || { name: 'Member', waNumber: '', email: '' };
            const lvItem = (teamOverviewCache && teamOverviewCache.leaves || []).find((x) => x.leave && x.leave.id === lvId);
            const lvObj = lvItem ? lvItem.leave : { type: 'Leave', fromDate: getDateKey(), toDate: getDateKey() };
            res = {
              ok: true,
              member,
              leave: lvObj,
              subject: `[${COMPANY_SHORT}] Leave ${decision.toUpperCase()} - ${member.name}`,
              message: `🏢 *${COMPANY_NAME.toUpperCase()}*\n📅 *LEAVE ${decision.toUpperCase()}*\n👤 Member: ${member.name}\n📌 Type: ${lvObj.type}\n🗓️ Dates: ${lvObj.fromDate} → ${lvObj.toDate}${note ? '\n💬 Note: ' + note : ''}\n⏰ Time: ${formatDateTimeFull(new Date())}`,
              notify: { waStatus: '1-click', mailStatus: '1-click' }
            };
          }
          const notify = res.notify || {};
          const waSent = notify.waStatus === 'sent';
          showToast(
            waSent ? `Leave ${decision} — WhatsApp auto-sent! ✅` : `Leave ${decision}! ✅`,
            'success'
          );
          loadTeamOverview();
          if (!waSent) {
            openMessageModal({
              eventLabel: `Leave ${decision === 'approved' ? 'Approved' : 'Rejected'} — ${res.member.name}`,
              subject: res.subject,
              message: res.message,
              waStatus: notify.waStatus || '1-click',
              waDetail: notify.waDetail || '',
              mailStatus: notify.mailStatus || '1-click',
              mailDetail: notify.mailDetail || '',
              targetWa: res.member.waNumber,
              targetEmail: res.member.email
            });
          }
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }

      // Admin: Reset password
      const resetPwdBtn = e.target.closest('[data-reset-pwd]');
      if (resetPwdBtn) {
        const id = resetPwdBtn.getAttribute('data-reset-pwd');
        const name = resetPwdBtn.getAttribute('data-mem-name');
        const newPwd = prompt(`${name} - Pudhu temporary password podunga (min 4 chars):`);
        if (!newPwd || newPwd.length < 4) return;
        try {
          await apiFetch(`/api/team/members/${encodeURIComponent(id)}`, {
            method: 'PUT',
            body: JSON.stringify({ newPassword: newPwd })
          });
          showToast(`${name} password reset aachu! 🔑`, 'success');
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }

      // Admin: Toggle active
      const toggleActiveBtn = e.target.closest('[data-toggle-active]');
      if (toggleActiveBtn) {
        const id = toggleActiveBtn.getAttribute('data-toggle-active');
        const active = toggleActiveBtn.getAttribute('data-next-active') === 'true';
        try {
          let updatedUser = getAllAuthorizedMembers().find((m) => m.id === id);
          if (isTeamServer) {
            const res = await apiFetch(`/api/team/members/${encodeURIComponent(id)}`, {
              method: 'PUT',
              body: JSON.stringify({ active })
            });
            if (res && res.user) updatedUser = res.user;
          }
          if (updatedUser) {
            updatedUser.active = active;
            const extra = loadExtraMembers().filter((m) => m.id !== id);
            extra.push(updatedUser);
            saveExtraMembers(extra);
            if (cloudSyncUrl) await cloudPost({ action: 'sync_member', member: updatedUser });
          }
          showToast(active ? 'Member enabled!' : 'Member disabled! (Login blocked)', 'success');
          loadTeamOverview();
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }

      // Admin: Quick Mark Attendance / Break / Lunch / Out for a member
      const admAttBtn = e.target.closest('[data-adm-att]');
      if (admAttBtn) {
        const action = admAttBtn.getAttribute('data-adm-att');
        const memberId = admAttBtn.getAttribute('data-mem-id');
        try {
          let res;
          if (isTeamServer) {
            res = await apiFetch(`/api/team/members/${encodeURIComponent(memberId)}/attendance`, {
              method: 'POST',
              body: JSON.stringify({ action })
            });
          } else {
            const member = TEAM_DIRECTORY.find((m) => m.id === memberId) || { id: memberId, name: 'Member', empId: '', workMode: 'Work From Office', waNumber: '', email: '' };
            const now = new Date();
            const dateKey = getDateKey(now);
            const labelMap = { present: 'Present (Check-In)', break_start: 'Break', break_end: 'Break', lunch_start: 'Lunch', lunch_end: 'Lunch', checkout: 'Check-Out' };
            const typeMap = { present: 'present', break_start: 'break', break_end: 'break', lunch_start: 'lunch', lunch_end: 'lunch', checkout: 'checkout' };
            let entry = {
              id: uid(action === 'checkout' ? 'out' : (action.startsWith('break') ? 'brk' : (action.startsWith('lunch') ? 'lch' : 'att'))),
              dateKey,
              type: typeMap[action] || 'present',
              actionLabel: labelMap[action] || action,
              timestamp: now.toISOString(),
              endTimestamp: null,
              durationMs: 0,
              note: `Marked by Admin (${currentUser.name})`,
              waStatus: '1-click',
              mailStatus: '1-click'
            };
            if (action === 'break_end' || action === 'lunch_end') {
              const targetType = action === 'break_end' ? 'break' : 'lunch';
              const allRows = (teamOverviewCache && teamOverviewCache.allEntries) || [];
              const open = allRows.slice().reverse().find((r) => matchesUserRow(r, member) && normalizeDateKey(r.dateKey) === dateKey && r.type === targetType && !r.endTimestamp);
              if (!open) throw new Error(`Active ${targetType} illa.`);
              entry = {
                ...open,
                dateKey,
                endTimestamp: now.toISOString(),
                durationMs: Math.max(0, now.getTime() - new Date(open.timestamp).getTime())
              };
            }
            const subject = `[${COMPANY_SHORT}] ${entry.actionLabel} - ${member.name}`;
            const message = `🏢 *${COMPANY_NAME.toUpperCase()}*\n✅ *${entry.actionLabel.toUpperCase()}*\n👤 Member: ${member.name} (${member.empId})\n⏰ Time: ${formatDateTimeFull(now)}\n📌 Updated By: Admin (${currentUser.name})`;
            await cloudPost({
              action: 'sync_entry',
              entry,
              label: entry.actionLabel,
              subject,
              message,
              userId: member.id,
              memberName: member.name,
              empId: member.empId,
              workMode: member.workMode
            });
            res = { ok: true, entry, member, subject, message, notify: { waStatus: '1-click', mailStatus: '1-click' } };
          }
          const notify = res.notify || {};
          const waSent = notify.waStatus === 'sent';
          showToast(
            waSent
              ? `${res.member.name} — ${res.entry.actionLabel} | WhatsApp auto-sent (${notify.waDetail})! ✅`
              : `${res.member.name} — ${res.entry.actionLabel} marked!${notify.waStatus === 'partial' ? ' (' + notify.waDetail + ')' : ''}`,
            notify.waStatus === 'partial' ? 'warn' : 'success'
          );
          loadTeamOverview();
          if (!waSent) {
            openMessageModal({
              eventLabel: `${res.member.name} — ${res.entry.actionLabel}`,
              subject: res.subject,
              message: res.message,
              waStatus: notify.waStatus || '1-click',
              waDetail: notify.waDetail || '',
              mailStatus: notify.mailStatus || '1-click',
              mailDetail: notify.mailDetail || '',
              targetWa: res.member.waNumber,
              targetEmail: res.member.email
            });
          }
        } catch (err) {
          showToast(err.message, 'error');
        }
        return;
      }

      // Admin: Delete member
      const delMemBtn = e.target.closest('[data-delete-member]');
      if (delMemBtn) {
        const id = delMemBtn.getAttribute('data-delete-member');
        const name = delMemBtn.getAttribute('data-mem-name');
        if (!confirm(`${name} account permanently delete pannanuma?`)) return;
        try {
          if (isTeamServer) {
            await apiFetch(`/api/team/members/${encodeURIComponent(id)}`, { method: 'DELETE' });
          }
          saveExtraMembers(loadExtraMembers().filter((m) => m.id !== id));
          if (cloudSyncUrl) await cloudPost({ action: 'delete_member', memberId: id });
          showToast(`${name} deleted! (Login blocked)`, 'success');
          loadTeamOverview();
        } catch (err) {
          showToast(err.message, 'error');
        }
      }
    });

    document.body.addEventListener('change', (e) => {
      const toggleBreak = e.target.closest('[data-toggle-break]');
      if (toggleBreak) {
        const b = state.breaks.find((x) => x.id === toggleBreak.getAttribute('data-toggle-break'));
        if (b) {
          b.enabled = toggleBreak.checked;
          saveState();
          renderAll();
        }
      }
    });

    // Primary buttons
    document.getElementById('btnPresent').addEventListener('click', handlePresent);
    document.getElementById('btnBreakToggle').addEventListener('click', handleBreakToggle);
    document.getElementById('btnLunchToggle').addEventListener('click', handleLunchToggle);
    document.getElementById('btnCheckout').addEventListener('click', handleCheckout);
    document.getElementById('btnSendSummary').addEventListener('click', handleSendDailySummary);

    // Theme
    const toggleTheme = () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveState();
      renderTheme();
    };
    document.getElementById('themeToggleBtn').addEventListener('click', toggleTheme);
    document.getElementById('mobileThemeBtn').addEventListener('click', toggleTheme);

    // Schedule forms
    document.getElementById('lunchScheduleForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.lunchSchedule.start = document.getElementById('lunchStartTime').value;
      state.lunchSchedule.end = document.getElementById('lunchEndTime').value;
      state.lunchSchedule.note = document.getElementById('lunchDefaultNote').value.trim();
      state.lunchSchedule.enabled = document.getElementById('lunchEnabled').checked;
      state.lunchSchedule.autoSend = document.getElementById('lunchAutoSend').checked;
      saveState();
      renderAll();
      showToast('Lunch schedule save panniten! 🍱', 'success');
    });

    document.getElementById('btnSendLunchNow').addEventListener('click', () => {
      const payload = buildEventMessage('lunch_start', {
        timestamp: new Date(),
        note: state.lunchSchedule.note || 'Lunch break update!'
      });
      dispatchNotification(payload, { meta: { type: 'lunch_manual' } });
    });

    document.getElementById('settingSound').addEventListener('change', (e) => {
      state.settings.soundEnabled = e.target.checked;
      saveState();
    });

    document.getElementById('shiftStartTime').addEventListener('change', (e) => {
      state.settings.shiftStartTime = e.target.value;
      saveState();
      renderAll();
      showToast('Shift start reminder updated!', 'success');
    });

    document.getElementById('btnEnableBrowserNotif').addEventListener('click', async () => {
      if (!('Notification' in window)) return showToast('Browser notifications support illa.', 'warn');
      const perm = await Notification.requestPermission();
      updateNotifHint();
      showToast(perm === 'granted' ? 'Browser notifications allow aachu! 🔔' : 'Permission denied.', perm === 'granted' ? 'success' : 'warn');
    });

    document.getElementById('btnTestChime').addEventListener('click', () => {
      playChime();
      showToast('🔊 Alarm chime test!', '');
    });

    document.getElementById('addBreakForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const name = document.getElementById('newBreakName').value.trim();
      const start = document.getElementById('newBreakStart').value;
      const end = document.getElementById('newBreakEnd').value;
      const autoSend = document.getElementById('newBreakAutoSend').value === 'true';
      if (!name || !start || !end) return;
      state.breaks.push({ id: uid('brkslot'), name, start, end, enabled: true, autoSend });
      saveState();
      e.target.reset();
      renderAll();
      showToast(`${name} add panniten! ☕`, 'success');
    });

    // Leave form
    document.getElementById('leaveForm').addEventListener('submit', handleLeaveSubmit);
    const todayStr = getDateKey();
    document.getElementById('leaveFrom').value = todayStr;
    document.getElementById('leaveTo').value = todayStr;
    document.getElementById('leaveFrom').addEventListener('change', (e) => {
      const toEl = document.getElementById('leaveTo');
      if (!toEl.value || toEl.value < e.target.value) toEl.value = e.target.value;
    });

    // History filters
    document.querySelectorAll('#historyFilters .chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        activeFilter = chip.getAttribute('data-filter');
        document.querySelectorAll('#historyFilters .chip').forEach((c) => c.classList.toggle('active', c === chip));
        renderHistoryTab();
      });
    });
    document.getElementById('btnExportCsv').addEventListener('click', exportCsv);
    document.getElementById('btnClearHistory').addEventListener('click', () => {
      if (!confirm('Ungaloda history & message logs clear pannanuma?')) return;
      state.entries = [];
      state.messageLogs = [];
      saveState();
      renderAll();
      showToast('History clear panniten.', 'success');
    });

    document.getElementById('btnConnectCloudUrl').addEventListener('click', async () => {
      const urlVal = document.getElementById('quickCloudUrlInput').value.trim();
      if (!urlVal.startsWith('https://script.google.com/')) {
        showToast('Valid https://script.google.com/.../exec URL paste pannunga!', 'warn');
        return;
      }
      cloudSyncUrl = urlVal;
      localStorage.setItem(CLOUD_URL_KEY, urlVal);
      await detectCloudSync();
      if (cloudSyncConnected) {
        showToast('✅ Live Cloud Sync connected! Pulling team attendance...', 'success', 5000);
        loadTeamOverview();
      } else {
        showToast('URL save aachu — Apps Script Deploy ("Anyone" access) check pannunga!', 'warn', 6000);
      }
    });

    // Team Admin Controls
    document.getElementById('teamDateFilter').addEventListener('change', loadTeamOverview);
    document.getElementById('btnTeamToday').addEventListener('click', () => {
      document.getElementById('teamDateFilter').value = getDateKey();
      loadTeamOverview();
    });
    document.getElementById('btnTeamYesterday').addEventListener('click', () => {
      const y = new Date();
      y.setDate(y.getDate() - 1);
      document.getElementById('teamDateFilter').value = getDateKey(y);
      loadTeamOverview();
    });
    document.getElementById('admActivityMemberFilter').addEventListener('change', loadTeamActivity);
    document.getElementById('btnRefreshTeam').addEventListener('click', loadTeamOverview);
    document.getElementById('btnExportTeamCsv').addEventListener('click', exportTeamCsv);

    document.getElementById('adminLeaveForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const memberId = document.getElementById('admLvMember').value;
      if (!memberId) return;
      try {
        const res = await apiFetch(`/api/team/members/${encodeURIComponent(memberId)}/leave`, {
          method: 'POST',
          body: JSON.stringify({
            type: document.getElementById('admLvType').value,
            duration: document.getElementById('admLvDuration').value,
            fromDate: document.getElementById('admLvFrom').value,
            toDate: document.getElementById('admLvTo').value,
            reason: document.getElementById('admLvReason').value.trim()
          })
        });
        document.getElementById('admLvReason').value = '';
        const notify = res.notify || {};
        const waSent = notify.waStatus === 'sent';
        showToast(
          waSent
            ? `${res.member.name} leave saved & WhatsApp auto-sent! ✅`
            : `${res.member.name} leave scheduled & approved! 📅`,
          'success'
        );
        loadTeamOverview();
        if (!waSent) {
          openMessageModal({
            eventLabel: `Leave Scheduled — ${res.member.name}`,
            subject: res.subject,
            message: res.message,
            waStatus: notify.waStatus || '1-click',
            waDetail: notify.waDetail || '',
            mailStatus: notify.mailStatus || '1-click',
            mailDetail: notify.mailDetail || '',
            targetWa: res.member.waNumber,
            targetEmail: res.member.email
          });
        }
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('addMemberForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const newMember = {
        name: document.getElementById('memName').value.trim(),
        empId: document.getElementById('memEmpId').value.trim(),
        email: document.getElementById('memEmail').value.trim().toLowerCase(),
        department: document.getElementById('memDept').value.trim(),
        workMode: document.getElementById('memWorkMode').value,
        waNumber: cleanPhone(document.getElementById('memWa').value),
        role: document.getElementById('memRole').value,
        password: document.getElementById('memPassword').value,
        active: true
      };
      if (!newMember.name || !newMember.email) {
        showToast('Name & Email ID required!', 'warn');
        return;
      }
      try {
        let createdUser = { ...newMember, id: uid('usr'), createdAt: new Date().toISOString() };
        delete createdUser.password;
        if (isTeamServer) {
          const res = await apiFetch('/api/team/members', {
            method: 'POST',
            body: JSON.stringify(newMember)
          });
          if (res && res.user) createdUser = res.user;
        }
        // Always sync newly added member into Cloud Members allowlist so they can log in on Vercel too!
        const extra = loadExtraMembers().filter((m) => m.id !== createdUser.id && String(m.email).toLowerCase() !== createdUser.email.toLowerCase());
        extra.push(createdUser);
        saveExtraMembers(extra);
        if (cloudSyncUrl) {
          await cloudPost({ action: 'sync_member', member: createdUser });
        }
        e.target.reset();
        showToast(`${createdUser.name} (${createdUser.email}) added! Ippo indha Email login-la accept aagum ✅`, 'success', 6000);
        loadTeamOverview();
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    function readTeamWaRecipients() {
      return [
        {
          name: 'Sakthi P (CEO)',
          phone: cleanPhone(document.getElementById('tsWaNum1').value),
          callmebotKey: document.getElementById('tsWaKey1').value.trim()
        },
        {
          name: 'Sowmya Shree S',
          phone: cleanPhone(document.getElementById('tsWaNum2').value),
          callmebotKey: document.getElementById('tsWaKey2').value.trim()
        }
      ];
    }

    document.getElementById('teamSettingsForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const waRecipients = readTeamWaRecipients();
      // Always save keys to Cloud Apps Script too so Vercel + all phones auto-send!
      if (cloudSyncUrl && waRecipients.some((r) => r.callmebotKey)) {
        try {
          await cloudPost({
            action: 'save_wa_keys',
            phone1: waRecipients[0] ? waRecipients[0].phone : '919500001755',
            key1: waRecipients[0] ? waRecipients[0].callmebotKey : '',
            phone2: waRecipients[1] ? waRecipients[1].phone : '919360190776',
            key2: waRecipients[1] ? waRecipients[1].callmebotKey : ''
          });
          cloudAutoWaCount = waRecipients.filter((r) => r.callmebotKey).length;
        } catch (err) {}
      }
      if (!isTeamServer) {
        showToast('Cloud Auto-WhatsApp keys saved! Inimel automatic-a 9500001755 & 9360190776-ku pogum ✅', 'success');
        return;
      }
      try {
        const res = await apiFetch('/api/team/settings', {
          method: 'PUT',
          body: JSON.stringify({
            teamName: document.getElementById('tsTeamName').value.trim(),
            adminName: document.getElementById('tsAdminName').value.trim(),
            adminWaNumber: cleanPhone(document.getElementById('tsAdminWa').value) || (waRecipients[0] && waRecipients[0].phone) || '',
            adminEmail: document.getElementById('tsAdminEmail').value.trim(),
            defaultShiftStart: document.getElementById('tsDefaultShift').value,
            defaultLunchStart: document.getElementById('tsDefaultLunchStart').value,
            scriptUrl: document.getElementById('tsScriptUrl').value.trim(),
            callmebotKey: (waRecipients[0] && waRecipients[0].callmebotKey) || '',
            waRecipients,
            allowSelfSignup: document.getElementById('tsAllowSignup').checked
          })
        });
        teamMeta = res.teamMeta;
        document.getElementById('sidebarTeamName').textContent = teamMeta.teamName || 'Team Attendance';
        renderChannelStatus();
        showToast('Team settings & both WhatsApp numbers saved! 💾', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    async function testSingleRecipient(idx) {
      const recips = readTeamWaRecipients();
      const target = recips[idx];
      if (!target || !target.phone || !target.callmebotKey) {
        showToast(`${target ? target.phone : 'Number'} CallMeBot API key podunga!`, 'warn');
        return;
      }
      try {
        const res = await apiFetch('/api/team/test-whatsapp', {
          method: 'POST',
          body: JSON.stringify({ waRecipients: recips, name: target.name, phone: target.phone, callmebotKey: target.callmebotKey })
        });
        if (res.teamMeta) teamMeta = res.teamMeta;
        renderChannelStatus();
        showToast(`✅ ${res.detail}`, 'success', 6000);
      } catch (err) {
        showToast(`Test failed: ${err.message}`, 'error', 7000);
      }
    }

    document.getElementById('btnTestWa1').addEventListener('click', () => testSingleRecipient(0));
    document.getElementById('btnTestWa2').addEventListener('click', () => testSingleRecipient(1));

    document.getElementById('btnTestAdminWa').addEventListener('click', async () => {
      const waRecipients = readTeamWaRecipients();
      if (!waRecipients.some((r) => r.phone && r.callmebotKey)) {
        showToast('9500001755 / 9360190776 API key podunga!', 'warn');
        return;
      }
      if (!isTeamServer && cloudSyncUrl) {
        try {
          const res = await cloudPost({
            action: 'test_wa',
            phone1: waRecipients[0] ? waRecipients[0].phone : '919500001755',
            key1: waRecipients[0] ? waRecipients[0].callmebotKey : '',
            phone2: waRecipients[1] ? waRecipients[1].phone : '919360190776',
            key2: waRecipients[1] ? waRecipients[1].callmebotKey : ''
          });
          if (res && res.ok) {
            cloudAutoWaCount = waRecipients.filter((r) => r.callmebotKey).length;
            showToast('✅ Auto-WhatsApp test message sent to 9500001755 & 9360190776!', 'success', 7000);
          } else {
            showToast('Cloud test triggered — check both WhatsApp phones! (Make sure Code.gs New Version deployed)', 'warn', 7000);
          }
        } catch (err) {
          showToast(`Cloud WA test error: ${err.message}`, 'error', 7000);
        }
        return;
      }
      try {
        const res = await apiFetch('/api/team/test-whatsapp', {
          method: 'POST',
          body: JSON.stringify({ waRecipients })
        });
        if (res.teamMeta) teamMeta = res.teamMeta;
        renderChannelStatus();
        showToast(`✅ ${res.detail}`, 'success', 7000);
      } catch (err) {
        showToast(`Auto-WhatsApp error: ${err.message}`, 'error', 7000);
      }
    });

    // Personal Settings form
    document.getElementById('settingsForm').addEventListener('submit', (e) => {
      e.preventDefault();
      state.settings = {
        ...state.settings,
        name: document.getElementById('cfgName').value.trim(),
        role: document.getElementById('cfgRole').value.trim(),
        waNumber: cleanPhone(document.getElementById('cfgWaNumber').value),
        email: document.getElementById('cfgEmail').value.trim(),
        waMode: document.getElementById('cfgWaMode').value,
        callmebotKey: document.getElementById('cfgCallmebotKey').value.trim(),
        mailMode: document.getElementById('cfgMailMode').value,
        scriptUrl: document.getElementById('cfgScriptUrl').value.trim(),
        emailjsService: document.getElementById('cfgEmailjsService').value.trim(),
        emailjsTemplate: document.getElementById('cfgEmailjsTemplate').value.trim(),
        emailjsKey: document.getElementById('cfgEmailjsKey').value.trim(),
        showPopup: document.getElementById('cfgShowPopup').checked,
        autoOpenWa: document.getElementById('cfgAutoOpenWa').checked,
        notifyTeamLead: document.getElementById('cfgNotifyTeamLead').checked
      };
      saveState();
      renderAll();
      showToast('Settings save panniten! 💾', 'success');
    });

    document.getElementById('changePasswordForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await apiFetch('/api/me/password', {
          method: 'POST',
          body: JSON.stringify({
            currentPassword: document.getElementById('pwdCurrent').value,
            newPassword: document.getElementById('pwdNew').value
          })
        });
        e.target.reset();
        showToast('Password updated! 🔐', 'success');
      } catch (err) {
        showToast(err.message, 'error');
      }
    });

    document.getElementById('btnTestWa').addEventListener('click', () => {
      state.settings.waNumber = cleanPhone(document.getElementById('cfgWaNumber').value);
      state.settings.waMode = document.getElementById('cfgWaMode').value;
      state.settings.callmebotKey = document.getElementById('cfgCallmebotKey').value.trim();
      state.settings.scriptUrl = document.getElementById('cfgScriptUrl').value.trim();
      state.settings.name = document.getElementById('cfgName').value.trim();
      saveState();
      dispatchNotification(buildEventMessage('test', { timestamp: new Date() }), { only: 'wa' });
    });

    document.getElementById('btnTestMail').addEventListener('click', () => {
      state.settings.email = document.getElementById('cfgEmail').value.trim();
      state.settings.mailMode = document.getElementById('cfgMailMode').value;
      state.settings.scriptUrl = document.getElementById('cfgScriptUrl').value.trim();
      state.settings.emailjsService = document.getElementById('cfgEmailjsService').value.trim();
      state.settings.emailjsTemplate = document.getElementById('cfgEmailjsTemplate').value.trim();
      state.settings.emailjsKey = document.getElementById('cfgEmailjsKey').value.trim();
      state.settings.name = document.getElementById('cfgName').value.trim();
      saveState();
      dispatchNotification(buildEventMessage('test', { timestamp: new Date() }), { only: 'mail' });
    });

    // Check-Out Activity Modal bindings
    const saveCoDraft = () => {
      const draftKey = `stx_co_draft_${currentUser ? currentUser.id : 'local'}_${getDateKey()}`;
      localStorage.setItem(draftKey, JSON.stringify({
        activities: document.getElementById('coActivitiesInput').value,
        tomorrow: document.getElementById('coTomorrowInput').value
      }));
      updateCheckoutPreview();
    };
    document.getElementById('coActivitiesInput').addEventListener('input', saveCoDraft);
    document.getElementById('coTomorrowInput').addEventListener('input', saveCoDraft);
    document.querySelectorAll('[data-co-chip]').forEach((chip) => {
      chip.addEventListener('click', () => {
        const ta = document.getElementById('coActivitiesInput');
        const txt = chip.getAttribute('data-co-chip');
        ta.value = ta.value.trim() ? `${ta.value.trim()}\n${txt}` : txt;
        ta.focus();
        saveCoDraft();
      });
    });
    document.getElementById('coCopyPreviewBtn').addEventListener('click', () => {
      copyText(getCheckoutDraftPayload().message);
    });
    document.getElementById('coConfirmBtn').addEventListener('click', confirmCheckoutWithActivities);
    document.getElementById('checkoutCloseBtn').addEventListener('click', closeCheckoutModal);
    document.getElementById('checkoutModal').addEventListener('click', (e) => {
      if (e.target.id === 'checkoutModal') closeCheckoutModal();
    });

    // Modal
    document.getElementById('modalCloseBtn').addEventListener('click', closeMessageModal);
    document.getElementById('modalDoneBtn').addEventListener('click', closeMessageModal);
    document.getElementById('messageModal').addEventListener('click', (e) => {
      if (e.target.id === 'messageModal') closeMessageModal();
    });
    document.getElementById('modalCopyBtn').addEventListener('click', () => {
      if (currentModalMsg) copyText(currentModalMsg.message);
    });
  }

  // ===== Bootstrap =====
  async function init() {
    applyEmbeddedLogoFallbacks();
    bindEvents();

    if (location.protocol === 'http:' || location.protocol === 'https:') {
      try {
        const health = await fetch('/api/health').then((r) => r.ok ? r.json() : null);
        if (health && health.ok) {
          hasLocalProxy = true;
          isTeamServer = health.mode === 'team';
          teamMeta.teamName = health.teamName || COMPANY_NAME;
          teamMeta.allowSelfSignup = health.allowSelfSignup === true;
          document.getElementById('topServerBadge').textContent = isTeamServer ? 'Team Server' : 'Online';
          document.getElementById('topServerBadge').className = 'badge badge-ok';
        }
      } catch (err) {
        hasLocalProxy = false;
        isTeamServer = false;
      }
    } else {
      document.getElementById('topServerBadge').textContent = 'Local';
      document.getElementById('topServerBadge').className = 'badge badge-warn';
    }

    if (!isTeamServer) {
      await detectCloudSync();
      if (cloudSyncConnected) {
        document.getElementById('topServerBadge').textContent = 'Live Cloud';
        document.getElementById('topServerBadge').className = 'badge badge-ok';
      }
    }

    if (isTeamServer && authToken) {
      try {
        const me = await apiFetch('/api/me');
        enterApp(me.user, me.data, me.teamMeta);
      } catch (err) {
        authToken = '';
        localStorage.removeItem(TOKEN_KEY);
        showLoginScreen();
      }
    } else if (!isTeamServer && localStorage.getItem(LOCAL_USER_KEY)) {
      try {
        const savedUser = JSON.parse(localStorage.getItem(LOCAL_USER_KEY));
        // Strictly reject stale unauthorized cached sessions!
        const verified = findDirectoryUser(savedUser.email || savedUser.empId || savedUser.waNumber);
        if (!verified || verified.active === false) {
          localStorage.removeItem(LOCAL_USER_KEY);
          localStorage.removeItem('userName');
          showLoginScreen();
        } else {
          const storeKey = `${STORAGE_KEY}_${verified.id}`;
          const raw = localStorage.getItem(storeKey);
          const localData = raw ? JSON.parse(raw) : clone(DEFAULT_STATE);
          enterApp(verified, localData, { teamName: COMPANY_NAME, allowSelfSignup: false });
        }
      } catch (err) {
        localStorage.removeItem(LOCAL_USER_KEY);
        showLoginScreen();
      }
    } else {
      showLoginScreen();
    }

    if ('serviceWorker' in navigator && (location.protocol === 'http:' || location.protocol === 'https:')) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }

    setInterval(renderTimersOnly, 1000);
    setInterval(checkReminders, 5000);
    setInterval(() => {
      if (!currentUser) return;
      const teamPanel = document.getElementById('tab-team');
      if (currentUser.role === 'admin' && teamPanel && teamPanel.classList.contains('active') && (isTeamServer || cloudSyncConnected)) {
        loadTeamOverview();
      } else {
        syncCurrentUserFromCloud(false);
      }
    }, 12000);

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && currentUser) {
        syncCurrentUserFromCloud(false);
        const teamPanel = document.getElementById('tab-team');
        if (currentUser.role === 'admin' && teamPanel && teamPanel.classList.contains('active')) {
          loadTeamOverview();
        }
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
