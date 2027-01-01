// The blank examination sheet (one A4 page, mostly tick boxes), filled by hand and then read by the sheet-photo scan.
// SCAN_SYSTEM in supabase/functions/_shared/scribe.js describes this layout: change both together.
import { t } from '../i18n/index.js';
import { tv } from '../i18n/tv.js';
import { EXAM_COMPLAINTS, VA_OPTIONS, IOP_OPTIONS } from '../../components/forms/exam-form-model.js';
import { OTHER_COMPLAINT } from '../../components/forms/visit-form-model.js';

export const SHEET_DIAGNOSES = ['Cataract', 'Glaucoma', 'Glauc. suspect', 'Mild NPDR', 'Mod. NPDR', 'Severe NPDR', 'PDR', 'DME', 'Dry AMD', 'Wet AMD / CNV', 'RVO', 'Retinal detachment', 'Refractive error', 'Dry eye', 'Allergic conj.', 'Infective conj.'];
const HISTORY = ['DM', 'HTN', 'Cardiac', 'Asthma', 'Pregnancy', 'FH glaucoma', 'Prev. phaco', 'Prev. PPV', 'Prev. laser', 'Prev. injection', 'Trauma'];
const PLAN = ['Glasses', 'Lubricant', 'Antibiotic', 'Steroid', 'Anti-glaucoma', 'OCT', 'FFA', 'Fundus photo', 'Visual field', 'Pentacam', 'B-scan', 'Anti-VEGF', 'PRP', 'YAG', 'Phaco', 'PPV'];

export const EXAM_SHEET_CSS = `
.x{font-size:9px;color:#111;line-height:1.25;direction:ltr;text-align:left}
.x [dir=rtl]{text-align:right}
.lh-wm{display:none}.lh-head{padding-bottom:1.5mm;margin-bottom:1.5mm}.lh-head img.lh-logo{height:13mm}.lh-title{font-size:12px;margin-bottom:0}.lh-nm{font-size:15px}.lh-en .lh-nm{font-size:12.5px}.lh-tl{font-size:9.5px;line-height:1.35}
.lh-foot{font-size:9px;line-height:1.3;padding-top:1mm}.lh-br b,.lh-wa b{font-size:10px}.lh-br div div{white-space:normal}.lh-qr,.lh-qr svg{width:14mm}.lh-qr svg{height:14mm}
.x .name{display:flex;gap:4mm;align-items:center;border-bottom:1.5px dashed #555;padding:.3mm 0 1.2mm;font-size:10px}.x .name em{margin-inline-start:auto;font-size:8px;color:#a33}
.x .meta{display:flex;gap:6mm;align-items:center;padding:.8mm 0;font-size:10px}.x .how{margin-inline-start:auto;font-size:9px}
.x i{display:inline-block;width:2.9mm;height:2.9mm;border:1px solid #222;border-radius:.4mm;margin-inline-end:1mm;vertical-align:-.5mm}
.x .o{display:inline-block;margin-inline-end:2mm;white-space:nowrap;line-height:1.5}
.x .n{display:inline-block;min-width:5mm;text-align:center;font-size:9.5px;margin-right:.7mm;line-height:1.65}
.x .w{white-space:nowrap;line-height:1.5}
.x .s{border:1px solid #9fb3bd;border-radius:1.5mm;padding:.5mm 2mm;margin-bottom:.9mm}.x .st{display:block;color:#0d6e78;font-size:10px}.x .st small{font-weight:400;color:#666}.x .st.in{display:inline;margin-inline-end:3mm}
.x .fl{display:flex;flex-wrap:wrap;align-items:center}
.x .t{width:100%;border-collapse:collapse;table-layout:fixed;margin-bottom:.9mm}.x .t td,.x .t th{border:1px solid #9fb3bd;padding:.15mm 1.2mm;vertical-align:middle}
.x .t th{color:#0d6e78;font-size:9.5px;text-align:center}.x .t .h th{background:#e8f1f2;font-size:10px}.x .t .m{width:17mm}
.x .g{display:grid;grid-template-columns:repeat(4,1fr)}.x .g .o{margin-inline-end:1mm}
.x .line{line-height:1.7}.x .notes{height:9mm;margin-bottom:0}`;

const box = x => `<span class="o"><i></i>${x}</span>`;
const boxes = list => list.map(box).join('');
const numbers = list => list.map(x => `<span class="n">${x}</span>`).join('');
const dots = n => '.'.repeat(n);

