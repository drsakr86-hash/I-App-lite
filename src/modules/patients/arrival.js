// Creating (or completing) a patient file from the front desk, with an honest result:
//   synced  - the server has it
//   queued  - kept on this device, will be sent when the connection allows
//   failed  - not saved anywhere
// The patient list is one JSON value shared by every device, so it is written with compare-and-swap and re-read.
// A retry of the same operation (double tap, lost reply, app reload) finds the file it already created through
// `arrivalOp` instead of creating a second one.
import { getSB } from '../data-access/index.js';
import { LS, isDirty, offlineNow, busEmit, ensureAuthed, refreshPending } from '../sync/engine.js';
import { flushKey, queueLocal } from '../sync/wiring.js';
import { sbGetStore, sbSetStore } from '../sync/store-io.js';
import { localISO, newId } from '../constants/misc.js';
import { nextPatientCode, maxPatientNumber, fetchServerPatientCode } from './list.js';
import { readCodeFloor, raiseCodeFloor } from './code-floor.js';
import { cleanPhone, isValidPhone } from './phone.js';
import { foldText } from '../search/text.js';

export const PATIENTS_KEY = 'iapp_patients';
export const OP_KEY = 'iapp_arrival_op'; // not in PHI_KEEP_KEYS: removed at sign-out
const OP_TTL_MS = 12 * 3600 * 1000;

const readCache = () => {
  try {
    const v = JSON.parse(LS.get(PATIENTS_KEY));
    return Array.isArray(v) ? v : [];
  } catch { return []; }
};

export const realPatientIO = () => ({
  offline: async () => offlineNow() || !(await ensureAuthed()).ok,
  isDirty: () => isDirty(PATIENTS_KEY),
  flush: () => flushKey(PATIENTS_KEY),
  read: token => sbGetStore(PATIENTS_KEY, token),
  write: (list, token) => sbSetStore(PATIENTS_KEY, list, token),
  readCache,
  cache: list => { if (!isDirty(PATIENTS_KEY)) { LS.set(PATIENTS_KEY, JSON.stringify(list)); busEmit(PATIENTS_KEY, list); } },
  queue: list => {
    if (!queueLocal(PATIENTS_KEY, list)) return false;
    busEmit(PATIENTS_KEY, list);
    flushKey(PATIENTS_KEY).then(refreshPending);
    return true;
  },
  serverCode: floor => fetchServerPatientCode(getSB(), floor)
});

// Read-merge-write of the patient list. `mutator(list)` returns the same array when there is nothing to change;
// `present(list)` says whether the change is in that list.
export async function mutatePatients(io, mutator, present) {
  const local = () => {
    const cur = io.readCache();
    const next = mutator(cur);
    if (next !== cur && !io.queue(next)) return { state: 'failed', list: cur };
    return { state: next === cur && !io.isDirty() ? 'synced' : 'queued', list: next };
  };
  try {
    if (await io.offline()) return local();
    if (io.isDirty() && !(await io.flush())) return local();
    for (let attempt = 0; attempt < 4; attempt++) {
      const token = {};
      const read = await io.read(token);
      // an unreadable (or unexpectedly empty) server copy must never be overwritten
      if (!Array.isArray(read) && !(read === null && !io.readCache().length)) return local();
      const cur = read || [];
      const next = mutator(cur);
      if (next === cur) { io.cache(cur); return { state: 'synced', list: cur }; }
      const written = await io.write(next, token);
      if (written === 'conflict') continue;
      const check = await io.read({});
      if (Array.isArray(check) && present(check)) { io.cache(check); return { state: 'synced', list: check }; }
      if (written === true && check === undefined) { io.cache(next); return { state: 'synced', list: next }; }
      return local(); // outcome unknown or not there: keep it here, the id-keyed merge cannot duplicate it
    }
    return local();
  } catch (e) {
    console.warn('mutatePatients', e && e.message);
    return local();
  }
}

// ---- the operation in progress (so a retry re-uses the same ids) --------------------------------------------

export const opFingerprint = (name, phone) => foldText(name) + '|' + cleanPhone(phone);

const store = s => s || (typeof localStorage !== 'undefined' ? localStorage : null);

export function loadOp(name, phone, storage, now = Date.now()) {
  try {
    const op = JSON.parse(store(storage).getItem(OP_KEY));
    return op && op.fp === opFingerprint(name, phone) && now - op.at < OP_TTL_MS ? op : null;
  } catch { return null; }
}
export function saveOp(op, storage) {
  try { store(storage).setItem(OP_KEY, JSON.stringify(op)); } catch { /* not remembered: the in-memory op still guards this screen */ }
}
export function clearOp(storage) {
  try { store(storage).removeItem(OP_KEY); } catch { /* non-fatal */ }
}
export function newOp(name, phone, now = Date.now()) {
  const opId = (globalThis.crypto && globalThis.crypto.randomUUID) ? globalThis.crypto.randomUUID() : now.toString(36) + Math.random().toString(36).slice(2);
  return { opId, fp: opFingerprint(name, phone), patientId: newId(), aptId: newId(), patientCode: null, at: now };
}

// ---- create ------------------------------------------------------------------------------------------------

const newRecord = (op, name, phone, code) => ({
  // blank values on purpose for what nobody asked the patient (blood type, sex): "not recorded" beats a guess
  name: String(name).trim(), age: '', phone: cleanPhone(phone), gender: '', bloodType: '', address: '',
  lastVisit: localISO(), condition: '', status: 'مكتمل', history: '', allergies: '', occupation: '', emergencyContact: '',
  id: op.patientId, patientCode: code, arrivalOp: op.opId
});

const inFlight = new Map();

// Returns { state, patient, list }. Calling it again with the same `op` never creates a second file.
export function createPatientFile({ op, name, phone, io = realPatientIO() }) {
  if (inFlight.has(op.opId)) return inFlight.get(op.opId);
  const run = (async () => {
    const known = io.readCache();
    const mine = l => l.find(p => p.arrivalOp === op.opId);
    if (!op.patientCode && !mine(known)) {
      raiseCodeFloor(known);
      const floor = Math.max(readCodeFloor(), maxPatientNumber(known));
      const online = !(await io.offline());
      op.patientCode = (online && await io.serverCode(floor)) || nextPatientCode(known, floor);
    }
    const res = await mutatePatients(io, cur => {
      if (mine(cur)) return cur;
      if (cur.some(p => p.id === op.patientId)) op.patientId = newId();
      if (!op.patientCode || cur.some(p => p.patientCode === op.patientCode)) op.patientCode = nextPatientCode(cur, readCodeFloor());
      return [newRecord(op, name, phone, op.patientCode), ...cur];
    }, l => !!mine(l));
    const patient = mine(res.list) || null;
    if (patient) raiseCodeFloor([patient]);
    return { ...res, patient: res.state === 'failed' ? null : patient };
  })().finally(() => inFlight.delete(op.opId));
  inFlight.set(op.opId, run);
  return run;
}

// Writes a phone into a file that has no usable one (an existing good number is never overwritten).
export async function fillPatientPhone({ patientId, phone, io = realPatientIO() }) {
  if (!isValidPhone(phone)) return { state: 'skipped' };
  const value = cleanPhone(phone);
  const res = await mutatePatients(io, cur => {
    const p = cur.find(x => x.id === patientId);
    if (!p || isValidPhone(p.phone)) return cur;
    return cur.map(x => (x.id === patientId ? { ...x, phone: value } : x));
  }, l => l.some(x => x.id === patientId && isValidPhone(x.phone)));
  return { ...res, patient: res.list.find(x => x.id === patientId) || null };
}
