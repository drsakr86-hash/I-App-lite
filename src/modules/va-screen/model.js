// Visual-acuity screen (public/va-chart.html) driven from the exam form. Pure logic: no React, DOM or Supabase.
// GLYPHS, heightMm and the message shapes MUST match public/va-chart.html (parity is asserted by tests/va-screen.test.js).
import { normalizeOphth } from '../patient-file/ophth.js';

// Biggest first. Same texts as the numeric VA_OPTIONS of the exam form, so a recorded value is always a listed one.
export const VA_LEVELS = Object.freeze(['0.1', '0.2', '0.3', '0.4', '0.5', '0.6', '0.7', '0.8', '0.9', '1.00']);
export const LOW_VISION_VALUES = Object.freeze(['CF', 'HM', 'PL', 'NPL']);
export const TESTS = Object.freeze(['ucva', 'ph', 'bcva']);
export const KINDS = Object.freeze(['E', 'C', 'L']);
export const LINE_LENGTH = 5;

const E = 'M0 0H5V1H1V2H5V3H1V4H5V5H0Z';
const RING_GAP = 'M4.9495 2A2.5 2.5 0 1 0 4.9495 3L3.9142 3A1.5 1.5 0 1 1 3.9142 2Z';
// 5 x 5 unit optotypes (stroke = 1 unit). E and C: index = quarter turns clockwise (0 right, 1 down, 2 left, 3 up). L: H O T V.
export const GLYPHS = Object.freeze({
  E: Object.freeze([E, E, E, E]),
  C: Object.freeze([RING_GAP, RING_GAP, RING_GAP, RING_GAP]),
  L: Object.freeze([
    'M0 0H1V2H4V0H5V5H4V3H1V5H0Z',
    'M0 2.5A2.5 2.5 0 1 0 5 2.5A2.5 2.5 0 1 0 0 2.5ZM1 2.5A1.5 1.5 0 1 0 4 2.5A1.5 1.5 0 1 0 1 2.5Z',
    'M0 0H5V1H3V5H2V1H0Z',
    'M0 0H1.1L2.5 3.7L3.9 0H5L3.05 5H1.95Z'
  ])
});
// Other tests the screen can show, in slideshow order, and the number each colour plate carries.
export const CARDS = Object.freeze(['chartE', 'chartC', 'chartL', 'duo', 'clock', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'contrast', 'worth', 'fix']);
export const PLATES = Object.freeze({ c1: '48', c2: '9', c3: '34', c4: '4', c5: '68', c6: '27' });
export const stepCard = (id, dir) => CARDS[(Math.max(0, CARDS.indexOf(id)) + dir + CARDS.length) % CARDS.length];
export const glyphTurn = (kind, i) => (kind === 'L' ? 0 : i * 90);

// An optotype subtends 5 arc minutes at decimal acuity 1.0, and 5/VA arc minutes at any other level.
export const heightMm = (distanceM, va) => 2 * distanceM * 1000 * Math.tan((2.5 / 60) * Math.PI / 180) / Number(va);

// Five random optotypes, never the same one twice in a row, and never starting with the previous first one.
export function randomLine(prev = null, rnd = Math.random) {
  const out = [];
  let last = prev && prev.length ? prev[0] : -1;
  while (out.length < LINE_LENGTH) {
    const x = Math.floor(rnd() * 4) % 4;
    const v = x === last ? (x + 1) % 4 : x;
    out.push(v);
    last = v;
  }
  return out;
}

// dir +1 = smaller letters (better vision), -1 = bigger. Stops at both ends.
export function stepVa(va, dir) {
  const i = VA_LEVELS.indexOf(va);
  return VA_LEVELS[Math.max(0, Math.min(VA_LEVELS.length - 1, (i < 0 ? 0 : i) + dir))];
}

// The six digits shown on the screen (Arabic-Indic digits accepted). '' when it is not a code.
export function cleanCode(raw) {
  const s = String(raw == null ? '' : raw).replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).replace(/\D/g, '');
  return s.length === 6 ? s : '';
}

// What the screen says it is showing is exactly what this panel asked for.
export const isConfirmed = (st, me, n) => !!st && st.from === me && st.n === n && st.shown > 0;

// eye: 'od' | 'os'. BCVA is the flat field of the exam; UCVA and pinhole live in exam.ophth.
const FLAT = { od: 'visualAcuityR', os: 'visualAcuityL' };
export function readVa(f, eye, test) {
  if (test === 'bcva') return (f && f[FLAT[eye]]) || '';
  return normalizeOphth(f && f.ophth).va[eye][test];
}
export function recordVa(f, eye, test, value) {
  if (!FLAT[eye] || !TESTS.includes(test)) return f;
  if (test === 'bcva') return { ...f, [FLAT[eye]]: value };
  const ophth = normalizeOphth(f.ophth);
  ophth.va[eye][test] = value;
  return { ...f, ophth };
}
