// Browser tests (real Chrome, built app from dist/). Run: npm run build && npm run test:e2e
//
// Covers what unit tests cannot: the back button (history), in-app dialogs stacked over forms, keyboard handling,
// Arabic-aware search and readable error text -- for the doctor shell and the secretary shell.
// The app is driven fully offline: every request to Supabase/Cloudinary is aborted and a staff session plus a few
// records are seeded into localStorage (all fake; no real patient data, no credentials).
// Uses the Chrome already installed on the machine / GitHub runner (playwright-core, no browser download).
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const server = await preview({ preview: { port: 0, host: '127.0.0.1' }, logLevel: 'silent' });
const BASE = server.resolvedUrls.local[0];
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-sandbox'] });
let failed = 0;

async function session(role, body) {
  const ctx = await browser.newContext({ viewport: { width: 400, height: 800 }, locale: 'ar-EG' });
  await ctx.route(/supabase\.co|cloudinary\.com/, r => r.abort());
  const page = await ctx.newPage();
  const errors = [], nativeDialogs = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('dialog', d => { nativeDialogs.push(d.message()); d.dismiss().catch(() => {}); });
  await page.addInitScript(role => {
    if (localStorage.getItem('e2e_seeded')) return;
    localStorage.setItem('e2e_seeded', '1');
    const exp = Math.floor(Date.now() / 1000) + 86400;
    const b64 = o => btoa(JSON.stringify(o)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
    const jwt = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64({ sub: 'u1', email: 'staff@e2e.test', exp, role: 'authenticated' }) + '.x';
    localStorage.setItem('iapp_sb_auth', JSON.stringify({ access_token: jwt, refresh_token: 'r', token_type: 'bearer', expires_in: 86400, expires_at: exp, user: { id: 'u1', email: 'staff@e2e.test', aud: 'authenticated', role: 'authenticated' } }));
    localStorage.setItem('iapp_users', JSON.stringify([{ id: 1, email: 'staff@e2e.test', username: 'staff@e2e.test', name: 'E2E Staff', role }]));
    localStorage.setItem('iapp_alerts_day', new Date().toDateString());
    localStorage.setItem('iapp_patients', JSON.stringify([
      { id: 1700000000000, name: 'أحمد مصطفى', patientCode: 'P-0001', phone: '01012345678' },
      { id: 1700000000001, name: 'فاطمة علي', patientCode: 'P-0002', phone: '01199999999' }
    ]));
    const today = new Date().toISOString().slice(0, 10);
    localStorage.setItem('iapp_appointments', JSON.stringify([{ id: 5, patient: 'أحمد مصطفى', patientId: 1700000000000, date: today, time: '10:00', type: 'كشف' }]));
  }, role);
  const h = {
    page,
    text: () => page.evaluate(() => document.body.innerText),
    has: (s, yes = true) => page.waitForFunction(([s, yes]) => document.body.innerText.includes(s) === yes, [s, yes], { timeout: 8000 }),
    dialogs: n => page.waitForFunction(n => document.querySelectorAll('[role=dialog]').length === n, n, { timeout: 8000 }),
    nav: label => page.locator('button', { hasText: new RegExp(label + '$') }).last().click(),
    back: () => page.goBack(),
    step: async (name, fn) => {
      try { await fn(); console.log('ok   [' + role + '] ' + name); }
      catch (e) { failed += 1; console.log('FAIL [' + role + '] ' + name + ' -- ' + String(e && e.message || e).split('\n')[0]); }
    }
  };
  await page.goto(BASE);
  await body(h);
  await h.step('no page errors and no native browser dialog', async () => {
    if (errors.length) throw new Error('page errors: ' + errors.join(' | '));
    if (nativeDialogs.length) throw new Error('native dialogs: ' + nativeDialogs.join(' | '));
  });
  await ctx.close();
}

// ---- doctor / admin shell -------------------------------------------------------------------------------------
await session('admin', async ({ page, text, has, dialogs, nav, back, step }) => {
  const search = () => page.locator('input[type=search]');
  await step('shell loads', async () => { await has('المزيد'); });
  await step('tabs: patients -> appointments, back returns to patients', async () => {
    await nav('المرضى'); await has('P-0001');
    await nav('المواعيد'); await has('P-0002', false);
    await back(); await has('P-0002');
  });
  await step('patient file: back closes it and returns to the list', async () => {
    await page.getByText('الملف الكامل').first().click();
    await has('P-0002', false);
    await back(); await has('P-0002');
  });
  await step('search: Ctrl+K opens; "احمد مصطفي" finds "أحمد مصطفى"', async () => {
    await page.keyboard.press('Control+k');
    await search().fill('احمد مصطفي');
    await page.waitForFunction(() => document.querySelector('input[type=search]').parentElement.parentElement.innerText.includes('أحمد مصطفى'));
  });
  await step('search: phone typed in Arabic-Indic digits matches', async () => {
    await search().fill('٠١١٩٩');
    await page.waitForFunction(() => document.querySelector('input[type=search]').parentElement.parentElement.innerText.includes('فاطمة علي'));
  });
  await step('search: back closes it; Escape closes it', async () => {
    await back(); await search().waitFor({ state: 'detached' }); await has('P-0001');
    await page.keyboard.press('Control+k'); await search().waitFor();
    await page.keyboard.press('Escape'); await search().waitFor({ state: 'detached' });
  });
  await step('search: an appointment result opens the patient file (also while already on the Patients tab)', async () => {
    await page.keyboard.press('Control+k'); await search().fill('احمد');
    await page.getByText('10:00').first().click();
    await search().waitFor({ state: 'detached' });
    await has('P-0002', false);
  });
  await step('readable error: no raw "Failed to fetch" / TypeError on screen', async () => {
    await has('لا يوجد اتصال بالخادم');
    const t = await text();
    if (/failed to fetch|typeerror/i.test(t)) throw new Error('raw technical error is visible');
  });
  await step('unsaved form: Escape asks in an in-app dialog; Escape again keeps the form', async () => {
    await page.getByText('تعديل الملف').first().click(); await dialogs(1);
    await page.locator('[role=dialog] input').first().fill('أحمد مصطفى معدل');
    await page.keyboard.press('Escape'); await dialogs(2);
    await page.keyboard.press('Escape'); await dialogs(1); // only the question closed
  });
  await step('unsaved form: back asks again; confirming closes the form and stays in the file', async () => {
    await back(); await dialogs(2);
    await page.locator('[role=dialog]').last().getByRole('button', { name: 'تأكيد' }).click();
    await dialogs(0);
    await has('تعديل الملف'); await has('P-0002', false);
    await back(); await has('P-0002'); // one back: file -> list (no dead history entries left by the dialogs)
  });
  await step('validation message is an in-app notice (imaging centre: save with no patient)', async () => {
    await nav('المزيد'); await page.getByText('مركز الصور').first().click();
    await page.getByText('حفظ الفحص والتقرير').first().click();
    await dialogs(1); await has('اختر المريض أولاً');
    if (process.env.E2E_SHOT) await page.screenshot({ path: process.env.E2E_SHOT });
    await page.locator('[role=dialog]').getByRole('button', { name: 'موافق' }).click(); await dialogs(0);
    await back(); await has('P-0001'); // back from the imaging tab to the patients tab
  });
  await step('More sheet: back closes it', async () => { await nav('المزيد'); await has('الإعدادات'); await back(); await has('الإعدادات', false); });
  await step('logout asks first; back cancels and the session stays', async () => {
    await page.locator('[aria-label="تسجيل الخروج"]').first().click();
    await has('هل تريد تسجيل الخروج؟'); await back();
    await has('هل تريد تسجيل الخروج؟', false); await has('المزيد');
  });
  await step('reload keeps the current tab', async () => { await page.reload(); await has('P-0001'); });
  await step('quick exam: a new exam opens on one page; tap chips fill VA / diagnosis / follow-up', async () => {
    await nav('المرضى'); await page.getByText('الملف الكامل').first().click();
    await page.getByText('الفحوصات').first().click();
    await page.getByText('فحص جديد').first().click(); await dialogs(1);
    await has('⚡ كشف سريع');
    await page.locator('[role=dialog]').getByRole('button', { name: 'Cataract' }).click();
    await page.locator('[role=dialog]').getByRole('button', { name: 'شهر', exact: true }).click();
    await page.waitForFunction(() => [...document.querySelectorAll('[role=dialog] textarea')].some(x => x.value === 'Cataract'));
    await page.locator('[role=dialog]').getByRole('button', { name: 'الشيت الكامل' }).click();
    await page.locator('[role=dialog]').getByRole('tab').first().waitFor();
  });
});

// ---- acuity screen + remote (same browser = the second-monitor path; the internet path is blocked here) ------------
await session('admin', async ({ page, has, dialogs, nav, step }) => {
  const screen = await page.context().newPage();
  const dlg = page.locator('[role=dialog]');
  const status = v => page.waitForFunction(v => document.querySelector('[data-va-status]')?.dataset.vaStatus === v, v, { timeout: 8000 });
  let code = '';
  await step('acuity screen: calibration is required, then saved', async () => {
    await screen.setViewportSize({ width: 1600, height: 900 });
    await screen.goto(BASE + 'va-chart.html');
    code = await screen.locator('#code').innerText();
    if (!/^\d{6}$/.test(code)) throw new Error('no code: ' + code);
    await screen.locator('#settings').click(); await screen.locator('#save').click();
    if (!(await screen.locator('#err').innerText())) throw new Error('saved without a distance');
    await screen.locator('#dist').fill('4');
    const px = await screen.locator('#ruler').evaluate(e => e.getBoundingClientRect().width);
    await screen.locator('#mm').fill(String(Math.round(px / 2))); // 2 px per mm
    if (process.env.E2E_SHOT_DIR) await screen.screenshot({ path: process.env.E2E_SHOT_DIR + '/setup.png' });
    await screen.locator('#save').click();
    if (process.env.E2E_SHOT_DIR) await screen.screenshot({ path: process.env.E2E_SHOT_DIR + '/idle.png' });
  });
  await step('acuity remote: pairs, and the letters on the screen have the exact size and directions', async () => {
    await nav('المرضى'); await page.getByText('الملف الكامل').first().click();
    await page.getByText('الفحوصات').first().click(); await page.getByText('فحص جديد').first().click(); await dialogs(1);
    await dlg.getByText('شاشة قياس النظر').click();
    await dlg.getByLabel('رقم الشاشة').fill(code); await dlg.getByRole('button', { name: 'توصيل' }).click();
    await status('ok');
    const check = async va => {
      const turns = l => l.map(p => ((/rotate\((\d+)/.exec(p.getAttribute('transform')) || [])[1]));
      const a = await page.locator('[data-va-level]').locator('xpath=..').locator('svg path').evaluateAll(turns);
      const b = await screen.locator('#chart path').evaluateAll(turns);
      if (!a.length || a.join() !== b.join()) throw new Error('remote ' + a + ' / screen ' + b);
      const h = await screen.locator('#chart path').first().evaluate(p => p.getBoundingClientRect().height);
      const want = 2 * 4000 * Math.tan(2.5 / 60 * Math.PI / 180) / va * 2;
      if (Math.abs(h - want) > 0.5) throw new Error(va + ': height ' + h + ' expected ' + want);
    };
    await check(0.1);
    for (let i = 0; i < 4; i++) await dlg.getByRole('button', { name: 'أصغر' }).click();
    await page.waitForFunction(() => document.querySelector('[data-va-level]').dataset.vaLevel === '0.5'); await status('ok');
    await check(0.5);
    if (process.env.E2E_SHOT_DIR) { await screen.screenshot({ path: process.env.E2E_SHOT_DIR + '/screen.png' }); await page.screenshot({ path: process.env.E2E_SHOT_DIR + '/remote.png' }); }
  });
  await step('acuity remote: records into the chosen eye and measurement only', async () => {
    const cell = id => page.locator(`[data-va-cell=${id}]`).innerText();
    await dlg.getByRole('button', { name: /^سجّل/ }).click();
    if (await cell('od-ucva') !== '0.5' || await cell('os-ucva') !== '—') throw new Error('UCVA right not recorded alone');
    await dlg.getByRole('group', { name: 'العين' }).getByRole('button', { name: 'اليسرى' }).click();
    await dlg.getByRole('button', { name: 'أفضل تصحيح' }).click(); await status('ok');
    await dlg.getByRole('button', { name: /^سجّل/ }).click();
    if (await cell('os-bcva') !== '0.5' || await cell('od-bcva') !== '—') throw new Error('BCVA left not recorded alone');
  });
  await step('acuity remote: other tests, slideshow, and back to acuity', async () => {
    const onCard = c => page.waitForFunction(c => document.querySelector('[data-va-status]')?.dataset.vaStatus === 'ok' && document.querySelector('[data-va-card]')?.dataset.vaCard === c, c, { timeout: 8000 });
    await dlg.getByRole('button', { name: 'اختبارات أخرى' }).click(); await onCard('chartE');
    if (await dlg.getByRole('button', { name: /^سجّل/ }).count()) throw new Error('recording offered during another test');
    await dlg.getByRole('button', { name: 'ألوان 2' }).click(); await onCard('c2');
    if (await screen.locator('#chart circle').count() < 500) throw new Error('plate not drawn');
    if (process.env.E2E_SHOT_DIR) await page.screenshot({ path: process.env.E2E_SHOT_DIR + '/cards-panel.png' });
    await screen.evaluate(() => localStorage.setItem('va_screen_secs', '5')); await screen.reload(); await onCard('c2');
    await dlg.getByRole('button', { name: 'عرض تلقائي' }).click(); await onCard('chartE'); await onCard('chartC'); // moved on by itself
    await dlg.getByRole('button', { name: 'قياس الحدة' }).click(); await status('ok');
    if (await screen.locator('#chart path').count() !== 5) throw new Error('did not return to acuity');
  });
  await step('acuity remote: no recording once the screen is closed', async () => {
    await screen.close();
    await dlg.getByRole('button', { name: 'غيّر', exact: true }).click(); await status('no');
    if (!(await dlg.getByRole('button', { name: /^سجّل/ }).isDisabled())) throw new Error('record still enabled');
  });
  await step('acuity remote: the saved exam carries the values', async () => {
    await dlg.getByRole('button', { name: 'حفظ الفحص' }).click();
    await dialogs(0); // closes at once: no "unsaved changes" question after saving
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('iapp_exams') || '[]').some(e => e.visualAcuityL === '0.5'), null, { timeout: 8000 });
    const ex = await page.evaluate(() => JSON.parse(localStorage.getItem('iapp_exams') || '[]').pop());
    if (!ex || ex.ophth.va.od.ucva !== '0.5' || ex.visualAcuityL !== '0.5' || ex.visualAcuityR) throw new Error(JSON.stringify(ex && [ex.ophth, ex.visualAcuityR, ex.visualAcuityL]));
  });
});

