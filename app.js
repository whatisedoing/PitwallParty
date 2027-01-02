/* F1 Fantasy League - app v0.12.0
   Plain JavaScript, no build step. Talks to Supabase; all scoring lives in the database. */
'use strict';
const VERSION = '1.7.1';
const COPYRIGHT = '© 2026 Ethan Loewen. All rights reserved.';   // edit the name here if you like
const cfg = window.APP_CONFIG || {};
const PERMS = [
  ['schedule', 'Schedule & drivers', 'Races and pick deadlines, the driver list and the grid for each season.'],
  ['sheets', 'Selection sheets', "Build, reorder and publish each race's selection sheet (the multiplier list)."],
  ['results', 'Results', 'Load race and sprint results, fix finishing positions, and finalize a race.'],
  ['picks', "Edit owners' picks", "Enter or change picks for an owner, including after the deadline."],
  ['payments', 'Payments', "Everyone's balances, the ledger, recording payments in and out, and the settlement statement."],
  ['owners', 'Owners & invites', 'The allow list, renaming owners, placeholder owners, and blocking or approving accounts.'],
  ['settings', 'Season settings', 'Season rules, buy-in and prizes, autopilot, alerts, announcements and reminder settings.'],
  ['users', 'Users & groups', 'See every user and move people between privilege groups (never above your own access).']
];
const ADMIN_TAB_PERM = { owners: 'owners', season: 'settings', schedule: 'schedule', grid: 'schedule', sheets: 'sheets', picks: 'picks', results: 'results', alerts: 'settings', users: 'users' };
const S = { sb: null, session: null, me: null, season: null, seasons: [], races: [], tab: 'home', adminTab: 'owners', recovery: false, flash: null };
const $ = (s, r = document) => r.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Number(n || 0).toFixed(2);
const shortName = n => { const b = String(n || '').replace(/ Grand Prix$/i, '').trim(); return !b || /\bGP$/.test(b) ? b : b + ' GP'; };

/* ---------- time helpers (everything is stored in UTC, shown in a chosen time zone) ---------- */
function tzParts(date, tz) {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
  const o = {}; f.formatToParts(date).forEach(p => o[p.type] = p.value); return o;
}
function tzOffsetMs(date, tz) {
  const p = tzParts(date, tz);
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(date.getTime() / 1000) * 1000;
}
function zonedToUtc(y, m, d, hh, mm, tz) {
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let off = tzOffsetMs(new Date(guess), tz);
  off = tzOffsetMs(new Date(guess - off), tz);
  return new Date(guess - off);
}
const toLocalInput = (iso, tz) => { if (!iso) return ''; const p = tzParts(new Date(iso), tz); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
function fromLocalInput(v, tz) {
  if (!v) return null; const [d, t] = v.split('T'); const [y, m, dd] = d.split('-').map(Number); const [hh, mm] = t.split(':').map(Number);
  return zonedToUtc(y, m, dd, hh, mm, tz).toISOString();
}
function eveningBefore(fp1Iso, tz, hhmm) {            // "the evening before first practice", e.g. Thursday 21:30
  const p = tzParts(new Date(fp1Iso), tz);
  const base = new Date(Date.UTC(+p.year, +p.month - 1, +p.day)); base.setUTCDate(base.getUTCDate() - 1);
  const [hh, mm] = hhmm.split(':').map(Number);
  return zonedToUtc(base.getUTCFullYear(), base.getUTCMonth() + 1, base.getUTCDate(), hh, mm, tz).toISOString();
}
const viewTz = () => S.me?.timezone || S.season?.timezone || 'America/Winnipeg';
function fmt(iso, opts) {
  if (!iso) return 'not set';
  return new Intl.DateTimeFormat('en-US', { timeZone: viewTz(), ...(opts || { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) }).format(new Date(iso));
}
function countdown(iso) {
  if (!iso) return '';
  let ms = new Date(iso) - Date.now(); if (ms <= 0) return 'Locked';
  const m = Math.floor(ms / 60000), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mi = m % 60;
  return d > 0 ? `${d}d ${String(h).padStart(2, '0')}h` : h > 0 ? `${h}h ${String(mi).padStart(2, '0')}m` : `${mi}m`;
}

/* ---------- permissions ---------- */
const hrsLabel = h => h === 1 ? '1 hour' : h % 24 === 0 ? h / 24 + (h === 24 ? ' day' : ' days') : h + ' hours';
/* admin powers belong to the league you are viewing (the principal admin has them everywhere) */
/* "Preview as a group": the app acts as if you had that group's privileges, and nothing can be saved */
const isPrin = () => !!S.me && S.me.is_principal && !S.preview;
const isAdm = () => !!S.me && (S.preview ? (S.preview.scope === 'app' && PERMS.every(([k]) => S.preview.perms[k] === 'edit')) : !!S.me.is_admin);
function guardClient(real) {
  const stop = () => Promise.resolve({ data: null, error: { message: 'Preview only: nothing was saved.' } });
  const okRpc = /^(get_|admin_user_directory$|pick_counts$|autopilot_status$)/;
  return new Proxy(real, { get(t, k) {
    if (k === 'rpc') return (n, a, o) => okRpc.test(n) ? t.rpc(n, a, o) : stop();
    if (k === 'from') return tb => new Proxy(t.from(tb), { get(b, m) { return ['insert', 'update', 'upsert', 'delete'].includes(m) ? stop : (typeof b[m] === 'function' ? b[m].bind(b) : b[m]); } });
    const v = t[k]; return typeof v === 'function' ? v.bind(t) : v; } });
}
const permHas = (list, p, view) => (list || []).includes(p) || (!!view && (list || []).includes('view:' + p));
const appPerm = (p, view) => !!S.me && !!S.me.group_id && !S.league?.is_test && (!!S.me.is_admin || permHas(S.me.permissions, p, view));
const permCheck = (p, view) => !!S.me && (S.preview ? (S.preview.perms[p] === 'edit' || (!!view && S.preview.perms[p] === 'view')) : S.me.is_principal || (S.lmLoaded
  ? (!!S.lm && ((S.lm.role === 'admin' && !S.lm.group_id) || permHas(S.lm.permissions, p, view))) || appPerm(p, view)
  : (S.me.is_admin || permHas(S.me.permissions, p, view))));
const can = p => permCheck(p, false);          // may change things
const canView = p => permCheck(p, true);       // may look (view-only or full)
const anyAdmin = () => !!S.me && (isPrin() || PERMS.some(([k]) => canView(k)));

/* ---------- "new league leader" banner ---------- */
/* per-account "seen" flags (spoiler reveals, leader banner) and the notification inbox */
function getFlag(k) {
  if (S.flagsOk) return (S.flags || {})[k] ?? null;
  try { return localStorage.getItem('f1_' + k); } catch (e) { return null; }
}
async function setFlag(k, v) {
  v = String(v); (S.flags ||= {})[k] = v;
  try { localStorage.setItem('f1_' + k, v); } catch (e) {}
  if (S.flagsOk) { try { await S.sb.from('user_flags').upsert({ owner_id: S.me.user_id, key: k, value: v }); } catch (e) {} }
}
async function loadFlags() {
  const { data, error } = await S.sb.from('user_flags').select('key,value');
  S.flagsOk = !error; S.flags = {};
  (data || []).forEach(r => S.flags[r.key] = r.value);
}
async function loadInbox() {
  const { data, error } = await S.sb.from('inbox').select('id,kind,title,body,url,created_at').order('id', { ascending: false }).limit(60);
  S.inbox = error ? [] : (data || []);
  const seen = Number(getFlag('inbox_seen') || 0); S.inboxUnread = S.inbox.filter(x => x.id > seen).length;
}
function showLeaderBanner(name, now) {
  const go = () => {
    document.getElementById('leaderbar')?.remove();
    const el = document.createElement('div'); el.id = 'leaderbar'; el.className = 'leaderbar'; el.setAttribute('role', 'status');
    el.innerHTML = `<span class="lb-lbl">New league leader</span><span class="lb-name">${esc(name)}</span>`;
    el.addEventListener('click', () => el.classList.remove('in'));
    document.body.appendChild(el);
    { // shrink the text until label + name fit on one line (never cut or wrap)
      const avail = el.clientWidth - 32; let fs = parseFloat(getComputedStyle(el).fontSize);
      const need = () => el.children[0].offsetWidth + el.children[1].scrollWidth + 10;
      while (need() > avail && fs > 9) { fs -= 1; el.style.fontSize = fs + 'px'; }
    }
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('in')));
    setTimeout(() => el.classList.remove('in'), 5000); setTimeout(() => el.remove(), 5700);
  };
  if (now) return go();
  let tries = 0; const wait = () => { const sp = document.getElementById('splash'); const busy = sp && getComputedStyle(sp).display !== 'none' && !sp.classList.contains('out');
    if (busy && tries++ < 40) setTimeout(wait, 250); else go(); }; wait();
}
async function checkLeader() {
  if (S.leaderChecked || !S.season || !S.me || !S.me.approved) return; S.leaderChecked = true;
  try {
    if (S.me.spoiler_guard) { await loadRaces(); if (spoilerGate()) { S.leaderChecked = false; return; } }
    const tt = await loadTotals(S.season.id); const data = (tt.data || []).filter(r => r.season_rank === 1);
    if (!data || !data.length || !data.some(r => Number(r.earned) > 0)) return;
    S.leaderGuess = data.map(r => tmName(r.owner_id, r.display_name)).join(' & ');
    const key = data.map(r => r.owner_id).sort().join(','), k = 'leader_' + S.season.id, prev = getFlag(k);
    if (prev !== key) await setFlag(k, key);
    if (prev && prev !== key) showLeaderBanner(S.leaderGuess);
  } catch (e) { /* the banner is a nicety; never get in the way */ }
}

/* ---------- opening screen (shows when you come back after a while) ---------- */
const AWAY_MS = 20 * 60 * 1000;
function playSplash() { if (window.splashPlay) window.splashPlay(); }
function stampActive() { try { localStorage.setItem('lastActive', String(Date.now())); } catch (e) {} }
function initSplash() {
  const el = document.getElementById('splash');
  if (el) el.addEventListener('click', () => el.classList.add('done'));
  stampActive(); setInterval(stampActive, 30000);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { stampActive(); return; }
    let last = 0; try { last = Number(localStorage.getItem('lastActive')) || 0; } catch (e) {}
    if (last && Date.now() - last > AWAY_MS) { playSplash(); S.leaderChecked = false; setTimeout(checkLeader, 800); }
    stampActive();
  });
}

/* ---------- small UI helpers ---------- */
const icons = {
  home: '<path d="M5 20V10M12 20V4M19 20v-7"/>', picks: '<path d="M4 7l2 2 3-4M4 17l2 2 3-4M13 8h7M13 18h7"/>',
  race: '<path d="M5 21V4M5 5h13l-2 4 2 4H5"/>', money: '<circle cx="12" cy="12" r="8"/><path d="M12 8v8M9.5 10.5c0-1 1-1.5 2.5-1.5s2.5.6 2.5 1.6-1 1.4-2.5 1.8-2.5.8-2.5 1.8 1 1.6 2.5 1.6 2.5-.5 2.5-1.5"/>',
  admin: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/><path d="M9 12l2 2 4-4"/>',
  rules: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M8 9h8M8 13h6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>'
};
const svg = k => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[k]}</svg>`;
/* Messages ("Picks saved.") float over everything, from anywhere on the page. */
function hideToast() { const el = $('#toast'); if (!el) return; try { el.hidePopover(); } catch (e) {} el.style.display = ''; }
function flash(text, kind = 'ok') {
  let el = $('#toast');
  if (!el) {
    el = document.createElement('div'); el.id = 'toast'; el.setAttribute('popover', 'manual'); el.setAttribute('role', 'status');
    el.addEventListener('click', hideToast);
  }
  const host = $('#dlg').open ? $('#dlg') : document.body;       // inside an open dialog it must live in the dialog to stay visible
  if (el.parentNode !== host) host.appendChild(el);
  el.className = 'toast ' + kind; el.textContent = text;
  try { if (el.matches(':popover-open')) el.hidePopover(); el.showPopover(); } catch (e) { el.style.display = 'block'; }
  clearTimeout(flash.t); flash.t = setTimeout(hideToast, kind === 'err' ? 7000 : 3200);
}
const flashHtml = () => '';
const dn = d => d ? (d.nickname || d.name || '?') : '?';          // a driver's display name (nickname wins)
/* short-lived cache for the heavy standings/points queries (cleared after any change) */
const QC = new Map();
function invalidate() { QC.clear(); S.racesAt = 0; }
async function qc(key, fn, ttl = 20000) {
  const hit = QC.get(key); if (hit && Date.now() - hit.t < ttl) return hit.v;
  const v = await fn(); if (v && !v.error) QC.set(key, { t: Date.now(), v }); return v;
}
/* ---------- Team Names and logos (per league; a league admin switches them on) ---------- */
const teamsOn = () => !!S.league?.use_team_names;
async function loadTeams() {
  S.teams = {}; S.myTeams = {}; S.myLeagueIds = [];
  try {
    if (S.me) {
      const [mm, mine] = await Promise.all([S.sb.from('league_members').select('league_id').eq('user_id', S.me.user_id), S.sb.from('league_teams').select('league_id,team_name,logo').eq('user_id', S.me.user_id)]);
      S.myLeagueIds = (mm.data || []).map(x => x.league_id); (mine.data || []).forEach(t => { S.myTeams[t.league_id] = t; });
    }
    if (!teamsOn() || !S.leagueId) return;
    const r = await qc('teams:' + S.leagueId, () => S.sb.from('league_teams').select('user_id,team_name,logo').eq('league_id', S.leagueId), 300000);
    (r.data || []).forEach(t => { S.teams[t.user_id] = t; });
  } catch (e) { /* team names are a nicety; never get in the way */ }
}
const tmName = (id, fb) => (teamsOn() && S.teams?.[id]?.team_name) || fb;
/* round logo thumbnail (a soft circle with the first letter when no logo has been added yet) */
const tmFace = (id, name, size = 26) => {
  if (!teamsOn()) return '';
  const t = S.teams?.[id], nm = (t?.team_name || name || '?').trim();
  const inner = t?.logo ? `<img src="${esc(t.logo)}" alt="" style="display:block;width:100%;height:100%;object-fit:cover">` : `<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-weight:700;font-size:${Math.round(size * .45)}px;color:var(--mute)">${esc(nm.charAt(0).toUpperCase())}</span>`;
  return `<span class="face" style="width:${size}px;height:${size}px;--tc:var(--line)" aria-hidden="true">${inner}</span>`;
};
/* preview in the team pop-up */
function teamPreview() {
  const box = $('#tm-prev'), v = $('#tm-logo')?.value || ''; if (!box) return;
  box.innerHTML = v ? `<img src="${esc(v)}" alt="" style="display:block;width:100%;height:100%;object-fit:cover">` : `<span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-size:12px;color:var(--mute);text-align:center;padding:6px">no logo</span>`;
}
/* cut a chosen picture into a small circle (centre crop) and return it as a small image address */
async function circleLogo(file) {
  const bmp = await new Promise((ok, no) => { const u = URL.createObjectURL(file), im = new Image(); im.onload = () => { URL.revokeObjectURL(u); ok(im); }; im.onerror = () => { URL.revokeObjectURL(u); no(new Error('That file could not be read as a picture.')); }; im.src = u; });
  for (const px of [128, 96, 72]) {
    const c = document.createElement('canvas'); c.width = c.height = px; const g = c.getContext('2d');
    const side = Math.min(bmp.naturalWidth, bmp.naturalHeight), sx = (bmp.naturalWidth - side) / 2, sy = (bmp.naturalHeight - side) / 2;
    g.beginPath(); g.arc(px / 2, px / 2, px / 2, 0, Math.PI * 2); g.closePath(); g.clip();
    g.drawImage(bmp, sx, sy, side, side, 0, 0, px, px);
    let url = c.toDataURL('image/webp', 0.85); if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/png');
    if (url.length <= 45000) return url;
  }
  throw new Error('That picture is too detailed to shrink small enough. Try a simpler one.');
}
/* a name cell: with Team Names on it gets the logo in front and the team name in place of the owner's name */
const tmCell = (id, name, tag = '') => teamsOn()
  ? `<span style="display:flex;align-items:center;gap:8px;min-width:0">${tmFace(id, name)}<span class="nm" style="min-width:0">${esc(tmName(id, name))}${tag}</span></span>`
  : `<span class="nm">${esc(name)}${tag}</span>`;
const loadTotals = sid => qc('tot:' + sid, () => S.sb.from('v_owner_season_totals').select('*').eq('season_id', sid).order('earned', { ascending: false }).order('display_name'));
async function run(fn, okText) {            // run a database call, show the result as a message
  try { const r = await fn(); invalidate(); if (r && r.error) throw r.error; if (okText) flash(okText, 'ok'); return r; }
  catch (e) { flash(e.message || String(e), 'err'); return null; }
}
function dialog(html) { const d = $('#dlg'); d.innerHTML = html; if (!d.open) d.showModal(); return d; }
function closeDialog() {
  const d = $('#dlg'), t = $('#toast'); const showing = !!t && t.matches && (() => { try { return t.matches(':popover-open'); } catch (e) { return false; } })();
  if (d.open) d.close();
  d.classList.remove('bare');
  if (t && t.parentNode === d) { document.body.appendChild(t); if (showing) { try { t.showPopover(); } catch (e) {} } }
}

