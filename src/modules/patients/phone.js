// One phone rule for every booking screen (reception, quick arrival, doctor, patient portal).
import { normDigits } from '../search/text.js';
import { normPhone } from './list.js';

// Digits only, Arabic-Indic digits accepted, +20 / 0020 turned into the local leading 0.
export const cleanPhone = s => normPhone(normDigits(s));

// Egyptian mobile (01 + 9 digits), Egyptian landline with area code, or an international number typed with + / 00.
export function isValidPhone(s) {
  const raw = normDigits(s).trim();
  if (/[^\d\s+()\-]/.test(raw)) return false;
  const d = cleanPhone(raw);
  if (/^01/.test(d)) return /^01\d{9}$/.test(d);
  if (/^0[2-9]\d{7,8}$/.test(d)) return true;
  return /^(\+|00)/.test(raw) && d.length >= 10 && d.length <= 15;
}

// The phone is required unless the user explicitly says the patient has none.
export const phoneProblem = (phone, noPhone = false) => (noPhone && !String(phone || '').trim() ? null : isValidPhone(phone) ? null : 'qd.err.phoneRequired');
