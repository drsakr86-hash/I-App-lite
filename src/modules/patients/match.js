// Finding the patient file(s) behind a phone number. Never matches by name, and never decides on its own:
// every result is shown to a person who confirms the identity.
import { cleanPhone } from './phone.js';

export function matchByPhone(patients, phone) {
  const q = cleanPhone(phone);
  if (q.length < 8) return [];
  return (patients || []).filter(p => p && cleanPhone(p.phone) === q);
}
