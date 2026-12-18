const $ = (id) => document.getElementById(id);
const bar = $('bar'), grid = $('grid'), menu = $('menu'), dlg = $('dlg'), card = $('card');
let st = { services: [], catalog: [], widevine: { ok: true }, sidebarHidden: false };
let activeId = null;
const loading = new Set();
let warnDismissed = false, dragId = null;

const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

// ---- small inline icon set (stroke icons) ----
const ICONS = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  back: 'M15 5l-7 7 7 7',
  forward: 'M9 5l7 7-7 7',
  reload: 'M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5',
  start: 'M6 5v14M19 5l-9 7 9 7z',
  plus: 'M12 5v14M5 12h14',
  panel: 'M4 5h16v14H4zM9 5v14',
  arrow: 'M5 12h14M13 6l6 6-6 6',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  out: 'M9 4H5v16h4M16 8l4 4-4 4M20 12H9',
  trash: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
  edit: 'M4 20h4L19 9l-4-4L4 16zM14 6l4 4',
  up: 'M6 15l6-6 6 6',
  down: 'M6 9l6 6 6-6',
  sliders: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6',
  shield: 'M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6zM9 12l2 2 4-4',
  shieldOff: 'M12 3l8 3v6c0 5-3.4 8-8 9-4.6-1-8-4-8-9V6zM5 4l14 16',
  key: 'M21 2l-2 2m-7.6 7.6a5.5 5.5 0 1 1-7.8 7.8 5.5 5.5 0 0 1 7.8-7.8zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4'
};
function icon(name, size = 20) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', ICONS[name]); s.appendChild(p);
  return s;
}
function toolBtn(name, title, fn, cls = '', size = 20) {
  const b = el('button', 'tool ' + cls); b.title = title; b.setAttribute('aria-label', title); b.appendChild(icon(name, size)); b.onclick = fn; return b;
}
const trow = (...btns) => { const r = el('div', 'trow'); btns.forEach(b => r.appendChild(b)); return r; };
function logoChip(s, extra) {
  const c = el('span', 'chip' + (extra || ''));
  if (s.icon) {
    const img = document.createElement('img'); img.src = s.icon; img.alt = ''; img.draggable = false;
    img.onerror = () => { c.replaceChildren(document.createTextNode(s.letter)); c.classList.remove('icon'); c.parentElement?.classList.remove('has-icon'); };
    c.appendChild(img);
  } else c.textContent = s.letter;
  return c;
}

// ---- modal helpers ----
// While a dialog or menu is open the playing page is hidden by the main process so they are visible.
let menuOpen = false, dlgOpen = false, syncQ = false;
function syncModal() { if (syncQ) return; syncQ = true; queueMicrotask(() => { syncQ = false; window.hub.modal(menuOpen || dlgOpen); }); }
function modal(build) { card.replaceChildren(); build(card); dlg.hidden = false; dlgOpen = true; syncModal(); }
const closeModal = () => { if (dlg.hidden) return; dlg.hidden = true; dlgOpen = false; syncModal(); };
function ask(title, body, confirmLabel, danger = true) {
  return new Promise((resolve) => {
    modal((c) => {
      c.appendChild(el('h2', '', title)); c.appendChild(el('p', '', body));
      const a = el('div', 'actions');
      const no = el('button', 'btn', 'Cancel'), yes = el('button', 'btn ' + (danger ? 'danger-btn' : 'primary'), confirmLabel);
      no.onclick = () => { closeModal(); resolve(false); }; yes.onclick = () => { closeModal(); resolve(true); };
      a.append(no, yes); c.appendChild(a); setTimeout(() => no.focus(), 0);
    });
  });
}


