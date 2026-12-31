import test from 'node:test';
import assert from 'node:assert/strict';
import { mediaOf, safeMime, runMedia } from '../supabase/functions/_shared/media.js';
import { createMetaClient } from '../supabase/functions/_shared/meta.js';

test('media ids are read from image / voice / document messages only', () => {
  assert.deepEqual(mediaOf({ type: 'audio', audio: { id: '1', mime_type: 'audio/ogg; codecs=opus', voice: true } }), { mediaId: '1', mime: 'audio/ogg; codecs=opus', filename: null });
  assert.equal(mediaOf({ type: 'document', document: { id: '2', filename: 'a.pdf' } }).filename, 'a.pdf');
  for (const m of [{ type: 'text', text: { body: 'x' } }, { type: 'image', image: {} }, { type: 'location', location: { id: 'z' } }, null]) assert.equal(mediaOf(m), null);
});

test('only known types keep their content type (no HTML served from storage)', () => {
  assert.equal(safeMime('audio/ogg; codecs=opus'), 'audio/ogg');
  assert.equal(safeMime('text/html'), 'application/octet-stream');
  assert.equal(safeMime('image/svg+xml'), 'application/octet-stream');
});

test('download: the token goes to Meta hosts only, and large files are refused', async () => {
  const calls = [];
  const client = info => createMetaClient({ token: 'T', phoneNumberId: '1', fetchImpl: async url => {
    calls.push(url);
    return url.includes('graph.facebook.com') ? { ok: true, status: 200, json: async () => info } : { ok: true, status: 200, arrayBuffer: async () => new Uint8Array([1, 2]).buffer };
  } });
  const ok = await client({ url: 'https://lookaside.fbsbx.com/f', mime_type: 'image/jpeg' }).fetchMedia('m', 100);
  assert.equal(ok.ok, true); assert.equal(ok.bytes.byteLength, 2);
  calls.length = 0;
  assert.equal((await client({ url: 'https://evil.example/f' }).fetchMedia('m', 100)).code, 'BAD_HOST');
  assert.equal((await client({ url: 'https://lookaside.fbsbx.com/f', file_size: 101 }).fetchMedia('m', 100)).code, 'TOO_LARGE');
  assert.equal(calls.filter(u => !u.includes('graph.facebook.com')).length, 0);
});

test('worker step: purges old files, stores new ones, and one failure never throws', async () => {
  const done = [], failed = [], removed = [], purged = [];
  const store = {
    expiredMedia: async () => [{ id: 9, path: '2026-12/9.jpg' }, { id: 8, path: null }],
    removeMediaFiles: async p => removed.push(...p), mediaPurged: async ids => purged.push(...ids),
    claimMedia: async () => [{ id: 1, media_id: 'a', created_at: '2026-12-31T10:00:00Z' }, { id: 2, media_id: 'b', created_at: '2026-12-31T10:00:00Z' }],
    uploadMedia: async () => {}, mediaDone: async (id, path) => done.push(path), mediaFailed: async (id, p) => failed.push([id, p])
  };
  const meta = { fetchMedia: async id => (id === 'a' ? { ok: true, bytes: new Uint8Array(3), mime: 'audio/ogg' } : { ok: false, code: 'INFO_404', permanent: true }) };
  assert.equal(await runMedia({ store, meta }), 1);
  assert.deepEqual(removed, ['2026-12/9.jpg']); assert.deepEqual(purged, [9, 8]);
  assert.deepEqual(done, ['2026-12/1.ogg']); assert.deepEqual(failed, [[2, true]]);
  assert.equal(await runMedia({ store: { ...store, claimMedia: async () => { throw new Error('no table'); } }, meta }), 0);
});

test('webhook: a voice note is recorded, also when Meta delivers it again', async () => {
  const { handleWebhook } = await import('../supabase/functions/_shared/handlers.js');
  const { createHmac } = await import('node:crypto');
  const rawBody = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value: { contacts: [{ wa_id: '201000000001' }], messages: [{ from: '201000000001', id: 'wamid.A', timestamp: '1', type: 'audio', audio: { id: 'MID', mime_type: 'audio/ogg' } }] } }] }] });
  const added = [];
  const store = { getConfig: async () => ({}), ingestInbound: async () => ({ duplicate: true }), addMedia: async m => added.push(m) };
  const r = await handleWebhook({ rawBody, signature: 'sha256=' + createHmac('sha256', 's').update(rawBody).digest('hex'), env: { META_APP_SECRET: 's' }, store });
  assert.equal(r.status, 200);
  assert.deepEqual(added, [{ wamid: 'wamid.A', mediaId: 'MID', mime: 'audio/ogg', filename: null }]);
});
