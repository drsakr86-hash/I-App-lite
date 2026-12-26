// Pure HTML-document builders for printing (daily report, patient file,
// prescriptions, glasses Rx, radiology request, accounting report).
// Extracted verbatim from the legacy runtime's _get*HTMLRaw functions —
// same markup, same styles, same Arabic strings, same pre-existing quirks
// (e.g. unused parameters/constants below are kept exactly as they were,
// not "cleaned up"). Callers apply safeTemplate() (see escape.js) before
// calling these, exactly as the legacy runtime did.

import { specialSummary, caseLabel, fieldLabel } from '../special-exam/model.js';
import { printDrawingsOf, isPrintableDataUrl } from '../atlas/print-drawings.js';
import { t, getLang, dirOf } from '../i18n/index.js';
import { tv } from '../i18n/tv.js';
import { letterhead, LETTERHEAD_CSS } from './letterhead.js';
import { nearRefraction } from './near.js';

const same = x => x;
const FONT = "font-family:'Segoe UI',Tahoma,Arial,sans-serif;color:#17263a;font-size:12px;line-height:1.6";
const BASE_CSS = `*{margin:0;padding:0;box-sizing:border-box}body{${FONT}}
h3{font-size:13px;color:#0d6e78;border-bottom:1px solid #cfe0e3;padding-bottom:1mm;margin:4mm 0 2mm;break-after:avoid}
table.d{width:100%;border-collapse:collapse;margin-bottom:3mm}.d th,.d td{border:1px solid #c3ced6;padding:1.6mm 2.5mm;text-align:start;font-size:11px}.d th{background:#eef5f6}.d tr{break-inside:avoid}
.stats{display:grid;gap:3mm;margin-bottom:3mm}.stat{border:1px solid #c3ced6;border-radius:2mm;text-align:center;padding:2mm}.stat-val{font-size:20px;font-weight:800;color:#0d6e78}.stat-lbl{font-size:11px}`;
const page = (lang, dir, title, css, inner) => `<!DOCTYPE html><html dir="${dir}" lang="${lang}"><head><meta charset="UTF-8"><title>${title}</title><style>${BASE_CSS}${css}${LETTERHEAD_CSS}</style></head><body>${inner}</body></html>`;

// Notes of auto-created recurring expenses end with a stored Arabic suffix; show it in the current language.
const expenseNote = n => {
  if (!n) return n;
  const noteAr = t('g4.acc.recurringNote', 'ar');
  return tv(String(n).split(noteAr).join(tv(noteAr)));
};

// Per-call language context: the templates render in the CURRENT language (Arabic in node tests).
const ctx = () => {
  const lang = getLang();
  return { lang, dir: dirOf(lang), loc: lang === 'en' ? 'en-GB' : 'ar-EG', tr: (k, v) => t(k, lang, v) };
};

export function getDailyReportHTMLRaw(date, patients, visits, appointments, primary, clinic) {
  const { lang, dir, loc, tr } = ctx();
  const egp = tr("g7.print.egp");
  const cl = clinic || {};
  const dayVisits = visits.filter(v => v.date === date);
  const dayApts = appointments;
  const totalRev = dayVisits.reduce((s, v) => s + (v.paid ? Number(v.cost || 0) : 0), 0);
  const unpaid = dayVisits.filter(v => !v.paid).length;
  const dateAr = new Date(date).toLocaleDateString(loc, {
    weekday: "long",
    year: "numeric",
    month: "long",
    day: "numeric"
  });
  const body = `  <div class="stats" style="grid-template-columns:repeat(4,1fr)">
    <div class="stat"><div class="stat-val">${dayVisits.length}</div><div class="stat-lbl">${tr("g7.print.totalVisits")}</div></div>
    <div class="stat"><div class="stat-val" style="color:#00aa66;">${totalRev.toLocaleString()}</div><div class="stat-lbl">${tr("g7.print.revenueEgp")}</div></div>
    <div class="stat"><div class="stat-val" style="color:#cc3300;">${unpaid}</div><div class="stat-lbl">${tr("g7.print.unpaid")}</div></div>
    <div class="stat"><div class="stat-val">${dayApts.length}</div><div class="stat-lbl">${tr("g7.print.appointments")}</div></div>
  </div>
  ${dayVisits.length > 0 ? `<h3>${tr("g7.print.visitLog")}</h3>
  <table class="d"><tr><th>#</th><th>${tr("g7.print.thPatient")}</th><th>${tr("g7.print.thType")}</th><th>${tr("g7.print.thDoctor")}</th><th>${tr("g7.print.thCost")}</th><th>${tr("g7.print.thPayment")}</th></tr>
  ${dayVisits.map((v, i) => {
    const p = patients.find(p => p.id === v.patientId);
    return `<tr><td>${i + 1}</td><td>${p && p.name || "-"}</td><td>${tv(v.type)}</td><td>${tv(v.doctor)}</td><td>${Number(v.cost || 0).toLocaleString()} ${egp}</td><td style="font-weight:700;color:${v.paid ? "#00804f" : "#cc3300"}">${v.paid ? tr("g7.print.paidMark") : tr("g7.print.notPaidMark")}</td></tr>`;
  }).join("")}</table>` : "<p style='color:#aaa;font-size:11px;margin-bottom:14px;'>" + tr("g7.print.noVisits") + "</p>"}
`;
  return page(lang, dir, tr("g7.print.dailyTitle"), '', letterhead({ clinic: cl, lang, title: tr("g7.print.dailyTitle"), note: dateAr, mini: true, esc: same, body }));
}