/* ---------- boot ---------- */
async function boot() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
    $('#app').innerHTML = `<div class="center"><div class="h2">Almost there</div><div class="msg err">config.js is still empty. Open it, paste your Supabase URL and anon key between the quotes, and save.</div></div>`; return;
  }
  S.sb = supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } });
  const { data } = await S.sb.auth.getSession();
  S.session = data.session;
  S.sb.auth.onAuthStateChange((ev, sess) => {
    if (ev === 'PASSWORD_RECOVERY') S.recovery = true;
    const changed = (sess?.user?.id || null) !== (S.session?.user?.id || null);
    S.session = sess;
    if (changed || ev === 'PASSWORD_RECOVERY') { S.leaderChecked = false; S.me = null; S.season = null; S.seasonsLoaded = false; setTimeout(render, 0); }
  });
  window.addEventListener('hashchange', () => { parseHash(); render(); });
  parseHash(); await render();
  checkLeader();
  setInterval(tick, 30000);
  initSplash();
  if (window.splashReady) window.splashReady();
}
function parseHash() {
  const h = (location.hash || '#/home').replace('#/', '').split('/');
  S.tab = ['home', 'picks', 'race', 'money', 'rules', 'calendar', 'admin', 'profile', 'inbox', 'legal', 'recap'].includes(h[0]) ? h[0] : 'home';
  if (h[0] === 'admin' && ['owners', 'season', 'schedule', 'grid', 'sheets', 'picks', 'results', 'alerts', 'backup', 'leagues', 'users'].includes(h[1])) S.adminTab = h[1] === 'users' ? 'owners' : h[1];   // the old Users tab now lives inside Owners
}
function paintTime(el) {
  el.textContent = S.timeMode === 'date' ? fmt(el.dataset.dl, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : countdown(el.dataset.dl);
}
function tick() {
  document.querySelectorAll('[data-deadline]').forEach(el => el.textContent = countdown(el.dataset.deadline));
  document.querySelectorAll('[data-dl]').forEach(paintTime);
}
S.timeMode = localStorage.getItem('timeMode') === 'date' ? 'date' : 'count';
S.purseMode = localStorage.getItem('purseMode') === 'pct' ? 'pct' : 'usd';

async function loadMe() {
  const { data, error } = await S.sb.from('profiles').select('*').eq('user_id', S.session.user.id).maybeSingle();
  if (error) throw error;
  S.me = data;
  await Promise.all([loadFlags(), loadInbox(), loadHs(),
    S.sb.rpc('get_reminder_defaults').then(r => { S.leagueRemind = r.error ? [] : (r.data || []); }, () => { S.leagueRemind = []; })]);
  S.inboxUnread = (S.inbox || []).filter(x => x.id > Number(getFlag('inbox_seen') || 0)).length;
}
async function loadHs() {
  const { data } = await S.sb.from('app_meta').select('value').eq('key', 'headshot_pattern').maybeSingle();
  S.hsPattern = (data?.value || '').trim();
  setTimeout(warmHeadshots, 1500);
  if (S.me?.is_admin) { const b = await S.sb.from('app_meta').select('value').eq('key', 'last_backup').maybeSingle(); S.lastBackup = b.data?.value || null; }
}
async function loadSeason(force) {
  if (S.season && !force) return;
  const lg = await S.sb.from('leagues').select('*').order('id');
  S.leagues = lg.error ? [] : (lg.data || []);
  const savedL = Number(localStorage.getItem('leagueId'));
  S.leagueId = (S.leagues.find(l => l.id === savedL) || S.leagues[0] || {}).id || null;
  S.league = S.leagues.find(l => l.id === S.leagueId) || null;
  let sq = S.sb.from('seasons').select('*').order('year', { ascending: false });
  if (S.leagueId) sq = sq.eq('league_id', S.leagueId);
  const [mm, { data, error }] = await Promise.all([S.sb.from('league_members').select('league_id,role,permissions,group_id').eq('user_id', S.me.user_id), sq]);
  if (!mm.error) { S.lm = (mm.data || []).find(m => m.league_id === S.leagueId) || null; S.lmLoaded = true; } else { S.lm = null; S.lmLoaded = false; }
  if (error) throw error;
  S.seasons = data || [];
  const saved = Number(localStorage.getItem('seasonId'));
  S.season = S.seasons.find(s => s.id === saved) || S.seasons[0] || null;
  await loadRaces();
  await loadTeams();
}
async function loadRaces() {
  if (!S.season) { S.races = []; return; }
  if (S.racesAt && S.racesSeason === S.season.id && Date.now() - S.racesAt < 8000) return;   // fresh enough (cleared after any change)
  const [{ data, error }, oc] = await Promise.all([S.sb.from('races').select('*').eq('season_id', S.season.id).order('round'),
    S.sb.from('season_owners').select('owner_id', { count: 'exact', head: true }).eq('season_id', S.season.id)]);
  if (error) throw error;
  S.races = data || []; S.ownerCount = oc.count || 0; S.racesAt = Date.now(); S.racesSeason = S.season.id;
}

/* ---------- render ---------- */
async function render() {
  const app = $('#app');
  try {
    if (!S.session) return authView(app);
    if (S.recovery) return recoveryView(app);
    if (!S.me) await loadMe();
    if (!S.me) { app.innerHTML = `<div class="center"><div class="msg err">Your profile was not found. Sign out and back in.</div><button class="btn" data-act="signout">Sign out</button></div>`; return; }
    if (!S.me.approved) return pendingView(app);
    if (!S.season && !S.seasonsLoaded) { await loadSeason(); S.seasonsLoaded = true; }
    if (!(S.tab === 'admin' && S.adminTab === 'picks')) S.apUnlocked = false;
    let body = '';
    if (S.tab === 'home') body = await homeView();
    else if (S.tab === 'admin') { body = anyAdmin() ? await adminView() : soon('Admin'); if (anyAdmin() && !S.me.is_principal && !getFlag('admin_terms_v1') && !S.adminTermsShown) { S.adminTermsShown = true; setTimeout(() => dialog(`<div style="display:flex;flex-direction:column;gap:12px"><div class="h2">League administrator terms</div><div>Running a league means you agree to look after your members' privacy, to keep any money arrangements between your members (the app never handles money), to follow the laws where you live, and that the principal admin can step in to fix problems. 16 and 17 year olds need a parent or guardian's agreement.</div><a href="#/legal" data-act="closeDialogOnly" style="color:var(--amber)">More details</a><button class="btn" data-act="acceptAdminTerms">I agree</button></div>`), 400); } }
    else if (S.tab === 'profile') body = profileView();
    else if (S.tab === 'picks') body = await picksView();
    else if (S.tab === 'race') body = await raceView();
    else if (S.tab === 'inbox') body = await inboxView();
    else if (S.tab === 'legal') body = legalView();
    else if (S.tab === 'recap') body = await recapView();
    else if (S.tab === 'rules') body = await rulesView();
    else if (S.tab === 'calendar') body = await calendarView();
    else body = await moneyView();
    const tabs = [['home', 'Standings'], ['picks', 'Picks'], ['race', 'Race'], ['money', 'Money']];
    if (anyAdmin()) tabs.push(['admin', 'Admin']);
    app.innerHTML = `
      <div class="top"><div style="display:flex;align-items:center;gap:6px;min-width:0">
          <button class="iconbtn" data-act="menu" aria-label="Menu and seasons">${S.inboxUnread ? '<i class="ndot"></i>' : ''}<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
          <div class="brand"><img class="mark" src="icons/mark.png" alt="" width="26" height="31">${esc((S.leagues || []).length > 1 && S.league ? S.league.name : 'F1 League')}</div>
          ${S.season ? `<button class="seasonpill" data-act="menu" aria-label="Switch season">${S.season.year} <span aria-hidden="true">▾</span></button>` : ''}</div>
        <a class="iconbtn" href="#/profile" aria-label="Profile and settings"><svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8.5" r="3.6"/><path d="M4.8 20c.6-3.6 3.5-5.6 7.2-5.6s6.6 2 7.2 5.6"/></svg></a></div>
      ${S.league?.is_test ? '<div style="background:var(--amber);color:#111;text-align:center;font-weight:700;font-size:13px;padding:6px 10px">PRACTICE LEAGUE · nothing here is real. No emails or notifications are sent.</div>' : ''}
      ${S.preview ? `<div style="position:sticky;top:0;z-index:30;background:#7aa2d6;color:#111;font-size:13px;padding:7px 12px;display:flex;gap:10px;align-items:center;justify-content:space-between"><span><b>PREVIEW</b> · seeing the app as <b>${esc(S.preview.name)}</b> (${S.preview.scope === 'app' ? 'all leagues' : esc(S.league?.name || 'this league')}). Nothing you do here is saved.</span><button class="btn small" data-act="exitPreview" style="min-height:32px;white-space:nowrap">Exit preview</button></div>` : ''}
      <main>${body}</main>
      <nav class="tabs" aria-label="Main">${tabs.map(([k, l]) => `<a href="#/${k}" class="${S.tab === k ? 'on' : ''}">${svg(k)}${l}</a>`).join('')}</nav>`;
    tick(); initSortables(); applyViewOnly(); if (S.tab === 'profile') initPush();
    if (S.tab === 'calendar' && !S.calDone) { S.calDone = true; document.querySelector('.cal.next')?.scrollIntoView({ block: 'center' }); }
  } catch (e) {
    app.innerHTML = `<div class="center"><div class="msg err">${esc(e.message || e)}</div><button class="btn" data-act="reload">Try again</button></div>`;
  }
}
const soon = title => `<div class="card plain"><div class="h2">${esc(title)}</div><div class="muted">This screen arrives in the next build. Everything you need for sign-in, invites and season setup is working now.</div></div>`;

/* ---------- sign in / account ---------- */
function authView(app, mode = 'in') {
  const create = mode === 'create';
  app.innerHTML = `<div class="center">
    <div class="authlogo"><img src="icons/logo.png" alt="F1 Fantasy League" width="230" height="155"></div>
    <div class="seg" role="tablist"><a href="#" data-act="authmode" data-mode="in" class="${create ? '' : 'on'}">Sign in</a><a href="#" data-act="authmode" data-mode="create" class="${create ? 'on' : ''}">Create account</a></div>
    ${flashHtml()}
    <form data-form="${create ? 'signup' : 'signin'}" style="display:flex;flex-direction:column;gap:12px">
      ${create ? `<div class="field"><label for="a-name">Your name</label><input class="inp" id="a-name" name="name" autocomplete="name" placeholder="Shown to the other owners"></div>` : ''}
      <div class="field"><label for="a-email">Email</label><input class="inp" id="a-email" name="email" type="email" autocomplete="email" required></div>
      <div class="field"><label for="a-pw">Password</label><input class="inp" id="a-pw" name="password" type="password" minlength="6" autocomplete="${create ? 'new-password' : 'current-password'}" required></div>
      <button class="btn" type="submit">${create ? 'Create account' : 'Sign in'}</button>
    </form>
    ${create ? `<div class="muted small">Use the email address the admin invited. Anyone else will see a "not invited" screen.</div>` : `<a href="#" class="muted small" data-act="forgot">Forgot your password?</a>`}
    <div class="ver" style="text-align:center">${COPYRIGHT}</div></div>`;
  app.dataset.mode = mode;
}
function recoveryView(app) {
  app.innerHTML = `<div class="center"><div class="h2">Choose a new password</div>${flashHtml()}
    <form data-form="newpw" style="display:flex;flex-direction:column;gap:12px">
      <div class="field"><label for="np">New password</label><input class="inp" id="np" name="password" type="password" minlength="6" autocomplete="new-password" required></div>
      <button class="btn" type="submit">Save password</button></form></div>`;
}
function pendingView(app) {
  app.innerHTML = `<div class="center"><div class="authlogo"><img src="icons/logo.png" alt="F1 Fantasy League" width="230" height="155"></div>
    <div class="card plain"><div class="h2">Not invited yet</div>
    <div class="muted">You're signed in as ${esc(S.session.user.email)}, but this email isn't on the owner list. Ask the admin to invite this address, then reopen the app.</div>
    <button class="btn" data-act="reload">Check again</button><button class="btn ghost" data-act="signout">Sign out</button></div>
    <div class="ver" style="text-align:center">${COPYRIGHT}</div></div>`;
}

/* ---------- home: next race + standings ---------- */
function remindCard(m) {
  const lg = (S.leagueRemind || []).slice().sort((a, b) => b - a), own = Array.isArray(m.remind_hours), mine = new Set(m.remind_hours || []);
  return `<div class="card plain"><div class="h2">When to remind me</div>
    <div class="small muted">Reminders only go out if you haven't made all your picks yet, and they follow the email and push settings above.</div>
    <form data-form="remind" style="display:flex;flex-direction:column;gap:10px">
      <label class="check"><input type="radio" name="mode" value="league" ${own ? '' : 'checked'}> Use the league's schedule${lg.length ? ' (' + lg.map(hrsLabel).join(', ') + ' before)' : ''}</label>
      <label class="check"><input type="radio" name="mode" value="own" ${own ? 'checked' : ''}> Choose my own times</label>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 12px;${own ? '' : 'opacity:.5'}" id="ownhrs">${[72, 48, 24, 12, 6, 3, 2, 1].map(h => `<label class="check"><input type="checkbox" name="h${h}" ${mine.has(h) ? 'checked' : ''}> ${hrsLabel(h)}</label>`).join('')}</div>
      <div class="small muted">With "my own times", tick none to get no reminders at all.</div>
      <button class="btn" type="submit">Save reminder times</button></form></div>`;
}
async function homeView() {
  const s = S.season;
  if (!S.guideChecked) { S.guideChecked = true; if (!getFlag('terms_v1')) setTimeout(() => openTerms(), 500); else if (guideDue()) setTimeout(() => openGuide(0), 700); }
  if (!s) return `<div class="card plain"><div class="h2">No season yet</div><div class="muted">${can('settings') ? 'Open Admin, then Season, to create the first season.' : 'The admin has not set up a season yet.'}</div>${can('settings') ? '<a class="btn" href="#/admin/season">Set up a season</a>' : ''}</div>`;
  const [tot, rp, so] = await Promise.all([
    loadTotals(s.id),
    qc('rpf:' + s.id, () => S.sb.from('v_owner_race_points').select('round,owner_id,payout').eq('season_id', s.id).eq('race_status', 'final')),
    S.sb.from('season_owners').select('owner_id').eq('season_id', s.id)
  ]);
  for (const r of [tot, rp, so]) if (r.error) throw r.error;
  S.seasonComplete = (tot.data || []).some(t => t.season_complete);
  await loadRaces();
  const gate = spoilerGate();   // spoiler protection: show standings as they were before the newest race
  if (gate) {
    const g0 = {}; rp.data.filter(r => r.round >= gate.round).forEach(r => g0[r.owner_id] = (g0[r.owner_id] || 0) + Number(r.payout));
    rp.data = rp.data.filter(r => r.round < gate.round);
    const adj = (tot.data || []).map(t => ({ ...t, earned: Number(t.earned) - (g0[t.owner_id] || 0) })).sort((x, y) => y.earned - x.earned || String(x.display_name).localeCompare(String(y.display_name)));
    adj.forEach((t, i) => { t.season_rank = i > 0 && adj[i - 1].earned === t.earned ? adj[i - 1].season_rank : i + 1; });
    tot.data = adj;
  }
  const next = S.races.find(r => !['final', 'cancelled'].includes(r.status));
  const lastRound = rp.data.reduce((m, r) => Math.max(m, r.round), 0);
  const gains = {}; rp.data.filter(r => r.round === lastRound).forEach(r => gains[r.owner_id] = Number(r.payout));
  const gv = Object.values(gains); const best = gv.length ? Math.max(...gv) : null; const avg = gv.length ? gv.reduce((a, b) => a + b, 0) / (so.data.length || 1) : 0;
  const purse = so.data.length * Number(s.buy_in) - (s.podium_prizes || []).reduce((a, b) => a + Number(b), 0);
  let card = '';
  if (next) {
    const pot = purse * Number(next.pot_pct) / 100;
    const open = next.status === 'open' && next.sheet_published;
    card = `<div class="card"><div class="eyebrow">Next race · Round ${next.round} of ${S.races.filter(r => r.status !== 'cancelled').length}</div>
      <div class="split"><div><div class="big">${esc(shortName(next.name))}</div>
        <div class="mono small muted" style="margin-top:6px">${next.race_start ? esc(fmt(next.race_start, { month: 'short', day: 'numeric' }).toUpperCase()) : ''}</div></div>
        <div style="text-align:right"><div class="eyebrow">Race pot</div><div class="mono" style="font-weight:700;font-size:26px">${next.pot_pct > 0 ? money(pot) : '—'}</div></div></div>
      <div class="split" style="align-items:center;border-top:1px solid var(--line);padding-top:10px">
        <span class="small muted">${next.pick_deadline ? 'Picks lock ' + esc(fmt(next.pick_deadline)) : 'Pick deadline not set'}</span>
        ${next.pick_deadline ? `<span class="pill" data-deadline="${esc(next.pick_deadline)}"></span>` : ''}</div>
      <a class="btn" href="#/picks">${open ? 'Edit your picks' : 'Picks open when the driver list is ready'}</a></div>`;
  } else card = `<div class="card plain"><div class="h2">${S.races.length ? 'Season complete' : 'No races yet'}</div><div class="muted">${S.races.length ? 'All races are finished.' : 'The schedule has not been added yet.'}</div>${S.races.length ? '<a class="btn" href="#/recap" style="margin-top:8px">See the season recap</a>' : ''}</div>`;
  buildChart(tot.data || [], rp.data);
  let notices = '';
  if (anyAdmin()) {
    const nt = await S.sb.from('app_notices').select('id,text,kind').eq('dismissed', false).order('at');
    if (!nt.error && nt.data.length) notices = nt.data.map(n => `<div class="card" style="border-top-color:var(--green)"><div class="eyebrow">Heads up · admin</div><div>${esc(n.text)}</div>
      <div class="rowbtns"><a class="btn small" href="#/admin/${n.kind === 'drivers' ? 'grid' : 'schedule'}">Open it</a><button class="btn small ghost" data-act="dismissNotice" data-id="${n.id}">Dismiss</button></div></div>`).join('');
  }
  const prevRank = {}; if (lastRound > 1) { const pe = (tot.data || []).map(t => [t.owner_id, Number(t.earned) - (gains[t.owner_id] ?? 0)]).sort((a, b) => b[1] - a[1]); pe.forEach(([id, v], i) => { prevRank[id] = i > 0 && pe[i - 1][1] === v ? prevRank[pe[i - 1][0]] : i + 1; }); }
  const rows = (tot.data || []).map((t, i) => {
    const you = t.owner_id === S.me.user_id; const g = gains[t.owner_id] ?? 0; const mv = prevRank[t.owner_id] ? prevRank[t.owner_id] - t.season_rank : 0;
    const col = lastRound === 0 ? '' : (best !== null && g === best && g > 0) ? 'var(--purple)' : g > avg ? 'var(--green)' : 'var(--mute)';
    return `<div class="tr tap${you ? ' you' : ''}" data-act="ownerCard" data-id="${t.owner_id}" data-name="${esc(t.display_name)}" role="button" tabindex="0"><span class="posw"><span class="pos${t.season_rank <= 3 ? ' top' : ''}">${t.season_rank}</span>${mvHtml(mv).replace(/ in the F1 standings since last race/, ' places in the standings since last race')}</span>
      ${tmCell(t.owner_id, t.display_name, you ? '<span class="tag">YOU</span>' : '')}
      <span class="num">${money(t.earned)}</span><span class="num" style="font-size:12px;color:${col}">${lastRound ? '+' + g.toFixed(2) : ''}</span></div>`;
  }).join('');
  const nudge = pushSupported() && !S.me.notify_push && Notification.permission !== 'denied' && localStorage.getItem('pushNudge') !== '1'
    ? `<div class="card" style="border-top-color:var(--amber)"><div class="eyebrow">Never miss a deadline</div><div>Get a reminder on this device before picks lock.</div>
        <div class="rowbtns"><button class="btn small" data-act="pushOn">Turn on reminders</button><button class="btn small ghost" data-act="nudgeLater">Not now</button></div></div>` : '';
  const live = S.races.filter(r => r.status !== 'cancelled'), sumPct = f => live.filter(f).reduce((a, r) => a + Number(r.pot_pct), 0);
  const isPaid = r => r.status === 'final' && !(gate && r.id === gate.id), paidP = sumPct(isPaid), restP = sumPct(r => !isPaid(r));
  const paid = purse * paidP / 100, rest = purse * restP / 100, paidW = paidP + restP > 0 ? Math.round(100 * paidP / (paidP + restP)) : 0;
  const potCard = live.length && purse > 0 ? `<div class="card plain" style="gap:8px"><div class="eyebrow">Race pots${lastRound ? ' · after round ' + lastRound : ''}</div>
      <div class="split" style="align-items:flex-end"><div><div class="mono" style="font-size:24px;font-weight:700;color:var(--green)">${money(paid)}</div><div class="small muted">paid out so far</div></div>
        <div style="text-align:right"><div class="mono" style="font-size:24px;font-weight:700">${money(rest)}</div><div class="small muted">still to be won</div></div></div>
      <div class="meter" aria-hidden="true"><i style="width:${paidW}%"></i></div></div>` : '';
  let missed = '';
  if (!S.me.notify_push && !S.me.notify_email) {
    await loadInbox(); const seen = Number(getFlag('inbox_seen') || 0), m = S.inbox.filter(x => x.id > seen);
    if (m.length) missed = `<div class="card" style="border-top-color:var(--amber)"><div class="eyebrow">${m.length === 1 ? 'New notification' : 'Missed notifications'}</div>
      <div><b>${m.length === 1 ? esc(m[0].title) : 'You have ' + m.length + ' missed notifications'}</b></div>
      <div class="small muted">Your push and email alerts are off, so they are kept here instead.</div>
      <div class="rowbtns"><a class="btn small" href="#/inbox">${m.length === 1 ? 'View' : 'View them all'}</a><button class="btn small ghost" data-act="inboxDismiss">Dismiss</button></div></div>`;
  }
  return `${gate ? gateView(gate) : ''}${missed}${nudge}${notices}${card}${potCard}
    <div class="sect"><span class="h2">Season standings</span><span class="mono small muted">${lastRound ? '' : 'NO RACES YET'}</span></div>
    <div class="list stand"><div class="tr hdr eyebrow"><span></span><span></span><span class="num">To date</span><span class="num">Last race</span></div>${rows || '<div class="muted" style="padding:12px 4px">No owners in this season yet.</div>'}</div>
    ${S.chart && S.chart.rounds.length ? `<div class="sect"><span class="h2">Race by race</span><span class="mono small muted">CUMULATIVE $ · TAP A RACE</span></div>
      <div class="card plain" style="padding:12px 10px 12px"><div id="chartbox">${chartHtml()}</div></div>` : ''}`;
}

/* ---------- standings chart (cumulative winnings per owner after each race) ---------- */
const CHART_COLORS = ['#E3BE55', '#5CC98E', '#B38DE3', '#5AA9E6', '#E0705F', '#4DD0C8', '#E58FB5', '#A3C95B', '#F0A04B', '#8F9BE8', '#C9A27A', '#7FD1F0', '#D96B8E', '#86B9A0', '#D4D46A', '#B0B7C3'];
function buildChart(totals, racePts) {
  const rounds = [...new Set(racePts.map(r => r.round))].sort((a, b) => a - b);
  const byOwner = {}; racePts.forEach(r => { (byOwner[r.owner_id] ||= {})[r.round] = Number(r.payout); });
  const alpha = [...totals].sort((a, b) => a.display_name.localeCompare(b.display_name));
  const colorOf = Object.fromEntries(alpha.map((t, i) => [t.owner_id, CHART_COLORS[i % CHART_COLORS.length]]));
  const series = totals.map(t => { let run = 0; return { id: t.owner_id, name: tmName(t.owner_id, t.display_name), color: colorOf[t.owner_id], you: t.owner_id === S.me.user_id, vals: rounds.map(rd => (run += (byOwner[t.owner_id]?.[rd] || 0))) }; });
  const names = rounds.map(rd => shortName(S.races.find(r => r.round === rd)?.name) || 'Round ' + rd);
  S.chart = { rounds, names, series, sel: null, hi: S.chart?.hi && series.find(x => x.id === S.chart.hi) ? S.chart.hi : null };
}
function chartGeom(c) {
  const W = 360, H = 250, L = 38, R = 12, T = 12, B = 24, n = c.rounds.length;
  const maxV = Math.max(1, ...c.series.flatMap(x => x.vals));
  const step = maxV <= 60 ? 10 : maxV <= 150 ? 25 : maxV <= 320 ? 50 : 100;
  const top = Math.ceil(maxV / step) * step;
  return { W, H, L, R, T, B, n, step, top, X: i => n === 1 ? (L + (W - L - R) / 2) : L + (W - L - R) * i / (n - 1), Y: v => T + (H - T - B) * (1 - v / top) };
}
function chartOverlay(c) {
  if (c.sel === null || c.sel === undefined) return '';
  const { W, H, L, R, T, B, X, Y } = chartGeom(c), x0 = X(c.sel), label = c.names[c.sel], w = label.length * 5.8 + 14, lx = Math.min(Math.max(x0 - w / 2, L), W - R - w);
  let out = `<line x1="${x0}" x2="${x0}" y1="${T}" y2="${H - B}" stroke="#E8EAED" stroke-width="1.2" stroke-dasharray="4 3"/>
    <rect x="${lx}" y="${T - 2}" width="${w}" height="16" rx="8" fill="#E8EAED"/><text x="${lx + w / 2}" y="${T + 9.5}" text-anchor="middle" style="fill:#1A1C20;font-weight:700;font-size:9.5px">${esc(label)}</text>`;
  const h = c.hi && c.series.find(x => x.id === c.hi);
  if (h) {
    const v = h.vals[c.sel], y0 = Y(v), t = '$' + v.toFixed(2), tw = t.length * 6 + 12, left = x0 > W / 2, tx = left ? x0 - 8 : x0 + 8, rx = left ? tx - tw : tx, ry = Math.min(Math.max(y0 - 24, T + 18), H - B - 16);
    out += `<circle cx="${x0}" cy="${y0}" r="5.5" fill="${h.color}" stroke="#E8EAED" stroke-width="2"/>
      <rect x="${rx}" y="${ry}" width="${tw}" height="16" rx="8" fill="${h.color}"/><text x="${rx + tw / 2}" y="${ry + 11.2}" text-anchor="middle" style="fill:#1A1C20;font-weight:700;font-size:10px">${t}</text>`;
  }
  return out;
}
function nudgeHtml() {
  const c = S.chart, sel = c.sel, h = c.hi && c.series.find(x => x.id === c.hi);
  const txt = sel === null || sel === undefined ? 'Drag across the chart, or use the arrows' : `${esc(c.names[sel])}${h ? ` · ${esc(h.name)} ${money(h.vals[sel])}` : ''}`;
  return `<button class="iconbtn sm" data-act="chartNudge" data-d="-1" aria-label="Previous race on the chart">‹</button><span class="small muted nudgetxt">${txt}</span><button class="iconbtn sm" data-act="chartNudge" data-d="1" aria-label="Next race on the chart">›</button>${sel === null || sel === undefined ? '' : '<button class="iconbtn sm" data-act="chartClear" aria-label="Clear the line">✕</button>'}`;
}
function chartHtml() {
  const c = S.chart; if (!c || !c.rounds.length) return '';
  const { W, H, L, R, T, B, n, step, top, X, Y } = chartGeom(c);
  let grid = '';
  for (let v = 0; v <= top; v += step) grid += `<line x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="#2E3238" stroke-width="1"/><text x="${L - 6}" y="${Y(v) + 3}" text-anchor="end">$${v}</text>`;
  const every = n > 16 ? 3 : n > 9 ? 2 : 1;
  let xl = ''; c.rounds.forEach((rd, i) => { if (i % every === 0 || i === n - 1) xl += `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${rd}</text>`; });
  const draw = x => {
    const dim = c.hi && c.hi !== x.id, w = c.hi === x.id ? 3.4 : x.you ? 3 : 1.8;
    const pts = x.vals.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' ');
    return `<g opacity="${dim ? 0.14 : 1}"><polyline points="${pts}" fill="none" stroke="${x.color}" stroke-width="${w}" stroke-linejoin="round" stroke-linecap="round"/>
      <circle cx="${X(n - 1)}" cy="${Y(x.vals[n - 1])}" r="${c.hi === x.id || x.you ? 4 : 2.8}" fill="${x.color}"/></g>`;
  };
  const order = [...c.series].sort((a, b) => (a.id === c.hi) - (b.id === c.hi) || (a.you - b.you));
  const chips = c.series.map(x => `<button class="chip${x.you ? ' you' : ''}${c.hi === x.id ? ' on' : ''}${c.hi && c.hi !== x.id ? ' dim' : ''}" style="--c:${x.color}" data-act="chartHi" data-id="${x.id}"><i></i>${esc(x.name)}</button>`).join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Cumulative winnings per owner after each race">${grid}${xl}
${order.map(draw).join('')}<g id="pickg">${chartOverlay(c)}</g></svg>
    <div class="nudge" id="chartnudge">${nudgeHtml()}</div>
    <div class="chips" style="padding:6px 4px 0">${chips}</div><div class="small muted" style="padding:6px 4px 0">Drag or tap the chart to see a race. Tap a name to highlight that line and see what they had.</div><div class="vfoot">${COPYRIGHT}</div>`;
}
function paintChartSel() {
  const g = document.getElementById('pickg'); if (g) g.innerHTML = chartOverlay(S.chart);
  const nl = document.getElementById('chartnudge'); if (nl) nl.innerHTML = nudgeHtml();
}
function chartIndexAt(e, sv) {
  const c = S.chart, { W, L, R, n } = chartGeom(c), r = sv.getBoundingClientRect(), x = (e.clientX - r.left) * W / r.width;
  return n === 1 ? 0 : Math.max(0, Math.min(n - 1, Math.round((x - L) / ((W - L - R) / (n - 1)))));
}
let chartDrag = false;
document.addEventListener('pointerdown', e => {
  const sv = e.target.closest && e.target.closest('svg.chart'); if (!sv || !S.chart) return;
  chartDrag = true; try { sv.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
  const i = chartIndexAt(e, sv); if (i !== S.chart.sel) { S.chart.sel = i; paintChartSel(); }
});
document.addEventListener('pointermove', e => {
  if (!chartDrag || !S.chart) return; const sv = document.querySelector('svg.chart'); if (!sv) return;
  const i = chartIndexAt(e, sv); if (i !== S.chart.sel) { S.chart.sel = i; paintChartSel(); }
});
['pointerup', 'pointercancel'].forEach(t => document.addEventListener(t, () => { chartDrag = false; }));

/* ---------- profile ---------- */
const TZ_LIST = ['Pacific/Honolulu', 'America/Anchorage', 'America/Vancouver', 'America/Los_Angeles', 'America/Edmonton', 'America/Denver', 'America/Phoenix', 'America/Winnipeg',
  'America/Chicago', 'America/Mexico_City', 'America/Toronto', 'America/New_York', 'America/Halifax', 'America/St_Johns', 'America/Sao_Paulo', 'Atlantic/Reykjavik', 'UTC', 'Europe/London',
  'Europe/Dublin', 'Europe/Lisbon', 'Europe/Paris', 'Europe/Berlin', 'Europe/Rome', 'Europe/Madrid', 'Europe/Amsterdam', 'Europe/Athens', 'Europe/Helsinki', 'Europe/Istanbul', 'Europe/Moscow',
  'Asia/Dubai', 'Asia/Karachi', 'Asia/Kolkata', 'Asia/Bangkok', 'Asia/Singapore', 'Asia/Hong_Kong', 'Asia/Shanghai', 'Asia/Tokyo', 'Asia/Seoul', 'Australia/Perth', 'Australia/Sydney', 'Pacific/Auckland'];
function tzLabel(tz, at = new Date()) {                          // e.g. "UTC−06:00 · CST · Winnipeg"
  const off = Math.round(tzOffsetMs(at, tz) / 60000), a = Math.abs(off);
  let abbr = ''; try { abbr = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'short' }).formatToParts(at).find(p => p.type === 'timeZoneName')?.value || ''; } catch (e) {}
  return `UTC${off < 0 ? '−' : '+'}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')} · ${abbr} · ${tz.split('/').pop().replace(/_/g, ' ')}`;
}
function tzOptions(selected) {
  const now = new Date(); const ok = [];
  for (const z of new Set([...TZ_LIST, selected].filter(Boolean))) { try { ok.push({ z, off: tzOffsetMs(now, z) }); } catch (e) {} }
  ok.sort((a, b) => a.off - b.off || a.z.localeCompare(b.z));
  return ok.map(({ z }) => `<option value="${esc(z)}" ${z === selected ? 'selected' : ''}>${esc(tzLabel(z, now))}</option>`).join('');
}
/* ---------- reminders (push) ---------- */
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64u = k => { const p = '='.repeat((4 - k.length % 4) % 4), b = atob((k + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(b, c => c.charCodeAt(0)); };
async function initPush() {
  const box = $('#pushbox'); if (!box) return;
  const test = `<button class="btn small ghost" data-act="testNotify">Send me a test reminder</button>`;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!pushSupported()) {
    box.innerHTML = `<div>${ios && !standalone ? 'On an iPhone, push works once the app is on your Home Screen: tap the Share button, choose <b>Add to Home Screen</b>, then open the app from there and come back to this page.' : "This browser can't do push reminders. Email reminders still work."}</div><div class="rowbtns">${test}</div>`; return;
  }
  let sub = null; try { sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); } catch (e) {}
  if (!$('#pushbox')) return;
  if (Notification.permission === 'denied') { $('#pushbox').innerHTML = `<div style="color:var(--amber)">Notifications are blocked for this app. Allow them in your phone or browser settings, then reload.</div><div class="rowbtns">${test}</div>`; return; }
  $('#pushbox').innerHTML = sub && S.me.notify_push
    ? `<div style="color:var(--green);font-weight:600">✓ Push is on for this device</div><div class="rowbtns">${test}<button class="btn small ghost" data-act="pushOff">Turn off</button></div>`
    : `<div class="rowbtns"><button class="btn small" data-act="pushOn">Turn on push for this device</button>${test}</div>`;
}
/* ---------- installing the app ---------- */
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); S.installEvt = e; if (S.tab === 'profile') render(); });
window.addEventListener('appinstalled', () => { S.installEvt = null; if (S.tab === 'profile') render(); });
const isStandalone = () => navigator.standalone || matchMedia('(display-mode: standalone)').matches;
function installCard() {
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent), android = /Android/.test(navigator.userAgent);
  let body;
  if (isStandalone()) body = '<div style="color:var(--green);font-weight:600">✓ Installed on this device</div>';
  else if (S.installEvt) body = '<div class="small muted">Add the app to your home screen so it opens full-screen, like any other app.</div><button class="btn" data-act="installApp">Install the app</button>';
  else if (ios) body = '<div class="small muted">In Safari, tap the <b>Share</b> button (the square with an arrow), then choose <b>Add to Home Screen</b>. Open the app from that icon from now on.</div>';
  else if (android) body = '<div class="small muted">Open your browser menu (the three dots) and tap <b>Install app</b> or <b>Add to Home screen</b>.</div>';
  else body = '<div class="small muted">In Chrome or Edge, click the install icon at the right end of the address bar, or open the browser menu and choose <b>Install F1 Fantasy League</b>.</div>';
  return `<div class="card plain"><div class="h2">Install the app</div>${body}<div class="rowbtns"><button class="btn small ghost" data-act="replaySplash">Replay the opening screen</button></div><div class="small muted">The opening screen plays when you open the app after being away for 20 minutes or more.</div></div>`;
}
/* "Your team" (Profile & settings): one line per league you play in that has Team Names switched on */
function teamCard() {
  const mine = (S.leagues || []).filter(l => l.use_team_names && (S.myLeagueIds || []).includes(l.id));
  if (!mine.length) return '';
  return `<div class="card plain"><div class="h2">Your team</div><div class="small muted">These leagues use Team Names. Your team name and logo replace your name on the standings and race pages.</div>
    ${mine.map(l => { const t = (S.myTeams || {})[l.id] || {};
      const face = t.logo ? `<span class="face" style="width:44px;height:44px;--tc:var(--line)"><img src="${esc(t.logo)}" alt="" style="display:block;width:100%;height:100%;object-fit:cover"></span>` : `<span class="face" style="width:44px;height:44px;--tc:var(--line)"><span style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-weight:700;color:var(--mute)">${esc((t.team_name || S.me.display_name || '?').charAt(0).toUpperCase())}</span></span>`;
      return `<div style="display:flex;align-items:center;gap:12px;padding:6px 0;border-top:1px solid var(--line)">${face}<div style="flex:1;min-width:0"><b>${esc(t.team_name || 'No team name yet')}</b><div class="small muted">${esc(l.name)}</div></div>
        <button class="btn small" data-act="teamEdit" data-league="${l.id}" data-user="${S.me.user_id}">${t.team_name || t.logo ? 'Edit' : 'Add'}</button></div>`; }).join('')}</div>`;
}
function profileView() {
  const m = S.me;
  return `${installCard()}${teamCard()}<div class="card plain" style="gap:6px"><div class="h2">New here?</div><div class="small muted">A 30-second tour of how the league works.</div><button class="btn small ghost" data-act="guidePreview" style="align-self:flex-start">Take the tour</button></div><div class="card plain"><div class="h2">Your profile</div>
    <form data-form="profile" style="display:flex;flex-direction:column;gap:12px">
      <div class="field"><label for="p-name">Display name</label><input class="inp" id="p-name" name="name" value="${esc(m.display_name)}" required></div>
      <div class="field"><label for="p-tz">Time zone (all times are shown in this)</label><select class="inp" id="p-tz" name="tz">${tzOptions(m.timezone)}</select></div>
      <label class="check"><input type="checkbox" name="email" ${m.notify_email ? 'checked' : ''}> Email me reminders and alerts</label>
      <div class="small muted">By turning on email or push, you're OK with getting reminders, results notices and league announcements from this app. You can switch it off any time here.</div>
      <label class="check"><input type="checkbox" name="results" ${m.notify_results ? 'checked' : ''}> Tell me when race results are posted</label>
      <label class="check"><input type="checkbox" name="spoiler" ${m.spoiler_guard ? 'checked' : ''}> Spoiler protection: hide the latest race's results until I tap "Reveal"</label>
      <div class="small muted" style="margin-top:-4px">Your picks and earlier races stay visible. The "results posted" alert never includes points.</div>
      <button class="btn" type="submit">Save</button></form></div>
    <div class="card plain"><div class="h2">Reminders &amp; alerts</div>
      <div class="small muted">You get a nudge before picks lock if you haven't made all of them yet. If you tick "Tell me when race results are posted", you also get a short message with your points and standing once the results are in. Email is the first checkbox above. Push pops up on your phone and is set up per device.</div>
      <div id="pushbox" class="small muted">Checking this device…</div></div>
    ${remindCard(m)}
    <div class="card plain"><div class="muted small">Signed in as ${esc(S.session.user.email)}</div>
      <button class="btn ghost" data-act="signout">Sign out</button></div>`;
}

/* ---------- admin ---------- */
async function adminView() {
  const tabList = [['owners', 'Owners'], ['season', 'Season'], ['schedule', 'Races'], ['grid', 'Grid'], ['sheets', 'Multipliers'], ['picks', 'Picks'], ['results', 'Results'], ['alerts', 'Alerts']]
    .filter(([k]) => k === 'owners' ? (canView('owners') || canView('users')) : canView(ADMIN_TAB_PERM[k])).concat(isPrin() ? [['leagues', 'Leagues']] : []).concat(isAdm() ? [['backup', 'Backup']] : []);
  if (!tabList.some(([k]) => k === S.adminTab) && tabList.length) S.adminTab = tabList[0][0];
  const t = S.adminTab;
  const seg = `<div class="seg" style="gap:2px">${tabList.map(([k, l]) => `<a href="#/admin/${k}" class="${t === k ? 'on' : ''}">${l}</a>`).join('')}</div>`;
  const need = ADMIN_TAB_PERM[t], viewOnly = t === 'owners' ? !(can('owners') || can('users')) : (!!need && !can(need));
  let body;
  try {
    body = t === 'owners' ? await ownersAdmin() : t === 'season' ? await seasonAdmin() : t === 'grid' ? await gridAdmin() : t === 'sheets' ? await sheetsAdmin() : t === 'picks' ? await picksAdmin() : t === 'results' ? await resultsAdmin() : t === 'alerts' ? await alertsAdmin() : t === 'backup' ? await backupAdmin() : t === 'leagues' ? await leaguesAdmin() : await scheduleAdmin();
  } catch (e) {
    if (!viewOnly) throw e;
    body = `<div class="card plain"><div class="muted">Part of this page is not available with view-only access.</div></div>`;
  }
  if (viewOnly) body = `<div data-viewonly="1"><div class="msg">View only: you can look at this page, but not change anything on it.</div>${body}</div>`;
  const stale = isAdm() && t !== 'backup' && (!S.lastBackup || (Date.now() - new Date(S.lastBackup)) > 14 * 864e5);
  const nudge = stale ? `<a href="#/admin/backup" class="msg" style="display:block;text-decoration:none;color:var(--text)">${S.lastBackup ? 'No backup for over 2 weeks.' : 'No backup has been downloaded yet.'} <b>Back up now →</b></a>` : '';
  return seg + nudge + body;
}
// turns everything inside a view-only area into look-but-don't-touch (the database refuses changes anyway)
function applyViewOnly() {
  document.querySelectorAll('[data-viewonly]').forEach(box => {
    box.querySelectorAll('button:not([data-keep]), input:not([data-keep]), select:not([data-keep]), textarea:not([data-keep])').forEach(el => { el.disabled = true; });
    box.querySelectorAll('[data-act]:not([data-keep])').forEach(el => { el.removeAttribute('data-act'); el.setAttribute('aria-disabled', 'true'); el.style.opacity = '.55'; });
    box.querySelectorAll('[data-grip]').forEach(el => el.removeAttribute('data-grip'));
    box.querySelectorAll('form').forEach(f => { f.removeAttribute('data-form'); f.addEventListener('submit', e => e.preventDefault()); });
    box.querySelectorAll('[data-change]:not([data-keep])').forEach(el => el.removeAttribute('data-change'));
  });
}

// ---- Backup tab
async function restoreChosen(inp) {
  const file = inp.files && inp.files[0]; inp.value = ''; if (!file) return;
  let j; try { j = JSON.parse(await file.text()); } catch (e) { flash('That file is not a league backup.', 'err'); return; }
  if (!j || j.app !== 'f1-fantasy-league' || !j.tables) { flash('That file is not a league backup.', 'err'); return; }
  S.restoreData = j;
  const t = j.tables, n = k => (t[k] || []).length, yrs = (t.seasons || []).map(x => x.year).join(', ') || '—';
  dialog(`<form data-form="restore" style="display:flex;flex-direction:column;gap:10px">
    <div class="h2">Restore this backup?</div>
    <div class="msg">Made ${esc(new Date(j.exported_at).toLocaleString())} · seasons ${esc(yrs)} · ${n('races')} races · ${n('picks')} picks · ${n('payments')} payments · ${n('profiles')} people</div>
    <div class="msg err" style="color:var(--text)">Everything currently in the league will be <b>replaced</b>. A safety copy of today's data downloads first.</div>
    <div class="field"><label for="rs-c">Type RESTORE to confirm</label><input class="inp" id="rs-c" name="confirm" autocomplete="off" autocapitalize="characters"></div>
    <div class="rowbtns"><button class="btn" type="submit" style="background:var(--danger)">Restore</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
}
const CSV_TABLES = ['drivers', 'seasons', 'season_scoring', 'season_owners', 'races', 'race_entries', 'sheet_rows', 'picks', 'results', 'fia_standings', 'driver_replacements', 'payments', 'season_adjustments', 'invites', 'profiles'];
function saveBlob(name, blob) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
}
const stamp = () => new Date().toISOString().slice(0, 16).replace(/[-:]/g, '').replace('T', '-');
function csvCell(v) { if (v === null || v === undefined) return ''; if (typeof v === 'object') v = JSON.stringify(v); v = String(v); return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; }
function toCsv(rows) {
  if (!rows || !rows.length) return '';
  const cols = [...rows.reduce((a, r) => { Object.keys(r).forEach(k => a.add(k)); return a; }, new Set())];
  return '\ufeff' + [cols.join(','), ...rows.map(r => cols.map(c => csvCell(r[c])).join(','))].join('\r\n');
}
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = u8 => { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function makeZip(files) {   // files: [{name, text}] -> Blob (stored, no compression)
  const enc = new TextEncoder(), parts = [], central = []; let off = 0;
  const d = new Date(), dt = ((d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()), tm = (d.getHours() << 11 | d.getMinutes() << 5 | d.getSeconds() >> 1);
  for (const f of files) {
    const nm = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
    const lh = new DataView(new ArrayBuffer(30)); lh.setUint32(0, 0x04034b50, true); lh.setUint16(4, 20, true); lh.setUint16(6, 0x0800, true); lh.setUint16(8, 0, true);
    lh.setUint16(10, tm, true); lh.setUint16(12, dt, true); lh.setUint32(14, crc, true); lh.setUint32(18, data.length, true); lh.setUint32(22, data.length, true); lh.setUint16(26, nm.length, true); lh.setUint16(28, 0, true);
    parts.push(lh.buffer, nm, data);
    const ch = new DataView(new ArrayBuffer(46)); ch.setUint32(0, 0x02014b50, true); ch.setUint16(4, 20, true); ch.setUint16(6, 20, true); ch.setUint16(8, 0x0800, true); ch.setUint16(10, 0, true);
    ch.setUint16(12, tm, true); ch.setUint16(14, dt, true); ch.setUint32(16, crc, true); ch.setUint32(20, data.length, true); ch.setUint32(24, data.length, true); ch.setUint16(28, nm.length, true); ch.setUint32(42, off, true);
    central.push(ch.buffer, nm); off += 30 + nm.length + data.length;
  }
  const csize = central.reduce((a, b) => a + (b.byteLength ?? b.length), 0);
  const end = new DataView(new ArrayBuffer(22)); end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true); end.setUint32(12, csize, true); end.setUint32(16, off, true);
  return new Blob([...parts, ...central, end.buffer], { type: 'application/zip' });
}
async function fetchBackup() {
  const r = await S.sb.rpc('export_backup'); if (r.error) throw r.error;
  S.lastBackup = new Date().toISOString(); return r.data;
}
async function backupAdmin() {
  if (!isAdm()) return `<div class="card plain muted">Only the main admin can use backups.</div>`;
  await loadHs();
  const lb = S.lastBackup ? new Date(S.lastBackup) : null;
  const days = lb ? Math.floor((Date.now() - lb) / 864e5) : null;
  return `<div class="card plain"><div class="h2">Back up the league</div>
      <div class="muted small">Downloads everything — seasons, races, picks, results, payments, owners — as one file you keep somewhere safe (Google Drive, email it to yourself). Your database is the only copy of this data, so do this now and then, especially before the season starts and after each round.</div>
      <div class="msg ${lb && days < 14 ? 'ok' : ''}" role="status">${lb ? `Last backup: ${esc(lb.toLocaleString())} (${days === 0 ? 'today' : days + ' day' + (days === 1 ? '' : 's') + ' ago'}).` : 'No backup has been downloaded yet.'}</div>
      <button class="btn" data-act="dlBackup">Download backup file</button></div>
    <div class="card plain"><div class="h2">Spreadsheet copy</div>
      <div class="muted small">A zip of simple spreadsheet files (CSV), one per table, that opens in Excel or Google Sheets. For looking at your data — it can't be used to restore.</div>
      <button class="btn ghost" data-act="dlCsv">Download spreadsheets (zip)</button></div>
    <div class="card plain"><div class="h2">Restore from a backup</div>
      <div class="muted small">Replaces <b>everything</b> in the league with the contents of a backup file. Your current data is downloaded first as a safety copy. Owners' sign-in accounts are not touched, so restore into the same project the backup came from.</div>
      <label class="btn ghost" style="display:flex;align-items:center;justify-content:center;cursor:pointer;margin-top:4px">Choose a backup file…<input type="file" accept=".json,application/json" data-change="restorefile" style="display:none"></label></div>`;
}

async function alertsAdmin() {
  if (!canView('settings')) return `<div class="card plain"><div class="muted">You need the settings permission to manage reminders.</div></div>`;
  const [a, q, an] = await Promise.all([S.sb.rpc('get_notify_admin'), S.sb.from('notification_queue').select('id,channel,kind,status,error,title,created_at,profiles(display_name)').order('id', { ascending: false }).limit(25), S.sb.from('announcements').select('id,title,body,created_at,push_count,email_count,nobody_count').order('id', { ascending: false }).limit(5)]);
  if (a.error) return `<div class="card plain"><div class="h2">Reminders</div><div class="msg err">${esc(a.error.message)}</div><div class="small muted">If this says a function does not exist, the v0.8 database step has not been run yet.</div></div>`;
  S.guideCard = `<div class="card plain"><div class="h2">Email replies</div><div class="small muted">Emails go out from the Pitwall address. When someone replies, it goes to the address below${S.league ? ' (for ' + esc(S.league.name) + ')' : ''}.</div>
    <form data-form="replyto" style="display:flex;flex-direction:column;gap:10px"><div class="field"><label for="rt-e">Reply-to email</label><input class="inp" id="rt-e" name="email" type="email" inputmode="email" value="${esc(S.league?.admin_email || '')}" placeholder="you@example.com"></div><button class="btn small" type="submit" style="align-self:flex-start">Save</button></form></div>`;
  const c = a.data, hrs = new Set(c.remind_hours || []), url = c.app_url || (location.origin + location.pathname.replace(/index\.html$/, ''));
  const stPill = st => st === 'sent' ? '<span class="pill green">SENT</span>' : st === 'failed' ? '<span class="pill" style="color:var(--danger)">FAILED</span>' : st === 'skipped' ? '<span class="pill grey">SKIPPED</span>' : '<span class="pill grey">WAITING</span>';
  const lbl = hrsLabel;
  const log = (q.data || []).map(r => `<div class="small" style="display:flex;gap:8px;justify-content:space-between;align-items:center;padding:4px 0;border-top:1px solid var(--line)">
      <div style="min-width:0"><b>${esc(r.profiles?.display_name || '?')}</b> · ${esc(r.channel)}${r.kind === 'test' ? ' · test' : ''}<div class="muted" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(r.error || r.title)}</div></div>
      <div style="text-align:right;white-space:nowrap">${stPill(r.status)}<div class="mono muted" style="font-size:11px">${esc(fmt(r.created_at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</div></div></div>`).join('');
  const anLog = (an.data || []).map(x => `<div class="small" style="padding:6px 0;border-top:1px solid var(--line)"><b>${esc(x.title)}</b> <span class="muted">· ${esc(fmt(x.created_at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span>
      <div class="muted">${esc(x.body)}</div><div class="muted mono" style="font-size:11px">${x.push_count} push · ${x.email_count} email${x.nobody_count ? ' · ' + x.nobody_count + ' owner(s) had both off' : ''}</div></div>`).join('');
  await loadRaces();
  const nr = S.races.find(r => r.status === 'open' && r.pick_deadline && new Date(r.pick_deadline) > new Date());
  let nudgeCard = '';
  if (nr) {
    const ps = await S.sb.from('v_pick_status').select('display_name,complete').eq('race_id', nr.id), miss = (ps.data || []).filter(x => !x.complete).map(x => x.display_name).sort();
    nudgeCard = `<div class="card plain"><div class="h2">Nudge owners to pick</div>
      <div class="small muted">${esc(shortName(nr.name))} · picks lock ${esc(fmt(nr.pick_deadline))}. ${miss.length ? `<b>${miss.length} owner(s) still to finish:</b> ${esc(miss.join(', '))}.` : 'Everyone has made their picks.'}</div>
      <button class="btn" data-act="nudge" data-id="${nr.id}" ${miss.length ? '' : 'disabled'}>Send a reminder to ${miss.length} owner(s)</button>
      <div class="small muted">Goes by each owner's own push/email settings and always lands in their in-app notifications. Can be sent once every 30 minutes.</div></div>`;
  }
  const annCard = nudgeCard + `<div class="card plain"><div class="h2">Announcement to ${esc(S.league?.name || 'all owners')}</div>
    <div class="muted small">Sends a message to every owner by whatever they have switched on: push to their phones, email to their address. Owners with both turned off won't receive it.${an.error ? ' <b style="color:var(--amber)">Run the v0.15 database step first.</b>' : ''}</div>
    <form data-form="announce" style="display:flex;flex-direction:column;gap:10px">
      <div class="field"><label for="an-t">Title</label><input class="inp" id="an-t" name="title" maxlength="80" placeholder="e.g. Abu Dhabi results are in" required></div>
      <div class="field"><label for="an-b">Message</label><textarea class="inp" id="an-b" name="body" rows="4" maxlength="500" placeholder="Keep it short. Up to 500 characters." required></textarea></div>
      <button class="btn" type="submit">Send to all owners</button></form>
    ${anLog ? `<div class="small muted" style="margin-top:4px">Recent announcements</div>${anLog}` : ''}</div>`;
  if (!(isPrin() || isAdm())) return `${annCard}${S.guideCard}`;
  return `${annCard}${S.guideCard}<div class="card plain"><div class="h2">Pick reminders</div>
    <div class="muted small">Every 5 minutes the app checks each open race. Owners who haven't made all their picks get a reminder at each time below. If a time has already passed when the sheet opens, they get just the closest one. Owners can choose their own times in Profile &amp; settings; these are the default for anyone who hasn't.</div>
    <form data-form="alerts" style="display:flex;flex-direction:column;gap:12px">
      <div class="field"><span class="lbl">Remind them this long before the deadline</span>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:0 12px">${[72, 48, 24, 12, 6, 3, 2, 1].map(h => `<label class="check"><input type="checkbox" name="h${h}" ${hrs.has(h) ? 'checked' : ''}> ${lbl(h)}</label>`).join('')}</div></div>
      <div class="field"><label for="al-url">App web address (used for the link in emails)</label><input class="inp" id="al-url" name="url" type="url" value="${esc(url)}" placeholder="https://yourname.github.io/f1-league/"></div>
      <button class="btn" type="submit">Save</button></form></div>
    <div class="card plain"><div class="h2">Who will be reminded</div>
      <div style="display:flex;flex-direction:column;gap:6px">${[['Owners (approved)', c.owners], ['With push on a device', c.push_owners], ['With email switched on', c.email_owners], ['Waiting to send', c.pending]].map(([l, v]) => `<div class="split small"><span class="muted">${l}</span><span class="mono">${esc(v)}</span></div>`).join('')}</div>
      <div class="rowbtns"><button class="btn small ghost" data-act="remindNow">Check and send now</button><button class="btn small ghost" data-act="testNotify">Send me a test</button></div>
      <div class="small muted">"Check and send now" does what the 5-minute check does, so it only sends to owners who are due a reminder.</div></div>
    <div class="card plain"><div class="h2">Recent messages</div>${log || '<div class="small muted">Nothing sent yet.</div>'}
      <div class="small muted">"Skipped · Email is not set up yet" means the email password step from the setup notes is still to do. Push works without it.</div></div>`;
}
/* ---------- Owners tab: people, allow list, placeholders and privilege groups, all in one place ---------- */
const groupSummary = g => { const e = [], v = []; PERMS.forEach(([k, l]) => { if (g.perms?.[k] === 'edit') e.push(l); else if (g.perms?.[k] === 'view') v.push(l); });
  return (e.length ? `<div class="small"><b>Can change:</b> ${esc(e.join(', '))}</div>` : '') + (v.length ? `<div class="small"><b>View only:</b> ${esc(v.join(', '))}</div>` : '') + (!e.length && !v.length ? '<div class="small muted">No admin tools.</div>' : ''); };
const ufDefault = () => ({ league: String(S.leagueId || ''), year: '', group: '', q: '' });
/* a collapsible section (same look as the Rules page); remembers whether it was left open */
const peopleSect = (key, title, body, note = '') => `<details class="card plain rules" data-sec="${key}" style="padding:10px 14px" ${S.secOpen?.[key] ? 'open' : ''}><summary style="cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;min-height:40px">
    <span class="h2" style="margin:0">${title}${note ? ` <span class="small muted" style="font-weight:400">${note}</span>` : ''}</span><span class="chev muted" aria-hidden="true">▾</span></summary><div class="rbody" style="display:flex;flex-direction:column;gap:10px">${body}</div></details>`;
document.addEventListener('click', e => { document.querySelectorAll('details.kebab[open]').forEach(d => { if (!d.contains(e.target) || e.target.closest('.kmenu .btn')) d.open = false; }); }, true);
document.addEventListener('toggle', e => { const d = e.target; if (d && d.classList && d.classList.contains('kebab') && d.open) { const m = d.querySelector('.kmenu'); d.classList.remove('up'); if (m && m.getBoundingClientRect().bottom > window.innerHeight - 80) d.classList.add('up'); } }, true);
document.addEventListener('toggle', e => { const d = e.target; if (d && d.dataset && d.dataset.sec) (S.secOpen ||= {})[d.dataset.sec] = d.open; }, true);
async function ownersAdmin() {
  const cOwn = canView('owners'), cUsr = canView('users');
  if (!cOwn && !cUsr) return '<div class="card plain muted">You do not have the Owners or Users privilege.</div>';
  const lid = S.leagueId || 1;
  const [pr0, inv0, so, lmq, dr, gr] = await Promise.all([
    cOwn ? S.sb.from('profiles').select('*').order('display_name') : null,
    cOwn ? S.sb.from('invites').select('*').order('created_at') : null,
    cOwn && S.season ? S.sb.from('season_owners').select('owner_id').eq('season_id', S.season.id) : null,
    cOwn ? S.sb.from('league_members').select('user_id').eq('league_id', lid) : null,
    cUsr ? S.sb.rpc('admin_user_directory') : null,
    cUsr ? S.sb.from('privilege_groups').select('*').order('id') : null
  ]);
  for (const r of [pr0, inv0, so, lmq]) if (r && r.error) throw r.error;
  if (dr && dr.error) return `<div class="card plain"><div class="msg err">${esc(dr.error.message)}</div><div class="small muted">If this says a function does not exist, run the v0.27 database step.</div></div>`;
  if (gr && gr.error) throw gr.error;
  /* only this league's people (the principal admin also sees accounts still waiting for approval) */
  const inLg = new Set(((lmq && lmq.data) || []).map(x => x.user_id));
  const pr = { data: pr0 ? pr0.data.filter(p => inLg.has(p.user_id) || (!p.approved && isPrin())) : [] };
  const inv = { data: inv0 ? inv0.data.filter(i => (i.league_id || 1) === lid) : [] };
  if (cOwn) S.peopleCache = pr.data;
  const inSeason = new Set(((so && so.data) || []).map(r => r.owner_id));
  const pending = inv.data.filter(i => !i.claimed_by);
  const G = gr ? gr.data : [];
  let D;
  if (cUsr) {
    D = dr.data;
    if (S.preview) { const pv = S.preview, ed = pv.perms.users === 'edit', pl = S.league?.id;
      D = { ...D, principal: false, can_assign_app: ed && pv.scope === 'app',
        leagues: D.leagues.filter(l => pv.scope === 'app' || l.id === pl).map(l => ({ ...l, can_assign: ed })),
        users: pv.scope === 'app' ? D.users : D.users.filter(u => (u.leagues || []).some(l => l.league_id === pl)) }; }
  } else {   // Owners privilege only: this league's people, without emails or groups
    D = { principal: false, can_assign_app: false, leagues: [], years: [], users: pr.data.map(p => ({ user_id: p.user_id, display_name: p.display_name, email: null, is_principal: p.is_principal, is_placeholder: p.is_placeholder, approved: p.approved, app_group: null, _coadmin: p.is_admin, leagues: inLg.has(p.user_id) ? [{ league_id: lid, league: S.league?.name || '', group_id: null, years: [] }] : [] })) };
  }
  S.userDir = D; S.groups = G;
  const gname = id => G.find(g => g.id === id)?.name || 'Individual privileges';
  /* each group gets its own colour: Co-Admin purple, League Admin blue, User grey, any other group from a small palette */
  const PAL = ['#4fc3b0', '#e0a458', '#e07fa9', '#a3c45a'];
  const gcol = id => { const g = G.find(x => x.id === id); if (!g) return null; if (g.name === 'Co-Admin') return '#b58de0'; if (g.name === 'League Admin') return '#5aa9e6'; if (g.name === 'User') return null; return PAL[g.id % PAL.length]; };
  const gpill = id => { const c = gcol(id); return c ? `<span class="pill" style="background:${c};color:#111">${esc(gname(id))}</span>` : `<span class="pill grey">${esc(gname(id))}</span>`; };
  const ypills = ys => (ys || []).map(y => `<span class="pill" style="background:transparent;color:var(--text);box-shadow:inset 0 0 0 1px var(--line);font-weight:600;padding:2px 8px">${y}</span>`).join(' ');
  const f = S.uf || (S.uf = ufDefault());
  const match = u => {
    if (f.q && !((u.display_name || '') + ' ' + (u.email || '')).toLowerCase().includes(f.q.trim().toLowerCase())) return false;
    const ls = (u.leagues || []).filter(l => !f.league || String(l.league_id) === f.league);
    if (f.league && !ls.length && !(D.principal !== false && !u.approved && !(u.leagues || []).length)) return false;   // accounts waiting for approval always show for the principal admin
    if (f.year && !ls.some(l => (l.years || []).includes(+f.year))) return false;
    if (f.group === 'principal') return !!u.is_principal;
    if (f.group && !(u.app_group === +f.group || ls.some(l => l.group_id === +f.group))) return false;
    return true;
  };
  const shown = D.users.filter(match);
  const canAny = D.can_assign_app || D.leagues.some(l => l.can_assign);
  const row = (u, i) => {
    const me = u.user_id === S.me.user_id, ph = !!u.is_placeholder, prin = !!u.is_principal;
    const inHere = (u.leagues || []).some(l => l.league_id === lid);
    const badges = [prin ? '<span class="pill">PRINCIPAL ADMIN</span>' : '', u.app_group ? gpill(u.app_group) : '', u._coadmin && !prin ? '<span class="pill grey">CO-ADMIN</span>' : '', ph ? '<span class="pill grey">PLACEHOLDER</span>' : '', u.approved ? '' : '<span class="pill red">BLOCKED / NOT INVITED</span>'].filter(Boolean).join(' ');
    const lines = cUsr ? (u.leagues || []).filter(l => !f.league || String(l.league_id) === f.league)
      .map(l => `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:6px"><b class="small">${esc(l.league)}</b>${gpill(l.group_id)}${ypills(l.years)}</div>`).join('') : '';
    const btns = [];
    if (cOwn && S.season && inHere) btns.push(`<button class="btn small ${inSeason.has(u.user_id) ? '' : 'ghost'}" data-act="toggleSeason" data-id="${u.user_id}" data-in="${inSeason.has(u.user_id) ? 1 : 0}">${inSeason.has(u.user_id) ? 'In ' + S.season.year + ' ✓' : 'Add to ' + S.season.year}</button>`);
    if (cOwn && inHere && S.league?.use_team_names) btns.push(`<button class="btn small ghost" data-act="teamEdit" data-league="${lid}" data-user="${u.user_id}">Team</button>`);
    if (cOwn) btns.push(`<button class="btn small ghost" data-act="renameOwner" data-id="${u.user_id}" data-name="${esc(u.display_name)}">Rename</button>`);
    if (cOwn && inHere && !me && !ph && !prin) btns.push(`<button class="btn small ghost" data-act="removeFromLeague" data-id="${u.user_id}" data-name="${esc(u.display_name)}">Remove from league</button>`);
    if (cOwn && ph) btns.push(`<button class="btn small ghost" data-act="mergePh" data-id="${u.user_id}" data-name="${esc(u.display_name)}">Merge into…</button><button class="btn small danger" data-act="delPh" data-id="${u.user_id}" data-name="${esc(u.display_name)}">Delete</button>`);
    if (cOwn && !me && !ph && (isPrin() || isAdm())) btns.push(`<button class="btn small ghost" data-act="toggleApproved" data-id="${u.user_id}" data-ok="${u.approved ? 1 : 0}">${u.approved ? 'Block' : 'Approve'}</button>`);
    if (cUsr && canAny && !prin && !ph && !me) btns.push(`<button class="btn small ghost" data-act="manageUser" data-id="${u.user_id}">Manage</button>`);
    return `<div class="item" style="background:${i % 2 ? 'var(--row2)' : 'var(--row)'}"><div class="head"><div style="min-width:0"><b>${esc(u.display_name)}</b> ${me ? '<span class="muted small">(you)</span>' : ''} ${badges}
      ${u.email ? `<div class="small muted" style="overflow:hidden;text-overflow:ellipsis">${esc(u.email)}</div>` : ''}${u.app_group ? '<div class="small muted" style="margin-top:6px">All leagues</div>' : ''}${cUsr ? (lines || '<div class="small muted" style="margin-top:6px">Not in a league</div>') : ''}</div>
      ${btns.length ? `<details class="kebab"><summary aria-label="Actions for ${esc(u.display_name)}" title="Actions"><span aria-hidden="true">⋮</span></summary><div class="kmenu">${btns.join('')}</div></details>` : ''}</div></div>`;
  };
  const pr1 = D.users.find(u => u.is_principal);
  const countIn = g => D.users.reduce((n, u) => n + (u.app_group === g.id ? 1 : 0) + (u.leagues || []).filter(l => l.group_id === g.id).length, 0);
  const membersOf = g => D.users.flatMap(u => [].concat(u.app_group === g.id ? [{ u, ctx: 'All leagues', years: [] }] : [], (u.leagues || []).filter(l => l.group_id === g.id).map(l => ({ u, ctx: l.league, years: l.years })))).sort((a, b) => (a.u.display_name || '').localeCompare(b.u.display_name || ''));
  const memberList = g => { const m = membersOf(g); return m.length ? m.map(x => `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px;padding:6px 0;border-top:1px solid var(--line)"><b class="small">${esc(x.u.display_name)}</b>${x.u.is_placeholder ? '<span class="pill grey">PLACEHOLDER</span>' : ''}${x.u.approved ? '' : '<span class="pill red">BLOCKED</span>'}<span class="small muted">${esc(x.ctx)}</span>${ypills(x.years)}</div>`).join('') : '<div class="small muted" style="padding:6px 0">Nobody is in this group yet.</div>'; };
  const groupCard = g => `<div class="item"><div class="head"><div style="min-width:0"><b>${esc(g.name)}</b> <span class="pill grey">${g.scope === 'app' ? 'ALL LEAGUES' : 'PER LEAGUE'}</span>
      <div class="small muted">${esc(g.description)}</div></div><div style="display:flex;gap:6px">${isPrin() ? `<button class="btn small ghost" data-act="previewGroup" data-id="${g.id}" data-keep="1">Preview</button>` : ''}${D.principal ? `<button class="btn small ghost" data-act="editGroup" data-id="${g.id}">Edit</button>` : `<button class="btn small ghost" data-act="editGroup" data-id="${g.id}" data-keep="1">View</button>`}</div></div>
      <div style="margin-top:4px">${groupSummary(g)}<button type="button" class="ghost" data-act="toggleGroupUsers" data-id="${g.id}" data-keep="1" aria-expanded="${S.ugOpen?.[g.id] ? 'true' : 'false'}" style="background:none;border:0;padding:8px 0;color:var(--text);font-size:13px;text-decoration:underline dotted;cursor:pointer">${countIn(g)} assigned <span aria-hidden="true">${S.ugOpen?.[g.id] ? '▴' : '▾'}</span></button>
        <div id="gu-${g.id}" style="display:${S.ugOpen?.[g.id] ? 'block' : 'none'}">${memberList(g)}</div></div></div>`;
  const opt = (v, l, sel) => `<option value="${v}" ${String(sel) === String(v) ? 'selected' : ''}>${esc(l)}</option>`;
  const df = ufDefault(), filtered = f.q || f.year || f.group || f.league !== df.league;
  const filters = `<div class="card plain"><div class="h2">Find people</div>
      <div class="field"><label for="uf-q">Name${cUsr ? ' or email' : ''}</label><input class="inp" id="uf-q" data-keep="1" value="${esc(f.q)}" data-change="ufilter" data-key="q" placeholder="Search"></div>
      ${cUsr ? `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(130px,1fr));gap:8px">
        <div class="field"><label for="uf-l">League</label><select class="inp" id="uf-l" data-keep="1" data-change="ufilter" data-key="league">${opt('', 'All leagues', f.league)}${D.leagues.map(l => opt(l.id, l.name, f.league)).join('')}</select></div>
        <div class="field"><label for="uf-y">Year</label><select class="inp" id="uf-y" data-keep="1" data-change="ufilter" data-key="year">${opt('', 'Any year', f.year)}${D.years.map(y => opt(y, y, f.year)).join('')}</select></div>
        <div class="field"><label for="uf-g">Group</label><select class="inp" id="uf-g" data-keep="1" data-change="ufilter" data-key="group">${opt('', 'Any group', f.group)}${opt('principal', 'Principal Admin', f.group)}${G.map(g => opt(g.id, g.name, f.group)).join('')}</select></div></div>` : ''}
      ${filtered ? '<button class="btn small ghost" data-keep="1" data-act="ufClear" style="align-self:flex-start">Clear filters</button>' : ''}</div>`;
  const people = `${filters}
    <div class="sect"><span class="h2">Owners (${shown.length}${shown.length !== D.users.length ? ' of ' + D.users.length : ''})</span><span class="small muted">${[S.season && cOwn ? inSeason.size + ' in ' + S.season.year : '', cUsr ? (canAny ? 'Tap Manage to change a group' : 'Groups: view only') : ''].filter(Boolean).join(' · ')}</span></div>
    <div class="list" id="ulist">${shown.map(row).join('') || '<div class="muted" style="padding:8px 4px">Nobody matches those filters.</div>'}</div>`;
  /* sections */
  const pend = pending.map(i => `<div class="item"><div class="head"><div><b>${esc(i.display_name)}</b><div class="muted small">${esc(i.email)} · on the allow list, not signed up yet</div></div>
      <button class="btn small ghost" data-act="cancelInvite" data-email="${esc(i.email)}">Cancel</button></div></div>`).join('');
  const allowBody = `<div class="muted small"><b>Step 1.</b> Add their name (exactly as it should appear) and email to the allow list. This does not send them anything. When they create an account with that email, they're approved automatically and join this league only.</div>
      <form data-form="invite" style="display:flex;flex-direction:column;gap:10px">
        <div class="field"><label for="i-name">Name</label><input class="inp" id="i-name" name="name" placeholder="Connor H." required></div>
        <div class="field"><label for="i-email">Email</label><input class="inp" id="i-email" name="email" type="email" required></div>
        ${S.season ? `<label class="check"><input type="checkbox" name="addSeason" checked> Add to the ${S.season.year} season</label>` : ''}
        <button class="btn" type="submit">Add to allow list</button></form>
      <div class="sharebox"><div class="muted small"><b>Step 2.</b> Send them the app link and sign-up instructions, by text, email or any app on your phone.</div>
        <button class="btn sharebtn" data-act="shareLink">Send the app link</button></div>
      ${pending.length ? `<div class="sect"><span class="h2">Waiting to sign up (${pending.length})</span></div><div class="list">${pend}</div>` : ''}`;
  const phBody = `<div class="muted small">Stand-in owners for testing or for people who haven't signed up yet. Nobody can sign in as one. Later, use <b>Merge into…</b> on their card to move a placeholder's picks and money into the real person's account, or delete it.</div>
      <form data-form="addph" style="display:flex;gap:10px;align-items:flex-end"><div class="field" style="flex:1"><label for="ph-n">Name</label><input class="inp" id="ph-n" name="name" placeholder="Aaron Wanamaker" required></div><button class="btn" type="submit">Add</button></form>
      ${pr.data.some(p => p.is_placeholder) ? '<button class="btn danger" data-act="delAllPh">Delete all placeholders…</button>' : ''}`;
  const prinBody = `<div class="small muted"><b>${esc(pr1?.display_name || 'Not found')}</b> always has full access to everything. No other admin can remove, block or limit the principal admin.</div>
      ${D.principal ? '<button class="btn small ghost" data-act="xferStart" style="align-self:flex-start">Transfer principal admin…</button>' : ''}`;
  const groupsBody = `${D.principal ? '<button class="btn small" data-act="editGroup" data-id="new" style="align-self:flex-start">New group</button>' : ''}
    <div class="list">${G.map(groupCard).join('')}</div>
    <div class="small muted">Groups decide what someone can open and change in Admin. "View only" lets them look at a page without changing anything. ${D.principal ? 'Only you can edit groups.' : 'Only the principal admin can edit groups.'}</div>`;
  return (cOwn ? peopleSect('allow', 'Allow an owner to join', allowBody, pending.length ? `· ${pending.length} waiting` : '') : '')
    + people
    + (cOwn ? peopleSect('ph', 'Placeholder owners', phBody, pr.data.some(p => p.is_placeholder) ? `· ${pr.data.filter(p => p.is_placeholder).length}` : '') : '')
    + (cUsr ? peopleSect('prin', 'Principal admin', prinBody) + peopleSect('groups', 'Privilege groups', groupsBody, `· ${G.length}`) : '');
}

