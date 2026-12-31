// MOCKED tests: webhook verification, signature, parsing, duplicates, failures. No network, no database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleVerify, handleWebhook } from '../supabase/functions/_shared/handlers.js';
import { verifyMetaSignature } from '../supabase/functions/_shared/signature.js';
import { fakeStore, sign } from './whatsapp-helpers.js';

const SECRET = 'test-app-secret';
const env = { META_APP_SECRET: SECRET };
const payload = (value, field = 'messages') => JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: 'W', changes: [{ field, value: { metadata: { phone_number_id: 'PNID' }, ...value } }] }] });
const msg = (id, text, from = '201000000001') => ({ contacts: [{ wa_id: from, profile: { name: 'مريض تجريبي' } }], messages: [{ id, from, timestamp: '1768471200', type: 'text', text: { body: text } }] });
const post = (raw, store, extra = {}) => handleWebhook({ rawBody: raw, signature: sign(SECRET, raw), env, store, ...extra });

test('GET handshake: correct token echoes the challenge, wrong/missing token is refused', () => {
  const e = { META_VERIFY_TOKEN: 'vt' };
  assert.deepEqual(handleVerify({ 'hub.mode': 'subscribe', 'hub.verify_token': 'vt', 'hub.challenge': '123' }, e), { status: 200, body: '123', text: true });
  assert.equal(handleVerify({ 'hub.mode': 'subscribe', 'hub.verify_token': 'x', 'hub.challenge': '123' }, e).status, 403);
  assert.equal(handleVerify({ 'hub.mode': 'subscribe', 'hub.challenge': '123' }, e).status, 403);
  assert.equal(handleVerify({ 'hub.mode': 'subscribe', 'hub.verify_token': '', 'hub.challenge': '123' }, { META_VERIFY_TOKEN: '' }).status, 403);
});

test('signature: valid passes; tampered body, wrong secret, missing/malformed header all fail', async () => {
  const raw = '{"a":1}';
  assert.equal(await verifyMetaSignature(raw, sign(SECRET, raw), SECRET), true);
  assert.equal(await verifyMetaSignature(raw + ' ', sign(SECRET, raw), SECRET), false);
  assert.equal(await verifyMetaSignature(raw, sign('other', raw), SECRET), false);
  assert.equal(await verifyMetaSignature(raw, null, SECRET), false);
  assert.equal(await verifyMetaSignature(raw, 'sha256=zz', SECRET), false);
  assert.equal(await verifyMetaSignature(raw, sign(SECRET, raw), ''), false);
});

test('invalid requests: bad signature 401 (nothing stored), bad JSON 400, oversize 413, missing secret 500', async () => {
  const st = fakeStore(); const raw = payload(msg('w1', 'مرحبا'));
  assert.equal((await handleWebhook({ rawBody: raw, signature: 'sha256=00', env, store: st })).status, 401);
  assert.equal(st.msgs.length, 0);
  assert.equal((await handleWebhook({ rawBody: raw, signature: null, env, store: st })).status, 401);
  assert.equal((await post('not json', st)).status, 400);
  assert.equal((await post('x'.repeat(1_000_001), st)).status, 413);
  assert.equal((await handleWebhook({ rawBody: raw, signature: sign(SECRET, raw), env: {}, store: st })).status, 500);
});

test('a valid message is stored once; Meta redelivery of the same message id is a no-op', async () => {
  const st = fakeStore(); let kicks = 0; const raw = payload(msg('w1', 'عايز احجز'));
  const r1 = await post(raw, st, { kickWorker: () => kicks++ });
  assert.equal(r1.status, 200); assert.equal(r1.body.received, 1); assert.equal(st.msgs.length, 1); assert.equal(kicks, 1);
  assert.equal(st.msgs[0].waId, '201000000001'); assert.equal(st.msgs[0].body, 'عايز احجز');
  const r2 = await post(raw, st, { kickWorker: () => kicks++ });
  assert.equal(r2.status, 200); assert.equal(r2.body.received, 0); assert.equal(st.msgs.length, 1); assert.equal(kicks, 1);
});

test('events for another phone number id are ignored', async () => {
  const st = fakeStore(); const raw = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'OTHER' }, ...msg('w9', 'hi') } }] }] });
  assert.equal((await post(raw, st)).status, 200); assert.equal(st.msgs.length, 0);
});

test('non-text messages are stored as kind=other with a short label (no media ids); reactions are skipped', async () => {
  const st = fakeStore();
  const v = { contacts: [], messages: [{ id: 'i1', from: '201000000001', timestamp: '1768471200', type: 'image', image: { id: 'x' } }, { id: 'r1', from: '201000000001', timestamp: '1768471200', type: 'reaction', reaction: { emoji: '👍' } }] };
  await post(payload(v), st);
  assert.equal(st.msgs.length, 1); assert.equal(st.msgs[0].kind, 'other'); assert.equal(st.msgs[0].body, '[صورة]'); assert.ok(!JSON.stringify(st.msgs[0]).includes('"x"'));
});

