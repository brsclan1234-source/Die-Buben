/* =====================================================================
   calendar.js – Verfügbarkeitskalender (Monat, Woche, Gruppenübersicht)
   ===================================================================== */
'use strict';
const CAL = { view: 'month', ref: new Date(), multi: false, selected: new Set() };

const entry = (userId, day) => S.availability.find(v => v.user_id === userId && v.day === day);
const yesCount = day => S.availability.filter(v => v.day === day && v.status === 'yes').length;
const timeText = e => (e?.from_time || e?.to_time)
  ? `${hm(e.from_time) || '…'}–${hm(e.to_time) || '…'} Uhr` : '';

/** Kommende Tage mit den meisten Zusagen */
function bestDays(n) {
  const days = [...new Set(S.availability.filter(v => v.day >= today() && v.status === 'yes').map(v => v.day))];
  return days.map(day => ({ day, yes: yesCount(day) }))
    .sort((a, b) => b.yes - a.yes || a.day.localeCompare(b.day)).slice(0, n);
}

function monthDays(ref) {
  const n = new Date(ref.getFullYear(), ref.getMonth() + 1, 0).getDate();
  return Array.from({ length: n }, (_, i) => iso(new Date(ref.getFullYear(), ref.getMonth(), i + 1)));
}
function weekDays(ref) {
  const monday = new Date(ref.getFullYear(), ref.getMonth(), ref.getDate() - ((ref.getDay() + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => iso(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)));
}

function monthGrid(days, max) {
  const offset = (parseDay(days[0]).getDay() + 6) % 7;
  return `<div class="month">${['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'].map(d => `<div class="head">${d}</div>`).join('')}
    ${'<span></span>'.repeat(offset)}
    ${days.map(day => {
      const yes = yesCount(day), mine = entry(S.me.id, day);
      const cls = ['day', max && yes === max && day >= today() ? 'best' : '', day === today() ? 'today' : '',
        CAL.selected.has(day) ? 'sel' : '', mine ? 'mine-' + mine.status : ''].join(' ');
      const heat = Math.round((yes / Math.max(1, S.profiles.length)) * 65);
      return `<button class="${cls}" style="--heat:${heat}%" data-action="day" data-day="${day}" aria-label="${fmt(day)}: ${yes} haben Zeit">${parseDay(day).getDate()}<small>${yes ? yes + ' 👤' : '&nbsp;'}</small></button>`;
    }).join('')}</div>
    <p class="muted">Je grüner, desto mehr haben Zeit · ★ = bester Tag · Balken unten = dein Eintrag</p>`;
}

/** Tabelle Mitglieder × Tage (Wochen- und Gruppenansicht) */
function matrix(days, max, withTimes) {
  return `<div class="scroll"><table><thead><tr><th>Name</th>${days.map(d => `<th class="${max && yesCount(d) === max && d >= today() ? 'best' : ''}">
      <button data-action="day" data-day="${d}">${fmt(d, { weekday: 'short' })}<br>${parseDay(d).getDate()}</button></th>`).join('')}</tr></thead>
    <tbody>${S.profiles.map(p => `<tr><td>${esc(p.name)}</td>${days.map(d => {
      const e = entry(p.id, d);
      return e ? `<td class="${e.status}" title="${esc([timeText(e), e.note].filter(Boolean).join(' · '))}">${e.status === 'yes' ? '✓' : '✗'}${withTimes && timeText(e) ? `<br><small>${hm(e.from_time)}<br>${hm(e.to_time)}</small>` : ''}</td>` : '<td>·</td>';
    }).join('')}</tr>`).join('')}
    <tr><td><b>Haben Zeit</b></td>${days.map(d => `<td><b>${yesCount(d)}</b></td>`).join('')}</tr></tbody></table></div>`;
}

views.kalender = () => {
  const days = CAL.view === 'week' ? weekDays(CAL.ref) : monthDays(CAL.ref);
  const max = Math.max(0, ...days.filter(d => d >= today()).map(yesCount));
  const title = CAL.view === 'week'
    ? `${fmt(days[0], { day: 'numeric', month: 'short' })} – ${fmt(days[6], { day: 'numeric', month: 'short', year: 'numeric' })}`
    : CAL.ref.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
  const best = days.filter(d => d >= today() && yesCount(d)).sort((a, b) => yesCount(b) - yesCount(a) || a.localeCompare(b)).slice(0, 5);
  return `<h1>Kalender</h1>
    <div class="tabs">${[['month', 'Monat'], ['week', 'Woche'], ['group', 'Alle']].map(([v, l]) =>
      `<button class="${CAL.view === v ? '' : 'secondary'}" data-action="calView" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="row nowrap"><button class="secondary" data-action="calMove" data-d="-1" aria-label="Zurück">‹</button>
      <h3 class="grow center">${title}</h3><button class="secondary" data-action="calMove" data-d="1" aria-label="Weiter">›</button></div>
    <button class="secondary full" data-action="multi">${CAL.multi ? 'Auswahl abbrechen' : 'Mehrere Tage auswählen'}</button>
    ${CAL.multi ? `<button class="full" data-action="editSelected">${CAL.selected.size} Tage eintragen</button>` : ''}
    <div style="margin-top:12px">${CAL.view === 'month' ? monthGrid(days, max) : matrix(days, max, CAL.view === 'week')}</div>
    <h2>Beste Termine in diesem Zeitraum</h2>
    ${best.length ? best.map(d => `<button class="card row secondary" style="width:100%" data-action="day" data-day="${d}"><span class="grow" style="text-align:left">${fmt(d)}<br><span class="muted">${esc(S.availability.filter(v => v.day === d && v.status === 'yes').map(v => nameOf(v.user_id)).join(', '))}</span></span><span class="tag yes">${yesCount(d)}/${S.profiles.length}</span></button>`).join('') : '<div class="card muted">Noch keine Zusagen.</div>'}`;
};

actions.calView = d => { CAL.view = d.v; render(); };
actions.calMove = d => {
  const r = CAL.ref, step = Number(d.d);
  CAL.ref = CAL.view === 'week'
    ? new Date(r.getFullYear(), r.getMonth(), r.getDate() + 7 * step)
    : new Date(r.getFullYear(), r.getMonth() + step, 1);
  render();
};
actions.multi = () => { CAL.multi = !CAL.multi; CAL.selected.clear(); render(); };
actions.day = d => {
  if (!CAL.multi) return daySheet([d.day]);
  CAL.selected.has(d.day) ? CAL.selected.delete(d.day) : CAL.selected.add(d.day);
  render();
};
actions.editSelected = () => CAL.selected.size ? daySheet([...CAL.selected].sort()) : toast('Tippe zuerst auf einige Tage');

function daySheet(days) {
  const single = days.length === 1;
  const mine = single ? entry(S.me.id, days[0]) : null;
  openSheet(`<h1>${single ? fmt(days[0], { weekday: 'long', day: 'numeric', month: 'long' }) : days.length + ' Tage'}</h1>
    <form class="card" data-form="availability" data-days="${days.join(',')}">
      <h3>Meine Verfügbarkeit</h3>
      <label>Ich habe …</label><select name="status">
        <option value="yes">✅ Zeit</option>
        <option value="no" ${mine?.status === 'no' ? 'selected' : ''}>❌ keine Zeit</option></select>
      <div class="two"><div><label>Von (optional)</label><input type="time" name="from" value="${hm(mine?.from_time)}"></div>
        <div><label>Bis (optional)</label><input type="time" name="to" value="${hm(mine?.to_time)}"></div></div>
      <label>Notiz (optional)</label><input name="note" maxlength="200" value="${esc(mine?.note)}">
      <button type="submit" class="full">Speichern</button>
      <button type="button" class="secondary full" data-action="clearDays" data-days="${days.join(',')}">Eintrag entfernen</button>
    </form>
    ${single ? `<div class="card"><h3>Die Gruppe</h3>${S.profiles.map(p => {
      const e = entry(p.id, days[0]);
      return `<div class="person">${avatar(p)}<div class="grow">${esc(p.name)}<div class="muted">${esc([timeText(e), e?.note].filter(Boolean).join(' · '))}</div></div>
        <span class="tag ${e?.status || ''}">${e ? (e.status === 'yes' ? 'Verfügbar' : 'Nicht verfügbar') : 'Offen'}</span></div>`;
    }).join('')}</div>` : ''}`);
}
async function afterSave(msg) {
  CAL.multi = false; CAL.selected.clear(); closeSheet();
  await refresh(); render(); toast(msg);
}
forms.availability = async (f, el) => {
  const status = f.get('status');
  await q(sb.from('availability').upsert(el.dataset.days.split(',').map(day => ({
    user_id: S.me.id, day, status, from_time: f.get('from') || null, to_time: f.get('to') || null, note: f.get('note').trim()
  })), { onConflict: 'user_id,day' }));
  await afterSave('Verfügbarkeit gespeichert');
};
actions.clearDays = d => run(async () => {
  await q(sb.from('availability').delete().eq('user_id', S.me.id).in('day', d.days.split(',')));
  await afterSave('Eintrag entfernt');
});
