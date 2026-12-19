import React, { useEffect, useRef, useState } from 'react';
import { C } from '../../modules/theme/index.js';
import { t, useLang } from '../../modules/i18n/index.js';
import { inp } from '../../modules/ui/atoms.jsx';
import {
  VA_LEVELS, LOW_VISION_VALUES, TESTS, KINDS, GLYPHS, glyphTurn, randomLine, stepVa, cleanCode, isConfirmed, readVa, recordVa, CARDS, PLATES, stepCard
} from '../../modules/va-screen/model.js';
import { openVaLink } from '../../modules/va-screen/link.js';

const CODE_KEY = 'iapp_va_code';
const REPEAT_MS = 6000;
const LOST_MS = 15000;
const load = () => { try { return cleanCode(localStorage.getItem(CODE_KEY)); } catch { return ''; } };
const store = v => { try { localStorage.setItem(CODE_KEY, v); } catch { /* asked again next time */ } };

function Seg({ options, value, onPick, label, ariaLabel, color = C.accent }) {
  return (
    <div role="group" aria-label={ariaLabel} style={{ display: 'flex', gap: 4, flex: 1, minWidth: 0 }}>
      {options.map(o => (
        <button type="button" key={o} aria-pressed={value === o} onClick={() => onPick(o)} style={{ flex: 1, minHeight: 44, padding: '4px 6px', borderRadius: 9, font: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer', border: `1px solid ${value === o ? color : C.border}`, background: value === o ? color + '2a' : 'transparent', color: value === o ? color : C.muted }}>{label(o)}</button>
      ))}
    </div>
  );
}

// The shared Btn has no disabled state; recording must be impossible while the screen has not confirmed what it shows.
function Btn({ children, onClick, disabled, outline, full, color = C.accent }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} style={{ flex: full ? 1 : 'none', minHeight: 46, padding: '8px 14px', borderRadius: 10, border: `1px solid ${color}`, background: outline ? 'transparent' : color, color: outline ? color : '#fff', font: 'inherit', fontSize: 14, fontWeight: 800, cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.4 : 1 }}>{children}</button>
  );
}

// Remote control of the acuity screen. Writes only when the doctor taps "record", into the same form state as the manual fields.
export default function VaScreenPanel({ f, setF }) {
  const lang = useLang();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(load);
  const [typed, setTyped] = useState('');
  const active = open && !!code;
  return (
    <div style={{ border: `1px solid ${C.border}`, borderRadius: 12, background: C.card, marginBottom: 14 }}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(v => !v)} style={{ width: '100%', minHeight: 46, border: 'none', background: 'transparent', color: C.text, font: 'inherit', fontSize: 14, fontWeight: 800, cursor: 'pointer', display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 12px' }}>
        <span>{t('va.title', lang)}</span><span aria-hidden="true">{open ? '▴' : '▾'}</span>
      </button>
      {open && !code && (
        <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ color: C.muted, fontSize: 13, lineHeight: 1.8 }}>{t('va.pairHint', lang)}</div>
          <a href="./va-chart.html" target="_blank" rel="noopener" style={{ color: C.accent, fontSize: 13, fontWeight: 700 }}>{t('va.openScreen', lang)}</a>
          <div style={{ display: 'flex', gap: 8 }}>
            <input style={{ ...inp(), textAlign: 'center', letterSpacing: 4, fontSize: 18 }} dir="ltr" inputMode="numeric" maxLength={6} aria-label={t('va.code', lang)} placeholder={t('va.code', lang)} value={typed} onChange={e => setTyped(e.target.value)} />
            <Btn disabled={!cleanCode(typed)} onClick={() => { const c = cleanCode(typed); if (c) { store(c); setCode(c); setTyped(''); } }}>{t('va.pair', lang)}</Btn>
          </div>
        </div>
      )}
      {active && <Remote key={code} code={code} f={f} setF={setF} lang={lang} onUnpair={() => { store(''); setCode(''); }} />}
    </div>
  );
}

