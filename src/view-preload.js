// Runs inside every streaming-service page (main frame only).
// Detects sign-in forms: offers to save credentials and asks the app for saved ones to autofill.
const { ipcRenderer } = require('electron');

const TEXT = /^(text|email|tel|)$/i;
const vis = (el) => {
  const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
  const cs = getComputedStyle(el); return cs.visibility !== 'hidden' && cs.display !== 'none';
};
const inputs = () => [...document.querySelectorAll('input')].filter(vis);
const pwFields = () => inputs().filter((i) => i.type === 'password');
const meta = (i) => ((i.name || '') + ' ' + (i.id || '') + ' ' + (i.autocomplete || '') + ' ' + (i.getAttribute('aria-label') || '') + ' ' + (i.placeholder || '')).toLowerCase();
const looksUser = (i) => TEXT.test(i.type || '') && !/search|query|captcha|otp|verif|zip|postal|card/.test(meta(i));
const isLoginField = (i) => i.type === 'email' || /user|email|login|account|identifier/.test(meta(i));

function userFieldFor(pw) {
  let best = null;
  for (const i of inputs()) {
    if (!looksUser(i)) continue;
    if (i.compareDocumentPosition(pw) & Node.DOCUMENT_POSITION_FOLLOWING) best = i;
  }
  return best;
}
function setVal(el, v) {
  const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
  (d && d.set ? d.set : (x) => { el.value = x; }).call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// ---------- autofill ----------
const done = new WeakSet();
let busy = false;
async function autofill() {
  if (busy) return;
  const pwEl = pwFields().find((p) => !done.has(p)) || null;
  let userEl = null;
  if (pwEl) userEl = userFieldFor(pwEl);
  else userEl = inputs().find((i) => looksUser(i) && isLoginField(i) && !done.has(i)) || null;
  if (userEl && done.has(userEl)) userEl = null;
  if (!pwEl && !userEl) return;
  busy = true;
  let res = null;
  try { res = await ipcRenderer.invoke('cred-get', { needPass: !!pwEl }); } catch {}
  busy = false;
  if (pwEl) done.add(pwEl); if (userEl) done.add(userEl);
  if (!res) return;
  if (userEl && res.user && !userEl.value) setVal(userEl, res.user);
  if (pwEl && res.pass && !pwEl.value) setVal(pwEl, res.pass);
}
let t = null;
const schedule = () => { clearTimeout(t); t = setTimeout(autofill, 450); };
new MutationObserver(schedule).observe(document, { childList: true, subtree: true });
addEventListener('DOMContentLoaded', schedule); addEventListener('load', schedule);

// ---------- capture ----------
let lastSent = 0;
function capture() {
  const pw = pwFields().find((p) => p.value);
  if (pw) {
    if (Date.now() - lastSent < 1500) return; lastSent = Date.now();
    const u = userFieldFor(pw);
    ipcRenderer.send('cred-captured', { user: u ? u.value : '', pass: pw.value });
    return;
  }
  const u = inputs().find((i) => looksUser(i) && isLoginField(i) && i.value);
  if (u) ipcRenderer.send('user-seen', { user: u.value });
}
document.addEventListener('submit', capture, true);
document.addEventListener('keydown', (e) => { if (e.key === 'Enter') capture(); }, true);
document.addEventListener('click', (e) => {
  const b = e.target && e.target.closest && e.target.closest('button,input[type=submit],[role=button]');
  if (!b) return;
  const label = ((b.innerText || b.value || '') + ' ' + (b.getAttribute('aria-label') || '')).toLowerCase();
  if (/show|hide|visib|eye|reveal|forgot|reset|create|sign up|register/.test(label)) return;
  if (b.type === 'submit' || /sign|log|continue|next|submit|enter|verify|watch/.test(label)) capture();
}, true);

// ---------- YouTube: extra ad handling (only when ad blocking is on for this app) ----------
if (/(^|\.)youtube\.com$/.test(location.hostname)) {
  ipcRenderer.invoke('adblock-enabled').then((on) => {
    if (!on) return;
    const css = document.createElement('style');
    css.textContent = '#masthead-ad,#player-ads,ytd-ad-slot-renderer,ytd-in-feed-ad-layout-renderer,ytd-banner-promo-renderer,ytd-statement-banner-renderer,ytd-promoted-sparkles-web-renderer,.ytp-ad-overlay-container,.ytp-ad-module{display:none !important}';
    const addCss = () => (document.head || document.documentElement).appendChild(css);
    if (document.head) addCss(); else addEventListener('DOMContentLoaded', addCss);
    let mutedByUs = false, prevMuted = false;
    setInterval(() => {
      const player = document.querySelector('.html5-video-player');
      const adShowing = player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting'));
      const v = player && player.querySelector('video');
      if (adShowing && v) {
        if (!mutedByUs) { prevMuted = v.muted; mutedByUs = true; }
        v.muted = true;
        if (isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2) v.currentTime = v.duration - 0.1;
        const skip = document.querySelector('.ytp-skip-ad-button, .ytp-ad-skip-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button-container button');
        if (skip) skip.click();
      } else if (mutedByUs && v) { v.muted = prevMuted; mutedByUs = false; }
    }, 250);
  }).catch(() => {});
}
