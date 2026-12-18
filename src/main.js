const electron = require('electron');
const { app, BrowserWindow, WebContentsView, ipcMain, session, shell, Menu, nativeTheme, net, safeStorage, dialog, nativeImage } = electron;
const crypto = require('crypto');
const { ElectronBlocker } = require('@ghostery/adblocker-electron');
const path = require('path');
const fs = require('fs');
const catalog = require('./services');

const SIDEBAR_W = 76;
let sidebarHidden = false;
const sidebarWidth = () => (sidebarHidden && active ? 0 : SIDEBAR_W);
const BG = '#0b0b0f';
const components = electron.components; // present only on the castLabs (Widevine) Electron build

nativeTheme.themeSource = 'dark';
app.setAppUserModelId('com.streamhub.app'); // proper taskbar grouping/icon on Windows

// Optional hardware video decode on Linux: STREAMHUB_HWACCEL=1 npm start
if (process.platform === 'linux' && process.env.STREAMHUB_HWACCEL === '1') {
  app.commandLine.appendSwitch('enable-features', 'VaapiVideoDecoder,VaapiVideoDecodeLinuxGL');
  app.commandLine.appendSwitch('ignore-gpu-blocklist');
}

if (!app.requestSingleInstanceLock()) { app.exit(0); }

let win, active = null, fullscreenView = null, wasWindowFullscreen = false;
let modalOpen = false, overlay = null, promptShown = false, pending = null, pendingTimer = null;
const views = {};
const widevine = { ok: false, error: '' };

// ---------- persistent state ----------
const statePath = () => path.join(app.getPath('userData'), 'state.json');
let state = { enabled: catalog.filter(s => s.default).map(s => s.id), custom: [], overrides: {}, adblock: { enabled: true, exempt: [] }, offered: null, bounds: null, maximized: false };
function loadState() {
  try {
    const s = JSON.parse(fs.readFileSync(statePath(), 'utf8'));
    if (Array.isArray(s.enabled)) state.enabled = s.enabled.filter(x => typeof x === 'string');
    if (Array.isArray(s.custom)) state.custom = s.custom.filter(c => c && typeof c.id === 'string' && /^https:\/\//.test(c.url));
    if (s.overrides && typeof s.overrides === 'object') state.overrides = s.overrides;
    if (s.adblock && typeof s.adblock === 'object') state.adblock = { enabled: s.adblock.enabled !== false, exempt: Array.isArray(s.adblock.exempt) ? s.adblock.exempt.filter(x => typeof x === 'string') : [] };
    state.offered = Array.isArray(s.offered) ? s.offered : null;
    state.bounds = s.bounds || null; state.maximized = !!s.maximized; sidebarHidden = false;
  } catch {}
}
const saveState = () => { try { fs.writeFileSync(statePath(), JSON.stringify({ ...state, sidebarHidden })); } catch {} };

const base = (id) => catalog.find(s => s.id === id) || state.custom.find(s => s.id === id);
function fgFor(hex) {
  const n = parseInt(hex.slice(1), 16), r = n >> 16 & 255, g = n >> 8 & 255, b = n & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#111111' : '#ffffff';
}
// Service with the user's customizations (name/colour) applied. The URL is never overridden.
function lookup(id) {
  const b = base(id); if (!b) return undefined;
  const o = state.overrides[id] || {};
  return { ...b, name: o.name || b.name, color: o.color || b.color, fg: o.color ? fgFor(o.color) : b.fg, letter: o.name ? o.name.slice(0, 2) : b.letter };
}
const pub = (s, enabled) => ({ id: s.id, name: s.name, color: s.color, fg: s.fg, letter: s.letter,
  icon: (state.overrides[s.id] && state.overrides[s.id].icon) || icons[s.id] || null,
  enabled, custom: s.id.startsWith('c_'), edited: !!state.overrides[s.id] });
const enabledServices = () => state.enabled.map(lookup).filter(Boolean);

// Apps that became default in a newer version are added once (so an upgrade picks them up, but hiding one sticks).
function offerNewDefaults() {
  const prev = state.offered || ['disney', 'peacock', 'paramount', 'prime', 'netflix', 'crunchyroll'];
  for (const c of catalog) if (c.default && !prev.includes(c.id) && !state.enabled.includes(c.id)) state.enabled.push(c.id);
  state.offered = catalog.filter(c => c.default).map(c => c.id);
}

function hueColor(str) {
  let h = 0; for (const ch of str) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return hslToHex(h, 45, 32);
}
function hslToHex(h, s, l) {
  s /= 100; l /= 100; const k = n => (n + h / 30) % 12; const a = s * Math.min(l, 1 - l);
  const f = n => Math.round(255 * (l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)))));
  return '#' + [f(0), f(8), f(4)].map(x => x.toString(16).padStart(2, '0')).join('');
}


// ---------- service icons ----------
// Each service's own icon is fetched from its website (like a browser tab icon) and cached locally.
// Nothing is bundled with the app; services whose icon can't be fetched keep the letter tile.
const iconsPath = () => path.join(app.getPath('userData'), 'icons.json');
let icons = {};
const loadIcons = () => {
  try { icons = JSON.parse(fs.readFileSync(iconsPath(), 'utf8')) || {}; } catch { icons = {}; }
  // Icons supplied with the app take priority over fetched ones.
  for (const s of catalog) if (s.iconFile) {
    try { icons[s.id] = 'data:image/png;base64,' + fs.readFileSync(path.join(__dirname, s.iconFile)).toString('base64'); } catch {}
  }
};
const saveIcons = () => { try { fs.writeFileSync(iconsPath(), JSON.stringify(icons)); } catch {} };