// ---- saved logins dialog ----
async function openVault() {
  const list = await window.hub.vaultList();
  modal((c) => {
    const head = el('div', 'row'); head.append(el('h2', '', 'Saved logins'));
    const x = el('button', 'x', '✕'); x.setAttribute('aria-label', 'Close'); x.onclick = closeModal; head.appendChild(x); c.appendChild(head);
    c.appendChild(el('p', '', 'When you sign in to a service, StreamHub offers to save the password. It is encrypted with your device’s secure storage and only filled into the same service and website. You still click Sign in yourself.'));
    if (!st.passwords.available) {
      const w = el('p', 'err', 'Secure storage isn’t available on this computer, so StreamHub won’t save passwords. (On Linux, install/unlock a keyring such as GNOME Keyring or KWallet.)'); c.appendChild(w);
    }
    const row = el('label', 'check'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = st.passwords.enabled;
    cb.onchange = () => window.hub.vaultEnabled(cb.checked);
    row.append(cb, el('span', '', 'Offer to save passwords and autofill')); c.appendChild(row);
    c.appendChild(el('h3', '', `Saved (${list.length})`));
    const box = el('div', 'vlist');
    if (!list.length) box.appendChild(el('p', '', 'Nothing saved yet.'));
    list.forEach((e) => {
      const r = el('div', 'vrow'); const t = el('div', 'vtxt');
      t.append(el('b', '', e.service), el('span', '', `${e.user || '(no username)'} · ${e.host}`));
      const d = el('button', 'btn', 'Delete');
      d.onclick = async () => { await window.hub.vaultDelete(e.id); openVault(); };
      r.append(t, d); box.appendChild(r);
    });
    c.appendChild(box);
    if (list.length) {
      const a = el('div', 'actions'); const all = el('button', 'btn danger-btn', 'Remove all');
      all.onclick = async () => { if (await ask('Remove all saved logins?', 'Saved passwords and “never save” choices will be deleted. You stay signed in to your services.', 'Remove all')) { await window.hub.vaultClear(); openVault(); } };
      a.appendChild(all); c.appendChild(a);
    }
  });
}

// ---- context menu ----
function showMenu(x, y, s) {
  menu.replaceChildren();
  const item = (ic, label, fn, danger) => {
    const b = el('button', danger ? 'danger' : ''); b.setAttribute('role', 'menuitem');
    b.append(icon(ic, 16), el('span', '', label)); b.onclick = () => { hideMenu(); fn(); }; menu.appendChild(b);
  };
  item('reload', 'Refresh', () => window.hub.refresh(s.id, false));
  item('reload', 'Hard refresh (ignore cache)', () => window.hub.refresh(s.id, true));
  item('edit', 'Customize…', () => openEdit(s));
  const off = (st.adblock?.exempt || []).includes(s.id);
  item(off ? 'shield' : 'shieldOff', off ? 'Turn ad blocking on for this app' : 'Turn ad blocking off for this app', () => window.hub.adblockApp(s.id, !off));
  item('globe', 'Open in system browser', () => window.hub.openExternal(s.id));
  item('out', 'Sign out & clear saved data', async () => {
    if (await ask(`Sign out of ${s.name}?`, 'This clears its saved login and data inside StreamHub.', 'Sign out')) window.hub.signOut(s.id);
  }, true);
  item('trash', 'Remove from StreamHub', async () => {
    if (await ask(`Remove ${s.name}?`, 'It will disappear from your list and you will be signed out of it here. You can add it back any time.', 'Remove')) window.hub.remove(s.id);
  }, true);
  menu.hidden = false; menuOpen = true; syncModal();
  menu.style.left = Math.max(8, Math.min(x, innerWidth - 250)) + 'px';
  menu.style.top = Math.max(8, Math.min(y, innerHeight - 150)) + 'px';
  menu.querySelector('button')?.focus();
}
const hideMenu = () => { if (menu.hidden) return; menu.hidden = true; menuOpen = false; syncModal(); };
addEventListener('mousedown', (e) => { if (!menu.contains(e.target)) hideMenu(); });
addEventListener('blur', hideMenu);

// ---- customize apps dialog ----
function chipFor(s, size = 28) {
  const d = el('span', 'dot'); d.style.width = d.style.height = size + 'px';
  d.style.background = s.icon ? '#f2f2f5' : s.color; d.style.color = s.fg;
  if (s.icon) { const im = document.createElement('img'); im.src = s.icon; im.alt = ''; d.appendChild(im); } else d.textContent = s.letter;
  return d;
}
function iconBtn(name, title, fn, disabled) {
  const b = el('button', 'ibtn'); b.title = title; b.setAttribute('aria-label', title); b.appendChild(icon(name, 16)); b.onclick = fn; b.disabled = !!disabled; return b;
}
async function openCustomize(keepScroll) {
  st = await window.hub.getState();
  const top = keepScroll ? card.scrollTop : 0;
  modal((c) => {
    const head = el('div', 'row'); head.append(el('h2', '', 'Customize apps'));
    const x = el('button', 'x', '✕'); x.setAttribute('aria-label', 'Close'); x.onclick = closeModal; head.appendChild(x); c.appendChild(head);
    c.appendChild(el('p', '', 'Show only the apps you use. Hidden apps keep their saved logins, so you can bring them back anytime. Use the arrows to reorder and the pencil to rename or change an icon.'));
    const shown = st.all.filter((s) => s.enabled), hidden = st.all.filter((s) => !s.enabled);
    const section = (title, list, isShown) => {
      c.appendChild(el('h3', '', `${title} (${list.length})`));
      const box = el('div', 'clist');
      if (!list.length) box.appendChild(el('p', '', isShown ? 'Nothing shown — turn some apps on below.' : 'Nothing hidden.'));
      list.forEach((s, i) => {
        const r = el('div', 'crow'); r.appendChild(chipFor(s));
        r.appendChild(el('span', 'cname', s.name + (s.edited ? '  •' : '')));
        const ctl = el('div', 'cctl');
        if (isShown) {
          const ids = shown.map((x) => x.id);
          const move = async (d) => { const k = i + d; [ids[i], ids[k]] = [ids[k], ids[i]]; await window.hub.reorder(ids); openCustomize(true); };
          ctl.append(iconBtn('up', 'Move up', () => move(-1), i === 0), iconBtn('down', 'Move down', () => move(1), i === list.length - 1));
        }
        ctl.appendChild(iconBtn('edit', 'Rename or change icon', () => openEdit(s)));
        if (s.custom) ctl.appendChild(iconBtn('trash', 'Delete this custom app', async () => {
          if (await ask(`Delete ${s.name}?`, 'This removes the custom app and its saved login data.', 'Delete')) await window.hub.remove(s.id);
          openCustomize(true);
        }));
        const sw = el('label', 'switch'); const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = s.enabled;
        cb.setAttribute('aria-label', `Show ${s.name}`);
        cb.onchange = async () => { await window.hub.setEnabled(s.id, cb.checked); openCustomize(true); };
        sw.append(cb, el('span', 'knob')); ctl.appendChild(sw);
        r.appendChild(ctl); box.appendChild(r);
      });
      c.appendChild(box);
    };
    section('Shown', shown, true); section('Hidden', hidden, false);
    c.appendChild(el('h3', '', 'Add any other website'));
    const f = el('form', 'form'); const n = el('input'); n.placeholder = 'Name (e.g. Kanopy)'; n.maxLength = 24; n.required = true;
    const u = el('input'); u.placeholder = 'https://www.example.com'; u.required = true;
    const go = el('button', 'btn primary', 'Add'); go.type = 'submit'; f.append(n, u, go); c.appendChild(f);
    const err = el('p', 'err'); err.hidden = true; c.appendChild(err);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const r = await window.hub.addCustom(n.value.trim(), u.value.trim());
      if (r && r.error) { err.textContent = r.error; err.hidden = false; } else openCustomize(true);
    };
  });
  card.scrollTop = top;
}
const openAdd = () => openCustomize(false);

