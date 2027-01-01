// Network + recorder layer of the AI scribe. The Gemini key lives only in the ai-scribe Edge Function secrets.
import { getSB } from '../data-access/index.js';
import { pickMime, consentValid, CONSENT_VERSION } from './model.js';

// Name the function was deployed under (the folder is supabase/functions/ai-scribe).
export const SCRIBE_FUNCTION = 'ai-scribe';

const sb = () => { const c = getSB(); if (!c) throw new Error('offline'); return c; };

export const recorderSupported = () => typeof window !== 'undefined' && typeof navigator !== 'undefined' && !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) && typeof window.MediaRecorder !== 'undefined';

// Starts recording; returns { stop(): Promise<Blob>, cancel() }.
export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  const mimeType = pickMime(m => window.MediaRecorder.isTypeSupported(m));
  const rec = new window.MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: 32000 } : undefined);
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  rec.start(1000);
  const release = () => stream.getTracks().forEach(tr => tr.stop());
  return {
    stop: () => new Promise(resolve => {
      rec.onstop = () => { release(); resolve(new Blob(chunks, { type: (rec.mimeType || mimeType || 'audio/webm').split(';')[0] })); };
      rec.stop();
    }),
    cancel: () => { try { rec.onstop = null; rec.stop(); } catch { /* already stopped */ } release(); }
  };
}

const blobToBase64 = blob => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});

export async function analyzeRecording(blob, today, consent) {
  if (!consentValid(consent)) throw new Error('consent required'); // no recording leaves the browser without a recorded consent
  const client = sb();
  const { data } = await client.auth.getSession();
  const token = data && data.session && data.session.access_token; if (!token) throw new Error('not signed in');
  const url = String(client.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/' + SCRIBE_FUNCTION;
  const audio = await blobToBase64(blob);
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ audio, mime_type: blob.type, today, consent: true, consent_version: consent.version || CONSENT_VERSION }) });
  let body = {}; try { body = await res.json(); } catch { /* empty */ }
  if (!res.ok) { const e = new Error(body.message || body.error || 'scribe failed'); e.status = res.status; e.code = body.error; throw e; }
  return body;
}

// Phone photos are several MB: shrink to 2000px JPEG (readable handwriting) before sending.
async function shrinkPhoto(file) {
  const bmp = await window.createImageBitmap(file, { imageOrientation: 'from-image' });
  const k = Math.min(1, 2600 / Math.max(bmp.width, bmp.height)); // small tick boxes on a full A4 page must stay readable
  const cv = document.createElement('canvas');
  cv.width = Math.round(bmp.width * k); cv.height = Math.round(bmp.height * k);
  cv.getContext('2d').drawImage(bmp, 0, 0, cv.width, cv.height);
  return new Promise((resolve, reject) => cv.toBlob(b => (b ? resolve(b) : reject(new Error('image'))), 'image/jpeg', 0.85));
}

export async function analyzeSheetPhoto(file, today, consent) {
  if (!consentValid(consent)) throw new Error('consent required');
  const client = sb();
  const { data } = await client.auth.getSession();
  const token = data && data.session && data.session.access_token; if (!token) throw new Error('not signed in');
  const url = String(client.supabaseUrl || '').replace(/\/$/, '') + '/functions/v1/' + SCRIBE_FUNCTION;
  const photo = await shrinkPhoto(file);
  const image = await blobToBase64(photo);
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token }, body: JSON.stringify({ image, mime_type: 'image/jpeg', today, consent: true, consent_version: consent.version }) });
  let body = {}; try { body = await res.json(); } catch { /* empty */ }
  if (!res.ok) { const e = new Error(body.message || body.error || 'scan failed'); e.status = res.status; e.code = body.error; throw e; }
  return body;
}
