// One A4 letterhead shared by every printed document: owner name and titles, logo, clinic branches,
// WhatsApp number with its QR code. Branch data can be edited from Settings (clinic.print).
import qrcode from 'qrcode-generator';
import { BRAND_LOGO } from '../../components/brand-logo.js';
import { t } from '../i18n/index.js';
import { escHTML } from './escape.js';

// Editable fields and the dictionary key that holds each default.
export const PRINT_FIELDS = Object.freeze({
  b1Addr: 'g7.print.branch1Addr', b1Hours: 'g7.print.branch1Hours', b1Phone: 'g7.print.branch1Phone',
  b2Addr: 'g7.print.branch2Addr', b2Hours: 'g7.print.branch2Hours', b2Phone: 'g7.print.branch2Phone',
  extraPhones: 'g7.print.extraPhones', whatsapp: 'g7.print.whatsapp'
});

// A value the user changed wins in both languages; untouched values are translated.
export function printInfo(clinic, lang) {
  const saved = (clinic && clinic.print) || {};
  return Object.fromEntries(Object.entries(PRINT_FIELDS).map(([field, key]) => {
    const value = String(saved[field] == null ? '' : saved[field]).trim();
    return [field, value && value !== t(key, 'ar') ? value : t(key, lang)];
  }));
}

export const waLink = number => {
  const digits = String(number || '').replace(/\D/g, '');
  return digits ? 'https://wa.me/' + (digits.startsWith('0') ? '2' + digits : digits) : '';
};

function qrSvg(text) {
  if (!text) return '';
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr.createSvgTag({ cellSize: 2, margin: 0, scalable: true });
}

