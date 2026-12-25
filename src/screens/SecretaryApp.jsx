import React, { useState, useEffect, useRef } from "react";
import {
  REQUEST_DOCTOR, STATS_VISIT_TYPES, mutateErrorMessage,
  addAptMutation, editAptMutation, acceptAptMutation, mergeApt, markRemindedIn, withoutAptId,
  buildAcceptedAppointment, requestAuditDetail, collectionVisitId, buildCollectionVisitRecord, upsertVisit,
  collectAudit, collectToast, deleteAuditDetail,
  countPendingFromPatient, countWaitingToday, countToday, countConfirmed, filterSecretaryApts,
  todayDoctorNames, collectedToday, unpaidTodayCount, clinicStats, typeStats, requestsTabLabel, waCardHref
} from "../modules/secretary-app/model.js";
import { Modal, Toast, ThemeToggle } from "../components/common.jsx";
import { LoginScreen, SecretaryAptForm, CollectModal } from "../components/forms/index.js";
import { RemindersModal } from "../components/modals/index.js";
import { C } from "../modules/theme/index.js";
import { inp } from "../modules/ui/atoms.jsx";
import { localISO, clinicLabel, BOOKING_TABLE, CLINICS_LIST } from "../modules/constants/index.js";
import { useSyncStatus } from "../modules/sync/engine.js";
import { sbGet, sbMutate } from "../modules/sync/wiring.js";
import { getSB } from "../modules/data-access/index.js";
import { logError } from "../services/logger.js";
import { trashPut, logAudit } from "../modules/sync/index.js";
import { newId } from "../modules/constants/misc.js";
import { loadCollectionState, submitCollection, collectionSnapshot, selectableAccounts, accountsForClinic, newFinId, fromMinor, FinanceError } from "../modules/finance/index.js";
import { waOpen, waReminderText } from "../modules/notifications/index.js";
import WaitingRoom from "./WaitingRoom.jsx";
import BrandMark from "../components/BrandMark.jsx";
import LineIcon from "../components/LineIcon.jsx";
import { t, useLang, dirOf } from "../modules/i18n/index.js";
import LogoutConfirm from "../components/LogoutConfirm.jsx";
import { useTabHistory } from "../hooks/use-back.js";
import { visibleInterval } from "../app/visible-interval.js";
import { tv } from "../modules/i18n/tv.js";
import WhatsAppInbox from "./WhatsAppInbox.jsx";
import { useWaUnread } from "../modules/whatsapp/useWaUnread.js";
import { useWaWaiting } from "../modules/whatsapp/useWaWaiting.js";
import WaWaitingBanner from "../components/WaWaitingBanner.jsx";
import QuickArrival from "../components/QuickArrival.jsx";
import PatientMatch from "../components/PatientMatch.jsx";
import { needsLink } from "../modules/appointments/link-patient.js";
import { fillPatientPhone } from "../modules/patients/arrival.js";
import { isEnabled } from "../modules/feature-flags/index.js";
import { waTabLabel } from "../modules/whatsapp/model.js";
import { askConfirm, notify } from '../modules/ui/dialogs.js';
import { friendlyError } from '../modules/errors/friendly.js';

const clinicName = c => tv(clinicLabel(c));

// The secretary app's own small filter button (the legacy component shadows the
// shared Btn with this one inside SecretaryApp).
function SecBtn({ children, onClick, color, active }) {
  return (
    <button
      onClick={onClick}
      style={{
        background: active ? `linear-gradient(135deg,${color || C.accent},${C.teal})` : color ? color + "22" : "transparent",
        border: "1px solid " + (active ? "transparent" : color || C.border),
        borderRadius: 8,
        padding: "6px 12px",
        color: active ? C.bg : color || C.muted,
        fontSize: 11,
        fontWeight: 600,
        cursor: "pointer",
        fontFamily: "inherit",
        whiteSpace: "nowrap"
      }}
    >{children}</button>
  );
}

const badge = (bg, color) => ({ background: bg, color, borderRadius: 6, padding: "1px 6px", fontSize: 9, fontWeight: 700 });