// The exam shown as "last exam" in the patient file (also used to prepare its drawings before printing).
export function lastExamOf(patientId, exams) {
  const byDateDesc = (x, y) => String(y.date || "").localeCompare(String(x.date || ""));
  const isRequest = e => e.status === "requested" || (Array.isArray(e.requestedTests) && e.requestedTests.length > 0);
  return (exams || []).filter(e => e.patientId === patientId && !isRequest(e)).sort(byDateDesc)[0];
}

// `drawingImages`: { [drawingId]: data URL } prepared by prepareDrawingImages (empty/absent = no drawings printed).
// `drawingTitles`: { [drawingId]: caption } (optional). The plate data is not imported here: it would put every atlas
// plate into the main bundle; the caller loads it lazily only when drawings are printed.
export function getPatientFileHTMLRaw(patient, visits, exams, prescriptions, primary, clinic, drawingImages, drawingTitles) {
  const { lang, dir, loc, tr } = ctx();
  const egp = tr("g7.print.egp");
  const p = patient || {};
  const docName = tv(primary && primary.name || tr("g7.print.defaultDoctor"));
  const cl = clinic || {};
  // Dates can be missing on legacy rows: never call string methods on undefined.
  const byDateDesc = (x, y) => String(y.date || "").localeCompare(String(x.date || ""));
  const pVisits = (visits || []).filter(v => v.patientId === p.id).sort(byDateDesc);
  const totalPaid = pVisits.reduce((s, v) => s + (v.paid ? Number(v.cost || 0) : 0), 0);
  // Investigation requests live in the same list as examinations; they are not clinical examinations.
  const isRequest = e => e.status === "requested" || (Array.isArray(e.requestedTests) && e.requestedTests.length > 0);
  const pExams = (exams || []).filter(e => e.patientId === p.id && !isRequest(e)).sort(byDateDesc);
  const lastExam = pExams[0];
  const lastExamSpecial = lastExam ? specialSummary(lastExam) : [];
  const plateName = id => (drawingTitles && typeof drawingTitles[id] === "string" ? drawingTitles[id] : "");
  // drawings the doctor approved and chose to print; role was already checked when the images were prepared
  const lastExamDrawings = lastExam && drawingImages ? printDrawingsOf(lastExam, "doctor").filter(d => isPrintableDataUrl(drawingImages[d.id])) : [];
  const pRx = (prescriptions || []).filter(r => r.patientId === p.id).sort(byDateDesc);
  const date = new Date().toLocaleDateString(loc, {
    year: "numeric",
    month: "long",
    day: "numeric"
  });
  const body = `  <div class="patient-card">
    <div class="info"><span>${tr("g7.print.name")}</span><b>${p.name}</b></div>
    <div class="info"><span>${tr("g7.print.age")}</span><b>${p.age ? tr("g7.print.yearsOld", { n: p.age }) : "—"}</b></div>
    <div class="info"><span>${tr("g7.print.gender")}</span><b>${tv(p.gender)}</b></div>
    <div class="info"><span>${tr("g7.print.phone")}</span><b dir="ltr">${p.phone || "—"}</b></div>
    <div class="info"><span>${tr("g7.print.bloodType")}</span><b>${p.bloodType || "—"}</b></div>
    <div class="info"><span>${tr("g7.print.diagnosis")}</span><b>${tv(p.condition) || "—"}</b></div>
    <div class="info"><span>${tr("g7.print.history")}</span><b>${tv(p.history) || "—"}</b></div>
    <div class="info"><span>${tr("g7.print.allergies")}</span><b>${tv(p.allergies) || "—"}</b></div>
    <div class="info"><span>${tr("g7.print.totalPaid")}</span><b>${totalPaid.toLocaleString()} ${egp}</b></div>
  </div>
  ${lastExam ? `<h3>${tr("g7.print.lastExam")} (${lastExam.date})${lastExam.doctor ? " · " + tv(lastExam.doctor) : ""}</h3>
  <table class="d"><tr><th>${tr("g7.print.thVA")}</th><th>${tr("g7.print.thIOP")}</th><th>${tr("g7.print.diagnosis")}</th></tr>
  <tr><td>${tr("g7.print.rightLbl")}: ${lastExam.visualAcuityR || "—"} · ${tr("g7.print.leftLbl")}: ${lastExam.visualAcuityL || "—"}</td><td>${tr("g7.print.rightLbl")}: ${lastExam.iopR || "—"} · ${tr("g7.print.leftLbl")}: ${lastExam.iopL || "—"}</td><td>${tv(lastExam.diagnosis) || "—"}</td></tr></table>` : ""}
  ${lastExamSpecial.map(sp => `<h3>${caseLabel(sp.id, lang)}</h3>
  <table class="d"><tr><th></th><th>OD</th><th>OS</th></tr>${sp.rows.map(r => `<tr><td>${fieldLabel(sp.id, r.k, lang)}</td>${r.eyes ? `<td>${r.od || "—"}</td><td>${r.os || "—"}</td>` : `<td colspan="2">${r.value}</td>`}</tr>`).join("")}</table>`).join("")}
  ${lastExamDrawings.length ? `<h3>${tr("atlas.print.title")}</h3>
  <div style="display:flex;flex-wrap:wrap;gap:10px;margin:6px 0">${lastExamDrawings.map(d => `<div style="width:260px;text-align:center;font-size:11px;page-break-inside:avoid"><img src="${drawingImages[d.id]}" alt="" style="width:100%;border:1px solid #ccc">${plateName(d.id)}${d.approvedByName ? " · " + d.approvedByName : ""}${d.approvedAt ? " · " + String(d.approvedAt).slice(0, 10) : ""}</div>`).join("")}</div>` : ""}
  ${pExams.length > 1 ? `<h3>${tr("g7.print.examLog")} (${pExams.length})</h3>
  <table class="d"><tr><th>${tr("g7.print.thDate")}</th><th>${tr("g7.print.thDoctor")}</th><th>${tr("g7.print.thVAShort")}</th><th>${tr("g7.print.thIOPShort")}</th><th>${tr("g7.print.diagnosis")}</th><th>${tr("g7.print.thPlan")}</th><th>${tr("g7.print.thFollowUp")}</th></tr>
  ${pExams.map(e => `<tr><td>${e.date || "—"}</td><td>${tv(e.doctor) || "—"}</td><td>${e.visualAcuityR || "—"} / ${e.visualAcuityL || "—"}</td><td>${e.iopR || "—"} / ${e.iopL || "—"}</td><td>${tv(e.diagnosis) || "—"}</td><td>${e.treatmentPlan || "—"}</td><td>${e.followUp || "—"}</td></tr>`).join("")}</table>` : ""}
  ${pRx.length > 0 ? `<h3>${tr("g7.print.rxList")} (${pRx.length})</h3>
  <table class="d"><tr><th>${tr("g7.print.thDate")}</th><th>${tr("g7.print.thDoctor")}</th><th>${tr("g7.print.thMeds")}</th></tr>
  ${pRx.map(r => `<tr><td>${r.date || "—"}</td><td>${tv(r.doctor) || "—"}</td><td>${typeof r.medicines === "string" ? tv(r.medicines) : (Array.isArray(r.medicines) ? r.medicines.map(m => tv((m && m.name) || m || "")).join(tr("g7.print.listSep")) : "") || tv(r.notes) || "—"}</td></tr>`).join("")}</table>` : ""}
  ${pVisits.length > 0 ? `<h3>${tr("g7.print.visitLog")} (${pVisits.length})</h3>
  <table class="d"><tr><th>${tr("g7.print.thDate")}</th><th>${tr("g7.print.thType")}</th><th>${tr("g7.print.thDoctor")}</th><th>${tr("g7.print.thResult")}</th><th>${tr("g7.print.thCost")}</th><th>${tr("g7.print.thPayment")}</th></tr>
  ${pVisits.map(v => `<tr><td>${v.date || "—"}</td><td>${tv(v.type) || "—"}</td><td>${tv(v.doctor) || "—"}</td><td>${tv(v.result) || "—"}</td><td>${Number(v.cost || 0).toLocaleString()} ${egp}</td><td>${v.paid ? "✓" : "✗"}</td></tr>`).join("")}</table>` : ""}
`;
  return page(lang, dir, tr("g7.print.fileTitle"), '.patient-card{display:grid;grid-template-columns:1fr 1fr 1fr;gap:2mm;margin-bottom:3mm}.info{font-size:10px;color:#66758a;text-align:center;border:1px solid #c3ced6;border-radius:2mm;padding:1.5mm}.info span,.info b{display:block}.info b{color:#17263a;font-size:12px}', letterhead({ clinic: cl, lang, title: tr("g7.print.fileTitle"), note: `${tr("g7.print.reportDated")} ${date}`, esc: same, body,
    patient: [[tr("g7.print.name"), p.name || "—"], p.patientCode && [tr("g7.print.fileNo"), p.patientCode], [tr("g7.print.thDoctor"), docName]] }));
}

