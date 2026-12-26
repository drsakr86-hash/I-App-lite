// Printable HTML of one imaging study. EVERY stored value (patient name, report, notes, file name, file url) is escaped:
// the page is written into a same-origin window (document.write), so an unescaped "<" would run with the app's session.
import { escHTML } from './escape.js';
import { letterhead, LETTERHEAD_CSS } from './letterhead.js';
import { t } from '../i18n/index.js';

// Only http(s) (and the app's own relative/blob/data-image URLs) may appear in src/href; anything else (javascript:, ...) is dropped.
export function safeUrl(u) {
  const s = String(u == null ? '' : u).trim();
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || /^blob:/i.test(s) || /^data:image\/(png|jpe?g|gif|webp);base64,/i.test(s)) return s;
  return '';
}

// labels: { typeName, openFile, reportHeading } already translated (plain text); dir: 'rtl' | 'ltr'
export function buildStudyPrintHTML(view, labels, dir, clinic) {
  const v = view || {};
  const L = labels || {};
  const files = (v.files || []).map(f => {
    const src = safeUrl(f && f.src);
    if (!src) return '';
    if (f.resource_type !== 'raw') return `<img src="${escHTML(src)}"/>`;
    return `<p><a href="${escHTML(src)}">${escHTML(L.openFile || '')}: ${escHTML(f.name || 'file')}</a></p>`;
  }).join('');
  const lang = dir === 'ltr' ? 'en' : 'ar';
  const title = escHTML(L.typeName || '');
  const body = `${files}<h3>${escHTML(L.reportHeading || '')}</h3><pre>${escHTML(v.report || '')}</pre><p>${escHTML(v.notes || '')}</p>`;
  const patient = [[escHTML(t('g7.print.thPatient', lang)), escHTML(v.patient || '')], v.patientCode && [escHTML(t('g7.print.fileNo', lang)), escHTML(v.patientCode)], [escHTML(t('g7.print.thDate', lang)), escHTML(v.date || '')]];
  return `<!DOCTYPE html><html dir="${dir === 'ltr' ? 'ltr' : 'rtl'}"><head><meta charset="UTF-8"><title>${title}</title>`
    + `<style>body{font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#17263a;font-size:13px}img{max-width:100%;max-height:100mm}pre{white-space:pre-wrap;line-height:1.7;font-family:inherit}${LETTERHEAD_CSS}</style></head>`
    + `<body>${letterhead({ clinic: clinic || {}, lang, title, patient, body, signer: t('g7.print.signature', lang) })}</body></html>`;
}
