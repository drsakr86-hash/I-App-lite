import React, { useState, useRef } from 'react';
import { Modal } from './common.jsx';
import { C } from '../modules/theme/index.js';
import { inp } from '../modules/ui/atoms.jsx';
import { t, useLang } from '../modules/i18n/index.js';
import { matchByPhone } from '../modules/patients/match.js';
import { phoneProblem } from '../modules/patients/phone.js';
import { createPatientFile, loadOp, newOp, saveOp, clearOp } from '../modules/patients/arrival.js';
import { linkPatientToApt } from '../modules/appointments/link-patient.js';

const button = (color, solid) => ({
  background: solid ? color : color + '22', color: solid ? C.bg : color, border: '1px solid ' + color + '66',
  borderRadius: 10, padding: 12, fontSize: 13, fontWeight: 800, cursor: 'pointer', fontFamily: 'inherit'
});

// Arrival of a portal / WhatsApp booking that has no patient file. A person confirms who this is; nothing is
// linked by name, and nothing is linked automatically. `apt` is the appointment already marked "waiting".
export default function PatientMatch({ apt, patients = [], onPatients, onEnterUnlinked, onLinked, onClose }) {
  const lang = useLang();
  const [chosen, setChosen] = useState(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState(apt.patient || '');
  const [phone, setPhone] = useState(apt.phone || '');
  const [noPhone, setNoPhone] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const found = matchByPhone(patients, apt.phone);

  const guard = async fn => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setMsg('');
    try { await fn(); } finally { busyRef.current = false; setBusy(false); }
  };

  // true when the dialog is finished with
  const link = async patient => {
    const r = await linkPatientToApt({ aptId: apt.id, patientId: patient.id });
    if (r.status === 'linked' || r.status === 'already') { onClose(); await onLinked(); return true; }
    setMsg(t(r.status === 'other' ? 'pm.other' : r.status === 'cancelled' || r.status === 'missing' ? 'pm.cancelled' : r.status === 'offline' ? 'pm.offline' : 'pm.failed', lang));
    return false;
  };

  const create = () => guard(async () => {
    if (name.trim().length < 2) { setMsg(t('qd.err.name', lang)); return; }
    const bad = phoneProblem(phone, noPhone);
    if (bad) { setMsg(t(bad, lang)); return; }
    const op = loadOp(name, phone) || newOp(name, phone);
    saveOp(op);
    const res = await createPatientFile({ op, name, phone: noPhone ? '' : phone });
    saveOp(op);
    if (res.state === 'failed' || !res.patient) { setMsg(t('qd.err.fileFailed', lang)); return; }
    if (onPatients) onPatients(res.list);
    setCreating(false);
    setChosen(res.patient);
    if (res.state === 'queued') { setMsg(t('pm.fileLocal', lang, { code: res.patient.patientCode })); return; }
    if (await link(res.patient)) clearOp();
    else setMsg(t('pm.fileNotLinked', lang, { code: res.patient.patientCode }));
  });

  // a file made in this dialog must stay selectable even if its number does not match the booking's
  const list = chosen && !found.some(p => p.id === chosen.id) ? [chosen, ...found] : found;

  return (
    <Modal title={t('pm.title', lang)} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ color: C.text, fontSize: 13 }}>{t('pm.intro', lang, { name: apt.patient })}</div>
        <div style={{ color: C.muted, fontSize: 12 }}>{[apt.phone, apt.date, apt.time].filter(Boolean).join(' · ')}</div>

        {!creating && (
          <>
            <div style={{ color: C.muted, fontSize: 12, fontWeight: 700 }}>{t(list.length ? 'pm.pick' : 'pm.none', lang)}</div>
            {list.map(p => (
              <button key={p.id} aria-pressed={chosen?.id === p.id} onClick={() => setChosen(p)} style={{ textAlign: 'start', background: chosen?.id === p.id ? C.teal + '22' : C.card, border: '2px solid ' + (chosen?.id === p.id ? C.teal : C.border), borderRadius: 10, padding: '10px 12px', cursor: 'pointer', fontFamily: 'inherit', color: C.text }}>
                <div style={{ fontWeight: 700 }}>{p.name}</div>
                <div style={{ color: C.muted, fontSize: 11 }}>{[p.patientCode, p.phone].filter(Boolean).join(' · ')}</div>
              </button>
            ))}
            {list.length > 0 && <button disabled={busy || !chosen} onClick={() => guard(() => link(chosen))} style={{ ...button(C.teal, true), opacity: busy || !chosen ? 0.5 : 1 }}>{t('pm.link', lang)}</button>}
            <button disabled={busy} onClick={() => { setCreating(true); setMsg(''); }} style={button(C.accent)}>{t('pm.create', lang)}</button>
          </>
        )}

        {creating && (
          <>
            <input style={inp()} value={name} onChange={e => setName(e.target.value)} aria-label={t('pm.name', lang)} placeholder={t('pm.name', lang)} />
            <input style={inp()} type="tel" inputMode="tel" value={phone} disabled={noPhone} onChange={e => setPhone(e.target.value)} aria-label={t('qd.phonePh', lang)} placeholder={t('qd.phonePh', lang)} />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, color: C.muted, fontSize: 12 }}>
              <input type="checkbox" checked={noPhone} onChange={e => { setNoPhone(e.target.checked); if (e.target.checked) setPhone(''); }} />
              {t('qd.noPhone', lang)}
            </label>
            <button disabled={busy} onClick={create} style={button(C.teal, true)}>{t('pm.create', lang)}</button>
          </>
        )}

        {msg && <div role="alert" style={{ background: C.danger + '22', border: '1px solid ' + C.danger + '44', borderRadius: 10, padding: '9px 12px', color: C.danger, fontSize: 12, textAlign: 'center' }}>{msg}</div>}

        <button disabled={busy} onClick={() => guard(async () => { await onEnterUnlinked(apt); onClose(); })} style={button(C.gold)}>{t('pm.unlinked', lang)}</button>
        <button onClick={onClose} style={button(C.muted)}>{t('g3.common.cancel', lang)}</button>
      </div>
    </Modal>
  );
}
