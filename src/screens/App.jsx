import React, { useState, useEffect, lazy, Suspense } from "react";
import { getDailyReportHTML, printDoc, getRxHTML, getGlassesHTML, getExamSheetHTML } from "../modules/print/index.js";
import { C } from "../modules/theme/index.js";
import { useDB } from "../modules/data/index.js";
import { SEED } from "../modules/constants/seed.js";
import { getUsers, saveUsers } from "../modules/auth/staff-login.js";
import { sbGet } from "../modules/sync/wiring.js";
import { refreshPending } from "../modules/sync/engine.js";
import { localISO } from "../modules/constants/misc.js";
import { keepLink } from "../modules/secretary-app/model.js";
import { needsLink } from "../modules/appointments/link-patient.js";
import PatientMatch from "../components/PatientMatch.jsx";
import LoginScreen from "../components/forms/LoginScreen.jsx";
import TopBar from "../components/TopBar.jsx";
import BrandMark from "../components/BrandMark.jsx";
import BottomNav from "../components/BottomNav.jsx";
import FollowUpCentre from "../components/FollowUpCentre.jsx";
import GlobalSearch from "../components/GlobalSearch.jsx";
import { Toast } from "../components/common.jsx";
import LazyFallback from "../components/LazyFallback.jsx";
import { t, useLang, dirOf } from "../modules/i18n/index.js";
import Dashboard from "./Dashboard.jsx";
import PatientsContainer from "./PatientsContainer.jsx";
import Appointments from "./Appointments.jsx";
import WaitingRoom from "./WaitingRoom.jsx";
import Prescriptions from "./Prescriptions.jsx";
import { retryImport } from '../app/chunk-recovery.js';
import { useWaUnread } from '../modules/whatsapp/useWaUnread.js';
import { useWaWaiting } from '../modules/whatsapp/useWaWaiting.js';
import WaWaitingBanner from '../components/WaWaitingBanner.jsx';
import LogoutConfirm from '../components/LogoutConfirm.jsx';
import { useTabHistory } from '../hooks/use-back.js';
import { visibleInterval } from '../app/visible-interval.js';
import { NAV, rxGuideTabAllowed } from '../components/bottomnav-model.js';

// Tabs the shell can show. The last tab survives a reload (pull-to-refresh, a new build) for this browser tab only.
const TAB_IDS = [...NAV.map(n => n.id), 'settings', 'rxguide'];
const ADMIN_TABS = NAV.filter(n => n.adminOnly).map(n => n.id);
const TAB_STORE = 'iapp_tab';
const storedTab = () => {
  try {
    const v = sessionStorage.getItem(TAB_STORE);
    return TAB_IDS.includes(v) ? v : 'dashboard';
  } catch { return 'dashboard'; }
};
const Radiology = lazy(() => retryImport(() => import("./Radiology.jsx")));
const WhatsAppInbox = lazy(() => retryImport(() => import("./WhatsAppInbox.jsx")));
const ImagingCenter = lazy(() => retryImport(() => import("./ImagingCenter.jsx")));
const Accounting = lazy(() => retryImport(() => import("./Accounting.jsx")));
const Settings = lazy(() => retryImport(() => import("./Settings.jsx")));
const RxGuide = lazy(() => retryImport(() => import("./RxGuide.jsx")));

