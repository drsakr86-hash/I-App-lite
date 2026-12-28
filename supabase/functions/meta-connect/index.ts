// @ts-nocheck
// Admin-only: list the Facebook Pages granted through Facebook Login and subscribe one to the app's webhooks.
import { handleMetaConnect } from '../_shared/connect.js';
import { env, serviceClient, makeStore } from '../_shared/runtime.js';

const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, content-type, apikey', 'access-control-allow-methods': 'POST, OPTIONS' };
const hex = buf => [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
async function appSecretProof(token) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env('META_APP_SECRET')), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(token)));
}
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (req.method !== 'POST') return new Response('method not allowed', { status: 405, headers: cors });
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
  const { data } = await serviceClient().auth.getUser(jwt);
  let body = null; try { body = await req.json(); } catch { /* invalid */ }
  const r = await handleMetaConnect({ user: data && data.user, body, store: makeStore(), appSecretProof: env('META_APP_SECRET') ? appSecretProof : undefined, appId: env('META_APP_ID') || '2186028878942634', appSecret: env('META_APP_SECRET'), version: env('META_GRAPH_VERSION') || undefined });
  return new Response(JSON.stringify(r.body), { status: r.status, headers: { ...cors, 'content-type': 'application/json' } });
});