// ---- slideshow run from the screen itself, without the app ---
await session('admin', async ({ page, step }) => {
  await step('acuity screen: slideshow by mouse, pause, keys, menu, every test draws', async () => {
    await page.setViewportSize({ width: 1600, height: 900 }); await page.goto(BASE + 'va-chart.html');
    await page.locator('#start').click(); await page.locator('#dist').fill('4');
    const px = await page.locator('#ruler').evaluate(e => e.getBoundingClientRect().width);
    await page.locator('#mm').fill(String(Math.round(px / 1.7))); await page.locator('#save').click();
    for (const id of ['chartE', 'chartC', 'chartL', 'duo', 'clock', 'c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'contrast', 'worth', 'fix']) {
      await page.locator('#tests').click(); await page.locator(`[data-card=${id}]`).click();
      if (!(await page.locator('#chart svg > *').count())) throw new Error(id + ' is empty');
      if (process.env.E2E_SHOT_DIR) { await page.locator('#nav').evaluate(e => e.classList.add('hide')); await page.screenshot({ path: process.env.E2E_SHOT_DIR + '/card-' + id + '.png' }); }
      await page.keyboard.press('Escape');
    }
    await page.locator('#start').click(); await page.mouse.move(300, 300); await page.mouse.move(500, 300);
    if (process.env.E2E_SHOT_DIR) await page.screenshot({ path: process.env.E2E_SHOT_DIR + '/show.png' });
    await page.locator('#play').click(); if (!(await page.locator('#play').innerText()).includes('تشغيل')) throw new Error('not paused');
    await page.keyboard.press('ArrowRight'); if (await page.locator('#chart circle').count() !== 3) throw new Error('right arrow did not go to the last test');
    await page.locator('#exit').click(); if (!(await page.locator('#idle').isVisible())) throw new Error('exit did not stop');
  });
});

// ---- secretary shell ------------------------------------------------------------------------------------------
await session('secretary', async ({ page, has, dialogs, back, step }) => {
  await step('shell loads', async () => { await has('الانتظار'); });
  await step('tab change, then back', async () => { await page.getByText('الانتظار').last().click(); await back(); await has('الانتظار'); });
  await step('new-appointment dialog: back closes it', async () => {
    await page.locator('button').filter({ hasText: /جديد/ }).first().click(); await dialogs(1);
    await back(); await dialogs(0);
  });
  await step('quick arrival: site asked once; Arabic search finds the patient; check-in shows in today\'s list', async () => {
    await page.getByText('⚡ وصول').click(); await dialogs(1);
    await page.getByRole('button', { name: 'عيادة دمنهور', exact: true }).click();
    await page.keyboard.type('احمد مصطفي');
    await page.locator('[role=dialog]').getByText('P-0001').click();
    await page.locator('[role=dialog]').getByText('تسجيل الوصول').click();
    await has('مسجل اليوم بالفعل'); // the seeded 10:00 appointment is the same patient -> asked before adding twice
    await page.locator('[role=dialog]').last().getByRole('button', { name: 'تأكيد' }).click();
    await dialogs(0);
    await has('أحمد مصطفى');
    if (await page.evaluate(() => localStorage.getItem('iapp_my_site')) !== 'دمنهور') throw new Error('site not remembered');
  });
  const stored = key => page.evaluate(k => JSON.parse(localStorage.getItem(k) || '[]'), key);
  await step('quick arrival, new patient: phone required; file first, then a linked appointment (kept offline, said so)', async () => {
    const dlg = page.locator('[role=dialog]');
    await page.getByText('⚡ وصول').click(); await dialogs(1);
    await page.keyboard.type('سعيد التجربة');
    await dlg.getByText('تسجيل الوصول').click();
    await has('اكتب رقم هاتف صحيح');
    await dlg.locator('input[type=tel]').fill('01055500011');
    await dlg.getByText('تسجيل الوصول').dblclick();
    await dialogs(0);
    await has('حُفظ على هذا الجهاز');
    const files = (await stored('iapp_patients')).filter(p => p.name === 'سعيد التجربة');
    const apts = (await stored('iapp_appointments')).filter(a => a.patient === 'سعيد التجربة');
    if (files.length !== 1 || apts.length !== 1) throw new Error(files.length + ' files, ' + apts.length + ' appointments');
    if (apts[0].patientId !== files[0].id || files[0].phone !== '01055500011' || !files[0].patientCode) throw new Error(JSON.stringify([files[0], apts[0]]));
  });
  await step('portal booking arriving: matched by phone, never linked alone; offline it can only queue unlinked', async () => {
    await page.evaluate(() => {
      const list = JSON.parse(localStorage.getItem('iapp_appointments'));
      const today = list[0].date;
      list.push({ id: 77, patient: 'حجز البوابة', patientId: null, phone: '01012345678', date: today, time: '23:50', type: 'فحص روتيني', doctor: 'د. عبدالستار', clinic: 'دمنهور', fromPatient: true, confirmed: true });
      localStorage.setItem('iapp_appointments', JSON.stringify(list));
    });
    await page.getByText('📋').last().click();
    await has('حجز البوابة');
    await page.getByText('وصل ✓').last().click(); // sorted by time: the 23:50 booking is the last card
    const dlg = page.locator('[role=dialog]');
    await has('مطابقة ملف المريض');
    const link = dlg.getByRole('button', { name: 'تأكيد الربط ودخول الانتظار' });
    if (!(await link.isDisabled())) throw new Error('link offered before a file was chosen');
    await dlg.getByText('P-0001').click(); await link.click();
    await has('لا يمكن الربط الآن');
    let a = (await stored('iapp_appointments')).find(x => x.id === 77);
    if (a.patientId || a.waitStatus === 'waiting') throw new Error('changed without a link: ' + JSON.stringify(a));
    await dlg.getByRole('button', { name: 'دخول الانتظار دون ربط' }).click();
    await dialogs(0);
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('iapp_appointments')).find(x => x.id === 77).waitStatus === 'waiting', null, { timeout: 8000 });
    a = (await stored('iapp_appointments')).find(x => x.id === 77);
    if (a.patientId) throw new Error('linked without confirmation');
  });
  await step('logout asks first; Escape cancels', async () => {
    await page.locator('button[aria-label="تسجيل الخروج"]').first().click();
    await has('تسجيل الخروج'); await dialogs(1); // the offline check-in above is still pending, so the question names it
    await page.keyboard.press('Escape'); await dialogs(0);
  });
});

await browser.close();
await new Promise(r => server.httpServer.close(r));
console.log(failed ? `\ne2e: ${failed} step(s) FAILED` : '\ne2e: all passed');
process.exit(failed ? 1 : 0);
