import test from 'node:test';
import assert from 'node:assert/strict';
import { readEntry, rememberSource, recallSource, insertBooking } from '../src/modules/patient-app/source.js';

test('readEntry accepts only known sources', () => {
  assert.deepEqual(readEntry('?book&src=google'), { book: true, source: 'google' });
  assert.deepEqual(readEntry('?src=evil'), { book: false, source: null });
  assert.deepEqual(readEntry(''), { book: false, source: null });
});

test('source survives in storage', () => {
  const m = new Map(), store = { setItem: (k, v) => m.set(k, v), getItem: k => m.get(k) };
  rememberSource('qr', store); rememberSource(null, store);
  assert.equal(recallSource(store), 'qr');
});

const fake = errors => { const sent = []; return { sent, from: () => ({ insert: async r => { sent.push(r); return { error: errors.shift() || null }; } }) }; };

test('a booking is never lost when the column is not there yet', async () => {
  const sb = fake([{ code: 'PGRST204', message: "Could not find the 'source' column" }]);
  const res = await insertBooking(sb, 't', { a: 1 }, 'web');
  assert.equal(res.error, null);
  assert.deepEqual(sb.sent, [{ a: 1, source: 'web' }, { a: 1 }]);
});

test('other errors are returned, and no source means a plain insert', async () => {
  const sb = fake([{ code: '23505' }]);
  assert.equal((await insertBooking(sb, 't', { a: 1 }, 'web')).error.code, '23505');
  assert.equal(sb.sent.length, 1);
  const sb2 = fake([]); await insertBooking(sb2, 't', { a: 1 }, null);
  assert.deepEqual(sb2.sent, [{ a: 1 }]);
});
