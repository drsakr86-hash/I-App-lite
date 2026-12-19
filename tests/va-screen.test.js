import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../src/modules/va-screen/model.js';
import { VA_OPTIONS } from '../src/components/forms/exam-form-model.js';
import { blankOphth } from '../src/modules/patient-file/ophth.js';

const html = fs.readFileSync(new URL('../public/va-chart.html', import.meta.url), 'utf8');
const core = /\/\*core-start\*\/([\s\S]*?)\/\*core-end\*\//.exec(html)[1];
const S = new Function(core + ';return {VA_LEVELS,GLYPHS,heightMm,layout,validShow,validCard,CARDS,PLATES,plate,inks,AXIS};')();

test('va screen: the page and the app use the same levels, shapes and size formula', () => {
  assert.deepEqual(S.VA_LEVELS, [...M.VA_LEVELS]);
  assert.deepEqual(S.GLYPHS, JSON.parse(JSON.stringify(M.GLYPHS)));
  for (const d of [1, 3, 6]) for (const v of M.VA_LEVELS) assert.equal(S.heightMm(d, v), M.heightMm(d, v));
});
test('va screen: recorded values are always listed exam values', () => {
  for (const v of [...M.VA_LEVELS, ...M.LOW_VISION_VALUES]) assert.ok(VA_OPTIONS.includes(v), v);
});
test('va screen: physical size (5 arc minutes at 1.0; the 6 m reference letter is 8.73 mm)', () => {
  assert.ok(Math.abs(M.heightMm(6, '1.00') - 8.727) < 0.001);
  assert.ok(Math.abs(M.heightMm(6, '0.1') - 87.27) < 0.01);
  assert.ok(Math.abs(M.heightMm(3, '0.5') - M.heightMm(6, '1.00')) < 1e-9);
});
test('va screen: layout drops letters that do not fit and flags a screen that is too coarse', () => {
  const cfg = { dist: 6, ppm: 2 };
  assert.equal(S.layout({ va: '0.1', count: 5 }, cfg, 1920, 1080, 1).shown, 5);
  assert.equal(S.layout({ va: '0.1', count: 5 }, cfg, 1000, 1080, 1).shown, 3);
  assert.equal(S.layout({ va: '0.1', count: 1 }, cfg, 1920, 1080, 1).shown, 1);
  assert.equal(S.layout({ va: '0.1', count: 5 }, cfg, 1920, 150, 1).shown, 0);
  assert.equal(S.layout({ va: '1.00', count: 5 }, { dist: 3, ppm: 2 }, 1920, 1080, 1).fine, false);
  assert.equal(S.layout({ va: '1.00', count: 5 }, { dist: 3, ppm: 2 }, 1920, 1080, 2).fine, true);
});
test('va screen: malformed messages from the public channel are rejected', () => {
  const good = { t: 'show', from: 'a', n: 1, va: '0.5', kind: 'E', line: [0, 1, 2, 3, 0], count: 5 };
  assert.equal(S.validShow(good), true);
  for (const bad of [null, { ...good, va: '9' }, { ...good, kind: 'constructor' }, { ...good, line: [0, 1] }, { ...good, line: [0, 1, 2, 3, '<b>'] }, { ...good, count: 900 }]) assert.equal(S.validShow(bad), false);
});
test('va screen: random line has five valid optotypes, no repeats side by side, new first one', () => {
  let prev = null;
  for (let i = 0; i < 300; i++) {
    const l = M.randomLine(prev);
    assert.equal(l.length, 5);
    l.forEach((x, k) => { assert.ok([0, 1, 2, 3].includes(x)); if (k) assert.notEqual(x, l[k - 1]); });
    if (prev) assert.notEqual(l[0], prev[0]);
    prev = l;
  }
});
test('va screen: step, code and confirmation', () => {
  assert.equal(M.stepVa('0.1', -1), '0.1');
  assert.equal(M.stepVa('0.9', 1), '1.00');
  assert.equal(M.stepVa('1.00', 1), '1.00');
  assert.equal(M.cleanCode('١٢٣ ٤٥٦'), '123456');
  assert.equal(M.cleanCode('12345'), '');
  const st = { from: 'me', n: 4, shown: 5 };
  assert.equal(M.isConfirmed(st, 'me', 4), true);
  assert.equal(M.isConfirmed(st, 'me', 5), false);
  assert.equal(M.isConfirmed(st, 'other', 4), false);
  assert.equal(M.isConfirmed({ ...st, shown: 0 }, 'me', 4), false);
  assert.equal(M.isConfirmed(null, 'me', 4), false);
});
test('va screen: recording writes one field, keeps the rest and never mutates', () => {
  const ophth = blankOphth(); ophth.cd.od = '0.4';
  const f = { visualAcuityR: '', visualAcuityL: '0.2', ophth };
  const a = M.recordVa(f, 'od', 'bcva', '0.8');
  assert.equal(a.visualAcuityR, '0.8'); assert.equal(a.visualAcuityL, '0.2');
  const b = M.recordVa(a, 'os', 'ph', '0.6');
  assert.equal(b.ophth.va.os.ph, '0.6'); assert.equal(b.ophth.va.od.ph, ''); assert.equal(b.ophth.cd.od, '0.4');
  assert.equal(f.ophth.va.os.ph, '');
  assert.equal(M.readVa(b, 'os', 'ph'), '0.6');
  assert.equal(M.readVa({}, 'od', 'ucva'), '');
  assert.equal(M.recordVa(f, 'xx', 'ph', '1'), f);
});
test('va screen: nothing about the patient is sent', () => {
  const src = fs.readFileSync(new URL('../src/components/forms/VaScreenPanel.jsx', import.meta.url), 'utf8');
  assert.match(src, /r\.card \? \{ t: 'card', from: me, n: r\.n, card: r\.card, \.\.\.extra \} : optotypes/);
  const sent = /const optotypes = .*?\(\{(.*)\}\);/.exec(src)[1];
  assert.equal(sent.replace(/\s/g, ''), "t:'show',from:me,n:r.n,va:r.va,kind:r.kind,line:r.line,count:r.count,...extra");
});
test('va screen: other tests are the same list in the page and the app; unknown ones are refused', () => {
  assert.deepEqual(S.CARDS, [...M.CARDS]); assert.deepEqual(S.PLATES, { ...M.PLATES });
  assert.ok(S.validCard({ t: 'card', card: 'auto' })); assert.ok(S.validCard({ t: 'card', card: 'duo' }));
  assert.ok(!S.validCard({ t: 'card', card: 'x' })); assert.ok(!S.validCard(null));
  assert.equal(M.stepCard('fix', 1), 'chartE'); assert.equal(M.stepCard('chartE', -1), 'fix');
});
test('va screen: colour plates are full, and the number vanishes for the matching dichromat', () => {
  const sim = { d: [[0.29275, 0.70725, 0], [0.29275, 0.70725, 0], [-0.02234, 0.02234, 1]], p: [[0.11238, 0.88762, 0], [0.11238, 0.88762, 0], [0.00401, -0.00401, 1]] };
  const view = (m, c) => m.map(r => r[0] * c[0] + r[1] * c[1] + r[2] * c[2]);
  const gap = (a, b) => Math.max(...a.map((x, i) => Math.abs(x - b[i])));
  for (const [id, type] of [['c2', 'd'], ['c3', 'd'], ['c4', 'p'], ['c5', 'p'], ['c6', 'd']]) {
    const [g, n] = S.inks(id);
    assert.ok([...g, ...n].every(v => v * 1.45 <= 1 && v > 0), id + ' in gamut');
    assert.ok(gap(view(sim[type], g), view(sim[type], n)) < 0.001, id); assert.ok(gap(g, n) > 0.14, id);
  }
  const [g, n] = S.inks('c1');
  for (const k of ['d', 'p']) assert.ok(gap(view(sim[k], g), view(sim[k], n)) > 0.2, 'control plate');
  for (const id of Object.keys(S.PLATES)) { const d = S.plate(id); const on = d.filter(x => x.on).length; assert.ok(d.length > 500 && on > 70, id + ' ' + d.length + '/' + on); }
});
