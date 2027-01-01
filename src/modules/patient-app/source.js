// Direct booking link (?book&src=google) and where a portal booking came from. No personal data here.
export const BOOKING_SOURCES = ['web', 'google', 'youtube', 'social', 'qr'];
const KEY = 'iapp_booking_source';

export function readEntry(search) {
  const q = new URLSearchParams(search || '');
  const src = String(q.get('src') || '').toLowerCase();
  return { book: q.has('book'), source: BOOKING_SOURCES.includes(src) ? src : null };
}

export function rememberSource(source, storage) {
  try { if (source) (storage || sessionStorage).setItem(KEY, source); } catch { /* storage unavailable: non-fatal */ }
}

export function recallSource(storage) {
  try {
    const s = (storage || sessionStorage).getItem(KEY);
    return BOOKING_SOURCES.includes(s) ? s : null;
  } catch { return null; }
}

// The column may not exist (or not be granted) until docs/sql/booking-source.sql is applied.
export const isMissingSourceColumn = error => !!error && ['PGRST204', '42703', '42501'].includes(error.code)
  && (error.code === '42501' || /source/i.test(error.message || ''));

// A booking must never be lost because of tracking: retry once without the source.
export async function insertBooking(sb, table, row, source) {
  const res = await sb.from(table).insert(source ? { ...row, source } : row);
  if (source && isMissingSourceColumn(res.error)) return sb.from(table).insert(row);
  return res;
}
