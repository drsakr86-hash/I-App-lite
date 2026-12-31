// Incoming photos / voice notes / videos / documents. The webhook only records the media id; the worker downloads the file into a
// private bucket and removes it after 7 days (docs/sql/wa-media.sql).
export const MEDIA_MAX_BYTES = 16 * 1024 * 1024;
const TYPES = ['image', 'audio', 'video', 'document', 'sticker'];
const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/aac': 'aac', 'audio/amr': 'amr', 'video/mp4': 'mp4', 'video/3gpp': '3gp', 'application/pdf': 'pdf' };
// Anything outside this list is stored as a plain download, so a sender cannot get a web page served from the storage domain.
export const safeMime = m => { const s = String(m || '').split(';')[0].trim().toLowerCase(); return EXT[s] ? s : 'application/octet-stream'; };

export function mediaOf(m) {
  if (!m || !TYPES.includes(m.type)) return null;
  const x = m[m.type];
  return x && x.id ? { mediaId: String(x.id), mime: x.mime_type ? String(x.mime_type) : null, filename: x.filename ? String(x.filename) : null } : null;
}

// Best effort: never throws, so it cannot break replies.
export async function runMedia({ store, meta, log = () => {}, over = () => false }) {
  if (!store.claimMedia) return 0;
  let stored = 0;
  try {
    const old = await store.expiredMedia(100);
    if (old && old.length) {
      const paths = old.map(r => r.path).filter(Boolean);
      if (paths.length) await store.removeMediaFiles(paths);   // throws on failure => rows stay and are retried next run
      await store.mediaPurged(old.map(r => r.id));
    }
  } catch (e) { log('media_purge_error', { err: String(e && e.message || e).slice(0, 160) }); }
  if (!meta || !meta.fetchMedia) return stored;
  try {
    for (const r of (await store.claimMedia(4) || [])) {
      if (over()) break;                                        // the claim lapses after 3 minutes and it is picked up again
      try {
        const f = await meta.fetchMedia(r.media_id, MEDIA_MAX_BYTES);
        if (!f.ok) { log('media_fetch_failed', { id: r.id, code: f.code }); await store.mediaFailed(r.id, !!f.permanent); continue; }
        const mime = safeMime(f.mime || r.mime), path = `${String(r.created_at).slice(0, 7)}/${r.id}.${EXT[mime] || 'bin'}`;
        await store.uploadMedia(path, f.bytes, mime);
        await store.mediaDone(r.id, path, f.bytes.byteLength, mime);
        stored++;
      } catch (e) { log('media_error', { id: r.id, err: String(e && e.message || e).slice(0, 160) }); await store.mediaFailed(r.id, false); }
    }
  } catch (e) { log('media_claim_error', { err: String(e && e.message || e).slice(0, 160) }); }
  return stored;
}