// Doctor-app shell. Exact port of the legacy runtime's App()
// (public/legacy/app-runtime.js) -- same state, same effects, same screens
// object, same render tree. Final batch: every screen below is the real
// React component directly (no more useNewScreen(...) gate -- there is no
// legacy fallback left to gate against), including the Patients tab, now
// wired to PatientsContainer (src/screens/PatientsContainer.jsx), which owns
// the search state and onOpenFile callback PatientFile needs.
export default function App() {
  const lang = useLang();

  const [session, setSession] = useState(() => {
    try {
      const p = localStorage.getItem("iapp_session");
      if (p) return JSON.parse(p);
    } catch { /* storage unavailable (private mode / quota): non-fatal */ }
    try {
      return JSON.parse(sessionStorage.getItem("iapp_session"));
    } catch {
      return null;
    }
  });
  const [users, setUsersState] = useState(() => getUsers());
  const setUsers = list => {
    saveUsers(list);
    setUsersState(list);
  };
  const [tab, setTab] = useState(storedTab);
  useEffect(() => {
    try { sessionStorage.setItem(TAB_STORE, tab); } catch { /* storage unavailable (private mode / quota): non-fatal */ }
  }, [tab]);
  // Android/browser back returns to the previous tab instead of leaving the app.
  const roleRef = React.useRef(session && session.role);
  roleRef.current = session && session.role;
  useTabHistory(tab, setTab, id => TAB_IDS.includes(id) && (roleRef.current === 'admin' || !ADMIN_TABS.includes(id)) && (id !== 'rxguide' || rxGuideTabAllowed(roleRef.current)));
  const [askLogout, setAskLogout] = useState(false);
  useWaUnread(!!session && session.role === "admin"); // WhatsApp unread count in the browser tab title (admin only)
  const waWaiting = useWaWaiting(!!session && session.role === "admin");
  const [patOpenId, setPatOpenId] = useState(null);
  const [patNewName, setPatNewName] = useState("");
  const [showAlerts, setShowAlerts] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [alertsShown, setAlertsShown] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [toast, setToast] = useState(null);
  const showToast = msg => {
    setToast(msg);
  };
  useEffect(() => {
    const openSettings = () => setTab("settings");
    window.addEventListener("iapp-open-settings", openSettings);
    return () => window.removeEventListener("iapp-open-settings", openSettings);
  }, []);
  // Ctrl/⌘+K opens the global search from anywhere (desktop / tablet keyboards).
  useEffect(() => {
    const onKey = e => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && String(e.key).toLowerCase() === 'k') {
        e.preventDefault();
        setShowSearch(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const [patients, setRawP, pR] = useDB("iapp_patients", SEED.patients);
  const [appointments, setRawA, aR, refreshAppointments] = useDB("iapp_appointments", SEED.appointments);
  const [prescriptions, setRawRx, rR] = useDB("iapp_prescriptions", SEED.prescriptions);
  const [exams, setRawE, eR] = useDB("iapp_exams", SEED.exams);
  const [visits, setRawV, vR] = useDB("iapp_visits", SEED.visits);
  const [doctors, setRawD, dR] = useDB("iapp_doctors", SEED.doctors);
  const [prices, setRawPr, prR] = useDB("iapp_prices", SEED.prices);
  const [customTests, setRawCT, ctR] = useDB("iapp_custom_tests", SEED.customTests);
  const [clinic, setRawCl, clR] = useDB("iapp_clinic", SEED.clinic);
  const [expenses, setRawEx, exR] = useDB("iapp_expenses", SEED.expenses);
  const [recurringExpenses, setRawRE, reR] = useDB("iapp_recurring_expenses", SEED.recurringExpenses);
  useEffect(() => {
    if (!session) return;
    refreshAppointments();
    return visibleInterval(refreshAppointments, 5000); // paused while the tab is hidden; refreshes at once on return
  }, [session, refreshAppointments]);
  const withSync = fn => async v => {
    setSyncing(true);
    const ok = await fn(v);
    setTimeout(() => setSyncing(false), 1200);
    // لا نعرض Toast البرتقالي عند فشل المزامنة؛ حالة المزامنة نفسها تظهر في شريط الحالة.
    // وبذلك لا تُفهم كل مشكلة مزامنة على أنها "Offline".
    if (ok === false) {
      refreshPending();
    } else {
      showToast(t("g3.app.savedSynced"));
    }
    return ok; // callers (exam/visit/prescription save state) need the real result
  };
  const setPatients = withSync(setRawP);
  const setAppointments = withSync(setRawA);
  const updateSharedAppointment = async apt => {
    const remote = await sbGet("iapp_appointments");
    const base = Array.isArray(remote) ? remote : appointments;
    const next = base.some(a => a.id === apt.id) ? base.map(a => a.id === apt.id ? keepLink(a, apt) : a) : [...base, apt];
    await setAppointments(next);
  };
  const [matching, setMatching] = useState(null); // a portal booking being matched to a file before it enters the queue
  const arriveOrUpdate = apt => (needsLink(apt, appointments.find(a => a.id === apt.id)) ? setMatching(apt) : updateSharedAppointment(apt));
  const setRx = withSync(setRawRx);
  const setExams = withSync(setRawE);
  const setVisits = withSync(setRawV);
  const setDoctors = withSync(setRawD);
  const setPrices = withSync(setRawPr);
  const setCustomTests = withSync(setRawCT);
  const setClinic = withSync(setRawCl);
  const setExpenses = withSync(setRawEx);
  const setRecurringExpenses = withSync(setRawRE);
  const primary = doctors.find(d => d.isPrimary) || doctors[0] || {
    name: "د. عبدالستار صقر",
    short: "د. عبدالستار",
    initial: "ع"
  };
  const doctorNames = doctors.map(d => d.short);
  const reset = () => {
    setRawP(SEED.patients);
    setRawA(SEED.appointments);
    setRawRx(SEED.prescriptions);
    setRawE(SEED.exams);
    setRawV(SEED.visits);
    setRawD(SEED.doctors);
    setRawPr(SEED.prices);
    setRawCT(SEED.customTests);
    setRawCl(SEED.clinic);
    // Financial data (expenses, recurring templates and all finance tables) is deliberately NOT reset here:
    // posted money is append-only and must never be wiped by a settings button.
  };
  useEffect(() => {
    if (!alertsShown && session) {
      setAlertsShown(true);
      // Show the follow-up centre at most once per day (closing it with x is no longer undone by the next app start).
      let seenToday = false;
      try {
        const d = new Date().toDateString();
        seenToday = localStorage.getItem("iapp_alerts_day") === d;
        if (!seenToday) localStorage.setItem("iapp_alerts_day", d);
      } catch { /* storage unavailable (private mode / quota): non-fatal */ }
      if (!seenToday) setTimeout(() => setShowAlerts(true), 800);
    }
  }, [session]);
  const handleLogin = (u, remember) => {
    const s = {
      id: u.id,
      username: u.username,
      name: u.name,
      role: u.role
    };
    if (remember) {
      try {
        localStorage.setItem("iapp_session", JSON.stringify(s));
      } catch { /* storage unavailable (private mode / quota): non-fatal */ }
    } else {
      try {
        sessionStorage.setItem("iapp_session", JSON.stringify(s));
      } catch { /* storage unavailable (private mode / quota): non-fatal */ }
    }
    setSession(s);
  };
  const handleLogout = () => {
    try {
      localStorage.removeItem("iapp_session");
    } catch { /* storage unavailable (private mode / quota): non-fatal */ }
    try {
      sessionStorage.removeItem("iapp_session");
    } catch { /* storage unavailable (private mode / quota): non-fatal */ }
    setAskLogout(false);
    setSession(null);
    setTab("dashboard");
    try {
      if (window.__iappUnifiedLogout) window.__iappUnifiedLogout();
    } catch { /* storage unavailable (private mode / quota): non-fatal */ }
  };
  if (!session) return <LoginScreen onLogin={handleLogin} />;
  const effectiveTab = (((tab === "accounting" || tab === "whatsapp") && session.role !== "admin") || (tab === "rxguide" && !rxGuideTabAllowed(session.role))) ? "dashboard" : tab;
  if (!pR || !aR || !rR || !eR || !vR || !dR || !prR || !ctR || !clR || !exR || !reR) {
    return (
      <div style={{ minHeight: "100vh", background: C.bg, display: "flex", alignItems: "center", justifyContent: "center", direction: dirOf(lang), fontFamily: "'Segoe UI','Tahoma',Arial,sans-serif" }}>
        <div style={{ textAlign: "center" }}>
          <BrandMark size={72} style={{ margin: '0 auto 16px' }} />
          <div style={{ color: C.accent, fontSize: 16, fontWeight: 700 }}>I App</div>
          <div style={{ color: C.muted, fontSize: 13, marginTop: 8 }}>{t("common.loading", lang)}</div>
        </div>
      </div>
    );
  }
  const screens = {
    dashboard: React.createElement(Dashboard, {
      patients, appointments, visits, primary, clinic,
      onDailyReport: () => {
        const html = getDailyReportHTML(localISO(), patients, visits, appointments, primary, clinic);
        printDoc(html);
      },
      onBlankForm: kind => printDoc(kind === "rx" ? getRxHTML({}, {}, "", clinic) : kind === "glasses" ? getGlassesHTML({}, {}, "", clinic) : getExamSheetHTML(clinic)),
      onPatientClick: (name, p) => {
        if (p && p.id) {
          setPatOpenId(p.id);
        } else {
          setPatNewName(name);
        }
        setTab("patients");
      }
    }),
    patients: React.createElement(PatientsContainer, {
      patients, setPatients,
      initOpenId: patOpenId,
      initNewName: patNewName,
      onInitDone: () => {
        setPatOpenId(null);
        setPatNewName("");
      },
      exams, setExams, prescriptions, setRx, visits, setVisits,
      doctorNames, primaryDoctor: primary, prices, clinic, session, customTests
    }),
    appointments: React.createElement(Appointments, {
      appointments, setAppointments, doctorNames, patients, session,
      onPatientClick: (name, p) => {
        if (p && p.id) {
          setPatOpenId(p.id);
        } else {
          setPatNewName(name);
        }
        setTab("patients");
      }
    }),
    waiting: React.createElement(WaitingRoom, {
      apts: appointments, today: localISO(), onUpdateApt: arriveOrUpdate, onCollect: () => {}, doctorNames,
      isAdmin: !!(session && session.role === 'admin')
    }),
    prescriptions: React.createElement(Prescriptions, {
      prescriptions, setRx, patients, doctorNames, primaryDoctor: primary, clinic, session
    }),
    radiology: React.createElement(Radiology, {
      patients, customTests, setCustomTests, setExams, primary, clinic
    }),
    whatsapp: session && session.role === 'admin' ? React.createElement(WhatsAppInbox, { session }) : null,
    imaging: React.createElement(ImagingCenter, {
      patients, primary, clinic
    }),
    accounting: React.createElement(Accounting, {
      visits, expenses, recurringExpenses, appointments, doctors, clinic, session
    }),
    rxguide: rxGuideTabAllowed(session.role) ? React.createElement(RxGuide, { clinic, session }) : null,
    settings: React.createElement(Settings, {
      patients, appointments, prescriptions, exams, visits, doctors, setDoctors,
      prices, setPrices, clinic, setClinic, onReset: reset, users, setUsers, session, onLogout: () => setAskLogout(true)
    })
  };
  return (
    <div style={{ minHeight: "100vh", background: C.bg, display: "flex", justifyContent: "center", alignItems: "flex-start" }}>
      <div style={{ width: "100%", maxWidth: "none", minHeight: "100vh", background: C.bg, direction: dirOf(lang), fontFamily: "'Segoe UI','Tahoma',Arial,sans-serif", position: "relative", overflowX: "hidden" }}>
        <TopBar primary={primary} onSearch={() => setShowSearch(true)} syncing={syncing} session={session} onLogout={() => setAskLogout(true)} />
        {session.role === "admin" && effectiveTab !== "whatsapp" && <WaWaitingBanner summary={waWaiting} onOpen={() => setTab("whatsapp")} />}
        <div style={{ overflowY: "auto", maxHeight: "calc(100dvh - 128px)", animation: "slideUp 0.25s ease" }}>
          <Suspense fallback={<LazyFallback />}>{screens[effectiveTab]}</Suspense>
        </div>
        <BottomNav active={effectiveTab} setActive={setTab} role={session.role} />
        {showAlerts && (
          <FollowUpCentre
            visits={visits}
            patients={patients}
            onPatientClick={id => {
              setPatOpenId(id);
              setTab("patients");
            }}
            onClose={() => setShowAlerts(false)}
          />
        )}
        {showSearch && (
          <GlobalSearch
            patients={patients}
            prescriptions={prescriptions}
            appointments={appointments}
            onNavigate={(t, id) => {
              if (t === "patients" && id) {
                setPatOpenId(id);
              }
              setTab(t);
              setShowSearch(false);
            }}
            onClose={() => setShowSearch(false)}
          />
        )}
        {askLogout && <LogoutConfirm onOk={handleLogout} onNo={() => setAskLogout(false)} />}
        {matching && (
          <PatientMatch apt={matching} patients={patients} onClose={() => setMatching(null)}
            onEnterUnlinked={updateSharedAppointment} onLinked={async () => { showToast(t("pm.done", lang)); await refreshAppointments(); }} />
        )}
        {toast && <Toast msg={toast} onDone={() => setToast(null)} />}
      </div>
    </div>
  );
}