// Signature name: the doctor who wrote the record; the clinic owner's full name otherwise.
const signerOf = (name, tr) => (!name || /عبد\s?الستار/.test(name) ? tr("g7.print.padDoctor") : tv(name));
const dayText = (value, loc) => {
  const d = value ? new Date(value) : null;
  return d && !isNaN(d) ? d.toLocaleDateString(loc, { day: "numeric", month: "numeric", year: "numeric" }) : "";
};
const patientLine = (p, rx, tr, loc) => [
  [tr("g7.print.name"), p.name || (rx && rx.patient) || (rx && rx.date ? "—" : "............................................")],
  [tr("g7.print.age"), p.age || "........"],
  p.patientCode && [tr("g7.print.fileNo"), p.patientCode],
  [tr("g7.print.thDate"), (rx && dayText(rx.date, loc)) || "..... / ..... / ........"]
];

// Also prints the blank form: pass an empty rx without a date.
export function getRxHTMLRaw(rx, patient, docName, clinic) {
  const { lang, dir, loc, tr } = ctx();
  const p = patient || {};
  const meds = (rx.medicines || "").split("\n").map(s => tv(s.trim())).filter(Boolean);
  const medRows = meds.map((line, i) => {
    const parts = line.split(/\s[-–—]\s?|[-–—](?=\s*[؀-ۿ\d])/);
    const name = (parts[0] || "").trim();
    const dose = parts.slice(1).join(" - ").trim();
    return `<div class="med"><div class="nm" dir="auto"><span class="i">${i + 1}.</span>${name}</div>${dose ? `<div class="ds" dir="auto">${dose}</div>` : ""}</div>`;
  }).join("");
  const body = `<div class="rx">℞</div><div class="meds">${medRows}</div>${rx.notes ? `<div class="notes">${tv(rx.notes)}</div>` : ""}`;
  const css = `.rx{font-family:Georgia,serif;font-size:34px;font-weight:700;color:#0d6e78;direction:ltr;text-align:left;line-height:1.1}
.meds{direction:ltr;text-align:left;padding:0 4mm}.med{padding:2.6mm 0;break-inside:avoid}.med .nm{font-size:16px;font-weight:700}.med .i{color:#66758a;margin-right:2mm}.med .ds{font-size:14.5px;color:#41566c;padding-left:6mm}
.notes{margin-top:4mm;font-size:14px;line-height:1.8;white-space:pre-line}`;
  return page(lang, dir, `${tr("g7.print.rxTitle")} — ${p.name || rx.patient || ""}`, css, letterhead({
    clinic: clinic || {}, lang, title: tr("g7.print.rxTitle"), patient: patientLine(p, rx, tr, loc), body, esc: same,
    signer: signerOf(rx.doctor || docName, tr), follow: dayText(rx.followUp, loc)
  }));
}

