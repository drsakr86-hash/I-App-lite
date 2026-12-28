// "Connect Facebook Page" (admin only). Takes the short-lived user token from Facebook Login, lists the Pages the user granted,
// and subscribes the chosen Page to this app's webhooks. The clinic Page's long-lived token is saved server-side (meta_page_tokens,
// service role only) for the reply worker. No token is ever logged or returned to the browser.
import { GRAPH_DEFAULT } from './meta.js';

export const PAGE_FIELDS = ['messages', 'messaging_postbacks', 'message_echoes'];
const json = (status, body) => ({ status, body });

export async function handleMetaConnect({ user, body, store, appSecretProof, appId, appSecret, version = GRAPH_DEFAULT, fetchImpl = globalThis.fetch }) {
  if (!user || !user.email) return json(401, { error: 'not signed in' });
  if (await store.staffRole(user.email) !== 'admin') return json(403, { error: 'forbidden' });
  const action = body && body.action, userToken = String((body && body.user_token) || '');
  if ((action !== 'pages' && action !== 'subscribe') || !userToken || userToken.length > 1000) return json(400, { error: 'invalid request' });

  const graph = async (path, token, { method = 'GET', params = {} } = {}) => {
    const url = new URL(`https://graph.facebook.com/${version}/${path}`);
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    if (appSecretProof) url.searchParams.set('appsecret_proof', await appSecretProof(token));
    const res = await fetchImpl(url.toString(), { method, headers: { Authorization: `Bearer ${token}` } });
    let data = null; try { data = await res.json(); } catch { /* invalid body */ }
    if (!res.ok || !data || data.error) throw new Error(String((data && data.error && data.error.message) || 'Meta request failed').slice(0, 250));
    return data;
  };

  // A Page token only lasts if it comes from a long-lived user token; the exchange needs the app secret.
  const longLived = async () => {
    const url = new URL(`https://graph.facebook.com/${version}/oauth/access_token`);
    for (const [k, v] of Object.entries({ grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: userToken })) url.searchParams.set(k, v);
    const res = await fetchImpl(url.toString(), { method: 'GET' });
    let data = null; try { data = await res.json(); } catch { /* invalid body */ }
    if (!res.ok || !data || !data.access_token) throw new Error('could not get a long-lived token');
    return data.access_token;
  };

  try {
    const exchanged = action === 'subscribe' && appId && appSecret ? await longLived() : '';
    const loginToken = exchanged || userToken;
    const pages = (await graph('me/accounts', loginToken, { params: { fields: 'id,name,access_token,instagram_business_account{id,username}', limit: '100' } })).data || [];
    const view = p => ({ id: p.id, name: p.name, instagram: p.instagram_business_account ? { id: p.instagram_business_account.id, username: p.instagram_business_account.username || '' } : null });
    if (action === 'pages') return json(200, { pages: pages.map(view) });

    const page = pages.find(p => String(p.id) === String(body.page_id));
    if (!page) return json(404, { error: 'page not found' });
    const current = async () => ((await graph(`${page.id}/subscribed_apps`, page.access_token)).data || []).flatMap(a => a.subscribed_fields || []);
    // POST replaces the field list, so keep whatever is already subscribed.
    const fields = [...new Set([...(await current()), ...PAGE_FIELDS])];
    await graph(`${page.id}/subscribed_apps`, page.access_token, { method: 'POST', params: { subscribed_fields: fields.join(',') } });
    const subscribed = await current();
    // Save only a lasting token, and only for the Page the inbox is configured for (wa_config.page_id).
    const cfg = exchanged ? await store.getConfig() : null;
    const tokenSaved = !!exchanged && (!cfg || !cfg.page_id || String(cfg.page_id) === String(page.id));
    if (tokenSaved) await store.savePageToken(String(page.id), page.access_token, user.email);
    return json(200, { page: view(page), subscribed_fields: subscribed, token_saved: tokenSaved });
  } catch (e) {
    return json(502, { error: 'META_ERROR', message: String(e.message || e) });
  }
}