test('non-text labels: voice note, document with caption, unsupported', async () => {
  const st = fakeStore();
  const v = { contacts: [], messages: [
    { id: 'a1', from: '201000000001', timestamp: '1768471200', type: 'audio', audio: { id: 'a', voice: true } },
    { id: 'd1', from: '201000000001', timestamp: '1768471200', type: 'document', document: { id: 'd', filename: 'x.pdf', caption: 'تحليل' } },
    { id: 'u1', from: '201000000001', timestamp: '1768471200', type: 'unsupported', errors: [{ code: 131051 }] }] };
  await post(payload(v), st);
  assert.deepEqual(st.msgs.map(m => [m.kind, m.body]), [['other', '[رسالة صوتية]'], ['other', '[ملف: x.pdf] تحليل'], ['other', '[رسالة غير مدعومة من واتساب]']]);
});

test('status updates are recorded, with the Meta error code on failures', async () => {
  const st = fakeStore();
  await post(payload({ statuses: [{ id: 'wamid.A', status: 'delivered', timestamp: '1768471200' }, { id: 'wamid.B', status: 'failed', timestamp: '1768471200', errors: [{ code: 131047, title: 'Re-engagement message' }] }, { id: 'wamid.C', status: 'bogus' }] }), st);
  assert.equal(st.statuses.length, 2); assert.equal(st.statuses[1].code, '131047'); assert.equal(st.statuses[1].status, 'failed');
});

test('coexistence echoes (messages typed in the WhatsApp Business app) are ingested as staff messages', async () => {
  const st = fakeStore();
  await post(payload({ message_echoes: [{ id: 'e1', to: '201000000001', timestamp: '1768471200', type: 'text', text: { body: 'أهلا بحضرتك' } }] }, 'smb_message_echoes'), st);
  assert.equal(st.echoes.length, 1); assert.equal(st.echoes[0].to, '201000000001');
});

test('opt-out words are honoured at ingest, even before the AI runs', async () => {
  const st = fakeStore();
  await post(payload(msg('o1', 'وقف الرسائل')), st);
  assert.equal(st.consent.length, 1); assert.deepEqual(st.consent[0].slice(0, 3), ['201000000001', null, true]);
  assert.equal(st.out.length, 1); assert.equal(st.processed.length, 1);
  const st2 = fakeStore(); await post(payload(msg('o2', 'ممكن تقولي مواعيد الدكتور وبعدها لو سمحت stop بس مش دلوقتي')), st2);
  assert.equal(st2.consent.length, 0);   // a long sentence is not an opt-out
});

test('a database failure answers 500 so Meta retries (nothing is silently dropped)', async () => {
  const st = fakeStore({ ingestFail: true });
  assert.equal((await post(payload(msg('d1', 'مرحبا')), st)).status, 500);
  st.cfg = null; st.ingestFail = false;
  const st2 = fakeStore(); st2.getConfig = async () => { throw new Error('down'); };
  assert.equal((await post(payload(msg('d2', 'x')), st2)).status, 500);
});

test('logs never contain message text or phone numbers', async () => {
  const lines = []; const st = fakeStore({ ingestFail: true });
  await post(payload(msg('l1', 'سري جدا 0100')), st, { log: (e, d) => lines.push(e + JSON.stringify(d)) });
  assert.ok(lines.length); assert.ok(!lines.join('').includes('سري')); assert.ok(!lines.join('').includes('201000000001'));
});

test('a message without `from` is taken from the single contact, and anything skipped is logged (shape only)', async () => {
  const st = fakeStore(), logs = [];
  const v = msg('wamid.NOFROM', 'محتاج أحجز بكره'); delete v.messages[0].from;
  const r = await post(payload(v), st, { log: (e, d) => logs.push([e, d]) });
  assert.equal(r.status, 200); assert.equal(r.body.received, 1);
  const v2 = { contacts: [{ user_id: 'not-a-bsuid-123' }], messages: [{ id: 'wamid.X', timestamp: '1768471200', type: 'text', text: { body: 'سري' } }] };
  const r2 = await post(payload(v2), st, { log: (e, d) => logs.push([e, d]) });
  assert.equal(r2.body.received, 0);
  const sk = logs.find(l => l[0] === 'webhook_message_skipped'); assert.ok(sk);
  assert.doesNotMatch(JSON.stringify(sk), /سري|123/);
});

test('a message from a WhatsApp ad records the ad id once; plain messages record nothing', async () => {
  const st = fakeStore(); const touches = []; st.recordAdTouch = async t => { touches.push(t); };
  const v = msg('ad1', 'عايز احجز'); v.messages[0].referral = { source_type: 'ad', source_id: '120', headline: 'احجز', source_url: 'https://fb.me/x', ctwa_clid: 'SECRETCLID' };
  await post(payload(v), st); await post(payload(v), st);
  await post(payload(msg('p1', 'مرحبا', '201000000002')), st);
  assert.equal(touches.length, 1); assert.equal(touches[0].sourceId, '120'); assert.equal(touches[0].wamid, 'ad1');
  assert.ok(!JSON.stringify(touches).includes('SECRETCLID'));
});

test('a failure while recording the ad id never loses the patient message', async () => {
  const st = fakeStore(); st.recordAdTouch = async () => { throw new Error('db'); };
  const v = msg('ad2', 'مرحبا'); v.messages[0].referral = { source_type: 'ad', source_id: '120' };
  const r = await post(payload(v), st);
  assert.equal(r.status, 200); assert.equal(r.body.received, 1); assert.equal(st.msgs.length, 1);
});
