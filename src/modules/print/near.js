// Reading-glasses values from the distance prescription and the near addition (same cylinder and axis).
const num = v => {
  const s = String(v == null ? '' : v).trim().replace(/[−–]/g, '-').replace(/^plano$/i, '0');
  return s === '' || isNaN(Number(s)) ? null : Number(s);
};
const power = n => (n > 0 ? '+' : '') + n.toFixed(2);

export function nearRefraction(rx) {
  const out = {};
  const add = num(rx && rx.add);
  if (!add) return out;
  for (const e of ['R', 'L']) {
    const sphText = String(rx['sph' + e] == null ? '' : rx['sph' + e]).trim();
    const cyl = String(rx['cyl' + e] == null ? '' : rx['cyl' + e]).trim();
    if (!sphText && !cyl) continue; // no distance data for this eye
    const sph = sphText ? num(sphText) : 0;
    if (sph === null) continue;
    Object.assign(out, { ['sph' + e]: power(sph + add), ['cyl' + e]: cyl, ['axis' + e]: rx['axis' + e] || '' });
  }
  return out;
}
