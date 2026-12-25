/* =====================================================================
   app.js – Kern: Anmeldung, Daten, Echtzeit, Design, Ansichten
   calendar.js = Kalender, admin.js = Adminbereich
   Hinweis: Rechte werden in der DATENBANK geprüft (supabase/schema.sql).
   Das Ausblenden von Knöpfen hier ist nur Komfort.
   ===================================================================== */
'use strict';
const CFG = window.APP_CONFIG;
let sb;                       // Supabase-Client
const S = {                   // Zustand
  user: null, me: null, design: {}, profiles: [], activities: [], responses: [],
  availability: [], notes: [], route: 'start', dirty: false
};

/* ---------- Helfer ---------- */
const $ = (sel, root = document) => root.querySelector(sel);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDay = s => new Date(s + 'T12:00:00');
const today = () => iso(new Date());
const fmt = (s, o = { weekday: 'short', day: 'numeric', month: 'long' }) => parseDay(s).toLocaleDateString('de-DE', o);
const hm = t => (t ? t.slice(0, 5) : '');
const isAdmin = () => S.me?.role === 'admin';
const nameOf = id => S.profiles.find(p => p.id === id)?.name ?? '?';
const avatar = (p, cls = '') => p.avatar_url
  ? `<img class="avatar ${cls}" src="${esc(p.avatar_url)}" alt="">`
  : `<span class="avatar ${cls}">${esc(p.name.slice(0, 1).toUpperCase())}</span>`;
const STATUS = { yes: ['🟢', 'Dabei'], no: ['🔴', 'Kann nicht'], maybe: ['🟡', 'Vielleicht'] };

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), 4000);
}
/** Wirft bei Datenbankfehlern, gibt sonst die Daten zurück */
async function q(promise) {
  const { data, error } = await promise;
  if (error) throw new Error(error.message);
  return data;
}
/** Führt eine Aktion aus und zeigt Fehler an */
async function run(fn, okMsg) {
  try { await fn(); if (okMsg) toast(okMsg); return true; }
  catch (e) { console.error(e); toast('Fehler: ' + e.message); return false; }
}

function openSheet(html) {
  const s = $('#sheet');
  $('.sheet-box', s).innerHTML = `<div class="row"><span class="grow"></span><button class="secondary" data-action="close">Schließen ✕</button></div>${html}`;
  s.hidden = false;
  $('.sheet-box', s).scrollTop = 0;
}
const closeSheet = () => { $('#sheet').hidden = true; $('.sheet-box').innerHTML = ''; };

/* Globale Ereignisse: data-action="..." (Klick) und data-form="..." (Absenden) */
const actions = { close: closeSheet };
const forms = {};
document.addEventListener('click', e => {
  if (e.target.id === 'sheet') return closeSheet();
  const el = e.target.closest('[data-action]');
  if (el && actions[el.dataset.action]) { e.preventDefault(); actions[el.dataset.action](el.dataset, el); }
});
document.addEventListener('submit', async e => {
  const f = e.target.closest('[data-form]');
  if (!f) return;
  e.preventDefault();
  const btn = f.querySelector('[type=submit]');
  btn.disabled = true;
  await run(() => forms[f.dataset.form](new FormData(f), f));
  btn.disabled = false;
});
document.addEventListener('input', e => { if (e.target.closest('#main form')) S.dirty = true; });

/* ---------- Bilder verkleinern und hochladen ---------- */
async function uploadImage(file, folder, max = 1600, type = 'image/jpeg') {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Dieses Bildformat wird nicht unterstützt'); });
    const k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement('canvas');
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, type, 0.85));
    const path = `${folder}/${crypto.randomUUID()}.${type === 'image/png' ? 'png' : 'jpg'}`;
    await q(sb.storage.from('media').upload(path, blob, { contentType: type }));
    return sb.storage.from('media').getPublicUrl(path).data.publicUrl;
  } finally { URL.revokeObjectURL(url); }
}