export default function SecretaryApp() {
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
  const [tab, setTab] = useState("apts");
  useTabHistory(tab, setTab, id => ["apts", "requests", "waiting", "stats", "whatsapp"].includes(id)); // back returns to the previous tab
  const [askLogout, setAskLogout] = useState(false);
  const [showReminders, setShowReminders] = useState(false);
  const [requests, setRequests] = useState([]);
  const waUnread = useWaUnread(!!session);
  const waWaiting = useWaWaiting(!!session);
  const [reqBusy, setReqBusy] = useState(null);
  const [apts, setAptsState] = useState([]);
  const [patients, setPatients] = useState([]);
  const [prices, setPrices] = useState([]);
  const [modal, setModal] = useState(null);
  const [collectApt, setCollectApt] = useState(null);
  // Accounting state for the collection modal (null = accounting not set up yet → the modal keeps its legacy behaviour).
  const [finState, setFinState] = useState(null);
  const collectPayId = useRef(null);
  const [balMap, setBalMap] = useState({});   // appointment id -> {paid, fee} in minor units, only for part payments
  const fmtMinor = n => fromMinor(n).replace(/\.00$/, '');
  useEffect(() => {
    if (!collectApt) { setFinState(null); collectPayId.current = null; return undefined; }
    let live = true;
    collectPayId.current = newFinId('pay');
    loadCollectionState([collectApt.id]).then(r => {
      if (!live) return;
      if (r.unavailable) { setToast(t("g8.collect.serverUnavailable", lang)); return; }
      if (!r.offline && selectableAccounts(r.state.accounts).length) setFinState(r.state);
    }).catch(() => {});
    return () => { live = false; };
  }, [collectApt]);
  const [filterDate, setFilterDate] = useState(localISO());
  const [filterClinic, setFilterClinic] = useState("");
  const [search, setSearch] = useState("");
  const [filterFromPatient, setFilterFromPatient] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const today = localISO();
  const secSt = useSyncStatus();
  const handledRequests = useRef(new Set());
  const loadRequests = async () => {
    try {
      const sb = getSB();
      if (!sb) return;
      const {
        data,
        error
      } = await sb.from(BOOKING_TABLE).select("*").eq("status", "pending").order("created_at", {
        ascending: true
      });
      if (error) {
        logError('booking.loadRequests', error);
        return;
      }
      // Requests whose status update failed after the appointment was created stay hidden
      // for this session, so a failed update cannot lead to a second appointment.
      if (Array.isArray(data)) setRequests(data.filter(x => !handledRequests.current.has(x.id)));
    } catch (e) {
      logError('booking.loadRequests', e);
    }
  };
  const loadData = async () => {
    const [a, p, pr] = await Promise.all([sbGet("iapp_appointments"), sbGet("iapp_patients"), sbGet("iapp_prices")]);
    const ld = k => {
      try {
        return JSON.parse(localStorage.getItem(k));
      } catch {
        return null;
      }
    };
    const A = a || ld("iapp_appointments"),
      P = p || ld("iapp_patients"),
      PR = pr || ld("iapp_prices");
    if (Array.isArray(A)) setAptsState(A);
    if (Array.isArray(P)) setPatients(P);
    if (Array.isArray(PR)) setPrices(PR);
    setLoading(false);
    loadRequests();
  };
  const acceptRequest = async r => {
    setReqBusy(r.id);
    const apt = buildAcceptedAppointment(r, newId(), REQUEST_DOCTOR);
    const ok = await mutateApts(list => acceptAptMutation(list, apt), list => list.some(a => a.id === apt.id), t("g5.sec.toastRequestConfirmed", lang));
    if (ok) {
      let statusError = null;
      try {
        const res = await getSB().from(BOOKING_TABLE).update({
          status: "accepted"
        }).eq("id", r.id);
        statusError = res && res.error ? res.error : null;
      } catch (e) {
        statusError = e;
      }
      if (statusError) {
        logError('booking.accept.status', statusError, { id: r.id });
        handledRequests.current.add(r.id);
        setToast(t("g5.sec.toastStatusFail", lang));
      }
      setRequests(list => list.filter(x => x.id !== r.id));
      logAudit("قبول طلب حجز", requestAuditDetail(r));
    }
    setReqBusy(null);
  };
  const rejectRequest = async r => {
    if (!await askConfirm(t("g5.sec.rejectConfirm", lang, { name: r.patient_name }))) return;
    setReqBusy(r.id);
    try {
      const res = await getSB().from(BOOKING_TABLE).update({
        status: "rejected"
      }).eq("id", r.id);
      if (res && res.error) throw res.error;
      setRequests(list => list.filter(x => x.id !== r.id));
      logAudit("رفض طلب حجز", requestAuditDetail(r));
    } catch (e) {
      logError('booking.reject', e, { id: r.id });
      setToast(t("g5.sec.toastRejectFail", lang));
    }
    setReqBusy(null);
  };
  // Realtime channel AND 5 s polling — both deliberate (the channel can drop
  // silently on mobile networks); keep them exactly as in the legacy runtime.
  useEffect(() => {
    if (!session) return;
    loadData();
    let channel = null;
    try {
      channel = getSB().channel("iapp_store_changes").on("postgres_changes", {
        event: "*",
        schema: "public",
        table: "iapp_store"
      }, payload => {
        const key = payload.new && payload.new.key || payload.old && payload.old.key;
        if (!key || key === "iapp_appointments" || key === "iapp_patients" || key === "iapp_prices" || key === "iapp_visits") loadData();
      }).subscribe();
    } catch (e) {
      channel = null;
    }
    const stopPoll = visibleInterval(loadData, 5000); // paused while hidden; refreshes at once on return
    return () => {
      stopPoll();
      if (channel) {
        try {
          getSB().removeChannel(channel);
        } catch { /* channel already closed: non-fatal */ }
      }
    };
  }, [session]);
  const mutateApts = async (fn, verify, okMsg) => {
    setSyncing(true);
    const res = await sbMutate("iapp_appointments", fn, verify);
    setSyncing(false);
    if (res.ok) {
      setAptsState(res.data);
      setToast(res.queued ? t("qd.savedLocal", lang) : okMsg || t("g5.sec.toastSaved", lang));
    } else notify(mutateErrorMessage(res.error));
    return res.ok;
  };
  const markReminded = a => mutateApts(list => markRemindedIn(list, a.id, localISO()), null, t("g5.sec.toastReminded", lang));
  const addApt = (f, okMsg) => mutateApts(list => addAptMutation(list, f), list => list.some(a => a.id === f.id), okMsg);
  const editApt = (f, initial) => mutateApts(list => editAptMutation(list, f, initial));
  const deleteApt = async id => {
    const rec = apts.find(x => x.id === id);
    await trashPut("iapp_appointments", rec, "موعد");
    logAudit("حذف موعد", deleteAuditDetail(rec, id));
    return mutateApts(list => withoutAptId(list, id), list => !list.some(x => x.id === id), t("g5.sec.toastDeleted", lang));
  };
  const updateApt = apt => mutateApts(list => mergeApt(list, apt));
  // A portal / WhatsApp booking with no file is matched to one before it enters the queue.
  const [matching, setMatching] = useState(null);
  const arriveOrUpdate = a => (needsLink(a, apts.find(x => x.id === a.id)) ? setMatching(a) : updateApt(a));
  // A phone given at booking time is added to a file that has none.
  const keepPhone = async f => {
    if (!f.patientId || !f.phone) return;
    const r = await fillPatientPhone({ patientId: f.patientId, phone: f.phone });
    if (r.list && r.state !== "failed") setPatients(r.list);
  };
  // Confirming a patient-requested appointment also closes its pending booking
  // request (matched by phone/date/time), so it stops showing in the requests list.
  const toggleConfirm = async a => {
    const next = !a.confirmed;
    await updateApt({ ...a, confirmed: next });
    if (next && a.fromPatient && a.phone) {
      try {
        await getSB().from(BOOKING_TABLE).update({ status: "accepted" })
          .eq("status", "pending").eq("phone", a.phone).eq("date", a.date).eq("time", a.time);
      } catch (e) { logError('booking.closeOnConfirm', e); }
    }
  };
  const pushVisitRecord = async (apt, cost, paid) => {
    const vid = collectionVisitId(apt);
    const rec = buildCollectionVisitRecord(apt, cost, paid, clinicLabel);
    await sbMutate("iapp_visits", visits => upsertVisit(visits, rec), list => list.some(v => v.id === vid));
  };
  // Best-effort mirror of the legacy numbers (visit.cost/paid) so the older screens keep agreeing with accounting.
  const mirrorLegacy = async (apt, cost, paid) => {
    await updateApt({ ...apt, cost, paid });
    await pushVisitRecord(apt, cost, paid);
  };
  const finishCollect = (apt, cost, paid) => {
    setCollectApt(null);
    const [auditAction, auditDetail] = collectAudit(apt, cost, paid);
    logAudit(auditAction, auditDetail);
    setToast(collectToast(cost, paid));
  };
  const handleSaveCollect = async (cost, paid) => {
    const apt = collectApt;
    await mirrorLegacy(apt, cost, paid);
    finishCollect(apt, cost, paid);
  };
  const handleSaveFinanceCollect = async ({ cost, collected, method, accountId }) => {
    const apt = collectApt;
    let r;
    try {
      r = await submitCollection(finState, { apt, cost, collected, method, accountId, paymentId: collectPayId.current }, { by: session.name || session.username, role: session.role });
    } catch (e) {
      notify(e instanceof FinanceError ? t("g8.err." + e.code, lang) : friendlyError(e, lang));
      return;
    }
    if (!r.ok) { notify(t("g8.collect.commitFailed", lang)); return; }
    await mirrorLegacy(apt, r.plan.mirror.cost, r.plan.mirror.paid);
    finishCollect(apt, r.plan.mirror.cost, r.plan.mirror.paid);
    // a part payment: say so (the legacy flag is only true when everything is paid)
    const snap = collectionSnapshot(r.plan.state, apt);
    if (!r.plan.mirror.paid && snap.paid > 0) {
      setToast(t("g5.sec.partialToast", lang, { paid: fmtMinor(snap.paid), cost: fmtMinor(snap.fee), rest: fmtMinor(snap.outstanding) }));
      setBalMap(m => ({ ...m, [apt.id]: { paid: snap.paid, fee: snap.fee } }));
    } else if (r.plan.mirror.paid) setBalMap(m => { const n = { ...m }; delete n[apt.id]; return n; });
  };
  const pendingFromPatient = countPendingFromPatient(apts);
  const waitingCount = countWaitingToday(apts, today);
  const filtered = filterSecretaryApts(apts, { filterDate, search, filterFromPatient, filterClinic });
  const unpaidIds = filtered.filter(a => a.cost && !a.paid).slice(0, 20).map(a => String(a.id)).join(',');
  useEffect(() => {
    if (!unpaidIds) return undefined;
    let live = true;
    loadCollectionState(unpaidIds.split(',')).then(r => {
      if (!live || r.offline) return;
      const m = {};
      for (const a of filtered) {
        if (!a.cost || a.paid) continue;
        const sn = collectionSnapshot(r.state, a);
        if (sn.charge && sn.paid > 0 && sn.outstanding > 0) m[a.id] = { paid: sn.paid, fee: sn.fee };
      }
      setBalMap(m);
    }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unpaidIds, collectApt]);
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
    setAskLogout(false);
    try {
      localStorage.removeItem("iapp_session");
    } catch { /* storage unavailable (private mode / quota): non-fatal */ }
    try {
      sessionStorage.removeItem("iapp_session");
    } catch { /* storage unavailable (private mode / quota): non-fatal */ }
    setSession(null);
    try {
      if (window.__iappUnifiedLogout) window.__iappUnifiedLogout();
    } catch { /* storage unavailable (private mode / quota): non-fatal */ }
  };
  if (!session) return <LoginScreen onLogin={handleLogin} />;

  const clinicActive = c => !filterClinic && c === "الكل" || filterClinic === c;

  return (
    <div style={{ height: "100%", background: C.bg, direction: dirOf(lang), display: "flex", flexDirection: "column" }}>
      {/* Header */}
      <div style={{ background: `linear-gradient(135deg,${C.surface},${C.surface2})`, borderBottom: "1px solid " + C.border, padding: "0 16px", display: "flex", alignItems: "center", justifyContent: "space-between", height: 60, flexShrink: 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <BrandMark size={36} />
          <div>
            <div style={{ color: C.text, fontWeight: 700, fontSize: 14 }}>
              {"I App "}<span style={{ color: C.muted, fontWeight: 400, fontSize: 11 }}>· {t("g5.sec.title", lang)}</span>
            </div>
            <div style={{ color: C.muted, fontSize: 9, display: "flex", alignItems: "center", gap: 3 }}>
              <span style={{ width: 5, height: 5, borderRadius: "50%", background: syncing ? C.gold : C.success, display: "inline-block" }} />
              {syncing || secSt.busy ? syncing && !secSt.offline ? t("g5.sec.syncing", lang) : secSt.label : session.name}
            </div>
          </div>
          {pendingFromPatient > 0 && <span style={{ background: C.gold, color: C.bg, borderRadius: "50%", width: 20, height: 20, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 800 }}>{pendingFromPatient}</span>}
          {waitingCount > 0 && <span style={{ background: C.accent + "22", color: C.accent, borderRadius: 8, padding: "2px 8px", fontSize: 10, fontWeight: 700 }}>{"⏳"}{waitingCount}</span>}
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {isEnabled("quick_desk") && <button onClick={() => setModal("arrive")} style={{ background: C.gold, border: "none", borderRadius: 10, padding: "8px 12px", color: C.bg, fontWeight: 800, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>{t("qd.btn", lang)}</button>}
          <button onClick={() => setModal("add")} style={{ background: `linear-gradient(135deg,${C.accent},${C.teal})`, border: "none", borderRadius: 10, padding: "8px 12px", color: C.bg, fontWeight: 700, fontSize: 12, cursor: "pointer", fontFamily: "inherit" }}>{t("g5.sec.new", lang)}</button>
          <ThemeToggle />
          <button onClick={loadData} title={t("g5.sec.refresh", lang)} aria-label={t("g5.sec.refresh", lang)} style={{ background: "transparent", border: "1px solid " + C.border, borderRadius: 10, padding: "8px 10px", color: C.muted, fontSize: 14, cursor: "pointer" }}>🔄</button>
          <button onClick={() => setAskLogout(true)} title={t("g5.sec.logout", lang)} aria-label={t("g5.sec.logout", lang)} style={{ background: "transparent", border: "1px solid " + C.border, borderRadius: 10, padding: "8px 10px", color: C.danger, fontSize: 14, cursor: "pointer" }}><LineIcon name="power" size={16} /></button>
        </div>
      </div>

      {tab !== "whatsapp" && <WaWaitingBanner summary={waWaiting} onOpen={() => setTab("whatsapp")} />}
      {/* Tab bar */}
      <div style={{ background: C.surface, borderBottom: "1px solid " + C.border, display: "flex", flexShrink: 0 }}>
        {[
          { id: "apts", icon: "📋", label: t("g5.sec.tabApts", lang) },
          { id: "requests", icon: "📨", label: requestsTabLabel(requests.length) },
          { id: "waiting", icon: "⏳", label: t("g5.sec.tabWaiting", lang) },
          { id: "stats", icon: "📊", label: t("g5.sec.tabStats", lang) },
          { id: "whatsapp", icon: "💬", label: waTabLabel(t("g9.wa.title", lang), waUnread) }
        ].map(tb => (
          <div key={tb.id} onClick={() => setTab(tb.id)} style={{ flex: 1, textAlign: "center", padding: "9px 4px", cursor: "pointer", borderBottom: tab === tb.id ? "2px solid " + C.accent : "2px solid transparent", color: tab === tb.id ? C.accent : C.muted, fontSize: 10, fontWeight: tab === tb.id ? 700 : 400, transition: "all 0.2s" }}>
            <div style={{ fontSize: 15 }}>{tb.icon}</div>
            {tb.label}
          </div>
        ))}
      </div>

      {tab === "apts" && (
        <>
          <div style={{ padding: "8px 16px 0", background: C.surface, flexShrink: 0 }}>
            <button onClick={() => setShowReminders(true)} style={{ width: "100%", background: "#25D36618", border: "1px solid #25D36655", borderRadius: 10, padding: "8px 10px", color: "#25D366", fontSize: 12, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>{t("g5.sec.remindTomorrow", lang)}</button>
          </div>
          <div style={{ padding: "8px 16px", background: C.surface, borderBottom: "1px solid " + C.border, flexShrink: 0, display: "flex", gap: 6, overflowX: "auto" }}>
            <SecBtn active={filterDate === today && !filterFromPatient && !filterClinic} onClick={() => { setFilterDate(today); setFilterFromPatient(false); setFilterClinic(""); }}>{t("g5.sec.filterToday", lang)}</SecBtn>
            <SecBtn active={!filterDate && !filterFromPatient && !filterClinic} onClick={() => { setFilterDate(""); setFilterFromPatient(false); setFilterClinic(""); }}>{t("g5.sec.filterAll", lang)}</SecBtn>
            <SecBtn active={filterFromPatient} color={C.gold} onClick={() => { setFilterFromPatient(f => !f); setFilterDate(""); }}>{t("g5.sec.filterRequests", lang)}{pendingFromPatient > 0 ? " (" + pendingFromPatient + ")" : ""}</SecBtn>
            <input type="date" aria-label={t("g5.sec.dateFilter", lang)} value={filterDate} onChange={e => setFilterDate(e.target.value)} style={{ ...inp(), fontSize: 11, padding: "6px 10px", minWidth: 130, flex: "0 0 auto" }} />
          </div>
          <div style={{ padding: "6px 16px", background: C.surface, borderBottom: "1px solid " + C.border, flexShrink: 0, display: "flex", gap: 6, overflowX: "auto" }}>
            {["الكل", ...CLINICS_LIST].map(c => (
              <button
                key={c}
                onClick={() => setFilterClinic(c === "الكل" ? "" : c)}
                style={{
                  background: clinicActive(c) ? C.teal + "33" : "transparent",
                  // Legacy quirk kept on purpose: the string concatenation is always
                  // truthy, so the border is always C.teal.
                  border: "1px solid " + clinicActive(c) ? C.teal : C.border,
                  borderRadius: 8,
                  padding: "5px 10px",
                  color: clinicActive(c) ? C.teal : C.muted,
                  fontSize: 10,
                  fontWeight: 600,
                  cursor: "pointer",
                  fontFamily: "inherit",
                  whiteSpace: "nowrap"
                }}
              >{c === "الكل" ? t("g5.sec.clinicAll", lang) : "📍 " + clinicName(c)}</button>
            ))}
          </div>
          <div style={{ padding: "6px 16px", background: C.surface, borderBottom: "1px solid " + C.border, flexShrink: 0 }}>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t("g5.sec.searchPh", lang)} style={{ ...inp(), fontSize: 12, padding: "8px 12px" }} />
          </div>
          <div style={{ padding: "8px 16px", display: "flex", gap: 8, flexShrink: 0 }}>
            {[
              { l: t("g5.sec.statToday", lang), v: countToday(apts, today), c: C.accent },
              { l: t("g5.sec.statShown", lang), v: filtered.length, c: C.teal },
              { l: t("g5.sec.statConfirmed", lang), v: countConfirmed(filtered), c: C.success },
              { l: t("g5.sec.statRequests", lang), v: pendingFromPatient, c: C.gold }
            ].map((s, i) => (
              <div key={i} style={{ flex: 1, background: C.card, borderRadius: 10, padding: "8px 4px", textAlign: "center", border: "1px solid " + C.border }}>
                <div style={{ color: s.c, fontSize: 17, fontWeight: 800 }}>{s.v}</div>
                <div style={{ color: C.muted, fontSize: 9 }}>{s.l}</div>
              </div>
            ))}
          </div>
          <div style={{ flex: 1, overflowY: "auto", padding: "0 16px 20px" }}>
            {loading && <div style={{ color: C.muted, textAlign: "center", padding: 40 }}>{t("g5.sec.loading", lang)}</div>}
            {!loading && filtered.length === 0 && <div style={{ color: C.muted, textAlign: "center", padding: 40, fontSize: 13 }}>{t("g5.sec.noApts", lang)}</div>}
            {filtered.map(a => (
              <div key={a.id} style={{ background: C.card, border: "1px solid " + (a.fromPatient ? C.gold : a.confirmed ? C.success : C.border), borderRadius: 14, padding: "12px 14px", marginBottom: 10, borderInlineStart: "4px solid " + (a.confirmed ? C.success : a.fromPatient ? C.gold : C.accent), animation: "slideUp 0.2s ease" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 8 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap", marginBottom: 3 }}>
                      <span style={{ color: C.text, fontWeight: 700, fontSize: 14 }}>{a.patient}</span>
                      {a.fromPatient && <span style={badge(C.gold + "22", C.gold)}>{t("g5.sec.badgeRequest", lang)}</span>}
                      {a.waitStatus === "waiting" && <span style={badge(C.gold + "22", C.gold)}>{t("g5.sec.badgeWaiting", lang)}</span>}
                      {a.waitStatus === "in" && <span style={badge(C.accent + "22", C.accent)}>{t("g5.sec.badgeIn", lang)}</span>}
                      {a.waitStatus === "done" && <span style={badge(C.success + "22", C.success)}>{t("g5.sec.badgeDone", lang)}</span>}
                      {a.waitStatus === "postponed" && <span style={badge(C.purple + "22", C.purple)}>{t("g5.sec.badgePostponed", lang)}</span>}
                    </div>
                    <div style={{ color: C.muted, fontSize: 11 }}>{tv(a.type)}{" · "}{tv(a.doctor)}</div>
                    <div style={{ display: "flex", gap: 10, marginTop: 2, flexWrap: "wrap" }}>
                      {a.phone && <a href={"tel:" + a.phone} style={{ color: C.accent, fontSize: 11, textDecoration: "none" }}>{"📞 "}{a.phone}</a>}
                      {a.phone && <span onClick={() => { waOpen(a.phone, waReminderText(a)); markReminded(a); }} style={{ color: "#25D366", fontSize: 11, cursor: "pointer", fontWeight: 700 }}>{t("g5.sec.remind", lang)}</span>}
                      {a.clinic && <span style={{ color: C.teal, fontSize: 11 }}>{"📍 "}{clinicName(a.clinic)}</span>}
                      {a.date !== today && <span style={{ color: C.gold, fontSize: 10 }}>{"📅 "}{a.date}</span>}
                    </div>
                  </div>
                  <div style={{ background: C.accent + "22", borderRadius: 8, padding: "4px 10px", textAlign: "center", flexShrink: 0, marginInlineStart: 8 }}>
                    <div style={{ color: C.accent, fontSize: 14, fontWeight: 800 }}>{a.time}</div>
                    <div onClick={() => setCollectApt(a)} style={{ color: a.cost ? a.paid ? C.success : C.danger : C.muted, fontSize: 9, cursor: "pointer", fontWeight: 700, marginTop: 2 }}>{a.cost ? a.paid ? "✓ " + a.cost + t("g5.unit.egpShort", lang) : balMap[a.id] ? t("g5.sec.partialLabel", lang, { paid: fmtMinor(balMap[a.id].paid), cost: fmtMinor(balMap[a.id].fee) }) : t("g5.sec.unpaid", lang) : t("g5.sec.collect", lang)}</div>
                  </div>
                </div>
                {a.notes && <div style={{ color: C.muted, fontSize: 11, marginBottom: 8 }}>{"📝 "}{a.notes}</div>}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                  <div onClick={() => toggleConfirm(a)} style={{ flex: "1 1 60px", background: a.confirmed ? C.success + "33" : "transparent", border: "1px solid " + (a.confirmed ? C.success : C.border), borderRadius: 8, padding: "7px 0", color: a.confirmed ? C.success : C.muted, fontSize: 11, fontWeight: 700, cursor: "pointer", textAlign: "center" }}>{a.confirmed ? t("g5.sec.confirmed", lang) : t("g5.sec.confirm", lang)}</div>
                  {a.date === today && !["waiting", "called", "in", "done"].includes(a.waitStatus) && <div onClick={() => arriveOrUpdate({ ...a, waitStatus: "waiting", arrivedAt: Date.now() })} style={{ flex: "1 1 70px", background: C.gold + "22", border: "1px solid " + C.gold + "44", borderRadius: 8, padding: "7px 0", color: C.gold, fontSize: 11, fontWeight: 700, cursor: "pointer", textAlign: "center" }}>{t("g5.sec.arrived", lang)}</div>}
                  {a.phone && <a href={waCardHref(a, clinicLabel)} target="_blank" title={t("g5.sec.whatsapp", lang)} aria-label={t("g5.sec.whatsapp", lang)} style={{ background: "#25D36622", border: "1px solid #25D36633", borderRadius: 8, padding: "7px 12px", color: "#25D366", fontSize: 14, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>💬</a>}
                  {a.phone && <a href={"tel:" + a.phone} title={t("g5.sec.call", lang)} aria-label={t("g5.sec.call", lang)} style={{ background: C.teal + "22", border: "1px solid " + C.teal + "33", borderRadius: 8, padding: "7px 12px", color: C.teal, fontSize: 14, textDecoration: "none", display: "flex", alignItems: "center", justifyContent: "center" }}>📞</a>}
                  <div onClick={() => setCollectApt(a)} style={{ flex: "1 1 70px", background: a.paid ? C.success + "22" : C.gold + "22", border: "1px solid " + (a.paid ? C.success : C.gold), borderRadius: 8, padding: "7px 0", color: a.paid ? C.success : C.gold, fontSize: 11, fontWeight: 700, cursor: "pointer", textAlign: "center" }}>{"💰 "}{a.paid ? (a.cost || "") + t("g5.unit.egpShort", lang) : balMap[a.id] ? t("g5.sec.partialLabel", lang, { paid: fmtMinor(balMap[a.id].paid), cost: fmtMinor(balMap[a.id].fee) }) : t("g5.sec.collect", lang)}</div>
                  <div onClick={() => setModal({ edit: a })} title={t("g5.sec.edit", lang)} aria-label={t("g5.sec.edit", lang)} style={{ background: C.accent + "22", border: "1px solid " + C.accent + "33", borderRadius: 8, padding: "7px 12px", color: C.accent, fontSize: 14, cursor: "pointer" }}>✏️</div>
                  {session.role === "admin" && <div onClick={async () => { if (await askConfirm(t("g5.sec.deleteConfirm", lang, { name: a.patient }))) deleteApt(a.id); }} title={t("g5.sec.delete", lang)} aria-label={t("g5.sec.delete", lang)} style={{ background: C.danger + "22", border: "1px solid " + C.danger + "33", borderRadius: 8, padding: "7px 12px", color: C.danger, fontSize: 14, cursor: "pointer" }}>🗑️</div>}
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {showReminders && <RemindersModal apts={apts} onClose={() => setShowReminders(false)} onMark={markReminded} />}

      {tab === "requests" && (
        <div style={{ flex: 1, overflowY: "auto", padding: "14px 16px 90px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ color: C.text, fontWeight: 700, fontSize: 15 }}>{t("g5.sec.reqTitle", lang)}</div>
            <span onClick={loadRequests} style={{ color: C.accent, fontSize: 11, cursor: "pointer", background: C.accent + "22", borderRadius: 8, padding: "4px 10px" }}>{t("g5.sec.reqRefresh", lang)}</span>
          </div>
          {requests.length === 0 && <div style={{ color: C.muted, fontSize: 13, textAlign: "center", padding: "30px 0" }}>{t("g5.sec.noRequests", lang)}</div>}
          {requests.map(r => (
            <div key={r.id} style={{ background: C.card, border: "1px solid " + C.gold + "55", borderRadius: 14, padding: "12px 14px", marginBottom: 10 }}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                <div style={{ color: C.text, fontWeight: 700, fontSize: 14 }}>{r.patient_name}</div>
                <div style={{ color: C.gold, fontSize: 12 }}>{r.date}{" · "}{r.time}</div>
              </div>
              <div style={{ color: C.muted, fontSize: 11, marginTop: 4 }}>{"📍 "}{clinicName(r.clinic)}{" · "}{tv(r.visit_type || "فحص روتيني")}</div>
              {r.phone && <a href={"tel:" + r.phone} style={{ color: C.accent, fontSize: 12, textDecoration: "none", display: "inline-block", marginTop: 4, direction: "ltr" }}>{"📞 "}{r.phone}</a>}
              {r.note && <div style={{ color: C.text, fontSize: 11, marginTop: 6, background: C.bg, borderRadius: 8, padding: "6px 9px" }}>{"📝 "}{r.note}</div>}
              <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
                <button onClick={() => acceptRequest(r)} disabled={reqBusy === r.id} style={{ flex: 1, background: `linear-gradient(135deg,${C.success},${C.teal})`, border: "none", borderRadius: 9, padding: "8px 10px", color: C.bg, fontSize: 12, fontWeight: 800, cursor: "pointer", fontFamily: "inherit" }}>{reqBusy === r.id ? "⏳" : t("g5.sec.acceptAdd", lang)}</button>
                <button onClick={() => rejectRequest(r)} disabled={reqBusy === r.id} style={{ background: C.danger + "22", border: "1px solid " + C.danger + "44", borderRadius: 9, padding: "8px 12px", color: C.danger, fontSize: 12, fontWeight: 700, cursor: "pointer", fontFamily: "inherit" }}>{t("g5.sec.reject", lang)}</button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === "waiting" && (
        <div style={{ flex: 1, overflowY: "auto" }}>
          <WaitingRoom
            apts={apts}
            today={today}
            onUpdateApt={arriveOrUpdate}
            onCollect={setCollectApt}
            doctorNames={todayDoctorNames(apts, today)}
            isAdmin={!!(session && session.role === "admin")}
          />
        </div>
      )}

      {tab === "whatsapp" && <div style={{ flex: 1, overflowY: "auto", WebkitOverflowScrolling: "touch", paddingBottom: 90 }}><WhatsAppInbox session={session} /></div>}
      {tab === "stats" && (
        <div style={{ flex: 1, overflowY: "auto", padding: "16px 16px 80px" }}>
          <div style={{ color: C.text, fontWeight: 700, fontSize: 16, marginBottom: 16 }}>{t("g5.sec.statsTitle", lang)}</div>
          <div style={{ background: `linear-gradient(135deg,${C.success}22,${C.card})`, border: "1px solid " + C.success + "44", borderRadius: 14, padding: 14, marginBottom: 16, textAlign: "center" }}>
            <div style={{ color: C.muted, fontSize: 11, marginBottom: 4 }}>{t("g5.sec.collectedToday", lang)}</div>
            <div style={{ color: C.success, fontWeight: 800, fontSize: 24 }}>{collectedToday(apts, today).toLocaleString()}{" " + t("g5.unit.egp", lang)}</div>
            <div style={{ color: C.muted, fontSize: 10, marginTop: 2 }}>{t("g5.sec.unpaidCases", lang, { n: unpaidTodayCount(apts, today) })}</div>
          </div>
          <div style={{ color: C.muted, fontSize: 11, fontWeight: 700, marginBottom: 10 }}>{t("g5.sec.byClinic", lang)}</div>
          {clinicStats(apts, CLINICS_LIST, today).map(s => s && (
            <div key={s.clinic} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 12, padding: "12px 14px", marginBottom: 8 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
                <span style={{ color: C.text, fontWeight: 700, fontSize: 13 }}>{"📍 "}{clinicName(s.clinic)}</span>
                <div style={{ display: "flex", gap: 10 }}>
                  <span style={{ color: C.teal, fontWeight: 700, fontSize: 13 }}>{t("g5.sec.todayCount", lang, { n: s.todayCnt })}</span>
                  <span style={{ color: C.muted, fontSize: 12 }}>{t("g5.sec.totalCount", lang, { n: s.cnt })}</span>
                </div>
              </div>
              <div style={{ background: C.bg, borderRadius: 6, height: 6, overflow: "hidden" }}>
                <div style={{ width: s.width, height: "100%", background: `linear-gradient(90deg,${C.accent},${C.teal})`, borderRadius: 6 }} />
              </div>
            </div>
          ))}
          <div style={{ color: C.muted, fontSize: 11, fontWeight: 700, marginBottom: 10, marginTop: 16 }}>{t("g5.sec.byType", lang)}</div>
          {typeStats(apts, STATS_VISIT_TYPES).map(s => s && (
            <div key={s.type} style={{ background: C.card, border: "1px solid " + C.border, borderRadius: 10, padding: "10px 14px", marginBottom: 6, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ color: C.text, fontSize: 13 }}>{tv(s.type)}</span>
              <span style={{ color: C.teal, fontWeight: 700, fontSize: 15 }}>{s.cnt}</span>
            </div>
          ))}
          <div style={{ background: C.gold + "11", border: "1px solid " + C.gold + "33", borderRadius: 14, padding: 14, marginTop: 16 }}>
            <div style={{ color: C.gold, fontWeight: 700, fontSize: 13, marginBottom: 4 }}>{t("g5.sec.pendingReq", lang)}</div>
            <div style={{ color: C.text, fontSize: 28, fontWeight: 800 }}>{pendingFromPatient}</div>
            <div style={{ color: C.muted, fontSize: 11 }}>{t("g5.sec.needsConfirm", lang)}</div>
          </div>
        </div>
      )}

      {modal === "arrive" && (
        <Modal title={t("qd.title", lang)} onClose={() => setModal(null)}>
          <QuickArrival patients={patients} appointments={apts} prices={prices} onSave={(f, fileLocal) => addApt(f, fileLocal ? t("qd.savedLocal", lang) : undefined)} onPatients={setPatients} onClose={() => setModal(null)} />
        </Modal>
      )}
      {modal === "add" && (
        <Modal title={t("g5.sec.modalNew", lang)} onClose={() => setModal(null)}>
          <SecretaryAptForm patients={patients} appointments={apts} prices={prices} onSave={async f => { if (await addApt(f)) { setModal(null); await keepPhone(f); } }} onClose={() => setModal(null)} />
        </Modal>
      )}
      {modal?.edit && (
        <Modal title={t("g5.sec.modalEdit", lang)} onClose={() => setModal(null)}>
          <SecretaryAptForm patients={patients} appointments={apts} prices={prices} initial={modal.edit} onSave={async f => { if (await editApt(f, modal.edit)) { setModal(null); await keepPhone(f); } }} onClose={() => setModal(null)} />
        </Modal>
      )}
      {matching && (
        <PatientMatch apt={matching} patients={patients} onPatients={setPatients} onClose={() => setMatching(null)}
          onEnterUnlinked={updateApt} onLinked={async () => { setToast(t("pm.done", lang)); await loadData(); }} />
      )}
      {collectApt && (
        <Modal title={t("g5.sec.modalCollect", lang)} onClose={() => setCollectApt(null)}>
          <CollectModal apt={collectApt} prices={prices} finance={finState ? { accounts: accountsForClinic(finState.accounts, collectApt.clinic), snapshot: collectionSnapshot(finState, collectApt) } : null} onSave={finState ? handleSaveFinanceCollect : handleSaveCollect} onClose={() => setCollectApt(null)} />
        </Modal>
      )}
      {askLogout && <LogoutConfirm onOk={handleLogout} onNo={() => setAskLogout(false)} />}
      {toast && <Toast msg={toast} onDone={() => setToast(null)} />}
    </div>
  );
}