function openEdit(s) {
  let pendingIcon; // undefined = unchanged, null = use website icon, string = new image
  modal((c) => {
    const head = el('div', 'row'); head.append(el('h2', '', `Customize ${s.name}`));
    const x = el('button', 'x', '✕'); x.setAttribute('aria-label', 'Back'); x.onclick = () => openCustomize(true); head.appendChild(x); c.appendChild(head);
    const top = el('div', 'editrow');
    const prev = el('div', 'bigprev'); top.appendChild(prev);
    const side = el('div', 'editside');
    const choose = el('button', 'btn', 'Choose image…'), clear = el('button', 'btn', 'Use website icon');
    const msg = el('p', 'err'); msg.hidden = true;
    side.append(choose, clear); top.appendChild(side); c.appendChild(top); c.appendChild(msg);
    const name = el('input'); name.value = s.name; name.maxLength = 24; name.setAttribute('aria-label', 'Name');
    const color = el('input'); color.type = 'color'; color.value = s.color; color.className = 'colorin'; color.setAttribute('aria-label', 'Colour');
    const paint = () => {
      prev.replaceChildren(); const cur = pendingIcon === undefined ? s.icon : pendingIcon;
      prev.style.background = cur ? '#f2f2f5' : color.value; prev.style.color = s.fg;
      if (cur) { const im = document.createElement('img'); im.src = cur; im.alt = ''; prev.appendChild(im); } else prev.textContent = (name.value || s.name).slice(0, 2);
    };
    choose.onclick = async () => {
      const r = await window.hub.pickIcon();
      if (r.error) { msg.textContent = r.error; msg.hidden = false; } else if (r.dataUrl) { pendingIcon = r.dataUrl; msg.hidden = true; paint(); }
    };
    clear.onclick = () => { pendingIcon = null; paint(); };
    name.oninput = paint; color.oninput = paint; paint();
    c.appendChild(el('h3', '', 'Name'));
    c.appendChild(name);
    c.appendChild(el('h3', '', 'Tile colour'));
    c.appendChild(color);
    const a = el('div', 'actions');
    const reset = el('button', 'btn', 'Reset to default'), cancel = el('button', 'btn', 'Cancel'), save = el('button', 'btn primary', 'Save');
    reset.onclick = async () => { await window.hub.customizeReset(s.id); openCustomize(true); };
    cancel.onclick = () => openCustomize(true);
    save.onclick = async () => {
      const r = await window.hub.customize(s.id, { name: name.value, color: color.value, icon: pendingIcon });
      if (r.error) { msg.textContent = r.error; msg.hidden = false; } else openCustomize(true);
    };
    a.append(reset, cancel, save); c.appendChild(a);
  });
}