// Also prints the blank form: pass an empty rx without a date.
export function getGlassesHTMLRaw(rx, patient, docName, clinic) {
  const { lang, dir, loc, tr } = ctx();
  const p = patient || {};
  const cell = v => `<td class="td-val">${v || ""}</td>`;
  const near = nearRefraction(rx);
  const body = `<table class="gl">
    <tr><th rowspan="2" class="td-label"></th><th colspan="3">${tr("g7.print.glassesOD")}</th><th colspan="3">${tr("g7.print.glassesOS")}</th></tr>
    <tr><th>SPH.</th><th>CYL.</th><th>AX.</th><th>SPH.</th><th>CYL.</th><th>AX.</th></tr>
    <tr><td class="td-label">${tr("g7.print.distance")}</td>${["sphR", "cylR", "axisR", "sphL", "cylL", "axisL"].map(k => cell(rx[k])).join("")}</tr>
    <tr><td class="td-label">${tr("g7.print.reading")}</td>${["sphR", "cylR", "axisR", "sphL", "cylL", "axisL"].map(k => cell(near[k])).join("")}</tr>
  </table>
  <table class="gl"><tr><th>ADD</th><td class="td-val">${rx.add || ""}</td><th>I.P.D</th><td class="td-val">${rx.ipd || ""}</td></tr></table>
  ${rx.notes ? `<div class="notes">${tv(rx.notes)}</div>` : ""}`;
  const css = `.gl{width:100%;border-collapse:collapse;table-layout:fixed;direction:ltr;margin-top:5mm}.gl th,.gl td{border:1px solid #9aa9b6;text-align:center;padding:4mm 1mm;font-size:14px}.gl th,.gl .td-label{background:#eef5f6;font-weight:700}.gl .td-label{width:30mm;font-size:12.5px}.gl .td-val{font-size:16px;font-weight:700;height:15mm}.notes{margin-top:5mm;font-size:13.5px;white-space:pre-line}`;
  return page(lang, dir, tr("g7.print.glassesTitle"), css, letterhead({
    clinic: clinic || {}, lang, title: tr("g7.print.glassesTitle"), patient: patientLine(p, rx, tr, loc), body, esc: same,
    signer: signerOf(rx.doctor || docName, tr)
  }));
}

