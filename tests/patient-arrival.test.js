// Quick arrival (file first, then appointment) and linking a portal booking on arrival.
// The server is an in-memory stand-in: compare-and-swap, lost replies and disconnects are simulated.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isValidPhone, cleanPhone, phoneProblem } from '../src/modules/patients/phone.js';
import { matchByPhone } from '../src/modules/patients/match.js';
import { createPatientFile, fillPatientPhone, newOp, saveOp, loadOp, clearOp } from '../src/modules/patients/arrival.js';
import { linkPatientToApt, needsLink } from '../src/modules/appointments/link-patient.js';
import { addAptMutation, editAptMutation, mergeApt, keepLink } from '../src/modules/secretary-app/model.js';
import { mergeData } from '../src/modules/sync/merge.js';
import { sortForFlush } from '../src/modules/sync/finance-tables.js';
import { buildArrival } from '../src/modules/quick-desk/model.js';

const clone = v => JSON.parse(JSON.stringify(v));

function server(initial = []) {
  const s = { list: clone(initial), rev: 1, offline: false, failWrite: false, loseReply: false, unreadable: false, writes: 0, beforeWrite: null, serverCode: null };
  return s;
}
function device(s) {
  const d = { cache: clone(s.list), dirty: false };
  d.io = {
    offline: async () => s.offline,
    isDirty: () => d.dirty,
    flush: async () => { if (s.offline) return false; s.list = mergeData(clone(s.list), d.cache, s.list); d.dirty = false; return true; },
    read: async token => { if (s.offline || s.unreadable) return undefined; token.rev = s.rev; return clone(s.list); },
    write: async (list, token) => {
      if (s.beforeWrite) { const f = s.beforeWrite; s.beforeWrite = null; f(); }
      if (s.offline || s.failWrite) return false;
      if (token.rev !== s.rev) return 'conflict';
      s.list = clone(list); s.rev += 1; s.writes += 1;
      if (s.loseReply) { s.loseReply = false; return false; }
      return true;
    },
    readCache: () => clone(d.cache),
    cache: list => { d.cache = clone(list); },
    queue: list => { d.cache = clone(list); d.dirty = true; return true; },
    serverCode: async () => s.serverCode
  };
  return d;
}
const OLD = { id: 1, name: 'أحمد مصطفى', patientCode: 'P-0007', phone: '01012345678' };
const make = (d, name, phone, op = newOp(name, phone)) => createPatientFile({ op, name, phone, io: d.io });

test('phone rule', () => {
  for (const ok of ['01012345678', '٠١٠١٢٣٤٥٦٧٨', '+20 101 234 5678', '0453312345', '+966501234567']) assert.ok(isValidPhone(ok), ok);
  for (const bad of ['', '0101', '010123456789', 'abc', '12345678901']) assert.ok(!isValidPhone(bad), bad);
  assert.equal(cleanPhone('+201012345678'), '01012345678');
  assert.equal(phoneProblem('', true), null);
  assert.equal(phoneProblem('', false), 'qd.err.phoneRequired');
});

test('matching is by phone only: unique, shared, none, other spellings', () => {
  const list = [OLD, { id: 2, name: 'منى', phone: '+201012345678' }, { id: 3, name: 'أحمد مصطفى', phone: '' }];
  assert.deepEqual(matchByPhone(list, '٠١٠١٢٣٤٥٦٧٨').map(p => p.id), [1, 2]);
  assert.deepEqual(matchByPhone(list, '01199999999'), []);
  assert.deepEqual(matchByPhone(list, ''), []);
});

test('new patient: a permanent file with number, name, phone and no guessed clinical values', async () => {
  const s = server([OLD]); const d = device(s);
  const r = await make(d, ' سعيد علي ', '٠١١١١١١١١١١');
  assert.equal(r.state, 'synced');
  const p = s.list[0];
  assert.deepEqual([p.name, p.phone, p.patientCode, p.gender, p.bloodType, p.status], ['سعيد علي', '01111111111', 'P-0008', '', '', 'مكتمل']);
  assert.equal(s.list.length, 2);
});

test('new patient without a phone', async () => {
  const s = server([OLD]); const r = await make(device(s), 'سعيد', '');
  assert.equal(r.state, 'synced'); assert.equal(r.patient.phone, '');
});

