// A photo / voice note / video / document inside an inbox bubble. Files live 7 days in a private bucket.
import React, { useEffect, useState } from 'react';
import { C } from '../modules/theme/index.js';
import { t } from '../modules/i18n/index.js';
import { mediaUrl } from '../modules/whatsapp/service.js';

export default function WaMedia({ media, lang }) {
  const [url, setUrl] = useState('');
  const [failed, setFailed] = useState(false);
  const path = media.status === 'stored' ? media.path : null;
  useEffect(() => {                       // keyed by path only: the 5 s poll must not reload a playing voice note
    let on = true; setUrl(''); setFailed(false);
    if (path) mediaUrl(path).then(u => { if (on) setUrl(u); }).catch(() => { if (on) setFailed(true); });
    return () => { on = false; };
  }, [path]);
  const note = key => <div style={{ fontSize: 11, color: C.muted, marginTop: 4 }}>{t(key, lang)}</div>;
  if (media.status === 'expired') return note('g9.wa.media.expired');
  if (media.status === 'failed' || failed) return note('g9.wa.media.failed');
  if (!url) return note('g9.wa.media.loading');
  const mime = String(media.mime || ''), box = { display: 'block', maxWidth: '100%', marginTop: 4, borderRadius: 8 };
  if (mime.startsWith('image/')) return <a href={url} target="_blank" rel="noreferrer"><img src={url} alt={t('g9.wa.media.image', lang)} style={{ ...box, maxHeight: 260 }} /></a>;
  if (mime.startsWith('audio/')) return <audio controls preload="metadata" src={url} style={{ ...box, width: 240 }} />;
  if (mime.startsWith('video/')) return <video controls preload="metadata" src={url} style={{ ...box, maxHeight: 260 }} />;
  return <a href={url} target="_blank" rel="noreferrer" style={{ ...box, color: C.accent, fontSize: 12 }}>{'📎 ' + (media.filename || t('g9.wa.media.open', lang))}</a>;
}