// Empty sheet to fill in by hand during the examination.
export function getExamSheetHTML(clinic) {
  const { lang, dir, loc, tr } = ctx();
  const box = (k, h) => `<h3>${tr(k)}</h3><div style="height:${h}mm"></div>`;
  const eyes = keys => `<table class="d" dir="ltr"><tr><th style="width:36mm"></th><th>OD</th><th>OS</th></tr>${keys.map(([k, h]) => `<tr><th style="height:${h}mm">${tr(k)}</th><td></td><td></td></tr>`).join("")}</table>`;
  const body = box("g7.print.exComplaint", 10) + box("g7.print.exHistory", 10)
    + eyes([["g7.print.exVision", 9], ["g7.print.exRefraction", 9], ["g7.print.exIop", 9], ["g7.print.exAnterior", 20], ["g7.print.exFundus", 24]])
    + box("g7.print.exDiagnosis", 9) + box("g7.print.exPlan", 10);
  return page(lang, dir, tr("g7.print.examSheet"), '', letterhead({
    clinic: clinic || {}, lang, title: tr("g7.print.examSheet"), patient: patientLine({}, null, tr, loc), body, signer: tr("g7.print.signature")
  }));
}

export function getRadiologyHTMLRaw(selected, patient, notes, primary, allTests, clinic) {
  const { lang, dir, loc, tr } = ctx();
  const cl = clinic || {};
  const EYE_EN = {
    OU: "OU",
    OD: "OD",
    OS: "OS"
  };
  const grouped = {};
  Object.keys(selected).forEach(id => {
    const t = allTests.find(x => x.id === id);
    if (!t) return;
    if (!grouped[t.cat]) grouped[t.cat] = [];
    grouped[t.cat].push({
      ...t,
      eye: selected[id]
    });
  });
  const p = patient || {};
  const totalCount = Object.keys(selected).length;
  const body = `  ${Object.entries(grouped).map(([cat, tests]) => `
  <div class="section">
    <div class="cat-title">${tv(cat)}</div>
    <div class="tests-grid">
      ${tests.map(t => `
      <div class="test-item">
        <div class="checkbox"><div class="check">✓</div></div>
        <div style="flex:1">
          <div class="test-name">${t.name}</div>
          ${lang === "ar" ? `<div class="test-ar">${t.name_ar}</div>` : ""}
        </div>
        <div class="eye-badge">${EYE_EN[t.eye] || t.eye || "OU"}</div>
      </div>`).join("")}
    </div>
  </div>`).join("")}
  ${notes ? `<div class="notes-box"><div class="notes-title">📝 ${tr("g7.print.radNotes")}</div><div style="font-size:12px;color:#333;line-height:1.7">${notes}</div></div>` : ""}
  <div class="total-badge">${tr("g7.print.totalOrdered", { n: totalCount })}</div>`;
  return page(lang, dir, tr("g7.print.radTitle"), '.section{margin-bottom:4mm}.cat-title{font-size:13px;font-weight:700;color:#0d6e78;margin-bottom:2mm;border-bottom:1px solid #cfe0e3}.tests-grid{display:grid;grid-template-columns:1fr 1fr;gap:3mm}.test-item{display:flex;align-items:center;gap:3mm;padding:2mm 3mm;border:1px solid #c3ced6;border-radius:2mm;break-inside:avoid}.check{font-weight:800}.test-name{font-size:13px;font-weight:700}.test-ar{font-size:10px;color:#66758a}.eye-badge{margin-inline-start:auto;font-weight:700;direction:ltr}.notes-box{border:1px solid #c3ced6;border-radius:2mm;padding:3mm;margin-top:4mm;white-space:pre-line}.notes-title{font-weight:700;color:#0d6e78}.total-badge{margin-top:3mm;font-weight:700}', letterhead({ clinic: cl, lang, title: tr("g7.print.radTitle"), esc: same, body, signer: signerOf(primary && primary.name, tr),
    patient: [...patientLine(p, { date: new Date().toISOString() }, tr, loc), p.phone && [tr("g7.print.phone"), p.phone]] }));
}

