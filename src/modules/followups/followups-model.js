// Pure logic behind src/components/FollowUpCentre.jsx -- moved here from
// public/legacy/app-runtime.js (Phase 8, combined batch 19). Exact copies of
// the original logic; app-runtime.js now delegates to this module instead of
// redefining any of it.
//
// INJ_KEY/INJ_DRUGS are also used by the legacy runtime's InjectionsSection
// (out of this batch's scope -- it isn't rendered through any bridge and
// isn't part of the "no React equivalent" discovery list), so they move here
// (a trivial self-contained constant/array) and app-runtime.js delegates to
// them instead of redefining them, same as every other shared constant in
// Phase 8.

import { localISO } from '../constants/misc.js';

export const INJ_KEY = 'iapp_injections';
export const INJ_DRUGS = ['Avastin', 'Lucentis', 'Eylea', 'Ozurdex', 'Triamcinolone', 'Vabysmo', 'Aflibercept 8mg'];

// Weeks between the previous injection of this eye and `date` ('' when there is none).
export function intervalWeeks(list, eye, date, id) {
  const prev = (list || []).filter(x => x.eye === eye && x.id !== id && x.date && x.date < date).map(x => x.date).sort().pop();
  return prev ? Math.round((Date.parse(date) - Date.parse(prev)) / (7 * 86400000)) : '';
}
// Response over time of one eye: the injections that have a value for `key` (va: decimal; cmt / iop: number), oldest first.
export function injectionSeries(list, eye, key) {
  return (list || []).filter(x => x.eye === eye && x.date).sort((a, b) => String(a.date).localeCompare(String(b.date)))
    .map(x => ({ date: x.date, value: x[key] === '' || x[key] == null ? NaN : Number(x[key]) })).filter(p => Number.isFinite(p.value));
}

export function dueInjections(list, days) {
  const limit = new Date();
  limit.setDate(limit.getDate() + (days == null ? 7 : days));
  const latest = {};
  (list || []).forEach(x => {
    const k = String(x.patientId || x.patient) + '|' + (x.eye || '');
    if (!latest[k] || String(x.date || '') > String(latest[k].date || '')) latest[k] = x;
  });
  return Object.values(latest).filter(x => x.nextDate && new Date(x.nextDate) <= limit).sort((a, b) => String(a.nextDate).localeCompare(String(b.nextDate)));
}

// ---- hiding follow-ups the doctor no longer expects --------------------------
// A record hides ONE overdue follow-up: the patient's visit due on `nextVisit`.
//  - type 'dismissed': never remind again for that due date ("لا أتوقع حضوره")
//  - type 'snoozed'  : hide until `until` (YYYY-MM-DD) ("تم التذكير")
// A later visit with a NEW nextVisit date is a different follow-up and shows normally.
export const SNOOZE_DAYS = 7;
export const FOLLOWUP_HIDE_KEY = 'iapp_followup_hidden';

export const followUpKey = (patientId, nextVisit) => String(patientId) + '|' + String(nextVisit);

export function addDaysISO(iso, days) {
  const d = new Date(iso + 'T00:00:00');
  d.setDate(d.getDate() + days);
  return localISO(d);
}

// A hidden follow-up is listed in the "hidden" tab for one week, then it is DROPPED for good (state 'expired': never listed anywhere again,
// so it does not come back as overdue either). A later visit with a NEW nextVisit date is a different follow-up and shows normally.
//  - 'snoozed'   : reminded; listed until `until` (7 days after the reminder), then expired
//  - 'dismissed' : not expected; listed for 7 days after `at`, then expired
export const HIDDEN_KEEP_DAYS = 7;
export function hiddenState(rec, today) {
  if (!rec) return null;
  if (rec.type === 'snoozed') return String(rec.until || '') > today ? 'snoozed' : 'expired';
  if (rec.type === 'dismissed') {
    if (!rec.at) return 'expired';
    return addDaysISO(localISO(new Date(rec.at)), HIDDEN_KEEP_DAYS) > today ? 'dismissed' : 'expired';
  }
  return null;
}
// states that are still shown in the "hidden" tab
export const isListedHidden = state => state === 'snoozed' || state === 'dismissed';

export function hiddenMap(records) {
  const m = {};
  (Array.isArray(records) ? records : []).forEach(r => { if (r && r.key) m[r.key] = r; });
  return m;
}

export function overdueFollowUps(visits, patients, hidden) {
  const today = localISO();
  const hmap = hiddenMap(hidden);
  const lastVisit = {};
  (visits || []).forEach(v => {
    const k = String(v.patientId);
    if (!lastVisit[k] || String(v.date || '') > String(lastVisit[k])) lastVisit[k] = String(v.date || '');
  });
  const seen = {};
  return (visits || []).filter(v => {
    if (!v.nextVisit || String(v.nextVisit) >= today) return false;
    const k = String(v.patientId);
    if (String(lastVisit[k] || '') > String(v.nextVisit)) return false;
    if (seen[k]) return false;
    seen[k] = true;
    if (hiddenState(hmap[followUpKey(v.patientId, v.nextVisit)], today)) return false;
    return true;
  }).map(v => {
    const p = (patients || []).find(p => p.id === v.patientId) || {};
    const late = Math.floor((new Date(today) - new Date(v.nextVisit)) / 86400000);
    return {
      ...v,
      patientName: p.name || v.patient || '—',
      patientPhone: p.phone || '',
      late
    };
  }).sort((a, b) => b.late - a.late);
}
