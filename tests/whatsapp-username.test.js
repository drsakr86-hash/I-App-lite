// WhatsApp users who have a username and hide their number: identified by a BSUID only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleWebhook } from '../supabase/functions/_shared/handlers.js';
import { createMetaClient } from '../supabase/functions/_shared/meta.js';
import { createStore } from '../supabase/functions/_shared/store.js';
import { createToolRuntime, toolDefinitionsFor } from '../supabase/functions/_shared/tools.js';
import { processConversation } from '../supabase/functions/_shared/assistant.js';
import { contactLabel, lookupPhone } from '../src/modules/whatsapp/model.js';
import { fakeStore, sign, NOW, scriptedLlm, say } from './whatsapp-helpers.js';

const ID = 'EG.13491208655302741918';
const post = async (store, value) => {
  const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { metadata: { phone_number_id: 'PNID' }, ...value } }] }] });
  return handleWebhook({ rawBody, signature: sign('s', rawBody), env: { META_APP_SECRET: 's' }, store });
};
const msg = extra => ({ id: 'w1', timestamp: '1768471200', type: 'text', text: { body: 'ينفع النهارده؟' }, ...extra });

test('a message without a phone number is stored under the BSUID, named by username', async () => {
  const store = fakeStore();
  const r = await post(store, { contacts: [{ profile: { username: 'samiha_test' }, user_id: ID }], messages: [msg({ from_user_id: ID })] });
  assert.equal(r.body.received, 1);
  assert.deepEqual([store.msgs[0].waId, store.msgs[0].phone, store.msgs[0].bsuid, store.msgs[0].name], [ID, null, ID, '@samiha_test']);
});

test('a normal message keeps the phone number and also records the BSUID', async () => {
  const store = fakeStore();
  await post(store, { contacts: [{ profile: { name: 'A' }, wa_id: '201000000001', user_id: ID }], messages: [msg({ from: '201000000001', from_user_id: ID })] });
  assert.deepEqual([store.msgs[0].waId, store.msgs[0].phone, store.msgs[0].bsuid, store.msgs[0].name], ['201000000001', '201000000001', ID, 'A']);
});

test('the store picks the username-aware SQL only when a BSUID is present', async () => {
  const calls = [], st = createStore({ rpc: async (fn) => { calls.push(fn); return { data: {} }; } });
  await st.ingestInbound({ waId: ID, phone: null, bsuid: ID }); await st.ingestInbound({ waId: '201000000001' });
  await st.ingestEcho({ to: ID, bsuid: ID }); await st.ingestEcho({ to: '201000000001' });
  assert.deepEqual(calls, ['wa_ingest_inbound_wa', 'wa_ingest_inbound', 'wa_ingest_echo_wa', 'wa_ingest_echo']);
});

test('replies go to `recipient` for a BSUID and to `to` for a number', async () => {
  const sent = [];
  const meta = createMetaClient({ token: 't', phoneNumberId: 'p', fetchImpl: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true, json: async () => ({ messages: [{ id: 'x' }] }) }; } });
  await meta.sendText(ID, 'hi'); await meta.sendText('201000000001', 'hi');
  assert.deepEqual([sent[0].recipient, 'to' in sent[0], sent[1].to, 'recipient' in sent[1]], [ID, false, '201000000001', false]);
});

test('without a number: a mobile is required and existing appointments are never looked up', async () => {
  const names = toolDefinitionsFor('whatsapp', ID).map(d => d.name);
  assert.ok(!names.includes('list_my_appointments') && !names.includes('propose_cancel') && !names.includes('propose_reschedule'));
  const rt = createToolRuntime({ store: fakeStore(), conv: { id: 1 }, waId: ID, channel: 'whatsapp', config: {}, now: () => NOW, flow: {}, latestMsgId: 1 });
  const r = await rt.execute('propose_booking', { clinic: 'دمنهور', date: '2026-01-17', time: '20:00', patient_name: 'سميحة علي حسن' });
  assert.equal(r.error, 'PHONE_REQUIRED');
});

for (const mode of ['direct', 'request']) test(`booking mode "${mode}" files the booking under the typed mobile`, async () => {
  const store = fakeStore();
  const pending = { kind: 'book', args: { clinic: 'دمنهور', date: '2026-01-17', time: '20:00', name: 'سميحة علي حسن', type: 'متابعة', phone: '01000000001' }, created_msg_id: 1, expires_at: new Date(NOW.getTime() + 3600000).toISOString() };
  await processConversation({ store, llm: scriptedLlm([say('x')]), conv: { id: 1 }, contact: { wa_id: ID }, waId: ID, channel: 'whatsapp', config: { ...store.cfg, booking_mode: mode }, now: () => NOW, log: () => {}, flow: { pending }, unprocessed: [{ id: 2, body: 'تأكيد', kind: 'text' }] });
  const made = mode === 'direct' ? store.booked : store.created;
  assert.equal(made[0].waId, '01000000001');
  assert.ok(!store.out.some(o => /نبعتلك تذكير|على undefined/.test(o.body)));
});

test('inbox: a hidden number is never shown or searched as a phone', () => {
  const c = { contact: { channel: 'whatsapp', wa_id: ID, username: 'samiha_test', phone: null } };
  assert.equal(contactLabel(c, 'واتساب'), '@samiha_test');
  assert.equal(lookupPhone(c), '');
});