export function getAccountingReportHTMLRaw(fromDate, toDate, label, revenue, expenseList, clinic, primary) {
  const { lang, dir, loc, tr } = ctx();
  const egp = tr("g7.print.egp");
  const totalExp = expenseList.reduce((s, e) => s + Number(e.amount || 0), 0);
  const net = revenue - totalExp;
  const body = `  <div class="stats" style="grid-template-columns:repeat(3,1fr)">
    <div class="stat"><div class="stat-val" style="color:#00aa66;">${revenue.toLocaleString()}</div><div class="stat-lbl">${tr("g7.print.revenueEgp")}</div></div>
    <div class="stat"><div class="stat-val" style="color:#cc3300;">${totalExp.toLocaleString()}</div><div class="stat-lbl">${tr("g7.print.expensesEgp")}</div></div>
    <div class="stat"><div class="stat-val" style="color:${net >= 0 ? '#00aa66' : '#cc3300'};">${net.toLocaleString()}</div><div class="stat-lbl">${tr("g7.print.netEgp")}</div></div>
  </div>
  ${expenseList.length > 0 ? `<h3>${tr("g7.print.expenseLog")}</h3>
  <table class="d"><tr><th>#</th><th>${tr("g7.print.thDate")}</th><th>${tr("g7.print.thItem")}</th><th>${tr("g7.print.thAmount")}</th><th>${tr("g7.print.thNotes")}</th></tr>
  ${expenseList.map((e, i) => `<tr><td>${i + 1}</td><td>${e.date}</td><td>${tv(e.category)}</td><td>${Number(e.amount || 0).toLocaleString()} ${egp}</td><td>${expenseNote(e.notes) || "—"}</td></tr>`).join("")}
  </table>` : `<div style="color:#777;text-align:center;padding:20px;">${tr("g7.print.noExpenses")}</div>`}
  <div style="font-size:10px;color:#66758a">${tr("g7.print.accDraft")} · ${tr("g7.print.generated")}: ${new Date().toLocaleString(loc)}</div>`;
  return page(lang, dir, tr("g7.print.accTitle"), '', letterhead({ clinic: clinic || {}, lang, title: tr("g7.print.accTitle"), note: label, mini: true, esc: same, body }));
}