async function fetchImage(url) {
  if (!/^https:\/\//i.test(url)) return null;
  const r = await net.fetch(url, { headers: { 'User-Agent': chromeUA() }, signal: AbortSignal.timeout(8000) });
  if (!r.ok) return null;
  let type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length < 100 || buf.length > 400000) return null;
  if (type === 'image/vnd.microsoft.icon') type = 'image/x-icon';
  if (!/^image\/(png|jpeg|x-icon|svg\+xml|webp|gif)$/.test(type)) {
    if (/\.ico(\?|$)/i.test(url)) type = 'image/x-icon'; else return null;
  }
  return `data:${type};base64,${buf.toString('base64')}`;
}

async function findIconUrls(svc) {
  const urls = [];
  try {
    const r = await net.fetch(svc.url, { headers: { 'User-Agent': chromeUA(), Accept: 'text/html' }, signal: AbortSignal.timeout(8000) });
    const html = (await r.text()).slice(0, 300000);
    const cand = []; let m; const re = /<link\b[^>]*>/gi;
    while ((m = re.exec(html))) {
      const tag = m[0];
      const rel = (/rel=["']([^"']+)["']/i.exec(tag) || [])[1];
      const href = (/href=["']([^"']+)["']/i.exec(tag) || [])[1];
      if (!rel || !href || !/icon/i.test(rel) || /mask-icon/i.test(rel)) continue;
      const sz = parseInt((/sizes=["'](\d+)/i.exec(tag) || [])[1] || '0', 10);
      cand.push({ href, score: (/apple-touch/i.test(rel) ? 1000 : 0) + sz });
    }
    cand.sort((a, b) => b.score - a.score);
    for (const c of cand) { try { const u = new URL(c.href, r.url || svc.url); if (u.protocol === 'https:') urls.push(u.href); } catch {} }
  } catch {}
  try { urls.push(new URL('/favicon.ico', svc.url).href); } catch {}
  return urls;
}

async function ensureIcon(svc) {
  if (!svc || icons[svc.id]) return;
  for (const u of (await findIconUrls(svc)).slice(0, 4)) {
    try {
      const img = await fetchImage(u);
      if (img) { icons[svc.id] = img; saveIcons(); win?.webContents.send('changed'); return; }
    } catch {}
  }
}
const ensureAllIcons = () => Promise.allSettled(enabledServices().map(ensureIcon));

// Look like regular Chrome (streaming sites often reject "Electron" in the UA).
const chromeUA = () => session.defaultSession.getUserAgent().replace(/\s*Electron\/\S+/i, '').replace(/\s*streamhub\/\S+/i, '');

// ---------- views ----------
function layout() {
  if (!win || !active || !views[active]) return;
  const [w, h] = win.getContentSize();
  if (fullscreenView && !win.isFullScreen()) fullscreenView = null; // stale fullscreen flag must never hide the sidebar
  views[active].setBounds(fullscreenView === views[active]
    ? { x: 0, y: 0, width: w, height: h }
    : { x: sidebarWidth(), y: 0, width: Math.max(0, w - sidebarWidth()), height: h });
  layoutOverlay();
  syncHandle();
}

// A small always-on-top tab at the left edge that brings the sidebar back when it is hidden.
let handle = null;
function syncHandle() {
  if (!win) return;
  const want = sidebarHidden && active && !fullscreenView;
  if (!want) { if (handle) { try { win.contentView.removeChildView(handle); } catch {} } return; }
  if (!handle) {
    handle = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'handle-preload.js'), sandbox: true, contextIsolation: true } });
    handle.setBackgroundColor('#00000000');
    handle.webContents.loadFile(path.join(__dirname, 'handle.html'));
  }
  win.contentView.addChildView(handle); // re-adding moves it to the top
  const [, h] = win.getContentSize();
  handle.setBounds({ x: 0, y: Math.round(h / 2) - 36, width: 18, height: 72 });
}

function layoutOverlay() {
  if (!win || !overlay || !promptShown) return;
  const [w, h] = win.getContentSize(); const x0 = sidebarWidth(); const W = Math.min(580, w - x0 - 24);
  overlay.setBounds({ x: x0 + Math.round((w - x0 - W) / 2), y: h - 92, width: W, height: 76 });
}

