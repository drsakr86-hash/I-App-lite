import React, { useState, useEffect } from 'react';
import { C } from '../modules/theme/index.js';
import { useLang, t } from '../modules/i18n/index.js';
import { tv } from '../modules/i18n/tv.js';
import { Field, inp } from '../modules/ui/atoms.jsx';
import { Btn } from './common.jsx';
import { sbGet } from '../modules/sync/wiring.js';
import { localISO, newId } from '../modules/constants/misc.js';
import { INJ_KEY, INJ_DRUGS, intervalWeeks, injectionSeries, addDaysISO } from '../modules/followups/index.js';
import { saveInjection, deleteInjection } from '../modules/followups/injections.js';
import { askConfirm, notify } from '../modules/ui/dialogs.js';

// Intravitreal-injection log shown in the patient file's Visits tab. Exact
// port of the legacy runtime's InjectionsSection (public/legacy/
// app-runtime.js) -- only consumer is src/screens/patient-file/VisitsTab.jsx.
// Small response curve; dates run left to right whatever the page direction.
function Trend({ label, points }) {
  const vals = points.map(p => p.value), lo = Math.min(...vals), span = Math.max(...vals) - lo || 1;
  const x = i => 4 + (i * 292) / (points.length - 1), y = v => 44 - ((v - lo) / span) * 40;
  return (
    <div style={{ marginBottom: 8 }}>
      <div style={{ color: C.muted, fontSize: 11 }}>{label}{': '}<bdi dir="ltr">{points[0].value + ' → ' + points[points.length - 1].value}</bdi></div>
      <svg viewBox="0 0 300 48" style={{ width: '100%', height: 48, direction: 'ltr' }} aria-label={label}>
        <polyline fill="none" stroke={C.teal} strokeWidth="2" points={points.map((p, i) => x(i) + ',' + y(p.value)).join(' ')} />
        {points.map((p, i) => <circle key={p.date + i} cx={x(i)} cy={y(p.value)} r="3" fill={C.teal} />)}
      </svg>
    </div>
  );
}