function setBadge(b, n) { b.textContent = n > 999 ? (n / 1000).toFixed(n > 9999 ? 0 : 1) + 'k' : String(n); b.hidden = !n; }
// ---- render ----
function render() {
  bar.replaceChildren(); grid.replaceChildren();
  document.body.classList.toggle('nobar', st.sidebarHidden && activeId !== null);
  bar.hidden = st.sidebarHidden && activeId !== null;

  const h = new Date().getHours();
  $('greet').textContent = h < 5 ? 'Late night viewing' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';

  const home = toolBtn('home', 'Home (Ctrl+0)', () => window.hub.select(null), activeId === null ? 'on' : ''); home.id = 'homeBtn'; bar.append(home, el('div', 'sep'));

  st.services.forEach((s, i) => {
    const g = el('div', 'grp' + (s.id === activeId ? ' on' : '') + (loading.has(s.id) ? ' loading' : ''));
    g.draggable = true; g.dataset.id = s.id;
    const b = el('button', 'svc' + (s.icon ? ' has-icon' : '')); b.style.background = s.color; b.style.color = s.fg;
    b.appendChild(logoChip(s)); b.setAttribute('aria-label', s.name);
    b.title = `${s.name}${i < 9 ? `  (Ctrl+${i + 1})` : ''}`;
    b.onclick = () => window.hub.select(s.id);
    g.oncontextmenu = (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, s); };
    g.ondragstart = (e) => { dragId = s.id; g.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; };
    g.ondragend = () => { dragId = null; g.classList.remove('dragging'); bar.querySelectorAll('.over').forEach(x => x.classList.remove('over')); };
    g.ondragover = (e) => { if (dragId && dragId !== s.id) { e.preventDefault(); g.classList.add('over'); } };
    g.ondragleave = () => g.classList.remove('over');
    g.ondrop = (e) => {
      e.preventDefault(); g.classList.remove('over');
      if (!dragId || dragId === s.id) return;
      const ids = st.services.map(x => x.id).filter(x => x !== dragId);
      ids.splice(ids.indexOf(s.id), 0, dragId);
      window.hub.reorder(ids);
    };
    g.append(b, el('div', 'lbl', s.name)); bar.appendChild(g);

    const t = el('button', 'tile'); t.style.setProperty('--c', s.color); t.style.setProperty('--fg', s.fg);
    const chip = logoChip(s, s.icon ? ' icon' : ''); t.append(chip, el('span', 'nm', s.name));
    const go = el('span', 'go'); go.appendChild(icon('arrow', 18)); t.appendChild(go);
    t.onclick = () => window.hub.select(s.id);
    t.oncontextmenu = (e) => { e.preventDefault(); showMenu(e.clientX, e.clientY, s); };
    grid.appendChild(t);
  });

  bar.appendChild(el('div', 'sep'));
  const sliders = toolBtn('sliders', 'Customize apps', openAdd, 'sm', 17), keyb = toolBtn('key', 'Saved logins', openVault, 'sm', 17);
  const ab = st.adblock || { enabled: false, count: 0, status: 'basic', exempt: [] };
  const shield = toolBtn(ab.enabled ? 'shield' : 'shieldOff',
    `Ad & tracker blocking: ${ab.enabled ? 'ON' : 'OFF'} — click to turn ${ab.enabled ? 'off' : 'on'} (reloads the page)` + (ab.enabled ? `\n${ab.status === 'full' ? 'Full filter lists' : ab.status === 'basic' ? 'Basic built-in list (full lists load when online)' : 'Loading lists…'}` : ''),
    async () => { await window.hub.adblockToggle(!ab.enabled); }, 'sm shield' + (ab.enabled ? ' on' : ''), 17);
  shield.id = 'shieldBtn';
  const badge = el('span', 'badge'); badge.id = 'shieldBadge'; shield.appendChild(badge); setBadge(badge, ab.enabled ? ab.count : 0);
  bar.appendChild(trow(sliders, keyb, shield));
  bar.appendChild(el('div', 'sp'));
  bar.append(
    trow(toolBtn('back', 'Back (Alt+←)', () => window.hub.nav('back'), 'sm', 17),
         toolBtn('forward', 'Forward (Alt+→)', () => window.hub.nav('forward'), 'sm', 17),
         toolBtn('reload', 'Reload', () => window.hub.nav('reload'), 'sm', 17)),
    trow(toolBtn('start', 'Back to this service’s start page', () => window.hub.nav('home'), 'sm', 17),
         toolBtn('panel', 'Hide sidebar (Ctrl+B)', () => window.hub.toggleSidebar(), 'sm', 17))
  );


  const add = el('button', 'tile add'); add.append(icon('sliders', 20), document.createTextNode('Customize apps')); add.onclick = openAdd; grid.appendChild(add);

  const w = $('warn');
  if (!st.widevine.ok && !warnDismissed) {
    w.hidden = false;
    $('warnText').textContent = 'Video protection (Widevine) didn’t load, so Netflix, Disney+, Prime Video and similar services may show playback errors. Connect to the internet and restart StreamHub to retry.' + (st.widevine.error ? ` (${st.widevine.error})` : '');
  } else w.hidden = true;
}