async function seasonAdmin() {
  if (!canView('settings')) return '<div class="card plain muted">You do not have the Season settings privilege.</div>';
  const s = S.season;
  const yearNext = (S.seasons[0]?.year || new Date().getFullYear()) + (S.seasons.length ? 1 : 0);
  const create = `<div class="card plain"><div class="h2">${s ? 'Start another season' : 'Create the first season'}</div>
    <form data-form="newseason" style="display:flex;gap:10px;align-items:flex-end">
      <div class="field" style="flex:1"><label for="ns-y">Year</label><input class="inp" id="ns-y" name="year" type="number" value="${yearNext}" min="2020" max="2100" required></div>
      <button class="btn" type="submit">Create</button></form></div>`;
  if (!s) return create;
  const pc = await S.sb.from('v_pot_check').select('*').eq('season_id', s.id).maybeSingle();
  const pot = pc.data;
  const potTxt = !pot ? 'No races yet' : pot.ok ? `Pots add up to 100% across ${pot.races} races ✓` : `Pots total ${Number(pot.total_pct).toFixed(4)}% across ${pot.races} races`;
  const mins = (() => { const v = String(s.pick_deadline_before_fp1 || '00:00:00'); const m = v.match(/(\d+):(\d+)/); return m ? (+m[1]) * 60 + (+m[2]) : 0; })();
  const pod = (s.podium_prizes && s.podium_prizes.length) ? s.podium_prizes : [60, 30, 10];
  const mults = (s.multipliers && s.multipliers.length) ? s.multipliers : [];
  await loadRaces();
  const unplayed = S.races.filter(r => ['scheduled', 'open', 'locked', 'results_pending'].includes(r.status));
  S.scoring = null; const scq = await loadScoring(), spc = scq.sprint || {}, rcs = scq.race || {};
  const sprintCard = `<div class="card plain"><div class="h2">Sprint races</div>
    <div class="muted small">Optional. On sprint weekends every owner picks one of their drivers as a Sprint Pick. That driver also scores in the Saturday sprint, with the points below times the multiplier. Mark which weekends are sprints under Races, then Edit (a calendar load marks them for you).</div>
    <form data-form="sprint" style="display:flex;flex-direction:column;gap:12px">
      <label class="check"><input type="checkbox" name="en" ${spc.enabled ? 'checked' : ''}> Score sprint races this season</label>
      <div class="field"><span class="lbl">Where sprint prize money comes from</span>
        <label class="check"><input type="radio" name="mode" value="combined" ${spc.pot_mode === 'separate' ? '' : 'checked'}> Added to the weekend pot (sprint points count with the race points)</label>
        <label class="check"><input type="radio" name="mode" value="separate" ${spc.pot_mode === 'separate' ? 'checked' : ''}> Its own sub-pot, carved out of the weekend pot</label></div>
      <div class="field"><label for="sp-pct">Sub-pot size (% of the weekend pot, only used for the sub-pot option)</label><input class="inp s3" id="sp-pct" name="pct" type="number" min="0" max="100" step="1" inputmode="decimal" value="${Number(spc.sprint_pot_pct ?? 25)}"></div>
      <div class="field"><label for="sp-pts">Sprint points, 1st place first (comma separated)</label><input class="inp" id="sp-pts" name="pts" value="${esc((spc.points_table || [8, 7, 6, 5, 4, 3, 2, 1]).join(', '))}"></div>
      <div class="frow"><div class="field"><label for="sp-tr">Triple bonus (all ${s.picks_per_owner} race picks score)</label><input class="inp s3" id="sp-tr" name="triple" type="number" step="0.5" inputmode="decimal" value="${Number(rcs.triple_bonus ?? 30)}"></div>
        <div class="field"><label for="sp-qd">Quadruple bonus (all race picks AND the Sprint Pick score; replaces the triple)</label><input class="inp s3" id="sp-qd" name="quad" type="number" step="0.5" inputmode="decimal" value="${Number(spc.quad_bonus ?? 40)}"></div></div>
      <button class="btn" type="submit">Save sprint settings</button></form></div>`;
  const lg = await S.sb.from('audit_log').select('at,op,row_data').eq('table_name', 'automation').order('id', { ascending: false }).limit(8);
  const OPS = { results_loaded: 'Race results loaded', standings_loaded: 'FIA standings loaded', sheet_published: 'Next sheet published', error: 'Problem', pot_redistributed: 'Pot moved', sprint_loaded: 'Sprint results loaded' };
  const roundOf = id => S.races.find(r => r.id === id)?.round;
  const autopilot = lg.error ? '' : `<div class="card plain"><div class="h2">Autopilot</div>
      <div class="muted small">Every 10 minutes the database locks races at their deadline, loads results and FIA standings after each race, and publishes the next sheet. Latest activity:</div>
      ${lg.data.length ? lg.data.map(e => { const d = e.row_data || {}; const rd = roundOf(d.race_id) ?? d.round ?? d.after_round;
        return `<div class="small" style="display:flex;gap:8px;justify-content:space-between"><span style="${e.op === 'error' ? 'color:var(--danger)' : ''}">${esc(OPS[e.op] || e.op)}${rd ? ' · R' + esc(rd) : ''}${e.op === 'error' ? ' · ' + esc(d.error || '') : ''}</span><span class="mono muted" style="white-space:nowrap">${esc(fmt(e.at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span></div>`; }).join('')
        : '<div class="small muted">Nothing yet. It starts working once a race has been played.</div>'}</div>`;
  const teamsCard = `<div class="card plain"><div class="h2">Team Names</div>
    <div class="small muted">Run this league with team names and logos instead of owner names. Each owner adds theirs under Profile &amp; settings (an admin with the Owners privilege can set them for anyone from the Owners tab). They replace owner names on the Standings, Race and Recap pages. Money, payments and Admin screens keep the real owner names, and emails and push messages are not changed.</div>
    <label class="check"><input type="checkbox" data-change="teamsToggle" ${S.league?.use_team_names ? 'checked' : ''}> This league uses Team Names</label></div>`;
  return `${teamsCard}<div class="card plain"><div class="h2">${s.year} season settings</div>
    <form data-form="season" style="display:flex;flex-direction:column;gap:14px">
      <div class="frow"><div class="field"><label for="s-buy">Buy-in ($)</label><input class="inp s4" id="s-buy" name="buy_in" type="number" step="0.01" inputmode="decimal" value="${s.buy_in}"></div>
        <div class="field"><label for="s-pk">Picks each</label><input class="inp s2" id="s-pk" name="picks" type="number" min="1" max="10" inputmode="numeric" value="${s.picks_per_owner}"></div></div>
      <div class="field"><div class="split" style="align-items:center"><span class="lbl">Season prizes by place ($)</span><span class="mono small muted" id="podcount">${pod.length} ${pod.length === 1 ? 'place' : 'places'}</span></div>
        <div class="mgrid" id="podgrid" style="grid-template-columns:repeat(auto-fill,minmax(84px,1fr))">${pod.map((v, i) => podCell(i + 1, v)).join('')}</div>
        <div class="rowbtns"><button type="button" class="btn small ghost" data-act="addPod">+ Add place</button><button type="button" class="btn small ghost" data-act="delPod">− Remove last</button></div>
        <div class="small muted">Prizes are paid to the top finishers at the end of the season. Ties split the prizes of the places they share. What is left of the purse is divided between the race pots.</div></div>
      <div class="field"><span class="lbl">Race pot size (% of the purse)</span><div class="frow"><div class="field"><label for="s-min">Min</label><input class="inp s3" id="s-min" name="pmin" type="number" step="0.01" inputmode="decimal" value="${s.pot_min_pct}"></div>
        <div class="field"><label for="s-max">Max</label><input class="inp s3" id="s-max" name="pmax" type="number" step="0.01" inputmode="decimal" value="${s.pot_max_pct}"></div>
        <div class="field"><label for="s-step">Rounding</label><select class="inp s4" id="s-step" name="pstep">${[['1', 'Whole %'], ['0.5', '0.5 %'], ['0.25', '0.25 %'], ['0.01', '0.01 %']].map(([v, l]) => `<option value="${v}" ${Number(s.pot_step) === Number(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></div></div></div>
      <div class="field"><div class="split" style="align-items:center"><span class="lbl">Multipliers by rank (rank 1 = top of the list)</span><span class="mono small muted" id="multcount">${mults.length} rows</span></div>
        <div class="mgrid" id="multgrid">${mults.map((m, i) => multCell(i + 1, m)).join('')}</div>
        <div class="rowbtns"><button type="button" class="btn small ghost" data-act="addMult">+ Add rank</button><button type="button" class="btn small ghost" data-act="delMult">− Remove last</button></div></div>
      <div class="field"><label for="s-tz">Season time zone (used for deadlines)</label><select class="inp" id="s-tz" name="tz">${tzOptions(s.timezone)}</select></div>
      <div class="field"><label for="s-fp">Default lock: minutes before FP1</label><div class="frow" style="align-items:center"><input class="inp s3" id="s-fp" name="fpmin" type="number" min="0" inputmode="numeric" value="${mins}"><span class="small muted">used only if a race has no deadline of its own</span></div></div>
      <div class="field"><label for="fo">How is the first race's driver list ordered?</label>
        <select class="inp" id="fo" name="first_order">${[['last_season', "Last season's final standings"], ['vegas', 'Vegas championship odds'], ['admin', 'By the admin (I set it by hand)'], ['random', 'Random draw']].map(([v, l]) => `<option value="${v}" ${s.first_order === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <div class="small muted">Vegas odds: enter each driver's odds under Grid → Edit (lowest number ranks first; drivers without odds go last). By the admin: the first list is never published automatically, so you can order it yourself in the Sheets tab. The Rules page updates to match.</div></div>
      <label class="check"><input type="checkbox" name="rev_sheets" ${s.review_sheets ? 'checked' : ''}> Admin reviews each selection sheet before it goes live</label>
      <label class="check"><input type="checkbox" name="rev_results" ${s.review_results ? 'checked' : ''}> Admin reviews results before they count</label>
      <button class="btn" type="submit">Save settings</button></form></div>
    <div class="card plain"><div class="h2">Race pots</div><div class="muted small">${esc(potTxt)}</div>
      <div class="muted small">Pots are shared out at random between the min and max, then add up to exactly 100%. Only races that haven't started are changed.</div>
      <button class="btn ghost" data-act="genPots">${pot ? 'Re-roll the race pots' : 'Generate the race pots'}</button></div>
    ${sprintCard}
    ${autopilot}
    ${create}
    ${unplayed.length ? `<div class="card plain"><div class="h2">Cancel the season</div><div class="muted small">Stops every race that hasn't been finalized. You'll be asked what happens to the money in those pots.</div>
      <button class="btn danger" data-act="cancelSeason">Cancel ${s.year} season…</button></div>` : ''}`;
}
const ordN = i => i + (['th', 'st', 'nd', 'rd'][(i % 100 >> 3 ^ 1 && i % 10 < 4) ? i % 10 : 0]);
const podCell = (n, v) => `<label class="mcell"><span>${ordN(n)}</span><input class="inp" name="pod" type="number" step="0.01" min="0" inputmode="decimal" value="${v}" aria-label="Prize for ${ordN(n)} place"></label>`;
const multCell = (n, v) => `<label class="mcell"><span>${n}</span><input class="inp" name="m" type="number" step="0.1" min="0" inputmode="decimal" value="${v}" aria-label="Multiplier for row ${n}"></label>`;

async function scheduleAdmin() {
  if (!canView('schedule')) return '<div class="card plain muted">You do not have the Schedule privilege.</div>';
  const s = S.season;
  if (!s) return '<div class="card plain muted">Create a season first (Season tab).</div>';
  await loadRaces();
  const tz = s.timezone;
  const list = S.races.map(r => `<div class="item"><div class="head"><div><b>R${r.round} · ${esc(shortName(r.name))}</b>
      <div class="muted small">Race ${esc(fmt(r.race_start))}${r.is_sprint ? ' · <b style="color:var(--amber)">SPRINT</b>' : ''}</div><div class="muted small">Picks lock ${esc(fmt(r.pick_deadline))}</div></div>
      <div style="text-align:right"><span class="pill ${r.status === 'final' ? 'green' : r.status === 'cancelled' ? 'red' : 'grey'}">${esc(r.status.replace('_', ' ').toUpperCase())}</span>
      <div class="mono small muted" style="margin-top:4px">${Number(r.pot_pct).toFixed(2)}%</div></div></div>
      <div class="rowbtns"><button class="btn small ghost" data-act="editRace" data-id="${r.id}">Edit</button>
      ${!['final', 'cancelled'].includes(r.status) ? `<button class="btn small danger" data-act="cancelRace" data-id="${r.id}">Cancel race</button>` : ''}
      ${r.status !== 'final' ? `<button class="btn small danger" data-act="delRace" data-id="${r.id}">Delete</button>` : ''}</div></div>`).join('');
  const ap = await S.sb.rpc('autopilot_status'); let apHtml = '';
  if (!ap.error) {
    const parts = k => (ap.data?.[k] || '').split('|'), when = t => t ? fmt(t, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
    const lines = Object.keys(ap.data || {}).sort().map(k => { const [t, res, rd] = parts(k), m = k.match(/^chk_(calendar|drivers)_(\d+)$/);
      return m ? `${m[2]} ${m[1] === 'calendar' ? 'race calendar' : 'driver list'}: checked ${esc(when(t))} · <b>${esc(res)}</b>` : k === 'chk_results' ? `Latest race results${rd ? ' (round ' + esc(rd) + ')' : ''}: checked ${esc(when(t))} · <b>${esc(res)}</b>` : ''; }).filter(Boolean);
    apHtml = `<div class="card plain"><div class="h2">Autopilot status</div>
      ${lines.length ? lines.map(l => `<div class="small">${l}</div>`).join('') : '<div class="small muted">No checks recorded yet.</div>'}
      <div class="small muted">It asks the F1 data service once a day whether next season's calendar and driver list are out, and tells the admins by notification the moment they are. After a race it looks for results about every 30 minutes.</div></div>`;
  } else apHtml = '<div class="card plain small muted">Run the v0.17 database step to see the autopilot status here.</div>';
  return apHtml + `<div class="card plain"><div class="h2">Load the ${s.year} calendar</div>
      <div class="muted small">Pulls the race dates and Free Practice 1 (FP1) times from the public Jolpica F1 database. Races you already have are left alone. The pick deadline is set to the evening before FP1, in ${esc(tz)}.</div>
      <form data-form="import" style="display:flex;gap:10px;align-items:flex-end">
        <div class="field" style="flex:1"><label for="im-t">Deadline time</label><input class="inp" id="im-t" name="t" type="time" value="21:30"></div>
        <button class="btn" type="submit">Load calendar</button></form></div>
    <div class="card plain"><div class="h2">Add a race by hand</div>
      <form data-form="addrace" style="display:flex;flex-direction:column;gap:10px">
        <div class="grid2"><div class="field"><label for="ar-r">Round</label><input class="inp" id="ar-r" name="round" type="number" min="1" value="${(S.races.at(-1)?.round || 0) + 1}" required></div>
          <div class="field"><label for="ar-n">Name</label><input class="inp" id="ar-n" name="name" placeholder="Abu Dhabi" required></div></div>
        <div class="field"><label for="ar-f">Free Practice 1 (FP1) starts (${esc(tz)})</label><input class="inp" id="ar-f" name="fp1" type="datetime-local"></div>
        <div class="field"><label for="ar-s">Race starts (${esc(tz)})</label><input class="inp" id="ar-s" name="race" type="datetime-local"></div>
        <button class="btn ghost" type="submit">Add race</button></form></div>
    <div class="sect"><span class="h2">Races (${S.races.length})</span><span class="small muted">times shown in ${esc(viewTz())}</span></div>
    <div class="list">${list || '<div class="muted" style="padding:8px 4px">No races yet.</div>'}</div>`;
}

/* ---------- team colours ---------- */
const TEAM_COLORS = [['mercedes', '#27F4D2'], ['ferrari', '#E8002D'], ['mclaren', '#FF8000'], ['red bull', '#3671C6'], ['racing bulls', '#6692FF'], ['rb f1', '#6692FF'],
  ['alpine', '#2293D1'], ['haas', '#B6BABD'], ['audi', '#C8102E'], ['sauber', '#C8102E'], ['williams', '#64C4FF'], ['aston', '#229971'], ['cadillac', '#B8B8C8']];
const teamColor = t => { const k = String(t || '').toLowerCase(); const m = TEAM_COLORS.find(([n]) => k.includes(n)); return m ? m[1] : '#9AA0A8'; };
// Driver headshots: a per-driver address wins, otherwise the league-wide pattern is filled in. Falls back to the team colour bar.
const slug = x => String(x || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function hsUrl(d) {
  if (!d) return '';
  if (d.headshot_url) return d.headshot_url;
  const p = S.hsPattern || ''; if (!p) return '';
  const parts = String(d.name || '').trim().split(/\s+/), first = parts[0] || '', last = parts.slice(1).join(' ');
  return p.replace(/\{code_lower\}/gi, String(d.code || '').toLowerCase()).replace(/\{code\}/gi, d.code || '')
    .replace(/\{slug\}/gi, slug(d.name)).replace(/\{first\}/gi, slug(first)).replace(/\{last\}/gi, slug(last));
}
const hsDone = new Set();   // photo addresses that have already loaded once
const tface = (d, size = 30) => {
  const u = hsUrl(d), c = teamColor(d?.team);
  if (!u) return tbar(d?.team);
  return `<span class="face${hsDone.has(u) ? ' on' : ''}${d.id ? ' tap' : ''}" ${d.id ? `data-act="driverCard" data-id="${d.id}" role="button" tabindex="0" aria-label="${esc(dn(d))}: driver profile"` : ''} style="width:${size}px;height:${size}px;--tc:${c}"><img class="face-img" src="${esc(u)}" alt="" decoding="async" referrerpolicy="no-referrer"></span>`;
};
// A photo fades in over the silhouette when it arrives. If it can't be found, the silhouette simply stays.
document.addEventListener('change', e => { if (e.target && e.target.name === 'mode') { const g = document.getElementById('ownhrs'); if (g) g.style.opacity = e.target.value === 'own' ? '' : '.5'; } });
document.addEventListener('load', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.classList.contains('face-img') && t.parentElement) { hsDone.add(t.getAttribute('src')); t.parentElement.classList.add('on'); } }, true);
document.addEventListener('error', e => { const t = e.target; if (t && t.tagName === 'IMG' && t.classList.contains('face-img') && t.parentElement) t.parentElement.classList.add('bad'); }, true);
// Quietly fetch every driver's photo once after sign-in, a few at a time, so later screens show them instantly.
async function warmHeadshots() {
  if (S.warmed || !S.hsPattern) return; S.warmed = true;
  try {
    const { data } = await S.sb.from('drivers').select('id,code,name,team,headshot_url'); if (!data) return;
    const urls = [...new Set(data.map(hsUrl).filter(Boolean))]; let i = 0;
    const worker = async () => { while (i < urls.length) { const u = urls[i++]; await new Promise(res => { const im = new Image(); im.referrerPolicy = 'no-referrer'; im.onload = () => { hsDone.add(u); res(); }; im.onerror = res; im.src = u; setTimeout(res, 20000); }); } };
    await Promise.all([worker(), worker(), worker()]);
  } catch (e) { /* photos are optional */ }
}
const tbar = t => `<span style="display:block;width:3px;height:26px;border-radius:2px;background:${teamColor(t)};flex:none"></span>`;
const fmtPts = n => (Math.round(Number(n) * 100) / 100).toString();

/* ---------- picks (owners) ---------- */
const raceEnded = r => ['final', 'results_pending'].includes(r.status);
const mvHtml = m => !m ? '' : `<small class="mv ${m > 0 ? 'up' : 'dn'}" title="${m > 0 ? 'Up' : 'Down'} ${Math.abs(m)} in the F1 standings since last race">${m > 0 ? '▲' : '▼'}${Math.abs(m)}</small>`;
async function loadSheet(race) {
  const prior = S.races.filter(r => r.season_id === race.season_id && r.round < race.round && r.status === 'final').map(r => r.id);
  const ids = raceEnded(race) ? [...prior, race.id] : prior;
  const [rows, fs, mine, sc] = await Promise.all([
    S.sb.from('sheet_rows').select('row_rank,multiplier,driver_id,drivers(id,code,name,nickname,team,headshot_url)').eq('race_id', race.id).order('row_rank'),
    S.sb.from('fia_standings').select('after_round,driver_id,points').eq('season_id', race.season_id).lt('after_round', race.round).order('after_round', { ascending: false }),
    S.sb.from('picks').select('row_rank').eq('race_id', race.id).eq('owner_id', S.me.user_id),
    ids.length ? S.sb.from('v_session_scores').select('race_id,driver_id,driver_points').eq('session_type', 'race').in('race_id', ids) : Promise.resolve({ data: [] })
  ]);
  for (const r of [rows, fs, mine, sc]) if (r.error) throw r.error;
  const latest = fs.data.length ? fs.data[0].after_round : null;
  const posAt = rd => { const m = {}; fs.data.filter(x => x.after_round === rd).sort((a, b) => Number(b.points) - Number(a.points)).forEach((x, i, arr) => { m[x.driver_id] = i > 0 && Number(arr[i - 1].points) === Number(x.points) ? m[arr[i - 1].driver_id] : i + 1; }); return m; };
  const rounds = [...new Set(fs.data.map(x => x.after_round))].sort((a, b) => b - a), nowPos = rounds.length ? posAt(rounds[0]) : {}, prevPos = rounds.length > 1 ? posAt(rounds[1]) : null;
  const pts = {}; fs.data.filter(x => x.after_round === latest).forEach(x => pts[x.driver_id] = Number(x.points));
  const season = {}, here = {};
  sc.data.forEach(x => { const v = Number(x.driver_points || 0); if (x.race_id === race.id) here[x.driver_id] = v; else season[x.driver_id] = (season[x.driver_id] || 0) + v; });
  return { raceId: race.id, ended: raceEnded(race), rows: rows.data.map(r => ({ ...r, fia: pts[r.driver_id] ?? 0, move: prevPos && prevPos[r.driver_id] && nowPos[r.driver_id] ? prevPos[r.driver_id] - nowPos[r.driver_id] : 0, season: season[r.driver_id] || 0, here: here[r.driver_id] || 0 })), mine: mine.data.map(x => x.row_rank).sort((a, b) => a - b) };
}
const racePurse = (s, r) => (S.ownerCount * Number(s.buy_in) - (s.podium_prizes || []).reduce((a, b) => a + Number(b), 0)) * Number(r.pot_pct) / 100;

/* ---------- shared race header: title, date, flip pills, pager with drop-down ---------- */
const dateLine = r => r.race_start ? `<div class="mono small muted" style="margin-top:6px">${esc(fmt(r.race_start, { month: 'short', day: 'numeric' }).toUpperCase())}</div>` : '';
function pursePillHtml(se, r) {
  if (!(Number(r.pot_pct) > 0)) return '';
  const usd = money(racePurse(se, r)) + ' purse', pct = Number(r.pot_pct).toFixed(2).replace(/\.?0+$/, '') + '% of pot';
  return `<button type="button" class="pill purse flip" data-act="flipPurse" data-usd="${esc(usd)}" data-pct="${esc(pct)}" aria-label="Show the purse as a percentage or in dollars">${S.purseMode === 'pct' ? esc(pct) : esc(usd)}</button>`;
}
function raceHead({ race, total, tag, pills }) {
  return `<div class="split" style="align-items:flex-start;padding:4px 4px 0"><div style="min-width:0"><div class="eyebrow">Round ${race.round} of ${total}${tag || ''}</div>
      <div class="big" style="font-size:30px;margin-top:4px">${esc(shortName(race.name))}</div>${dateLine(race)}</div><div class="pstack">${pills}</div></div>`;
}
function raceNav(list, race, kind, curId) {
  const idx = list.findIndex(r => r.id === race.id);
  const opts = list.map(r => `<option value="${r.id}" ${r.id === race.id ? 'selected' : ''}>R${r.round} · ${esc(shortName(r.name))}</option>`).join('');
  return `<div class="pager"><button class="iconbtn" data-act="raceNav" data-kind="${kind}" data-dir="-1" aria-label="Previous race" ${idx === 0 ? 'disabled' : ''}>‹</button>
      <select class="inp pagersel" data-change="raceJump" data-kind="${kind}" aria-label="Choose a race">${opts}</select>
      <button class="iconbtn" data-act="raceNav" data-kind="${kind}" data-dir="1" aria-label="Next race" ${idx === list.length - 1 ? 'disabled' : ''}>›</button></div>
    ${race.id !== curId ? `<button class="btn small ghost" style="align-self:center" data-act="raceCurrent" data-kind="${kind}">${kind === 'pick' ? 'Back to current race' : 'Back to latest race'}</button>` : ''}`;
}
const raceListFor = kind => kind === 'pick' ? S.races.filter(r => r.status !== 'cancelled') : S.races.filter(r => ['final', 'results_pending'].includes(r.status));
async function loadScoring() {
  if (S.scoring && S.scoring.sid === S.season.id) return S.scoring;
  const sc = await S.sb.from('season_scoring').select('*').eq('season_id', S.season.id);
  const rows = sc.data || [];
  S.scoring = { sid: S.season.id, race: rows.find(x => x.session_type === 'race') || {}, sprint: rows.find(x => x.session_type === 'sprint') || {} };
  return S.scoring;
}
const isSprintWeekend = race => !!(race && race.is_sprint && S.scoring && S.scoring.sprint && S.scoring.sprint.enabled);
/* the sprint pick that counts: the one chosen if still among the picks, otherwise the biggest multiplier */
function effSprint(rowsPicked) {
  const byRank = Object.fromEntries((S.pc?.rows || []).map(r => [r.row_rank, r]));
  if (S.sprintSel && rowsPicked.includes(S.sprintSel)) return S.sprintSel;
  return [...rowsPicked].sort((a, b) => Number(byRank[b]?.multiplier || 0) - Number(byRank[a]?.multiplier || 0) || b - a)[0] ?? null;
}
function sprintBoxHtml() {
  const sc = S.scoring.sprint, pts = (sc.points_table || []).length, top = (sc.points_table || [])[0];
  const byRank = Object.fromEntries(S.pc.rows.map(r => [r.row_rank, r])), sel = [...S.sel].sort((a, b) => a - b), eff = effSprint(sel);
  return `<div class="eyebrow">Sprint Pick</div>
    <div class="small muted">This is a sprint weekend. One of your picks also scores in the Saturday sprint (top ${pts} score, ${fmtPts(top)} points for 1st, times the multiplier). Picks and Sprint Pick lock together.</div>
    ${sel.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${sel.map(rk => { const r = byRank[rk]; return `<button type="button" class="btn small ${rk === eff ? '' : 'ghost'}" data-act="sprintPick" data-row="${rk}" aria-pressed="${rk === eff}">${esc(r?.drivers?.code || '?')} ×${Number(r?.multiplier || 0).toFixed(1)}</button>`; }).join('')}</div>
      <div class="small muted">${S.sprintSel && sel.includes(S.sprintSel) ? 'Your choice' : 'Not chosen yet: your highest multiplier will be used'}</div>` : '<div class="small muted">Choose your drivers first, then pick which one runs in the sprint.</div>'}`;
}
function pickSlotsHtml() {
  const need = S.season.picks_per_owner, byRank = Object.fromEntries(S.pc.rows.map(r => [r.row_rank, r]));
  return Array.from({ length: need }, (_, i) => {
    const r = byRank[S.sel[i]]; if (!r) return `<span class="slot empty">—</span>`;
    return `<span class="slot"><i class="tb" style="background:${teamColor(r.drivers?.team)}"></i>${esc(r.drivers?.code || '?')}</span>`;
  }).join('');
}
function paintPickSel() {
  const need = S.season.picks_per_owner;
  document.querySelectorAll('button[data-act="togglePick"]').forEach(b => {
    const on = S.sel.includes(+b.dataset.row);
    b.classList.toggle('sel', on); b.setAttribute('aria-pressed', on);
    if (b.children[0]) b.children[0].classList.toggle('muted', !on);
    if (b.children[4]) b.children[4].style.color = on ? 'var(--amber)' : 'var(--text)';
  });
  const sl = document.querySelector('.dock .slots'); if (sl) sl.innerHTML = pickSlotsHtml();
  const sb = document.getElementById('sprintbox'); if (sb && S.scoring) sb.innerHTML = sprintBoxHtml();
  const sv = document.querySelector('.dock [data-act="savePicks"]');
  if (sv) { sv.disabled = S.sel.length !== need; sv.textContent = `${S.pc.mine.length ? 'Update picks' : 'Save picks'} · ${S.sel.length} / ${need}`; }
}
function spoilerBlock() {
  const r = spoilerGate(); if (!r) return false;
  dialog(`<div style="display:flex;flex-direction:column;gap:10px"><div class="h2">Hidden for now</div>
    <div class="muted small">Spoiler protection is on, and the driver and owner stats include the race that just finished.</div>
    <div class="rowbtns"><button class="btn" data-act="revealResults">Reveal race results</button><button class="btn ghost" data-act="closeDlg">Not yet</button></div></div>`);
  return true;
}
function latestEnded() { const e = (S.races || []).filter(raceEnded); return e.length ? e.reduce((a, b) => b.round > a.round ? b : a) : null; }
/* The race whose results this owner is still hiding (spoiler protection), or null. */
function spoilerGate() {
  if (!S.me || !S.me.spoiler_guard || !S.season) return null;
  const r = latestEnded(); if (!r) return null;
  const seen = getFlag('rev_' + S.season.id);
  return seen === String(r.id) ? null : r;
}
function gateView(r) {
  return `<div class="card gate"><div class="eyebrow">Round ${r.round} · ${esc(shortName(r.name))}</div><div class="h2" style="font-size:22px">Race results are in</div>
    <div class="muted small">Spoiler protection is on, so this race's results and points are hidden. Earlier races and your picks are still available.</div>
    <button class="btn" data-act="revealResults">Reveal race results</button><a class="btn ghost" href="#/picks">View my picks</a></div>`;
}
async function picksView() {
  const s = S.season;
  if (!s) return soon('Your picks');
  await loadRaces();
  const list = S.races.filter(r => r.status !== 'cancelled');
  if (!list.length) return `<div class="card plain"><div class="h2">Your picks</div><div class="muted">There is no race to pick for right now.</div></div>`;
  const current = list.find(r => r.status === 'open' && r.sheet_published) || list.find(r => !['final', 'cancelled'].includes(r.status)) || list.at(-1);
  if (!list.find(r => r.id === S.pickRaceId)) S.pickRaceId = current.id;
  const race = list.find(r => r.id === S.pickRaceId), idx = list.indexOf(race), isCur = race.id === current.id;
  const gate0 = spoilerGate(), hide = !!gate0 && gate0.id === race.id;
  const need = s.picks_per_owner;
  const locked = !race.pick_deadline || new Date(race.pick_deadline) <= new Date() || race.status !== 'open';
  const timePill = raceEnded(race) && !hide ? `<span class="pill ${race.status === 'final' ? 'green' : 'grey'}">${race.status === 'final' ? 'FINAL' : 'PROVISIONAL'}</span>`
    : race.pick_deadline ? (locked ? '<span class="pill grey">LOCKED</span>' : `<button type="button" class="pill flip" data-act="flipTime" data-dl="${esc(race.pick_deadline)}" aria-label="Switch between time left and deadline"></button>`) : '';
  let countLine = '';
  if (!raceEnded(race) && race.sheet_published) {
    const pc = await S.sb.rpc('pick_counts', { p_race_id: race.id });
    if (!pc.error && pc.data && pc.data.total) {
      const d = pc.data, pct = Math.round(100 * d.picked / d.total);
      countLine = `<div class="card plain" style="padding:10px 14px;gap:6px"><div class="split" style="align-items:center"><span class="small"><b>${d.picked} of ${d.total}</b> owners ${locked ? 'submitted picks' : 'locked in'}</span>${d.carried ? `<span class="small muted">${d.carried} using last race's picks</span>` : ''}</div>
        <div class="meter" aria-hidden="true"><i style="width:${pct}%"></i></div></div>`;
    }
  }
  const head = raceHead({ race, total: list.length, tag: isCur ? ' · current' : '', pills: timePill + pursePillHtml(s, race) }) + raceNav(list, race, 'pick', current.id);
  if (!race.sheet_published) return `${head}<div class="card plain"><div class="muted">The driver list for this race isn't ready yet. You'll see it here as soon as it is${race.pick_deadline ? ' (picks lock ' + esc(fmt(race.pick_deadline)) + ')' : ''}.</div></div>`;
  await loadScoring();
  if (!S.pc || S.pc.raceId !== race.id || S.pcStale) {
    S.pc = await loadSheet(race); S.sel = [...S.pc.mine]; S.pcStale = false; S.sprintSel = null;
    if (isSprintWeekend(race)) { const sp = await S.sb.from('sprint_picks').select('row_rank').eq('race_id', race.id).eq('owner_id', S.me.user_id).maybeSingle(); S.sprintSel = sp.data?.row_rank ?? null; }
  }
  const sel = locked ? S.pc.mine : S.sel, ended = S.pc.ended && !hide;
  const byRank = Object.fromEntries(S.pc.rows.map(r => [r.row_rank, r]));
  const cols = ended ? '20px minmax(0,1fr) 34px 46px 30px 40px' : '26px minmax(0,1fr) 38px 50px 36px';
  const colHead = `<div class="eyebrow" style="display:grid;grid-template-columns:${cols};column-gap:6px;padding:0 10px"><span>Rank</span><span>Driver</span><span style="text-align:center">FIA</span><span style="text-align:center">FTSY</span><span style="text-align:center;font-size:15px;line-height:1">×</span>${ended ? '<span style="text-align:center">Race</span>' : ''}</div>`;
  const rows = S.pc.rows.map((r, i) => {
    const on = sel.includes(r.row_rank), tag = locked ? 'div' : 'button';
    return `<${tag} ${locked ? '' : `type="button" data-act="togglePick" data-row="${r.row_rank}" aria-pressed="${on}"`} class="pr${on ? ' sel' : ''}" style="grid-template-columns:${cols};cursor:${locked ? 'default' : 'pointer'};background:${i % 2 ? 'var(--row2)' : 'var(--row)'}">
      <span class="mono small ${on ? '' : 'muted'}" style="font-weight:700">${r.row_rank}</span>
      <span style="display:flex;align-items:center;gap:9px;min-width:0">${tface(r.drivers)}<span class="nm" style="min-width:0;font-size:${ended ? 13 : 14}px">${esc(dn(r.drivers))}</span></span>
      <span class="n muted">${fmtPts(r.fia)}${mvHtml(r.move)}</span><span class="n">${fmtPts(r.season)}</span>
      <span class="n" style="font-weight:700;color:${on ? 'var(--amber)' : 'var(--text)'}">${Number(r.multiplier).toFixed(1)}</span>${ended ? `<span class="n" style="color:${r.here > 0 ? 'var(--green)' : 'var(--mute)'}">${fmtPts(r.here)}</span>` : ''}</${tag}>`;
  }).join('');
  const slots = pickSlotsHtml();
  let pastDock = '';
  if (ended && S.pc.mine.length) {
    const [rp1, ps1] = await Promise.all([
      S.sb.from('v_owner_race_points').select('points,payout,sprint_points').eq('race_id', race.id).eq('owner_id', S.me.user_id).maybeSingle(),
      S.sb.from('v_owner_session_points').select('bonus_points').eq('race_id', race.id).eq('session_type', 'race').eq('owner_id', S.me.user_id).maybeSingle()]);
    const mineRows = [...S.pc.mine].sort((a, b) => a - b).map(x => byRank[x]).filter(Boolean);
    const bon = Number(ps1.data?.bonus_points || 0), tot = rp1.data ? Number(rp1.data.points) : mineRows.reduce((a, r) => a + Number(r.here || 0), 0) + bon;
    pastDock = `<div class="card dock pdock"><div class="eyebrow">Your weekend · ${esc(shortName(race.name))}</div><div class="pd-body">
      <div class="pd-list">${mineRows.map(r => `<div class="pd-row"><i class="tb" style="background:${teamColor(r.drivers?.team)}"></i><b>${esc(r.drivers?.code || '?')}</b><span class="muted">×${Number(r.multiplier).toFixed(1)}</span><span class="pd-pts">${fmtPts(r.here)}</span></div>`).join('')}
        ${bon ? `<div class="pd-row" style="color:var(--green)"><b>Bonus</b><span class="pd-pts">+${fmtPts(bon)}</span></div>` : ''}
        ${rp1.data && Number(rp1.data.sprint_points) > 0 ? `<div class="pd-row"><b>Sprint</b><span class="pd-pts">+${fmtPts(rp1.data.sprint_points)}</span></div>` : ''}</div>
      <div class="pd-total"><div class="pd-big">${fmtPts(tot)}</div><div class="small muted">points${rp1.data && Number(rp1.data.payout) > 0 ? ' · ' + money(rp1.data.payout) : ''}</div></div></div></div>`;
  }
  if (locked && !ended) {
    const mineRows = [...S.pc.mine].sort((a, b) => a - b).map(x => byRank[x]).filter(Boolean);
    pastDock = mineRows.length
      ? `<div class="card dock pdock"><div class="eyebrow">Your picks · locked in</div><div class="pd-body">
          <div class="pd-list">${mineRows.map(r => `<div class="pd-row"><i class="tb" style="background:${teamColor(r.drivers?.team)}"></i><b>${esc(r.drivers?.code || '?')}</b><span class="muted" style="font-family:Inter,sans-serif;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(dn(r.drivers))}</span><span class="pd-pts">×${Number(r.multiplier).toFixed(1)}</span></div>`).join('')}</div>
          <div class="pd-total"><div class="small muted">Race</div><div class="mono" style="font-weight:700;font-size:15px;line-height:1.3">${race.race_start ? esc(fmt(race.race_start, { weekday: 'short', hour: 'numeric', minute: '2-digit' })) : 'soon'}</div><div class="small muted">${hide ? 'results hidden<br>by your setting' : race.race_start && new Date(race.race_start) <= new Date() ? 'points pending<br>race results' : 'points arrive<br>after the race'}</div></div></div></div>`
      : `<div class="card dock pdock"><div class="eyebrow">Your picks · locked</div><div class="muted small">You didn't have any picks in for this race.</div></div>`;
  }
  let sprintBox = '';
  if (isSprintWeekend(race)) {
    if (!locked) sprintBox = `<div class="card plain" id="sprintbox" style="gap:8px">${sprintBoxHtml()}</div>`;
    else if (S.pc.mine.length) { const eff = effSprint(S.pc.mine), r = byRank[eff];
      sprintBox = `<div class="card plain" style="gap:4px"><div class="eyebrow">Sprint Pick</div><div><b>${esc(r?.drivers?.code || '?')}</b> <span class="muted">×${Number(r?.multiplier || 0).toFixed(1)}${S.sprintSel === eff ? '' : ' · default (highest multiplier)'}</span></div></div>`; }
  }
  const footer = (sprintBox) + (locked ? pastDock : `<div class="card dock"><div class="slots">${slots}</div>
      <button class="btn" data-act="savePicks" ${S.sel.length === need ? '' : 'disabled'}>${S.pc.mine.length ? 'Update picks' : 'Save picks'} · ${S.sel.length} / ${need}</button></div>`);
  let everyone = '';
  if (locked) {
    const all = await S.sb.from('picks').select('owner_id,row_rank,profiles(display_name)').eq('race_id', race.id);
    if (!all.error && all.data.length) {
      const g = {}; all.data.forEach(p => { (g[p.owner_id] ||= { name: tmName(p.owner_id, p.profiles?.display_name || '?'), rows: [] }).rows.push(p.row_rank); });
      const ended2 = ended;
      const items = Object.entries(g).sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([id, o], i) => {
        const you = id === S.me.user_id, rws = o.rows.sort((a, b) => a - b).map(r => byRank[r]).filter(Boolean);
        const total = rws.reduce((a, r) => a + (ended2 ? Number(r.here) : 0), 0);
        return `<details class="tr${you ? ' you' : ''}" style="display:block;padding:0;${you ? '' : `background:${i % 2 ? 'var(--row2)' : 'var(--row)'}`}">
          <summary style="display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:center;min-height:42px;padding:0 10px;cursor:pointer;list-style:none">
            ${teamsOn() ? `<span style="display:flex;align-items:center;gap:8px;min-width:0">${tmFace(id, o.name, 24)}<span class="nm">${esc(o.name)}${you ? '<span class="tag">YOU</span>' : ''}</span></span>` : `<span class="nm">${esc(o.name)}${you ? '<span class="tag">YOU</span>' : ''}</span>`}
            <span class="mono small muted" style="display:flex;gap:8px;align-items:center">${rws.map(r => `<span style="display:inline-flex;align-items:center;gap:4px"><i style="display:block;width:3px;height:12px;border-radius:2px;background:${teamColor(r.drivers?.team)}"></i>${esc(r.drivers?.code || '?')}</span>`).join('')}<span class="chev" aria-hidden="true">▾</span></span></summary>
          <div style="padding:2px 10px 10px;display:flex;flex-direction:column;gap:6px">${rws.map(r => `<div style="display:flex;align-items:center;gap:9px">${tface(r.drivers)}
            <div style="flex:1;min-width:0"><div class="nm" style="font-size:13px">${esc(dn(r.drivers))}</div><div class="small muted">row ${r.row_rank} · × ${Number(r.multiplier).toFixed(1)}</div></div>
            ${ended2 ? `<span class="mono" style="font-weight:700">${fmtPts(r.here)}</span>` : ''}</div>`).join('')}
            ${ended2 ? `<div class="small muted" style="text-align:right">${fmtPts(total)} pts from picks</div>` : ''}</div></details>`; }).join('');
      everyone = `<div class="sect"><span class="h2">Everyone's picks</span><span class="small muted">tap a row for details</span></div><div class="list">${items}</div>`;
    }
  }
  const title = locked ? (ended ? 'Drivers and points' : 'Picks are locked') : `Pick ${need} Drivers`;
  return `${head}${countLine}<div class="h2" style="padding:6px 4px 0">${title}</div>
    <div class="list">${colHead}${rows}</div>
    <div class="small muted" style="padding:0 4px">FIA = championship points before this race. FTSY = fantasy points that driver has earned for the league (× multiplier) before this race. × = this race's multiplier.${ended ? ' Race = fantasy points earned in this race.' : ''}</div>${footer}${everyone}`;
}

/* ---------- admin: drivers & grid ---------- */
const JOLPICA = 'https://api.jolpi.ca/ergast/f1';
async function jolpica(path) {
  const res = await fetch(`${JOLPICA}/${path}`);
  if (!res.ok) throw new Error('The F1 data service answered with an error (' + res.status + ').');
  return (await res.json()).MRData;
}
async function gridAdmin() {
  if (!canView('schedule')) return '<div class="card plain muted">You do not have the Schedule privilege.</div>';
  const s = S.season; if (!s) return '<div class="card plain muted">Create a season first.</div>';
  await loadRaces();
  const [dr, ent, fsr] = await Promise.all([
    S.sb.from('drivers').select('*').order('name'),
    S.sb.from('race_entries').select('race_id,driver_id').in('race_id', S.races.length ? S.races.map(r => r.id) : [-1]),
    S.sb.from('fia_standings').select('after_round').eq('season_id', s.id)
  ]);
  for (const r of [dr, ent, fsr]) if (r.error) throw r.error;
  S.driverCache = dr.data;
  const withEntries = new Set(ent.data.map(e => e.race_id));
  const ref = [...S.races].reverse().find(r => withEntries.has(r.id));
  const onGrid = new Set(ent.data.filter(e => ref && e.race_id === ref.id).map(e => e.driver_id));
  const rounds = [...new Set(fsr.data.map(x => x.after_round))].sort((a, b) => a - b);
  const nMult = (s.multipliers || []).length;
  const gridDrivers = dr.data.filter(d => onGrid.has(d.id));
  const list = dr.data.map((d, i) => `<div class="tr" style="grid-template-columns:34px minmax(0,1fr) auto;min-height:48px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}">
      <input type="checkbox" data-change="gridtoggle" value="${d.id}" ${onGrid.has(d.id) ? 'checked' : ''} aria-label="On the grid: ${esc(dn(d))}" style="width:22px;height:22px;accent-color:var(--brick)">
      <span style="display:flex;align-items:center;gap:9px;min-width:0">${tface(d, 34)}<span style="min-width:0"><span class="nm">${esc(dn(d))}</span> <span class="mono small muted">${esc(d.code || '')}</span><div class="small muted">${esc(d.nickname ? d.name + ' · ' : '')}${esc(d.team || 'team not set')}</div></span></span>
      <button class="btn small ghost" style="min-height:36px;padding:0 10px" data-act="editDriver" data-id="${d.id}">Edit</button></div>`).join('');
  return `<div class="card plain"><div class="h2">1 · Drivers</div>
      <div class="muted small">Loads driver names, codes and teams from the F1 data service. For a new season that isn't published yet, it uses last season's list; you can then add drivers by hand.</div>
      <form data-form="importdrivers" style="display:flex;gap:10px;align-items:flex-end"><div class="field" style="flex:1"><label for="id-y">Take drivers from</label>
        <select class="inp" id="id-y" name="year">${[s.year, s.year - 1, s.year - 2].map(y => `<option value="${y}">${y} season</option>`).join('')}</select></div><button class="btn" type="submit">Load drivers</button></form>
      <details><summary class="small muted" style="min-height:44px;display:flex;align-items:center;cursor:pointer">Add one by hand</summary>
        <form data-form="adddriver" style="display:flex;flex-direction:column;gap:10px">
          <div class="grid2"><div class="field"><label for="ad-n">Name</label><input class="inp" id="ad-n" name="name" placeholder="Rafael Camara" required></div><div class="field"><label for="ad-c">3-letter code</label><input class="inp" id="ad-c" name="code" maxlength="3" placeholder="CAM" required></div></div>
          <div class="field"><label for="ad-t">Team</label><input class="inp" id="ad-t" name="team" placeholder="Mercedes"></div><button class="btn ghost" type="submit">Add driver</button></form></details></div>
    <div class="card plain"><div class="h2">Driver headshots</div>
      <div class="muted small">Paste one web address with <b>{code}</b> where the driver's 3-letter code goes (or <b>{code_lower}</b>, <b>{slug}</b> for lewis-hamilton, <b>{first}</b>, <b>{last}</b>). Every driver without their own address (use <b>Edit</b>) gets a photo from it. Drivers with no photo keep their team-colour bar.</div>
      <form data-form="hspattern" style="display:flex;flex-direction:column;gap:10px"><div class="field"><label for="hs-p">Headshot address pattern</label>
        <input class="inp" id="hs-p" name="pattern" value="${esc(S.hsPattern || '')}" placeholder="https://example.com/drivers/{code}.png" inputmode="url" autocapitalize="off"></div>
        <button class="btn" type="submit">Save pattern</button></form>
      <div class="eyebrow" style="margin-top:6px">Preview</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(64px,1fr));gap:8px">${dr.data.filter(d => onGrid.has(d.id)).slice(0, 24).map(d => `<div style="text-align:center">${tface(d, 52)}<div class="mono small muted">${esc(d.code || '')}</div></div>`).join('') || '<div class="small muted">Tick the grid below to see a preview.</div>'}</div></div>
    <div class="card plain"><div class="h2">2 · The ${s.year} grid</div>
      <div class="muted small">Set this once, at the start of the season. Every race uses the previous race's grid until you change it here. Each tick is saved to every race that hasn't had its sheet built. Use <b>Edit</b> to give a driver a nickname the whole app will show. You need exactly ${nMult} ticked (one per multiplier).</div>
      <div id="gridcount" class="msg" role="status">${onGrid.size} ticked · ${nMult} needed ${onGrid.size === nMult ? '✓' : ''}</div>
      <div class="list">${list || '<div class="muted small" style="padding:6px">Load the drivers first.</div>'}</div></div>
    <div class="card plain"><div class="h2">Replace a driver</div>
      <div class="muted small">A driver is swapped mid-season? The replacement takes their place on every upcoming race that hasn't had its sheet published. If a sheet is already built, also use Multipliers → Swap a driver.</div>
      ${gridDrivers.length ? `<form data-form="gridswap" style="display:flex;flex-direction:column;gap:10px"><div class="grid2">
        <div class="field"><label for="gs-o">Leaving</label><select class="inp" id="gs-o" name="out">${gridDrivers.map(d => `<option value="${esc(d.code)}">${esc(dn(d))} (${esc(d.code)})</option>`).join('')}</select></div>
        <div class="field"><label for="gs-i">Replacement</label><select class="inp" id="gs-i" name="inn">${dr.data.filter(d => !onGrid.has(d.id)).map(d => `<option value="${esc(d.code)}">${esc(dn(d))} (${esc(d.code)})</option>`).join('')}</select></div></div>
        <button class="btn" type="submit">Replace driver</button></form>` : '<div class="muted small">Tick the grid first.</div>'}</div>
    <div class="card plain"><div class="h2">3 · FIA standings</div>
      <div class="muted small">The selection sheet is ordered by the FIA standings after the previous round. Round 0 is the starting order before the season (last season's final standings). Loaded so far: ${rounds.length ? 'after rounds ' + rounds.join(', ') : 'none'}.</div>
      <form data-form="importstandings" style="display:flex;gap:10px;align-items:flex-end"><div class="field" style="flex:1"><label for="is-r">Standings after round</label>
        <input class="inp" id="is-r" name="round" type="number" min="0" max="30" value="${Math.max(0, ...rounds) ? Math.max(...rounds) + 1 : 0}"></div><button class="btn" type="submit">Load standings</button></form></div>`;
}

function updateGridCount() {
  const n = document.querySelectorAll('input[data-change=gridtoggle]:checked').length, m = (S.season.multipliers || []).length, c = $('#gridcount');
  if (c) c.textContent = `${n} ticked · ${m} needed ${n === m ? '✓' : ''}`;
}
async function gridToggle(el) {
  const targets = S.races.filter(r => r.status === 'scheduled').map(r => r.id);
  if (!targets.length) { el.checked = !el.checked; flash('There are no upcoming races yet. Add the race calendar first (Races tab).', 'err'); return; }
  const ids = [...document.querySelectorAll('input[data-change=gridtoggle]:checked')].map(x => +x.value);   // the whole grid as shown, saved to every upcoming race
  updateGridCount();
  invalidate(); const del = await S.sb.from('race_entries').delete().in('race_id', targets);
  if (del.error) { flash(del.error.message, 'err'); return render(); }
  if (ids.length) { const ins = await S.sb.from('race_entries').insert(targets.flatMap(race_id => ids.map(driver_id => ({ race_id, driver_id })))); if (ins.error) { flash(ins.error.message, 'err'); return render(); } }
}
/* ---------- admin: selection sheets ---------- */
async function sheetsAdmin() {
  if (!canView('sheets')) return '<div class="card plain muted">You do not have the Selection sheets privilege.</div>';
  const s = S.season; if (!s) return '<div class="card plain muted">Create a season first.</div>';
  await loadRaces();
  const open = S.races.filter(r => !['final', 'cancelled'].includes(r.status));
  if (!open.length) return '<div class="card plain muted">No upcoming races.</div>';
  if (!open.find(r => r.id === S.sheetRace)) {
    const fs = await S.sb.from('fia_standings').select('after_round').eq('season_id', s.id).order('after_round', { ascending: false }).limit(1);
    const lastRd = fs.data?.[0]?.after_round;
    S.sheetRace = (lastRd != null && open.find(r => r.round === lastRd + 1)?.id) || open[0].id;
  }
  const sel = open.find(r => r.id === S.sheetRace);
  const [sh, ent] = await Promise.all([
    loadSheet(sel),
    S.sb.from('race_entries').select('driver_id', { count: 'exact', head: true }).eq('race_id', sel.id)
  ]);
  const nEnt = ent.count || 0, nMult = (s.multipliers || []).length;
  const mults = sh.rows.map(r => Number(r.multiplier));
  const table = sh.rows.map((r, i) => `<div class="tr srt" data-id="${r.driver_id}" style="grid-template-columns:30px 22px minmax(0,1fr) 40px 44px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}">${GRIP}<span class="mono small muted slotno">${r.row_rank}</span>
      <span style="display:flex;align-items:center;gap:9px;min-width:0">${tface(r.drivers)}<span class="nm">${esc(dn(r.drivers))} <span class="mono small muted">${esc(r.drivers?.code || '')}</span></span></span>
      <span class="num muted" style="font-size:12px">${fmtPts(r.fia)}</span><span class="num slotmult" style="font-size:12px">× ${Number(r.multiplier).toFixed(1)}</span></div>`).join('');
  return `<div class="card plain"><div class="field"><label for="sh-r">Race</label><select class="inp" id="sh-r" data-change="sheetrace">${open.map(r => `<option value="${r.id}" ${r.id === sel.id ? 'selected' : ''}>R${r.round} · ${esc(shortName(r.name))}</option>`).join('')}</select></div>
      <div class="rowbtns"><span class="pill ${sel.sheet_published ? 'green' : 'grey'}">${sel.sheet_published ? 'PUBLISHED' : sh.rows.length ? 'DRAFT' : 'NO SHEET YET'}</span>
        <span class="small muted">${nEnt ? nEnt + ' drivers on the grid' : 'grid: last race\'s'} · ${nMult} multipliers</span></div></div>
    <div class="card plain"><div class="h2">Assign multipliers</div>
      <div class="muted small">Orders the drivers by the FIA standings after round ${sel.round - 1} and gives each rank its multiplier. To place a driver in a particular row, list them below, like <b>CAM:22, OCO:21</b>. Afterwards you can drag drivers up or down to adjust.</div>
      <form data-form="gensheet" style="display:flex;flex-direction:column;gap:10px"><div class="field"><label for="gs-p">Pin drivers to ranks (optional)</label><input class="inp" id="gs-p" name="pins" placeholder="CAM:22"></div>
        <button class="btn" type="submit">Assign Multipliers</button></form></div>
    ${sh.rows.length ? `<div class="sect"><span class="h2">Drag to adjust</span><span class="small muted">${sh.rows.length} rows · multipliers stay with their row</span></div>
      <div class="list" id="sheetlist" data-sortable data-mults='${JSON.stringify(mults)}' data-dirty="savesheetorder">${table}</div>
      <div class="rowbtns"><button class="btn" style="flex:1" id="savesheetorder" data-act="saveSheetOrder" disabled>Save new order</button>
        ${sel.sheet_published ? '' : `<button class="btn ghost" style="flex:1" data-act="publishSheet" data-id="${sel.id}">Publish to owners</button>`}</div>
      <div class="card plain"><div class="h2">Swap a driver</div><div class="muted small">A late change keeps the owners' rows and multipliers.</div>
        <form data-form="swapdriver" style="display:flex;gap:10px;align-items:flex-end"><div class="field" style="flex:1"><label for="sw-o">Out (code)</label><input class="inp" id="sw-o" name="out" maxlength="3" required></div>
          <div class="field" style="flex:1"><label for="sw-i">In (code)</label><input class="inp" id="sw-i" name="inn" maxlength="3" required></div><button class="btn" type="submit">Swap</button></form></div>` : ''}`;
}

function apPaint() {
  const o = S.apOwner, need = S.season.picks_per_owner;
  document.querySelectorAll('#dlg [data-act="apToggle"]').forEach(b => { const on = o.sel.includes(+b.dataset.row); b.classList.toggle('sel', on); if (b.children[0]) b.children[0].classList.toggle('muted', !on); });
  const sv = document.querySelector('#dlg [data-act="apSave"]'); if (sv) { sv.disabled = o.sel.length !== need; sv.textContent = `Save · ${o.sel.length} / ${need}`; }
}
function apDialog() {
  const o = S.apOwner, c = S.apCache, need = S.season.picks_per_owner;
  const keep = document.querySelector('#dlg .list')?.scrollTop || 0;
  dialog(`<div style="display:flex;flex-direction:column;gap:10px"><div class="h2">${esc(o.name)} · picks</div>
    <div class="muted small">Tap ${need} rows. Saving replaces this owner's picks for the race.</div>
    <div class="list" style="max-height:52vh;overflow:auto">${c.rows.map((r, i) => { const on = o.sel.includes(r.row_rank);
      return `<button type="button" class="pr${on ? ' sel' : ''}" data-act="apToggle" data-row="${r.row_rank}" style="grid-template-columns:26px 26px minmax(0,1fr) 42px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}">
        <span class="mono small ${on ? '' : 'muted'}" style="font-weight:700">${r.row_rank}</span>${tface(r.drivers, 26)}<span class="nm">${esc(dn(r.drivers))} <span class="mono small muted">${esc(r.drivers?.code || '')}</span></span>
        <span class="n" style="font-weight:700">${Number(r.multiplier).toFixed(1)}</span></button>`; }).join('')}</div>
    <div class="rowbtns"><button class="btn" data-act="apSave" ${o.sel.length === need ? '' : 'disabled'}>Save · ${o.sel.length} / ${need}</button><button class="btn ghost" data-act="closeDlg">Cancel</button></div></div>`);
  const l = document.querySelector('#dlg .list'); if (l) l.scrollTop = keep;
}
/* ---------- admin: owners' picks (hidden until you ask to see them) ---------- */
async function picksAdmin() {
  if (!canView('picks')) return '<div class="card plain muted">You do not have the "Edit owners\' picks" privilege.</div>';
  const s = S.season; if (!s) return '<div class="card plain muted">Create a season first.</div>';
  if (!S.apUnlocked) return `<div class="card plain"><div class="h2">Owners' picks</div>
      <div class="muted small">Picks are hidden here on purpose, so nobody sees them by accident before the deadline. Only open this to fix a mistake, such as an owner who couldn't submit.</div>
      <button class="btn" data-act="apReveal">Show picks…</button></div>`;
  await loadRaces();
  const list = S.races.filter(r => r.status !== 'cancelled' && r.sheet_published);
  if (!list.length) return '<div class="card plain muted">No race has a published sheet yet.</div>';
  if (!list.find(r => r.id === S.apRace)) S.apRace = (list.find(r => r.status === 'open') || list.find(r => r.status !== 'final') || list.at(-1)).id;
  const race = list.find(r => r.id === S.apRace);
  const [so, pk, sh] = await Promise.all([
    S.sb.from('season_owners').select('owner_id,profiles(display_name)').eq('season_id', s.id),
    S.sb.from('picks').select('owner_id,row_rank,source').eq('race_id', race.id),
    S.sb.from('sheet_rows').select('row_rank,multiplier,drivers(id,code,name,nickname,team,headshot_url)').eq('race_id', race.id).order('row_rank')
  ]);
  for (const r of [so, pk, sh]) if (r.error) throw r.error;
  const byRank = Object.fromEntries(sh.data.map(r => [r.row_rank, r]));
  S.apCache = { raceId: race.id, rows: sh.data, picks: {} };
  pk.data.forEach(p => (S.apCache.picks[p.owner_id] ||= []).push(p.row_rank));
  const owners = [...so.data].sort((a, b) => (a.profiles?.display_name || '').localeCompare(b.profiles?.display_name || ''));
  const items = owners.map((o, i) => { const rows = (S.apCache.picks[o.owner_id] || []).sort((a, b) => a - b);
    return `<div class="item"><div class="head"><div style="min-width:0"><b>${esc(o.profiles?.display_name || '?')}</b>
      <div class="small ${rows.length === s.picks_per_owner ? 'muted' : ''}" style="${rows.length === s.picks_per_owner ? '' : 'color:var(--amber)'}">${rows.length ? rows.map(r => esc(byRank[r]?.drivers?.code || '?') + ' (row ' + r + ')').join(' · ') : 'No picks'}</div></div>
      <button class="btn small ghost" data-act="apEdit" data-owner="${o.owner_id}" data-name="${esc(o.profiles?.display_name || '')}">Edit</button></div></div>`; }).join('');
  return `<div class="card plain"><div class="field"><label for="ap-r">Race</label><select class="inp" id="ap-r" data-change="aprace">${list.map(r => `<option value="${r.id}" ${r.id === race.id ? 'selected' : ''}>R${r.round} · ${esc(shortName(r.name))}</option>`).join('')}</select></div>
      <button class="btn small ghost" data-act="apHide">Hide picks again</button></div>
    <div class="list">${items || '<div class="muted" style="padding:8px 4px">No owners in this season.</div>'}</div>`;
}


/* ---------- money ---------- */
const todayIn = tz => { const p = tzParts(new Date(), tz); return `${p.year}-${p.month}-${p.day}`; };
const settleOf = b => Number(b.total_winnings || 0) - Number(b.buy_in || 0) + Number(b.paid_in || 0) + Number(b.carry_in || 0) - Number(b.paid_out || 0) - Number(b.carry_out || 0);   // carry_in/out = retainer carried between seasons; + = the league owes them, - = they owe the league

const LEGAL_UPDATED = 'Dec 6, 2026', LEGAL_EMAIL = 'pitwallparty@gmail.com';
const LEGAL = [
  ['Privacy Policy', [
    ['Who\'s behind this', 'Pitwall is a private fantasy-league app run by Ethan Loewen ("I"). Questions: ' + LEGAL_EMAIL + '.'],
    ['What I collect', 'Your email, display name and password (the password is stored scrambled by the login service, and I can\'t see it). Your picks, scores and money balances inside leagues you\'re in. Your notification settings and, if you turn on push, a device address so I can send them. Your time zone. Small in-app records, like which notifications you\'ve seen.'],
    ['What I don\'t collect', 'No card or bank details, no location, no contacts, no ads or tracking profiles.'],
    ['Why', 'Only to run the app: sign you in, show your leagues, work out scores and send the reminders you ask for.'],
    ['Who can see it', 'Members of your league see your display name, your picks (once locked) and your scores. League admins also see members\' emails and balances in their league. As principal admin I can open any league to fix problems. Nobody else sees your data, and I never sell it or share it for advertising.'],
    ['Where it lives', 'Supabase (database and sign-in) and GitHub Pages (the website). Email notifications go out through Google. These companies may store data outside Canada.'],
    ['Cookies and storage', 'The app keeps a login session and small settings on your device. No ad or analytics cookies.'],
    ['Keeping and deleting', 'Your data stays while your account is active. Email me any time and I\'ll delete your account and personal details. Your past scores may stay under an anonymous name so everyone else\'s history stays correct.'],
    ['Your rights', 'You can ask to see, fix or delete your information by emailing ' + LEGAL_EMAIL + '.'],
    ['Age', 'Pitwall is for adults. People aged 16-17 can take part only with a parent or guardian\'s agreement and supervision (see the Terms). Under 16 isn\'t allowed.'],
    ['Changes', 'If this changes in a way that matters, I\'ll tell you in the app.']]],
  ['Terms of Use', [
    ['Invite-only', 'You\'re here by invitation. Keep your password to yourself; you\'re responsible for what happens on your account.'],
    ['Who can use it', 'Adults can use Pitwall. If you\'re 16 or 17, you can take part only if a parent or guardian agrees to these terms and the Privacy Policy for you, supervises your use, and is responsible for your account. Minors can\'t pay in, hold or receive money through a league; a parent or guardian handles any entry fee or prize, or the minor plays just for fun. Under 16 can\'t join.'],
    ['Play fair', 'Don\'t try to break or overload the app, poke at other people\'s data, or use someone else\'s account.'],
    ['Your stuff', 'You own what you enter (like your picks). You let the app store it and show it to your league.'],
    ['Ownership', 'The app, its design and code are © Ethan Loewen. All rights reserved. Please don\'t copy, resell or redistribute it without written permission.'],
    ['As-is', 'The app comes "as is", with no guarantees. Scores come from outside data and can be late or wrong. Your league admin\'s call on corrections is final in that league.'],
    ['Limits', 'As far as the law allows, I\'m not liable for losses from outages, bugs or data problems.'],
    ['Ending access', 'I or your league admin can suspend an account that breaks these terms. You can stop using the app any time.'],
    ['Changes', 'I may update the app and these terms, and I\'ll flag big changes in the app.'],
    ['Law', 'These terms follow the laws of Manitoba, Canada.']]],
  ['League administrator terms', [['', 'If you run a league you agree to the following. Only invite people you know who have agreed to play, and respect their privacy. Any money in your league is your business: the app only does the maths and never holds, moves or guarantees money. Follow the laws that apply where you and your members live, including laws about pools and gambling. Keep members\' information private and use it only to run the league. If you invite 16 or 17 year olds, make sure a parent or guardian has agreed for them and keep money out of the minor\'s hands. Ethan, as principal admin, can view or change any league to fix problems, enforce these terms or protect users, and can suspend a league that breaks them. Running a league is a privilege by invitation and can be withdrawn.']]],
  ['Pool and money note', [['', 'Pitwall is a scoring and record-keeping tool for private groups of friends. It doesn\'t take, hold or pay out money, and it isn\'t a betting or gambling service. Any entry fees or winnings shown are numbers the league members agreed among themselves, and settling up is up to them. The app can\'t enforce or guarantee payment. Check the rules where you live before running a pool for money.']]],
  ['Trademark and data notice', [['', 'Pitwall is an independent fan project. It isn\'t affiliated with, endorsed by or connected to Formula 1, the FIA, any team or any driver. F1, FORMULA 1 and related marks belong to Formula One Licensing B.V. Race results come from Jolpica (non-commercial use). The app is free and non-commercial.']]]
];
function legalView() {
  return `<div class="card plain"><div class="h2">Privacy &amp; terms</div><div class="small muted">Last updated ${LEGAL_UPDATED}. Questions: ${LEGAL_EMAIL}</div></div>` +
    LEGAL.map(([t, items]) => `<details class="card plain rules" style="padding:10px 14px"><summary style="cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center"><span class="h2" style="margin:0">${esc(t)}</span><span class="chev muted" aria-hidden="true">▾</span></summary>
      <div class="rbody">${items.map(([h, p]) => `<p>${h ? `<b>${esc(h)}.</b> ` : ''}${esc(p)}</p>`).join('')}</div></details>`).join('');
}
function openTerms(preview) {
  dialog(`<div style="display:flex;flex-direction:column;gap:12px"><div class="h2">Before you carry on</div>
    <div>Pitwall is a private, invite-only app. By continuing you agree to the Terms of Use and Privacy Policy. The short version: your data is only used to run the league, nobody sells it, and the app only keeps score. It never handles money.</div>
    <a href="#/legal" data-act="closeDialogOnly" style="color:var(--amber)">More details</a>
    <button class="btn" data-act="acceptTerms" data-preview="${preview ? 1 : ''}">${preview ? 'Close preview' : 'I agree'}</button></div>`);
}
const NEXT_LABEL = { undecided: 'Not decided', continuing: 'Playing next season', carry: 'Carrying retainer forward', leaving: 'Not playing next season' };
/* what happens to one owner's money at settle-up: carry = part of the winnings kept back as next season's retainer */
function settleDetail(b, status) {
  const st = settleOf(b), ret = Number(b.retainer || 0);
  const carry = Number(b.carry_out || 0);   // already taken off st by settleOf
  return { st, carry, cashOut: st > 0 ? st : 0, cashIn: st < 0 ? -st : 0, retLeft: status === 'carry' ? ret - carry : 0 };
}
function statementText(rows, st, year) {
  const L = [`${year} season settle-up`, ''];
  rows.forEach(r => { const d = settleDetail(r, st[r.owner_id] || 'undecided');
    L.push(`${r.display_name}: ${d.cashOut > 0.004 ? 'we pay ' + money(d.cashOut) : d.cashIn > 0.004 ? 'owes ' + money(d.cashIn) : 'all square'}${d.carry > 0.004 ? ` (${money(d.carry)} carried to ${year + 1} retainer)` : ''}${st[r.owner_id] === 'continuing' ? ' [playing next season]' : st[r.owner_id] === 'leaving' ? ' [not playing next season]' : ''}`); });
  return L.join('\n');
}
const GUIDE = [
  ['Welcome to the league', 'Every race weekend you pick drivers from the list. Your drivers score points from where they finish, and your points decide your share of that weekend\'s prize pot.'],
  ['Make your picks', 'Open the Picks tab, tap your drivers and save. You can change them as often as you like until the deadline, which is before the first practice session. After that, everyone\'s picks become visible.'],
  ['Multipliers and bonuses', 'Drivers lower on the list carry bigger multipliers, so a long shot that scores pays more. Get every pick into the points and you earn a bonus.'],
  ['Standings and money', 'Standings show the league. Race shows how each weekend was scored. Money shows what you\'ve won and what\'s left to settle at the end of the season.'],
  ['Stay in the loop', 'Turn on push or email under Profile to get pick reminders and results. The ☰ menu has the rules, calendar and your notifications inbox.']
];
function openGuide(i = 0, preview = false) {
  const g = GUIDE[i], last = i === GUIDE.length - 1;
  dialog(`<div style="display:flex;flex-direction:column;gap:12px"><div class="eyebrow">${preview ? 'PREVIEW · ' : ''}Step ${i + 1} of ${GUIDE.length}</div>
    <div class="h2">${esc(g[0])}</div><div>${esc(g[1])}</div>
    <div style="display:flex;gap:8px;justify-content:space-between;align-items:center">
      <button class="btn small ghost" data-act="guideClose" data-preview="${preview ? 1 : ''}">${last ? 'Close' : 'Skip'}</button>
      <div style="display:flex;gap:8px">${i > 0 ? `<button class="btn small ghost" data-act="guideGo" data-i="${i - 1}" data-preview="${preview ? 1 : ''}">Back</button>` : ''}
        <button class="btn small" data-act="${last ? 'guideClose' : 'guideGo'}" data-i="${i + 1}" data-preview="${preview ? 1 : ''}">${last ? 'Got it' : 'Next'}</button></div></div></div>`);
}
function guideDue() {
  if (!S.me || getFlag('guide_seen')) return false;
  const born = S.me.created_at ? new Date(S.me.created_at).getTime() : 0;
  return born > Date.now() - 30 * 864e5;   // brand-new accounts only; existing owners can open it from Profile
}
async function inboxView() {
  await loadInbox();
  const seen = Number(getFlag('inbox_seen') || 0), top = S.inbox[0]?.id || 0;
  const icon = { results: '🏁', nudge: '⏰', driver_change: '🔁', announcement: '📣', admin: '⚙️' };
  const items = S.inbox.map(x => `<div class="card plain" style="gap:4px;${x.id > seen ? 'border-top-color:var(--amber)' : ''}">
      <div class="split" style="align-items:flex-start"><b>${icon[x.kind] || ''} ${esc(x.title)}</b>${x.id > seen ? '<span class="pill">NEW</span>' : ''}</div>
      ${x.body ? `<div class="muted small">${esc(x.body)}</div>` : ''}
      <div class="split" style="align-items:center"><span class="mono muted" style="font-size:11px">${esc(fmt(x.created_at, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }))}</span>${x.url ? `<a class="btn small ghost" href="${esc(x.url)}">Open</a>` : ''}</div></div>`).join('');
  if (top > seen) { setFlag('inbox_seen', top); S.inboxUnread = 0; }
  return `<div class="sect"><span class="h2">Notifications</span><span class="mono small muted">LAST ${S.inbox.length}</span></div>
    ${items || '<div class="card plain muted">Nothing yet. Race results, driver changes, reminders to make picks and announcements from the admin collect here, even if push and email are switched off.</div>'}`;
}
async function rulesView() {
  const se = S.season;
  if (!se) return `<div class="card plain"><div class="h2">Rules</div><div class="muted">There is no season yet.</div></div>`;
  const sc = await S.sb.from('season_scoring').select('session_type,enabled,points_table,triple_bonus,pot_mode,sprint_pot_pct,quad_bonus').eq('season_id', se.id);
  const rows = sc.data || [], race = rows.find(x => x.session_type === 'race') || { points_table: [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1], triple_bonus: 30 }, sprint = rows.find(x => x.session_type === 'sprint' && x.enabled);
  const pt = (race.points_table || []).map(Number), mult = (se.multipliers || []).map(Number), pods = (se.podium_prizes || []).map(Number), k = se.picks_per_owner, n = S.ownerCount || 0;
  const ord = i => i + (['th', 'st', 'nd', 'rd'][(i % 100 >> 3 ^ 1 && i % 10 < 4) ? i % 10 : 0]);
  const chips = (arr, f) => `<div style="display:flex;flex-wrap:wrap;gap:6px">${arr.map(f).join('')}</div>`;
  const chip = (a, b) => `<span class="pill grey mono" style="display:inline-flex;gap:6px"><span style="opacity:.7">${a}</span><b>${b}</b></span>`;
  const sect = (title, body, open) => `<details class="card plain rules" style="padding:10px 14px" ${open ? 'open' : ''}><summary style="cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;min-height:40px">
      <span class="h2" style="margin:0">${title}</span><span class="chev muted" aria-hidden="true">▾</span></summary><div class="rbody">${body}</div></details>`;
  const exRow = Math.min(9, mult.length) || 1, exMult = mult[exRow - 1] || 1, exPos = Math.min(3, pt.length) || 1, exPts = (pt[exPos - 1] || 0) * exMult;
  const purse = n * Number(se.buy_in) - pods.reduce((a, b) => a + b, 0), potEx = purse > 0 ? purse * 0.04 : 0;
  const timeNote = S.me?.timezone ? ` Times are shown in your time zone (${esc(tzLabel(S.me.timezone))}).` : '';
  const podTotal = pods.reduce((x, y) => x + y, 0);
  const firstOrderText = ({ admin: 'The order for the first race of the season is set by hand by the Pool Administrator.', vegas: 'The order for the first race of the season follows the bookmakers\' championship odds, favourite first.', random: 'The order for the first race of the season is drawn at random.' })[se.first_order] || "The order for the first race of the season follows last season's final standings.";
  const a = sect('The basics', `<p>Before each race, every owner picks <b>${k} driver${k === 1 ? '' : 's'}</b> from that race's driver list. Everyone picks from the same list.</p>
      <p>Picks lock at the deadline shown on the Standings and Picks tabs. You can change your picks as often as you like until then.${timeNote} Once it's locked, everyone's picks are visible to the group.</p>
      <p>Don't pick in time? Your picks from the previous race are used again. If you never made picks for the <b>first</b> race, you can't win any of that race's pot.</p>
      <p class="small muted">The Pool Administrator's decision is final on every matter relating to the pool.</p>`, true)
    + sect('Drivers and multipliers', `<p>Each race has its own driver list, ordered by the F1 drivers' championship standings going into the race. ${firstOrderText} Every rank has a <b>multiplier</b>: the top of the standings has the smallest, and it climbs as you go down, so picking a long shot pays off far more.</p>
      ${mult.length ? `<div class="hscroll" tabindex="0" aria-label="Multipliers by rank">${mult.map((m, i) => chip('Rank ' + (i + 1), '×' + m)).join('')}</div><div class="small muted">Swipe sideways to see all ${mult.length} rows.</div>` : '<div class="muted">The multipliers have not been set yet.</div>'}
      <p class="small muted">The multiplier belongs to the rank, not to the driver, so a driver's multiplier changes as they move up or down the standings.</p>`)
    + sect('Driver changes', `<p>If a driver is replaced, the replacement takes that driver's rank on the list, with the same multiplier.</p>
      <p><b>Before picks lock:</b> owners who picked the original driver are notified. Their pick moves to the replacement, and they can change their picks freely until the deadline.</p>
      <p><b>After picks lock:</b> the pick stays with the seat, so the replacement scores for anyone who had the original driver, at the same multiplier.</p>
      <p class="small muted">The Pool Administrator handles any situation not covered here.</p>`)
    + sect('Scoring points', `<p>Only the first ${pt.length} finishers score. Finishing position earns face-value points:</p>
      <div class="hscroll" tabindex="0" aria-label="Points by finishing position">${pt.map((p, i) => chip(ord(i + 1), p)).join('')}</div><div class="small muted">Swipe sideways to see all ${pt.length}.</div>
      <p>Results come from the official F1 classification. The app picks them up automatically as soon as they're published, and your points and winnings appear straight away, marked provisional until the race is finalized.</p>
      <p>Your pick's points are the face value <b>times that rank's multiplier</b>. Add up all ${k} picks.</p>
      <div class="card" style="border-top-color:var(--amber);padding:10px 12px;gap:4px"><div class="eyebrow">Example</div><div>A driver ranked ${exRow} (×${exMult}) finishes ${ord(exPos)}: ${pt[exPos - 1] ?? 0} × ${exMult} = <b>${Math.round(exPts * 100) / 100} points</b>.</div></div>
      <p><b>Bonus:</b> if all ${k} of your picks finish in the points, you get <b>+${Number(race.triple_bonus)}</b> bonus points.</p>
      ${sprint ? `<p><b>Sprint weekends:</b> choose one of your picks as your <b>Sprint Pick</b>. It also scores in the Saturday sprint: top ${(sprint.points_table || []).length} score ${(sprint.points_table || []).map(Number).join(', ')} points, times the multiplier. Picks and Sprint Pick lock together; if you don't choose, your highest multiplier is used.</p>
        <p><b>Sprint prize money:</b> ${sprint.pot_mode === 'separate' ? `${Number(sprint.sprint_pot_pct)}% of the weekend pot is a separate sprint pot, shared by sprint points only. The rest is shared by race points.` : 'sprint points are added to your race points and share the weekend pot.'}</p>
        <p><b>Quadruple bonus:</b> if all ${k} race picks score <i>and</i> your Sprint Pick scores in the sprint, you get <b>+${Number(sprint.quad_bonus)}</b> instead of the triple bonus.</p>` : ''}`)
    + sect('Retirements and disqualifications', `<ul style="margin:0;padding-left:20px;display:flex;flex-direction:column;gap:6px">
        <li>A driver who <b>did not start</b>, for any reason, counts as a DNF and scores 0.</li>
        <li>A driver the FIA <b>disqualifies</b> counts as a DNF, and everyone behind moves up a place.</li>
        <li>A driver classified as <b>DNF scores nothing</b>, even if the FIA still places them in the top ${pt.length}. If cars finishing 11th and 12th are marked DNF, they score nothing, and nobody moves up.</li>
        <li>A driver <b>not classified</b> (under 90% of the race distance) who still finishes in the points scores normally, unless they are also marked DNF, which means 0.</li></ul>`)
    + sect('Race winnings', `<p>The season purse is every owner's buy-in${n ? ` (${n} owners × $${Number(se.buy_in)} = $${(n * Number(se.buy_in)).toFixed(0)})` : ''}. <b>$${podTotal}</b> is set aside for the season prizes, and the rest is divided between the race pots.</p>
      <p>Race pots are random, between <b>${Number(se.pot_min_pct)}%</b> and <b>${Number(se.pot_max_pct)}%</b> of the pot money, except the final race, which is deliberately set higher.</p>
      <p>Each race's pot is shared out in proportion to points: your cut is <b>your points ÷ everyone's points</b> that race.${potEx ? ` For example, a 4% pot is about <b>$${potEx.toFixed(2)}</b>.` : ''}</p>
      <p>The Standings tab keeps a running total of everyone's winnings. Totals may be rounded to the nearest dollar when the season is settled.</p>`)
    + sect('Season prizes', `<p>$${podTotal} is put aside for the owners with the most winnings at the end of the season:</p>
      ${chips(pods.map((p, i) => [p, i]).filter(x => x[0] > 0), x => chip(ord(x[1] + 1), '$' + x[0]))}
      <p><b>Ties:</b> if owners finish with exactly the same winnings, they split the prizes of the places they occupy between them. Two owners tied for 2nd, for example, share the 2nd and 3rd prizes equally.</p>`)
    + sect('If races or the season are cancelled', `<p><b>A race is cancelled:</b> its pot is shared out evenly between the remaining races.</p>
      <p><b>The season is cancelled:</b> the pots of the races not yet run are added up and divided evenly among all owners. Owners also keep what they have already won in earlier races.</p>`)
    + sect('Money and settling up', `<p>The buy-in is <b>$${Number(se.buy_in)}</b>, but only a <b>$${Number(se.retainer || 0)} retainer</b> is paid to the Pool Administrator before the season starts. The rest is settled at the end of the season from your winnings, so most owners never send money back and forth.</p>
      <div class="card" style="border-top-color:var(--amber);padding:10px 12px;gap:4px"><div class="eyebrow">At the end of the season</div>
        <div>Total winnings (race winnings + any season prize) − $${Number(se.buy_in)} + what you've paid in.</div>
        <div class="small muted">Above zero: the league pays you the difference. Below zero: you pay the league. The Money tab shows where you stand right now.</div></div>`);
  return `<div class="card"><div class="eyebrow">${se.year} season</div><div class="big">League rules</div><div class="small muted">Tap a section to open it. These update automatically if the admin changes the settings.</div></div>${a}`;
}
async function moneyView() {
  const s = S.season; if (!s) return soon('Money');
  await loadRaces(); { const gate = spoilerGate(); if (gate) return gateView(gate); }
  const admin = canView('payments'), payEdit = can('payments');
  const [bal, tot, pay, nxt] = await Promise.all([
    qc('bal:' + s.id, () => S.sb.from('v_my_balance').select('*').eq('season_id', s.id)),
    loadTotals(s.id),
    S.sb.from('payments').select('id,owner_id,kind,amount,paid_on,note,profiles(display_name)').eq('season_id', s.id).order('paid_on', { ascending: false }).order('id', { ascending: false }),
    S.sb.from('season_owners').select('owner_id,next_status').eq('season_id', s.id)
  ]);
  for (const r of [bal, tot, pay]) if (r.error) throw r.error;
  const nextOf = Object.fromEntries((nxt.data || []).map(x => [x.owner_id, x.next_status || 'undecided']));
  S.moneyCache = bal.data;
  const n = x => Number(x || 0);
  const mine = bal.data.find(b => b.owner_id === S.me.user_id), mt = tot.data.find(t => t.owner_id === S.me.user_id);
  const line = (l, v, color, bold) => `<div class="split" style="align-items:center"><span class="${bold ? '' : 'muted'}" style="font-size:14px">${l}</span><span class="mono" style="font-size:${bold ? 18 : 14}px;font-weight:${bold ? 700 : 500};${color ? 'color:' + color : ''}">${v}</span></div>`;
  let me = '';
  if (mine) {
    const st = settleOf(mine), done = mt && mt.season_complete, owedBy = st < -0.004, owedTo = st > 0.004;
    const retDue = Math.max(0, n(mine.retainer) - n(mine.paid_in) - n(mine.carry_in));
    me = `<div class="card"><div class="eyebrow">Your money · ${s.year}${done ? ' · final' : ' · if the season ended today'}</div>
      <div class="big" style="font-size:32px;color:${owedTo ? 'var(--green)' : owedBy ? 'var(--amber)' : 'var(--text)'}">${owedTo ? 'You are owed ' + money(st) : owedBy ? 'You owe ' + money(-st) : 'All square ✓'}</div>
      ${retDue > 0.004 ? `<div class="msg">Your ${money(mine.retainer)} retainer hasn't been paid in yet${n(mine.paid_in) + n(mine.carry_in) > 0 ? ' (' + money(retDue) + ' left)' : ''}.</div>` : ''}
      <div style="display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line);padding-top:10px">
        ${line('Playing as a buy-in of', money(mine.buy_in))}
        ${line('Race winnings so far', money(mt ? mt.earned : 0))}
        ${done ? line('Season prize', money(mt.podium_prize)) : mt && n(mt.projected_podium_prize) > 0 ? line('Season prize if it ended now', money(mt.projected_podium_prize) + ' *', 'var(--mute)') : ''}
        ${line('Total winnings', money(mine.total_winnings), null, true)}</div>
      <div style="display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line);padding-top:10px">
        ${line('Retainer / paid in so far', money(n(mine.paid_in) + n(mine.carry_in)), retDue > 0.004 ? 'var(--amber)' : 'var(--green)')}
        ${n(mine.carry_in) > 0 ? line('  of which carried from ' + (s.year - 1), money(mine.carry_in)) : ''}
        ${n(mine.paid_out) > 0 ? line('Paid out to you so far', money(mine.paid_out)) : ''}
        ${n(mine.carry_out) > 0 ? line('Carried to ' + (s.year + 1) + ' retainer', money(mine.carry_out)) : ''}
        ${line(owedBy ? 'Left for you to pay' : owedTo ? 'Left to pay you' : 'Left to settle', money(Math.abs(st)), owedTo ? 'var(--green)' : owedBy ? 'var(--amber)' : null, true)}</div>
      <div class="field"><label for="my-next">Your plan for ${s.year + 1}</label><select class="inp" id="my-next" data-change="myNext">${Object.entries(NEXT_LABEL).map(([k, v]) => `<option value="${k}" ${k === (nextOf[S.me.user_id] || 'undecided') ? 'selected' : ''}>${v}</option>`).join('')}</select><div class="small muted">"Carrying retainer forward" keeps up to ${money(mine.retainer)} of your winnings back as next season's retainer.</div></div>
      ${(() => { const ns = nextOf[S.me.user_id]; if (!ns || ns === 'undecided') return ''; const d = settleDetail(mine, ns);
        return `<div class="msg">${ns === 'carry' ? (d.carry > 0.004 ? `${money(d.carry)} of your winnings is being carried forward as your ${s.year + 1} retainer${d.retLeft > 0.004 ? `, so ${money(d.retLeft)} of it is still due then` : ''}.${d.cashOut > 0.004 ? ` You'll be paid ${money(d.cashOut)}.` : ''}` : `You asked to carry your retainer forward, but there's nothing to carry yet. It stays due for ${s.year + 1}.`) : ns === 'continuing' ? `You're marked as playing in ${s.year + 1}.` : `You're marked as not playing in ${s.year + 1}.`}</div>`; })()}
      <div class="small muted">Everyone plays as if they put in ${money(mine.buy_in)}. Your ${money(mine.retainer)} retainer plus your winnings count toward it: winnings under ${money(n(mine.buy_in) - n(mine.retainer))} are topped up at the end, and anything above is paid out to you.${mt && !done && n(mt.projected_podium_prize) > 0 ? ' * Season prizes are only paid when the season is complete.' : ''}</div></div>`;
  } else me = `<div class="card plain"><div class="h2">Your money</div><div class="muted">You're not in the ${s.year} season, so there's nothing to show.</div></div>`;
  const histRows = pay.data.filter(p => p.owner_id === S.me.user_id);
  const hist = histRows.length ? `<div class="sect"><span class="h2">Your payments</span></div><div class="list">${histRows.map((p, i) => payRow(p, i, false)).join('')}</div>` : '';
  let adminHtml = '';
  if (admin) {
    const rows = [...bal.data].sort((a, b) => a.display_name.localeCompare(b.display_name));
    const retGot = rows.reduce((a, r) => a + Math.min(n(r.paid_in) + n(r.carry_in), n(r.retainer)), 0), retAll = rows.reduce((a, r) => a + n(r.retainer), 0);
    const toCollect = rows.reduce((a, r) => a + Math.max(0, -settleOf(r)), 0), toPay = rows.reduce((a, r) => a + Math.max(0, settleOf(r)), 0), inPool = rows.reduce((a, r) => a + n(r.paid_in) - n(r.paid_out), 0);
    const ownerRows = rows.map((r, i) => { const st = settleOf(r), ret = Math.max(0, n(r.retainer) - n(r.paid_in) - n(r.carry_in));
      return `<div class="item" style="background:${i % 2 ? 'var(--row2)' : 'var(--row)'}"><div class="head"><div style="min-width:0"><b>${esc(r.display_name)}</b>
        <div class="small muted">Winnings ${money(r.total_winnings)} · paid in ${money(r.paid_in)}${n(r.carry_in) > 0 ? ' · carried in ' + money(r.carry_in) : ''}${n(r.paid_out) > 0 ? ' · paid out ' + money(r.paid_out) : ''}${n(r.carry_out) > 0 ? ' · carried to ' + (s.year + 1) + ' ' + money(r.carry_out) : ''}</div></div>
        <div style="text-align:right;display:flex;flex-direction:column;gap:4px;align-items:flex-end">
          ${st > 0.004 ? `<span class="pill purse">PAY THEM ${money(st)}</span>` : st < -0.004 ? `<span class="pill">THEY OWE ${money(-st)}</span>` : '<span class="pill green">SQUARE</span>'}
          ${ret > 0.004 ? `<span class="pill grey">RETAINER DUE ${money(ret)}</span>` : ''}</div></div>
      <div style="display:flex;align-items:center;gap:8px;padding:2px 0 6px"><span class="small muted" style="white-space:nowrap">${s.year + 1}:</span><select class="inp" style="flex:1;min-height:38px" data-change="nextStatus" data-owner="${r.owner_id}" aria-label="${esc(r.display_name)} next season">${Object.entries(NEXT_LABEL).map(([k, v]) => `<option value="${k}" ${k === (nextOf[r.owner_id] || 'undecided') ? 'selected' : ''}>${v}</option>`).join('')}</select>${(() => { const d = settleDetail(r, nextOf[r.owner_id] || 'undecided'); return d.carry > 0.004 ? `<span class="pill purse" style="white-space:nowrap">CARRY ${money(d.carry)}</span>` : ''; })()}</div>
      <div class="rowbtns"><button class="btn small ghost" data-act="payAdd" data-owner="${r.owner_id}" data-kind="payment_in">+ Payment in</button><button class="btn small ghost" data-act="payAdd" data-owner="${r.owner_id}" data-kind="payout">+ Payout</button></div></div>`; }).join('');
    adminHtml = `<div class="sect" style="padding-top:14px"><span class="h2">Admin · everyone</span><button class="btn small" data-act="payAdd" data-kind="payment_in">Record payment</button></div>
      <div class="card plain"><div class="eyebrow">If the season ended today</div><div style="display:flex;flex-direction:column;gap:6px">
        ${line('Retainers collected', money(retGot) + ' / ' + money(retAll), retAll - retGot > 0.004 ? 'var(--amber)' : 'var(--green)')}
        ${line('To collect from owners', money(toCollect), toCollect > 0.004 ? 'var(--amber)' : null)}
        ${line('To pay out to owners', money(toPay), toPay > 0.004 ? 'var(--green)' : null)}
        ${line('Cash held in the pool now', money(inPool))}</div></div>
      ${(() => { S.statementText = statementText(rows, nextOf, s.year); const sums = rows.map(r => settleDetail(r, nextOf[r.owner_id] || 'undecided'));
        const out = sums.reduce((x, d) => x + d.cashOut, 0), inn = sums.reduce((x, d) => x + d.cashIn, 0), car = sums.reduce((x, d) => x + d.carry, 0), left = sums.reduce((x, d) => x + d.retLeft, 0);
        const cnt = k => rows.filter(r => (nextOf[r.owner_id] || 'undecided') === k).length;
        return `<div class="sect"><span class="h2">Settlement statement</span><span class="small muted">${s.year} → ${s.year + 1}</span></div>
        <div class="card plain"><div class="small muted">Set each owner's plan for ${s.year + 1} in the list below (owners can also set their own). "Carry" keeps up to ${money(rows[0]?.retainer)} of their winnings back as their next retainer instead of paying it out.</div>
          <div style="display:flex;flex-direction:column;gap:6px">${line('To pay out now', money(out), out > 0.004 ? 'var(--green)' : null)}${line('To collect now', money(inn), inn > 0.004 ? 'var(--amber)' : null)}${line('Held for ' + (s.year + 1) + ' retainers', money(car))}${left > 0.004 ? line('Retainer still due in ' + (s.year + 1), money(left), 'var(--amber)') : ''}
            ${line('Playing / carrying / leaving / undecided', `${cnt('continuing')} / ${cnt('carry')} / ${cnt('leaving')} / ${cnt('undecided')}`)}</div>
          <button class="btn small ghost" data-keep="1" data-act="copyStatement" style="align-self:flex-start">Copy statement as text</button></div>`; })()}
      <div class="list">${ownerRows || '<div class="muted" style="padding:8px 4px">No owners in this season.</div>'}</div>
      <div class="sect"><span class="h2">Ledger</span><span class="small muted">${pay.data.length} entries</span></div>
      <div class="list">${pay.data.map((p, i) => payRow(p, i, true)).join('') || '<div class="muted" style="padding:8px 4px">Nothing recorded yet.</div>'}</div>`;
  }
  if (adminHtml && !payEdit) adminHtml = `<div data-viewonly="1"><div class="msg">View only: you can see everyone's money but not change it.</div>${adminHtml}</div>`;
  return `${me}${hist}${adminHtml}`;
}
function suggestAmount(b, kind) {
  const st = settleOf(b), ret = Math.max(0, Number(b.retainer || 0) - Number(b.paid_in || 0) - Number(b.carry_in || 0));
  const v = kind === 'payout' ? Math.max(0, st) : (ret > 0.004 ? ret : Math.max(0, -st));
  return v.toFixed(2);
}
function payRow(p, i, admin) {
  const inn = p.kind === 'payment_in';
  return `<div class="tr" style="grid-template-columns:minmax(0,1fr) auto${admin ? ' auto' : ''};min-height:44px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}">
    <span style="min-width:0"><span class="nm">${admin ? esc(p.profiles?.display_name || '?') + ' · ' : ''}${inn ? 'Paid in' : 'Paid out'}</span><div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.paid_on)}${p.note ? ' · ' + esc(p.note) : ''}</div></span>
    <span class="num" style="font-weight:700;color:${inn ? 'var(--text)' : 'var(--green)'}">${inn ? '' : '−'}${money(p.amount)}</span>
    ${admin ? `<button class="btn small ghost" style="min-height:34px;padding:0 10px" data-act="payDel" data-id="${p.id}" aria-label="Delete entry">✕</button>` : ''}</div>`;
}


/* ---------- leagues (principal admin) ---------- */
async function leaguesAdmin() {
  if (!isPrin()) return `<div class="card plain"><div class="muted">Only the principal admin manages leagues.</div></div>`;
  const [lg, mem, pf] = await Promise.all([S.sb.from('leagues').select('id,name,admin_email,created_at,is_test').order('id'), S.sb.from('league_members').select('league_id,user_id,role'), S.sb.from('profiles').select('user_id,display_name').eq('approved', true).order('display_name')]);
  if (lg.error) return `<div class="card plain"><div class="msg err">${esc(lg.error.message)}</div><div class="small muted">If this mentions a missing table, run the v0.20 migration first.</div></div>`;
  const cnt = id => (mem.data || []).filter(m => m.league_id === id).length;
  const tl = lg.data.find(l => l.is_test), ts = tl ? (await S.sb.from('seasons').select('id,year').eq('league_id', tl.id).limit(1)).data?.[0] : null;
  const practiceCard = `<div class="card plain"><div class="h2">Practice league</div>${tl ? `<div class="small muted">A private copy of a season to rehearse on. Only you can see it. No emails or notifications are sent from it and the real autopilot ignores it. Each tap plays out the next part of the season with random picks and results.</div>
      <div class="rowbtns" style="flex-wrap:wrap">${tl.id === S.leagueId ? '' : '<button class="btn small" data-act="openLeague" data-id="' + tl.id + '">Open practice league</button>'}
        <button class="btn small" data-act="practiceStep" data-season="${ts?.id}">Play next step</button>
        <button class="btn small" data-act="practiceStep" data-season="${ts?.id}" data-whole="1">Play a whole race</button>
        <button class="btn small ghost" data-act="deletePractice" data-id="${tl.id}">Delete practice league</button></div>` : `<div class="small muted">Make a private copy of ${S.season ? 'the ' + S.season.year + ' season' : 'a season'} (same owners, races and rules, with no picks or results) to rehearse on. Only you can see it. No emails or notifications are sent from it and the real autopilot ignores it.</div>
      ${S.season ? '<button class="btn" data-act="createPractice">Create practice league</button>' : ''}`}</div>`;
  return practiceCard + `<div class="card plain"><div class="h2">Leagues</div><div class="small muted">Only you can create leagues. If the admin you name doesn't have an account yet, they're invited automatically and become the league's admin when they sign up with that email. Their league emails will reply to that address. After creating the league, tap Open to set up its first season.</div>
    <div class="list">${lg.data.map((l, i) => { const nmOf = id => (pf.data || []).find(p => p.user_id === id)?.display_name || '?';
      return `<div class="item" style="background:${i % 2 ? 'var(--row2)' : 'var(--row)'}"><div class="head"><div><b>${esc(l.name)}</b><div class="small muted">${cnt(l.id)} members${l.admin_email ? ' · replies to ' + esc(l.admin_email) : ''}</div></div>${l.is_test ? '<span class="pill grey">PRACTICE</span> ' : ''}<span style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;justify-content:flex-end"><button class="btn small ghost" data-act="renameLeague" data-id="${l.id}" data-name="${esc(l.name)}">Rename</button>${l.id === S.leagueId ? '<span class="pill green">VIEWING</span>' : `<button class="btn small" data-act="openLeague" data-id="${l.id}">Open</button>`}</span></div>
      <details style="margin-top:6px"><summary class="small muted" style="cursor:pointer">People in this league</summary>${(mem.data || []).filter(m => m.league_id === l.id).map(m => `<div style="display:flex;align-items:center;gap:6px;justify-content:space-between;padding:4px 0;border-top:1px solid var(--line)"><span>${esc(nmOf(m.user_id))} <span class="pill ${m.role === 'admin' ? '' : 'grey'}">${m.role === 'admin' ? 'ADMIN' : 'MEMBER'}</span></span>
        <span style="display:flex;gap:6px"><button class="btn small ghost" data-act="setLeagueRole" data-league="${l.id}" data-user="${m.user_id}" data-role="${m.role === 'admin' ? 'member' : 'admin'}">${m.role === 'admin' ? 'Make member' : 'Make admin'}</button>${m.user_id === S.me.user_id ? '' : `<button class="btn small ghost" data-act="dropLeagueMember" data-league="${l.id}" data-user="${m.user_id}" aria-label="Remove">✕</button>`}</span></div>`).join('')}</details></div>`; }).join('')}</div></div>
    <div class="card plain"><div class="h2">Add someone to a league</div><div class="small muted">They need an account first. League admins can run that league's races, picks, results and money. Members just play.</div>
      <form data-form="leaguemember" style="display:flex;flex-direction:column;gap:12px">
        <div class="field"><label for="lm-l">League</label><select class="inp" id="lm-l" name="league">${lg.data.map(l => `<option value="${l.id}">${esc(l.name)}</option>`).join('')}</select></div>
        <div class="field"><label for="lm-u">Person</label><select class="inp" id="lm-u" name="user">${(pf.data || []).map(p => `<option value="${p.user_id}">${esc(p.display_name)}</option>`).join('')}</select></div>
        <div class="field"><label for="lm-r">Role</label><select class="inp" id="lm-r" name="role"><option value="member">Member</option><option value="admin">League admin</option></select></div>
        <button class="btn" type="submit">Add to league</button></form></div>
    <div class="card plain"><div class="h2">Create a league</div>
      <form data-form="newleague" style="display:flex;flex-direction:column;gap:12px">
        <div class="field"><label for="nl-n">League name</label><input class="inp" id="nl-n" name="name" required maxlength="60"></div>
        <div class="field"><label for="nl-e">League admin's email</label><input class="inp" id="nl-e" name="email" type="email" inputmode="email" required></div>
        <button class="btn" type="submit">Create league</button></form></div>
    <div class="card plain"><div class="small muted">Each league has its own seasons, members and admins. A league admin only has power inside their league, and members can't see other leagues.</div></div>`;
}

/* ---------- season recap ---------- */
async function recapView() {
  const s = S.season; if (!s) return soon('Season recap');
  await loadRaces();
  if (!S.seasonComplete) return `<div class="card plain"><div class="h2">${s.year} season recap</div><div class="muted">The recap opens once the season is complete.</div></div>`;
  const [rc, bal] = await Promise.all([S.sb.rpc('get_recap', { p_season: s.id, p_rebuild: !!S.recapRebuild }), qc('bal:' + s.id, () => S.sb.from('v_my_balance').select('*').eq('season_id', s.id))]);
  S.recapRebuild = false;
  if (rc.error) return `<div class="card plain"><div class="msg err">${esc(rc.error.message)}</div><div class="small muted">If this says a function does not exist, run the v0.24 database step.</div></div>`;
  const tot = { data: rc.data.tot }, rp = { data: rc.data.rp }, dr = { data: rc.data.dr }, bp = { data: rc.data.bs }, fav = { data: rc.data.fav }, td = { data: rc.data.td };
  const teamSet = new Set();   // Team Names on: show the team name wherever the recap names an owner
  [tot.data, rp.data].forEach(a => (a || []).forEach(x => { const n = tmName(x.owner_id, null); if (n) { x.display_name = n; teamSet.add(n); } }));
  const rounds = [...new Set(rp.data.map(r => r.round))].sort((x, y) => x - y);
  if (!rounds.length || !tot.data.length) return `<div class="card plain"><div class="h2">${s.year} season recap</div><div class="muted">The recap fills in once races have been scored.</div></div>`;
  const nm = Object.fromEntries(tot.data.map(t => [t.owner_id, t.display_name])), owners = tot.data.map(t => t.owner_id);
  const raceName = Object.fromEntries(S.races.map(r => [r.round, shortName(r.name)])), raceOfId = Object.fromEntries(S.races.map(r => [r.id, r.round]));
  const ord = i => i + (['th', 'st', 'nd', 'rd'][(i % 100 >> 3 ^ 1 && i % 10 < 4) ? i % 10 : 0]);
  const pay = {}, pts = {}; owners.forEach(o => { pay[o] = {}; pts[o] = {}; });
  rp.data.forEach(r => { if (pay[r.owner_id]) { pay[r.owner_id][r.round] = Number(r.payout); pts[r.owner_id][r.round] = Number(r.points); } });
  const cum = {}, rank = {}; owners.forEach(o => cum[o] = []);
  rounds.forEach((rd, i) => owners.forEach(o => cum[o].push((i ? cum[o][i - 1] : 0) + (pay[o][rd] || 0))));
  owners.forEach(o => rank[o] = []);
  rounds.forEach((rd, i) => { const sorted = [...owners].sort((x, y) => cum[y][i] - cum[x][i]); sorted.forEach((o, k) => rank[o].push(k + 1)); });
  const leaderAt = i => owners.find(o => rank[o][i] === 1);
  let leadChanges = 0; for (let i = 1; i < rounds.length; i++) if (leaderAt(i) !== leaderAt(i - 1)) leadChanges++;
  const champ = [...tot.data].sort((x, y) => (x.season_rank || 99) - (y.season_rank || 99))[0];
  const ledFor = rounds.filter((_, i) => leaderAt(i) === champ.owner_id).length;
  const top3 = [...tot.data].sort((x, y) => (x.season_rank || 99) - (y.season_rank || 99)).slice(0, 3);
  const climb = o => { let best = { d: 0 }; for (let i = 0; i < rounds.length; i++) for (let j = i + 1; j < rounds.length; j++) { const d = rank[o][i] - rank[o][j]; if (d > best.d) best = { d, from: rank[o][i], to: rank[o][j], r1: rounds[i], r2: rounds[j] }; } return best; };
  const hit = {}, trip = {}; owners.forEach(o => { hit[o] = { p: 0, s: 0 }; trip[o] = 0; });
  rc.data.osp.forEach(r => { if (!hit[r.owner_id]) return; hit[r.owner_id].p += Number(r.picks); hit[r.owner_id].s += Number(r.scoring); trip[r.owner_id] += Number(r.trips); });
  const rate = o => hit[o].p ? hit[o].s / hit[o].p : 0;
  const maxBy = (arr, f) => arr.reduce((b, x) => (b === null || f(x) > f(b)) ? x : b, null);
  const wins = {}; owners.forEach(o => wins[o] = 0);
  rounds.forEach(rd => { const m = Math.max(...owners.map(o => pts[o][rd] || 0)); if (m > 0) owners.forEach(o => { if ((pts[o][rd] || 0) === m) wins[o]++; }); });
  const tripTop = maxBy(owners, o => trip[o]), winTop = maxBy(owners, o => wins[o]), rateTop = maxBy(owners.filter(o => hit[o].p >= 10), o => rate(o)) || owners[0];
  const comeback = maxBy(owners, o => climb(o).d);
  const single = maxBy(rp.data, r => Number(r.payout));
  const zeros = rounds.map(rd => ({ rd, n: owners.filter(o => (pts[o][rd] || 0) === 0).length })), toughest = maxBy(zeros, z => z.n);
  const me = S.me.user_id, mine = tot.data.find(t => t.owner_id === me), bestRace = mine ? maxBy(rounds.map(rd => ({ rd, v: pay[me][rd] || 0 })), x => x.v) : null;
  const mc = mine ? climb(me) : null, mbp = bp.data.find(b => b.owner_id === me), mfav = fav.data?.find(b => b.owner_id === me), mb = bal.data?.find(b => b.owner_id === me);
  const dn2 = n => String(n || '').trim().split(/\s+/).slice(-1)[0];
  const picked = [...dr.data].sort((x, y) => y.picks - x.picks).slice(0, 4), qual = dr.data.filter(d => d.picks >= 8);
  const paid = [...qual].sort((x, y) => Number(y.avg_pay) - Number(x.avg_pay)).slice(0, 2);
  const over = [...qual].sort((x, y) => y.picks - x.picks).slice(0, 5).sort((x, y) => Number(x.avg_pay) - Number(y.avg_pay))[0];
  const chip = t => `<span class="pill grey mono" style="display:inline-block;margin:0 6px 6px 0">${esc(t)}</span>`;
  const row = (l, v) => `<div class="split" style="align-items:center;gap:10px"><span class="muted" style="font-size:14px;white-space:nowrap">${l}</span><span class="mono" style="font-size:13px;text-align:right">${v}</span></div>`;
  const stat = (v, l) => `<div style="text-align:center"><div class="big" style="font-size:24px">${v}</div><div class="small muted">${l}</div></div>`;
  // chart: cumulative $ for top 3 and you
  const show = [...new Set([...top3.map(t => t.owner_id), me])].filter(o => cum[o]), W = 340, H = 150, mx = Math.max(1, ...show.map(o => cum[o].at(-1)));
  const X = i => 8 + (W - 16) * (rounds.length > 1 ? i / (rounds.length - 1) : 0), Y = v => H - 10 - (H - 20) * v / mx;
  const cols = ['var(--amber)', 'var(--green)', '#7aa2d6', '#c9c9d1'];
  const lines = show.map((o, k) => `<polyline fill="none" stroke="${o === me ? 'var(--text)' : cols[k % cols.length]}" stroke-width="${o === me ? 2.6 : 1.8}" points="${cum[o].map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ')}"/>`).join('');
  const legend = show.map((o, k) => `<span class="small" style="color:${o === me ? 'var(--text)' : cols[k % cols.length]}">● ${esc(nm[o])}${o === me ? ' (you)' : ''}</span>`).join(' ');
  const gaps = [...tot.data].sort((x, y) => Number(y.earned) - Number(x.earned)).map((t, i, arr) => i ? Math.abs(Number(arr[i - 1].earned) - Number(t.earned)) : 99999), closest = Math.min(...gaps.slice(1));
  const paidOut = tot.data.reduce((x, t) => x + Number(t.earned) + Number(t.podium_prize || 0), 0), st = mb ? settleOf(mb) : 0;
  const short = n => { if (teamSet.has(n)) return n; const p = String(n || '').trim().split(/\s+/); return p.length > 1 ? p[0] + ' ' + p[p.length - 1][0] + '.' : p[0] || ''; };
  const top = td.data?.[0], medal = ['#d4af37', '#c4c7d0', '#cd7f32'];
  const award = (name, desc) => `<div style="padding:10px 0;border-top:1px solid var(--line)"><div style="font-size:16px;font-weight:700;text-align:left">${name}</div><div style="text-align:right;font-size:14px;color:var(--amber);margin-top:2px">${desc}</div></div>`;
  const podium = (t, i) => { const h = [64, 46, 34][i]; return `<div style="display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:4px;flex:1;min-width:0"><div style="font-weight:700;font-size:${i === 0 ? 16 : 14}px;text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%">${esc(short(t.display_name))}</div><div class="mono small" style="color:var(--green)">${money(t.earned)}</div><div style="width:100%;height:${h}px;border-radius:8px 8px 0 0;background:${medal[i]};color:#111;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:20px">${i + 1}</div></div>`; };
  const pod = [top3[1], top3[0], top3[2]].map((t, k) => t ? podium(t, [1, 0, 2][k]) : '<div style="flex:1"></div>').join('');
  const wl = st > 0.004 ? '+' + money(st) : st < -0.004 ? '−' + money(-st) : '$0.00';
  return `<div class="card" style="border-top:3px solid var(--amber)"><div class="eyebrow">${s.year} season recap · ${rounds.length} races</div>
      <div class="small muted">Champion</div><div class="big" style="font-size:32px;color:var(--amber)">${esc(short(champ.display_name))}</div>
      <div class="muted"><span style="color:var(--green)">${money(champ.earned)} earned</span> · led for ${ledFor} race${ledFor === 1 ? '' : 's'}</div>
      <div style="display:flex;gap:8px;align-items:flex-end;margin-top:8px">${pod}</div></div>
    ${mine ? `<div class="card plain" style="border-top:3px solid var(--green)"><div class="eyebrow">Your season · ${esc(S.me.display_name)}</div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px">${stat(`<span style="color:var(--amber)">${ord(mine.season_rank || 0)}</span>`, 'final rank')}${stat(`<span style="color:var(--green)">+${money(mine.earned)}</span>`, 'earned')}${stat(Math.round(rate(me) * 100) + '%', 'picks scored')}</div>
      <div style="display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--line);padding-top:10px">
        ${bestRace && bestRace.v > 0 ? row('Best race', `${esc(raceName[bestRace.rd] || 'R' + bestRace.rd)} · <span style="color:var(--green)">+${money(bestRace.v)}</span>`) : ''}
        ${trip[me] > 0 ? row('Triple pick hits', trip[me]) : ''}
        ${mbp && Number(mbp.pts) > 0 ? row('Best pick', `${esc(dn2(mbp.name))} · R${mbp.round} · <span style="color:var(--amber)">${fmtPts(mbp.pts)} pts</span><br><span class="muted">P${mbp.finish_position} for ${fmtPts(mbp.base_points)} base × ${fmtPts(mbp.multiplier)}</span>`) : ''}
        ${mfav ? row('Favourite pick', `${esc(dn2(mfav.name))} · ${mfav.picks} picks`) : ''}
        ${mc && mc.d > 0 ? row('Biggest climb', `${ord(mc.from)} → ${ord(mc.to)} (R${mc.r1}–R${mc.r2})`) : ''}</div></div>` : ''}
    <div class="card plain" style="border-top:3px solid var(--amber)"><div class="eyebrow">League awards</div><div style="display:flex;flex-direction:column">
      ${trip[tripTop] > 0 ? award('⚡ Most triple pick hits', `${esc(nm[tripTop])} · ${trip[tripTop]}`) : ''}
      ${wins[winTop] > 0 ? award('🏆 Most race wins', `${esc(nm[winTop])} · ${wins[winTop]}`) : ''}
      ${comeback && climb(comeback).d > 0 ? award('📈 Comeback of the year', `${esc(nm[comeback])} · +${climb(comeback).d} places`) : ''}
      ${award('🎯 Best pick hit-rate', `${esc(nm[rateTop])} · ${Math.round(rate(rateTop) * 100)}%`)}
      ${top ? award('⭐ Best pick of the season', `${esc(dn2(top.name))} · ${fmtPts(top.pts)} pts · R${top.round} · picked by ${top.owners} owner${Number(top.owners) === 1 ? '' : 's'}`) : ''}
      ${single ? award('🪙 Biggest single payout', `${esc(nm[single.owner_id] || single.display_name)} · ${money(single.payout)} (R${single.round})`) : ''}
      ${toughest && toughest.n > 0 ? award('🥶 Toughest weekend', `${esc(raceName[toughest.rd] || 'R' + toughest.rd)} · ${toughest.n} zeros`) : ''}</div></div>
    <div class="card plain"><div class="eyebrow">Season in a line</div><div class="small muted">Cumulative $ by round</div>
      <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Cumulative earnings by round">${lines}</svg><div style="display:flex;flex-wrap:wrap;gap:10px">${legend}</div>
      <div class="small muted">Lead changes: ${leadChanges}${isFinite(closest) ? ' · Closest finish: ' + money(closest) : ''}</div></div>
    <div class="card plain"><div class="eyebrow">Most picked drivers</div><div>${picked.map(d => chip(`${dn2(d.name)} · ${d.picks} picks`)).join('')}</div>
      <div class="eyebrow" style="margin-top:6px">Drivers that paid off most</div><div>${paid.map(d => chip(`${dn2(d.name)} · ${money(d.avg_pay)} avg`)).join('')}</div>
      ${over ? `<div class="eyebrow" style="margin-top:6px">Most overrated</div><div>${chip(`${dn2(over.name)} · ${money(over.avg_pay)} avg`)}</div>` : ''}</div>
    ${mb ? `<div class="card" style="border-top:3px solid ${st >= 0 ? 'var(--green)' : 'var(--amber)'}"><div class="eyebrow">Money</div><div class="small muted">Your winnings/owings</div>
      <div class="big" style="font-size:40px;color:${st > 0.004 ? 'var(--green)' : st < -0.004 ? 'var(--amber)' : 'var(--text)'}">${wl}</div>
      <a href="#/money" style="color:var(--amber)">See Money for the full statement</a></div>` : ''}
    ${can('settings') ? '<div style="text-align:center"><button class="btn small ghost" data-act="rebuildRecap">Refresh recap numbers</button><div class="small muted">The recap is saved after it is first built. Use this if a result was corrected.</div></div>' : ''}`;
}

/* ---------- race breakdown (everyone) ---------- */
const STATUS_LABEL = { classified: 'FINISHED', nc: 'NOT CLASSIFIED', dnf: 'DNF', dns: 'DNS', dq: 'DQ' };
async function raceView() {
  const s = S.season; if (!s) return soon('Race breakdown');
  await loadRaces();
  const done = S.races.filter(r => ['final', 'results_pending'].includes(r.status));
  if (!done.length) return `<div class="card plain"><div class="h2">Race breakdown</div><div class="muted">No race has results yet. The breakdown appears here after each race.</div></div>`;
  if (!done.find(r => r.id === S.raceSel)) S.raceSel = done.at(-1).id;
  const race = done.find(r => r.id === S.raceSel);
  { const gate = spoilerGate(); if (gate && race.id === gate.id) return raceNav(raceListFor('race'), race, 'race', done.at(-1).id) + gateView(gate); }
  const [sc, sr, dr, rp, ps, pk, hist] = await Promise.all([
    S.sb.from('v_session_scores').select('driver_id,finish_position,status,effective_position,base_points,row_rank,multiplier,driver_points').eq('race_id', race.id).eq('session_type', 'race'),
    S.sb.from('sheet_rows').select('row_rank,multiplier,driver_id').eq('race_id', race.id),
    S.sb.from('drivers').select('id,code,name,nickname,team,headshot_url,vegas_odds'),
    qc('rpr:' + race.id, () => S.sb.from('v_owner_race_points').select('owner_id,display_name,points,all_owner_points,race_pot,payout,sprint_points,sprint_pot').eq('race_id', race.id)),
    qc('osr:' + race.id, () => S.sb.from('v_owner_session_points').select('owner_id,n_scoring,bonus_points').eq('race_id', race.id).eq('session_type', 'race')),
    S.sb.from('picks').select('owner_id,row_rank').eq('race_id', race.id),
    qc('rpb:' + s.id + ':' + race.round, () => S.sb.from('v_owner_race_points').select('owner_id,round,points').eq('season_id', s.id).lt('round', race.round))
  ]);
  for (const r of [sc, sr, dr, rp, ps, pk, hist]) if (r.error) throw r.error;
  const drv = Object.fromEntries(dr.data.map(d => [d.id, d]));
  const byRow = {}; sr.data.forEach(r => byRow[r.row_rank] = r);
  const scoreByDriver = Object.fromEntries(sc.data.map(x => [x.driver_id, x]));
  const rowInfo = rank => { const r = byRow[rank]; if (!r) return null; const sd = scoreByDriver[r.driver_id]; const d = drv[r.driver_id];
    return { rank, name: dn(d), team: d?.team, drv: d, mult: Number(r.multiplier), pos: sd?.finish_position, status: sd?.status, base: Number(sd?.base_points || 0), pts: Number(sd?.driver_points || 0) }; };
  const bonus = Object.fromEntries(ps.data.map(x => [x.owner_id, Number(x.bonus_points)]));
  const picksBy = {}; pk.data.forEach(p => (picksBy[p.owner_id] ||= []).push(p.row_rank));
  const top = sc.data.filter(x => x.status === 'classified').sort((a, b) => a.finish_position - b.finish_position).slice(0, 6);
  const chip = (lead, d, tail) => `<span style="display:inline-flex;align-items:center;gap:4px;white-space:nowrap"><b>${lead}</b><i style="display:block;width:3px;height:12px;border-radius:2px;background:${teamColor(d?.team)}"></i>${esc(d?.code || '?')}${tail ? ` <span class="muted">${tail}</span>` : ''}</span>`;
  const posLabel = x => x.status && x.status !== 'classified' ? STATUS_LABEL[x.status] : 'P' + x.finish_position;
  const byFinish = [...sc.data].sort((a, b) => a.finish_position - b.finish_position || a.driver_id - b.driver_id);
  const byPoints = [...sc.data].sort((a, b) => Number(b.driver_points) - Number(a.driver_points) || a.finish_position - b.finish_position);
  const toggleCard = (title, chipsHtml, listHtml, hint) => `<details class="card plain" style="padding:10px 12px;gap:6px"><summary style="cursor:pointer;list-style:none;display:flex;flex-direction:column;gap:6px">
      <span class="split" style="align-items:center"><span class="eyebrow">${title}</span><span class="small muted">${hint} <span class="chev" aria-hidden="true">▾</span></span></span>
      <span style="display:flex;gap:9px;flex-wrap:nowrap;overflow:hidden;font-size:11px" class="mono">${chipsHtml}</span></summary>
      <div class="list" style="margin-top:6px">${listHtml}</div></details>`;
  const finishersCard = toggleCard('Top finishers',
    byFinish.filter(x => x.status === 'classified').slice(0, 5).map(x => chip(x.finish_position, drv[x.driver_id])).join(''),
    byFinish.map((x, i) => { const d = drv[x.driver_id]; const pts = Number(x.driver_points);
      return `<div class="tr" style="grid-template-columns:40px minmax(0,1fr) auto;min-height:40px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}"><span class="mono small muted">${esc(posLabel(x))}</span>
        <span style="display:flex;align-items:center;gap:9px;min-width:0">${tface(d)}<span style="min-width:0"><span class="nm">${esc(dn(d))}</span> <span class="mono small muted">${esc(d?.code || '')}</span>
        <div class="small muted">${x.row_rank ? 'rank ' + x.row_rank + ' · × ' + Number(x.multiplier).toFixed(1) : 'not on the list'}</div></span></span>
        <span class="num" style="font-weight:700;color:${pts > 0 ? 'var(--text)' : 'var(--mute)'}">${fmtPts(pts)}</span></div>`; }).join(''), 'full grid');
  const scorersCard = toggleCard('Top scorers',
    byPoints.filter(x => Number(x.driver_points) > 0).slice(0, 5).map(x => chip(fmtPts(x.driver_points), drv[x.driver_id])).join('') || '<span class="muted">nobody scored</span>',
    byPoints.map((x, i) => { const d = drv[x.driver_id]; const pts = Number(x.driver_points);
      return `<div class="tr" style="grid-template-columns:30px minmax(0,1fr) auto;min-height:40px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}"><span class="mono small muted">${i + 1}</span>
        <span style="display:flex;align-items:center;gap:9px;min-width:0">${tface(d)}<span style="min-width:0"><span class="nm">${esc(dn(d))}</span> <span class="mono small muted">${esc(d?.code || '')}</span>
        <div class="small muted">${esc(posLabel(x))} · ${fmtPts(x.base_points)} pts${x.row_rank ? ' × ' + Number(x.multiplier).toFixed(1) : ''}</div></span></span>
        <span class="num" style="font-weight:700;color:${pts > 0 ? 'var(--green)' : 'var(--mute)'}">${fmtPts(pts)}</span></div>`; }).join(''), 'all drivers');
  const owners = [...rp.data].sort((a, b) => Number(b.points) - Number(a.points) || a.display_name.localeCompare(b.display_name));
  const pot = Number(owners[0]?.race_pot || 0), totalPts = Number(owners[0]?.all_owner_points || 0);
  const mine = owners.find(o => o.owner_id === S.me.user_id);
  const prevBest = {}; hist.data.forEach(h => { prevBest[h.owner_id] = Math.max(prevBest[h.owner_id] ?? -1, Number(h.points)); });
  const topPts = owners.length ? Number(owners[0].points) : 0;
  const kind = o => Number(o.points) > 0 && Number(o.points) === topPts ? 'top' : (Number(o.points) > 0 && prevBest[o.owner_id] !== undefined && Number(o.points) > prevBest[o.owner_id]) ? 'pb' : '';
  const kcol = { top: 'var(--purple)', pb: 'var(--green)', '': '' };
  const detail = o => { const rows = (picksBy[o.owner_id] || []).sort((a, b) => a - b).map(rowInfo).filter(Boolean);
    return `<div style="padding:4px 4px 8px;display:flex;flex-direction:column;gap:6px">${rows.map(r => `<div style="display:flex;align-items:center;gap:9px">${tface(r.drv)}
      <div style="flex:1"><div class="nm" style="font-size:13px">${esc(r.name)}</div><div class="small muted">${r.status && r.status !== 'classified' ? STATUS_LABEL[r.status] : r.pos ? 'P' + r.pos : 'no result'} · ${r.base} × ${r.mult.toFixed(1)}</div></div>
      <span class="mono" style="font-weight:700">${r.pts.toFixed(1)}</span></div>`).join('')}
      ${bonus[o.owner_id] ? `<div class="small" style="color:var(--green)">+${bonus[o.owner_id]} bonus for scoring with all picks</div>` : ''}</div>`; };
  const list = owners.map((o, i) => { const you = o.owner_id === S.me.user_id, k = kind(o), c = kcol[k] ? `color:${kcol[k]}` : '';
    return `<details class="tr${you ? ' you' : ''}" style="display:block;padding:0;${you ? '' : `background:${i % 2 ? 'var(--row2)' : 'var(--row)'}`}"><summary class="rr">
      <span class="pos${i === 0 && Number(o.points) > 0 ? ' top' : ''}">${i + 1}</span>${teamsOn() ? `<span class="nm rrn" style="${c};display:flex;align-items:center;gap:8px">${tmFace(o.owner_id, o.display_name, 24)}<span style="min-width:0">${esc(tmName(o.owner_id, o.display_name))}${you ? '<span class="tag">YOU</span>' : ''}</span></span>` : `<span class="nm rrn" style="${c}">${esc(o.display_name)}${you ? '<span class="tag">YOU</span>' : ''}</span>`}
      <span class="num rrp" style="${c || 'color:var(--mute)'}">${Number(o.points).toFixed(1)} pts</span><span class="num rrm">${money(o.payout)}</span></summary>${detail(o)}</details>`; }).join('');
  const head = raceHead({ race, total: S.races.filter(r => r.status !== 'cancelled').length, tag: '', pills: `<span class="pill ${race.status === 'final' ? 'green' : 'grey'}">${race.status === 'final' ? 'FINAL' : 'PROVISIONAL'}</span>${pursePillHtml(s, race)}` })
    + raceNav(raceListFor('race'), race, 'race', done.at(-1).id);
  let sprintCard = '';
  await loadScoring();
  if (isSprintWeekend(race)) {
    const [ss, so, sp] = await Promise.all([
      S.sb.from('v_session_scores').select('driver_id,finish_position,status,base_points,multiplier,driver_points').eq('race_id', race.id).eq('session_type', 'sprint'),
      S.sb.from('v_owner_session_points').select('owner_id,pick_points').eq('race_id', race.id).eq('session_type', 'sprint'),
      S.sb.from('v_sprint_pick_eff').select('owner_id,row_rank').eq('race_id', race.id)]);
    const names = Object.fromEntries((rp.data || []).map(x => [x.owner_id, tmName(x.owner_id, x.display_name)]));
    const spRow = Object.fromEntries((sp.data || []).map(x => [x.owner_id, x.row_rank]));
    const fin = (ss.data || []).filter(x => x.status === 'classified' && Number(x.base_points) > 0).sort((a, b) => a.finish_position - b.finish_position);
    const owners = (so.data || []).map(x => ({ id: x.owner_id, pts: Number(x.pick_points), row: spRow[x.owner_id] })).sort((a, b) => b.pts - a.pts);
    const potLine = rp.data && rp.data[0] && Number(rp.data.find(x => Number(x.sprint_pot) > 0)?.sprint_pot) > 0 ? ` · sprint pot ${money(rp.data.find(x => Number(x.sprint_pot) > 0).sprint_pot)}` : '';
    sprintCard = `<div class="sect"><span class="h2">Sprint results</span><span class="small muted">SATURDAY SPRINT${esc(potLine)}</span></div>` + (fin.length ? `
      <div class="list">${fin.map((x, i) => { const d = drv[x.driver_id]; return `<div class="tr" style="grid-template-columns:34px minmax(0,1fr) auto;min-height:40px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}"><span class="mono small muted">P${x.finish_position}</span>
        <span style="display:flex;align-items:center;gap:9px;min-width:0">${tface(d)}<span class="nm">${esc(dn(d))}</span> <span class="mono small muted">${esc(d?.code || '')}</span></span>
        <span class="num muted">${fmtPts(x.base_points)} pts</span></div>`; }).join('')}</div>
      <div class="sect"><span class="h2">Sprint picks</span><span class="small muted">× multiplier</span></div>
      <div class="list">${owners.map((o, i) => { const rr = sr.data.find(z => z.row_rank === o.row), d = drv[rr?.driver_id];
        return `<div class="tr${o.id === S.me.user_id ? ' you' : ''}" style="grid-template-columns:minmax(0,1fr) auto auto;min-height:40px;${o.id === S.me.user_id ? '' : `background:${i % 2 ? 'var(--row2)' : 'var(--row)'}`}">${teamsOn() ? `<span style="display:flex;align-items:center;gap:8px;min-width:0">${tmFace(o.id, names[o.id], 22)}<span class="nm">${esc(names[o.id] || '?')}</span></span>` : `<span class="nm">${esc(names[o.id] || '?')}</span>`}
        <span class="mono small muted">${esc(d?.code || '?')} ×${Number(rr?.multiplier || 0).toFixed(1)}</span><span class="num" style="font-weight:700;color:${o.pts > 0 ? 'var(--text)' : 'var(--mute)'}">${fmtPts(o.pts)}</span></div>`; }).join('')}</div>`
      : '<div class="card plain muted">Sprint results aren\'t in yet. They load on their own after the sprint.</div>');
  }
  return `${head}
    ${race.status === 'results_pending' ? '<div class="msg">These results are provisional until the admin finalizes the race. Payouts can still change.</div>' : ''}
    ${mine ? `<div class="card" style="border-top-color:var(--amber)"><div class="split" style="align-items:center"><div><div class="eyebrow">Your race</div><div class="small muted">${Number(mine.points).toFixed(1)} points</div></div><div class="mono" style="font-size:26px;font-weight:700">${money(mine.payout)}</div></div></div>` : ''}
    ${finishersCard}
    ${scorersCard}
    <div class="sect"><span class="h2">Race results</span><span class="small muted">${totalPts.toFixed(1)} pts shared · tap a row</span></div>
    <div class="small" style="padding:0 4px"><span style="color:var(--purple)">● Top score</span> &nbsp; <span style="color:var(--green)">● Personal best</span></div>
    <div class="list">${list || '<div class="muted" style="padding:8px 4px">No picks were made for this race.</div>'}</div>
    ${sprintCard}`;
}



/* ---------- driver and owner profile cards ---------- */
const posText = x => x.status === 'classified' ? 'P' + (x.effective_position ?? x.finish_position) : x.status === 'nc' ? 'NC' : (STATUS_LABEL[x.status] || '—');
async function driverCard(id) {
  const season = S.season; if (!season) return;
  dialog('<div class="dcard"><div class="muted" style="padding:48px 0;text-align:center">Loading…</div></div>').classList.add('bare');
  const finals = S.races.filter(r => ['final', 'results_pending'].includes(r.status));
  const [dq, fq, sq] = await Promise.all([
    S.sb.from('drivers').select('id,code,name,nickname,team,headshot_url').eq('id', id).single(),
    S.sb.from('fia_standings').select('after_round,driver_id,points').eq('season_id', season.id).order('after_round', { ascending: false }).limit(80),
    finals.length ? S.sb.from('v_session_scores').select('race_id,effective_position,finish_position,status,base_points,multiplier,driver_points').eq('driver_id', id).eq('session_type', 'race').in('race_id', finals.map(r => r.id)) : Promise.resolve({ data: [] })]);
  if (dq.error) { dialog(`<div class="dcard"><div class="msg err">${esc(dq.error.message)}</div><button class="btn ghost" data-act="closeCard">Close</button></div>`).classList.add('bare'); return; }
  const d = dq.data, latest = fq.data?.[0]?.after_round, cur = (fq.data || []).filter(x => x.after_round === latest).sort((a, b) => Number(b.points) - Number(a.points));
  const mi = cur.findIndex(x => x.driver_id === id), fiaPts = mi >= 0 ? Number(cur[mi].points) : null;
  let fiaPos = null; if (mi >= 0) { fiaPos = mi + 1; while (fiaPos > 1 && Number(cur[fiaPos - 2].points) === fiaPts) fiaPos--; }
  const byRace = Object.fromEntries((sq.data || []).map(x => [x.race_id, x]));
  const total = (sq.data || []).reduce((a, x) => a + Number(x.driver_points || 0), 0), c = teamColor(d.team), u = hsUrl(d);
  const stat = (k, v) => `<div class="dstat"><span>${k}</span><b>${v}</b></div>`;
  const back = finals.map(r => { const x = byRace[r.id]; return x ? `<tr><td>${esc(shortName(r.name).replace(/ GP$/, ''))}</td><td>${esc(posText(x))}</td><td>${fmtPts(x.base_points)}</td><td>${x.multiplier != null ? '×' + Number(x.multiplier).toFixed(1) : '—'}</td><td><b>${fmtPts(x.driver_points)}</b></td></tr>` : `<tr class="muted"><td>${esc(shortName(r.name).replace(/ GP$/, ''))}</td><td colspan="4">did not take part</td></tr>`; }).join('');
  dialog(`<div class="dcard"><button class="dclose" data-act="closeCard" aria-label="Close">✕</button>
    <div class="flip3d" data-act="flipCard"><div class="fface front" style="--tc:${c}">
      <div class="dphoto" style="--tc:${c}">${u ? `<img class="face-img" src="${esc(u)}" alt="" referrerpolicy="no-referrer">` : `<span class="mono" style="font-size:28px">${esc(d.code || '')}</span>`}</div>
      <div class="big" style="font-size:24px;text-align:center">${esc(d.name)}</div>
      <div class="mono muted" style="text-align:center">${esc(d.code || '')}${d.team ? ' · ' + esc(d.team) : ''}</div>
      <div class="dstats">${stat('Constructor', esc(d.team || '—'))}${stat('FIA points', fiaPts === null ? '—' : fmtPts(fiaPts))}${stat('FIA position', fiaPos ? 'P' + fiaPos : '—')}${stat('Fantasy points', fmtPts(total))}</div>
      <div class="small muted" style="text-align:center">${latest ? 'FIA standings after round ' + latest + ' · ' : ''}tap the card for race by race</div></div>
    <div class="fface back"><div class="eyebrow" style="text-align:center">${esc(dn(d))} · race by race</div>
      <div class="dscroll"><table class="dtab"><thead><tr><th>Race</th><th>Finish</th><th>Pts</th><th>×</th><th>Fantasy</th></tr></thead><tbody>${back || '<tr><td colspan="5" class="muted">No races yet.</td></tr>'}</tbody></table></div>
      <div class="small muted" style="text-align:center">Pts = face value · tap to flip back</div></div></div></div>`).classList.add('bare');
}
/* top of the owner pop-up: with Team Names on, the logo and team name lead and the owner's own name sits below in small print */
const ocHead = (id, name, fs) => {
  const tn = tmName(id, null);
  if (!teamsOn()) return `<div class="big" style="font-size:${fs}px">${esc(name)}</div>`;
  return `<div style="display:flex;align-items:center;gap:12px;margin:2px 0 4px">${tmFace(id, name, 56)}<div style="min-width:0"><div class="big" style="font-size:${fs}px;overflow-wrap:anywhere">${esc(tn || name)}</div>${tn ? `<div class="small muted">${esc(name)}</div>` : ''}</div></div>`;
};
async function ownerCard(id, name) {
  const season = S.season; if (!season) return;
  dialog('<div class="dcard"><div class="muted" style="padding:48px 0;text-align:center">Loading…</div></div>').classList.add('bare');
  const finals = S.races.filter(r => ['final', 'results_pending'].includes(r.status));
  if (!finals.length) { dialog(`<div class="dcard"><button class="dclose" data-act="closeCard" aria-label="Close">✕</button>${ocHead(id, name, 24)}<div class="muted">No races have finished yet.</div></div>`).classList.add('bare'); return; }
  const ids = finals.map(r => r.id);
  const [pk, sr, rp] = await Promise.all([
    S.sb.from('picks').select('race_id,row_rank').eq('owner_id', id).in('race_id', ids),
    S.sb.from('sheet_rows').select('race_id,row_rank,drivers(id,code,team)').in('race_id', ids),
    S.sb.from('v_owner_race_points').select('race_id,points,payout').eq('owner_id', id).in('race_id', ids)]);
  const seat = {}; (sr.data || []).forEach(x => { seat[x.race_id + ':' + x.row_rank] = x.drivers; });
  const picks = {}; (pk.data || []).forEach(x => (picks[x.race_id] ||= []).push(x.row_rank));
  const res = Object.fromEntries((rp.data || []).map(x => [x.race_id, x]));
  const total = (rp.data || []).reduce((a, x) => a + Number(x.payout || 0), 0), pts = (rp.data || []).reduce((a, x) => a + Number(x.points || 0), 0);
  const rows = finals.map(r => { const ds = (picks[r.id] || []).sort((a, b) => a - b).map(k => seat[r.id + ':' + k]).filter(Boolean), x = res[r.id];
    return `<div class="orow"><div class="oname">${esc(shortName(r.name).replace(/ GP$/, ''))}<span class="mono small muted"> R${r.round}</span></div>
      <div class="ochips">${ds.length ? ds.map(d => `<span class="ochip"><i style="background:${teamColor(d.team)}"></i>${esc(d.code || '?')}</span>`).join('') : '<span class="small muted">no picks</span>'}</div>
      <div class="oamt"><b>${x ? money(x.payout) : '—'}</b><span class="mono small muted">${x ? fmtPts(x.points) + ' pts' : ''}</span></div></div>`; }).join('');
  dialog(`<div class="dcard"><button class="dclose" data-act="closeCard" aria-label="Close">✕</button>
    <div class="eyebrow">${esc(String(season.year))} season</div>${ocHead(id, name, 26)}
    <div class="split" style="align-items:flex-end"><div><div class="mono" style="font-size:28px;font-weight:700;color:var(--green)">${money(total)}</div><div class="small muted">earned from races</div></div><div style="text-align:right"><div class="mono" style="font-size:20px;font-weight:700">${fmtPts(pts)}</div><div class="small muted">fantasy points</div></div></div>
    <div class="dscroll olist">${rows}</div></div>`).classList.add('bare');
}

/* ---------- race calendar ---------- */
async function raceLocations(year) {            // round -> {locality, country}; cached on this device
  const key = 'locs' + year;
  try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Object.keys(c).length) return c; } catch (e) { /* ignore */ }
  try {
    const res = await fetch(`${JOLPICA}/${year}.json?limit=100`); if (!res.ok) return {};
    const out = {}; (await res.json()).MRData.RaceTable.Races.forEach(x => { out[x.round] = { locality: x.Circuit?.Location?.locality || '', country: x.Circuit?.Location?.country || '' }; });
    if (Object.keys(out).length) localStorage.setItem(key, JSON.stringify(out));
    return out;
  } catch (e) { return {}; }
}
async function calendarView() {
  const s = S.season; if (!s) return soon('Race calendar');
  await loadRaces();
  let locs = {};
  if (S.races.some(r => !r.locality)) {
    locs = await raceLocations(s.year);
    if (can('schedule') && Object.keys(locs).length && !S['locSaved' + s.id]) {      // save them once so everyone sees them without a lookup
      S['locSaved' + s.id] = true;
      Promise.all(S.races.filter(r => !r.locality && locs[r.round]).map(r => S.sb.from('races').update({ locality: locs[r.round].locality, country: locs[r.round].country }).eq('id', r.id))).then(invalidate).catch(() => {});
    }
  }
  const purse = S.ownerCount * Number(s.buy_in) - (s.podium_prizes || []).reduce((a, b) => a + Number(b), 0);
  const next = S.races.find(r => !['final', 'cancelled'].includes(r.status));
  const done = S.races.filter(r => r.status === 'final').length, active = S.races.filter(r => r.status !== 'cancelled').length;
  const rows = S.races.map(r => {
    const L = r.locality ? { locality: r.locality, country: r.country } : (locs[r.round] || {}), where = [L.locality, L.country].filter(Boolean).join(', ');
    const past = ['final', 'results_pending'].includes(r.status), canc = r.status === 'cancelled', isNext = next && r.id === next.id;
    const pct = Number(r.pot_pct), pctTxt = pct > 0 ? pct.toFixed(2).replace(/\.?0+$/, '') + '%' : '—';
    return `<div class="cal${past ? ' past' : ''}${canc ? ' canc' : ''}${isNext ? ' next' : ''}">
      <span class="calr">${r.round}</span>
      <div style="min-width:0"><div class="nm">${esc(shortName(r.name))}${isNext ? '<span class="tag">NEXT</span>' : ''}${canc ? '<span class="tag" style="background:var(--line);color:var(--text)">CANCELLED</span>' : ''}</div>
        <div class="small muted">${esc(where || ' ')}</div>
        <div class="mono small muted">${r.race_start ? esc(fmt(r.race_start, { weekday: 'short', month: 'short', day: 'numeric' }).toUpperCase()) : 'DATE TBC'}</div></div>
      <div class="calp"><div class="mono" style="font-weight:700">${canc ? '—' : money(racePurse(s, r))}</div><div class="mono small muted">${canc ? '' : pctTxt}</div></div>
      <span class="calc" aria-label="${past ? 'Completed' : ''}">${past ? '✓' : ''}</span></div>`;
  }).join('');
  return `<div class="card"><div class="eyebrow">${s.year} season</div><div class="big" style="font-size:28px">Race calendar</div>
      <div class="small muted">${done} of ${active} races complete${next ? ` · next: ${esc(shortName(next.name))}` : ''}. Pots are shown as a dollar amount and a share of the race purse.</div></div>
    <div class="list">${rows || '<div class="card plain muted">No races have been added yet.</div>'}</div>`;
}

/* ---------- admin: results ---------- */
async function resultsAdmin() {
  if (!canView('results')) return '<div class="card plain muted">You do not have the Results privilege.</div>';
  const s = S.season; if (!s) return '<div class="card plain muted">Create a season first.</div>';
  await loadRaces();
  const list = S.races.filter(r => r.status !== 'cancelled');
  if (!list.length) return '<div class="card plain muted">No races yet.</div>';
  if (!list.find(r => r.id === S.resRace)) {
    const now = Date.now();
    S.resRace = (list.find(r => r.status !== 'final' && r.race_start && new Date(r.race_start) <= now) || list.find(r => r.status !== 'final') || list.at(-1)).id;
  }
  const race = list.find(r => r.id === S.resRace);
  await loadScoring();
  if (!isSprintWeekend(race)) S.resSession = 'race'; const sess = S.resSession === 'sprint' ? 'sprint' : 'race';
  const [res, ent] = await Promise.all([
    S.sb.from('results').select('driver_id,finish_position,status,raw_position_text,raw_status,needs_review,drivers(id,code,name,nickname,team,headshot_url)').eq('race_id', race.id).eq('session_type', sess).order('finish_position').order('driver_id'),
    S.sb.from('race_entries').select('driver_id', { count: 'exact', head: true }).eq('race_id', race.id)
  ]);
  if (res.error) throw res.error;
  const flagged = res.data.filter(r => r.needs_review).length;
  const rows = res.data.map((r, i) => `<div class="tr srt" data-id="${esc(r.drivers?.code)}" style="grid-template-columns:30px 24px minmax(0,1fr) auto auto;min-height:46px;background:${i % 2 ? 'var(--row2)' : 'var(--row)'}">${GRIP}
      <span class="mono small muted slotno">${r.finish_position >= 999 ? '–' : r.finish_position}</span>
      <span style="display:flex;align-items:center;gap:9px;min-width:0">${tface(r.drivers)}<span style="min-width:0"><span class="nm">${esc(dn(r.drivers))}</span><div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.raw_status || '')}</div></span></span>
      <span class="pill ${r.status === 'classified' ? 'grey' : r.status === 'dq' ? 'red' : ''}" style="font-size:10px;padding:3px 7px">${STATUS_LABEL[r.status]}${r.needs_review ? ' ⚑' : ''}</span>
      <button class="btn small ghost" style="min-height:36px;padding:0 10px" data-act="editResult" data-code="${esc(r.drivers?.code)}" data-status="${r.status}" data-pos="${r.finish_position}" data-name="${esc(dn(r.drivers))}">Edit</button></div>`).join('');
  const sessPick = isSprintWeekend(race) ? `<div class="seg" role="tablist" style="margin:0 0 8px"><a href="#" data-act="resSess" data-s="race" class="${sess === 'race' ? 'on' : ''}">Race</a><a href="#" data-act="resSess" data-s="sprint" class="${sess === 'sprint' ? 'on' : ''}">Sprint</a></div>` : '';
  return `<div class="card plain">${sessPick}<div class="field"><label for="rs-r">Race</label><select class="inp" id="rs-r" data-change="resrace">${list.map(r => `<option value="${r.id}" ${r.id === race.id ? 'selected' : ''}>R${r.round} · ${esc(shortName(r.name))} (${esc(r.status.replace('_', ' '))})</option>`).join('')}</select></div>
      <div class="rowbtns"><span class="pill ${race.status === 'final' ? 'green' : 'grey'}">${esc(race.status.replace('_', ' ').toUpperCase())}</span>
        <span class="small muted">${res.data.length} results loaded${ent.count ? ' · ' + ent.count + ' on the grid' : ''}${s.review_results ? ' · review is ON' : ' · review is OFF (finalizes itself)'}</span></div></div>
    <div class="card plain"><div class="h2">Get the results</div><div class="muted small">Loads the official classification from the F1 data service. Loading again replaces earlier rows, but your manual edits are overwritten, so edit after loading.</div>
      <form data-form="importresults"><button class="btn" type="submit">Load ${sess === 'sprint' ? 'SPRINT' : 'race'} results for round ${race.round}</button></form></div>
    ${res.data.length ? `<div class="sect"><span class="h2">Classification</span>${flagged ? `<span class="pill red">${flagged} TO CHECK</span>` : ''}</div>
      ${flagged ? '<div class="msg">⚑ marks a driver who has a finishing position but isn\'t a clean finish. Check it, tap Edit if it needs changing, then finalize.</div>' : ''}
      <div class="muted small" style="padding:0 4px">Drag the handle to change the finishing order, then save it.</div>
      <div class="list" id="reslist" data-sortable data-dirty="saveresorder">${rows}</div>
      <button class="btn" id="saveresorder" data-act="saveResultOrder" disabled>Save new order</button>
      <div class="rowbtns">${race.status === 'final' ? '<button class="btn ghost" style="flex:1" data-act="reopenRace" data-id="' + race.id + '">Reopen (late penalty)</button>' : '<button class="btn" style="flex:1" data-act="finalizeRace" data-id="' + race.id + '" data-flagged="' + flagged + '">Finalize and pay out</button>'}</div>
      <div class="card plain"><div class="h2">After finalizing</div><div class="muted small">Load the FIA standings for this round (Grid tab) so the next sheet is ordered correctly.</div></div>` : ''}`;
}

/* ---------- actions (buttons) ---------- */
const act = {
  driverCard(el) { if (spoilerBlock()) return; driverCard(+el.dataset.id); },
  ownerCard(el) { if (spoilerBlock()) return; ownerCard(el.dataset.id, el.dataset.name); },
  revealResults() {
    const r = spoilerGate(); if (!r) return;
    setFlag('rev_' + S.season.id, r.id);
    closeDialog(); render().then(() => { S.leaderChecked = false; checkLeader(); });
  },
  flipCard(el) { el.classList.toggle('flipped'); },
  closeCard() { closeDialog(); },
  chartNudge(el) { const c = S.chart, d = +el.dataset.d, n = c.rounds.length; c.sel = c.sel === null || c.sel === undefined ? (d < 0 ? n - 1 : 0) : Math.max(0, Math.min(n - 1, c.sel + d)); paintChartSel(); },
  chartClear() { S.chart.sel = null; paintChartSel(); },
  flipPurse() {
    S.purseMode = S.purseMode === 'pct' ? 'usd' : 'pct'; localStorage.setItem('purseMode', S.purseMode);
    document.querySelectorAll('[data-act=flipPurse]').forEach(el => el.textContent = S.purseMode === 'pct' ? el.dataset.pct : el.dataset.usd);
  },
  flipTime() {
    S.timeMode = S.timeMode === 'date' ? 'count' : 'date'; localStorage.setItem('timeMode', S.timeMode);
    document.querySelectorAll('[data-dl]').forEach(paintTime);
  },
  raceNav(el) {
    const list = raceListFor(el.dataset.kind), key = el.dataset.kind === 'pick' ? 'pickRaceId' : 'raceSel';
    const i = list.findIndex(r => r.id === S[key]) + (+el.dataset.dir);
    if (list[i]) { S[key] = list[i].id; if (key === 'pickRaceId') S.pc = null; }
    render().then(() => window.scrollTo(0, 0));
  },
  raceCurrent(el) { if (el.dataset.kind === 'pick') { S.pickRaceId = null; S.pc = null; } else S.raceSel = null; render().then(() => window.scrollTo(0, 0)); },
  goCalendar() { act.closeMenu(); S.calDone = false; location.hash = '#/calendar'; },
  async dlBackup() {
    const b = await run(fetchBackup, null); if (!b) return;
    saveBlob(`f1-league-backup-${stamp()}.json`, new Blob([JSON.stringify(b, null, 1)], { type: 'application/json' }));
    flash('Backup downloaded. Keep it somewhere safe.', 'ok'); render();
  },
  async dlCsv() {
    const b = await run(fetchBackup, null); if (!b) return;
    const files = CSV_TABLES.map(t => ({ name: t + '.csv', text: toCsv(b.tables?.[t]) })).filter(f => f.text);
    saveBlob(`f1-league-spreadsheets-${stamp()}.zip`, makeZip(files));
    flash('Spreadsheets downloaded.', 'ok'); render();
  },
  closeDlgReload() { closeDialog(); },
  reload: () => location.reload(),
  async signout() { invalidate(); await S.sb.auth.signOut(); S.me = null; S.season = null; S.pc = null; S.seasonsLoaded = false; location.hash = '#/home'; render(); },
  authmode(el, ev) { ev.preventDefault(); authView($('#app'), el.dataset.mode); },
  async forgot(el, ev) {
    ev.preventDefault(); const email = prompt('Enter your email and we will send a reset link:'); if (!email) return;
    const r = await run(() => S.sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: location.origin + location.pathname }), 'Reset link sent. Check your email.');
    authView($('#app'));
  },
  async toggleSeason(el) {
    const id = el.dataset.id;
    await run(() => el.dataset.in === '1' ? S.sb.from('season_owners').delete().eq('season_id', S.season.id).eq('owner_id', id) : S.sb.from('season_owners').insert({ season_id: S.season.id, owner_id: id }));
    render();
  },
  async toggleApproved(el) {
    const ok = el.dataset.ok === '1';
    if (ok && !confirm('Block this person from the app? Their history stays.')) return;
    await run(() => S.sb.rpc('set_member_approved', { p_user: el.dataset.id, p_approved: !ok, p_league: S.leagueId || 1 }), ok ? 'Blocked.' : 'Approved.'); render();
  },
  async removeFromLeague(el) {
    if (!confirm(`Remove ${el.dataset.name} from ${S.league?.name || 'this league'}? Their history stays.`)) return;
    await run(() => S.sb.rpc('remove_league_member', { p_league: S.leagueId || 1, p_user: el.dataset.id }), 'Removed.'); render();
  },
  async openLeague(el) { act.pickLeague(el); },
  async teamEdit(el) {
    const L = +el.dataset.league, U = el.dataset.user, me = U === S.me.user_id, lg = (S.leagues || []).find(l => l.id === L);
    const r = await S.sb.from('league_teams').select('team_name,logo').eq('league_id', L).eq('user_id', U).maybeSingle();
    const t = r.data || {}, who = me ? 'Your team' : 'Team for ' + (S.userDir?.users?.find(u => u.user_id === U)?.display_name || (S.peopleCache || []).find(p => p.user_id === U)?.display_name || 'this owner');
    dialog(`<form data-form="teamsave" data-league="${L}" data-user="${esc(U)}" style="display:flex;flex-direction:column;gap:12px">
      <div class="h2">${esc(who)}</div><div class="small muted">${esc(lg?.name || '')}</div>
      <div style="display:flex;align-items:center;gap:14px"><span id="tm-prev" class="face" style="width:76px;height:76px;--tc:var(--line)"></span>
        <div style="display:flex;flex-direction:column;gap:8px"><button type="button" class="btn small" data-act="teamPick">Choose a logo</button><button type="button" class="btn small ghost" data-act="teamNoLogo">Remove logo</button></div></div>
      <input type="file" id="tm-file" accept="image/*" hidden data-change="teamfile">
      <input type="hidden" name="logo" id="tm-logo" value="${esc(t.logo || '')}"><input type="hidden" name="logo0" value="${esc(t.logo ? '1' : '')}">
      <div class="small muted" id="tm-note">Any picture works. It is cut into a circle from the centre and made small.</div>
      <div class="field"><label for="tm-n">Team name (up to 30 characters)</label><input class="inp" id="tm-n" name="team" maxlength="30" value="${esc(t.team_name || '')}" placeholder="Leave empty to use the owner's name"></div>
      <div class="rowbtns"><button class="btn" type="submit">Save team</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
    teamPreview();
  },
  teamPick() { $('#tm-file')?.click(); },
  teamNoLogo() { const i = $('#tm-logo'); if (i) i.value = ''; teamPreview(); },
  renameLeague(el) {
    dialog(`<form data-form="renameleague" data-id="${+el.dataset.id}" style="display:flex;flex-direction:column;gap:12px">
      <div class="h2">Rename league</div>
      <div class="field"><label for="rl-n">League name</label><input class="inp" id="rl-n" name="name" required maxlength="60" value="${esc(el.dataset.name)}"></div>
      <div class="small muted">Only the name changes. Members, seasons, picks and money stay as they are.</div>
      <div class="rowbtns"><button class="btn" type="submit">Save name</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
    setTimeout(() => { const i = document.getElementById('rl-n'); if (i) { i.focus(); i.select(); } }, 50);
  },
  async createPractice() {
    const r = await run(() => S.sb.rpc('create_practice_league', { p_source_season: S.season.id }), 'Practice league created.');
    if (r) { S.seasonsLoaded = false; await loadSeason(true); render(); }
  },
  async practiceStep(el) {
    const r = await run(() => S.sb.rpc('practice_step', { p_season: +el.dataset.season, p_whole_race: !!el.dataset.whole }));
    if (r) { const st = r.data || {}; flash(st.done ? 'The practice season is finished.' : (st.steps || []).join(' · ') || 'Done.', 'ok'); S.pc = null; S.scoring = null; render(); }
  },
  async deletePractice(el) {
    if (!confirm('Delete the practice league and everything in it? Your real leagues are not touched.')) return;
    const r = await run(() => S.sb.rpc('delete_practice_league', { p_league: +el.dataset.id }), 'Practice league deleted.');
    if (r) { if (S.leagueId === +el.dataset.id) { localStorage.removeItem('leagueId'); localStorage.removeItem('seasonId'); } S.season = null; S.seasonsLoaded = false; await loadSeason(true); location.hash = '#/home'; render(); }
  },
  async setLeagueRole(el) { await run(() => S.sb.rpc('add_league_member', { p_league: +el.dataset.league, p_user: el.dataset.user, p_role: el.dataset.role }), 'Updated.'); render(); },
  async dropLeagueMember(el) { if (!confirm('Remove this person from the league?')) return; await run(() => S.sb.rpc('remove_league_member', { p_league: +el.dataset.league, p_user: el.dataset.user }), 'Removed.'); render(); },
  async acceptAdminTerms() { await setFlag('admin_terms_v1', new Date().toISOString().slice(0, 10)); closeDialog(); },
  async renameOwner(el) {
    const n = prompt('New display name:', el.dataset.name); if (!n || n === el.dataset.name) return;
    await run(() => S.sb.rpc('rename_owner', { p_user: el.dataset.id, p_name: n }), 'Renamed.'); render();
  },
  async cancelInvite(el) { await run(() => S.sb.rpc('cancel_invite', { p_email: el.dataset.email }), 'Invite cancelled.'); render(); },
  async shareLink() {
    const url = location.origin + location.pathname;
    const text = `Join our F1 fantasy league: ${url}\nTap "Create account" and use this email address. Then add it to your home screen.`;
    if (navigator.share) { try { await navigator.share({ title: 'F1 Fantasy League', text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    try { await navigator.clipboard.writeText(text); flash('Link and instructions copied. Paste them into a message.', 'ok'); } catch { prompt('Copy this message:', text); }
    render();
  },
  ufClear() { S.uf = ufDefault(); render(); },
  manageUser(el) {
    const D = S.userDir, G = S.groups || [], u = (D?.users || []).find(x => x.user_id === el.dataset.id); if (!u) return;
    const o = (g, sel) => `<option value="${g.id}" ${sel === g.id ? 'selected' : ''}>${esc(g.name)}</option>`;
    const appSel = D.can_assign_app ? `<div class="field"><label for="mu-app">All leagues</label><select class="inp" id="mu-app" name="app"><option value="">None</option>${G.filter(g => g.scope === 'app').map(g => o(g, u.app_group)).join('')}</select></div>` : '';
    const lgSel = D.leagues.filter(l => l.can_assign).map(l => { const m = (u.leagues || []).find(x => x.league_id === l.id);
      return `<div class="field"><label for="mu-l${l.id}">${esc(l.name)}</label><select class="inp" id="mu-l${l.id}" name="lg_${l.id}">${m ? (m.group_id ? '' : '<option value="">Individual privileges (keep)</option>') : '<option value="">Not in this league</option>'}${G.filter(g => g.scope === 'league').map(g => o(g, m?.group_id)).join('')}</select></div>`; }).join('');
    dialog(`<form data-form="usergroups" data-id="${u.user_id}" style="display:flex;flex-direction:column;gap:8px;max-height:80vh;overflow:auto">
      <div class="h2">${esc(u.display_name)} · groups</div>${appSel}${lgSel || (appSel ? '' : '<div class="muted small">You cannot assign groups in any league.</div>')}
      <div class="small muted">${G.map(g => `<div><b>${esc(g.name)}:</b> ${esc(g.description)}</div>`).join('')}</div>
      <div class="rowbtns"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  editGroup(el) {
    const isNew = el.dataset.id === 'new', g = isNew ? { name: '', description: '', scope: 'league', is_admin: false, perms: {}, is_system: false } : (S.groups || []).find(x => x.id === +el.dataset.id); if (!g) return;
    const ro = !S.userDir?.principal, dis = ro ? 'disabled' : '';
    dialog(`<form data-form="savegroup" data-id="${isNew ? 'new' : g.id}" data-scope="${g.scope}" style="display:flex;flex-direction:column;gap:6px;max-height:80vh;overflow:auto">
      <div class="h2">${isNew ? 'New group' : esc(g.name)}</div>
      ${g.is_system ? '' : `<div class="field"><label for="g-n">Name</label><input class="inp" id="g-n" name="name" value="${esc(g.name)}" maxlength="40" required ${dis}></div>`}
      <div class="field"><label for="g-d">Description</label><textarea class="inp" id="g-d" name="desc" rows="2" maxlength="200" ${dis}>${esc(g.description)}</textarea></div>
      ${isNew ? `<div class="field"><label for="g-s">Applies to</label><select class="inp" id="g-s" name="scope"><option value="league">One league at a time</option><option value="app">All leagues</option></select></div>` : `<div class="small muted">${g.scope === 'app' ? 'Applies to all leagues.' : 'Assigned one league at a time.'}</div>`}
      ${g.scope === 'league' ? `<label class="check"><input type="checkbox" name="is_admin" ${g.is_admin ? 'checked' : ''} ${dis}> Counts as a league admin (can add and remove people in the league)</label>` : ''}
      <div class="lbl" style="margin-top:6px">What this group can open</div>
      ${PERMS.map(([k, l, d]) => { const v = g.perms?.[k], on = v === 'edit' || v === 'view';
        return `<div class="permrow" style="padding:6px 0;border-top:1px solid rgba(128,128,128,.25)"><label class="check"><input type="checkbox" name="perm" value="${k}" data-change="permcb" ${on ? 'checked' : ''} ${dis}> <b>${esc(l)}</b></label>
          <div class="small muted" style="margin:0 0 4px 30px">${esc(d)}</div>
          <label class="check" style="margin-left:30px"><input type="checkbox" name="view_${k}" ${v === 'view' ? 'checked' : ''} ${on && !ro ? '' : 'disabled'}> <span class="small">View only: can look, cannot change</span></label></div>`; }).join('')}
      <div class="rowbtns" style="margin-top:6px">${ro ? '' : '<button class="btn" type="submit">Save</button>'}${!ro && !isNew && !g.is_system ? `<button class="btn danger" type="button" data-act="deleteGroup" data-id="${g.id}">Delete</button>` : ''}<button class="btn ghost" type="button" data-act="closeDlg">${ro ? 'Close' : 'Cancel'}</button></div></form>`);
  },
  async deleteGroup(el) {
    const g = (S.groups || []).find(x => x.id === +el.dataset.id); if (!g) return;
    if (!confirm(`Delete the group "${g.name}"? Everyone in it moves to User (or loses the app-wide group).`)) return;
    const r = await run(() => S.sb.rpc('delete_privilege_group', { p_id: g.id }), 'Group deleted.'); if (r) { closeDialog(); render(); }
  },
  toggleGroupUsers(el) {
    const id = el.dataset.id; S.ugOpen = S.ugOpen || {}; S.ugOpen[id] = !S.ugOpen[id];
    const box = document.getElementById('gu-' + id); if (box) box.style.display = S.ugOpen[id] ? 'block' : 'none';
    el.setAttribute('aria-expanded', S.ugOpen[id] ? 'true' : 'false');
    const car = el.querySelector('span'); if (car) car.textContent = S.ugOpen[id] ? '▴' : '▾';
  },
  previewGroup(el) {
    const g = (S.groups || []).find(x => x.id === +el.dataset.id); if (!g) return;
    dialog(`<form data-form="previewgo" data-id="${g.id}" style="display:flex;flex-direction:column;gap:10px">
      <div class="h2">Preview as ${esc(g.name)}</div>
      <div class="msg">You will see the menus, pages and buttons this group gets. Pages set to view only are locked. <b>Nothing you do in the preview is saved.</b></div>
      <div class="small muted">The numbers and names on screen are the real ones. In real life ${g.scope === 'league' ? 'this group only ever sees the league they belong to' : 'this group sees every league'}, and the preview cannot hide data you can already see. Use the Exit preview bar at the top to come back.</div>
      <div class="rowbtns"><button class="btn" type="submit">Start preview</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  exitPreview() {
    if (S.sbReal) S.sb = S.sbReal; S.sbReal = null; S.preview = null; QC.clear();
    location.hash = '#/admin/owners'; render();
  },
  xferStart() {
    const D = S.userDir; const cands = (D?.users || []).filter(u => u.approved && !u.is_placeholder && !u.is_principal && u.email);
    if (!cands.length) { flash('There is nobody with a real account to transfer to.', 'err'); return; }
    dialog(`<form data-form="xfer1" style="display:flex;flex-direction:column;gap:8px">
      <div class="h2">Transfer principal admin</div><div class="small muted">Step 1 of 3</div>
      <div class="msg">The principal admin has full control that no other admin can take away. After the transfer <b>you become a Co-Admin</b>, and only the new principal admin can change that.</div>
      <div class="field"><label for="x-p">New principal admin</label><select class="inp" id="x-p" name="to" required><option value="">Choose a person…</option>${cands.map(u => `<option value="${u.user_id}">${esc(u.display_name)} · ${esc(u.email)}</option>`).join('')}</select></div>
      <div class="rowbtns"><button class="btn" type="submit">Continue</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  pickNav(el) {
    const list = S.races.filter(r => r.status !== 'cancelled'); const i = list.findIndex(r => r.id === S.pickRaceId) + (+el.dataset.dir);
    if (list[i]) { S.pickRaceId = list[i].id; S.pc = null; } render().then(() => window.scrollTo(0, 0));
  },
  pickCurrent() { S.pickRaceId = null; S.pc = null; render().then(() => window.scrollTo(0, 0)); },
  togglePick(el) {
    const r = +el.dataset.row; const need = S.season.picks_per_owner;
    if (S.sel.includes(r)) S.sel = S.sel.filter(x => x !== r); else if (S.sel.length < need) S.sel = [...S.sel, r]; else { flash(`You can only pick ${need}. Tap one to remove it first.`, 'err'); }
    paintPickSel();
  },
  resSess(el) { S.resSession = el.dataset.s; render(); },
  sprintPick(el) { S.sprintSel = +el.dataset.row; const sb = document.getElementById('sprintbox'); if (sb) sb.innerHTML = sprintBoxHtml(); },
  closeDialogOnly() { closeDialog(); },
  guideGo(el) { openGuide(+el.dataset.i, !!el.dataset.preview); },
  guideClose(el) { closeDialog(); if (!el.dataset.preview) setFlag('guide_seen', '1'); },
  guidePreview() { openGuide(0, true); },
  async copyStatement() { try { await navigator.clipboard.writeText(S.statementText || ''); flash('Statement copied.'); } catch (e) { flash('Could not copy. Select and copy the text instead.', 'err'); } },
  async savePicks() {
    const r = await run(() => S.sb.rpc('submit_picks', { p_race_id: S.pc.raceId, p_rows: [...S.sel].sort((a, b) => a - b) }), 'Picks saved.');
    const rc = S.races.find(x => x.id === S.pc.raceId);
    if (r && isSprintWeekend(rc)) { const eff = effSprint([...S.sel]); if (eff) await run(() => S.sb.rpc('set_sprint_pick', { p_race_id: S.pc.raceId, p_row_rank: eff })); }
    S.pcStale = true; render();
  },
  async publishSheet(el) {
    if (!confirm('Publish this sheet? Owners will be able to see it and make picks.')) return;
    await run(() => S.sb.rpc('publish_sheet', { p_race_id: +el.dataset.id }), 'Sheet published. Owners can pick now.'); S.pcStale = true; render();
  },
  editResult(el) {
    dialog(`<form data-form="editresult" data-code="${esc(el.dataset.code)}" style="display:flex;flex-direction:column;gap:10px">
      <div class="h2">${esc(el.dataset.name)}</div>
      <div class="field"><label for="er-s">Result</label><select class="inp" id="er-s" name="status">${['classified', 'nc', 'dnf', 'dns', 'dq'].map(k => `<option value="${k}" ${k === el.dataset.status ? 'selected' : ''}>${STATUS_LABEL[k]}</option>`).join('')}</select></div>
      <div class="field"><label for="er-p">Finishing position (as classified)</label><input class="inp" id="er-p" name="pos" type="number" min="1" max="999" value="${el.dataset.pos}"></div>
      <div class="muted small">A DQ moves everyone behind up. A DNF or DNS never scores and doesn't move anyone up.</div>
      <div class="rowbtns"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  async finalizeRace(el) {
    const flagged = +el.dataset.flagged;
    if (!confirm(flagged ? `${flagged} result(s) are flagged. Finalize anyway? Payouts will be calculated.` : 'Finalize this race? Payouts will be calculated and counted in the standings.')) return;
    await run(() => S.sb.rpc('finalize_race', { p_race_id: +el.dataset.id, p_acknowledge_reviews: flagged > 0 }), 'Race finalized.'); render();
  },
  async reopenRace(el) {
    if (!confirm('Reopen this race so results can be corrected? Standings will treat it as provisional until you finalize again.')) return;
    await run(() => S.sb.rpc('reopen_race', { p_race_id: +el.dataset.id }), 'Race reopened.'); render();
  },
  closeDlg: closeDialog,
  payAdd(el) {
    const rows = [...(S.moneyCache || [])].sort((a, b) => a.display_name.localeCompare(b.display_name)); const kind = el.dataset.kind || 'payment_in';
    const pick = el.dataset.owner || rows[0]?.owner_id; const r = rows.find(x => x.owner_id === pick);
    const suggest = k => { const b = rows.find(x => x.owner_id === (document.getElementById('pay-o')?.value || pick)); return b ? suggestAmount(b, k) : ''; };
    dialog(`<form data-form="payment" style="display:flex;flex-direction:column;gap:10px"><div class="h2">Record a payment</div>
      <div class="field"><label for="pay-o">Owner</label><select class="inp" id="pay-o" name="owner" data-change="paysuggest">${rows.map(b => `<option value="${b.owner_id}" ${b.owner_id === pick ? 'selected' : ''}>${esc(b.display_name)}</option>`).join('')}</select></div>
      <div class="seg" role="radiogroup"><label style="flex:1;text-align:center"><input type="radio" name="kind" value="payment_in" ${kind === 'payment_in' ? 'checked' : ''} data-change="paysuggest" style="display:none"><span class="segopt">Payment in</span></label>
        <label style="flex:1;text-align:center"><input type="radio" name="kind" value="payout" ${kind === 'payout' ? 'checked' : ''} data-change="paysuggest" style="display:none"><span class="segopt">Payout</span></label></div>
      <div class="muted small" id="pay-help">${kind === 'payout' ? 'Money the pool pays to the owner.' : 'Money the owner pays to the pool.'}</div>
      <div class="grid2"><div class="field"><label for="pay-a">Amount ($)</label><input class="inp" id="pay-a" name="amount" type="number" step="0.01" min="0.01" inputmode="decimal" value="${suggest(kind)}" required></div>
        <div class="field"><label for="pay-d">Date</label><input class="inp" id="pay-d" name="date" type="date" value="${todayIn(viewTz())}" required></div></div>
      <div class="field"><label for="pay-n">Note (optional)</label><input class="inp" id="pay-n" name="note" placeholder="e-transfer, cash…"></div>
      <div class="rowbtns"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  async payDel(el) { if (!confirm('Delete this ledger entry? The owner\'s balance will change.')) return; await run(() => S.sb.from('payments').delete().eq('id', el.dataset.id), 'Entry deleted.'); render(); },
  mergePh(el) {
    const reals = (S.peopleCache || []).filter(p => !p.is_placeholder); const first = (el.dataset.name || '').split(' ')[0].toLowerCase();
    const guess = reals.find(p => p.display_name.toLowerCase().startsWith(first));
    dialog(`<form data-form="mergeph" data-id="${el.dataset.id}" style="display:flex;flex-direction:column;gap:10px">
      <div class="h2">Merge ${esc(el.dataset.name)}</div>
      <div class="muted small">All of this placeholder's picks, points and money move to the real account you choose. The placeholder is then removed. If the real account already has the same pick, theirs is kept.</div>
      <div class="field"><label for="mg-t">Move everything to</label><select class="inp" id="mg-t" name="to">${reals.map(p => `<option value="${p.user_id}" ${p === guess ? 'selected' : ''}>${esc(p.display_name)}</option>`).join('')}</select></div>
      <div class="rowbtns"><button class="btn" type="submit">Merge</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  async delPh(el) {
    if (!confirm(`Delete the placeholder "${el.dataset.name}" and all of their picks and payments? This can't be undone.`)) return;
    await run(() => S.sb.rpc('delete_placeholder', { p_placeholder: el.dataset.id }), 'Placeholder deleted.'); render();
  },
  async delAllPh() {
    if (!confirm('Delete ALL placeholder owners and everything they own (picks, points, payments)? Real accounts are not touched. This can\'t be undone.')) return;
    const r = await run(() => S.sb.rpc('delete_all_placeholders')); if (r) flash(`Deleted ${r.data} placeholders.`, 'ok'); S.chart = null; render();
  },
  replaySplash() { playSplash(); },
  async installApp() {
    const e = S.installEvt; if (!e) return;
    e.prompt(); try { await e.userChoice; } catch (err) {}
    S.installEvt = null; render();
  },
  async pushOn() {
    try {
      if (!pushSupported()) throw new Error("This browser can't do push reminders.");
      if ((await Notification.requestPermission()) !== 'granted') throw new Error('Notifications are blocked. Allow them for this app in your phone or browser settings, then try again.');
      const reg = await navigator.serviceWorker.ready, k = await S.sb.rpc('get_vapid_public');
      if (k.error || !k.data) throw new Error('Reminders are not set up on the server yet (the v0.8 database step).');
      const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(k.data) });
      const j = sub.toJSON(), r = await S.sb.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_ua: navigator.userAgent.slice(0, 200) });
      if (r.error) throw r.error;
      await loadMe(); flash('Push reminders are on for this device.', 'ok');
    } catch (e) { flash(e.message || String(e), 'err'); }
    render();
  },
  async pushOff() {
    try {
      const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
      if (sub) { const ep = sub.endpoint; await sub.unsubscribe(); await S.sb.rpc('remove_push_subscription', { p_endpoint: ep }); }
      await loadMe(); flash('Push is off for this device.', 'ok');
    } catch (e) { flash(e.message || String(e), 'err'); }
    render();
  },
  async testNotify() {
    const r = await run(() => S.sb.rpc('request_test_notification'));
    if (!r) return;
    flash(r.data.push || r.data.email ? 'Test sent. It should arrive within a minute.' : 'Nothing to send to yet. Turn on push for this device, or tick the email box and save.', r.data.push || r.data.email ? 'ok' : 'err');
  },
  async remindNow() {
    const r = await run(() => S.sb.rpc('run_reminders_now')); if (!r) return;
    flash(r.data.queued ? `${r.data.queued} reminder(s) sent.` : 'Checked. Nobody is due a reminder right now.', 'ok'); setTimeout(render, 2500);
  },
  nudgeLater() { localStorage.setItem('pushNudge', '1'); render(); },
  async dismissNotice(el) { await run(() => S.sb.from('app_notices').update({ dismissed: true }).eq('id', el.dataset.id)); render(); },
  addPod() { const g = $('#podgrid'); const n = g.children.length + 1; g.insertAdjacentHTML('beforeend', podCell(n, 0)); $('#podcount').textContent = n + ' places'; g.lastElementChild.querySelector('input').focus(); },
  delPod() { const g = $('#podgrid'); if (g.children.length <= 1) return; g.lastElementChild.remove(); $('#podcount').textContent = g.children.length === 1 ? '1 place' : g.children.length + ' places'; },
  addMult() { const g = $('#multgrid'); const n = g.children.length + 1; const last = g.lastElementChild?.querySelector('input')?.value || '1.0'; g.insertAdjacentHTML('beforeend', multCell(n, last)); $('#multcount').textContent = n + ' rows'; },
  delMult() { const g = $('#multgrid'); if (g.children.length <= 1) return; g.lastElementChild.remove(); $('#multcount').textContent = g.children.length + ' rows'; },
  editDriver(el) {
    const d = (S.driverCache || []).find(x => x.id === +el.dataset.id); if (!d) return;
    dialog(`<form data-form="drvedit" data-id="${d.id}" style="display:flex;flex-direction:column;gap:10px">
      <div class="h2">${esc(d.name)} · ${esc(d.code || '')}</div>
      <div class="field"><label for="de-n">Nickname (shown everywhere in the app)</label><input class="inp" id="de-n" name="nickname" value="${esc(d.nickname || '')}" placeholder="${esc(d.name)}"></div>
      <div class="field"><label for="de-t">Team</label><input class="inp" id="de-t" name="team" value="${esc(d.team || '')}"></div>
      <div class="field"><label for="de-h">Headshot web address (optional)</label><input class="inp" id="de-h" name="headshot" value="${esc(d.headshot_url || '')}" placeholder="${esc(hsUrl({ ...d, headshot_url: '' }) || 'https://…/photo.png')}" inputmode="url" autocapitalize="off"></div>
      <div class="field"><label for="de-o">Vegas title odds (optional, for ordering the first race)</label><input class="inp" id="de-o" name="odds" value="${d.vegas_odds ?? ''}" inputmode="decimal" placeholder="e.g. 2.5"></div>
      <div class="muted small">Leave the nickname empty to use the full name. Leave the headshot empty to use the league-wide pattern (Admin → Grid).</div>
      <div class="rowbtns"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  cancelRace(el) {
    const r = S.races.find(x => x.id === +el.dataset.id); const s = S.season;
    const money_ = racePurse(s, r), each = S.ownerCount ? money_ / S.ownerCount : 0;
    const others = S.races.filter(x => x.id !== r.id && ['scheduled', 'open', 'locked', 'results_pending'].includes(x.status)).length;
    dialog(`<form data-form="cancelrace" data-id="${r.id}" style="display:flex;flex-direction:column;gap:10px">
      <div class="h2">Cancel round ${r.round} · ${esc(shortName(r.name))}</div>
      <div class="msg err" style="color:var(--text)">This race will not be scored. Its pot is <b>${money(money_)}</b>. What should happen to that money?</div>
      <label class="check"><input type="radio" name="mode" value="spread" ${others ? 'checked' : 'disabled'}> <span>Add it to the remaining ${others} race${others === 1 ? '' : 's'}</span></label>
      <label class="check"><input type="radio" name="mode" value="refund" ${others ? '' : 'checked'}> <span>Give it back to the owners equally (${money(each)} each)</span></label>
      <div class="rowbtns"><button class="btn" type="submit" style="background:var(--danger)">Cancel the race</button><button class="btn ghost" type="button" data-act="closeDlg">Keep the race</button></div></form>`);
  },
  cancelSeason() {
    const s = S.season; const un = S.races.filter(r => ['scheduled', 'open', 'locked', 'results_pending'].includes(r.status));
    const total = un.reduce((a, r) => a + racePurse(s, r), 0), each = S.ownerCount ? total / S.ownerCount : 0;
    dialog(`<form data-form="cancelseason" style="display:flex;flex-direction:column;gap:10px">
      <div class="h2">Cancel the ${s.year} season</div>
      <div class="msg err" style="color:var(--text)">${un.length} race${un.length === 1 ? '' : 's'} that haven't been finalized will be cancelled. Their pots add up to <b>${money(total)}</b>. What should happen to that money?</div>
      <label class="check"><input type="radio" name="mode" value="refund" checked> <span>Give it back to the owners equally (${money(each)} each)</span></label>
      <label class="check"><input type="radio" name="mode" value="keep"> <span>Keep it in the league (no refund recorded)</span></label>
      <div class="rowbtns"><button class="btn" type="submit" style="background:var(--danger)">Cancel the season</button><button class="btn ghost" type="button" data-act="closeDlg">Keep the season</button></div></form>`);
  },
  apReveal() {
    dialog(`<div style="display:flex;flex-direction:column;gap:10px"><div class="h2">Before you look</div>
      <div class="msg err" style="color:var(--text)">You're about to see every owner's picks, including races that haven't locked yet. Only go ahead if you need to fix something. Changing someone's picks is recorded as an admin change.</div>
      <div class="rowbtns"><button class="btn" data-act="apGo">Show picks</button><button class="btn ghost" data-act="closeDlg">Cancel</button></div></div>`);
  },
  apGo() { S.apUnlocked = true; closeDialog(); render(); },
  apHide() { S.apUnlocked = false; render(); },
  testLeader() { const n = ($('#lb-n')?.value || '').trim() || 'Sample Owner'; showLeaderBanner(n, true); },
  apEdit(el) {
    const c = S.apCache; if (!c) return; S.apOwner = { id: el.dataset.owner, name: el.dataset.name, sel: [...(c.picks[el.dataset.owner] || [])] }; apDialog();
  },
  apToggle(el) {
    const o = S.apOwner, r = +el.dataset.row, need = S.season.picks_per_owner;
    if (o.sel.includes(r)) o.sel = o.sel.filter(x => x !== r); else if (o.sel.length < need) o.sel = [...o.sel, r]; else flash(`Only ${need} picks. Tap one to remove it first.`, 'err');
    apPaint();
  },
  async apSave() {
    const o = S.apOwner; await run(() => S.sb.rpc('admin_set_picks', { p_race_id: S.apCache.raceId, p_owner: o.id, p_rows: [...o.sel].sort((a, b) => a - b) }), `Picks saved for ${o.name}.`);
    S.pcStale = true; closeDialog(); render();
  },
  async saveSheetOrder() {
    const ids = [...document.querySelectorAll('#sheetlist [data-id]')].map(x => +x.dataset.id); const race = S.races.find(r => r.id === S.sheetRace);
    const have = await S.sb.from('picks').select('owner_id', { count: 'exact', head: true }).eq('race_id', race.id);
    if ((have.count || 0) > 0 && !confirm('Owners have already picked for this race. Their picks stay on the same RANK numbers, so the drivers they chose will change with this new order. Continue?')) return;
    await run(() => S.sb.rpc('set_sheet_order', { p_race_id: race.id, p_driver_ids: ids }), 'New order saved.'); S.pcStale = true; render();
  },
  async saveResultOrder() {
    const codes = [...new Set([...document.querySelectorAll('#reslist [data-id]')].map(x => x.dataset.id))];
    if (!confirm('Save this finishing order? Positions are renumbered from the top of the list.')) return;
    await run(() => S.sb.rpc('set_result_order', { p_race_id: S.resRace, p_codes: codes, p_session: S.resSession === 'sprint' ? 'sprint' : 'race' }), 'Finishing order saved.'); render();
  },
  chartHi(el) { S.chart.hi = S.chart.hi === el.dataset.id ? null : el.dataset.id; const b = $('#chartbox'); if (b) b.innerHTML = chartHtml(); },
  async menu() {
    const dr = $('#drawer'); let mine = S.seasons;
    if (!can('settings') && !isAdm()) {
      const so = await S.sb.from('season_owners').select('season_id').eq('owner_id', S.me.user_id);
      const ids = new Set((so.data || []).map(x => x.season_id)); const sub = S.seasons.filter(x => ids.has(x.id) || x.id === S.season?.id); if (sub.length) mine = sub;
    }
    dr.innerHTML = `<div class="scrim" data-act="closeMenu"></div><aside role="dialog" aria-label="Menu">
      <div class="brand" style="margin:0 0 10px 4px"><img class="mark" src="icons/mark.png" alt="" width="26" height="31">${esc((S.leagues || []).length > 1 && S.league ? S.league.name : 'F1 League')}</div>
      ${(S.leagues || []).length > 1 ? `<div class="eyebrow" style="padding:4px 4px 2px">Leagues</div>${S.leagues.map(l => `<button class="dritem${l.id === S.leagueId ? ' on' : ''}" data-act="pickLeague" data-id="${l.id}"><span>${esc(l.name)}</span><small>${l.id === S.leagueId ? 'viewing' : ''}</small></button>`).join('')}` : ''}
      <div class="eyebrow" style="padding:4px 4px 2px">Seasons</div>
      ${mine.map(x => `<button class="dritem${x.id === S.season?.id ? ' on' : ''}" data-act="pickSeason" data-id="${x.id}"><span>${x.year} season</span><small>${x.id === S.season?.id ? 'viewing' : ''}</small></button>`).join('') || '<div class="muted small" style="padding:6px 4px">No seasons yet.</div>'}
      <div style="flex:1"></div>
      <button class="dritem" data-act="goInbox"><span>Notifications</span>${S.inboxUnread ? `<small style="color:var(--amber)">${S.inboxUnread} new</small>` : ''}</button>
      <button class="dritem" data-act="goCalendar">Race calendar</button>
      <button class="dritem" data-act="goRules">League rules</button>
      <button class="dritem" data-act="goLegal">Privacy &amp; terms</button>
      <button class="dritem" data-act="goProfile">Profile &amp; settings</button>
      <button class="dritem" data-act="signout">Sign out</button>
      <div class="ver" style="padding:6px 4px 0">App version v${VERSION}</div>
      <div class="ver" style="padding:2px 4px 0;font-size:10px">${COPYRIGHT}</div></aside>`;
    dr.hidden = false;
  },
  goProfile() { act.closeMenu(); location.hash = '#/profile'; },
  goRules() { act.closeMenu(); location.hash = '#/rules'; },
  async rebuildRecap() { S.recapRebuild = true; render(); },
  goLegal() { act.closeMenu(); location.hash = '#/legal'; },
  pickLeague(el) { S.uf = null; localStorage.setItem('leagueId', el.dataset.id); localStorage.removeItem('seasonId'); S.season = null; S.seasonsLoaded = false; S.pc = null; S.scoring = null; act.closeMenu(); location.hash = '#/home'; render(); },
  termsPreview() { openTerms(true); },
  async acceptTerms(el) { if (el?.dataset?.preview) { closeDialog(); return; } await setFlag('terms_v1', new Date().toISOString().slice(0, 10)); closeDialog(); if (guideDue()) setTimeout(() => openGuide(0), 300); },
  goInbox() { act.closeMenu(); location.hash = '#/inbox'; },
  async inboxDismiss() { await setFlag('inbox_seen', S.inbox[0]?.id || 0); S.inboxUnread = 0; render(); },
  async nudge(el) {
    if (!confirm('Send a reminder to every owner who has not finished their picks?')) return;
    const r = await run(() => S.sb.rpc('nudge_unpicked', { p_race_id: +el.dataset.id })); if (!r) return;
    const x = r.data || {}; flash(`Nudged ${x.owners || 0} owner(s): ${x.push || 0} push, ${x.email || 0} email${x.inapp_only ? ', ' + x.inapp_only + ' in-app only' : ''}.`, 'ok'); render();
  },
  closeMenu() { const dr = $('#drawer'); dr.hidden = true; dr.innerHTML = ''; },
  async pickSeason(el) {
    act.closeMenu(); const x = S.seasons.find(v => v.id === +el.dataset.id); if (!x) return;
    S.season = x; S.pc = null; S.pickRaceId = null; S.sheetRace = null; S.resRace = null; S.raceSel = null; S.chart = null; localStorage.setItem('seasonId', x.id);
    await loadRaces(); if (location.hash !== '#/home') location.hash = '#/home'; else render();
  },
  async genPots() {
    if (!confirm('Generate random race pots for the races that have not started? Existing pots on those races are replaced.')) return;
    await run(() => S.sb.rpc('generate_pots', { p_season_id: S.season.id }), 'Race pots generated.'); render();
  },
  async delRace(el) { if (!confirm('Delete this race, its sheet and any picks?')) return; await run(() => S.sb.from('races').delete().eq('id', el.dataset.id), 'Race deleted.'); render(); },
  editRace(el) {
    const r = S.races.find(x => x.id === +el.dataset.id); const tz = S.season.timezone;
    dialog(`<form data-form="editrace" data-id="${r.id}" style="display:flex;flex-direction:column;gap:10px">
      <div class="h2">Edit round ${r.round}</div>
      <div class="field"><label for="er-n">Name</label><input class="inp" id="er-n" name="name" value="${esc(r.name)}" required></div>
      <div class="field"><label for="er-f">Free Practice 1 (FP1) (${esc(tz)})</label><input class="inp" id="er-f" name="fp1" type="datetime-local" value="${toLocalInput(r.fp1_start, tz)}"></div>
      <div class="field"><label for="er-r">Race start (${esc(tz)})</label><input class="inp" id="er-r" name="race" type="datetime-local" value="${toLocalInput(r.race_start, tz)}"></div>
      <div class="field"><label for="er-d">Picks lock (${esc(tz)})</label><input class="inp" id="er-d" name="dl" type="datetime-local" value="${toLocalInput(r.pick_deadline, tz)}"></div>
      <label class="check"><input type="checkbox" name="sprint" ${r.is_sprint ? 'checked' : ''}> Sprint weekend</label>
      <div class="field"><label for="er-p">Race pot (% of purse)</label><input class="inp" id="er-p" name="pot" type="number" step="0.0001" value="${r.pot_pct}"></div>
      <div class="rowbtns"><button class="btn" type="submit">Save</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  }
};

/* ---------- forms ---------- */
const forms = {
  async signin(f) {
    const d = new FormData(f);
    const { error } = await S.sb.auth.signInWithPassword({ email: d.get('email').trim(), password: d.get('password') });
    if (error) { flash(error.message.includes('Invalid login') ? 'Wrong email or password.' : error.message, 'err'); authView($('#app')); }
  },
  async signup(f) {
    const d = new FormData(f);
    const { data, error } = await S.sb.auth.signUp({ email: d.get('email').trim(), password: d.get('password'), options: { data: { display_name: (d.get('name') || '').trim() } } });
    if (error) { flash(error.message, 'err'); authView($('#app'), 'create'); return; }
    if (!data.session) { flash('Account created. Check your email to confirm it, then sign in.', 'ok'); authView($('#app')); }
  },
  async importdrivers(f) {
    const year = +new FormData(f).get('year');
    let st; try { st = (await jolpica(`${year}/driverStandings.json?limit=100`)).StandingsTable.StandingsLists[0]?.DriverStandings || []; } catch (e) { flash(e.message, 'err'); return render(); }
    if (!st.length) { flash(`The ${year} driver list isn't available yet. Try last season, or add drivers by hand.`, 'err'); return render(); }
    const rows = st.filter(x => x.Driver.code).map(x => ({ code: x.Driver.code, name: `${x.Driver.givenName} ${x.Driver.familyName}`, team: x.Constructors?.at(-1)?.name || null }));
    const r = await run(() => S.sb.from('drivers').upsert(rows, { onConflict: 'code' }), `Loaded ${rows.length} drivers.`); render();
  },
  async adddriver(f) {
    const d = new FormData(f);
    await run(() => S.sb.from('drivers').upsert({ code: d.get('code').trim().toUpperCase(), name: d.get('name').trim(), team: d.get('team').trim() || null }, { onConflict: 'code' }), 'Driver saved.'); render();
  },
  async gridswap(f) {
    const d = new FormData(f); const out = d.get('out'), inn = d.get('inn');
    const r = await run(() => S.sb.rpc('swap_grid_driver', { p_season_id: S.season.id, p_out_code: out, p_in_code: inn }));
    if (r) flash(`${inn} replaces ${out} on ${r.data} upcoming race${r.data === 1 ? '' : 's'}.`, 'ok'); render();
  },
  async restore(f) {
    if ((new FormData(f).get('confirm') || '').trim() !== 'RESTORE') { flash('Type RESTORE to confirm.', 'err'); return; }
    const btn = f.querySelector('button[type=submit]'), say = m => { let e = f.querySelector('.rstat'); if (!e) { e = document.createElement('div'); e.className = 'msg rstat'; e.setAttribute('role', 'status'); f.insertBefore(e, f.querySelector('.rowbtns')); } e.textContent = m; };
    btn.disabled = true; say('Saving a safety copy of today\'s data…');
    const cur = await run(fetchBackup, null); if (!cur) { btn.disabled = false; say('Could not save the safety copy, so nothing was changed.'); return; }
    saveBlob(`f1-league-BEFORE-restore-${stamp()}.json`, new Blob([JSON.stringify(cur, null, 1)], { type: 'application/json' }));
    say('Restoring… this can take up to a minute. Please keep this screen open.');
    const r = await run(() => S.sb.rpc('restore_backup', { p: S.restoreData, p_confirm: 'RESTORE' }), null);
    if (!r) { btn.disabled = false; say('The restore failed and nothing was changed. The reason is shown at the top of the screen.'); return; }
    S.restoreData = null; closeDialog(); S.season = null; S.races = []; await loadMe(); await loadSeason(true);
    flash('Backup restored.', 'ok'); render();
  },
  async hspattern(f) {
    const v = new FormData(f).get('pattern') || '';
    const r = await run(() => S.sb.rpc('set_headshot_pattern', { p: v.trim() }), v.trim() ? 'Pattern saved.' : 'Pattern cleared.');
    if (r) { await loadHs(); render(); }
  },
  async drvedit(f) {
    const d = new FormData(f); const nick = (d.get('nickname') || '').trim();
    await run(() => S.sb.from('drivers').update({ nickname: nick || null, team: (d.get('team') || '').trim() || null, headshot_url: (d.get('headshot') || '').trim() || null, vegas_odds: (d.get('odds') || '').trim() === '' ? null : Number(d.get('odds')) }).eq('id', f.dataset.id), 'Driver saved.');
    closeDialog(); render();
  },
  async cancelrace(f) {
    const mode = new FormData(f).get('mode'); const id = +f.dataset.id;
    await run(() => mode === 'refund' ? S.sb.rpc('cancel_race_refund', { p_race_id: id }) : S.sb.rpc('cancel_race', { p_race_id: id }), mode === 'refund' ? 'Race cancelled. The pot went back to the owners.' : 'Race cancelled. The pot moved to the remaining races.');
    closeDialog(); S.pc = null; render();
  },
  async cancelseason(f) {
    const mode = new FormData(f).get('mode'); const sid = S.season.id;
    if (mode === 'refund') await run(() => S.sb.rpc('cancel_season', { p_season_id: sid }), 'Season cancelled. The money went back to the owners.');
    else await run(() => S.sb.from('races').update({ status: 'cancelled', pot_pct: 0 }).eq('season_id', sid).in('status', ['scheduled', 'open', 'locked', 'results_pending']), 'Season cancelled.');
    closeDialog(); S.pc = null; render();
  },
  async addph(f) {
    await run(() => S.sb.rpc('create_placeholder_owner', { p_name: new FormData(f).get('name'), p_season_id: S.season?.id ?? null }), 'Placeholder added.'); render();
  },
  previewgo(f) {
    const g = (S.groups || []).find(x => x.id === +f.dataset.id); if (!g) return;
    closeDialog(); S.sbReal = S.sbReal || S.sb; S.sb = guardClient(S.sbReal);
    S.preview = { id: g.id, name: g.name, scope: g.scope, perms: { ...(g.perms || {}) } };
    S.adminTab = null; location.hash = anyAdmin() ? '#/admin' : '#/home'; render();
  },
  async mergeph(f) {
    await run(() => S.sb.rpc('merge_placeholder', { p_placeholder: f.dataset.id, p_real: new FormData(f).get('to') }), 'Merged. Everything moved to the real account.');
    closeDialog(); S.chart = null; render();
  },
  async payment(f) {
    const d = new FormData(f);
    const r = await run(() => S.sb.from('payments').insert({ season_id: S.season.id, owner_id: d.get('owner'), kind: d.get('kind'), amount: +d.get('amount'), paid_on: d.get('date'), note: (d.get('note') || '').trim() || null }), 'Payment recorded.');
    if (r) closeDialog(); render();
  },
  async savegrid(f) {
    const ids = new FormData(f).getAll('d').map(Number); const s = S.season;
    if (ids.length !== (s.multipliers || []).length && !confirm(`You ticked ${ids.length} drivers but there are ${s.multipliers.length} multipliers. A sheet can't be built until they match. Save anyway?`)) return;
    const targets = S.races.filter(r => r.status === 'scheduled').map(r => r.id);
    if (!targets.length) { flash('There are no upcoming races to apply this to. Add the calendar first.', 'err'); return render(); }
    invalidate(); const del = await S.sb.from('race_entries').delete().in('race_id', targets);
    if (del.error) { flash(del.error.message, 'err'); return render(); }
    const rows = targets.flatMap(rid => ids.map(did => ({ race_id: rid, driver_id: did })));
    await run(() => S.sb.from('race_entries').insert(rows), `Grid saved to ${targets.length} races.`); render();
  },
  async importstandings(f) {
    const round = +new FormData(f).get('round'); const s = S.season;
    let list; try {
      const path = round === 0 ? `${s.year - 1}/driverStandings.json?limit=100` : `${s.year}/${round}/driverStandings.json?limit=100`;
      list = (await jolpica(path)).StandingsTable.StandingsLists[0]?.DriverStandings || [];
    } catch (e) { flash(e.message, 'err'); return render(); }
    if (!list.length) { flash(`No standings are published for ${round === 0 ? 'last season' : 'round ' + round} yet.`, 'err'); return render(); }
    const known = new Set((await S.sb.from('drivers').select('code')).data.map(d => d.code));
    const rows = list.filter(x => known.has(x.Driver.code)).map(x => ({ code: x.Driver.code, points: Number(x.points), tiebreak_points: Number(x.points) === 0 ? 1 / Number(x.position) : 0 }));
    const skipped = list.length - rows.length;
    await run(() => S.sb.rpc('import_fia_standings', { p_season_id: s.id, p_after_round: round, p_rows: rows }), `Loaded standings after round ${round} for ${rows.length} drivers${skipped ? ` (${skipped} not on your driver list were skipped)` : ''}.`); render();
  },
  async gensheet(f) {
    const pins = {}; const txt = (new FormData(f).get('pins') || '').trim();
    if (txt) for (const part of txt.split(/[,\s]+/).filter(Boolean)) { const [c, r] = part.split(':'); if (!c || !+r) { flash('Pins look like CAM:22, OCO:21', 'err'); return render(); } pins[c.toUpperCase()] = +r; }
    const race = S.races.find(r => r.id === S.sheetRace);
    const have = await S.sb.from('picks').select('owner_id', { count: 'exact', head: true }).eq('race_id', race.id);
    const replace = (have.count || 0) > 0;
    if (replace && !confirm('Owners have already picked for this race. Rebuilding the sheet clears their picks. Continue?')) return;
    const r = await run(() => S.sb.rpc('generate_sheet', { p_race_id: race.id, p_forced: pins, p_replace: replace }), 'Sheet built. Check the preview, then publish.'); S.pcStale = true; render();
  },
  async swapdriver(f) {
    const d = new FormData(f);
    await run(() => S.sb.rpc('replace_driver', { p_race_id: S.sheetRace, p_out_code: d.get('out').trim().toUpperCase(), p_in_code: d.get('inn').trim().toUpperCase() }), 'Driver swapped.'); S.pcStale = true; render();
  },
  async importresults(f) {
    const race = S.races.find(r => r.id === S.resRace), sess = S.resSession === 'sprint' ? 'sprint' : 'race';
    let list; try { list = (await jolpica(`${S.season.year}/${race.round}/${sess === 'sprint' ? 'sprint' : 'results'}.json?limit=100`)).RaceTable.Races[0]?.[sess === 'sprint' ? 'SprintResults' : 'Results'] || []; } catch (e) { flash(e.message, 'err'); return render(); }
    if (!list.length) { flash(`No results are published for round ${race.round} yet.`, 'err'); return render(); }
    const known = new Set((await S.sb.from('drivers').select('code')).data.map(d => d.code));
    const missing = list.filter(x => !known.has(x.Driver.code)).map(x => x.Driver.code);
    if (missing.length) { flash(`These drivers aren't in your driver list: ${missing.join(', ')}. Add them under Grid, then load again.`, 'err'); return render(); }
    const rows = list.map(x => ({ code: x.Driver.code, position: +x.position, position_text: x.positionText, status: x.status }));
    await run(() => S.sb.rpc('import_race_results', { p_race_id: race.id, p_rows: rows, p_session: sess }), `Loaded ${rows.length} ${sess === 'sprint' ? 'sprint ' : ''}results.`); render();
  },
  async editresult(f) {
    const d = new FormData(f);
    await run(() => S.sb.rpc('set_result', { p_race_id: S.resRace, p_code: f.dataset.code, p_status: d.get('status'), p_position: +d.get('pos') || null, p_session: S.resSession === 'sprint' ? 'sprint' : 'race' }), 'Result updated.');
    closeDialog(); render();
  },
  async newpw(f) {
    const { error } = await S.sb.auth.updateUser({ password: new FormData(f).get('password') });
    if (error) { flash(error.message, 'err'); } else { S.recovery = false; flash('Password updated.', 'ok'); }
    render();
  },
  async profile(f) {
    const d = new FormData(f);
    const r = await run(() => S.sb.from('profiles').update({ display_name: d.get('name').trim(), timezone: d.get('tz'), notify_email: d.has('email'), notify_results: d.has('results'), spoiler_guard: d.has('spoiler') }).eq('user_id', S.me.user_id), 'Saved.');
    if (r) await loadMe(); render();
  },
  async remind(f) {
    const d = new FormData(f), own = d.get('mode') === 'own', hrs = [72, 48, 24, 12, 6, 3, 2, 1].filter(h => d.has('h' + h));
    const r = await run(() => S.sb.from('profiles').update({ remind_hours: own ? hrs : null }).eq('user_id', S.me.user_id), 'Reminder times saved.');
    if (r) await loadMe(); render();
  },
  async announce(f) {
    const d = new FormData(f), title = (d.get('title') || '').trim(), body = (d.get('body') || '').trim();
    if (!title || !body) { flash('Add a title and a message.', 'err'); return; }
    if (!confirm('Send this announcement to everyone in ' + (S.league?.name || 'this league') + ' now?')) return;
    const r = await run(() => S.sb.rpc('send_announcement', { p_title: title, p_body: body, p_league_id: S.leagueId || 1 }));
    if (r) { const x = r.data || {}; flash(`Sent: ${x.push || 0} push, ${x.email || 0} email.${x.nobody ? ' ' + x.nobody + ' owner(s) have both turned off.' : ''}`, 'ok'); render(); }
  },
  async alerts(f) {
    const d = new FormData(f), hours = [72, 48, 24, 12, 6, 3, 2, 1].filter(h => d.has('h' + h));
    const r = await run(() => S.sb.rpc('set_notify_settings', { p_hours: hours, p_app_url: d.get('url') }), 'Saved.');
    if (r) render();
  },
  async invite(f) {
    const d = new FormData(f);
    const r = await run(() => S.sb.rpc('invite_owner', { p_email: d.get('email'), p_name: d.get('name'), p_season_id: d.has('addSeason') && S.season ? S.season.id : null, p_league_id: S.leagueId || 1 }));
    if (r) flash(r.data === 'joined' ? 'They already had an account. They are approved now.' : 'Added to the allow list. Now tap "Send the app link" below to tell them.', 'ok');
    render();
  },
  async usergroups(f) {
    const D = S.userDir, u = (D?.users || []).find(x => x.user_id === f.dataset.id); if (!u) return;
    const d = new FormData(f); let n = 0;
    if (D.can_assign_app && d.has('app')) { const v = d.get('app') ? +d.get('app') : null; if (v !== (u.app_group || null)) { const r = await run(() => S.sb.rpc('set_user_group', { p_user: u.user_id, p_scope: 'app', p_league: null, p_group: v })); if (!r) { f.querySelector('button[type=submit]').disabled = false; return; } n++; } }
    for (const l of D.leagues.filter(x => x.can_assign)) {
      const v = d.get('lg_' + l.id); if (!v) continue; const m = (u.leagues || []).find(x => x.league_id === l.id);
      if (m && m.group_id === +v) continue;
      const r = await run(() => S.sb.rpc('set_user_group', { p_user: u.user_id, p_scope: 'league', p_league: l.id, p_group: +v })); if (!r) { f.querySelector('button[type=submit]').disabled = false; return; } n++;
    }
    closeDialog(); flash(n ? 'Saved.' : 'Nothing changed.', n ? 'ok' : 'ok'); render();
  },
  async savegroup(f) {
    const d = new FormData(f), isNew = f.dataset.id === 'new', g = isNew ? null : (S.groups || []).find(x => x.id === +f.dataset.id);
    const perms = {}; d.getAll('perm').forEach(k => { perms[k] = d.has('view_' + k) ? 'view' : 'edit'; });
    const r = await run(() => S.sb.rpc('save_privilege_group', { p_id: isNew ? null : +f.dataset.id, p_name: isNew ? (d.get('name') || '').trim() : (g.is_system ? g.name : (d.get('name') || g.name).trim()), p_desc: (d.get('desc') || '').trim(), p_scope: isNew ? d.get('scope') : g.scope, p_is_admin: d.has('is_admin'), p_perms: perms }), 'Group saved.');
    if (r) { closeDialog(); render(); } else f.querySelector('button[type=submit]').disabled = false;
  },
  xfer1(f) {
    const id = new FormData(f).get('to'), u = (S.userDir?.users || []).find(x => x.user_id === id); if (!u) { flash('Choose a person.', 'err'); f.querySelector('button[type=submit]').disabled = false; return; }
    S.xfer = { id, name: u.display_name };
    dialog(`<form data-form="xfer2" style="display:flex;flex-direction:column;gap:8px">
      <div class="h2">Transfer principal admin</div><div class="small muted">Step 2 of 3</div>
      <div class="msg err" style="color:var(--text)">You are about to hand the principal admin role to <b>${esc(u.display_name)}</b>.</div>
      <div class="field"><label for="x-n">Type their name exactly to continue</label><input class="inp" id="x-n" name="name" autocomplete="off" required><div class="small muted">${esc(u.display_name)}</div></div>
      <div class="rowbtns"><button class="btn" type="submit">Continue</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  xfer2(f) {
    const x = S.xfer; if (!x) { closeDialog(); return; }
    if ((new FormData(f).get('name') || '').trim().toLowerCase() !== x.name.trim().toLowerCase()) { flash('That does not match their name.', 'err'); f.querySelector('button[type=submit]').disabled = false; return; }
    dialog(`<form data-form="xfer3" style="display:flex;flex-direction:column;gap:8px">
      <div class="h2">Transfer principal admin</div><div class="small muted">Step 3 of 3 · final check</div>
      <div class="msg err" style="color:var(--text)">${esc(x.name)} becomes the principal admin. You become a Co-Admin and cannot undo this yourself.</div>
      <label class="check"><input type="checkbox" name="ok" required> I understand and want to do this</label>
      <div class="field"><label for="x-c">Type TRANSFER PRINCIPAL ADMIN</label><input class="inp" id="x-c" name="confirm" autocomplete="off" autocapitalize="characters" required></div>
      <div class="rowbtns"><button class="btn" type="submit" style="background:var(--danger)">Transfer now</button><button class="btn ghost" type="button" data-act="closeDlg">Cancel</button></div></form>`);
  },
  async xfer3(f) {
    const x = S.xfer, d = new FormData(f); const btn = f.querySelector('button[type=submit]');
    if (!x || !d.has('ok') || (d.get('confirm') || '').trim() !== 'TRANSFER PRINCIPAL ADMIN') { flash('Tick the box and type the words exactly.', 'err'); btn.disabled = false; return; }
    if (!confirm(`Last chance: make ${x.name} the principal admin and become a Co-Admin yourself?`)) { btn.disabled = false; return; }
    const r = await run(() => S.sb.rpc('transfer_principal', { p_to: x.id, p_confirm: 'TRANSFER PRINCIPAL ADMIN' }));
    S.xfer = null; closeDialog();
    if (r) { flash(`${x.name} is now the principal admin. You are a Co-Admin.`, 'ok'); S.me = null; S.seasonsLoaded = false; S.userDir = null; S.adminTab = 'owners'; }
    render();
  },
  async newseason(f) {
    const year = +new FormData(f).get('year');
    const r = await run(() => S.sb.from('seasons').insert({ year, league_id: S.leagueId || 1 }).select().single(), `${year} season created.`);
    if (r) { localStorage.setItem('seasonId', r.data.id); S.season = null; S.seasonsLoaded = false; }
    render();
  },
  async season(f) {
    const d = new FormData(f); const s = S.season;
    const mult = d.getAll('m').map(v => Number(v));
    const pods = d.getAll('pod').map(v => Number(v) || 0);
    if (!pods.length || pods.some(v => v < 0)) { flash('Every prize needs an amount of 0 or more.', 'err'); return render(); }
    if (!mult.length || mult.some(v => isNaN(v) || v < 0)) { flash('Every multiplier needs a number.', 'err'); return render(); }
    const patch = {
      buy_in: +d.get('buy_in'), picks_per_owner: +d.get('picks'), podium_prizes: d.getAll('pod').map(v => Number(v) || 0),
      pot_min_pct: +d.get('pmin'), pot_max_pct: +d.get('pmax'), pot_step: +d.get('pstep'), multipliers: mult, timezone: d.get('tz'),
      pick_deadline_before_fp1: `${+d.get('fpmin') || 0} minutes`,
      first_order: d.get('first_order') || 'last_season', review_sheets: d.has('rev_sheets'), review_results: d.has('rev_results')
    };
    const r = await run(() => S.sb.from('seasons').update(patch).eq('id', s.id).select().single(), 'Settings saved.');
    if (r) S.season = r.data; render();
  },
  async import(f) {
    const hhmm = new FormData(f).get('t') || '21:30'; const s = S.season;
    let races;
    try {
      const res = await fetch(`https://api.jolpi.ca/ergast/f1/${s.year}.json?limit=100`);
      if (!res.ok) throw new Error('The calendar service answered with an error (' + res.status + ').');
      races = (await res.json()).MRData.RaceTable.Races;
    } catch (e) { flash(`Could not load the calendar: ${e.message}. You can add races by hand below.`, 'err'); return render(); }
    if (!races.length) { flash(`No ${s.year} calendar has been published yet. Try again later, or add races by hand.`, 'err'); return render(); }
    await loadRaces(); const have = new Set(S.races.map(r => r.round));
    const rows = races.filter(x => !have.has(+x.round)).map(x => {
      const fp1 = x.FirstPractice ? `${x.FirstPractice.date}T${x.FirstPractice.time || '00:00:00Z'}` : null;
      const race = `${x.date}T${x.time || '00:00:00Z'}`;
      return { season_id: s.id, round: +x.round, name: x.raceName, locality: x.Circuit?.Location?.locality || null, country: x.Circuit?.Location?.country || null, fp1_start: fp1 ? new Date(fp1).toISOString() : null, race_start: new Date(race).toISOString(), is_sprint: !!x.Sprint, pick_deadline: fp1 ? eveningBefore(new Date(fp1).toISOString(), s.timezone, hhmm) : null };
    });
    if (!rows.length) { flash('All of those races are already loaded.', 'ok'); return render(); }
    await run(() => S.sb.from('races').insert(rows), `Added ${rows.length} races. Next: generate the race pots on the Season tab.`); render();
  },
  async addrace(f) {
    const d = new FormData(f); const tz = S.season.timezone; const fp1 = fromLocalInput(d.get('fp1'), tz);
    await run(() => S.sb.from('races').insert({ season_id: S.season.id, round: +d.get('round'), name: d.get('name').trim(), fp1_start: fp1, race_start: fromLocalInput(d.get('race'), tz), pick_deadline: fp1 ? eveningBefore(fp1, tz, '21:30') : null }), 'Race added.'); render();
  },
  async replyto(f) {
    const r = await run(() => S.sb.rpc('set_league_reply_to', { p_league: S.leagueId, p_email: new FormData(f).get('email') || '' }), 'Saved.');
    if (r) { S.season = null; S.seasonsLoaded = false; await loadSeason(true); render(); }
  },
  async leaguemember(f) {
    const d = new FormData(f);
    const r = await run(() => S.sb.rpc('add_league_member', { p_league: +d.get('league'), p_user: d.get('user'), p_role: d.get('role') }), 'Added.');
    if (r) render();
  },
  async renameleague(f) {
    const d = new FormData(f), name = String(d.get('name') || '').trim();
    if (!name) { flash('Give the league a name.', 'err'); return; }
    const r = await run(() => S.sb.rpc('rename_league', { p_league: +f.dataset.id, p_name: name }), 'League renamed.');
    if (r) { closeDialog(); await loadSeason(true); render(); }
  },
  async teamsave(f) {
    const d = new FormData(f), L = +f.dataset.league, U = f.dataset.user, me = U === S.me.user_id;
    const t = ((await S.sb.from('league_teams').select('team_name,logo').eq('league_id', L).eq('user_id', U).maybeSingle()).data) || {};
    const name = String(d.get('team') || '').trim(), logo = String(d.get('logo') || '');
    let ok = true;
    if ((t.team_name || '') !== name) ok = !!(await run(() => S.sb.rpc('set_team', { p_league: L, p_user: U, p_name: name || null, p_logo: null, p_what: 'name' })));
    if (ok && (t.logo || '') !== logo) ok = !!(await run(() => S.sb.rpc('set_team', { p_league: L, p_user: U, p_name: null, p_logo: logo || null, p_what: 'logo' })));
    if (!ok) { const b = f.querySelector('button[type=submit]'); if (b) b.disabled = false; return; }
    flash(me ? 'Your team is saved.' : 'Team saved.', 'ok'); closeDialog(); await loadTeams(); render();
  },
  async newleague(f) {
    const d = new FormData(f);
    const r = await run(() => S.sb.rpc('create_league', { p_name: d.get('name'), p_admin_email: d.get('email') }), 'League created.');
    if (r) { S.seasonsLoaded = false; await loadSeason(true); render(); }
  },
  async sprint(f) {
    const d = new FormData(f), pts = String(d.get('pts') || '').split(/[\s,]+/).filter(Boolean).map(Number);
    if (!pts.length || pts.some(x => !isFinite(x) || x < 0)) { flash('Enter the sprint points as numbers separated by commas, for example 8, 7, 6, 5, 4, 3, 2, 1.', 'err'); return; }
    const pct = +d.get('pct'); if (!isFinite(pct) || pct < 0 || pct > 100) { flash('The sub-pot size must be between 0 and 100.', 'err'); return; }
    const a = await run(() => S.sb.from('season_scoring').update({ enabled: d.has('en'), pot_mode: d.get('mode') === 'separate' ? 'separate' : 'combined', sprint_pot_pct: pct, points_table: pts, quad_bonus: +d.get('quad') || 0 }).eq('season_id', S.season.id).eq('session_type', 'sprint'));
    if (!a) return;
    await run(() => S.sb.from('season_scoring').update({ triple_bonus: +d.get('triple') || 0 }).eq('season_id', S.season.id).eq('session_type', 'race'), 'Sprint settings saved.');
    S.scoring = null; S.pcStale = true; render();
  },
  async editrace(f) {
    const d = new FormData(f); const tz = S.season.timezone;
    await run(() => S.sb.from('races').update({ name: d.get('name').trim(), fp1_start: fromLocalInput(d.get('fp1'), tz), race_start: fromLocalInput(d.get('race'), tz), pick_deadline: fromLocalInput(d.get('dl'), tz), is_sprint: d.has('sprint'), pot_pct: +d.get('pot') || 0 }).eq('id', f.dataset.id), 'Race saved.');
    closeDialog(); render();
  }
};

/* ---------- drag-and-drop lists (grab the handle, drag up or down) ---------- */
function makeSortable(list) {
  let drag = null;
  const renumber = () => {
    const items = [...list.querySelectorAll('[data-id]')]; let mults = []; try { mults = JSON.parse(list.dataset.mults || '[]'); } catch (e) {}
    items.forEach((it, i) => { const a = it.querySelector('.slotno'); if (a) a.textContent = i + 1; const m = it.querySelector('.slotmult'); if (m && mults[i] != null) m.textContent = '× ' + Number(mults[i]).toFixed(1); });
    const b = $('#' + (list.dataset.dirty || '_'));
    if (b) b.disabled = false;
  };
  list.addEventListener('pointerdown', e => {
    const g = e.target.closest('[data-grip]'); if (!g) return; const item = g.closest('[data-id]'); if (!item) return;
    e.preventDefault(); try { list.setPointerCapture(e.pointerId); } catch (x) {} drag = item; item.classList.add('dragging');
  });
  list.addEventListener('pointermove', e => {
    if (!drag) return;
    const others = [...list.querySelectorAll('[data-id]')].filter(x => x !== drag);
    const after = others.find(x => { const r = x.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; });
    if (after) { if (drag.nextElementSibling !== after) list.insertBefore(drag, after); } else if (list.lastElementChild !== drag) list.appendChild(drag);
    if (e.clientY < 90) window.scrollBy(0, -10); else if (e.clientY > window.innerHeight - 130) window.scrollBy(0, 10);
    renumber();
  });
  const end = () => { if (!drag) return; drag.classList.remove('dragging'); drag = null; renumber(); };
  list.addEventListener('pointerup', end); list.addEventListener('pointercancel', end);
}
function initSortables() { document.querySelectorAll('[data-sortable]').forEach(makeSortable); }
const GRIP = '<span class="grip" data-grip aria-label="Drag to reorder" role="img"><svg viewBox="0 0 16 16"><circle cx="5" cy="3" r="1.4"/><circle cx="11" cy="3" r="1.4"/><circle cx="5" cy="8" r="1.4"/><circle cx="11" cy="8" r="1.4"/><circle cx="5" cy="13" r="1.4"/><circle cx="11" cy="13" r="1.4"/></svg></span>';

/* ---------- event wiring ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const fn = act[el.dataset.act]; if (fn) { if (el.tagName === 'A') e.preventDefault(); fn(el, e); }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-form]'); if (!f) return; e.preventDefault();
  const fn = forms[f.dataset.form]; if (!fn) return;
  const btn = f.querySelector('button[type=submit]'); if (btn) btn.disabled = true;
  try { await fn(f); } catch (err) { flash(err.message || String(err), 'err'); render(); }
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]'); if (!el) return;
  if (el.dataset.change === 'gridtoggle') { gridToggle(el); return; }
  if (el.dataset.change === 'restorefile') { restoreChosen(el); return; }
  if (el.dataset.change === 'teamfile') { const file = el.files && el.files[0]; if (!file) return; circleLogo(file).then(u => { $('#tm-logo').value = u; teamPreview(); }).catch(err => flash(err.message || String(err), 'err')); return; }
  if (el.dataset.change === 'teamsToggle') { run(() => S.sb.rpc('set_league_team_names', { p_league: S.leagueId, p_on: el.checked }), el.checked ? 'Team Names are on for this league.' : 'Team Names are off for this league.').then(async r => { if (r) { await loadSeason(true); } render(); }); return; }
  if (el.dataset.change === 'raceselect') { S.raceSel = +el.value; render(); return; }
  if (el.dataset.change === 'raceJump') { if (el.dataset.kind === 'pick') { S.pickRaceId = +el.value; S.pc = null; } else S.raceSel = +el.value; render().then(() => window.scrollTo(0, 0)); return; }
  if (el.dataset.change === 'myNext') { run(() => S.sb.rpc('set_my_next_status', { p_season_id: S.season.id, p_status: el.value }), 'Saved.').then(() => render()); return; }
  if (el.dataset.change === 'nextStatus') { run(() => S.sb.rpc('set_next_status', { p_season_id: S.season.id, p_owner: el.dataset.owner, p_status: el.value })).then(() => render()); return; }
  if (el.dataset.change === 'resrace') { S.resRace = +el.value; render(); return; }
  if (el.dataset.change === 'ufilter') { (S.uf ||= ufDefault())[el.dataset.key] = el.value; render(); return; }
  if (el.dataset.change === 'permcb') { const v = el.closest('.permrow')?.querySelector('input[name^="view_"]'); if (v) { v.disabled = !el.checked; if (!el.checked) v.checked = false; } return; }
  if (el.dataset.change === 'paysuggest') {
    const f = el.closest('form'), o = f.querySelector('[name=owner]').value, k = f.querySelector('[name=kind]:checked').value; const b = (S.moneyCache || []).find(x => x.owner_id === o);
    if (b) f.querySelector('[name=amount]').value = suggestAmount(b, k);
    $('#pay-help').textContent = k === 'payout' ? 'Money the pool pays to the owner.' : 'Money the owner pays to the pool.'; return;
  }
  if (el.dataset.change === 'aprace') { S.apRace = +el.value; render(); return; }
  if (el.dataset.change === 'sheetrace') { S.sheetRace = +el.value; render(); return; }
  if (el.dataset.change === 'season') { S.pc = null; localStorage.setItem('seasonId', el.value); S.season = S.seasons.find(s => s.id === +el.value); loadRaces().then(render); }
});
boot();