function createView(svc) {
  const view = new WebContentsView({
    webPreferences: { partition: `persist:${svc.id}`, preload: path.join(__dirname, 'view-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, plugins: true }
  });
  view.setBackgroundColor(BG);
  const wc = view.webContents;
  wc.setUserAgent(chromeUA());
  applyBlocking(svc.id);

  // Sign-in / redirect popups stay inside the same view.
  wc.setWindowOpenHandler(({ url }) => { if (/^https?:/i.test(url)) wc.loadURL(url); return { action: 'deny' }; });
  wc.on('will-navigate', (e, url) => { if (!/^(https?:|file:)/i.test(url)) e.preventDefault(); });

  wc.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.control && !input.alt && !input.shift && input.key.toLowerCase() === 'b') { e.preventDefault(); toggleSidebar(); }
  });
  wc.on('enter-html-full-screen', () => {
    fullscreenView = view; wasWindowFullscreen = win.isFullScreen();
    if (!wasWindowFullscreen) win.setFullScreen(true);
    layout();
  });
  wc.on('leave-html-full-screen', () => {
    fullscreenView = null;
    if (!wasWindowFullscreen) win.setFullScreen(false);
    layout();
  });

  wc.on('did-fail-load', (_e, code, desc, url, isMainFrame) => {
    if (!isMainFrame || code === -3 || /^file:/.test(url)) return; // -3 = aborted by a redirect
    wc.loadFile(path.join(__dirname, 'error.html'), { query: { u: url, e: desc } });
  });
  wc.on('page-favicon-updated', async (_e, favs) => {
    if (icons[svc.id] || !Array.isArray(favs)) return;
    for (const f of favs.slice().reverse()) { try { const img = await fetchImage(f); if (img) { icons[svc.id] = img; saveIcons(); win?.webContents.send('changed'); return; } } catch {} }
  });
  wc.on('did-start-loading', () => win?.webContents.send('loading', svc.id, true));
  wc.on('did-stop-loading', () => win?.webContents.send('loading', svc.id, false));
  wc.on('render-process-gone', () => { try { wc.reload(); } catch {} });

  wc.loadURL(svc.url);
  views[svc.id] = view;
  return view;
}

function pauseView(view) {
  const wc = view.webContents;
  wc.setAudioMuted(true);
  wc.executeJavaScript(`document.querySelectorAll('video,audio').forEach(m=>{try{m.pause()}catch(e){}})`).catch(() => {});
}

function select(id) {
  if (id && !lookup(id)) return;
  modalOpen = false;
  if (active && views[active]) {
    if (fullscreenView === views[active]) { fullscreenView = null; if (!wasWindowFullscreen) win.setFullScreen(false); }
    pauseView(views[active]);
    win.contentView.removeChildView(views[active]);
  }
  active = id || null;
  if (active) {
    const svc = lookup(active);
    const view = views[active] || createView(svc);
    view.webContents.setAudioMuted(false);
    win.contentView.addChildView(view);
    if (promptShown && overlay) win.contentView.addChildView(overlay);
    layout();
    view.webContents.focus();
    win.setTitle(`StreamHub — ${svc.name}`);
  } else win.setTitle('StreamHub');
  win.webContents.send('active', active);
}

function toggleSidebar() {
  sidebarHidden = !sidebarHidden; saveState(); layout();
  if (active && views[active]) views[active].webContents.focus();
  win.webContents.send('sidebar', sidebarHidden);
}

function destroyView(id) {
  const v = views[id]; if (!v) return;
  try { win.contentView.removeChildView(v); } catch {}
  try { v.webContents.close(); } catch {}
  delete views[id];
}

async function clearData(id) {
  const ses = session.fromPartition(`persist:${id}`);
  await ses.clearStorageData(); await ses.clearCache();
}

function changed() { saveState(); buildMenu(); win?.webContents.send('changed'); }

// ---------- password vault ----------
// Passwords are encrypted with the OS secure store (Windows DPAPI / macOS Keychain / Linux keyring) via safeStorage.
// The interface never receives passwords; they go only from this process into the matching service page.
const TEST = process.env.STREAMHUB_TEST_LOGIN === '1';
const vaultPath = () => path.join(app.getPath('userData'), 'vault.json');
let vault = { entries: [], never: [], enabled: true };
function loadVault() {
  try { const v = JSON.parse(fs.readFileSync(vaultPath(), 'utf8')); vault = { entries: v.entries || [], never: v.never || [], enabled: v.enabled !== false }; } catch {}
}
const saveVault = () => { try { fs.writeFileSync(vaultPath(), JSON.stringify(vault), { mode: 0o600 }); } catch {} };
const canEncrypt = () => TEST || (safeStorage.isEncryptionAvailable() &&
  !(process.platform === 'linux' && safeStorage.getSelectedStorageBackend && safeStorage.getSelectedStorageBackend() === 'basic_text'));
const enc = (t) => TEST ? 'b:' + Buffer.from(t).toString('base64') : 'e:' + safeStorage.encryptString(t).toString('base64');
const dec = (t) => t.startsWith('e:') ? safeStorage.decryptString(Buffer.from(t.slice(2), 'base64'))
  : (TEST && t.startsWith('b:') ? Buffer.from(t.slice(2), 'base64').toString() : (() => { throw new Error('bad'); })());

function hostOf(url) {
  try { const u = new URL(url); if (u.protocol !== 'https:' && !(TEST && u.hostname === '127.0.0.1')) return null; return u.hostname.replace(/^www\./, ''); } catch { return null; }
}
const hostMatch = (a, b) => a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
const senderService = (e) => Object.keys(views).find(id => views[id].webContents === e.sender) || null;
const lastUser = new Map();