/* ---------- Design ---------- */
const DEFAULT_DESIGN = {
  appName: 'Unsere Gruppe', font: 'Inter', logoUrl: '', bgUrl: '', defaultTheme: 'auto',
  light: { bg: '#f4f5fb', card: '#ffffff', text: '#171a2b', primary: '#4f46e5', btntext: '#ffffff', nav: '#ffffff', navactive: '#4f46e5' },
  dark: { bg: '#0f1120', card: '#1b1e31', text: '#eef0fb', primary: '#818cf8', btntext: '#0f1120', nav: '#161929', navactive: '#a5b4fc' }
};
const design = () => ({
  ...DEFAULT_DESIGN, ...S.design,
  light: { ...DEFAULT_DESIGN.light, ...S.design.light },
  dark: { ...DEFAULT_DESIGN.dark, ...S.design.dark }
});
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, v); } catch { /* privater Modus */ } }
};
const themeChoice = () => store.get('theme') || design().defaultTheme;
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
darkQuery.addEventListener('change', () => applyDesign());

function applyDesign(d = design()) {
  const t = store.get('theme') || d.defaultTheme;
  const dark = t === 'dark' || (t === 'auto' && darkQuery.matches);
  const c = dark ? d.dark : d.light;
  const root = document.documentElement;
  for (const [k, v] of Object.entries(c)) root.style.setProperty('--' + k, v);
  root.style.setProperty('--font', `'${d.font}'`);
  root.style.colorScheme = dark ? 'dark' : 'light';
  const bg = $('#bg');
  // Über dem Hintergrundbild liegt ein Schleier in der Hintergrundfarbe (Lesbarkeit)
  bg.style.backgroundImage = d.bgUrl
    ? `linear-gradient(color-mix(in srgb, ${c.bg} 60%, transparent), color-mix(in srgb, ${c.bg} 60%, transparent)), url("${encodeURI(d.bgUrl)}")`
    : 'none';
  document.title = d.appName;
  $('meta[name=theme-color]').content = c.nav;
  $('meta[name=apple-mobile-web-app-title]').content = d.appName;
  $('link[rel=apple-touch-icon]').href = d.logoUrl || 'icons/apple-touch-icon.png';
  updateManifest(d);
}
/** App-Name/Logo für die Installation: der Service Worker liefert dieses Manifest aus */
async function updateManifest(d) {
  if (!('caches' in window)) return;
  try {
    const m = await (await fetch('manifest.json?original')).json();
    m.name = d.appName; m.short_name = d.appName.slice(0, 12);
    if (d.logoUrl) m.icons = [{ src: d.logoUrl, sizes: '512x512', type: 'image/png' }];
    const cache = await caches.open('manifest');
    await cache.put(new URL('manifest.json', location.href).href,
      new Response(JSON.stringify(m), { headers: { 'Content-Type': 'application/manifest+json' } }));
  } catch { /* nicht kritisch */ }
}

/* ---------- Start & Anmeldung ---------- */
let channel, reloadTimer;
async function start() {
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('service-worker.js').catch(console.warn);
  applyDesign();
  if (CFG.SUPABASE_URL.includes('DEIN-PROJEKT')) {
    $('#main').innerHTML = `<div class="card auth"><h1>Fast fertig</h1><p>Trage in <b>config.js</b> deine Supabase-Adresse und den Publishable Key ein. Die Schritte stehen in <b>ANLEITUNG.md</b>.</p></div>`;
    return;
  }
  sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_KEY);
  window.addEventListener('hashchange', () => { closeSheet(); S.dirty = false; render(); scrollTo(0, 0); });
  // Nach Ruhezustand oder Funkloch neu laden
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.me) scheduleReload(); });
  window.addEventListener('online', () => S.me && scheduleReload());

  await run(async () => {
    const row = await q(sb.from('app_settings').select('design').eq('id', 1).single());
    S.design = row.design || {}; applyDesign();
  });
  // setTimeout: innerhalb dieses Callbacks dürfen keine Supabase-Aufrufe laufen
  sb.auth.onAuthStateChange((_event, session) => setTimeout(() => setUser(session?.user ?? null), 0));
}