function Remote({ code, f, setF, lang, onUnpair }) {
  const [me] = useState(() => Math.random().toString(36).slice(2, 10));
  const [eye, setEye] = useState('od');
  const [test, setTest] = useState('ucva');
  const [req, setReq] = useState(() => ({ n: 1, va: '0.1', kind: 'E', line: randomLine(), count: 5 }));
  const [st, setSt] = useState(null);
  const [lost, setLost] = useState(false);
  const link = useRef(null);
  const seen = useRef(0);
  const reqRef = useRef(req);
  reqRef.current = req;
  const msg = (r, extra) => r.card ? { t: 'card', from: me, n: r.n, card: r.card, ...extra } : optotypes(r, extra);
  const optotypes = (r, extra) => ({ t: 'show', from: me, n: r.n, va: r.va, kind: r.kind, line: r.line, count: r.count, ...extra });

  useEffect(() => {
    const started = Date.now();
    const l = openVaLink(code, m => { seen.current = Date.now(); setLost(false); setSt(m); });
    link.current = l;
    // k = repeat of what is already requested: heals a reloaded screen and proves the connection, but never takes the screen from another device
    const id = setInterval(() => {
      l.send(msg(reqRef.current, { k: 1 }));
      if (Date.now() - (seen.current || started) > LOST_MS) { setLost(true); setSt(null); }
    }, REPEAT_MS);
    return () => { clearInterval(id); l.send({ t: 'blank', from: me }); l.close(); link.current = null; };
  }, [code]);
  useEffect(() => { if (link.current) link.current.send(msg(req)); }, [req]);

  const change = patch => setReq(r => ({ ...r, line: randomLine(r.line), card: null, ...patch, n: r.n + 1 }));
  const ok = isConfirmed(st, me, req.n);
  const shown = ok ? st.shown : req.count;
  const busy = !!st && st.from !== me && st.from !== '';
  const tooBig = !!st && st.from === me && st.n === req.n && st.shown === 0 && st.cal;
  const record = v => setF(x => recordVa(x, eye, test, v));
  const status = lost ? ['va.st.lost', C.danger] : !st ? ['va.st.wait', C.gold] : !st.cal ? ['va.st.setup', C.gold]
    : busy ? ['va.st.busy', C.gold] : tooBig ? ['va.st.tooBig', C.gold] : ok ? ['va.st.ok', C.success] : ['va.st.wait', C.gold];
  const eyeName = e => t(e === 'od' ? 'g2.exam.right' : 'g2.exam.left', lang);
  const testName = x => t('va.test.' + x, lang);
  const ends = VA_LEVELS.indexOf(req.va);

  const current = ok && st.card ? st.card : req.card === 'auto' ? CARDS[0] : req.card; // in a slideshow the screen says where it is
  return (
    <div style={{ padding: '0 12px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      <div role="status" data-va-status={ok ? 'ok' : 'no'} style={{ color: status[1], fontSize: 13, fontWeight: 700 }}>{t(status[0], lang, { d: st ? st.dist : '' })}</div>
      <Seg ariaLabel={t('va.mode', lang)} options={['va', 'cards']} value={req.card ? 'cards' : 'va'} label={m => t('va.mode.' + m, lang)} onPick={m => change({ card: m === 'cards' ? CARDS[0] : null })} />
      {req.card && <>
        <div data-va-card={current} style={{ background: C.bg, borderRadius: 10, padding: 12, textAlign: 'center', color: C.text }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{t('va.card.' + current, lang)}</div>
          <div style={{ color: C.muted, fontSize: 13, lineHeight: 1.8, marginTop: 4 }}>{PLATES[current] ? t('va.plate', lang, { n: PLATES[current] }) : t('va.tip.' + (current.startsWith('chart') ? 'chart' : current), lang)}</div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Btn full outline onClick={() => change({ card: stepCard(current, -1) })}>{t('va.prev', lang)}</Btn>
          <Btn full outline={req.card !== 'auto'} onClick={() => change({ card: req.card === 'auto' ? current : 'auto' })}>{t(req.card === 'auto' ? 'va.stop' : 'va.auto', lang)}</Btn>
          <Btn full outline onClick={() => change({ card: stepCard(current, 1) })}>{t('va.next', lang)}</Btn>
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {CARDS.map(c => <button type="button" key={c} aria-pressed={current === c} onClick={() => change({ card: c })} style={{ minHeight: 44, borderRadius: 9, font: 'inherit', fontSize: 13, fontWeight: 700, cursor: 'pointer', border: `1px solid ${current === c ? C.accent : C.border}`, background: current === c ? C.accent + '2a' : 'transparent', color: current === c ? C.accent : C.text }}>{t('va.card.' + c, lang)}</button>)}
        </div>
      </>}
      {!req.card && <>
      <Seg ariaLabel={t('va.eye', lang)} options={['od', 'os']} value={eye} color={C.teal} label={eyeName} onPick={e => { setEye(e); change({}); }} />
      <Seg ariaLabel={t('va.test', lang)} options={TESTS} value={test} label={testName} onPick={setTest} />
      <div style={{ background: '#fff', color: '#000', borderRadius: 10, padding: 12, textAlign: 'center' }}>
        <div dir="ltr" style={{ display: 'flex', justifyContent: 'center', gap: 16, minHeight: 34, opacity: ok ? 1 : 0.3 }}>
          {req.line.slice(0, shown).map((i, k) => (
            <svg key={k} width="34" height="34" viewBox="0 0 5 5" aria-hidden="true"><path d={GLYPHS[req.kind][i]} fillRule="evenodd" transform={`rotate(${glyphTurn(req.kind, i)} 2.5 2.5)`} /></svg>
          ))}
        </div>
        <div dir="ltr" data-va-level={req.va} style={{ fontSize: 26, fontWeight: 800, marginTop: 6 }}>{req.va}</div>
      </div>
      <div style={{ display: 'flex', gap: 8 }}>
        <Btn full outline disabled={ends === 0} onClick={() => change({ va: stepVa(req.va, -1) })}>{t('va.bigger', lang)}</Btn>
        <Btn full outline onClick={() => change({})}>{t('va.shuffle', lang)}</Btn>
        <Btn full outline disabled={ends === VA_LEVELS.length - 1} onClick={() => change({ va: stepVa(req.va, 1) })}>{t('va.smaller', lang)}</Btn>
      </div>
      {ok && !st.fine && <div style={{ color: C.gold, fontSize: 12, lineHeight: 1.7 }}>{t('va.coarse', lang)}</div>}
      <Btn full color={C.success} disabled={!ok} onClick={() => record(req.va)}>{t('va.record', lang, { v: req.va, test: testName(test), eye: eyeName(eye) })}</Btn>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ color: C.muted, fontSize: 12 }}>{t('va.low', lang)}</span>
        <Seg ariaLabel={t('va.low', lang)} options={LOW_VISION_VALUES} value={readVa(f, eye, test)} label={x => x} onPick={record} color={C.gold} />
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13, textAlign: 'center', color: C.text }}>
        <thead><tr><th />{TESTS.map(x => <th key={x} style={{ color: C.muted, fontWeight: 600, padding: 4 }}>{testName(x)}</th>)}</tr></thead>
        <tbody>{['od', 'os'].map(e => (
          <tr key={e} style={{ borderTop: `1px solid ${C.border}` }}>
            <th style={{ color: C.muted, fontWeight: 600, padding: 6 }}>{eyeName(e)}</th>
            {TESTS.map(x => <td key={x} dir="ltr" data-va-cell={e + '-' + x} style={{ fontWeight: 800 }}>{readVa(f, e, x) || '—'}</td>)}
          </tr>
        ))}</tbody>
      </table>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <Seg ariaLabel={t('va.kind', lang)} options={KINDS} value={req.kind} label={k => t('va.kind.' + k, lang)} onPick={k => change({ kind: k })} />
        <Seg ariaLabel={t('va.count', lang)} options={[5, 1]} value={req.count} label={k => t('va.count.' + k, lang)} onPick={k => change({ count: k })} />
      </div>
      </>}
      <button type="button" onClick={onUnpair} style={{ alignSelf: 'flex-start', minHeight: 36, border: 'none', background: 'transparent', color: C.muted, font: 'inherit', fontSize: 12, textDecoration: 'underline', cursor: 'pointer' }}>{t('va.unpair', lang, { c: code })}</button>
    </div>
  );
}
