// Linking a portal / WhatsApp booking to a patient file when the patient arrives: one conditional update of the
// SAME appointment row. It only writes when the row is still unlinked and not cancelled, so two devices (or two
// taps) cannot overwrite each other.
import { getSB } from '../data-access/index.js';
import { offlineNow, tq, isDirty } from '../sync/engine.js';
import { flushKey } from '../sync/wiring.js';
import { APT_TABLE, APT_KEY } from './appointment.mapper.js';

// A booking that must be matched before it enters the queue.
export const needsLink = (next, prev) =>
  !!next && !!next.fromPatient && !next.patientId && next.waitStatus === 'waiting'
  && !['waiting', 'called', 'in', 'done'].includes(prev && prev.waitStatus);

// status: 'linked' | 'already' | 'other' | 'cancelled' | 'missing' | 'offline' | 'failed'
export async function linkPatientToApt({ aptId, patientId, now = Date.now(), sb = getSB(), offline = offlineNow() }) {
  if (!sb || offline) return { status: 'offline' };
  if (isDirty(APT_KEY) && !(await flushKey(APT_KEY))) return { status: 'offline' };
  const readRow = async () => {
    const r = await tq(sb.from(APT_TABLE).select('patient_id,cancelled,wait_status').eq('id', Number(aptId)).limit(1));
    return r.error ? undefined : (r.data && r.data[0]) || null;
  };
  let res;
  try {
    res = await tq(sb.from(APT_TABLE)
      .update({ patient_id: Number(patientId), wait_status: 'waiting', arrived_at: now, updated_at: new Date(now).toISOString() })
      .eq('id', Number(aptId)).is('patient_id', null).not('cancelled', 'is', true)
      .select('id'));
  } catch (e) { res = { error: e }; }
  if (!res.error && res.data && res.data.length) return { status: 'linked' };
  // nothing updated, or the reply was lost: look at the row before saying anything
  let row;
  try { row = await readRow(); } catch { row = undefined; }
  if (row === undefined) return { status: 'failed' };
  if (row === null) return { status: 'missing' };
  if (row.cancelled) return { status: 'cancelled' };
  if (row.patient_id != null) return { status: Number(row.patient_id) === Number(patientId) ? 'already' : 'other' };
  return { status: 'failed' };
}