async function setUser(user) {
  if (user && S.user?.id === user.id && S.me) return;
  S.user = user; S.me = null; S.dirty = false;
  if (user && location.search) history.replaceState(null, '', location.pathname + location.hash);
  if (channel) { sb.removeChannel(channel); channel = null; }
  closeSheet();
  if (!user) return renderAuth();
  const ok = await run(loadAll);
  if (!ok || !S.me) {
    $('#main').innerHTML = `<div class="card auth"><p>Dein Profil konnte nicht geladen werden. Vielleicht wurde dein Zugang entfernt.</p><button class="full" data-action="retry">Erneut versuchen</button><button class="secondary full" data-action="logout">Abmelden</button></div>`;
    return;
  }
  channel = sb.channel('alles');
  for (const table of ['profiles', 'app_settings', 'activities', 'responses', 'availability', 'notifications'])
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, scheduleReload);
  // Nach dem Verbinden einmal nachladen, damit zwischenzeitliche Änderungen nicht fehlen
  channel.subscribe(status => status === 'SUBSCRIBED' && scheduleReload());
  render();
}
actions.retry = () => location.reload();

/** Holt auch mehr als 1000 Zeilen (Standardgrenze der Schnittstelle) */
async function fetchAll(build) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const rows = await q(build().range(from, from + 999));
    all.push(...rows);
    if (rows.length < 1000) return all;
  }
}
async function loadAll() {
  const since = iso(new Date(new Date().getFullYear(), new Date().getMonth() - 3, 1));
  const [settings, profiles, activities, responses, availability, notes] = await Promise.all([
    q(sb.from('app_settings').select('design').eq('id', 1).single()),
    fetchAll(() => sb.from('profiles').select('*').order('name').order('id')),
    fetchAll(() => sb.from('activities').select('*').order('day').order('id')),
    fetchAll(() => sb.from('responses').select('*').order('activity_id').order('user_id')),
    fetchAll(() => sb.from('availability').select('*').gte('day', since).order('day').order('user_id')),
    q(sb.from('notifications').select('*').order('id', { ascending: false }).limit(50))
  ]);
  Object.assign(S, { design: settings.design || {}, profiles, activities, responses, availability, notes });
  S.me = profiles.find(p => p.id === S.user.id) || null;
  applyDesign();
}
function scheduleReload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => run(refresh), 300);
}
async function refresh() {
  if (!S.user) return;
  await loadAll();
  if (!S.me) return sb.auth.signOut();
  // Eingaben nicht überschreiben, während jemand ein Formular ausfüllt
  if (!S.dirty) render(); else renderChrome();
}

