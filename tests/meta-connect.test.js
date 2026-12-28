import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMetaConnect } from '../supabase/functions/_shared/connect.js';

const user = { email: 'a@x.test' };
const store = role => ({ staffRole: async () => role });
const page = { id: '1', name: 'Clinic', access_token: 'PAGE-SECRET', instagram_business_account: { id: '9', username: 'clinic' } };
function graph() {
  let fields = ['feed']; const calls = [];
  const fetchImpl = async (url, o) => {
    const u = new URL(url); calls.push({ path: u.pathname, method: o.method });
    let data = { data: [page] };
    if (u.pathname.endsWith('subscribed_apps')) {
      if (o.method === 'POST') { fields = u.searchParams.get('subscribed_fields').split(','); data = { success: true }; }
      else data = { data: [{ subscribed_fields: fields }] };
    }
    return { ok: true, json: async () => data };
  };
  return { fetchImpl, calls };
}

test('only the admin may connect', async () => {
  const g = graph();
  assert.equal((await handleMetaConnect({ user, body: { action: 'pages', user_token: 't' }, store: store('secretary'), fetchImpl: g.fetchImpl })).status, 403);
  assert.equal(g.calls.length, 0);
});
test('page list never returns tokens', async () => {
  const r = await handleMetaConnect({ user, body: { action: 'pages', user_token: 't' }, store: store('admin'), fetchImpl: graph().fetchImpl });
  assert.equal(r.status, 200);
  assert.equal(r.body.pages[0].instagram.username, 'clinic');
  assert.ok(!JSON.stringify(r.body).includes('PAGE-SECRET'));
});
test('subscribe keeps existing webhook fields', async () => {
  const r = await handleMetaConnect({ user, body: { action: 'subscribe', user_token: 't', page_id: '1' }, store: store('admin'), fetchImpl: graph().fetchImpl });
  assert.deepEqual(r.body.subscribed_fields, ['feed', 'messages', 'messaging_postbacks', 'message_echoes']);
});