function showPrompt() {
  if (!overlay) {
    overlay = new WebContentsView({ webPreferences: { preload: path.join(__dirname, 'prompt-preload.js'), contextIsolation: true, sandbox: true } });
    overlay.setBackgroundColor('#00000000');
    overlay.webContents.loadFile(path.join(__dirname, 'prompt.html'));
  }
  if (!pending) return;
  if (overlay.webContents.isLoading()) { setTimeout(showPrompt, 120); return; }
  overlay.webContents.send('prompt', { service: lookup(pending.id)?.name || pending.id, user: pending.user, host: pending.host, update: pending.update });
  promptShown = true; win.contentView.addChildView(overlay); layoutOverlay();
  clearTimeout(pendingTimer); pendingTimer = setTimeout(() => finishPrompt('dismiss'), 45000);
}
function finishPrompt(choice) {
  clearTimeout(pendingTimer);
  const p = pending; pending = null;
  if (promptShown && overlay) { try { win.contentView.removeChildView(overlay); } catch {} }
  promptShown = false;
  if (!p) return;
  if (choice === 'save') {
    try {
      const ex = vault.entries.find(x => x.service === p.id && x.host === p.host && x.user === p.user);
      if (ex) { ex.pw = enc(p.pass); ex.t = Date.now(); }
      else vault.entries.push({ id: crypto.randomUUID(), service: p.id, host: p.host, user: p.user, pw: enc(p.pass), t: Date.now() });
      saveVault();
    } catch (e) { console.error('vault save failed', e); }
  } else if (choice === 'never') {
    if (!vault.never.includes(p.id + '|' + p.host)) vault.never.push(p.id + '|' + p.host); saveVault();
  }
  win?.webContents.send('changed');
}

ipcMain.on('user-seen', (e, p) => {
  if (!senderService(e) || typeof p?.user !== 'string') return;
  lastUser.set(e.sender.id, { user: p.user.slice(0, 200), t: Date.now() });
});
ipcMain.on('cred-captured', (e, p) => {
  if (!vault.enabled || !canEncrypt()) return;
  const id = senderService(e); if (!id) return;
  const host = hostOf(e.sender.getURL()); if (!host) return;
  if (vault.never.includes(id + '|' + host)) return;
  const pass = String(p?.pass || '').slice(0, 500); if (!pass) return;
  let user = String(p?.user || '').trim().slice(0, 200);
  if (!user) { const lu = lastUser.get(e.sender.id); if (lu && Date.now() - lu.t < 300000) user = lu.user; }
  const ex = vault.entries.find(x => x.service === id && x.host === host && x.user === user);
  if (ex) { try { if (dec(ex.pw) === pass) return; } catch {} }
  pending = { id, host, user, pass, update: !!ex };
  showPrompt();
});
ipcMain.handle('cred-get', (e, opt) => {
  if (!vault.enabled || !canEncrypt()) return null;
  const id = senderService(e); if (!id) return null;
  const host = hostOf(e.sender.getURL()); if (!host) return null;
  const c = vault.entries.filter(x => x.service === id && hostMatch(x.host, host)).sort((a, b) => b.t - a.t)[0];
  if (!c) return null;
  try { return { user: c.user, pass: opt && opt.needPass ? dec(c.pw) : null }; } catch { return null; }
});
ipcMain.on('prompt-answer', (e, a) => { if (overlay && e.sender === overlay.webContents && ['save', 'never', 'dismiss'].includes(a)) finishPrompt(a); });

ipcMain.handle('vault-list', () => vault.entries.map(x => ({ id: x.id, service: lookup(x.service)?.name || x.service, host: x.host, user: x.user })));
ipcMain.handle('vault-delete', (_e, id) => { vault.entries = vault.entries.filter(x => x.id !== id); saveVault(); win?.webContents.send('changed'); });
ipcMain.handle('vault-clear', () => { vault.entries = []; vault.never = []; saveVault(); win?.webContents.send('changed'); });
ipcMain.handle('vault-enabled', (_e, on) => { vault.enabled = !!on; saveVault(); win?.webContents.send('changed'); });

// While a dialog/menu from the app interface is open, hide the playing page so the dialog is visible.
ipcMain.on('modal', (_e, open) => {
  if (!active || !views[active]) return;
  if (open && !modalOpen) { modalOpen = true; try { win.contentView.removeChildView(views[active]); } catch {} }
  else if (!open && modalOpen) { modalOpen = false; win.contentView.addChildView(views[active]); layout(); views[active].webContents.focus(); }
});

// ---------- ad & tracker blocking ----------
// One filter engine (Ghostery's open-source adblocker: EasyList/EasyPrivacy/uBlock-style lists) is attached to each
// service's own session, so it can be switched on/off globally or per app. A small built-in list works instantly/offline;
// the full lists are downloaded in the background and cached.
let blocker = null, blockerStatus = 'loading', blockedCount = 0, blockedTimer = null;
const blockCtx = new Map(); // service id -> { on, preloadId }
const COSMETIC_PRELOAD = require.resolve('@ghostery/adblocker-electron-preload');

const blockingWanted = (id) => state.adblock.enabled && !state.adblock.exempt.includes(id);
function notifyBlocked() {
  if (blockedTimer) return;
  blockedTimer = setTimeout(() => { blockedTimer = null; win?.webContents.send('blocked', blockedCount); }, 800);
}
function hookBlocker(b) {
  const bump = () => { blockedCount++; notifyBlocked(); };
  b.on('request-blocked', bump); b.on('request-redirected', bump);
}
function applyBlocking(id) {
  if (!blocker) return;
  const ses = session.fromPartition(`persist:${id}`);
  const ctx = blockCtx.get(id) || { on: false }; blockCtx.set(id, ctx);
  const want = blockingWanted(id);
  if (want && !ctx.on) {
    ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (d, cb) => blocker.onBeforeRequest(d, cb));
    ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (d, cb) => blocker.onHeadersReceived(d, cb));
    if (ctx.preloadId === undefined) ctx.preloadId = ses.registerPreloadScript({ type: 'frame', filePath: COSMETIC_PRELOAD });
    ctx.on = true;
  } else if (!want && ctx.on) {
    ses.webRequest.onBeforeRequest(null); ses.webRequest.onHeadersReceived(null); ctx.on = false;
  }
}
// Cosmetic-filter requests from the page preload: answered only for apps where blocking is on.
ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (e, url, msg) => {
  const id = senderService(e); if (!id || !blocker || !blockingWanted(id)) return undefined;
  return blocker.onInjectCosmeticFilters(e, url, msg);
});
ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (e) => {
  const id = senderService(e); if (!id || !blocker || !blockingWanted(id)) return false;
  return blocker.onIsMutationObserverEnabled(e);
});
ipcMain.handle('adblock-enabled', (e) => { const id = senderService(e); return !!id && blockingWanted(id); });