function renderAuth(mode = new URLSearchParams(location.search).get('code') ? 'register' : 'login') {
  $('#header').hidden = $('#nav').hidden = true;
  const d = design();
  const code = new URLSearchParams(location.search).get('code') || '';
  const reg = mode === 'register';
  $('#main').innerHTML = `<div class="auth">
    <div class="center">${d.logoUrl ? `<img class="avatar big" src="${esc(d.logoUrl)}" alt="">` : '<img class="avatar big" src="icons/icon-192.png" alt="">'}<h1>${esc(d.appName)}</h1></div>
    <form class="card" data-form="${mode}">
      ${reg ? `<label>Dein Name</label><input name="name" required maxlength="40" autocomplete="nickname">` : ''}
      <label>E-Mail</label><input name="email" type="email" required autocomplete="email">
      <label>Passwort</label><input name="password" type="password" required minlength="8" autocomplete="${reg ? 'new-password' : 'current-password'}">
      ${reg ? `<label>Einladungscode</label><input name="code" required value="${esc(code)}" autocapitalize="characters">` : ''}
      <button type="submit" class="full">${reg ? 'Konto erstellen' : 'Anmelden'}</button>
    </form>
    <button class="secondary full" data-action="authmode" data-mode="${reg ? 'login' : 'register'}">${reg ? 'Ich habe schon ein Konto' : 'Neu hier? Konto erstellen'}</button>
    ${reg ? '' : '<p class="muted center">Passwort vergessen? Bitte den Admin, dir ein neues zu setzen.</p>'}
  </div>`;
}
actions.authmode = d => renderAuth(d.mode);
forms.login = async f => {
  const { error } = await sb.auth.signInWithPassword({ email: f.get('email').trim(), password: f.get('password') });
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'E-Mail oder Passwort ist falsch' : error.message);
};
forms.register = async f => {
  const { data, error } = await sb.auth.signUp({
    email: f.get('email').trim(), password: f.get('password'),
    options: { data: { name: f.get('name').trim(), invite_code: f.get('code').trim() } }
  });
  if (error) throw new Error(/database error/i.test(error.message) ? 'Der Einladungscode ist ungültig' : error.message);
  if (!data.session) toast('Konto angelegt. Bitte bestätige deine E-Mail und melde dich dann an.');
};
actions.logout = () => run(async () => {
  await disablePush(true);          // Gerät soll nach Abmeldung nichts mehr erhalten
  await sb.auth.signOut();
  location.hash = '';
});

/* ---------- Rahmen & Routing ---------- */
const views = {};
function renderChrome() {
  const d = design();
  const unread = S.notes.filter(n => n.created_at > S.me.seen_at).length;
  const h = $('#header');
  h.hidden = false;
  h.innerHTML = `<img class="logo" src="${esc(d.logoUrl || 'icons/icon-192.png')}" alt=""><strong>${esc(d.appName)}</strong>
    <a class="iconbtn row" href="#news" aria-label="Benachrichtigungen">🔔${unread ? `<span class="count">${unread}</span>` : ''}</a>`;
  const items = [['start', '🏠', 'Start'], ['aktivitaeten', '🎉', 'Aktivitäten'], ['kalender', '📅', 'Kalender'], ['mitglieder', '👥', 'Mitglieder'], ['profil', '👤', 'Profil']];
  if (isAdmin()) items.push(['admin', '⚙️', 'Admin']);
  const n = $('#nav');
  n.hidden = false;
  n.innerHTML = items.map(([r, i, l]) => `<a href="#${r}" class="${S.route === r || (r === 'aktivitaeten' && S.route === 'aktivitaet') ? 'active' : ''}"><span>${i}</span>${l}</a>`).join('');
}
function render() {
  if (!S.me) return;
  const [route, arg] = location.hash.slice(1).split('/');
  S.route = views[route] ? route : 'start';
  if (S.route === 'admin' && !isAdmin()) S.route = 'start';
  renderChrome();
  $('#main').innerHTML = views[S.route](arg);
}

/* ---------- Aktivitäten ---------- */
const upcoming = () => S.activities.filter(a => a.day >= today())
  .sort((a, b) => (a.day + (a.start_time || '')).localeCompare(b.day + (b.start_time || '')));
const myStatus = id => S.responses.find(r => r.activity_id === id && r.user_id === S.me.id)?.status;
const countStatus = (id, s) => S.responses.filter(r => r.activity_id === id && r.status === s).length;