export function examSheetBody(lang) {
  const tr = k => t(k, lang);
  const words = k => tr(k).split('|');
  const dir = lang === 'en' ? 'ltr' : 'rtl';
  const row = (label, html) => `<tr><td>${html}</td><th class="m">${label}</th><td>${html}</td></tr>`;
  const table = rows => `<table class="t"><colgroup><col><col class="m"><col></colgroup><tr class="h"><th>OD &nbsp;(${tr('sheet.right')})</th><th></th><th>OS &nbsp;(${tr('sheet.left')})</th></tr>${rows}</table>`;
  const section = (title, html) => `<div class="s"><b class="st">${title}</b>${html}</div>`;
  const va = numbers(VA_OPTIONS.map(v => (v === '1.00' ? '1.0' : v.replace(/^0/, ''))));
  const iop = numbers(IOP_OPTIONS) + '<span class="w">other ____</span>';
  return `<div class="x">
<div class="name" dir="${dir}"><span>${tr('sheet.name')}: ${dots(48)}</span><span>${tr('sheet.file')}: ${dots(10)}</span><span>${tr('sheet.phone')}: ${dots(19)}</span><em>✂ ${tr('sheet.cover')}</em></div>
<div class="meta" dir="${dir}"><span>${tr('sheet.date')}: ...... / ...... / ..........</span><span>${tr('sheet.age')}: ........</span><span>${boxes(words('sheet.sexes'))}</span><span class="how">${tr('sheet.how')}</span></div>
${section(tr('sheet.complaint'), `<div class="fl" dir="${dir}">${boxes(EXAM_COMPLAINTS.filter(c => c !== OTHER_COMPLAINT).map(c => (lang === 'en' ? tv(c) : c)))}<span class="w">${tr('sheet.other')}: ${dots(21)}</span></div><div class="fl" dir="${dir}"><span class="w">${tr('sheet.eye')}: </span>${boxes(words('sheet.eyes'))}<span class="w" style="margin-inline-start:8mm">${tr('sheet.duration')}: ...... </span>${boxes(words('sheet.units'))}</div>`)}
${section('History', `<div class="fl">${boxes(HISTORY)}<span class="w">Allergy / drugs: ${dots(42)}</span></div>`)}
${table(row('VA', va) + row('BCVA', va) + row('IOP', iop)
    + row('Refraction', '<span class="w">Sph ........ &nbsp; Cyl ........ &nbsp; Axis ........</span>')
    + row('Color', boxes(['Normal', 'Abnormal'])) + row('Cover test', boxes(['Normal', 'Positive'])) + row('Contrast', boxes(['Normal', 'Reduced'])))}
${table(row('Lids', boxes(['Normal', 'Blepharitis', 'Chalazion', 'Ptosis']))
    + row('Conj.', boxes(['Quiet', 'Congested', 'Pterygium', 'Discharge']))
    + row('Cornea', boxes(['Clear', 'SPK', 'Ulcer', 'Opacity', 'Edema']))
    + row('AC', boxes(['Deep &amp; quiet', 'Shallow', 'Cells/flare']))
    + row('Iris / pupil', boxes(['RRR', 'RAPD', 'NVI', 'Synechiae']))
    + row('Lens', boxes(['Clear', 'NS', 'Cortical', 'PSC', 'PCIOL', 'PCO', 'Aphakia'])))}
${table(row('Media', boxes(['Clear', 'Hazy', 'Vit. hge']))
    + row('Disc', boxes(['Normal', 'Pale', 'Swollen', 'NVD']))
    + row('C/D', numbers(['.2', '.3', '.4', '.5', '.6', '.7', '.8', '.9']))
    + row('Macula', boxes(['Normal', 'Edema', 'Drusen', 'ERM', 'Hole', 'CNV']))
    + row('Vessels', boxes(['Normal', 'MA / hges', 'Exudates', 'NVE', 'Venous beading']))
    + row('Periphery', boxes(['Flat', 'Lattice', 'Tear', 'RD', 'PRP scars'])))}
${section('Diagnosis <small>R = right · L = left</small>', `<div class="g">${SHEET_DIAGNOSES.map(d => `<span>${box('R')}${box('L')}${d}</span>`).join('')}</div><div class="line">Other: ${dots(106)}</div>`)}
${section('Plan', `<div class="fl">${boxes(PLAN)}</div><div class="line">Rx / details: ${dots(98)}</div>`)}
<div class="s fl" dir="${dir}"><b class="st in">${tr('sheet.followUp')}:</b>${boxes(words('sheet.followUps'))}</div>
<div class="s notes"><b class="st">Notes</b></div>
</div>`;
}
