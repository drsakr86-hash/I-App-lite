// Browser side of Web Push for "a WhatsApp chat is waiting". The key comes from the server (RPC, staff only); the subscription is stored by RPC.
// No Meta credentials and no private keys exist here. iPhone: only works from the app added to the Home Screen (iOS 16.4+).
import { rpc } from './service.js';

const b64uToBytes = s => { const p = String(s).replace(/-/g, '+').replace(/_/g, '/'); const b = atob(p.padEnd(Math.ceil(p.length / 4) * 4, '=')); return Uint8Array.from(b, c => c.charCodeAt(0)); };

export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIos = () => typeof navigator !== 'undefined' && /iPad|iPhone|iPod/.test(navigator.userAgent || '');
export const isStandalone = () => { try { return !!(window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true; } catch { return false; } };
// 'unsupported' | 'needs-install' (iPhone, not on Home Screen) | 'denied' | 'on' | 'off'
export async function pushStatus() {
  if (!pushSupported()) return isIos() && !isStandalone() ? 'needs-install' : 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  try { const reg = await swReady(3000); return (await reg.pushManager.getSubscription()) && Notification.permission === 'granted' ? 'on' : 'off'; } catch { return 'off'; }
}
// serviceWorker.ready never settles when no worker is active: give up after a while instead of hanging silently.
const swReady = (ms = 8000) => Promise.race([navigator.serviceWorker.ready, new Promise((_, rej) => setTimeout(() => rej(new Error('sw-not-ready')), ms))]);
export async function enablePush() {
  // Ask for the permission FIRST, straight from the tap: browsers (Chrome on Android) drop or auto-dismiss a permission request that comes after a network wait.
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error(perm === 'denied' ? 'permission-denied' : 'permission-default');
  const key = await rpc('wa_push_public_key', {});
  if (!key) throw new Error('push-not-configured');
  const reg = await swReady();
  const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(key) });
  await saveSubscription(sub);
}
function saveSubscription(sub) {
  const j = sub.toJSON();
  return rpc('wa_push_subscribe', { p_endpoint: j.endpoint, p_p256dh: j.keys && j.keys.p256dh, p_auth: j.keys && j.keys.auth });
}
// At app start: send this device's current address to the server again, so a changed or dropped one heals by itself.
// Does nothing on a device where alerts were never switched on; never asks for permission; never throws.
export async function syncPush() {
  try {
    if (!pushSupported() || Notification.permission !== 'granted') return false;
    const sub = await (await swReady()).pushManager.getSubscription();
    if (!sub) return false;
    await saveSubscription(sub);
    return true;
  } catch { return false; }
}
export async function disablePush() {
  const reg = await swReady(); const sub = await reg.pushManager.getSubscription();
  if (sub) { try { await rpc('wa_push_unsubscribe', { p_endpoint: sub.endpoint }); } finally { await sub.unsubscribe(); } }
}

// One short line for troubleshooting (shown under the button): permission state, worker state, browser. No personal data.
export async function pushDiagnostics() {
  try {
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'none';
    let sw = 'none';
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) { const r = await navigator.serviceWorker.getRegistration(); sw = r ? (r.active ? 'active' : r.installing ? 'installing' : r.waiting ? 'waiting' : 'registered') : 'none'; }
    const ua = (typeof navigator !== 'undefined' && navigator.userAgent) || '';
    const br = (/(SamsungBrowser|EdgA|OPR|Brave|Firefox|CriOS|Chrome)\/[\d.]+/.exec(ua) || [''])[0] || 'browser?';
    return 'permission=' + perm + ' · sw=' + sw + ' · push=' + (pushSupported() ? 'yes' : 'no') + ' · ' + br + (isStandalone() ? ' · app' : '');
  } catch { return 'diag-failed'; }
}
