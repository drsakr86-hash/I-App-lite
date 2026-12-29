// Facebook Login (JS SDK) + calls to the meta-connect Edge Function. The app id is public; secrets stay on the server.
import { getSB } from '../data-access/index.js';

export const META_APP_ID = '2186028878942634';
// Facebook Login for Business configuration id (dashboard > Facebook Login for Business > Configurations). Empty = plain scopes.
export const LOGIN_CONFIG_ID = '1600167085359949';
export const SCOPES = 'public_profile,pages_show_list,pages_read_engagement,pages_manage_metadata,pages_messaging,instagram_basic,instagram_manage_messages';

let sdk;
export function loadSdk() {
  if (!sdk) sdk = new Promise((resolve, reject) => {
    window.fbAsyncInit = () => { window.FB.init({ appId: META_APP_ID, version: 'v23.0', cookie: false, xfbml: false }); resolve(window.FB); };
    const s = document.createElement('script');
    s.src = 'https://connect.facebook.net/en_US/sdk.js'; s.async = true;
    s.onerror = () => { sdk = null; s.remove(); reject(new Error('SDK_BLOCKED')); };
    document.head.appendChild(s);
  });
  return sdk;
}
// Must be called directly from a click (popup), so the SDK is loaded beforehand.
export function login(FB) {
  const options = LOGIN_CONFIG_ID ? { config_id: LOGIN_CONFIG_ID } : { scope: SCOPES, return_scopes: true, auth_type: 'rerequest' };
  return new Promise((resolve, reject) => FB.login(r => {
    const token = r && r.authResponse && r.authResponse.accessToken;
    if (token) resolve(token); else reject(new Error('LOGIN_CANCELLED'));
  }, options));
}

async function call(payload) {
  const sb = getSB(); if (!sb) throw new Error('offline');
  const { data } = await sb.auth.getSession();
  const token = data && data.session && data.session.access_token; if (!token) throw new Error('not signed in');
  const res = await fetch(String(sb.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/meta-connect', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify(payload) });
  let body = {}; try { body = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error(body.message || body.error || 'request failed');
  return body;
}
export const listPages = userToken => call({ action: 'pages', user_token: userToken });
export const subscribePage = (userToken, pageId) => call({ action: 'subscribe', user_token: userToken, page_id: pageId });