test('repeated presses and retries of one operation make one file', async () => {
  const s = server([OLD]); const d = device(s); const op = newOp('سعيد', '01111111111');
  const [a, b] = await Promise.all([make(d, 'سعيد', '01111111111', op), make(d, 'سعيد', '01111111111', op)]);
  assert.equal(a.patient.id, b.patient.id);
  const again = await make(d, 'سعيد', '01111111111', op);
  assert.equal(again.patient.id, a.patient.id);
  assert.equal(s.list.filter(p => p.name === 'سعيد').length, 1);
});

test('reply lost after the server saved: confirmed by reading back, not duplicated', async () => {
  const s = server([OLD]); s.loseReply = true;
  const r = await make(device(s), 'سعيد', '01111111111');
  assert.equal(r.state, 'synced'); assert.equal(s.list.length, 2);
});

test('server write fails: reported as queued (never as synced); a later flush adds it once', async () => {
  const s = server([OLD]); const d = device(s); s.failWrite = true;
  const op = newOp('سعيد', '01111111111');
  const r = await make(d, 'سعيد', '01111111111', op);
  assert.equal(r.state, 'queued'); assert.equal(s.list.length, 1);
  s.failWrite = false;
  const again = await make(d, 'سعيد', '01111111111', op);
  assert.equal(again.state, 'synced'); assert.equal(s.list.length, 2);
  assert.equal(again.patient.id, r.patient.id);
});

test('offline, then retry after reconnecting and reloading: same file', async () => {
  const mem = new Map(); const store = { getItem: k => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: k => mem.delete(k) };
  const s = server([OLD]); const d = device(s); s.offline = true;
  const op = newOp('سعيد', '01111111111');
  const r = await make(d, 'سعيد', '01111111111', op);
  assert.equal(r.state, 'queued'); saveOp(op, store);
  s.offline = false;
  const reloaded = loadOp('سعيد', '01111111111', store);
  assert.equal(reloaded.opId, op.opId);
  await make(d, 'سعيد', '01111111111', reloaded);
  assert.equal(s.list.filter(p => p.name === 'سعيد').length, 1);
  clearOp(store); assert.equal(loadOp('سعيد', '01111111111', store), null);
});

test('another device saves at the same moment: merged, and the file number is not repeated', async () => {
  const s = server([OLD]); const d = device(s); s.serverCode = null;
  s.beforeWrite = () => { s.list = [{ id: 9, name: 'آخر', patientCode: 'P-0008' }, ...s.list]; s.rev += 1; };
  const r = await make(d, 'سعيد', '01111111111');
  assert.equal(r.state, 'synced'); assert.equal(s.list.length, 3);
  assert.equal(new Set(s.list.map(p => p.patientCode)).size, 3);
});

test('an unreadable server list is never overwritten', async () => {
  const s = server([OLD]); const d = device(s); s.unreadable = true;
  const r = await make(d, 'سعيد', '01111111111');
  assert.equal(r.state, 'queued'); assert.equal(s.writes, 0);
});

test('a phone given later fills an empty file but never replaces a good number', async () => {
  const s = server([OLD, { id: 2, name: 'منى', phone: '' }]); const d = device(s);
  await fillPatientPhone({ patientId: 2, phone: '01222222222', io: d.io });
  await fillPatientPhone({ patientId: 1, phone: '01222222222', io: d.io });
  assert.deepEqual(s.list.map(p => p.phone), ['01012345678', '01222222222']);
});

test('appointment fails after the file: the retry reuses file and appointment id, no second appointment', async () => {
  const s = server([]); const d = device(s); const op = newOp('سعيد', '01111111111');
  const { patient } = await make(d, 'سعيد', '01111111111', op);
  const apt = buildArrival({ patient, site: 'دمنهور', type: 'فحص روتيني', price: 100, appointments: [], id: op.aptId });
  assert.equal(apt.patientId, patient.id); assert.equal(apt.waitStatus, 'waiting');
  const once = addAptMutation([], apt);
  const twice = addAptMutation(once, { ...apt, time: '23:59' });
  assert.equal(twice.length, 1);
});

// ---- linking on arrival ------------------------------------------------------------------------------------