// Refresh one service. If it is sitting on the "couldn't load" page, retry the address that failed.
function refreshService(id, hard) {
  const v = views[id]; if (!v) return false;
  const wc = v.webContents; const cur = wc.getURL();
  if (/^file:/i.test(cur)) {
    let target = lookup(id).url;
    try { const u = new URL(cur).searchParams.get('u'); if (u && /^https?:\/\//i.test(u)) target = u; } catch {}
    wc.loadURL(target);
  } else if (hard) wc.reloadIgnoringCache(); else wc.reload();
  return true;
}
ipcMain.handle('refresh', (_e, id, hard) => { if (!lookup(id)) return false; return refreshService(id, !!hard); });

function reloadActive() { try { views[active]?.webContents.reload(); } catch {} }
ipcMain.handle('adblock-set', (_e, on) => {
  state.adblock.enabled = !!on; Object.keys(views).forEach(applyBlocking); reloadActive(); changed();
});
ipcMain.handle('adblock-app', (_e, id, off) => {
  if (!lookup(id)) return;
  state.adblock.exempt = state.adblock.exempt.filter(x => x !== id);
  if (off) state.adblock.exempt.push(id);
  applyBlocking(id); if (id === active) reloadActive(); changed();
});

async function initBlocker() {
  if (TEST_BLOCK) return; // test mode installs its own filters
  try { blocker = ElectronBlocker.parse(fs.readFileSync(path.join(__dirname, 'adblock-fallback.txt'), 'utf8')); hookBlocker(blocker); blockerStatus = 'basic'; }
  catch (e) { console.error('fallback list failed', e); }
  Object.keys(views).forEach(applyBlocking);
  try {
    const cache = { path: path.join(app.getPath('userData'), 'adblock-engine.bin'), read: fs.promises.readFile, write: fs.promises.writeFile };
    const full = await Promise.race([
      ElectronBlocker.fromPrebuiltAdsAndTracking((u, o) => net.fetch(u, o), cache),
      new Promise((_r, rej) => setTimeout(() => rej(new Error('timeout')), 25000))
    ]);
    hookBlocker(full); blocker = full; blockerStatus = 'full';
  } catch (e) { console.warn('Full filter lists unavailable, using basic list:', String(e && e.message || e)); }
  win?.webContents.send('changed');
}
const TEST_BLOCK = process.env.STREAMHUB_TEST_BLOCK === '1';

// ---------- window & menu ----------
function buildMenu() {
  const svcs = enabledServices();
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'Services', submenu: [
        { label: 'Home', accelerator: 'CmdOrCtrl+0', click: () => select(null) }, { type: 'separator' },
        ...svcs.map((s, i) => ({ label: s.name, accelerator: i < 9 ? `CmdOrCtrl+${i + 1}` : undefined, click: () => select(s.id) })) ] },
    { label: 'Navigate', submenu: [
        { label: 'Back', accelerator: 'Alt+Left', click: () => navAct('back') },
        { label: 'Forward', accelerator: 'Alt+Right', click: () => navAct('forward') },
        { label: 'Refresh', accelerator: 'CmdOrCtrl+R', click: () => active && refreshService(active, false) },
        { label: 'Hard refresh (ignore cache)', accelerator: 'CmdOrCtrl+Shift+R', click: () => active && refreshService(active, true) },
        { label: 'Refresh (F5)', accelerator: 'F5', visible: false, click: () => active && refreshService(active, false) } ] },
    { label: 'View', submenu: [{ label: 'Toggle sidebar', accelerator: 'CmdOrCtrl+B', click: toggleSidebar }, { role: 'togglefullscreen' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { role: 'resetZoom' }] }
  ]));
}