function activityCard(a, big = false) {
  const st = myStatus(a.id);
  return `<a class="card ${a.cancelled ? 'cancelled' : ''}" href="#aktivitaet/${a.id}">
    ${big && a.image_url ? `<img class="cover" src="${esc(a.image_url)}" alt="" loading="lazy">` : ''}
    <div class="row nowrap"><div class="date">${fmt(a.day, { day: 'numeric' }).replace('.', '')}<small>${fmt(a.day, { month: 'short' })}</small></div>
      <div class="grow"><h3>${esc(a.title)}</h3>
        <div class="muted">${[hm(a.start_time) && hm(a.start_time) + ' Uhr', esc(a.location)].filter(Boolean).join(' · ')}</div>
        <div class="muted">🟢 ${countStatus(a.id, 'yes')} 🟡 ${countStatus(a.id, 'maybe')} 🔴 ${countStatus(a.id, 'no')}
          ${a.cancelled ? '<span class="tag no">Abgesagt</span>' : st ? `<span class="tag ${st}">${STATUS[st][1]}</span>` : '<span class="tag">Antwort offen</span>'}</div>
      </div></div></a>`;
}
const section = (title, list, empty) => `<h2>${title}</h2>${list.length ? list.join('') : `<div class="card muted">${empty}</div>`}`;
const newButton = () => (isAdmin() ? '<button class="full" data-action="editActivity">＋ Neue Aktivität</button>' : '');

views.start = () => {
  const up = upcoming().filter(a => !a.cancelled);
  const weekAgo = new Date(Date.now() - 7 * 864e5).toISOString();
  const fresh = up.filter(a => Date.parse(a.created_at) > Date.parse(weekAgo));
  const open = up.filter(a => !myStatus(a.id));
  const best = bestDays(3);
  return `<h1>Hallo ${esc(S.me.name)} 👋</h1>
    <div class="row"><a class="card grow center" href="#mitglieder"><b>👥 ${S.profiles.length}</b><br><span class="muted">${S.profiles.length === 1 ? 'Mitglied' : 'Mitglieder'}</span></a>
      <a class="card grow center" href="#kalender"><b>📅 Kalender</b><br><span class="muted">Zeit eintragen</span></a></div>
    ${newButton()}
    ${section('Noch nicht beantwortet', open.map(a => activityCard(a)), 'Alles beantwortet 🎉')}
    ${section('Neue Aktivitäten', fresh.map(a => activityCard(a)), 'Nichts Neues in den letzten 7 Tagen.')}
    ${section('Anstehende Aktivitäten', up.slice(0, 5).map(a => activityCard(a)), 'Noch nichts geplant.')}
    ${section('Nächste gemeinsame Termine', best.map(b => `<a class="card row" href="#kalender"><span class="grow"><b>${fmt(b.day)}</b></span><span class="tag yes">${b.yes} von ${S.profiles.length} haben Zeit</span></a>`), 'Sobald Verfügbarkeiten eingetragen sind, stehen hier die besten Tage.')}`;
};

views.aktivitaeten = () => {
  const past = S.activities.filter(a => a.day < today()).reverse();
  return `<h1>Aktivitäten</h1>${newButton()}
    ${section('Anstehend', upcoming().map(a => activityCard(a, true)), 'Noch nichts geplant.')}
    ${past.length ? section('Vergangen', past.map(a => activityCard(a)), '') : ''}`;
};