export default function InjectionsSection({ patient }) {
  const lang = useLang();
  const [list, setList] = useState([]);
  const [form, setForm] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const r = await sbGet(INJ_KEY);
    if (Array.isArray(r)) setList(r.filter(x => x.patientId === patient.id));
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [patient.id]);

  const blank = () => {
    const mine = list.filter(x => x.eye === 'العين اليمنى');
    return {
      id: newId(),
      patientId: patient.id,
      patient: patient.name,
      phone: patient.phone || '',
      date: localISO(),
      eye: 'العين اليمنى',
      drug: INJ_DRUGS[0],
      doseNo: mine.length + 1,
      va: '', cmt: '', iop: '',
      nextDate: '',
      notes: ''
    };
  };

  const save = async () => {
    if (!form.drug || !form.date) {
      notify(t('g2.inj.needDrugDate', lang));
      return;
    }
    setBusy(true);
    const next = await saveInjection(form);
    setBusy(false);
    if (next) {
      setList(next.filter(x => x.patientId === patient.id));
      setForm(null);
    } else notify(t('g2.inj.saveFail', lang));
  };

  const del = async x => {
    if (!await askConfirm(t('g2.inj.confirmDel', lang))) return;
    const next = await deleteInjection(x.id, x);
    if (next) setList(next.filter(y => y.patientId === patient.id));
  };

  const sorted = [...list].sort((a, b) => String(b.date).localeCompare(String(a.date)));

  return (
    <div style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 14, padding: 14, marginBottom: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div style={{ color: C.text, fontWeight: 700, fontSize: 13 }}>💉 {t('g2.inj.title', lang)} ({list.length})</div>
        <span
          onClick={() => setForm(form ? null : blank())}
          style={{ color: C.teal, fontSize: 11, cursor: 'pointer', background: C.teal + '22', borderRadius: 8, padding: '4px 10px' }}
        >{form ? t('g2.common.cancel', lang) : t('g2.inj.add', lang)}</span>
      </div>
      {form && (
        <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 12, padding: 12, marginBottom: 10, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Field label={t('g2.common.date', lang)}>
            <input type="date" style={inp()} value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} />
          </Field>
          <Field label={t('g2.inj.eye', lang)}>
            <select style={inp()} value={form.eye} onChange={e => setForm(f => ({ ...f, eye: e.target.value }))}>
              {['العين اليمنى', 'العين اليسرى', 'كلتا العينين'].map(x => <option key={x} value={x}>{tv(x)}</option>)}
            </select>
          </Field>
          <Field label={t('g2.inj.drug', lang)}>
            <select style={inp()} value={form.drug} onChange={e => setForm(f => ({ ...f, drug: e.target.value }))}>
              {INJ_DRUGS.map(x => <option key={x} value={x}>{tv(x)}</option>)}
            </select>
          </Field>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}>
              <Field label={t('g2.inj.doseLabel', lang)}>
                <input type="number" min="1" style={inp()} value={form.doseNo} onChange={e => setForm(f => ({ ...f, doseNo: e.target.value }))} />
              </Field>
            </div>
            <div style={{ flex: 1 }}>
              <Field label={t('g2.inj.nextLabel', lang)}>
                <input type="date" style={inp()} value={form.nextDate} onChange={e => setForm(f => ({ ...f, nextDate: e.target.value }))} />
              </Field>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <div style={{ flex: 1 }}><Field label={t('inj.va', lang)}>
              <select style={inp()} value={form.va || ''} onChange={e => setForm(f => ({ ...f, va: e.target.value }))}>
                <option value="">—</option>
                {['1.00', '0.9', '0.8', '0.7', '0.6', '0.5', '0.4', '0.3', '0.2', '0.1', 'CF', 'HM', 'PL', 'NPL'].map(x => <option key={x} value={x}>{x}</option>)}
              </select>
            </Field></div>
            <div style={{ flex: 1 }}><Field label={t('inj.cmt', lang)}>
              <input type="number" min="100" max="1500" style={inp()} value={form.cmt || ''} onChange={e => setForm(f => ({ ...f, cmt: e.target.value }))} />
            </Field></div>
            <div style={{ flex: 1 }}><Field label={t('inj.iop', lang)}>
              <input type="number" min="1" max="80" style={inp()} value={form.iop || ''} onChange={e => setForm(f => ({ ...f, iop: e.target.value }))} />
            </Field></div>
          </div>
          <div>
            <div style={{ color: C.muted, fontSize: 11, marginBottom: 4 }}>{t('inj.next', lang)}{intervalWeeks(list, form.eye, form.date, form.id) !== '' && ' · ' + t('inj.last', lang) + ' ' + intervalWeeks(list, form.eye, form.date, form.id)}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {[4, 6, 8, 10, 12, 16].map(w => {
                const d = addDaysISO(form.date, w * 7), on = form.nextDate === d;
                return <span key={w} role="button" onClick={() => setForm(f => ({ ...f, nextDate: d }))} style={{ cursor: 'pointer', fontSize: 12, borderRadius: 8, padding: '5px 10px', border: `1px solid ${on ? C.teal : C.border}`, color: on ? C.teal : C.muted }}>{w}</span>;
              })}
            </div>
          </div>
          <Field label={t('g2.common.notes', lang)}>
            <input style={inp()} value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder={t('g2.inj.optional', lang)} />
          </Field>
          <Btn full color={C.teal} onClick={save}>{busy ? t('g2.inj.saving', lang) : t('g2.inj.save', lang)}</Btn>
        </div>
      )}
      {sorted.length === 0 && !form && (
        <div style={{ color: C.muted, fontSize: 12, textAlign: 'center', padding: '10px 0' }}>{t('g2.inj.none', lang)}</div>
      )}
      {['العين اليمنى', 'العين اليسرى', 'كلتا العينين'].map(eye => ['va', 'cmt'].map(key => {
        const pts = injectionSeries(list, eye, key);
        return pts.length < 2 ? null : <Trend key={eye + key} label={tv(eye) + ' · ' + t('inj.' + key, lang)} points={pts} />;
      }))}
      {sorted.map(x => (
        <div key={x.id} style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '9px 11px', marginBottom: 7 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
            <span style={{ color: C.text, fontSize: 12, fontWeight: 700 }}>{tv(x.drug)} · {tv(x.eye)}</span>
            <span style={{ color: C.muted, fontSize: 11 }}>{x.date}</span>
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, marginTop: 4 }}>
            <span style={{ color: C.muted, fontSize: 11 }}>{t('g2.inj.doseNo', lang, { n: x.doseNo || '—' })}{x.nextDate ? ' · ' + t('g2.inj.nextDate', lang, { date: x.nextDate }) : ''}</span>
            <span onClick={() => del(x)} style={{ color: C.danger, fontSize: 11, cursor: 'pointer' }}>{t('g2.common.delete', lang)}</span>
          </div>
          {(x.va || x.cmt || x.iop) && <div style={{ color: C.text, fontSize: 11, marginTop: 4 }}>{[x.va && t('inj.va', lang) + ' ' + x.va, x.cmt && 'CMT ' + x.cmt, x.iop && t('inj.iop', lang) + ' ' + x.iop].filter(Boolean).join(' · ')}</div>}
          {x.notes && <div style={{ color: C.text, fontSize: 11, marginTop: 4 }}>📝 {x.notes}</div>}
        </div>
      ))}
    </div>
  );
}
