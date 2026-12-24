import { can } from '../app/permissions.js';

// Pure data/logic for src/components/BottomNav.jsx -- exact copy of the
// legacy runtime's NAV array and its role-based filter (no JSX, so this can
// be unit-tested directly with node --test).
export const NAV = [
  { id: 'dashboard', labelKey: 'g3.nav.dashboard', label: 'الرئيسية', icon: 'grid' },
  { id: 'patients', labelKey: 'g3.nav.patients', label: 'المرضى', icon: '👥' },
  { id: 'waiting', labelKey: 'g3.nav.waiting', label: 'الانتظار', icon: '⏳' },
  { id: 'appointments', labelKey: 'g3.nav.appointments', label: 'المواعيد', icon: '📋' },
  { id: 'radiology', labelKey: 'g3.nav.radiology', label: 'Investigation Orders', icon: 'xray', inMore: true },
  { id: 'imaging', labelKey: 'g3.nav.imaging', label: 'مركز الصور', icon: '🖼️', inMore: true },
  { id: 'whatsapp', labelKey: 'g9.wa.title', label: 'واتساب', icon: '💬', inMore: true, adminOnly: true },
  { id: 'accounting', labelKey: 'g3.nav.accounting', label: 'المحاسبة', icon: '💰', adminOnly: true }
];

// Which NAV items a given role sees -- admin-only items are hidden from
// anyone else.
export function navItemsForRole(role) {
  return NAV.filter(item => !item.adminOnly || role === 'admin');
}

// "More" menu: items flagged inMore are not shown in the bottom bar itself
// but inside the sheet opened by the "More" button. Settings is a tab too
// (opened from the sheet), so the More button also lights up while it is open.
export const MORE_ID = 'more';
export const MORE_EXTRA_TABS = ['settings'];

export function primaryNavItems(role) {
  return navItemsForRole(role).filter(item => !item.inMore);
}

// Feature-flagged tabs (docs/ATLAS.md). They are only offered when the flag is on AND the role may read the resource,
// and they are NOT part of NAV, so with the flag off nothing about the navigation changes.
export const ATLAS_NAV = { id: 'atlas', labelKey: 'atlas.nav', label: 'أطلس التشريح', icon: '🔬', inMore: true };
export const atlasTabAllowed = (role, features = {}) => !!features.atlas && can(role, 'atlas', 'read');

// "Rx in a minute" reference guide: a More-menu tab for doctor and admin only (permission `rx_guide.read`).
export const RXGUIDE_NAV = { id: 'rxguide', labelKey: 'rxg.nav', label: 'دليل الروشتة', icon: '📖', inMore: true };
export const rxGuideTabAllowed = role => can(role, 'rx_guide', 'read');

export function moreNavItems(role, features = {}) {
  let items = navItemsForRole(role).filter(item => item.inMore);
  if (atlasTabAllowed(role, features)) items = [...items, ATLAS_NAV];
  return rxGuideTabAllowed(role) ? [...items, RXGUIDE_NAV] : items;
}

export function isMoreActive(active, role, features = {}) {
  return MORE_EXTRA_TABS.includes(active) || moreNavItems(role, features).some(item => item.id === active);
}