views.aktivitaet = id => {
  const a = S.activities.find(x => x.id === id);
  if (!a) return '<div class="card">Diese Aktivität gibt es nicht mehr.</div><a href="#aktivitaeten">Zurück</a>';
  const mine = myStatus(a.id);
  const rows = S.profiles.map(p => ({ p, s: S.responses.find(r => r.activity_id === a.id && r.user_id === p.id)?.status }));
  const order = { yes: 0, maybe: 1, no: 2, undefined: 3 };
  rows.sort((x, y) => order[x.s] - order[y.s]);
  const maps = a.maps_url || (a.location ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(a.location) : '');
  const pre = t => `<div class="card" style="white-space:pre-wrap">${esc(t)}</div>`;
  return `<div class="${a.cancelled ? 'cancelled' : ''}">
    <a href="#aktivitaeten">‹ Alle Aktivitäten</a>
    ${a.image_url ? `<img class="cover" src="${esc(a.image_url)}" alt="">` : ''}
    <h1>${esc(a.title)}</h1>
    ${a.cancelled ? '<p><span class="tag no">Abgesagt</span></p>' : ''}
    <div class="card">📅 ${fmt(a.day, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}${a.start_time ? `<br>🕒 ${hm(a.start_time)} Uhr` : ''}
      ${a.location ? `<br>📍 ${esc(a.location)}` : ''}${maps ? `<br><a href="${esc(maps)}" target="_blank" rel="noopener">In Google Maps öffnen ↗</a>` : ''}</div>
    ${a.description ? pre(a.description) : ''}
    ${a.notes ? `<h2>Hinweise</h2>${pre(a.notes)}` : ''}
    ${a.cancelled || a.day < today() ? '' : `<h2>Deine Antwort</h2><div class="choice">
      ${[['yes', 'Ich bin dabei'], ['no', 'Ich kann nicht'], ['maybe', 'Vielleicht']].map(([s, l]) =>
        `<button class="${mine === s ? 'on' : ''}" aria-pressed="${mine === s}" data-action="respond" data-id="${a.id}" data-status="${s}"><span>${STATUS[s][0]}</span>${l}</button>`).join('')}</div>`}
    <h2>Teilnehmer</h2>
    <div class="stats"><div><b>${countStatus(a.id, 'yes')}</b>zugesagt</div><div><b>${countStatus(a.id, 'maybe')}</b>vielleicht</div><div><b>${countStatus(a.id, 'no')}</b>abgesagt</div><div><b>${rows.filter(r => !r.s).length}</b>offen</div></div>
    <div class="card">${rows.map(({ p, s }) => `<div class="person">${avatar(p)}<span class="grow">${esc(p.name)}</span><span class="tag ${s || ''}">${s ? STATUS[s][1] : 'Keine Antwort'}</span></div>`).join('')}</div>
    ${isAdmin() ? `<div class="row"><button class="grow" data-action="editActivity" data-id="${a.id}">Bearbeiten</button>
      <button class="secondary grow" data-action="cancelActivity" data-id="${a.id}">${a.cancelled ? 'Absage zurücknehmen' : 'Absagen'}</button>
      <button class="danger grow" data-action="deleteActivity" data-id="${a.id}">Löschen</button></div>` : ''}
  </div>`;
};
actions.respond = d => run(async () => {
  await q(sb.from('responses').upsert({ activity_id: d.id, user_id: S.me.id, status: d.status, updated_at: new Date().toISOString() }, { onConflict: 'activity_id,user_id' }));
  await refresh();
}, 'Antwort gespeichert');

/* ---------- Benachrichtigungen & Push ---------- */
views.news = () => {
  const seen = S.me.seen_at;
  if (S.notes.some(n => n.created_at > seen)) {
    // Als gelesen markieren (Zeitstempel der neuesten Meldung, unabhängig von der Geräteuhr)
    const newest = S.notes[0].created_at;
    S.me.seen_at = newest;
    setTimeout(() => run(async () => { await q(sb.from('profiles').update({ seen_at: newest }).eq('id', S.me.id)); renderChrome(); }), 0);
  }
  return `<h1>Benachrichtigungen</h1>${S.notes.length ? S.notes.map(n => `<a class="card" href="${n.activity_id ? '#aktivitaet/' + n.activity_id : '#aktivitaeten'}">
    <b>${n.created_at > seen ? '● ' : ''}${esc(n.title)}</b><div>${esc(n.body)}</div><div class="muted">${new Date(n.created_at).toLocaleString('de-DE', { dateStyle: 'medium', timeStyle: 'short' })}</div></a>`).join('') : '<div class="card muted">Noch keine Meldungen.</div>'}`;
};
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64ToBytes = s => Uint8Array.from(atob((s + '==='.slice((s.length + 3) % 4)).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
actions.enablePush = () => run(async () => {
  if (!CFG.VAPID_PUBLIC) throw new Error('Push ist noch nicht eingerichtet (siehe Anleitung)');
  if (!pushSupported()) throw new Error('Auf dem iPhone zuerst „Zum Home-Bildschirm“ hinzufügen und die App von dort öffnen');
  if (await Notification.requestPermission() !== 'granted') throw new Error('Benachrichtigungen wurden nicht erlaubt');
  const reg = await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.getSubscription()
    || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(CFG.VAPID_PUBLIC) });
  const j = sub.toJSON();
  await q(sb.rpc('save_push', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth }));
}, 'Push ist auf diesem Gerät aktiv');
async function disablePush(silent) {
  try {
    if (!pushSupported()) return;
    const reg = await navigator.serviceWorker.getRegistration();
    const sub = await reg?.pushManager.getSubscription();
    if (!sub) return;
    await q(sb.from('push_subscriptions').delete().eq('endpoint', sub.endpoint));
    await sub.unsubscribe();
  } catch (e) { if (!silent) throw e; }
}
actions.disablePush = () => run(() => disablePush(false), 'Push ist auf diesem Gerät aus');

