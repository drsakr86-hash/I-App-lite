import test from 'node:test';
import assert from 'node:assert/strict';
import { needsReply, filterConversations } from '../src/modules/whatsapp/model.js';
import { intervalWeeks, injectionSeries } from '../src/modules/followups/followups-model.js';
import { handleScribe, SCAN_SYSTEM } from '../supabase/functions/_shared/scribe.js';

test('unanswered filter: server flag first, timestamps before the migration, never closed chats', () => {
  assert.equal(needsReply({ status: 'ai', needs_reply: true }), true);
  assert.equal(needsReply({ status: 'closed', needs_reply: true }), false);
  assert.equal(needsReply({ status: 'ai', last_inbound_at: '2026-01-02', last_message_at: '2026-01-02' }), true);
  assert.equal(needsReply({ status: 'ai', last_inbound_at: '2026-01-01', last_message_at: '2026-01-02' }), false);
  assert.deepEqual(filterConversations([{ id: 1, status: 'ai', needs_reply: true }, { id: 2, status: 'ai', needs_reply: false }], { filter: 'noreply' }).map(c => c.id), [1]);
});

test('injections: interval per eye and response series', () => {
  const list = [{ id: 'a', eye: 'R', date: '2026-01-01', cmt: '450', va: '0.3' }, { id: 'b', eye: 'R', date: '2026-01-29', cmt: '300', va: 'CF' }, { id: 'c', eye: 'L', date: '2026-01-15' }];
  assert.equal(intervalWeeks(list, 'R', '2026-02-26', 'x'), 4);
  assert.equal(intervalWeeks(list, 'L', '2026-01-01', 'x'), '');
  assert.deepEqual(injectionSeries(list, 'R', 'cmt').map(p => p.value), [450, 300]);
  assert.deepEqual(injectionSeries(list, 'R', 'va').map(p => p.value), [0.3]);
});

test('sheet photo: admin only, consent required, draft sanitised', async () => {
  const user = { email: 'a@x' }, store = role => ({ staffRole: async () => role });
  let sent; const gemini = { model: 'm', generateJson: async r => { sent = r; return { iopR: '17', iopL: '90' }; } };
  const body = { image: 'QUJD', mime_type: 'image/jpeg', consent: true, today: '2026-12-31' };
  assert.equal((await handleScribe({ user, body, store: store('secretary'), gemini })).status, 403);
  assert.equal((await handleScribe({ user, body: { ...body, consent: false }, store: store('admin'), gemini })).status, 400);
  assert.equal((await handleScribe({ user, body: { ...body, mime_type: 'application/pdf' }, store: store('admin'), gemini })).status, 400);
  const r = await handleScribe({ user, body, store: store('admin'), gemini });
  assert.equal(r.status, 200); assert.equal(r.body.fields.iopR, '17'); assert.equal(r.body.fields.iopL, undefined);
  assert.equal(sent.contents[0].parts[0].inline_data.mime_type, 'image/jpeg');
  assert.match(SCAN_SYSTEM, /صورة شيت/);
});

test('the printed exam sheet and the scan instructions describe the same form', async () => {
  const { getExamSheetHTML } = await import('../src/modules/print/index.js');
  const { SHEET_DIAGNOSES } = await import('../src/modules/print/exam-sheet.js');
  const html = getExamSheetHTML({});
  for (const word of ['OD', 'OS', 'BCVA', 'C/D', 'Periphery', ...SHEET_DIAGNOSES]) assert.ok(html.includes(word), word);
  assert.ok(html.indexOf('>OD &nbsp;') < html.indexOf('>OS &nbsp;'), 'OD is the left column, as the scan is told');
  for (const word of ['OD', 'OS', 'BCVA', 'C/D', 'Periphery', 'followUpDays']) assert.ok(SCAN_SYSTEM.includes(word), word);
});