function db(row) {
  const s = { row, fail: false, loseReply: false, updates: 0 };
  s.sb = {
    from: () => {
      const q = { filters: {}, patch: null };
      const api = {
        update: p => { q.patch = p; return api; },
        select: () => api, eq: () => api, limit: () => api,
        is: () => { q.filters.unlinked = true; return api; },
        not: () => { q.filters.live = true; return api; },
        abortSignal: () => api, retry: () => api,
        then: (res, rej) => Promise.resolve().then(() => {
          if (s.fail) return { error: { message: 'down' } };
          if (!q.patch) return { data: s.row ? [s.row] : [] };
          const match = s.row && (!q.filters.unlinked || s.row.patient_id == null) && (!q.filters.live || !s.row.cancelled);
          if (match) { Object.assign(s.row, q.patch); s.updates += 1; }
          if (s.loseReply) { s.loseReply = false; return { error: { message: 'timeout' } }; }
          return { data: match ? [{ id: s.row.id }] : [] };
        }).then(res, rej)
      };
      return api;
    }
  };
  return s;
}
const booking = () => ({ id: 5, patient_id: null, cancelled: false, date: '2026-12-25', time: '10:00', doctor: 'د. عبدالستار', cost: '150' });
const link = (s, patientId = 1) => linkPatientToApt({ aptId: 5, patientId, sb: s.sb, offline: false });

test('only an unlinked portal booking entering the queue needs matching', () => {
  const a = { fromPatient: true, patientId: null, waitStatus: 'waiting' };
  assert.ok(needsLink(a, { waitStatus: undefined }));
  assert.ok(needsLink(a, { waitStatus: 'no-show' }));
  assert.ok(!needsLink(a, { waitStatus: 'in' }));
  assert.ok(!needsLink({ ...a, patientId: 1 }, {}));
  assert.ok(!needsLink({ ...a, fromPatient: false }, {}));
});

test('confirmed link updates the same appointment and leaves the booking data alone', async () => {
  const s = db(booking());
  assert.equal((await link(s)).status, 'linked');
  assert.deepEqual([s.row.patient_id, s.row.wait_status, s.row.date, s.row.time, s.row.doctor, s.row.cost], [1, 'waiting', '2026-12-25', '10:00', 'د. عبدالستار', '150']);
});

test('two presses or two devices: one write; a different file is reported, not overwritten', async () => {
  const s = db(booking());
  await link(s);
  assert.equal((await link(s)).status, 'already');
  assert.equal((await link(s, 2)).status, 'other');
  assert.equal(s.row.patient_id, 1); assert.equal(s.updates, 1);
});

test('failure then retry; lost reply; cancelled; offline', async () => {
  const s = db(booking()); s.fail = true;
  assert.equal((await link(s)).status, 'failed');
  assert.equal(s.row.wait_status, undefined);
  s.fail = false; s.loseReply = true;
  assert.equal((await link(s)).status, 'already');
  assert.equal((await link(db({ ...booking(), cancelled: true }))).status, 'cancelled');
  assert.equal((await link(db(null))).status, 'missing');
  assert.equal((await linkPatientToApt({ aptId: 5, patientId: 1, sb: s.sb, offline: true })).status, 'offline');
});

// ---- stale screens -----------------------------------------------------------------------------------------

test('a stale screen cannot erase a link made elsewhere; an intentional unlink still works', () => {
  const linked = { id: 5, patientId: 1, doctor: 'x', date: 'd', time: 't' };
  const stale = { ...linked, patientId: null, confirmed: true };
  assert.equal(mergeApt([linked], stale)[0].patientId, 1);
  assert.equal(keepLink(linked, stale).patientId, 1);
  assert.equal(editAptMutation([linked], stale, { patientId: null })[0].patientId, 1);
  assert.equal(editAptMutation([linked], stale, { patientId: 1 })[0].patientId, null);
  const base = { ...linked, patientId: null };
  assert.equal(mergeData([base], [{ ...base, notes: 'n' }], [linked])[0].patientId, 1);
  assert.equal(mergeData([linked], [{ ...linked, patientId: null }], [linked])[0].patientId, null);
});

test('patient files are flushed before appointments', () => {
  assert.deepEqual(sortForFlush(['iapp_appointments', 'iapp_payments', 'iapp_patients']), ['iapp_patients', 'iapp_appointments', 'iapp_payments']);
});