/* ---------- Mitglieder & Profil ---------- */
views.mitglieder = () => `<h1>Mitglieder (${S.profiles.length})</h1><div class="card">${S.profiles.map(p => `
  <div class="person">${avatar(p)}<div class="grow"><b>${esc(p.name)}</b>${p.role === 'admin' ? ' <span class="tag">Admin</span>' : ''}<div class="muted">${esc(p.bio)}</div></div></div>`).join('')}</div>`;

views.profil = () => `<h1>Mein Profil</h1>
  <form class="card" data-form="profile">
    <div class="center">${avatar(S.me, 'big')}</div>
    <label>Profilbild</label><input type="file" name="avatar" accept="image/*">
    <label>Name</label><input name="name" required maxlength="40" value="${esc(S.me.name)}">
    <label>Über mich</label><textarea name="bio" maxlength="500">${esc(S.me.bio)}</textarea>
    <button type="submit" class="full">Profil speichern</button>
  </form>
  <div class="card"><h3>Darstellung auf diesem Gerät</h3>
    <div class="row" style="margin-top:8px">${[['auto', 'Auto'], ['light', 'Hell'], ['dark', 'Dunkel']].map(([v, l]) =>
      `<button class="grow ${themeChoice() === v ? '' : 'secondary'}" data-action="theme" data-v="${v}">${l}</button>`).join('')}</div></div>
  <div class="card"><h3>Push-Benachrichtigungen</h3><p class="muted">iPhone: erst zum Home-Bildschirm hinzufügen (ab iOS 16.4).</p>
    <div class="row"><button class="grow" data-action="enablePush">Aktivieren</button><button class="secondary grow" data-action="disablePush">Deaktivieren</button></div></div>
  <div class="card"><h3>App installieren</h3><p class="muted">Android (Chrome): Menü ⋮ → „App installieren“.<br>iPhone (Safari): Teilen-Symbol → „Zum Home-Bildschirm“.</p></div>
  <form class="card" data-form="password"><h3>Passwort ändern</h3>
    <label>Neues Passwort</label><input type="password" name="password" minlength="8" required autocomplete="new-password">
    <button type="submit" class="full">Passwort ändern</button></form>
  <button class="secondary full" data-action="logout">Abmelden</button>`;
actions.theme = d => { store.set('theme', d.v); applyDesign(); render(); };
forms.profile = async f => {
  const patch = { name: f.get('name').trim(), bio: f.get('bio').trim() };
  if (!patch.name) throw new Error('Bitte gib einen Namen ein');
  const file = f.get('avatar');
  if (file?.size) patch.avatar_url = await uploadImage(file, S.me.id, 512);
  await q(sb.from('profiles').update(patch).eq('id', S.me.id));
  S.dirty = false; await refresh(); toast('Profil gespeichert');
};
forms.password = async (f, el) => {
  const { error } = await sb.auth.updateUser({ password: f.get('password') });
  if (error) throw new Error(error.message);
  el.reset(); S.dirty = false; toast('Passwort geändert');
};