export const logoOf = clinic => (clinic && /^data:image\//.test(clinic.logo || '') ? clinic.logo : BRAND_LOGO);

export const LETTERHEAD_CSS = `
@page{size:A4;margin:9mm 11mm 11mm;@bottom-center{content:counter(page) " / " counter(pages);font-size:9px;color:#7a8794}}
*{-webkit-print-color-adjust:exact;print-color-adjust:exact}
html,body{margin:0;padding:0;background:#fff}
.lh{width:100%;border-collapse:collapse;border:0;table-layout:fixed;margin:0}
.lh>thead{display:table-header-group}.lh>tfoot{display:table-footer-group}
.lh>thead>tr>td,.lh>tbody>tr>td,.lh>tfoot>tr>td{border:0;padding:0;background:none;vertical-align:top;font-size:inherit}
.lh-head{display:grid;grid-template-columns:1fr 30mm 1fr;align-items:center;gap:4mm;border-bottom:2px solid #0d6e78;padding-bottom:3mm;margin-bottom:3mm;line-height:1.6;color:#17263a}
.lh-head img.lh-logo{width:auto;height:25mm;max-width:30mm;object-fit:contain;justify-self:center;border:0;margin:0}
.lh-nm{font-size:18px;font-weight:700}.lh-tl{font-size:11.5px;color:#41566c}
.lh-en{direction:ltr;text-align:left}.lh-en .lh-nm{font-size:14.5px}
.lh-head.lh-mini{display:flex;justify-content:space-between;padding-bottom:2mm}
.lh-head.lh-mini img.lh-logo{height:13mm}
.lh-title{display:flex;justify-content:space-between;align-items:baseline;font-size:16px;font-weight:700;color:#0d6e78;margin-bottom:1.5mm}
.lh-title small{font-size:10.5px;color:#66758a;font-weight:400}
.lh-patient{display:flex;flex-wrap:wrap;gap:1mm 6mm;font-size:12px;border-bottom:1px solid #cfd8df;padding-bottom:2mm;margin-bottom:4mm}
.lh-patient>span:first-child{flex:1}
.lh-wm{position:fixed;left:50%;top:50%;height:100mm;transform:translate(-50%,-50%);opacity:.045;pointer-events:none;z-index:5}
.lh-foot{color:#17263a;font-size:11.5px;line-height:1.6;padding-top:3mm}
.lh-sign{display:flex;justify-content:space-between;align-items:flex-end;gap:6mm;margin-bottom:3mm}
.lh-follow{font-weight:700;font-size:12.5px}
.lh-sig{margin-inline-start:auto;min-width:58mm;border-top:1px solid #17263a;padding-top:1mm;text-align:center}
.lh-bar{border-top:2px solid #0d6e78;padding-top:2mm;display:flex;gap:4mm;align-items:center}
.lh-br{flex:1;display:grid;grid-template-columns:1fr 1fr;gap:5mm}
.lh-br b{color:#0d6e78;font-size:12.5px}
.lh-br>div+div{border-inline-start:1px solid #cfd8df;padding-inline-start:4mm}
.lh-br div div{white-space:pre-line}
.lh-wa{text-align:center;margin-top:1mm}.lh-wa b{color:#0d6e78;font-size:12.5px}
.lh-qr{width:19mm;text-align:center;font-size:9px;color:#41566c}.lh-qr svg{width:19mm;height:19mm;display:block}
.lh>tfoot .lh-foot{visibility:hidden}
@media print{.lh-fixed{position:fixed;left:0;right:0;bottom:0}}
@media screen{.lh-fixed{display:none}.lh>tfoot .lh-foot{visibility:visible}body{max-width:188mm;margin:0 auto;padding:8px}.lh-wm{display:none}}
`;

function headHTML(clinic, lang, esc, mini) {
  const logo = `<img class="lh-logo" src="${logoOf(clinic)}" alt="">`;
  const side = l => `<div class="${l === 'en' ? 'lh-en' : 'lh-ar'}" dir="${l === 'en' ? 'ltr' : 'rtl'}"><div class="lh-nm">${esc(t('g7.print.padDoctor', l))}</div>${mini ? '' : `<div class="lh-tl">${esc(t('g7.print.padLine2', l))}<br>${esc(t('g7.print.padLine1', l))}</div>`}</div>`;
  if (mini) return `<div class="lh-head lh-mini">${side(lang)}${logo}</div>`;
  // the page direction decides which side comes first
  const [a, b] = lang === 'en' ? ['en', 'ar'] : ['ar', 'en'];
  return `<div class="lh-head">${side(a)}${logo}${side(b)}</div>`;
}

function footHTML({ clinic, lang, esc, signer, follow }) {
  const info = printInfo(clinic, lang);
  // saved values arrive already escaped from safeTemplate callers (esc = identity); dictionary text is trusted
  const branch = n => `<div><b>${t(`g7.print.branch${n}Name`, lang)}</b><div>${esc(info[`b${n}Addr`])}</div><div>${esc(info[`b${n}Hours`])}</div><div><bdi dir="ltr">${esc(info[`b${n}Phone`])}</bdi></div></div>`;
  const link = waLink(info.whatsapp);
  const sign = signer === undefined && follow === undefined ? '' : `<div class="lh-sign">${follow === undefined ? '' : `<div class="lh-follow">${t('g7.print.followUp', lang)}: ${follow ? `<bdi>${follow}</bdi>` : '....... / ....... / ..........'}</div>`}${signer === undefined ? '' : `<div class="lh-sig">${signer}</div>`}</div>`;
  return `<div class="lh-foot" dir="${lang === 'en' ? 'ltr' : 'rtl'}">${sign}<div class="lh-bar"><div style="flex:1"><div class="lh-br">${branch(1)}${branch(2)}</div><div class="lh-wa">${link ? `<b>${t('g7.print.whatsappLabel', lang)}: <bdi dir="ltr">${esc(info.whatsapp)}</bdi></b> · ` : ''}${t('g7.print.enquiries', lang)}: <bdi dir="ltr">${esc(info.extraPhones)}</bdi></div></div>${link ? `<div class="lh-qr">${qrSvg(link)}${t('g7.print.whatsappLabel', lang)}</div>` : ''}</div></div>`;
}

// Wraps a document body in the letterhead. Header (with title and patient line) and footer repeat on every page.
//   esc:     pass `x => x` when the arguments were already escaped (safeTemplate); escHTML otherwise
//   signer:  signature line text (omit for no signature)   follow: follow-up date, '' for a dotted line
//   mini:    internal reports: small header, no addresses, no watermark
export function letterhead({ clinic, lang, title, note = '', patient = [], body, signer, follow, mini = false, esc = escHTML }) {
  const foot = mini ? '' : footHTML({ clinic, lang, esc, signer: signer === undefined ? undefined : esc(signer), follow: follow === undefined ? undefined : esc(follow) });
  const line = patient.filter(Boolean).map(([k, v]) => `<span>${k}: <b>${v}</b></span>`).join('');
  return `${mini ? '' : `<img class="lh-wm" src="${logoOf(clinic)}" alt="">`}<table class="lh"><thead><tr><td>${headHTML(clinic, lang, esc, mini)}<div class="lh-title"><span>${title}</span><small>${note}</small></div>${line ? `<div class="lh-patient">${line}</div>` : ''}</td></tr></thead><tbody><tr><td>${body}</td></tr></tbody>${foot ? `<tfoot><tr><td>${foot}</td></tr></tfoot>` : ''}</table>${foot ? `<div class="lh-fixed">${foot}</div>` : ''}`;
}
