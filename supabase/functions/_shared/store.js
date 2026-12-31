// Database access for the WhatsApp functions, over a supabase-js style client (service_role). All state changes go through the
// wa_* SQL functions of docs/sql/whatsapp-assistant.sql; direct table access here is read-only (plus flow_state).
export function createStore(sb) {
  const rpc = async (fn, args = {}) => { const { data, error } = await sb.rpc(fn, args); if (error) throw new Error(`${fn}: ${error.message}`); return data; };
  const must = ({ data, error }, what) => { if (error) throw new Error(`${what}: ${error.message}`); return data; };
  return {
    rpc,
    async getConfig() { return must(await sb.from('wa_config').select('*').eq('id', 1).maybeSingle(), 'getConfig'); },
    async getPageToken() {
      const cfg = must(await sb.from('wa_config').select('page_id').eq('id', 1).maybeSingle(), 'getConfig');
      if (!cfg || !cfg.page_id) return '';
      const row = must(await sb.from('meta_page_tokens').select('token').eq('page_id', String(cfg.page_id)).maybeSingle(), 'getPageToken');
      return row ? row.token : '';
    },
    async savePageToken(pageId, token, by) {
      must(await sb.from('meta_page_tokens').upsert({ page_id: pageId, token, updated_by: by, updated_at: new Date().toISOString() }), 'savePageToken');
    },
    async getBundle(convId) {
      const row = must(await sb.from('wa_conversations').select('id,status,ai_enabled,flow_state,contact_id,wa_contacts(wa_id,channel,phone,consent,reminders_opt_in)').eq('id', convId).maybeSingle(), 'getBundle');
      if (!row) return null;
      const { wa_contacts: contact, ...conv } = row; return { conv, contact };
    },
    async getUnprocessed(convId, upTo) {
      return must(await sb.from('wa_messages').select('id,body,kind').eq('conversation_id', convId).eq('direction', 'in').is('processed_at', null).lte('id', upTo).order('id'), 'getUnprocessed') || [];
    },
    async getRecent(convId, n) {
      const rows = must(await sb.from('wa_messages').select('id,direction,sender,body,kind,status').eq('conversation_id', convId).not('status', 'in', '(cancelled,failed)').order('id', { ascending: false }).limit(n), 'getRecent') || [];
      return rows.reverse();
    },
    async setFlowState(convId, flow) { must(await sb.from('wa_conversations').update({ flow_state: flow }).eq('id', convId), 'setFlowState'); },
    async getReferenceData() {
      const kv = must(await sb.from('iapp_store').select('key,value').in('key', ['iapp_prices', 'iapp_doctors']), 'reference') || [];
      const get = k => (kv.find(r => r.key === k) || {}).value || [];
      const faq = must(await sb.from('wa_faq').select('topic,answer,active').eq('active', true), 'faq') || [];
      return { prices: get('iapp_prices'), doctors: get('iapp_doctors'), faq };
    },
    async recentInboundCount(convId, minutes) {
      const since = new Date(Date.now() - minutes * 60000).toISOString();
      const { count, error } = await sb.from('wa_messages').select('id', { count: 'exact', head: true }).eq('conversation_id', convId).eq('direction', 'in').gte('created_at', since);
      if (error) throw new Error('recentInboundCount: ' + error.message); return count || 0;
    },
    async aiTurnsToday(convId) {
      const since = new Date(Date.now() - 24 * 3600000).toISOString();
      const { count, error } = await sb.from('wa_messages').select('id', { count: 'exact', head: true }).eq('conversation_id', convId).eq('direction', 'out').eq('sender', 'ai').gte('created_at', since);
      if (error) throw new Error('aiTurnsToday: ' + error.message); return count || 0;
    },
    async staffRole(email) { const r = must(await sb.from('iapp_staff').select('role').ilike('email', String(email || '')).maybeSingle(), 'staffRole'); return r ? r.role : null; },
    async getConversationWindow(convId) { return must(await sb.from('wa_conversations').select('id,last_inbound_at').eq('id', convId).maybeSingle(), 'window'); },

    async takenTimes(clinic, date) { return (await rpc('wa_taken_times', { p_clinic: clinic, p_date: date }) || []).map(r => (typeof r === 'string' ? r : r.slot)); },
    async myAppointments(waId) { return await rpc('wa_my_appointments', { p_wa_id: waId }) || []; },
    createBookingRequest: a => rpc('wa_create_booking_request', { p_conv: a.conv, p_wa_id: a.waId, p_clinic: a.clinic, p_date: a.date, p_time: a.time, p_name: a.name, p_type: a.type, p_note: a.note }),
    bookAppointment: a => rpc('wa_book_appointment', { p_conv: a.conv, p_wa_id: a.waId, p_clinic: a.clinic, p_doctor: a.doctor, p_date: a.date, p_time: a.time, p_name: a.name, p_type: a.type }),
    cancelAppointment: a => rpc('wa_cancel_appointment', { p_conv: a.conv, p_wa_id: a.waId, p_apt: a.apt }),
    rescheduleAppointment: a => rpc('wa_reschedule_appointment', { p_conv: a.conv, p_wa_id: a.waId, p_apt: a.apt, p_date: a.date, p_time: a.time }),
    enqueueText: a => rpc('wa_enqueue_text', { p_conv: a.conv, p_sender: a.sender, p_purpose: a.purpose, p_body: a.body, p_idem: a.idem, p_sent_by: a.sentBy || null }),
    handoff: (conv, reason, notify) => rpc('wa_handoff', { p_conv: conv, p_reason: reason, p_notify: notify !== false }),
    markProcessed: (conv, upTo, err) => rpc('wa_mark_processed', { p_conv: conv, p_upto: upTo, p_error: err || null }),
    setConsent: (waId, reminders, optOut, source) => rpc('wa_set_consent', { p_wa_id: waId, p_reminders: reminders, p_opt_out: optOut, p_source: source }),
    pushClaim: () => rpc('wa_push_claim', {}),
    pushDrop: ids => rpc('wa_push_drop', { p_ids: ids }),
    audit: (actor, action, conv, detail) => rpc('wa_audit_add', { p_actor: actor, p_action: action, p_conv: conv, p_apt: null, p_detail: detail || null }),
    ingestInbound: m => m.bsuid
      ? rpc('wa_ingest_inbound_wa', { p_phone: m.phone, p_bsuid: m.bsuid, p_username: m.username, p_profile_name: m.name || null, p_wamid: m.wamid, p_kind: m.kind, p_body: m.body || null, p_ts: m.ts })
      : rpc('wa_ingest_inbound', { p_wa_id: m.waId, p_profile_name: m.name || null, p_wamid: m.wamid, p_kind: m.kind, p_body: m.body || null, p_ts: m.ts }),
    ingestEcho: m => m.bsuid
      ? rpc('wa_ingest_echo_wa', { p_phone: m.phone, p_bsuid: m.bsuid, p_mid: m.wamid, p_kind: m.kind, p_body: m.body || null, p_ts: m.ts })
      : rpc('wa_ingest_echo', { p_to_wa_id: m.to, p_wamid: m.wamid, p_kind: m.kind, p_body: m.body || null, p_ts: m.ts }),
    recordAdTouch: t => rpc('mkt_record_ad_touch', { p_conv: t.conv, p_wamid: t.wamid, p_source_type: t.sourceType || null, p_source_id: t.sourceId, p_headline: t.headline || null, p_ts: t.ts }),   // docs/sql/marketing-attribution.sql
    // Incoming media files (docs/sql/wa-media.sql)
    addMedia: m => rpc('wa_media_add', { p_wamid: m.wamid, p_media_id: m.mediaId, p_mime: m.mime, p_filename: m.filename }),
    claimMedia: n => rpc('wa_media_claim', { p_limit: n }),
    mediaDone: (id, path, size, mime) => rpc('wa_media_done', { p_id: id, p_path: path, p_size: size, p_mime: mime }),
    mediaFailed: (id, permanent) => rpc('wa_media_fail', { p_id: id, p_permanent: permanent }),
    expiredMedia: n => rpc('wa_media_expired', { p_limit: n }),
    mediaPurged: ids => rpc('wa_media_purged', { p_ids: ids }),
    async uploadMedia(path, bytes, mime) { must(await sb.storage.from('wa-media').upload(path, bytes, { contentType: mime, upsert: true }), 'uploadMedia'); },
    async removeMediaFiles(paths) { must(await sb.storage.from('wa-media').remove(paths), 'removeMedia'); },
    // Messenger / Instagram (docs/sql/messenger-channels.sql)
    ingestInboundCh: m => rpc('wa_ingest_inbound_ch', { p_channel: m.channel, p_ext_id: m.extId, p_profile_name: m.name || null, p_mid: m.mid, p_kind: m.kind, p_body: m.body || null, p_ts: m.ts }),
    ingestEchoCh: m => rpc('wa_ingest_echo_ch', { p_channel: m.channel, p_to: m.to, p_mid: m.mid, p_kind: m.kind, p_body: m.body || null, p_ts: m.ts }),
    setContactPhone: (conv, phone) => rpc('wa_set_contact_phone', { p_conv: conv, p_phone: phone }),
    recordStatus: s => rpc('wa_record_status_event', { p_wamid: s.wamid, p_status: s.status, p_ts: s.ts, p_code: s.code || null, p_detail: s.detail || null }),
    claimInbound: n => rpc('wa_claim_inbound', { p_limit: n }),
    claimOutbound: n => rpc('wa_claim_outbound', { p_limit: n }),
    finishOutbound: (id, outcome, providerId, code, detail, retrySecs) => rpc('wa_finish_outbound', { p_id: id, p_outcome: outcome, p_provider_id: providerId || null, p_code: code || null, p_detail: detail || null, p_retry_secs: retrySecs || 60 }),
    reapStuck: () => rpc('wa_reap_stuck'),
    retryPending: () => rpc('wa_retry_pending_statuses'),
    enqueueReminders: () => rpc('wa_enqueue_reminders'),
    confirmFromReminder: conv => rpc('wa_confirm_from_reminder', { p_conv: conv }),     // docs/sql/wa-patient-reminders.sql
    // Who a follow-up / periodic check-up reminder was about, so its "احجز…" button does not make the patient repeat what the clinic
    // already knows. Read-only: the reminder's own row (name = template param 1, record = idempotency key) and the patient's latest
    // visit that has a clinic. Returns null when there is no delivered reminder of that kind in the last 14 days.
    async reminderContext(convId) {
      const since = new Date(Date.now() - 14 * 86400000).toISOString();
      const m = must(await sb.from('wa_messages').select('id,purpose,idempotency_key,template_params')
        .eq('conversation_id', convId).eq('direction', 'out').in('purpose', ['followup', 'checkup']).in('status', ['sent', 'delivered', 'read'])
        .gte('created_at', since).order('id', { ascending: false }).limit(1).maybeSingle(), 'reminderContext');
      if (!m) return null;
      const params = Array.isArray(m.template_params) ? m.template_params : [];
      const key = String(m.idempotency_key || '').split(':');      // fu:v<visit>:<date> | fu:e<exam>:<date> | ck:<patient>:<date>
      let pid = null;
      if (key[0] === 'ck') pid = key[1] || null;
      else if (key[0] === 'fu' && /^v\d+$/.test(key[1] || '')) {
        const v = must(await sb.from('iapp_visits').select('patient_id').eq('id', key[1].slice(1)).maybeSingle(), 'reminderContext.visit');
        pid = v && v.patient_id != null ? String(v.patient_id) : null;
      } else if (key[0] === 'fu' && /^e\d+$/.test(key[1] || '')) {
        const r = must(await sb.rpc('wa_latest_records').eq('src', key[1]).maybeSingle(), 'reminderContext.exam');
        pid = r && r.pid ? String(r.pid) : null;
      }
      let clinic = null;
      if (pid && /^\d+$/.test(pid)) {
        const v = must(await sb.from('iapp_visits').select('clinic,date').eq('patient_id', pid).not('clinic', 'is', null).neq('clinic', '')
          .order('date', { ascending: false }).limit(1).maybeSingle(), 'reminderContext.clinic');
        clinic = v ? v.clinic : null;
      }
      return { kind: m.purpose, name: params[0] == null ? null : String(params[0]), clinic };
    },
    purge: () => rpc('wa_purge')
  };
}