function navAct(act) {
  const wc = views[active]?.webContents; if (!wc) return;
  if (act === 'reload') wc.reload();
  if (act === 'back' && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
  if (act === 'forward' && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
  if (act === 'home') wc.loadURL(lookup(active).url);
}

function createWindow() {
  const b = state.bounds;
  win = new BrowserWindow({
    width: b?.width || 1400, height: b?.height || 860, x: b?.x, y: b?.y, minWidth: 900, minHeight: 600,
    backgroundColor: BG, title: 'StreamHub', autoHideMenuBar: true,
    icon: path.join(__dirname, 'assets', process.platform === 'win32' ? 'icon.ico' : 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true }
  });
  if (state.maximized) win.maximize();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.on('resize', layout);
  win.on('enter-full-screen', layout);
  win.on('leave-full-screen', layout);
  win.on('close', () => { if (!win.isFullScreen()) { state.maximized = win.isMaximized(); if (!state.maximized) state.bounds = win.getBounds(); } saveState(); });
  buildMenu();
}

// ---------- IPC ----------
ipcMain.handle('state', () => {
  const shown = enabledServices();
  const hiddenIds = [...catalog.map(c => c.id), ...state.custom.map(c => c.id)].filter(id => !state.enabled.includes(id));
  return {
    services: shown.map(s => pub(s, true)),
    all: [...shown.map(s => pub(s, true)), ...hiddenIds.map(id => pub(lookup(id), false))],
    widevine,
    sidebarHidden,
    adblock: { enabled: state.adblock.enabled, exempt: state.adblock.exempt, count: blockedCount, status: blockerStatus },
    passwords: { enabled: vault.enabled, available: canEncrypt(), count: vault.entries.length }
  };
});
ipcMain.on('sidebar-toggle', toggleSidebar);
ipcMain.handle('reorder', (_e, ids) => {
  if (!Array.isArray(ids) || ids.length !== state.enabled.length || !ids.every(i => state.enabled.includes(i)) || new Set(ids).size !== ids.length) return;
  state.enabled = ids; changed();
});
ipcMain.on('select', (_e, id) => select(typeof id === 'string' ? id : null));
ipcMain.on('nav', (_e, act) => { if (['back', 'forward', 'reload', 'home'].includes(act)) navAct(act); });
ipcMain.on('external', (_e, id) => {
  const svc = lookup(id); if (!svc) return;
  const url = views[id]?.webContents.getURL();
  shell.openExternal(/^https:/.test(url || '') ? url : svc.url);
});

ipcMain.handle('add', (_e, p) => {
  if (p?.id) {
    const svc = catalog.find(s => s.id === p.id);
    if (svc && !state.enabled.includes(svc.id)) state.enabled.push(svc.id);
  } else {
    const name = String(p?.name || '').trim().slice(0, 24);
    let url = String(p?.url || '').trim();
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    let u; try { u = new URL(url); } catch { return { error: 'That doesn’t look like a valid web address.' }; }
    if (u.protocol !== 'https:' || !u.hostname.includes('.')) return { error: 'Please use a secure https:// address.' };
    if (!name) return { error: 'Please give the service a name.' };
    const id = 'c_' + Date.now().toString(36);
    state.custom.push({ id, name, url: u.href, color: hueColor(name), fg: '#fff', letter: name.slice(0, 2).toUpperCase() });
    state.enabled.push(id);
  }
  changed(); ensureIcon(enabledServices().slice(-1)[0]); return { ok: true };
});

ipcMain.handle('remove', async (_e, id) => {
  if (!lookup(id)) return;
  if (active === id) select(null);
  destroyView(id);
  await clearData(id).catch(() => {});
  delete icons[id]; saveIcons(); delete state.overrides[id];
  vault.entries = vault.entries.filter(x => x.service !== id); vault.never = vault.never.filter(x => !x.startsWith(id + '|')); saveVault();
  state.enabled = state.enabled.filter(x => x !== id);
  state.custom = state.custom.filter(c => c.id !== id);
  changed();
});

ipcMain.handle('signout', async (_e, id) => {
  if (!lookup(id)) return;
  await clearData(id).catch(() => {});
  if (views[id]) views[id].webContents.loadURL(lookup(id).url);
});


// ---------- customization ----------
ipcMain.handle('set-enabled', (_e, id, on) => {
  if (!lookup(id)) return;
  if (on) { if (!state.enabled.includes(id)) state.enabled.push(id); changed(); ensureIcon(lookup(id)); }
  else { if (active === id) select(null); destroyView(id); state.enabled = state.enabled.filter(x => x !== id); changed(); }
});
ipcMain.handle('customize', (_e, id, p) => {
  const b = base(id); if (!b || !p) return { error: 'Unknown service.' };
  const o = { ...(state.overrides[id] || {}) };
  if (typeof p.name === 'string') {
    const n = p.name.trim().slice(0, 24); if (!n) return { error: 'Please enter a name.' };
    if (n === b.name) delete o.name; else o.name = n;
  }
  if (typeof p.color === 'string') {
    if (!/^#[0-9a-f]{6}$/i.test(p.color)) return { error: 'Invalid colour.' };
    if (p.color.toLowerCase() === b.color.toLowerCase()) delete o.color; else o.color = p.color.toLowerCase();
  }
  if (p.icon === null) delete o.icon;
  else if (typeof p.icon === 'string') {
    if (!/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(p.icon) || p.icon.length > 450000) return { error: 'Invalid icon image.' };
    o.icon = p.icon;
  }
  if (Object.keys(o).length) state.overrides[id] = o; else delete state.overrides[id];
  changed(); return { ok: true };
});
ipcMain.handle('customize-reset', (_e, id) => { delete state.overrides[id]; changed(); });
ipcMain.handle('pick-icon', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Choose an icon image', properties: ['openFile'], filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'ico', 'bmp', 'webp'] }] });
  if (r.canceled || !r.filePaths[0]) return { canceled: true };
  let img; try { img = nativeImage.createFromPath(r.filePaths[0]); } catch { img = null; }
  if (!img || img.isEmpty()) return { error: 'That image couldn’t be read. Try a PNG or JPG.' };
  const { width, height } = img.getSize(); const k = Math.min(1, 256 / Math.max(width, height));
  const out = k < 1 ? img.resize({ width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)), quality: 'best' }) : img;
  const png = out.toPNG(); if (png.length > 330000) return { error: 'That image is too large. Try a smaller one.' };
  return { dataUrl: 'data:image/png;base64,' + png.toString('base64') };
});

