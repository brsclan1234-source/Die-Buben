/* =====================================================================
   admin.js – Aktivitäten bearbeiten, Nutzer verwalten, Design
   Jede Aktion wird zusätzlich von der Datenbank geprüft.
   ===================================================================== */
'use strict';

/* ---------- Aktivitäten ---------- */
actions.editActivity = d => {
  const a = S.activities.find(x => x.id === d.id) || {};
  openSheet(`<h1>${a.id ? 'Aktivität bearbeiten' : 'Neue Aktivität'}</h1>
    <form class="card" data-form="activity" data-id="${a.id || ''}">
      <label>Titel</label><input name="title" required maxlength="100" value="${esc(a.title)}" placeholder="z. B. Grillabend">
      <label>Beschreibung</label><textarea name="description">${esc(a.description)}</textarea>
      <div class="two"><div><label>Datum</label><input type="date" name="day" required value="${esc(a.day)}"></div>
        <div><label>Uhrzeit (optional)</label><input type="time" name="start_time" value="${hm(a.start_time)}"></div></div>
      <label>Adresse / Ort</label><input name="location" value="${esc(a.location)}">
      <label>Google-Maps-Link</label><input name="maps_url" type="url" value="${esc(a.maps_url)}" placeholder="https://maps.app.goo.gl/…">
      <label>Foto</label><input type="file" name="image" accept="image/*">
      ${a.image_url ? `<img class="cover" src="${esc(a.image_url)}" alt=""><label class="row"><input type="checkbox" name="removeImage"> Foto entfernen</label>` : ''}
      <label>Weitere Hinweise</label><textarea name="notes">${esc(a.notes)}</textarea>
      <button type="submit" class="full">Speichern</button>
    </form>`);
};
forms.activity = async (f, el) => {
  const text = k => f.get(k).trim();
  const row = {
    title: text('title'), description: text('description'), day: f.get('day'), start_time: f.get('start_time') || null,
    location: text('location'), maps_url: text('maps_url') || null, notes: text('notes')
  };
  if (!row.title) throw new Error('Bitte gib einen Titel ein');
  if (row.maps_url && !/^https?:\/\//i.test(row.maps_url)) throw new Error('Der Link muss mit https:// beginnen');
  if (f.get('removeImage')) row.image_url = null;
  if (f.get('image')?.size) row.image_url = await uploadImage(f.get('image'), 'activities');
  const id = el.dataset.id;
  await q(id ? sb.from('activities').update(row).eq('id', id) : sb.from('activities').insert(row));
  closeSheet(); await refresh(); toast('Gespeichert');
};
actions.cancelActivity = d => {
  const a = S.activities.find(x => x.id === d.id);
  if (!confirm(a.cancelled ? 'Absage zurücknehmen?' : `„${a.title}“ für alle absagen?`)) return;
  run(async () => { await q(sb.from('activities').update({ cancelled: !a.cancelled }).eq('id', a.id)); await refresh(); }, 'Gespeichert');
};
actions.deleteActivity = d => {
  if (!confirm('Aktivität samt Antworten endgültig löschen?')) return;
  run(async () => {
    await q(sb.from('activities').delete().eq('id', d.id));
    location.hash = '#aktivitaeten'; await refresh();
  }, 'Gelöscht');
};

/* ---------- Übersicht Adminbereich ---------- */
views.admin = () => `<h1>Adminbereich</h1>
  <button class="full" data-action="editActivity">＋ Neue Aktivität</button>
  <button class="secondary full" data-action="invite">Einladungslink & Code</button>
  <button class="secondary full" data-action="designForm">Design anpassen</button>
  <h2>Rückmeldungen</h2>
  ${upcoming().length ? `<div class="scroll"><table><thead><tr><th>Name</th>${upcoming().map(a => `<th><a href="#aktivitaet/${a.id}">${esc(a.title.slice(0, 12))}<br>${fmt(a.day, { day: 'numeric', month: 'numeric' })}</a></th>`).join('')}</tr></thead>
    <tbody>${S.profiles.map(p => `<tr><td>${esc(p.name)}</td>${upcoming().map(a => {
      const s = S.responses.find(r => r.activity_id === a.id && r.user_id === p.id)?.status;
      return `<td>${s ? STATUS[s][0] : '–'}</td>`;
    }).join('')}</tr>`).join('')}</tbody></table></div>` : '<div class="card muted">Keine anstehenden Aktivitäten.</div>'}
  <p><a href="#kalender" data-action="allAvail">Alle Verfügbarkeiten ansehen ›</a></p>
  <h2>Nutzer verwalten</h2>
  <div class="card">${S.profiles.map(p => `<div class="person">${avatar(p)}<span class="grow">${esc(p.name)}${p.role === 'admin' ? ' <span class="tag">Admin</span>' : ''}</span>
    <button class="secondary" data-action="manageUser" data-id="${p.id}">Verwalten</button></div>`).join('')}</div>`;
actions.allAvail = () => { CAL.view = 'group'; location.hash = '#kalender'; };

/* ---------- Nutzer ---------- */
actions.manageUser = d => {
  const p = S.profiles.find(x => x.id === d.id);
  const self = p.id === S.me.id;
  openSheet(`<h1>${esc(p.name)}</h1>
    <form class="card" data-form="userName" data-id="${p.id}"><label>Name</label><input name="name" required maxlength="40" value="${esc(p.name)}"><button type="submit" class="full">Name speichern</button></form>
    ${self ? '<p class="muted">Rolle und Zugang deines eigenen Kontos sind geschützt. Dein Passwort änderst du im Profil.</p>' : `
    ${p.role === 'admin' ? '' : `<form class="card" data-form="userPassword" data-id="${p.id}"><label>Neues Passwort setzen</label><input name="password" minlength="8" required autocomplete="off"><button type="submit" class="full">Passwort setzen</button></form>`}
    <button class="secondary full" data-action="setRole" data-id="${p.id}" data-role="${p.role === 'admin' ? 'member' : 'admin'}">${p.role === 'admin' ? 'Admin-Rechte entziehen' : 'Zum Admin machen'}</button>
    <button class="danger full" data-action="removeUser" data-id="${p.id}">Aus der Gruppe entfernen</button>`}`);
};
forms.userName = async (f, el) => {
  await q(sb.from('profiles').update({ name: f.get('name').trim() }).eq('id', el.dataset.id));
  closeSheet(); await refresh(); toast('Gespeichert');
};
forms.userPassword = async (f, el) => {
  await q(sb.rpc('admin_set_password', { target: el.dataset.id, new_password: f.get('password') }));
  closeSheet(); toast('Neues Passwort gesetzt');
};
actions.setRole = d => {
  if (!confirm(d.role === 'admin' ? 'Diese Person bekommt volle Kontrolle über die App. Fortfahren?' : 'Admin-Rechte entziehen?')) return;
  run(async () => { await q(sb.rpc('admin_set_role', { target: d.id, new_role: d.role })); closeSheet(); await refresh(); }, 'Rolle geändert');
};
actions.removeUser = d => {
  if (!confirm(`${nameOf(d.id)} mit allen Einträgen endgültig entfernen? Ändere danach auch den Einladungscode.`)) return;
  run(async () => { await q(sb.rpc('admin_delete_user', { target: d.id })); closeSheet(); await refresh(); }, 'Entfernt');
};

/* ---------- Einladung ---------- */
const inviteLink = code => `${location.origin}${location.pathname}?code=${encodeURIComponent(code)}`;
actions.invite = () => run(async () => {
  const { invite_code: code } = await q(sb.from('app_secrets').select('invite_code').eq('id', 1).single());
  openSheet(`<h1>Freunde einladen</h1>
    <div class="card"><p>Diesen Link verschicken:</p><input readonly value="${esc(inviteLink(code))}">
      <button class="full" data-action="share" data-url="${esc(inviteLink(code))}">Link teilen / kopieren</button></div>
    <form class="card" data-form="code"><label>Einladungscode (mind. 6 Zeichen)</label><input name="code" required minlength="6" value="${esc(code)}">
      <button type="submit" class="full">Code ändern</button><p class="muted">Alte Links werden damit ungültig. Bestehende Konten bleiben.</p></form>`);
});
actions.share = d => run(async () => {
  if (navigator.share) await navigator.share({ title: design().appName, url: d.url }).catch(() => {});
  else { await navigator.clipboard.writeText(d.url); toast('Link kopiert'); }
});
forms.code = async f => {
  await q(sb.from('app_secrets').update({ invite_code: f.get('code').trim() }).eq('id', 1));
  toast('Code geändert'); actions.invite();
};

/* ---------- Design ---------- */
const COLOR_LABELS = { bg: 'Hintergrund', card: 'Karten', text: 'Text', primary: 'Buttons & Links', btntext: 'Button-Text', nav: 'Menüleisten', navactive: 'Aktiver Menüpunkt' };
actions.designForm = () => {
  const d = design();
  const colors = mode => Object.entries(COLOR_LABELS).map(([k, l]) => `<div><label>${l}</label><input type="color" name="${mode}.${k}" value="${esc(d[mode][k])}"></div>`).join('');
  const select = (name, value, options) => `<select name="${name}">${options.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
  openSheet(`<h1>Design</h1><form class="card" data-form="design">
    <label>App-Name</label><input name="appName" required maxlength="30" value="${esc(d.appName)}">
    <label>Schriftart</label>${select('font', d.font, ['Inter', 'Nunito', 'Poppins', 'Merriweather', 'Playfair Display'].map(f => [f, f]))}
    <label>Standard-Darstellung</label>${select('defaultTheme', d.defaultTheme, [['auto', 'Wie das Handy'], ['light', 'Hell'], ['dark', 'Dunkel']])}
    <label>Logo / Gruppenbild</label><input type="file" name="logo" accept="image/*">
    ${d.logoUrl ? '<label class="row"><input type="checkbox" name="removeLogo"> Logo entfernen</label>' : ''}
    <label>Hintergrundbild</label><input type="file" name="background" accept="image/*">
    ${d.bgUrl ? '<label class="row"><input type="checkbox" name="removeBg"> Hintergrundbild entfernen</label>' : ''}
    <h2>Farben – hell</h2><div class="two">${colors('light')}</div>
    <h2>Farben – dunkel</h2><div class="two">${colors('dark')}</div>
    <button type="submit" class="full">Für alle speichern</button>
    <button type="button" class="secondary full" data-action="resetColors">Standardfarben wiederherstellen</button>
  </form>`);
};
/** Quadratisches PNG, damit das Logo auch als App-Symbol funktioniert */
async function squareLogo(file) {
  const bmp = await createImageBitmap(file).catch(() => { throw new Error('Dieses Bildformat wird nicht unterstützt'); });
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  c.getContext('2d').drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 512, 512);
  return new Promise(r => c.toBlob(r, 'image/png'));
}
forms.design = async f => {
  const d = design();
  d.appName = f.get('appName').trim() || DEFAULT_DESIGN.appName;
  d.font = f.get('font'); d.defaultTheme = f.get('defaultTheme');
  for (const mode of ['light', 'dark']) for (const k of Object.keys(COLOR_LABELS)) d[mode][k] = f.get(`${mode}.${k}`);
  if (f.get('removeLogo')) d.logoUrl = '';
  if (f.get('removeBg')) d.bgUrl = '';
  if (f.get('logo')?.size) d.logoUrl = await uploadImage(await squareLogo(f.get('logo')), 'app', 512, 'image/png');
  if (f.get('background')?.size) d.bgUrl = await uploadImage(f.get('background'), 'app', 1920);
  await q(sb.from('app_settings').update({ design: d }).eq('id', 1));
  closeSheet(); await refresh(); toast('Design gespeichert');
};
actions.resetColors = () => run(async () => {
  await q(sb.from('app_settings').update({ design: { ...design(), light: DEFAULT_DESIGN.light, dark: DEFAULT_DESIGN.dark } }).eq('id', 1));
  closeSheet(); await refresh();
}, 'Farben zurückgesetzt');
