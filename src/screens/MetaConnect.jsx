// Connect Facebook Page: Meta login -> choose the Page -> subscribe it to webhooks. Admin only. The user token lives in memory only.
import React, { useEffect, useRef, useState } from 'react';
import { C } from '../modules/theme/index.js';
import { t, useLang } from '../modules/i18n/index.js';
import { logError } from '../services/logger.js';
import * as svc from '../modules/meta-connect/service.js';

const box = { background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 12, display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12, color: C.text, lineHeight: 1.7 };
const button = color => ({ background: color, color: C.bg, border: 'none', borderRadius: 8, padding: '9px 12px', fontSize: 13, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' });

export default function MetaConnect() {
  const lang = useLang();
  const [fb, setFb] = useState(null);
  const [pages, setPages] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const token = useRef('');

  useEffect(() => { svc.loadSdk().then(f => setFb(() => f)).catch(e => { logError('meta.sdk', e); setErr(t('mc.sdkBlocked', lang)); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const run = async fn => {
    setBusy(true); setErr('');
    try { await fn(); }
    catch (e) { logError('meta.connect', e); setErr(e.message === 'LOGIN_CANCELLED' ? t('mc.cancelled', lang) : t('mc.fail', lang) + ' ' + e.message); }
    finally { setBusy(false); }
  };
  const connect = () => { setPages(null); setDone(null); const p = svc.login(fb); run(async () => { token.current = await p; setPages((await svc.listPages(token.current)).pages); }); };
  const pick = id => run(async () => { setDone(await svc.subscribePage(token.current, id)); });

  return (
    <div style={box}>
      <div style={{ fontWeight: 700, fontSize: 14 }}>{t('mc.title', lang)}</div>
      <div style={{ color: C.muted }}>{t('mc.intro', lang)}</div>
      <button type="button" disabled={!fb || busy} onClick={connect} style={{ ...button('#1877F2'), color: '#fff', opacity: !fb || busy ? 0.5 : 1 }}>{t('mc.login', lang)}</button>
      {busy && <div style={{ color: C.muted }}>{t('common.loading', lang)}</div>}
      {err && <div role="alert" style={{ color: C.danger, wordBreak: 'break-word' }}>{err}</div>}
      {pages && !pages.length && <div>{t('mc.noPages', lang)}</div>}
      {pages && pages.map(p => (
        <div key={p.id} style={{ border: '1px solid ' + C.border, borderRadius: 10, padding: 10 }}>
          <div style={{ fontWeight: 700 }}>{t('mc.page', lang)}: {p.name}</div>
          <div style={{ color: C.muted }}>ID: {p.id}</div>
          <div>{t('mc.instagram', lang)}: {p.instagram ? '@' + p.instagram.username : t('mc.noInstagram', lang)}</div>
          <button type="button" disabled={busy} onClick={() => pick(p.id)} style={{ ...button(C.accent), marginTop: 6 }}>{t('mc.subscribe', lang)}</button>
        </div>
      ))}
      {done && (
        <div role="status" style={{ color: C.teal, fontWeight: 700 }}>
          ✓ {t('mc.done', lang)} {done.page.name}
          <div style={{ color: C.muted, fontWeight: 400, direction: 'ltr', textAlign: 'left' }}>{done.subscribed_fields.join(', ')}</div>
          <div style={{ color: C.text, fontWeight: 400 }}>{t(done.token_saved ? 'mc.saved' : 'mc.notSaved', lang)}</div>
          <div style={{ color: C.text, fontWeight: 400 }}>{t('mc.next', lang)}</div>
        </div>
      )}
    </div>
  );
}