$('customizeBtn').onclick = openAdd;
$('warnX').onclick = () => { warnDismissed = true; $('warn').hidden = true; };
dlg.addEventListener('mousedown', (e) => { if (e.target === dlg) closeModal(); });
addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { closeModal(); hideMenu(); }
  // Arrow-key navigation inside the sidebar
  if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && bar.contains(document.activeElement)) {
    const items = [...bar.querySelectorAll('button')]; const i = items.indexOf(document.activeElement);
    if (i >= 0) { e.preventDefault(); items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
  }
});

async function refresh() { st = await window.hub.getState(); render(); }
window.hub.onChanged(refresh);
window.hub.onActive((id) => { activeId = id; dlg.hidden = true; dlgOpen = false; menu.hidden = true; menuOpen = false; render(); });
window.hub.onLoading((id, on) => { on ? loading.add(id) : loading.delete(id); bar.querySelector(`.grp[data-id="${CSS.escape(id)}"]`)?.classList.toggle('loading', on); });
window.hub.onBlocked((n) => { if (st.adblock) st.adblock.count = n; const b = document.getElementById('shieldBadge'); if (b && st.adblock?.enabled) setBadge(b, n); });
window.hub.onSidebar((hidden) => { st.sidebarHidden = hidden; render(); });
refresh();