// Only allow what players need.
app.on('web-contents-created', (_e, wc) => {
  const ok = ['fullscreen', 'media', 'pointerLock', 'notifications', 'clipboard-sanitized-write'];
  wc.session.setPermissionRequestHandler((_c, perm, cb) => cb(ok.includes(perm)));
  wc.session.setPermissionCheckHandler((_c, perm) => ok.includes(perm));
});

app.whenReady().then(async () => {
  loadState(); offerNewDefaults(); loadIcons(); loadVault(); initBlocker();
  if (components) {
    try { await components.whenReady(); widevine.ok = true; }
    catch (e) { widevine.error = String(e && e.message || e); console.error('Widevine failed:', e); }
  } else {
    widevine.error = 'This is not the castLabs Electron build.';
  }
  createWindow();
  ensureAllIcons();


  // Developer test: STREAMHUB_TEST_LOGIN=1 xvfb-run npx electron . --no-sandbox  (local fake login page, no real sites)
  if (TEST) {
    const http = require('http');
    const page = '<!doctype html><body style="background:#222"><form id=f><input id=u type=email name=email><input id=p type=password name=password><button id=go type=submit>Sign in</button></form><script>document.getElementById("f").onsubmit=e=>e.preventDefault()</script></body>';
    const srv = http.createServer((_q, r) => { r.setHeader('content-type', 'text/html'); r.end(page); });
    srv.listen(0, '127.0.0.1', () => win.webContents.once('did-finish-load', async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const once = (wc, ev) => new Promise(r => wc.once(ev, r));
      const svc = { id: 'c_test', name: 'LocalTest', url: `http://127.0.0.1:${srv.address().port}/`, color: '#444', fg: '#fff', letter: 'LT' };
      state.custom.push(svc); state.enabled.push(svc.id);
      const out = {};
      select('c_test'); const wc = views.c_test.webContents;
      wc.on('preload-error', (_e, f, err) => console.log('PRELOAD-ERROR', f, String(err)));
      wc.on('console-message', (_e, ...a) => console.log('PAGE-CONSOLE', JSON.stringify(a).slice(0, 300)));
      await once(wc, 'did-finish-load'); await wait(800);
      out.autofillBeforeSave = await wc.executeJavaScript(`document.getElementById('u').value + '|' + document.getElementById('p').value`);
      await wc.executeJavaScript(`(()=>{document.getElementById('u').value='me@example.com';document.getElementById('p').value='s3cret!';document.getElementById('go').click();})()`);
      await wait(1500);
      out.pending = pending ? { user: pending.user, host: pending.host, update: pending.update } : null;
      out.promptShown = promptShown;
      if (process.env.STREAMHUB_SHOT && overlay) fs.writeFileSync(process.env.STREAMHUB_SHOT, (await overlay.webContents.capturePage()).toPNG());
      finishPrompt('save');
      out.vault = vault.entries.map(e => ({ user: e.user, host: e.host, passwordNotPlaintext: !e.pw.includes('s3cret') }));
      out.promptHiddenAfter = !promptShown;
      wc.reload(); await once(wc, 'did-finish-load'); await wait(1500);
      out.autofillAfterReload = await wc.executeJavaScript(`({user: document.getElementById('u').value, passwordFilled: document.getElementById('p').value === 's3cret!'})`);
      out.hostMatch = { sameSiteWww: hostMatch('amazon.com', 'amazon.com'), subdomain: hostMatch('www.amazon.com', 'amazon.com'), lookalikeSuffix: hostMatch('evil-amazon.com', 'amazon.com'), nested: hostMatch('amazon.com.evil.io', 'amazon.com') };
      console.log('TESTLOGIN ' + JSON.stringify(out, null, 1));
      try { fs.unlinkSync(vaultPath()); } catch {}
      app.exit(0);
    }));
  }


  // Developer test: STREAMHUB_TEST_BLOCK=1 xvfb-run npx electron . --no-sandbox  (local page + custom filters, no network)
  if (TEST_BLOCK) {
    const http = require('http');
    const srv = http.createServer((q, r) => {
      if (q.url.startsWith('/ad-banner.js')) { r.setHeader('content-type', 'text/javascript'); return r.end('window.__adLoaded = true;'); }
      r.setHeader('content-type', 'text/html');
      r.end('<!doctype html><body><div class="adbox" id="ab" style="display:block">AD</div><div id="keep">content</div><script src="/ad-banner.js"></script></body>');
    });
    blocker = ElectronBlocker.parse('/ad-banner.js\n||localhost-ads.test^\n##.adbox'); hookBlocker(blocker); blockerStatus = 'full';
    srv.listen(0, '127.0.0.1', () => win.webContents.once('did-finish-load', async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const once = (wc, ev) => new Promise(r => wc.once(ev, r));
      const svc = { id: 'c_test', name: 'LocalTest', url: `http://127.0.0.1:${srv.address().port}/`, color: '#444', fg: '#fff', letter: 'LT' };
      state.custom.push(svc); state.enabled.push(svc.id);
      const probe = (wc) => wc.executeJavaScript(`({adScriptLoaded: !!window.__adLoaded, adboxDisplay: getComputedStyle(document.getElementById('ab')).display, contentDisplay: getComputedStyle(document.getElementById('keep')).display})`);
      const reload = async (wc) => { wc.reload(); await once(wc, 'did-finish-load'); await wait(900); };
      const out = {};
      select('c_test'); const wc = views.c_test.webContents;
      await once(wc, 'did-finish-load'); await wait(900);
      out.blockingOn = await probe(wc); out.blockedCount = blockedCount;
      state.adblock.enabled = false; Object.keys(views).forEach(applyBlocking); await reload(wc); out.globalOff = await probe(wc);
      state.adblock.enabled = true; state.adblock.exempt = ['c_test']; Object.keys(views).forEach(applyBlocking); await reload(wc); out.perAppOff = await probe(wc);
      state.adblock.exempt = []; Object.keys(views).forEach(applyBlocking); await reload(wc); out.backOn = await probe(wc);
      console.log('TESTBLOCK ' + JSON.stringify(out, null, 1));
      app.exit(0);
    }));
  }


  // Developer test: STREAMHUB_TEST_SIDEBAR=1
  if (process.env.STREAMHUB_TEST_SIDEBAR === '1') {
    const http = require('http');
    const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<body>x</body>'); });
    srv.listen(0, '127.0.0.1', () => win.webContents.once('did-finish-load', async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms)); const out = {};
      const svc = { id: 'c_test', name: 'LocalTest', url: `http://127.0.0.1:${srv.address().port}/`, color: '#444', fg: '#fff', letter: 'LT' };
      state.custom.push(svc); state.enabled.push(svc.id);
      select('c_test'); await wait(1200);
      out.afterSelect = views.c_test.getBounds().x;
      toggleSidebar(); await wait(900);
      out.hiddenX = views.c_test.getBounds().x; out.handle = !!handle && handle.getBounds();
      handle.webContents.executeJavaScript("document.getElementById('b').click()").catch(e=>console.log('JSERR',e.message)); await wait(900);
      out.shownX = views.c_test.getBounds().x;
      views.c_test.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'B', modifiers: ['control'] }); await wait(500);
      out.ctrlBX = views.c_test.getBounds().x;
      console.log('TESTSIDEBAR ' + JSON.stringify(out)); app.exit(0);
    }));
  }

  // Developer test: STREAMHUB_TEST_REFRESH=1
  if (process.env.STREAMHUB_TEST_REFRESH === '1') {
    const http = require('http'); let hits = 0, lastCache = '';
    const srv = http.createServer((q, r) => { hits++; lastCache = q.headers['cache-control'] || ''; r.setHeader('content-type', 'text/html'); r.end('<!doctype html><body>hit ' + hits + '</body>'); });
    srv.listen(0, '127.0.0.1', () => win.webContents.once('did-finish-load', async () => {
      const wait = (ms) => new Promise(r => setTimeout(r, ms));
      const svc = { id: 'c_test', name: 'LocalTest', url: `http://127.0.0.1:${srv.address().port}/`, color: '#444', fg: '#fff', letter: 'LT' };
      state.custom.push(svc); state.enabled.push(svc.id);
      select('c_test'); await wait(1200); const out = { afterLoad: hits };
      refreshService('c_test', false); await wait(800); out.afterRefresh = hits;
      refreshService('c_test', true); await wait(800); out.afterHardRefresh = hits; out.hardCacheHeader = lastCache;
      // simulate the failed-load page, then refresh: should retry the real address
      views.c_test.webContents.loadFile(path.join(__dirname, 'error.html'), { query: { u: svc.url, e: 'ERR_TEST' } }); await wait(800);
      out.onErrorPage = /error\.html/.test(views.c_test.webContents.getURL());
      refreshService('c_test', false); await wait(1000);
      out.recoveredFromErrorPage = views.c_test.webContents.getURL().startsWith('http://127.0.0.1') && hits > out.afterHardRefresh;
      console.log('TESTREFRESH ' + JSON.stringify(out));
      app.exit(0);
    }));
  }

  // Developer smoke test: STREAMHUB_SMOKE=1 xvfb-run npx electron . --no-sandbox
  if (process.env.STREAMHUB_SMOKE) {
    win.webContents.once('did-finish-load', async () => {
      const out = { widevine, shellTitle: win.getTitle(), services: enabledServices().map(s => s.id) };
      select('netflix');
      const wc = views.netflix.webContents;
      await new Promise(r => { wc.once('did-finish-load', r); wc.once('did-fail-load', r); setTimeout(r, 20000); });
      await new Promise(r => setTimeout(r, 1500));
      out.netflixURL = wc.getURL(); out.netflixTitle = wc.getTitle(); out.ua = wc.getUserAgent();
      out.bounds = views.netflix.getBounds();
      out.drm = await wc.executeJavaScript(`navigator.requestMediaKeySystemAccess('com.widevine.alpha',[{initDataTypes:['cenc'],videoCapabilities:[{contentType:'video/mp4;codecs="avc1.42E01E"'}]}]).then(()=>'widevine-ok',e=>'widevine-fail:'+e.message)`).catch(e => 'js-error ' + e.message);
      select(null);
      out.homeTiles = await win.webContents.executeJavaScript(`document.querySelectorAll('#grid .tile').length`);
      out.bg = await win.webContents.executeJavaScript(`getComputedStyle(document.body).backgroundColor`);
      if (process.env.STREAMHUB_EVAL) { await win.webContents.executeJavaScript(process.env.STREAMHUB_EVAL); await new Promise(r => setTimeout(r, 400)); }
      if (process.env.STREAMHUB_SHOT) fs.writeFileSync(process.env.STREAMHUB_SHOT, (await win.capturePage()).toPNG());
      console.log('SMOKE ' + JSON.stringify(out, null, 1));
      app.exit(0);
    });
  }
});
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
app.on('window-all-closed', () => app.quit());
