// Connection between the exam form and the acuity screen. Two paths carry the same messages:
//   Supabase realtime broadcast (screen on another device) and BroadcastChannel (second monitor of the same computer; works offline).
// The channel is public, like the waiting-room one, so messages carry only letters and sizes: never a patient name, id or result.
import { getSB } from '../data-access/index.js';
import { logError } from '../../services/logger.js';

export const channelName = code => 'iapp_va_' + code;

// One realtime channel per session, kept while the panel is closed and reopened (leaving and re-joining the same topic
// within a moment drops the new connection). It is replaced only when another screen is paired.
let net = null;
function netFor(code) {
  if (net && net.code === code) return net;
  const sb = getSB();
  if (net) { const old = net; net = null; try { Promise.resolve(sb.removeChannel(old.ch)).catch(() => {}); } catch { /* already gone */ } }
  if (!sb) return null;
  const n = { code, ch: null, ready: false, queued: null, listener: null };
  try {
    n.ch = sb.channel(channelName(code), { config: { broadcast: { self: false } } });
    n.ch.on('broadcast', { event: 'va' }, p => { if (n.listener) n.listener(p && p.payload); }).subscribe(st => {
      n.ready = st === 'SUBSCRIBED';
      if (n.ready && n.queued) { push(n, n.queued); n.queued = null; }
    });
  } catch (e) { logError('vaScreen.subscribe', e); return null; }
  net = n;
  return n;
}
function push(n, m) {
  try { Promise.resolve(n.ch.send({ type: 'broadcast', event: 'va', payload: m })).catch(() => {}); } catch (e) { logError('vaScreen.send', e); }
}

export function openVaLink(code, onStatus) {
  let closed = false, bc = null;
  const receive = m => { if (!closed && m && m.t === 'st') onStatus(m); };
  try { bc = new BroadcastChannel(channelName(code)); bc.onmessage = e => receive(e.data); } catch { bc = null; }
  const n = netFor(code);
  if (n) n.listener = receive;
  return {
    send(m) {
      if (closed) return;
      if (bc) { try { bc.postMessage(m); } catch { /* same-computer path is optional */ } }
      if (!n) return;
      if (n.ready) push(n, m);
      else if (!(m.k && n.queued)) n.queued = m; // the newest request; a periodic repeat never replaces a real one
    },
    close() {
      closed = true;
      if (bc) bc.close();
      if (n && n.listener === receive) n.listener = null;
    }
  };
}
