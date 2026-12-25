/* OpenRepairPOS web app — plain JavaScript, no build step. Edit and reload. */
'use strict';

// ------------------------------------------------------------------ helpers
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let S = {}; // settings
let ME = null;
const LOC = 'ar-EG-u-nu-latn'; // Arabic text with 0-9 digits, matching IMEIs, phone numbers and number inputs
const money = (n) => new Intl.NumberFormat(LOC, { style: 'currency', currency: S.currency || 'EGP', trailingZeroDisplay: 'stripIfInteger' }).format(Number(n) || 0);
const dt = (s) => (s ? new Date(s.includes('T') || s.endsWith('Z') ? s : s.replace(' ', 'T') + 'Z').toLocaleString(LOC, { dateStyle: 'medium', timeStyle: 'short' }) : '');
const d = (s) => (s ? new Date(s.length === 10 ? s + 'T12:00' : s.replace(' ', 'T') + (s.includes('T') ? '' : 'Z')).toLocaleDateString(LOC, { dateStyle: 'medium' }) : '');
// Phone numbers, codes and links keep left-to-right order inside Arabic text.
const ltr = (v) => (v ? `<bdi dir="ltr">${esc(v)}</bdi>` : '');
// Same folding as src/text.js, for lists filtered in the browser.
const latinDigits = (v) => String(v ?? '').replace(/[٠-٩]/g, (c) => c.charCodeAt(0) - 0x660).replace(/[۰-۹]/g, (c) => c.charCodeAt(0) - 0x6f0);
const fold = (v) => latinDigits(v).replace(/[أإآٱ]/g, 'ا').replace(/[ىئ]/g, 'ي').replace(/ؤ/g, 'و').replace(/ة/g, 'ه').replace(/[ـ\u064B-\u0652]/g, '').toLowerCase().trim();
// Local calendar date (YYYY-MM-DD) in the browser's time zone, optionally offset by days.
const localDate = (d = new Date(), addDays = 0) => { const x = new Date(d); x.setDate(x.getDate() + addDays); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const today = () => localDate();
const RANK = { tech: 1, cashier: 2, manager: 3, admin: 4 };
// 'sell' = whoever takes money: cashier and up, and technicians if the owner allows it. Same rule as src/api.js.
const isRole = (r) => (r === 'sell' ? ME?.role !== 'tech' || !!S.tech_can_sell : RANK[ME?.role] >= RANK[r]);
const has = (feature) => !!S.features?.[feature];

async function api(method, url, body) {
  const r = await fetch('/api' + url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401 && !url.startsWith('/login') && !url.startsWith('/setup')) { ME = null; boot(); throw new Error('Signed out'); }
  if (!r.ok) throw new Error(data.error || `الطلب ما اكتملش (${r.status})`);
  return data;
}
const GET = (u) => api('GET', u);
const POST = (u, b = {}) => api('POST', u, b);
const PUT = (u, b = {}) => api('PUT', u, b);
const DEL = (u) => api('DELETE', u);

function toast(msg, err) {
  const t = $('#toast');
  t.textContent = msg; t.className = 'toast' + (err ? ' err' : ''); t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), err ? 5000 : 2200);
}
function form(el) {
  const o = {};
  for (const i of $$('[name]', el)) {
    if (i.type === 'checkbox') o[i.name] = i.checked;
    else if (i.type === 'number') o[i.name] = i.value === '' ? null : Number(i.value);
    else o[i.name] = i.value;
  }
  return o;
}
// Run an async action from a button/form with error toast.
const act = (fn) => async (e) => {
  e?.preventDefault?.();
  const b = e?.submitter || (e?.currentTarget?.tagName === 'BUTTON' ? e.currentTarget : null);
  if (b) b.disabled = true;
  try { await fn(e); } catch (err) { if (err.message !== 'Signed out') toast(err.message, true); } finally { if (b) b.disabled = false; }
};
function modal(html, { wide } = {}) {
  const m = $('#modal');
  if (m.hidden) modal.from = document.activeElement;
  m.innerHTML = `<div class="card ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" tabindex="-1">${html}</div>`;
  m.hidden = false; modal.dirty = false;
  m.oninput = (e) => { if (e.target.closest('form')) modal.dirty = true; };
  m.onclick = (e) => { if (e.target === m) dismissModal(); };
  ($('[autofocus]', m) || m.firstElementChild).focus();
  return m.firstElementChild;
}
const download = (name, text, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
const closeModal = () => { $('#modal').hidden = true; $('#modal').innerHTML = ''; if (modal.from?.isConnected) modal.from.focus(); modal.from = null; };
// A stray tap outside or Escape must not throw away what was typed.
const dismissModal = () => { if (!$('#modal').hidden && (!modal.dirty || confirm('تقفل من غير ما تحفظ؟'))) closeModal(); };
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') dismissModal(); });
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-action]');
  if (!a) return;
  if (a.dataset.action === 'close-modal') closeModal();
  if (a.dataset.action === 'menu') $('#side')?.classList.toggle('open');
});
// Number boxes ignore ٠-٩ typed on an Arabic keyboard, so write the matching 0-9 digit instead.
document.addEventListener('beforeinput', (e) => {
  if (e.target.type !== 'number' || !e.data || !/[٠-٩۰-۹٫]/.test(e.data)) return;
  e.preventDefault();
  document.execCommand('insertText', false, latinDigits(e.data).replace('٫', '.'));
});
let fieldId = 0;
// Ties the label to its box, so tapping the label focuses it and screen readers announce it.
const field = (label, input) => {
  const own = input.match(/^<(?:input|select|textarea)[^>]*?\sid="([^"]+)"/)?.[1];
  const id = own || `f${++fieldId}`;
  return `<div class="field"><label for="${id}">${esc(label)}</label>${own ? input : input.replace(/^<(input|select|textarea)/, `<$1 id="${id}"`)}</div>`;
};
// Money as a headline figure: the number large, the currency small beside it.
const bigMoney = (n) => new Intl.NumberFormat(LOC, { style: 'currency', currency: S.currency || 'EGP', maximumFractionDigits: 0 }).formatToParts(Number(n) || 0).map((p) => (p.type === 'currency' ? `<small>${esc(p.value.replace(/[\u200e\u200f]/g, ''))}</small>` : esc(p.value))).join('');
const inp = (name, value = '', attrs = '') => `<input name="${name}" value="${esc(value)}" ${attrs}>`;
const sel = (name, opts, value, label = '') => `<select name="${name}"${label ? ` aria-label="${label}"` : ''}>${opts.map((o) => { const [v, l] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}" ${String(v) === String(value ?? '') ? 'selected' : ''}>${esc(l)}</option>`; }).join('')}</select>`;
const dur = (min) => { const m = Math.round(min || 0); return m >= 60 ? `${Math.floor(m / 60)} س ${m % 60} د` : `${m} د`; };
const repairTypeSel = (value = '') => sel('repair_type', [['', '— اختار —'], ...(S.repair_types || []).map((x) => [x, x]), ...(value && !(S.repair_types || []).includes(value) ? [[value, value]] : [])], value);
const customInputs = (values = {}) => (S.ticket_custom_fields || []).map((k, i) => field(k, `<input data-custom="${esc(k)}" value="${esc(values[k] || '')}">`)).join('');
const readCustom = (root) => Object.fromEntries($$('[data-custom]', root).map((x) => [x.dataset.custom, x.value.trim()]).filter(([, v]) => v));
const PAY_METHODS = [['cash', 'كاش'], ['instapay', 'إنستاباي'], ['vodafone_cash', 'فودافون كاش'], ['card', 'فيزا / كارت'], ['transfer', 'تحويل بنكي'], ['other', 'طريقة تانية']];
const KINDS = [['part', 'قطعة غيار'], ['product', 'منتج للبيع'], ['service', 'خدمة / مصنعية']];
const ROLES = [['tech', 'فني'], ['cashier', 'كاشير'], ['manager', 'مدير'], ['admin', 'صاحب المحل']];
const PRIORITIES = [['low', 'مش مستعجل'], ['normal', 'عادي'], ['high', 'مهم'], ['urgent', 'مستعجل']];
const DEVICES = ['موبايل', 'تابلت', 'لابتوب', 'كمبيوتر', 'ساعة', 'بلايستيشن / إكس بوكس', 'أخرى'];
const NAMES = Object.fromEntries([...PAY_METHODS, ['store_credit', 'رصيد العميل'], ...KINDS, ['labor', 'مصنعية'], ...ROLES, ...PRIORITIES]);
const nameOf = (k) => NAMES[k] || k;
// Colour follows what the shop says a status means (Settings), so renamed statuses keep working.
function statusPill(s) {
  const c = [...S.cancelled_statuses, ...S.closed_statuses].includes(s) ? '' : S.ready_statuses.includes(s) ? 'ok' : S.notify_statuses.includes(s) ? 'warn' : s === S.ticket_statuses[0] ? 'brand' : '';
  return `<span class="pill ${c}">${esc(s)}</span>`;
}
const docPill = (map) => (s) => { const [l, c] = map[s] || [s, '']; return `<span class="pill ${c}">${esc(l)}</span>`; };
const INVOICE_STATES = { paid: ['مدفوعة', 'ok'], partial: ['مدفوع جزء', 'warn'], unpaid: ['غير مدفوعة', 'bad'], void: ['ملغية', ''], refunded: ['مرتجع', ''] };
const invoicePill = docPill(INVOICE_STATES);
const poPill = docPill({ draft: ['مسودة', ''], ordered: ['مطلوب', 'warn'], partial: ['وصل جزء', 'warn'], received: ['وصل', 'ok'], cancelled: ['ملغي', ''] });
// Opens WhatsApp with the message written; staff check it and press send.
const waLink = (w, label) => (w?.phone ? `<a class="btn sm wa" target="_blank" rel="noopener" href="https://wa.me/${esc(w.phone)}?text=${encodeURIComponent(w.text)}">${label}</a>` : '');
function printHTML(html, cls = '') {
  let p = document.getElementById('print-area');
  if (!p) { p = document.createElement('div'); p.id = 'print-area'; document.body.appendChild(p); }
  p.className = cls; p.innerHTML = html;
  setTimeout(() => window.print(), 50);
}

// ------------------------------------------------------------------ boot & auth
async function boot() {
  const st = await fetch('/api/status').then((r) => r.json());
  if (st.setup_required) return renderSetup(st);
  try { ME = await fetch('/api/me').then((r) => (r.ok ? r.json() : null)); } catch { ME = null; }
  if (!ME) return renderLogin(st.store_name);
  S = await GET('/settings');
  route();
}
function renderSetup(st = {}) {
  $('#app').innerHTML = `<div class="auth"><form class="card" id="f">
    <img class="word on-light" src="/brand/unifixer-word-light.svg" alt="Unifixer"><img class="word on-dark" src="/brand/unifixer-word-dark.svg" alt=""><h1>أهلًا بيك</h1><p class="muted">اعمل حساب صاحب المحل.</p>
    ${field('اسم المحل', inp('store_name', 'Unifixer', 'required'))}
    ${field('اسمك', inp('name', '', 'required autofocus'))}
    ${field('الإيميل', inp('email', '', 'type="email" required'))}
    ${field('الباسورد (8 حروف على الأقل)', inp('password', '', 'type="password" minlength="8" required'))}
    ${st.setup_code_required ? field('كود التركيب', inp('setup_code', '', 'required autocomplete="off"')) : ''}
    <label class="check" style="margin-bottom:14px"><input type="checkbox" name="sample_data"> ضيف بيانات تجريبية علشان أجرّب</label>
    <button class="btn primary" style="width:100%;justify-content:center">افتح المحل</button>
    <p class="small muted" style="margin-bottom:0">عنوان Unifixer ورقمه ومواعيده مكتوبين جاهزين، وتقدر تعدّلهم من الإعدادات.</p></form><div class="shot"></div></div>`;
  $('#f').onsubmit = act(async (e) => { await POST('/setup', { ...form(e.target), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone }); boot(); });
}
function renderLogin(name) {
  $('#app').innerHTML = `<div class="auth"><form class="card" id="f">
    <img class="word on-light" src="/brand/unifixer-word-light.svg" alt="Unifixer"><img class="word on-dark" src="/brand/unifixer-word-dark.svg" alt=""><h1>${name && name !== 'Unifixer' ? esc(name) : 'سجّل دخول'}</h1>
    ${field('الإيميل', inp('email', '', 'type="email" required autofocus'))}
    ${field('الباسورد', inp('password', '', 'type="password" required'))}
    <button class="btn primary" style="width:100%">دخول</button></form><div class="shot"></div></div>`;
  $('#f').onsubmit = act(async (e) => { await POST('/login', form(e.target)); boot(); });
}

// ------------------------------------------------------------------ router & layout
// [group, [link, label, who, optional screen]…]. Groups keep a long menu readable.
const NAV_GROUPS = [
  ['', [['#/', 'الرئيسية', 'tech']]],
  ['الصيانة', [['#/tickets', 'أوامر الصيانة', 'tech'], ['#/slots', 'أماكن الأجهزة', 'tech', 'slots'], ['#/appointments', 'المواعيد', 'tech'], ['#/prices', 'أسعار الصيانة', 'tech'], ['#/fits', 'توافق القطع', 'tech', 'fits']]],
  ['البيع والعملاء', [['#/pos', 'البيع', 'sell'], ['#/invoices', 'الفواتير', 'tech'], ['#/treasury', 'الخزنة', 'sell', 'treasury'], ['#/customers', 'العملاء', 'tech'], ['#/wanted', 'طلبات العملاء', 'tech', 'wanted'], ['#/followups', 'متابعة العملاء', 'tech', 'followup']]],
  ['المخزن', [['#/inventory', 'المخزون', 'tech'], ['#/purchase-orders', 'المشتريات', 'manager'], ['#/suppliers', 'الموردين', 'manager', 'suppliers']]],
  ['الإدارة', [['#/reports', 'التقارير', 'manager'], ['#/payroll', 'المرتبات', 'admin', 'payroll'], ['#/settings', 'الإعدادات', 'admin']]],
];
const allowed = (n) => isRole(n[2]) && (!n[3] || has(n[3]));
const ICONS = {
  '#/': 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', '#/tickets': 'M7 3h10v18H7zM10.5 18h3', '#/slots': 'M4 5h16v14H4zM4 12h16M10 8.5h4M10 15.5h4', '#/appointments': 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4', '#/prices': 'M4 4h8l8 8-8 8-8-8zM8 8h.01',
  '#/fits': 'M4 4h7v7H4zM13 13h7v7h-7zM15 4h5v5M9 20H4v-5', '#/pos': 'M3 4h3l2 11h10l2-8H7M9 20h.01M17 20h.01', '#/invoices': 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6', '#/treasury': 'M3 7h18v12H3zM3 11h18M16 15h2', '#/customers': 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21c0-4 4-6 8-6s8 2 8 6',
  '#/wanted': 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14M16 16l5 5', '#/followups': 'M4 5h16v11H10l-5 4v-4H4z', '#/inventory': 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9', '#/purchase-orders': 'M3 6h11v11H3zM14 10h4l3 3v4h-7M7 20h.01M17 20h.01', '#/suppliers': 'M4 21V9l6 4V9l6 4V4h4v17z',
  '#/reports': 'M5 20v-8M12 20V4M19 20v-11', '#/payroll': 'M3 6h18v12H3zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6', '#/settings': 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4', '#/tickets/new': 'M12 5v14M5 12h14',
};
const icon = (h) => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[h]}"/></svg>`;
const ROUTES = [
  [/^\/$/, pageDashboard], [/^\/tickets$/, pageTickets], [/^\/tickets\/new$/, pageNewTicket], [/^\/tickets\/(\d+)$/, pageTicket],
  [/^\/customers$/, pageCustomers], [/^\/customers\/(\d+)$/, pageCustomer], [/^\/inventory$/, pageInventory], [/^\/inventory\/(\d+)$/, pageItem],
  [/^\/prices$/, pagePrices], [/^\/pos$/, pagePOS], [/^\/invoices$/, pageInvoices], [/^\/invoices\/(\d+)$/, pageInvoice],
  [/^\/purchase-orders$/, pagePOs], [/^\/purchase-orders\/(\d+)$/, pagePO], [/^\/appointments$/, pageAppointments],
  [/^\/treasury$/, pageTreasury], [/^\/shifts\/(\d+)$/, pageShift], [/^\/slots$/, pageSlots], [/^\/customers\/(\d+)\/statement$/, pageStatement],
  [/^\/suppliers$/, pageSuppliers], [/^\/suppliers\/(\d+)$/, pageSupplier], [/^\/fits$/, pageFits], [/^\/payroll$/, pagePayroll], [/^\/wanted$/, pageWanted], [/^\/followups$/, pageFollowups],
  [/^\/reports$/, pageReports], [/^\/settings(?:\/(\w+))?$/, pageSettings],
];
window.addEventListener('hashchange', () => ME && route());
function shell() {
  if ($('#main')) return $('#main');
  $('#app').innerHTML = `<div class="shell">
    <aside class="side" id="side"><a class="logo" href="#/"><img src="/brand/unifixer-word-dark.svg" alt="Unifixer"></a>
      <nav aria-label="القايمة">${NAV_GROUPS.map(([g, list]) => [g, list.filter(allowed)]).filter(([, list]) => list.length).map(([g, list]) => (g ? `<div class="nav-h">${g}</div>` : '') + list.map(([h, l]) => `<a href="${h}">${icon(h)}${l}</a>`).join('')).join('')}</nav>
      <div class="foot"><div><b>${esc(ME.name)}</b> · ${esc(nameOf(ME.role))}</div>
        <div class="row" style="margin-top:6px"><button class="btn sm" id="clock">${ME.clocked_in ? 'انصراف' : 'حضور'}</button><a href="#" id="logout">خروج</a></div>
        <div style="margin-top:10px"><a href="https://openrepairpos.com" target="_blank" rel="noopener">مبني على OpenRepairPOS</a></div></div>
    </aside><main id="main"></main>
    <nav class="tabbar" aria-label="تنقل سريع">${[['#/', 'الرئيسية'], ['#/tickets', 'الأوامر'], ['#/tickets/new', 'استلام'], isRole('sell') ? ['#/pos', 'البيع'] : ['#/inventory', 'المخزون'], ['#/customers', 'العملاء']].map(([h, l]) => `<a href="${h}"${h.endsWith('new') ? ' class="hot"' : ''}>${icon(h)}<span>${l}</span></a>`).join('')}</nav></div>`;
  drawTimerBadge();
  $('#logout').onclick = act(async () => { await POST('/logout'); ME = null; boot(); });
  $('#clock').onclick = act(async (e) => { const r = await POST('/clock/' + (ME.clocked_in ? 'out' : 'in')); ME.clocked_in = r.clocked_in; $('#clock').textContent = r.clocked_in ? 'انصراف' : 'حضور'; toast(r.clocked_in ? 'اتسجّل الحضور' : 'اتسجّل الانصراف'); });
  return $('#main');
}
function refreshLogo() { document.title = S.store_name; }
function drawTimerBadge() {
  let b = $('#timer-badge');
  if (!b) { b = document.createElement('a'); b.id = 'timer-badge'; b.className = 'pill ok'; b.style.cssText = 'display:block;margin:10px 10px 0;text-align:center'; $('.side nav')?.after(b); }
  const r = ME.running_timer;
  b.hidden = !r;
  if (r) { b.href = '#/tickets/' + r.ticket_id; b.textContent = `⏱ عدّاد شغال · ${r.number}`; }
}
async function route() {
  const path = location.hash.replace(/^#/, '').split('?')[0] || '/';
  const need = [[/^\/(settings|payroll)/, 'admin'], [/^\/suppliers/, 'manager'], [/^\/reports/, 'manager'], [/^\/purchase-orders/, 'manager'], [/^\/(pos|treasury|shifts)/, 'sell'], [/statement$/, 'sell']].find(([re]) => re.test(path))?.[1];
  const main = shell();
  $('#side').classList.remove('open');
  clearInterval(route.live); clearTimeout(route.wait);
  $$('.side nav a, .tabbar a').forEach((a) => { const h = a.getAttribute('href'); const on = h === '#' + (a.closest('.tabbar') && path === '/tickets/new' ? path : path.match(/^\/[\w-]*/)?.[0] || '/'); a.classList.toggle('on', on); on ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'); });
  $('.side nav a.on')?.scrollIntoView({ block: 'nearest' });
  if (need && !isRole(need)) { main.innerHTML = pageTop('مفيش صلاحية') + `<div class="card empty">الصفحة دي محتاجة صلاحية ${need === 'sell' ? 'كاشير' : nameOf(need)}. كلّم صاحب المحل لو محتاجها.</div>`; return; }
  for (const [re, fn] of ROUTES) {
    const m = path.match(re);
    if (m) {
      // Grey blocks only if the page is slow, so quick pages don't flash.
      main.innerHTML = ''; main.classList.remove('enter');
      route.wait = setTimeout(() => { if (!main.innerHTML) main.innerHTML = '<div class="skel" role="status" aria-label="بيحمّل"><i></i><i></i><i></i><i></i></div>'; }, 200);
      try { await fn(main, ...m.slice(1)); clearTimeout(route.wait); window.scrollTo(0, 0); main.classList.add('enter'); setTimeout(() => main.classList.remove('enter'), 900); countUp(main); } catch (e) { if (e.message !== 'Signed out') main.innerHTML = `<div class="card empty">${esc(e.message)}</div>`; }
      return;
    }
  }
  main.innerHTML = '<div class="card empty">الصفحة مش موجودة</div>';
}
const pageTop = (title, actions = '') => `<div class="top"><div class="row"><button class="btn sm menu-btn" data-action="menu" aria-label="القايمة">☰</button><h1>${title}</h1></div><div class="actions">${actions}</div></div>`;

// ------------------------------------------------------------------ motion
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const lastShown = new Map(); // figure → value on screen before, so a change runs from the old number to the new one
// Runs headline figures up to their value. The real number is in the page first; if animation is off or fails, it simply stays.
function countUp(root) {
  $$('.stat .n', root).forEach((box) => {
    const node = [...box.childNodes].find((n) => n.nodeType === 3 && /\d/.test(n.data)); const label = box.parentElement.textContent.replace(/[\d,.]/g, '');
    const m = node?.data.match(/^([^\d]*)([\d,]+)([^\d,]*)$/); if (!m) return;
    const to = Number(m[2].replace(/,/g, '')); const key = location.hash + label; const from = lastShown.get(key) ?? 0;
    lastShown.set(key, to);
    if (from === to || calm()) return;
    if (from) { box.classList.add('changed'); setTimeout(() => box.classList.remove('changed'), 1400); }
    const start = performance.now(); const time = Math.min(1100, 450 + Math.abs(to - from) * 12); const full = node.data;
    const step = (t) => { const k = Math.min(1, Math.max(0, (t - start) / time)); node.data = k === 1 ? full : m[1] + Math.round(from + (to - from) * (1 - (1 - k) ** 3)).toLocaleString('en') + m[3]; if (k < 1 && node.isConnected) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  });
}
const daysText = (n) => (n === 1 ? 'يوم' : n === 2 ? 'يومين' : n <= 10 ? `${n} أيام` : `${n} يوم`);
const lateText = (due) => { const n = Math.round((Date.parse(today()) - Date.parse(due)) / 864e5); return n > 0 ? `متأخر ${daysText(n)}` : d(due); };
const hashQuery = () => new URLSearchParams(location.hash.split('?')[1] || '');

// ------------------------------------------------------------------ dashboard
async function pageDashboard(el) {
  let x = await GET('/dashboard');
  drawDashboard(el, x);
  // Stays current while it is open: another person's sale or status change moves the numbers here too.
  route.live = setInterval(async () => {
    if (document.hidden || !$('#modal').hidden || el.contains(document.activeElement)) return;
    try { const y = await api('GET', '/dashboard'); if (!$('.band', el) || JSON.stringify(y) === JSON.stringify(x)) return; x = y; drawDashboard(el, x); countUp(el); } catch { /* offline for a moment: keep the last figures */ }
  }, 30000);
}
function weekChart(week) {
  const top = Math.max(...week.map((w) => w.amount), 0); const total = week.reduce((a, w) => a + w.amount, 0);
  const name = (day, o) => new Date(day + 'T12:00').toLocaleDateString(LOC, o);
  return `<div class="card"><div class="row" style="justify-content:space-between"><h2>مبيعات آخر 7 أيام</h2><b>${money(total)}</b></div>
    ${top > 0 ? `<div class="week" role="list">${week.map((w, i) => { const now = i === week.length - 1; return `<div class="day ${now ? 'now' : ''}" role="listitem" tabindex="0" aria-label="${esc(name(w.day, { weekday: 'long' }))}: ${esc(money(w.amount))}"><span class="tip">${money(w.amount)}</span><div class="col"><i style="height:${Math.max(w.amount > 0 ? 3 : 0, (Math.max(0, w.amount) / top) * 100)}%;animation-delay:${i * 60}ms"></i></div><span class="small">${now ? 'النهارده' : esc(name(w.day, { weekday: 'long' }))}</span></div>`; }).join('')}</div>` : '<div class="muted">مفيش مبيعات في آخر 7 أيام.</div>'}</div>`;
}
function drawDashboard(el, x) {
  const most = Math.max(1, ...x.by_status.map((s) => s.n)); const hour = new Date().getHours();
  el.innerHTML = pageTop(`${hour < 12 ? 'صباح الخير' : 'مساء الخير'} <span class="date">${new Date().toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' })}</span>`, `<a class="btn primary" href="#/tickets/new">+ استلام جهاز</a>${isRole('sell') ? '<a class="btn" href="#/pos">بيع جديد</a>' : ''}`) + `
  <div class="band">
    <a class="card stat" href="#/tickets"><div class="n">${x.open_tickets}</div><div class="l">أجهزة في المحل</div></a>
    <a class="card stat ${x.overdue ? 'alert' : ''}" href="#/tickets?late=1"><div class="n">${x.overdue}</div><div class="l">متأخر</div></a>
    <a class="card stat" href="#/tickets?status=${encodeURIComponent(S.ready_statuses[0] || '')}"><div class="n">${x.ready_for_pickup}</div><div class="l">جاهز للاستلام</div></a>
    <a class="card stat" href="#/invoices?from=${x.today}&to=${x.today}"><div class="n">${bigMoney(x.today_revenue)}</div><div class="l">مبيعات النهارده</div></a>
  </div>
  <div class="grid ${x.week ? 'g2' : ''} dash" style="margin-top:14px">${x.week ? weekChart(x.week) : ''}
    <div class="card"><h2>الأجهزة ماشية فين</h2>${x.by_status.map((s, i) => `<a class="stage" href="#/tickets?status=${encodeURIComponent(s.status)}"><span>${esc(s.status)}</span><span class="track"><i class="${S.ready_statuses.includes(s.status) ? 'ready' : ''}" style="width:${(s.n / most) * 100}%;animation-delay:${i * 70}ms"></i></span><b>${s.n}</b></a>`).join('') || '<div class="muted">مفيش أجهزة مفتوحة.</div>'}</div></div>
  <div class="split" style="margin-top:14px">
    <div class="card"><h2>الأجهزة المفتوحة</h2>${ticketTable(x.recent)}<div style="margin-top:8px"><a href="#/tickets">كل أوامر الصيانة ←</a></div></div>
    <div class="grid">
      ${x.my_commission ? `<div class="card stat"><div class="n">${bigMoney(x.my_commission)}</div><div class="l">عمولتك الشهر ده</div></div>` : ''}
      <div class="card"><h2>مواعيد النهارده</h2>${x.today_appointments.length ? x.today_appointments.map((a) => `<div class="note"><b>${esc(a.starts_at.slice(11, 16))}</b> ${esc(a.title)}<div class="small muted">${esc(a.customer_name || '')} ${ltr(a.customer_phone || '')}</div></div>`).join('') : '<div class="muted">مفيش مواعيد.</div>'}</div>
      <div class="card"><h2>قرب يخلص (${x.low_stock.length})</h2>
        ${x.low_stock.slice(0, 6).map((i) => `<div class="row" style="justify-content:space-between;margin:6px 0"><span>${esc(i.name)}</span><span class="pill bad">باقي &lrm;${i.stock}</span></div>`).join('') || '<div class="muted">المخزون تمام.</div>'}
        ${x.low_stock.length && isRole('manager') ? `<div style="margin-top:10px"><a class="btn sm primary" href="#/purchase-orders">اطلب النواقص</a></div>` : ''}</div>
    </div>
  </div>`;
  bindRows(el);
}
function ticketTable(rows) {
  if (!rows.length) return '<div class="empty">مفيش أوامر صيانة.</div>';
  return `<div class="table-wrap"><table class="tickets"><tr><th>الأمر</th><th>العميل</th><th>الجهاز</th><th>الحالة</th><th>التسليم</th><th>الفني</th></tr>
    ${rows.map((t) => `<tr class="click ${t.overdue ? 'overdue' : ''}" data-href="#/tickets/${t.id}"><td class="mono">${esc(t.number)}</td><td>${esc(t.customer_name)}<div class="small muted">${ltr(t.customer_phone)}</div></td>
      <td>${esc([t.brand, t.model].join(' ').trim() || t.device_type)}${t.warranty_of ? ' <span class="pill warn">راجع ضمان</span>' : ''}<div class="small muted">${esc((t.issue || '').slice(0, 60))}${t.place ? ` · مكانه ${ltr(t.place)}` : ''}</div></td><td>${statusPill(t.status)}</td>
      <td>${t.overdue ? `<span class="pill bad">${lateText(t.due_date)}</span>` : d(t.due_date)}</td><td>${esc(t.assigned_name || '')}</td></tr>`).join('')}</table></div>`;
}
const bindRows = (el) => $$('tr[data-href]', el).forEach((tr) => {
  tr.tabIndex = 0; tr.onclick = () => (location.hash = tr.dataset.href);
  tr.onkeydown = (e) => { if (e.key === 'Enter') tr.click(); };
});
// One way to change a status, from the ticket page and the board: it stops the two costly mistakes,
// parts lost on a cancelled job and a device handed over before it is paid for.
async function changeStatus(id, status) {
  const t = await GET('/tickets/' + id);
  if (t.status === status) return false;
  const cancelled = S.cancelled_statuses.includes(status);
  let back = [];
  if (cancelled && !t.invoice_id) {
    const parts = t.items.filter((i) => i.item_id && i.kind === 'part');
    if (parts.length && confirm(`القطع دي متسجّلة على الأمر:\n${parts.map((i) => `${i.description} × ${i.qty}`).join('\n')}\n\nترجع للمخزون؟ اختار "إلغاء" لو اتركّبت أو تلفت.`)) back = parts;
  } else if (!cancelled && S.closed_statuses.includes(status)) {
    if (!t.invoice_id) { if (!t.warranty_of && !confirm('الأمر ده مالوش فاتورة لسه. تقفله من غير فاتورة؟')) return false; } else {
      const inv = await GET('/invoices/' + t.invoice_id);
      if (inv.balance > 0 && !confirm(`لسه باقي ${money(inv.balance)} على العميل. تسلّم الجهاز من غير ما يدفع؟`)) return false;
    }
  }
  await PUT('/tickets/' + id, { status });
  for (const i of back) await DEL(`/tickets/${id}/items/${i.id}`);
  if (cancelled && t.deposit_total > 0) alert(`العميل له عربون ${money(t.deposit_total)}. رجّعه له، وبعدين شيله من صفحة الأمر.`);
  return true;
}

// ------------------------------------------------------------------ tickets
async function pageTickets(el) {
  const view = localStorage.getItem('orp_ticket_view') || 'list';
  const users = await GET('/users'); const q0 = hashQuery();
  el.innerHTML = pageTop('أوامر الصيانة', `<a class="btn primary" href="#/tickets/new">+ استلام جهاز</a>`) + `
    <div class="card" style="margin-bottom:14px"><form class="row" id="flt">
      <input class="grow" name="q" aria-label="بحث" placeholder="ابحث برقم الأمر أو العميل أو الموبايل أو IMEI…" autofocus>
      ${sel('status', [['', 'كل الحالات'], ...S.ticket_statuses], q0.get('status') || '', 'الحالة')}
      ${sel('assigned_to', [['', 'كل الفنيين'], ...users.map((u) => [u.id, u.name])], '', 'الفني')}
      <label class="check"><input type="checkbox" name="open" checked> المفتوح بس</label><label class="check"><input type="checkbox" name="late" ${q0.get('late') ? 'checked' : ''}> المتأخر بس</label>
      <span class="row"><button type="button" class="btn sm ${view === 'list' ? 'primary' : ''}" data-v="list">قايمة</button><button type="button" class="btn sm ${view === 'kanban' ? 'primary' : ''}" data-v="kanban">لوحة</button></span>
    </form></div><div id="res"></div>`;
  const load = async () => {
    const f = form($('#flt'));
    const qs = new URLSearchParams({ q: f.q, status: f.status, open: f.open ? '1' : '' });
    if (f.assigned_to) qs.set('assigned_to', f.assigned_to);
    const rows = (await GET('/tickets?' + qs)).filter((r) => !f.late || r.overdue);
    const v = localStorage.getItem('orp_ticket_view') || 'list';
    $('#res').innerHTML = v === 'kanban' ? kanban(rows) : `<div class="card">${ticketTable(rows)}</div>`;
    bindRows(el);
    if (v === 'kanban') bindKanban(load);
  };
  let t; $('#flt').oninput = () => { clearTimeout(t); t = setTimeout(load, 200); };
  $('#flt').onsubmit = (e) => e.preventDefault();
  $$('[data-v]', el).forEach((b) => (b.onclick = () => { localStorage.setItem('orp_ticket_view', b.dataset.v); $$('[data-v]', el).forEach((x) => x.classList.toggle('primary', x === b)); load(); }));
  load();
}
function kanban(rows) {
  const statuses = S.ticket_statuses.filter((s) => !S.closed_statuses.includes(s) || rows.some((r) => r.status === s));
  return `<div class="kanban">${statuses.map((s) => { const list = rows.filter((r) => r.status === s); return `<div class="lane" data-status="${esc(s)}"><h3><span>${esc(s)}</span><span>${list.length}</span></h3>
    ${list.map((t) => `<div class="kcard ${t.overdue ? 'overdue' : ''}" draggable="true" data-id="${t.id}"><div class="row" style="justify-content:space-between"><a class="mono" href="#/tickets/${t.id}">${esc(t.number)}</a><span class="small muted">${d(t.due_date)}</span></div>
      <div><b>${esc([t.brand, t.model].join(' ').trim())}</b></div><div class="small muted">${esc(t.customer_name)} · ${esc((t.issue || '').slice(0, 40))}</div></div>`).join('')}</div>`; }).join('')}</div>`;
}
function bindKanban(reload) {
  $$('.kcard').forEach((c) => (c.ondragstart = (e) => e.dataTransfer.setData('text', c.dataset.id)));
  $$('.lane').forEach((l) => {
    l.ondragover = (e) => { e.preventDefault(); l.classList.add('drop'); };
    l.ondragleave = () => l.classList.remove('drop');
    l.ondrop = act(async (e) => { e.preventDefault(); l.classList.remove('drop'); if (await changeStatus(e.dataTransfer.getData('text'), l.dataset.status)) toast('الحالة اتغيّرت'); reload(); });
  });
}

function customerPicker(container, onPick) {
  container.innerHTML = `<div class="row"><input class="grow" id="cq" aria-label="بحث عن عميل" placeholder="ابحث بالاسم أو الموبايل…" autocomplete="off"><button type="button" class="btn" id="cnew">+ عميل جديد</button></div><div id="cres"></div>`;
  let t;
  $('#cq', container).oninput = (e) => { clearTimeout(t); t = setTimeout(async () => {
    const q = e.target.value.trim(); if (!q) return ($('#cres', container).innerHTML = '');
    const rows = await GET('/customers?q=' + encodeURIComponent(q));
    $('#cres', container).innerHTML = rows.length ? `<table>${rows.slice(0, 8).map((c) => `<tr class="click" data-id="${c.id}"><td>${esc(c.first_name)} ${esc(c.last_name)}</td><td>${ltr(c.phone)}</td><td class="muted">${esc(c.email)}</td></tr>`).join('')}</table>` : '<div class="muted small" style="padding:8px">مش موجود. أضفه كعميل جديد.</div>';
    $$('tr[data-id]', container).forEach((tr) => (tr.onclick = () => onPick(rows.find((c) => c.id == tr.dataset.id))));
  }, 200); };
  $('#cnew', container).onclick = () => editCustomer(null, onPick, $('#cq', container).value);
}
function editCustomer(c, done, prefill = '') {
  prefill = latinDigits(prefill);
  const isPhone = /^[\d\s()+-]+$/.test(prefill);
  const m = modal(`<h2>${c ? 'تعديل بيانات العميل' : 'عميل جديد'}</h2><form id="cf"><div class="grid g2">
    ${field('الاسم', inp('first_name', c?.first_name || (!isPhone ? prefill.split(' ')[0] : ''), 'required autofocus'))}${field('اسم العيلة', inp('last_name', c?.last_name || (!isPhone ? prefill.split(' ').slice(1).join(' ') : '')))}
    ${field('الموبايل', inp('phone', c?.phone || (isPhone ? prefill : ''), 'type="tel"'))}${field('الإيميل', inp('email', c?.email, 'type="email"'))}
    ${field('الشركة', inp('company', c?.company))}${field('العنوان', inp('address', c?.address))}</div>
    ${field('ملاحظات', `<textarea name="notes">${esc(c?.notes)}</textarea>`)}
    ${has('dealers') && isRole('manager') ? `<label class="check" style="margin-bottom:12px"><input type="checkbox" name="dealer" ${c?.dealer ? 'checked' : ''}> تاجر (بياخد سعر التجار)</label>` : ''}
    ${has('credit') && isRole('manager') ? `<div class="grid g2"><label class="check"><input type="checkbox" name="credit_allowed" ${c?.credit_allowed ? 'checked' : ''}> مسموح له يشتري بالآجل</label>${field('حد المديونية (0 = من غير حد)', inp('credit_limit', c?.credit_limit || 0, 'type="number" min="0" step="0.01"'))}</div>` : ''}
    <div class="row"><button class="btn primary">حفظ</button><button type="button" class="btn" data-action="close-modal">رجوع</button></div></form>`);
  $('#cf', m).onsubmit = act(async (e) => { const ph = latinDigits(form(e.target).phone).replace(/\D/g, ''); if (!c && ph.length >= 10) { const same = (await GET('/customers?q=' + ph))[0]; if (same && confirm(`الرقم ده متسجّل باسم ${same.first_name} ${same.last_name}. تستخدم نفس العميل؟`)) { closeModal(); return done(same); } } const r = c ? await PUT('/customers/' + c.id, form(e.target)) : await POST('/customers', form(e.target)); closeModal(); done(r); });
}

async function pageNewTicket(el) {
  const [users, prices, places] = await Promise.all([GET('/users'), GET('/prices'), freePlaces()]);
  let customer = null;
  const pre = new URLSearchParams(location.hash.split('?')[1] || '');
  if (pre.get('customer')) customer = await GET('/customers/' + pre.get('customer'));
  el.innerHTML = pageTop('استلام جهاز') + `<form id="tf"><div class="split"><div class="grid">
    <div class="card"><h2>العميل</h2><div id="cust"></div></div>
    <div class="card"><h2>الجهاز</h2>
      ${prices.length ? field('اختيار سريع من قايمة الأسعار', `<select id="pp"><option value="">اختار صيانة من القايمة والباقي بيتملي لوحده</option>${prices.map((p) => `<option value="${p.id}">${esc(p.brand)} ${esc(p.model)} – ${esc(p.repair)} (${money(p.price)})</option>`).join('')}</select>`) : ''}
      <div class="grid g3">
      ${field('النوع', sel('device_type', DEVICES, DEVICES[0]))}
      ${field('الماركة', inp('brand', '', 'list="brands" placeholder="Samsung"'))}${field('الموديل', inp('model', '', 'placeholder="Galaxy A54"'))}
      ${field('IMEI / سيريال', inp('serial'))}${field('الباسورد / النقشة', inp('passcode'))}${field('الأولوية', sel('priority', PRIORITIES, 'normal'))}</div>
      <datalist id="brands">${['Samsung', 'Apple', 'Oppo', 'Xiaomi', 'Redmi', 'Realme', 'Vivo', 'Infinix', 'Tecno', 'Honor', 'Huawei', 'Nokia', 'Motorola', 'OnePlus', 'Dell', 'HP', 'Lenovo'].map((b) => `<option value="${b}">`).join('')}</datalist>
      ${(S.ticket_custom_fields || []).length ? `<div class="grid g3">${customInputs()}</div>` : ''}
      ${field('المشكلة حسب كلام العميل', '<textarea name="issue" required></textarea>')}
    </div>
    <div class="card"><div class="row" style="justify-content:space-between;margin-bottom:10px"><div><h2 style="margin:0">فحص الجهاز قبل الصيانة</h2><div class="small muted">علّم على اللي شغال. اللي من غير علامة بيتسجّل إنه فيه مشكلة.</div></div><button type="button" class="btn sm" id="allok">علّم الكل</button></div><div class="checks">${S.checklist.map((c, i) => `<label class="check"><input type="checkbox" name="chk_${i}"> ${esc(c)}</label>`).join('')}</div></div>
  </div><div class="grid">
    <div class="card"><h2>الشغل</h2>
      ${field('نوع الصيانة', repairTypeSel())}
      ${field('السعر المتوقع', inp('estimate', '', 'type="number" step="0.01" min="0"'))}
      ${isRole('sell') ? `<div class="grid g2">${field('العربون', inp('deposit', '', 'type="number" step="0.01" min="0" placeholder="0.00"'))}${field('طريقة الدفع', sel('deposit_method', PAY_METHODS, 'cash'))}</div>` : ''}
      ${places ? field('مكان الجهاز', sel('place', [['', 'من غير مكان'], ...places], '')) : ''}
      ${field('ميعاد التسليم', inp('due_date', localDate(new Date(), 1), 'type="date"'))}
      ${field('الفني المسؤول', sel('assigned_to', [['', 'من غير فني'], ...users.filter((u) => u.active).map((u) => [u.id, u.name])], ''))}
      ${field('الضمان (أيام)', inp('warranty_days', S.default_warranty_days, 'type="number" min="0"'))}
      <button class="btn primary hot" style="width:100%">سجّل الجهاز</button>
    </div></div></div></form>`;
  const showCustomer = (c) => {
    customer = c;
    $('#cust').innerHTML = `<div class="row" style="justify-content:space-between"><div><b>${esc(c.first_name)} ${esc(c.last_name)}</b><div class="muted small">${ltr(c.phone)} ${esc(c.email)}</div></div><button type="button" class="btn sm" id="chg">تغيير</button></div>`;
    $('#chg').onclick = () => customerPicker($('#cust'), showCustomer);
  };
  $('#allok').onclick = () => { const b = $$('[name^=chk_]', el); const on = b.some((x) => !x.checked); b.forEach((x) => (x.checked = on)); };
  customer ? showCustomer(customer) : customerPicker($('#cust'), showCustomer);
  if ($('#pp')) $('#pp').onchange = (e) => {
    const p = prices.find((x) => x.id == e.target.value);
    if (!p) { const f = $('#tf'); delete f.dataset.price; delete f.dataset.priceItem; delete f.dataset.priceDesc; return; }
    const f = $('#tf'); f.brand.value = p.brand; f.model.value = p.model; f.estimate.value = p.price; f.warranty_days.value = p.warranty_days;
    const rt = (S.repair_types || []).find((x) => x.toLowerCase() === p.repair.toLowerCase()) || (S.repair_types || []).find((x) => fold(p.repair).includes(fold(x)));
    if (rt) f.repair_type.value = rt;
    if (!f.issue.value) f.issue.value = p.repair; f.dataset.priceItem = p.item_id || ''; f.dataset.priceDesc = `${p.repair} – ${p.brand} ${p.model}`; f.dataset.price = p.price;
  };
  $('#tf').onsubmit = act(async (e) => {
    if (!customer) throw new Error('اختار العميل أو أضف عميل جديد الأول');
    const f = form(e.target);
    const pre_checklist = {}; S.checklist.forEach((c, i) => (pre_checklist[c] = !!f['chk_' + i]));
    const items = e.target.dataset.price ? [{ description: e.target.dataset.priceDesc, unit_price: Number(e.target.dataset.price), kind: 'labor' }] : [];
    // If the price-list entry is linked to a part, reserve it; the repair price covers part + labor.
    if (e.target.dataset.priceItem) items[0] = { item_id: Number(e.target.dataset.priceItem), description: e.target.dataset.priceDesc, unit_price: Number(e.target.dataset.price) };
    const t = await POST('/tickets', { customer_id: customer.id, device_type: f.device_type, brand: f.brand, model: f.model, serial: f.serial, passcode: f.passcode, priority: f.priority, issue: f.issue, estimate: f.estimate || 0, due_date: f.due_date, assigned_to: f.assigned_to ? Number(f.assigned_to) : null, warranty_days: f.warranty_days, pre_checklist, items, repair_type: f.repair_type, custom: readCustom(e.target), place: f.place || '', deposit: f.deposit ? { amount: f.deposit, method: f.deposit_method } : null });
    toast('اتسجّل أمر الصيانة ' + t.number);
    location.hash = '#/tickets/' + t.id;
  });
}

async function pageTicket(el, id) {
  const [t, users, places] = await Promise.all([GET('/tickets/' + id), GET('/users'), freePlaces()]);
  const canReturn = t.delivered_at && (t.in_warranty || isRole('manager'));
  const trackUrl = `${S.public_url ? S.public_url.replace(/\/$/, '') : location.origin}/track/${t.tracking_code}`;
  const chk = (obj) => Object.keys(obj).length ? Object.entries(obj).map(([k, v]) => `<span class="pill ${v ? 'ok' : 'bad'}">${v ? '✓' : '✗'} ${esc(k)}</span>`).join(' ') : '<span class="muted">ما اتسجّلش</span>';
  el.innerHTML = pageTop(`أمر صيانة <span class="mono">${esc(t.number)}</span> ${statusPill(t.status)}`, `
      <button class="btn" id="plabel">اطبع ليبل</button><button class="btn" id="preceipt">اطبع إيصال</button>
      ${t.invoice_id ? `<a class="btn primary" href="#/invoices/${t.invoice_id}">افتح الفاتورة</a>` : isRole('sell') && !t.warranty_of ? '<button class="btn primary" id="inv">اعمل فاتورة</button>' : ''}${canReturn ? '<button class="btn" id="wret">الجهاز رجع ضمان</button>' : ''}`) + `
  ${t.original ? `<div class="card note-new" style="margin-bottom:14px">راجع ضمان من <a href="#/tickets/${t.original.id}">${esc(t.original.number)}</a>${t.original.warranty_until ? `، والضمان لحد ${d(t.original.warranty_until)}` : ''}. الإصلاح ده من غير حساب.</div>` : ''}
  ${t.returns.length ? `<div class="card note-new" style="margin-bottom:14px">الجهاز رجع ضمان: ${t.returns.map((r) => `<a href="#/tickets/${r.id}">${esc(r.number)}</a> ${statusPill(r.status)}`).join(' ')}</div>` : ''}
  <div class="split ticket"><div class="grid">
    <div class="card"><div class="row" style="justify-content:space-between;align-items:flex-start"><div>
      <h2>${esc([t.brand, t.model].join(' ').trim() || t.device_type)}</h2><div class="muted">${esc(t.device_type)} · IMEI / سيريال <span class="mono">${esc(t.serial || '—')}</span>${t.passcode ? ` · الباسورد <span class="mono">${esc(t.passcode)}</span>` : ''}</div>
      <p>${esc(t.issue)}</p>
      ${t.repair_type ? `<span class="pill brand">${esc(t.repair_type)}</span> ` : ''}${Object.entries(t.custom || {}).map(([k, v]) => `<span class="pill">${esc(k)}: ${esc(v)}</span>`).join(' ')}</div><button class="btn sm" id="edit">تعديل</button></div>
      <h3 style="margin-top:14px">الفحص قبل الصيانة</h3><div>${chk(t.pre_checklist)}</div>
      <h3 style="margin-top:10px">الفحص بعد الصيانة</h3><div>${chk(t.post_checklist)} <button class="btn sm" id="post">سجّل</button></div>
    </div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2>القطع والمصنعية</h2><div class="row">${has('fits') && t.model ? `<a class="btn sm" href="#/fits?q=${encodeURIComponent(t.model)}">القطع المتوافقة</a>` : ''}<button class="btn sm" id="addpart">+ قطعة</button><button class="btn sm" id="addlabor">+ مصنعية</button></div></div>
      ${t.items.length ? `<table><tr><th>البيان</th><th class="right">الكمية</th><th class="right">السعر</th><th></th></tr>${t.items.map((i) => `<tr><td>${esc(i.description)} <span class="pill">${esc(nameOf(i.kind))}</span></td><td class="right">${i.qty}</td><td class="right">${money(i.qty * i.unit_price)}</td><td class="right">${t.invoice_id ? '' : `<button class="btn sm danger" data-rm="${i.id}">✕</button>`}</td></tr>`).join('')}
        <tr><td colspan="2"><b>${S.tax_rate ? 'الإجمالي (قبل الضريبة)' : 'الإجمالي'}</b></td><td class="right"><b>${money(t.items_total)}</b></td><td></td></tr></table>` : `<div class="muted">مفيش قطع أو مصنعية لسه. السعر المتوقع: ${money(t.estimate)}</div>`}
    </div>
    <div class="card"><h2>ملاحظات</h2><form id="nf"><textarea name="body" aria-label="ملاحظة" placeholder="اكتب ملاحظة…" required></textarea>
      <div class="row" style="margin-top:6px">${sel('type', [['internal', 'داخلية (للمحل بس)'], ['diagnostic', 'تظهر للعميل']], 'internal', 'مين يشوفها')}<button class="btn primary">أضف</button></div></form>
      <div class="notes" style="margin-top:10px">${t.notes.map((n) => `<div class="note ${n.type === 'system' ? 'system' : ''}"><div class="meta">${dt(n.created_at)} · ${esc(n.user_name || 'النظام')} ${n.type === 'diagnostic' ? '<span class="pill brand">ظاهرة للعميل</span>' : n.type === 'internal' ? '<span class="pill">داخلية</span>' : ''}</div>${esc(n.body)}</div>`).join('')}</div>
    </div>
  </div><div class="grid">
    <div class="card status-card"><h2>المتابعة</h2>${field('الحالة', sel('status', S.ticket_statuses, t.status))}
      ${field('الفني المسؤول', sel('assigned_to', [['', 'من غير فني'], ...users.map((u) => [u.id, u.name])], t.assigned_to || ''))}
      ${field('ميعاد التسليم', inp('due_date', t.due_date || '', 'type="date"'))}
      ${places ? field('مكان الجهاز', sel('place', [['', 'من غير مكان'], ...(t.place && !places.includes(t.place) ? [t.place] : []), ...places], t.place)) : ''}
      <div class="small muted">العميل بيتبلّغ عند: ${esc(S.notify_statuses.join('، '))}</div></div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2>وقت الشغل</h2><b>${dur(t.minutes_total)}</b></div>
      ${(() => { const mine = t.time.find((x) => !x.stopped_at && x.user_id === ME.id); return mine ? `<button class="btn danger" id="tstop" style="width:100%;justify-content:center">■ وقّف العدّاد (بدأ ${new Date(mine.started_at).toLocaleTimeString(LOC, { hour: '2-digit', minute: '2-digit' })})</button>` : `<button class="btn primary" id="tstart" style="width:100%;justify-content:center">▶ شغّل العدّاد</button>`; })()}
      <div class="small" style="margin-top:8px">${t.time.slice(0, 6).map((x) => `<div class="row" style="justify-content:space-between"><span>${esc(x.user_name)} · ${d(x.started_at)}</span><span>${x.stopped_at ? dur(x.minutes) : '<span class="pill ok">شغال</span>'}</span></div>`).join('')}</div>
      <button class="btn sm" id="tadd" style="margin-top:6px">+ أضف وقت</button></div>
    <div class="card"><div class="row" style="justify-content:space-between"><h2>العربون</h2><b>${money(t.deposits.reduce((a, x) => a + x.amount, 0))}</b></div>
      ${t.deposits.length ? t.deposits.map((x) => `<div class="row small" style="justify-content:space-between"><span>${d(x.created_at)} · ${esc(nameOf(x.method))}${x.reference ? ' · ' + esc(x.reference) : ''}</span><span>${money(x.amount)} ${x.invoice_id ? '<span class="pill ok">اتخصم</span>' : isRole('manager') ? `<button class="btn sm danger" data-dep="${x.id}">✕</button>` : ''}</span></div>`).join('') : '<div class="muted small">مفيش عربون.</div>'}
      ${t.invoice_id || !isRole('sell') ? '' : '<button class="btn sm" id="dadd" style="margin-top:8px">+ استلم عربون</button>'}
      <div class="small muted" style="margin-top:6px">العربون بيتخصم لوحده من الفاتورة.</div></div>
    <div class="card"><h2>العميل</h2><a href="#/customers/${t.customer_id}"><b>${esc(t.customer_name)}</b></a><div class="muted">${ltr(t.customer_phone)}<br>${esc(t.customer_email)}</div>
      ${waLink(t.whatsapp, 'ابعت الحالة على واتساب') || '<div class="small muted">رقم الموبايل مش صالح لواتساب.</div>'}
      <div class="hr"></div><h3>لينك المتابعة</h3><div class="code">${esc(trackUrl)}</div><div class="row" style="margin-top:6px"><button class="btn sm" id="copy">انسخ</button><a class="btn sm" target="_blank" href="${esc(trackUrl)}">افتح</a></div></div>
    <div class="card"><h2>الشروط والتوقيع</h2>${t.signature ? `<img class="sig-img" src="${esc(t.signature)}" alt="توقيع العميل"><div class="small muted">وافق في ${dt(t.terms_accepted_at)}</div>` : `<p class="small muted">${esc(S.terms)}</p><button class="btn" id="sign">خد توقيع العميل</button>`}</div>
    <div class="card small muted">اتسجّل: ${dt(t.created_at)}<br>آخر تعديل: ${dt(t.updated_at)}<br>${t.delivered_at ? `اتسلّم: ${dt(t.delivered_at)}<br>` : ''}الضمان: ${t.warranty_until ? `لحد ${d(t.warranty_until)}` : `${esc(t.warranty_days)} يوم من التسليم`}</div>
  </div></div>`;
  const reload = () => pageTicket(el, id);
  const upd = (patch) => act(async () => { await PUT('/tickets/' + t.id, patch()); toast('اتحفظ'); reload(); });
  $('[name=status]', el).onchange = act(async (e) => { const v = e.target.value; try { if (await changeStatus(t.id, v)) toast('الحالة اتغيّرت'); } finally { reload(); } });
  $('[name=assigned_to]', el).onchange = (e) => upd(() => ({ assigned_to: e.target.value ? Number(e.target.value) : null }))();
  $('[name=due_date]', el).onchange = (e) => upd(() => ({ due_date: e.target.value }))();
  if ($('[name=place]', el)) $('[name=place]', el).onchange = (e) => upd(() => ({ place: e.target.value }))();
  if ($('#wret')) $('#wret').onclick = () => {
    const m = modal(`<h2>الجهاز رجع ضمان</h2><form id="wf"><p class="small muted">هيتفتح أمر صيانة جديد من غير حساب، بنفس تاريخ انتهاء الضمان${S.warranty_commission_back ? '. عمولة الإصلاح الأول هتتخصم من الفني' : ''}.</p>
      ${field('رجع بمشكلة إيه؟', '<textarea name="issue" required autofocus></textarea>')}${t.in_warranty ? '' : field(t.warranty_until ? `الضمان خلص ${d(t.warranty_until)}. سبب الاستثناء` : 'الجهاز من غير ضمان. سبب الاستثناء', inp('reason', '', 'required'))}<button class="btn primary">سجّل الرجوع</button></form>`);
    $('#wf', m).onsubmit = act(async (e) => { const n = await POST(`/tickets/${t.id}/warranty-return`, form(e.target)); closeModal(); toast('اتفتح أمر ' + n.number); location.hash = '#/tickets/' + n.id; });
  };
  $('#nf').onsubmit = act(async (e) => { await POST(`/tickets/${t.id}/notes`, form(e.target)); reload(); });
  $('#copy').onclick = () => navigator.clipboard.writeText(trackUrl).then(() => toast('اتنسخ'));
  $$('[data-rm]', el).forEach((b) => (b.onclick = act(async () => { await DEL(`/tickets/${t.id}/items/${b.dataset.rm}`); reload(); })));
  if ($('#inv')) $('#inv').onclick = () => {
    const lines = t.items.length ? t.items : t.estimate ? [{ qty: 1, unit_price: t.estimate, taxable: 1 }] : [];
    if (!lines.length) return toast('أضف قطعة أو مصنعية أو سعر متوقع الأول', true);
    const m = modal(`<h2>فاتورة ${esc(t.number)}</h2><form id="ivf"><table class="totals" id="ivt"></table>
      <div class="grid g2" style="margin-top:12px">${field('الخصم', inp('discount', '', 'type="number" min="0" step="0.01" placeholder="0"'))}${field('الباقي يتدفع إزاي؟', sel('method', [...PAY_METHODS, ['', 'هيدفع بعدين']], 'cash'))}</div>
      ${field('رقم العملية (اختياري)', inp('reference'))}<button class="btn primary hot">طلّع الفاتورة</button></form>`);
    const show = () => {
      const x = calcTotals(lines, Number($('[name=discount]', m).value) || 0);
      $('#ivt', m).innerHTML = [['الإجمالي', x.total], ...(t.deposit_total ? [['العربون', -t.deposit_total]] : [])].map(([k, v]) => `<tr><td>${k}</td><td class="right">${money(v)}</td></tr>`).join('') + `<tr class="grand"><td>المطلوب دلوقتي</td><td class="right">${money(Math.max(0, x.total - t.deposit_total))}</td></tr>`;
    };
    $('#ivf', m).oninput = show; show();
    $('#ivf', m).onsubmit = act(async (e) => { const f = form(e.target); const inv = await POST(`/tickets/${t.id}/invoice`, { discount: f.discount || 0, payments: f.method ? [{ method: f.method, reference: f.reference }] : [] }); closeModal(); toast('طلعت الفاتورة ' + inv.number); location.hash = '#/invoices/' + inv.id; });
  };
  $('#addpart').onclick = () => pickItem(async (item, qty) => { await POST(`/tickets/${t.id}/items`, { item_id: item.id, qty }); reload(); });
  $('#addlabor').onclick = () => {
    const m = modal(`<h2>إضافة مصنعية</h2><form id="lf">${field('البيان', inp('description', 'مصنعية', 'required autofocus'))}${field('السعر', inp('unit_price', '', 'type="number" step="0.01" required'))}<button class="btn primary">أضف</button></form>`);
    $('#lf', m).onsubmit = act(async (e) => { await POST(`/tickets/${t.id}/items`, { ...form(e.target), kind: 'labor' }); closeModal(); reload(); });
  };
  $('#post').onclick = () => {
    const m = modal(`<h2>الفحص بعد الصيانة</h2><form id="pf"><div class="checks">${S.checklist.map((c, i) => `<label class="check"><input type="checkbox" name="c${i}" ${t.post_checklist[c] ? 'checked' : ''}> ${esc(c)}</label>`).join('')}</div><div style="margin-top:12px"><button class="btn primary">حفظ</button></div></form>`);
    $('#pf', m).onsubmit = act(async (e) => { const f = form(e.target); const post_checklist = {}; S.checklist.forEach((c, i) => (post_checklist[c] = f['c' + i])); await PUT('/tickets/' + t.id, { post_checklist }); closeModal(); reload(); });
  };
  $('#edit').onclick = () => {
    const m = modal(`<h2>تعديل بيانات الجهاز</h2><form id="ef"><div class="grid g2">${field('الماركة', inp('brand', t.brand))}${field('الموديل', inp('model', t.model))}${field('IMEI / سيريال', inp('serial', t.serial))}${field('الباسورد', inp('passcode', t.passcode))}${field('السعر المتوقع', inp('estimate', t.estimate, 'type="number" step="0.01"'))}${field('الأولوية', sel('priority', PRIORITIES, t.priority))}${field('نوع الصيانة', repairTypeSel(t.repair_type))}${customInputs(t.custom)}</div>${field('المشكلة', `<textarea name="issue">${esc(t.issue)}</textarea>`)}<button class="btn primary">حفظ</button></form>`);
    $('#ef', m).onsubmit = act(async (e) => { const f = form(e.target); await PUT('/tickets/' + t.id, { ...f, custom: { ...(t.custom || {}), ...readCustom(e.target) } }); closeModal(); reload(); });
  };
  if ($('#tstart')) $('#tstart').onclick = act(async () => { await POST(`/tickets/${t.id}/timer/start`); ME.running_timer = { ticket_id: t.id, number: t.number }; drawTimerBadge(); reload(); });
  if ($('#tstop')) $('#tstop').onclick = act(async () => { await POST(`/tickets/${t.id}/timer/stop`); ME.running_timer = null; drawTimerBadge(); reload(); });
  $('#tadd').onclick = () => {
    const m = modal(`<h2>إضافة وقت</h2><form id="tf2">${field('الدقايق', inp('minutes', '', 'type="number" min="1" required autofocus'))}${field('الفني', sel('user_id', users.filter((u) => u.active).map((u) => [u.id, u.name]), ME.id))}<button class="btn primary">أضف</button></form>`);
    $('#tf2', m).onsubmit = act(async (e) => { const f = form(e.target); await POST(`/tickets/${t.id}/time`, { minutes: f.minutes, user_id: Number(f.user_id) }); closeModal(); reload(); });
  };
  if ($('#dadd')) $('#dadd').onclick = () => {
    const m = modal(`<h2>استلام عربون</h2><form id="df">${field('المبلغ', inp('amount', '', 'type="number" step="0.01" min="0.01" required autofocus'))}${field('الطريقة', sel('method', PAY_METHODS, 'cash'))}${field('رقم العملية (اختياري)', inp('reference'))}<button class="btn primary">سجّل العربون</button></form>`);
    $('#df', m).onsubmit = act(async (e) => { await POST(`/tickets/${t.id}/deposits`, form(e.target)); closeModal(); toast('العربون اتسجّل'); reload(); });
  };
  $$('[data-dep]', el).forEach((b) => (b.onclick = act(async () => { if (!confirm('تشيل العربون ده؟ اعمل كده بس لو رجّعته للعميل.')) return; await DEL(`/tickets/${t.id}/deposits/${b.dataset.dep}`); reload(); })));
  if ($('#sign')) $('#sign').onclick = () => signaturePad(async (dataUrl) => { await PUT('/tickets/' + t.id, { signature: dataUrl }); reload(); });
  $('#plabel').onclick = () => printHTML(`<div style="font-family:monospace;padding:4mm"><div style="font-size:20px;font-weight:700">${esc(t.number)}</div><div>${esc(t.customer_name)} ${ltr(t.customer_phone)}</div><div>${esc(t.brand)} ${esc(t.model)}</div><div>${esc((t.issue || '').slice(0, 60))}</div><div>التسليم: ${d(t.due_date)}</div>${t.place ? `<div>المكان: ${ltr(t.place)}</div>` : ''}${t.passcode ? `<div>الباسورد: ${ltr(t.passcode)}</div>` : ''}</div>`, 'label');
  $('#preceipt').onclick = () => { const line = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : ''); printHTML(`<div class="slip"><img class="word" src="/brand/unifixer-word-black.svg" alt="${esc(S.store_name)}"><div class="desc">إيصال استلام جهاز</div>
    <dl>${line('رقم الأمر', ltr(t.number))}${line('التاريخ', dt(t.created_at))}${line('العميل', esc(t.customer_name))}${line('الموبايل', ltr(t.customer_phone))}</dl>
    <dl>${line('الجهاز', `${esc(t.brand)} ${esc(t.model)}`)}${line('IMEI', ltr(t.serial))}${line('العطل', esc(t.issue))}${line('السعر المتوقع', t.estimate ? money(t.estimate) : '')}${line('العربون', t.deposit_total ? money(t.deposit_total) : '')}${line('موعد التسليم', t.due_date ? d(t.due_date) : '')}${Object.entries(t.custom || {}).map(([k, v]) => line(esc(k), esc(v))).join('')}</dl>
    <div class="stamp">${esc(t.status)}</div>
    <p><b>تابع جهازك:</b><br>${ltr(trackUrl)}</p><p class="fine">${esc(S.terms)}</p>
    ${t.signature ? `<img src="${esc(t.signature)}" alt="التوقيع" style="max-width:50mm">` : '<p>توقيع العميل: __________________</p>'}
    <dl style="border:0;border-top:2px dashed #000"><div><dd style="text-align:start;font-weight:500">${esc(S.store_address)}</dd></div><div><dd style="text-align:start">${ltr(S.store_phone)}</dd></div><div><dd style="text-align:start;font-weight:500">${esc(S.store_hours)}</dd></div></dl></div>`); };
}
function docHead(title, number, date) {
  return `<div class="head"><div><img class="word" src="/brand/unifixer-word-black.svg" alt="${esc(S.store_name)}"><div>${esc(S.store_address)}</div><div>${ltr(S.store_phone)} ${esc(S.store_email)}</div></div>
    <div style="text-align:end"><div style="font-size:18px;font-weight:700">${esc(title)}</div><div>${esc(number)}</div><div>${dt(date)}</div></div></div>`;
}
function signaturePad(onSave) {
  const m = modal(`<h2>توقيع العميل</h2><p class="small muted">${esc(S.terms)}</p><canvas class="sig" width="600" height="200"></canvas>
    <div class="row" style="margin-top:10px"><button class="btn primary" id="ok">موافق</button><button class="btn" id="clr">امسح</button><button class="btn" data-action="close-modal">رجوع</button></div>`);
  const c = $('canvas', m); const ctx = c.getContext('2d'); let drawing = false; let drawn = false;
  ctx.lineWidth = 2.5; ctx.lineCap = 'round'; ctx.strokeStyle = '#111';
  const pos = (e) => { const r = c.getBoundingClientRect(); return [(e.clientX - r.left) * (c.width / r.width), (e.clientY - r.top) * (c.height / r.height)]; };
  c.onpointerdown = (e) => { drawing = true; c.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.moveTo(...pos(e)); };
  c.onpointermove = (e) => { if (!drawing) return; ctx.lineTo(...pos(e)); ctx.stroke(); drawn = true; };
  c.onpointerup = () => (drawing = false);
  $('#clr', m).onclick = () => { ctx.clearRect(0, 0, c.width, c.height); drawn = false; };
  $('#ok', m).onclick = act(async () => { if (!drawn) throw new Error('العميل لازم يوقّع الأول'); await onSave(c.toDataURL('image/png')); closeModal(); toast('التوقيع اتحفظ'); });
}
function pickItem(onPick, { services = true } = {}) {
  const m = modal(`<h2>إضافة صنف</h2><div class="row"><input class="grow" id="iq" aria-label="بحث عن صنف" placeholder="ابحث بالاسم أو الكود أو الباركود…" autofocus><input id="qty" aria-label="الكمية" type="number" value="1" min="1" style="width:80px"></div><div id="ir" style="margin-top:8px"></div>`, { wide: true });
  const load = async () => {
    const rows = (await GET('/items?q=' + encodeURIComponent($('#iq', m).value))).filter((i) => services || i.kind !== 'service');
    $('#ir', m).innerHTML = `<table>${rows.slice(0, 30).map((i) => `<tr class="click" data-id="${i.id}"><td>${esc(i.name)}${/^SKU/.test(i.sku || '') ? '' : `<div class="small muted mono">${esc(i.sku)}</div>`}</td><td>${esc(nameOf(i.kind))}</td><td class="right">${i.kind === 'service' ? '' : `متاح ${i.stock}`}</td><td class="right">${money(i.price)}</td></tr>`).join('')}</table>`;
    $$('tr[data-id]', m).forEach((tr) => (tr.onclick = act(async () => { const i = rows.find((x) => x.id == tr.dataset.id); const n = Number($('#qty', m).value) || 1; if (i.kind !== 'service' && n > i.stock && !confirm(`المتاح من "${i.name}" هو ${i.stock} بس. تضيف ${n} برضه؟`)) return; await onPick(i, n); closeModal(); })));
  };
  let t; $('#iq', m).oninput = () => { clearTimeout(t); t = setTimeout(load, 150); }; load();
}

// ------------------------------------------------------------------ customers
async function pageCustomers(el) {
  el.innerHTML = pageTop('العملاء', `<button class="btn primary" id="new">+ عميل جديد</button>`) + `<div class="card"><input id="q" aria-label="بحث" placeholder="ابحث بالاسم أو الموبايل أو الإيميل…" autofocus><label class="check" style="margin-top:8px"><input type="checkbox" id="owing"> اللي عليهم فلوس بس</label><div id="res" style="margin-top:10px"></div></div>`;
  const load = async () => {
    const rows = await GET(`/customers?${new URLSearchParams({ q: $('#q').value, owing: $('#owing').checked ? '1' : '' })}`);
    $('#res').innerHTML = rows.length ? `<div class="table-wrap"><table><tr><th>الاسم</th><th>الموبايل</th><th>الإيميل</th><th>الشركة</th><th class="right">أوامر الصيانة</th><th class="right">عليه</th></tr>${rows.map((c) => `<tr class="click" data-href="#/customers/${c.id}"><td>${esc(c.first_name)} ${esc(c.last_name)}</td><td>${ltr(c.phone)}</td><td>${esc(c.email)}</td><td>${esc(c.company)}</td><td class="right">${c.ticket_count}</td><td class="right">${c.debt ? `<b>${money(c.debt)}</b>` : '—'}</td></tr>`).join('')}</table></div>` : '<div class="empty">مفيش عملاء.</div>';
    bindRows(el);
  };
  let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(load, 200); };
  $('#owing').onchange = load;
  $('#new').onclick = () => editCustomer(null, (c) => (location.hash = '#/customers/' + c.id));
  load();
}
async function pageCustomer(el, id) {
  const c = await GET('/customers/' + id);
  el.innerHTML = pageTop(`${esc(c.first_name)} ${esc(c.last_name)}`, `<button class="btn" id="edit">تعديل</button>${isRole('manager') ? '<button class="btn" id="credit">رصيد العميل</button>' : ''}<a class="btn primary" href="#/tickets/new?customer=${c.id}">+ استلام جهاز</a>`) + `
  <div class="split"><div class="grid">
    <div class="card"><h2>أوامر الصيانة</h2>${c.tickets.length ? `<table>${c.tickets.map((t) => `<tr class="click" data-href="#/tickets/${t.id}"><td class="mono">${esc(t.number)}</td><td>${esc(t.brand)} ${esc(t.model)}<div class="small muted">${esc(t.issue)}</div></td><td>${statusPill(t.status)}</td><td>${d(t.created_at)}</td></tr>`).join('')}</table>` : '<div class="muted">مفيش</div>'}</div>
    <div class="card"><h2>الفواتير</h2>${c.invoices.length ? `<table>${c.invoices.map((i) => `<tr class="click" data-href="#/invoices/${i.id}"><td class="mono">${esc(i.number)}</td><td>${invoicePill(i.status)}</td><td class="right">${money(i.total)}</td><td>${d(i.created_at)}</td></tr>`).join('')}</table>` : '<div class="muted">مفيش</div>'}</div>
  </div><div class="card"><h2>بيانات التواصل</h2><div>${ltr(c.phone)}</div><div>${esc(c.email)}</div><div>${esc(c.company)}</div><div>${esc(c.address)}</div>
    <div class="hr"></div><h3>عليه للمحل</h3><div class="stat"><div class="n">${bigMoney(c.debt)}</div></div>${has('credit') ? `<div class="small muted">${c.credit_allowed ? `مسموح له بالآجل${c.credit_limit ? ` لحد ${money(c.credit_limit)}` : ''}` : 'مش مسموح له بالآجل'}</div>` : ''}
    ${isRole('sell') ? `<div class="row" style="margin-top:8px">${c.debt ? '<button class="btn sm primary" id="collect">استلم فلوس</button>' : ''}<a class="btn sm" href="#/customers/${c.id}/statement">كشف حساب</a></div>` : ''}
    <div class="hr"></div><h3>رصيد العميل</h3><div class="stat"><div class="n">${bigMoney(c.store_credit)}</div></div>
    ${c.notes ? `<div class="hr"></div><h3>ملاحظات</h3><div>${esc(c.notes)}</div>` : ''}<div class="small muted" style="margin-top:10px">عميل من ${d(c.created_at)}</div></div></div>`;
  bindRows(el);
  $('#edit').onclick = () => editCustomer(c, () => pageCustomer(el, id));
  if ($('#collect')) $('#collect').onclick = () => {
    const m = modal(`<h2>استلم فلوس من ${esc(c.first_name)}</h2><form id="cf2"><p class="small muted">عليه ${money(c.debt)}. المبلغ بيتخصم من أقدم فاتورة الأول.</p>${field('المبلغ', inp('amount', c.debt, 'type="number" step="0.01" min="0.01" required autofocus'))}${field('الطريقة', sel('method', PAY_METHODS, 'cash'))}${field('رقم العملية (اختياري)', inp('reference'))}<button class="btn primary">سجّل</button></form>`);
    $('#cf2', m).onsubmit = act(async (e) => { const r = await POST(`/customers/${c.id}/collect`, form(e.target)); closeModal(); toast(r.debt ? `اتسجّل. باقي عليه ${money(r.debt)}` : 'اتسجّل. مابقاش عليه حاجة'); pageCustomer(el, id); });
  };
  if ($('#credit')) $('#credit').onclick = () => {
    const m = modal(`<h2>تعديل رصيد العميل</h2><form id="sf">${field('المبلغ (بالسالب علشان تخصم)', inp('amount', '', 'type="number" step="0.01" required autofocus'))}${field('السبب', inp('reason'))}<button class="btn primary">حفظ</button></form>`);
    $('#sf', m).onsubmit = act(async (e) => { await POST(`/customers/${c.id}/store-credit`, form(e.target)); closeModal(); pageCustomer(el, id); });
  };
}

// ------------------------------------------------------------------ inventory
async function pageInventory(el) {
  el.innerHTML = pageTop('المخزون', `${isRole('manager') ? '<button class="btn" id="imp">استيراد من إكسل</button><button class="btn" id="count">جرد</button><button class="btn" id="reprice">غيّر الأسعار</button><button class="btn primary" id="new">+ صنف جديد</button>' : ''}`) + `
    <div class="card"><div class="row"><input class="grow" id="q" aria-label="بحث" placeholder="ابحث بالاسم أو الكود، أو اضرب الباركود…" autofocus>${sel('kind', [['', 'كل الأنواع'], ...KINDS], '', 'النوع')}<label class="check"><input type="checkbox" id="low"> النواقص بس</label></div><div id="res" style="margin-top:10px"></div></div>`;
  const load = async () => {
    const qs = new URLSearchParams({ q: $('#q').value, kind: $('[name=kind]', el).value, low: $('#low').checked ? '1' : '' });
    const rows = await GET('/items?' + qs);
    $('#res').innerHTML = rows.length ? `<div class="table-wrap"><table class="stock"><tr><th>الصنف</th><th>التصنيف</th><th>المورد</th>${isRole('manager') ? '<th class="right cost">التكلفة</th>' : ''}<th class="right">السعر</th><th class="right">المتاح</th></tr>
      ${rows.map((i) => `<tr class="click" data-href="#/inventory/${i.id}"><td>${esc(i.name)}${/^SKU/.test(i.sku || '') ? '' : `<div class="small muted mono">${esc(i.sku)}</div>`}</td><td>${esc(i.category)}</td><td>${esc(i.supplier)}</td>${isRole('manager') ? `<td class="right cost">${money(i.cost)}</td>` : ''}<td class="right">${money(i.price)}</td>
      <td class="right">${i.kind === 'service' ? '—' : `<span class="pill ${i.stock <= i.min_stock ? 'bad' : 'ok'}">${i.stock}</span>`}</td></tr>`).join('')}</table></div>` : '<div class="empty">مفيش أصناف.</div>';
    bindRows(el);
  };
  let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(load, 150); };
  $('[name=kind]', el).onchange = load; $('#low').onchange = load;
  if ($('#new')) {
    $('#new').onclick = () => editItem(null, (i) => (location.hash = '#/inventory/' + i.id));
    $('#imp').onclick = importItems(load);
    $('#count').onclick = stockCount; $('#reprice').onclick = repriceForm;
  }
  load();
}
function editItem(i, done) {
  const m = modal(`<h2>${i ? 'تعديل الصنف' : 'صنف جديد'}</h2><form id="itf"><div class="grid g2">
    ${field('الاسم', inp('name', i?.name, 'required autofocus'))}${field('النوع', sel('kind', KINDS, i?.kind || 'part'))}
    ${field('الكود (سيبه فاضي وهيتعمل لوحده)', inp('sku', i?.sku))}${field('الباركود', inp('barcode', i?.barcode))}
    ${field('التصنيف', inp('category', i?.category))}${field('المورد', inp('supplier', i?.supplier))}
    ${field('كود المورد', inp('supplier_sku', i?.supplier_sku))}${field('حد التنبيه', inp('min_stock', i?.min_stock ?? 2, 'type="number" step="1"'))}
    ${field('التكلفة', inp('cost', i?.cost ?? '', 'type="number" step="0.01"'))}${field('السعر', inp('price', i?.price ?? '', 'type="number" step="0.01"'))}
    ${has('dealers') ? field('سعر التجار (0 = زي العادي)', inp('dealer_price', i?.dealer_price || 0, 'type="number" min="0" step="0.01"')) : ''}${i ? '' : field('الكمية الموجودة', inp('stock', 0, 'type="number"'))}<div class="field"><label>&nbsp;</label><label class="check"><input type="checkbox" name="taxable" ${i?.taxable === 0 ? '' : 'checked'}> عليه ضريبة</label></div>
    </div><button class="btn primary">حفظ</button></form>`);
  $('#itf', m).onsubmit = act(async (e) => { const f = form(e.target); const r = i ? await PUT('/items/' + i.id, f) : await POST('/items', f); closeModal(); done(r); });
}
const CSV_COLUMNS = { 'الاسم': 'name', 'الكود': 'sku', 'التصنيف': 'category', 'النوع': 'kind', 'التكلفة': 'cost', 'السعر': 'price', 'الكمية': 'stock', 'حد التنبيه': 'min_stock', 'المورد': 'supplier', 'كود المورد': 'supplier_sku', 'الباركود': 'barcode' };
const importItems = (reload) => () => {
  const m = modal(`<h2>استيراد أصناف من ملف CSV</h2><p class="small muted">أول سطر لازم يكون أسماء الأعمدة: ${Object.keys(CSV_COLUMNS).join("، ")}. النوع: قطعة غيار، أو منتج للبيع، أو خدمة / مصنعية. احفظ الملف من إكسل بصيغة CSV UTF-8.</p><input type="file" id="file" accept=".csv,text/csv"><div id="prev" class="small muted" style="margin:8px 0"></div><button class="btn primary" id="go" disabled>استيراد</button>`);
  let items = [];
  $('#file', m).onchange = async (e) => {
    const text = await e.target.files[0].text();
    const rows = parseCSV(text.replace(/^\ufeff/, '')); const head = rows.shift().map((h) => CSV_COLUMNS[h.trim()] || h.trim().toLowerCase());
    items = rows.filter((r) => r.some(Boolean)).map((r) => Object.fromEntries(head.map((h, i) => [h, h === 'kind' ? KINDS.find(([, l]) => l === (r[i] || '').trim())?.[0] || r[i] : latinDigits(r[i])])));
    $('#prev', m).textContent = `${items.length} صنف جاهزين للإضافة.`; $('#go', m).disabled = !items.length;
  };
  $('#go', m).onclick = act(async () => { const r = await POST('/items/import', { items }); closeModal(); toast(`اتضاف ${r.length} صنف`); reload(); });
};
function parseCSV(text) {
  const rows = []; let row = []; let cur = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cur); cur = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; } else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}
async function stockCount() {
  const items = (await GET('/items?limit=5000')).filter((i) => i.kind !== 'service');
  const m = modal(`<h2>جرد</h2><p class="small muted">اكتب العدد الموجود فعلًا. اللي هيتغيّر بس هو اللي هيتعدّل.</p><form id="scf"><table>${items.map((i) => `<tr><td>${esc(i.name)}<div class="small muted">${esc(i.sku)}</div></td><td class="right muted">${i.stock}</td><td style="width:100px"><input type="number" data-id="${i.id}" data-was="${i.stock}" value="${i.stock}"></td></tr>`).join('')}</table><div style="margin-top:10px"><button class="btn primary">احفظ الجرد</button></div></form>`, { wide: true });
  $('#scf', m).onsubmit = act(async (e) => {
    const counts = $$('input[data-id]', m).filter((x) => x.value !== x.dataset.was).map((x) => ({ item_id: Number(x.dataset.id), counted: Number(x.value) }));
    if (counts.length) await POST('/stock-count', { counts });
    closeModal(); toast(`اتعدّل ${counts.length} صنف`); route();
  });
}
async function pageItem(el, id) {
  const i = await GET('/items/' + id);
  el.innerHTML = pageTop(esc(i.name), `${isRole('manager') ? `<button class="btn" id="adj">تعديل الكمية</button><button class="btn" id="ser">أضف سيريالات</button><button class="btn" id="edit">تعديل</button><button class="btn danger" id="del">أرشفة</button>` : ''}`) + `
  <div class="grid g4"><div class="card stat"><div class="n">${i.kind === 'service' ? '—' : i.stock}</div><div class="l">المتاح (التنبيه عند ${i.min_stock})</div></div>
    <div class="card stat"><div class="n">${bigMoney(i.price)}</div><div class="l">السعر</div></div>${isRole('manager') ? `<div class="card stat"><div class="n">${bigMoney(i.cost)}</div><div class="l">التكلفة</div></div>
    <div class="card stat"><div class="n">${i.price ? Math.round(((i.price - i.cost) / i.price) * 100) : 0}%</div><div class="l">هامش الربح</div></div>` : ''}</div>
  <div class="grid g2" style="margin-top:14px"><div class="card"><h2>حركة المخزون</h2>${i.moves.length ? `<table>${i.moves.map((m) => `<tr><td>${dt(m.created_at)}</td><td>${esc(m.reason)} <span class="muted mono">${esc(m.ref)}</span></td><td class="right"><b>${m.qty > 0 ? '+' : ''}${esc(m.qty)}</b></td></tr>`).join('')}</table>` : '<div class="muted">مفيش حركة.</div>'}</div>
  <div class="card"><h2>التفاصيل</h2><table><tr><td class="muted">الكود</td><td class="mono">${esc(i.sku)}</td></tr><tr><td class="muted">الباركود</td><td class="mono">${esc(i.barcode)}</td></tr><tr><td class="muted">التصنيف</td><td>${esc(i.category)}</td></tr><tr><td class="muted">المورد</td><td>${esc(i.supplier)} <span class="mono">${esc(i.supplier_sku)}</span></td></tr><tr><td class="muted">عليه ضريبة</td><td>${i.taxable ? 'أيوه' : 'لأ'}</td></tr></table>
    ${i.serials.length ? `<h3 style="margin-top:12px">السيريالات / IMEI</h3>${i.serials.map((s) => `<span class="pill mono">${esc(s.serial)}</span>`).join(' ')}` : ''}</div></div>`;
  if (!$('#edit')) return;
  $('#edit').onclick = () => editItem(i, () => pageItem(el, id));
  $('#del').onclick = act(async () => { if (!confirm('تأرشف الصنف ده؟')) return; await DEL('/items/' + id); location.hash = '#/inventory'; });
  $('#adj').onclick = () => {
    const m = modal(`<h2>تعديل الكمية</h2><form id="af">${field('الكمية (موجب إضافة / سالب خصم)', inp('qty', '', 'type="number" required autofocus'))}${field('السبب', sel('reason', ['استلام بضاعة', 'تالف', 'مرتجع للمورد', 'ضاع', 'تصحيح رصيد'], 'استلام بضاعة'))}${field('رقم مرجعي', inp('ref'))}<button class="btn primary">حفظ</button></form>`);
    $('#af', m).onsubmit = act(async (e) => { await POST(`/items/${id}/adjust`, form(e.target)); closeModal(); pageItem(el, id); });
  };
  $('#ser').onclick = () => {
    const m = modal(`<h2>إضافة سيريالات / IMEI</h2><form id="sf"><textarea name="s" placeholder="كل رقم في سطر" autofocus></textarea><button class="btn primary">أضف</button></form>`);
    $('#sf', m).onsubmit = act(async (e) => { await POST(`/items/${id}/serials`, { serials: e.target.s.value.split('\n') }); closeModal(); pageItem(el, id); });
  };
}

// ------------------------------------------------------------------ repair price list
async function pagePrices(el) {
  const rows = await GET('/prices');
  el.innerHTML = pageTop('أسعار الصيانة', isRole('manager') ? '<button class="btn primary" id="new">+ سعر جديد</button>' : '') + `
    <div class="card"><p class="muted small" style="margin-top:0">بتظهر كاختيار سريع وقت استلام الجهاز.</p><input id="q" aria-label="بحث" placeholder="ابحث…"><div id="res" style="margin-top:10px"></div></div>`;
  const draw = () => {
    const q = fold($('#q').value);
    const list = rows.filter((p) => fold(`${p.brand} ${p.model} ${p.repair}`).includes(q));
    $('#res').innerHTML = list.length ? `<table><tr><th>الجهاز</th><th>الصيانة</th><th>القطعة المرتبطة</th><th class="right">السعر</th><th></th></tr>${list.map((p) => `<tr><td>${esc(p.brand)} ${esc(p.model)}</td><td>${esc(p.repair)}</td><td>${esc(p.part_name || '')}${p.part_name ? ` <span class="pill ${p.part_stock > 0 ? 'ok' : 'bad'}">${p.part_stock}</span>` : ''}</td><td class="right">${money(p.price)}</td><td class="right">${isRole('manager') ? `<button class="btn sm" data-e="${p.id}">تعديل</button> <button class="btn sm danger" data-d="${p.id}">✕</button>` : ''}</td></tr>`).join('')}</table>` : '<div class="empty">مفيش أسعار لسه.</div>';
    $$('[data-e]', el).forEach((b) => (b.onclick = () => editPrice(rows.find((p) => p.id == b.dataset.e))));
    $$('[data-d]', el).forEach((b) => (b.onclick = act(async () => { await DEL('/prices/' + b.dataset.d); pagePrices(el); })));
  };
  const editPrice = async (p) => {
    const items = (await GET('/items?kind=part'));
    const m = modal(`<h2>${p ? 'تعديل سعر الصيانة' : 'سعر صيانة جديد'}</h2><form id="pf"><div class="grid g2">${field('الماركة', inp('brand', p?.brand, 'required autofocus'))}${field('الموديل', inp('model', p?.model, 'required'))}${field('الصيانة', inp('repair', p?.repair, 'required placeholder="تغيير شاشة"'))}${field('السعر', inp('price', p?.price, 'type="number" step="0.01" required'))}${field('الدقايق', inp('minutes', p?.minutes ?? 60, 'type="number"'))}${field('أيام الضمان', inp('warranty_days', p?.warranty_days ?? S.default_warranty_days, 'type="number"'))}</div>${field('القطعة المرتبطة (بتتخصم وقت الاستلام)', sel('item_id', [['', '— مفيش —'], ...items.map((i) => [i.id, i.name])], p?.item_id || ''))}<button class="btn primary">حفظ</button></form>`);
    $('#pf', m).onsubmit = act(async (e) => { const f = form(e.target); p ? await PUT('/prices/' + p.id, f) : await POST('/prices', f); closeModal(); pagePrices(el); });
  };
  $('#q').oninput = draw; if ($('#new')) $('#new').onclick = () => editPrice(null); draw();
}

// ------------------------------------------------------------------ point of sale
// Same sums as calcTotals in src/services.js; the server always recalculates.
function calcTotals(lines, discount) {
  const sub = lines.reduce((a, l) => a + l.qty * l.unit_price, 0);
  const taxBase = lines.reduce((a, l) => a + (l.taxable ? l.qty * l.unit_price : 0), 0);
  const disc = Math.min(discount, sub); const tax = Math.max(0, taxBase - (sub ? disc * taxBase / sub : 0)) * (S.tax_rate / 100);
  return { sub, disc, tax: Math.round(tax * 100) / 100, total: Math.round((sub - disc + tax) * 100) / 100 };
}
async function pagePOS(el) {
  const cart = []; let customer = null; let discount = 0;
  const items = await GET('/items?limit=5000');
  el.innerHTML = pageTop('البيع') + `<div class="pos"><div class="card">
      <input id="q" aria-label="بحث أو باركود" placeholder="اضرب الباركود أو ابحث…" autofocus><div class="tiles" id="tiles" style="margin-top:10px"></div></div>
    <div class="card"><h2>عملية البيع</h2><div id="cust"></div><div class="hr"></div><div id="cart"></div></div></div>`;
  const tiles = () => {
    const q = fold($('#q').value);
    const list = items.filter((i) => !q || fold(`${i.name} ${i.sku} ${i.barcode} ${i.category}`).includes(q)).slice(0, 60);
    $('#tiles').innerHTML = list.map((i) => `<button class="tile" data-id="${i.id}"><b>${esc(i.name)}</b><span class="muted small">${money(i.price)}${i.kind !== 'service' ? ` · باقي &lrm;${i.stock}` : ''}</span></button>`).join('') || '<div class="muted">مفيش نتيجة</div>';
    $$('.tile', el).forEach((b) => (b.onclick = () => add(items.find((i) => i.id == b.dataset.id))));
  };
  const priceOf = (i) => (has('dealers') && customer?.dealer && i.dealer_price > 0 ? i.dealer_price : i.price);
  const add = (i) => { const l = cart.find((x) => x.item_id === i.id); l ? l.qty++ : cart.push({ item_id: i.id, description: i.name, qty: 1, unit_price: priceOf(i), taxable: i.taxable }); draw(); $('#tot .grand')?.classList.add('bump'); };
  const totals = () => calcTotals(cart, discount);
  const drawTotals = () => {
    const t = totals();
    const box = $('#tot'); if (!box) return;
    box.innerHTML = `<tr><td>المجموع</td><td class="right">${money(t.sub)}</td></tr><tr><td>الخصم</td><td class="right">−${money(t.disc)}</td></tr>${t.tax ? `<tr><td>الضريبة (${esc(S.tax_rate)}%)</td><td class="right">${money(t.tax)}</td></tr>` : ''}<tr class="grand"><td>الإجمالي</td><td class="right">${money(t.total)}</td></tr>`;
  };
  // Inputs update the cart and totals on every keystroke without rebuilding the buttons,
  // so a click on Cash/Card right after typing is never lost.
  const draw = () => {
    $('#cart').innerHTML = cart.length ? `<table>${cart.map((l, i) => `<tr><td>${esc(l.description)}</td><td style="width:70px"><input type="number" min="1" step="1" value="${esc(l.qty)}" data-q="${i}" aria-label="الكمية"></td><td style="width:96px"><input type="number" min="0" step="0.01" value="${esc(l.unit_price)}" data-p="${i}" aria-label="السعر"></td><td><button class="btn sm danger" data-x="${i}" aria-label="شيل">✕</button></td></tr>`).join('')}</table>
      <div class="row" style="margin-top:8px"><label for="disc" style="margin:0">الخصم</label><input type="number" min="0" step="0.01" id="disc" value="${discount || ''}" style="width:110px"></div>
      <table class="totals" id="tot" style="margin-top:8px"></table>
      <div class="row" style="margin-top:10px">${PAY_METHODS.filter(([k]) => k !== 'other').map(([k, l]) => `<button class="btn ${k === 'cash' ? 'primary' : ''}" data-pay="${k}">${l}</button>`).join('')}<button class="btn" data-pay="">حفظ من غير دفع</button><button class="btn danger" id="clear">امسح</button></div>`
      : '<div class="muted">مفيش أصناف. اختار منتج أو اضرب باركود.</div>';
    drawTotals();
    $$('[data-q]', el).forEach((x) => (x.oninput = () => { cart[x.dataset.q].qty = Math.max(0, Number(x.value) || 0); drawTotals(); }));
    $$('[data-p]', el).forEach((x) => (x.oninput = () => { cart[x.dataset.p].unit_price = Math.max(0, Number(x.value) || 0); drawTotals(); }));
    $$('[data-x]', el).forEach((x) => (x.onclick = () => { cart.splice(Number(x.dataset.x), 1); draw(); }));
    if ($('#disc')) $('#disc').oninput = (e) => { discount = Math.max(0, Number(e.target.value) || 0); drawTotals(); };
    if ($('#clear')) $('#clear').onclick = () => { cart.length = 0; discount = 0; draw(); };
    $$('[data-pay]', el).forEach((b) => (b.onclick = act(async () => {
      const lines = cart.filter((l) => l.qty > 0);
      if (!lines.length) throw new Error('مفيش أصناف في البيع');
      const short = lines.map((l) => ({ l, i: items.find((x) => x.id === l.item_id) })).filter(({ l, i }) => i && i.kind !== 'service' && l.qty > i.stock);
      if (short.length && !confirm(`الكمية أكبر من المتاح:\n${short.map(({ l, i }) => `${i.name}: المتاح ${i.stock} والمطلوب ${l.qty}`).join('\n')}\n\nتكمّل البيع؟`)) return;
      const method = b.dataset.pay; let reference = '';
      const total = totals().total;
      if (method === 'cash') { const given = prompt(`المطلوب ${money(total)}. العميل دفع كام؟`, String(total)); if (given === null) return; const got = Number(latinDigits(given).replace('٫', '.')); if (!(got >= total)) throw new Error('المبلغ أقل من المطلوب. اختار "حفظ من غير دفع" وسجّل الجزء المدفوع على الفاتورة.'); const ch = got - total; if (ch > 0.004) alert(`الباقي للعميل: ${money(ch)}`); }
      if (method && method !== 'cash') { const ref = prompt(`رقم عملية ${nameOf(method)} (اختياري)`); if (ref === null) return; reference = ref; }
      const inv = await POST('/invoices', { customer_id: customer?.id || null, lines, discount, allow_short: short.length > 0, payments: method ? [{ method, reference }] : [] });
      toast('اتحفظ البيع ' + inv.number); location.hash = '#/invoices/' + inv.id;
    })));
  };
  const showCust = (c) => {
    // Switching to or from a dealer updates the prices nobody edited by hand.
    const was = new Map(cart.map((l) => [l, priceOf(items.find((x) => x.id === l.item_id))])); customer = c;
    for (const [l, p] of was) if (l.unit_price === p) l.unit_price = priceOf(items.find((x) => x.id === l.item_id));
    draw(); $('#cust').innerHTML = c ? `<div class="row" style="justify-content:space-between"><span><b>${esc(c.first_name)} ${esc(c.last_name)}</b> <span class="muted">${ltr(c.phone)}</span>${has('dealers') && c.dealer ? ' <span class="pill brand">تاجر</span>' : ''}</span><button class="btn sm" id="rmc">✕</button></div>` : '<button class="btn sm" id="addc">+ اختار عميل</button>';
    if ($('#rmc')) $('#rmc').onclick = () => showCust(null);
    if ($('#addc')) $('#addc').onclick = () => { const m = modal('<h2>العميل</h2><div id="pk"></div>'); customerPicker($('#pk', m), (c2) => { closeModal(); showCust(c2); }); };
  };
  $('#q').oninput = tiles;
  $('#q').onkeydown = (e) => { if (e.key === 'Enter') { const code = latinDigits(e.target.value).trim(); const hit = items.find((i) => i.barcode === code || i.sku === code); if (hit) { add(hit); e.target.value = ''; tiles(); } } };
  showCust(null); tiles(); draw();
}

// ------------------------------------------------------------------ invoices
async function pageInvoices(el) {
  el.innerHTML = pageTop('الفواتير', isRole('sell') ? '<a class="btn primary" href="#/pos">بيع جديد</a>' : '') + `<div class="card"><div class="row"><input class="grow" id="q" aria-label="بحث" placeholder="ابحث برقم الفاتورة أو العميل…">${sel('status', [['', 'كل الفواتير'], ...['unpaid', 'partial', 'paid', 'refunded', 'void'].map((k) => [k, INVOICE_STATES[k][0]])], '', 'حالة الفاتورة')}<input type="date" aria-label="من تاريخ" id="from" value="${esc(hashQuery().get('from') || '')}"><input type="date" aria-label="لتاريخ" id="to" value="${esc(hashQuery().get('to') || '')}"></div><div id="res" style="margin-top:10px"></div></div>`;
  const load = async () => {
    const qs = new URLSearchParams({ q: $('#q').value, status: $('[name=status]', el).value, from: $('#from').value, to: $('#to').value });
    const rows = await GET('/invoices?' + qs);
    $('#res').innerHTML = rows.length ? `<div class="table-wrap"><table><tr><th>الفاتورة</th><th>العميل</th><th>التاريخ</th><th>الحالة</th><th class="right">الإجمالي</th><th class="right">الباقي</th></tr>${rows.map((i) => `<tr class="click" data-href="#/invoices/${i.id}"><td class="mono">${esc(i.number)}</td><td>${esc(i.customer_name || 'عميل نقدي')}</td><td>${dt(i.created_at)}</td><td>${invoicePill(i.status)}</td><td class="right">${money(i.total)}</td><td class="right">${i.status === 'void' ? '—' : money(Math.max(0, i.total - i.refunded - i.paid))}</td></tr>`).join('')}</table></div>` : '<div class="empty">مفيش فواتير.</div>';
    bindRows(el);
  };
  let t; $$('input,select', el).forEach((x) => (x.oninput = () => { clearTimeout(t); t = setTimeout(load, 200); })); load();
}
async function pageInvoice(el, id) {
  const i = await GET('/invoices/' + id);
  const doc = () => `<div class="doc">${docHead(i.status === 'paid' ? 'إيصال' : 'فاتورة', i.number, i.created_at)}
    <p><b>العميل:</b> ${esc(i.customer_name || 'عميل نقدي')}<br>${ltr(i.customer_phone || '')} ${esc(i.customer_email || '')}${i.ticket_number ? `<br><b>أمر الصيانة:</b> ${esc(i.ticket_number)} · ضمان ${esc(i.warranty_days)} يوم` : ''}</p>
    <table><tr><th>البيان</th><th style="text-align:end">الكمية</th><th style="text-align:end">السعر</th><th style="text-align:end">المبلغ</th></tr>${i.lines.map((l) => `<tr><td>${esc(l.description)}${l.returned ? ` <span class="small">(رجع ${l.returned})</span>` : ''}</td><td style="text-align:end">${l.qty}</td><td style="text-align:end">${money(l.unit_price)}</td><td style="text-align:end">${money(l.qty * l.unit_price)}</td></tr>`).join('')}</table>
    <table class="totals" style="width:280px;margin-inline-start:auto;margin-top:8px"><tr><td>المجموع</td><td class="right">${money(i.subtotal)}</td></tr>${i.discount ? `<tr><td>الخصم</td><td class="right">−${money(i.discount)}</td></tr>` : ''}${i.tax ? `<tr><td>الضريبة</td><td class="right">${money(i.tax)}</td></tr>` : ''}<tr class="grand"><td>الإجمالي</td><td class="right">${money(i.total)}</td></tr>${i.refunded ? `<tr><td>المرتجع</td><td class="right">−${money(i.refunded)}</td></tr>` : ''}<tr><td>المدفوع</td><td class="right">${money(i.paid)}</td></tr><tr><td><b>الباقي</b></td><td class="right"><b>${money(i.balance)}</b></td></tr>${i.overpaid ? `<tr><td colspan="2" class="small">المدفوع أكبر من الفاتورة بـ ${money(i.overpaid)}، والفرق في رصيد العميل.</td></tr>` : ''}</table>
    ${i.payments.length ? `<p class="small">الدفعات: ${i.payments.map((p) => `${esc(nameOf(p.method))} ${money(p.amount)} (${dt(p.created_at)})`).join('; ')}</p>` : ''}${i.refunds.length ? `<p class="small">المرتجعات: ${i.refunds.map((f) => `${esc(f.number)} ${money(f.amount)} (${dt(f.created_at)}، ${esc(f.reason)})`).join('; ')}</p>` : ''}<p class="small">${esc(S.terms)}</p></div>`;
  el.innerHTML = pageTop(`فاتورة <span class="mono">${esc(i.number)}</span> ${invoicePill(i.status)}`, `<button class="btn" id="printdoc">اطبع</button>${i.balance > 0 && i.status !== 'void' && isRole('sell') ? '<button class="btn primary" id="pay">استلم دفعة</button>' : ''}${isRole('manager') && !['void', 'refunded'].includes(i.status) ? '<button class="btn" id="refund">مرتجع</button>' : ''}${isRole('manager') && i.status !== 'void' && !i.refunded ? '<button class="btn danger" id="void">إلغاء الفاتورة</button>' : ''}`) + `<div class="card">${doc()}</div>`;
  $('#printdoc').onclick = () => printHTML(doc());
  if ($('#void')) $('#void').onclick = act(async () => { if (!confirm('تلغي الفاتورة دي؟ المنتجات المباعة هترجع للمخزون.')) return; await POST(`/invoices/${i.id}/void`); pageInvoice(el, id); });
  if ($('#refund')) $('#refund').onclick = () => refundForm(i, () => pageInvoice(el, id));
  if ($('#pay')) $('#pay').onclick = () => {
    const m = modal(`<h2>استلم دفعة</h2><form id="pf">${field('المبلغ', inp('amount', i.balance, 'type="number" step="0.01" required autofocus'))}${field('الطريقة', sel('method', [...PAY_METHODS, ['store_credit', 'رصيد العميل']], 'cash'))}${field('رقم مرجعي', inp('reference'))}<button class="btn primary">سجّل الدفعة</button></form>`);
    $('#pf', m).onsubmit = act(async (e) => { await POST(`/invoices/${i.id}/payments`, form(e.target)); closeModal(); toast('الدفعة اتسجّلت'); pageInvoice(el, id); });
  };
}

// ------------------------------------------------------------------ purchase orders
async function pagePOs(el) {
  const [pos, reorder] = await Promise.all([GET('/purchase-orders'), GET('/parts-order-list')]);
  el.innerHTML = pageTop('المشتريات', '<button class="btn primary" id="new">+ أمر شراء</button>') + `
  ${reorder.length ? `<div class="card" style="margin-bottom:14px"><div class="row" style="justify-content:space-between"><div><h2 style="margin:0">أصناف قربت تخلص (${reorder.length})</h2><div class="small muted">وصلت لحد التنبيه أو أقل.</div></div>
    ${reorder.length ? '<div class="row"><button class="btn" id="csv">نزّل قايمة الطلبات</button><button class="btn primary" id="mkpo">اعمل أمر شراء بالكل</button></div>' : ''}</div>
    ${reorder.length ? `<table style="margin-top:10px"><tr><th>الصنف</th><th class="right">المتاح</th><th class="right">الكمية المقترحة</th><th class="right">المورد</th></tr>${reorder.map((r) => `<tr><td>${esc(r.name)}<div class="small muted mono">${esc(r.supplier_sku || r.sku)}</div></td><td class="right">${r.stock} / ${r.min_stock}</td><td class="right"><b>${r.suggested_qty}</b></td><td class="right">${esc(r.supplier || '')}</td></tr>`).join('')}</table>` : ''}</div>` : ''}
  <div class="card">${pos.length ? `<table><tr><th>رقم الأمر</th><th>المورد</th><th>الحالة</th><th>التاريخ</th><th class="right">الأصناف</th><th class="right">الإجمالي</th></tr>${pos.map((p) => `<tr class="click" data-href="#/purchase-orders/${p.id}"><td class="mono">${esc(p.number)}</td><td>${esc(p.supplier)}</td><td>${poPill(p.status)}</td><td>${d(p.created_at)}</td><td class="right">${p.line_count}</td><td class="right">${money(p.total)}</td></tr>`).join('')}</table>` : '<div class="empty">مفيش أوامر شراء لسه.</div>'}</div>`;
  bindRows(el);
  if ($('#csv')) $('#csv').onclick = () => {
    const csv = ['الاسم,الكود,كود المورد,المورد,المتاح,المطلوب', ...reorder.map((r) => [r.name, r.sku, r.supplier_sku, r.supplier, r.stock, r.suggested_qty].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n');
    download(`order-${today()}.csv`, '\ufeff' + csv, 'text/csv');
  };
  if ($('#mkpo')) $('#mkpo').onclick = act(async () => { const sups = new Set(reorder.map((r) => r.supplier || '')); const po = await POST('/purchase-orders', { supplier: sups.size === 1 ? [...sups][0] : '', lines: reorder.map((r) => ({ item_id: r.item_id, qty: r.suggested_qty })) }); location.hash = '#/purchase-orders/' + po.id; });
  $('#new').onclick = async () => {
    const lines = [];
    const all = (await GET('/items?limit=5000')).filter((i) => i.kind !== 'service');
    const m = modal(`<h2>أمر شراء جديد</h2>${field('المورد', inp('supplier', '', 'id="sup" list="sup2" placeholder="اسم المورد"'))}<datalist id="sup2">${[...new Set(all.map((i) => i.supplier).filter(Boolean))].map((x) => `<option value="${esc(x)}">`).join('')}</datalist>
      <div class="row"><input class="grow" id="iq" aria-label="بحث عن صنف" placeholder="ابحث عن صنف…"></div><div id="ir"></div><div class="hr"></div><div id="ls"></div>
      <div class="row" style="margin-top:8px"><button class="btn primary" id="save">احفظ أمر الشراء</button></div>`, { wide: true });
    const draw = () => {
      $('#ls', m).innerHTML = lines.length ? `<table>${lines.map((l, i) => `<tr><td>${esc(l.name)}</td><td style="width:80px"><input type="number" min="1" value="${l.qty}" data-q="${i}"></td><td style="width:100px"><input type="number" step="0.01" value="${l.unit_cost}" data-c="${i}"></td><td><button class="btn sm danger" data-r="${i}">✕</button></td></tr>`).join('')}</table>` : '<div class="muted small">مفيش أصناف لسه.</div>';
      $$('[data-q]', m).forEach((x) => (x.onchange = () => (lines[x.dataset.q].qty = Number(x.value))));
      $$('[data-c]', m).forEach((x) => (x.onchange = () => (lines[x.dataset.c].unit_cost = Number(x.value))));
      $$('[data-r]', m).forEach((x) => (x.onclick = () => { lines.splice(x.dataset.r, 1); draw(); }));
    };
    $('#iq', m).oninput = (e) => {
      const q = fold(e.target.value);
      const hits = q ? all.filter((i) => fold(`${i.name} ${i.sku} ${i.supplier_sku}`).includes(q)).slice(0, 8) : [];
      $('#ir', m).innerHTML = hits.map((i) => `<div class="row" style="justify-content:space-between;padding:4px 0"><span>${esc(i.name)} <span class="muted small">متاح ${i.stock}</span></span><button class="btn sm" data-a="${i.id}">أضف</button></div>`).join('');
      $$('[data-a]', m).forEach((b) => (b.onclick = () => { const i = all.find((x) => x.id == b.dataset.a); lines.push({ item_id: i.id, name: i.name, qty: Math.max(1, i.min_stock * 2 - i.stock), unit_cost: i.cost }); draw(); }));
    };
    $('#save', m).onclick = act(async () => { if (!lines.length) throw new Error('أضف صنف واحد على الأقل'); const po = await POST('/purchase-orders', { supplier: $('#sup', m).value, lines }); closeModal(); location.hash = '#/purchase-orders/' + po.id; });
    draw();
  };
}
async function pagePO(el, id) {
  const p = await GET('/purchase-orders/' + id);
  el.innerHTML = pageTop(`أمر شراء <span class="mono">${esc(p.number)}</span> ${poPill(p.status)}`, `${p.status === 'draft' ? '<button class="btn" id="ord">اتطلب من المورد</button>' : ''}${['draft', 'ordered', 'partial'].includes(p.status) ? '<button class="btn primary" id="rcv">استلام</button>' : ''}<button class="btn" id="printdoc">اطبع</button>`) + `
    <div class="card"><div class="muted">المورد: <b>${esc(p.supplier)}</b> · بتاريخ ${d(p.created_at)}</div>
    <table style="margin-top:10px"><tr><th>الصنف</th><th>كود المورد</th><th class="right">المطلوب</th><th class="right">وصل</th><th class="right">تكلفة الوحدة</th><th class="right">المبلغ</th></tr>${p.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="mono">${esc(l.supplier_sku)}</td><td class="right">${l.qty}</td><td class="right">${l.received_qty}</td><td class="right">${money(l.unit_cost)}</td><td class="right">${money(l.qty * l.unit_cost)}</td></tr>`).join('')}
    <tr><td colspan="5"><b>الإجمالي</b></td><td class="right"><b>${money(p.total)}</b></td></tr></table></div>`;
  if ($('#ord')) $('#ord').onclick = act(async () => { await POST(`/purchase-orders/${id}/status`, { status: 'ordered' }); pagePO(el, id); });
  if ($('#rcv')) $('#rcv').onclick = () => {
    const m = modal(`<h2>استلام بضاعة</h2><form id="rf"><table>${p.lines.map((l) => `<tr><td>${esc(l.name)}</td><td class="muted right">${l.received_qty}/${l.qty}</td><td style="width:90px"><input type="number" data-l="${l.id}" value="${l.qty - l.received_qty}" min="0"></td></tr>`).join('')}</table><div style="margin-top:10px"><button class="btn primary">أضف للمخزون</button></div></form>`);
    $('#rf', m).onsubmit = act(async () => { await POST(`/purchase-orders/${id}/receive`, { lines: $$('[data-l]', m).map((x) => ({ line_id: Number(x.dataset.l), qty: Number(x.value) })).filter((x) => x.qty) }); closeModal(); toast('المخزون اتحدّث'); pagePO(el, id); });
  };
  $('#printdoc').onclick = () => printHTML(`<div class="doc">${docHead('أمر شراء', p.number, p.created_at)}<p><b>المورد:</b> ${esc(p.supplier)}</p><table><tr><th>الصنف</th><th>كود المورد</th><th>الكمية</th><th>الوحدة</th></tr>${p.lines.map((l) => `<tr><td>${esc(l.name)}</td><td>${esc(l.supplier_sku)}</td><td>${l.qty}</td><td>${money(l.unit_cost)}</td></tr>`).join('')}</table><p><b>الإجمالي ${money(p.total)}</b></p></div>`);
}

// ------------------------------------------------------------------ appointments
async function pageAppointments(el) {
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const from = localDate(start);
  const to = localDate(start, 13);
  const rows = await GET(`/appointments?from=${from}&to=${to}`);
  const days = [...Array(14)].map((_, i) => localDate(start, i));
  el.innerHTML = pageTop('المواعيد', '<button class="btn primary" id="new">+ موعد جديد</button>') + `<div class="grid g2">${days.map((day) => { const list = rows.filter((a) => a.starts_at.slice(0, 10) === day); return `<div class="card"><h3>${new Date(day + 'T12:00').toLocaleDateString(LOC, { weekday: 'long', month: 'short', day: 'numeric' })}</h3>${list.map((a) => `<div class="note row" style="justify-content:space-between;${a.status === 'done' ? 'opacity:.55' : ''}"><div>${a.status === 'done' ? '<span class="pill ok">تم</span> ' : ''}<b>${esc(a.starts_at.slice(11, 16))}</b> ${esc(a.title)} ${a.source === 'ai' ? '<span class="pill brand">ذكاء اصطناعي</span>' : ''}<div class="small muted">${esc(a.customer_name || '')} ${ltr(a.customer_phone || '')} ${esc(a.notes)}</div></div><div class="row">${a.status === 'done' ? '' : `<button class="btn sm" data-done="${a.id}">تم</button>`}<button class="btn sm danger" data-cx="${a.id}">✕</button></div></div>`).join('') || '<div class="muted small">—</div>'}</div>`; }).join('')}</div>`;
  $$('[data-done]', el).forEach((b) => (b.onclick = act(async () => { await PUT('/appointments/' + b.dataset.done, { status: 'done' }); toast('الموعد اتقفل'); pageAppointments(el); })));
  $$('[data-cx]', el).forEach((b) => (b.onclick = act(async () => { await PUT('/appointments/' + b.dataset.cx, { status: 'cancelled' }); pageAppointments(el); })));
  $('#new').onclick = () => {
    const m = modal(`<h2>موعد جديد</h2><form id="af"><div class="grid g2">${field('التاريخ', inp('date', from, 'type="date" required'))}${field('الوقت', inp('time', '10:00', 'type="time" required'))}${field('اسم العميل', inp('name', '', 'required autofocus'))}${field('الموبايل', inp('phone', '', 'type="tel"'))}${field('الدقايق', inp('minutes', 30, 'type="number"'))}${field('سبب الموعد', inp('title', '', 'required placeholder="شاشة A54"'))}</div>${field('ملاحظات', '<textarea name="notes"></textarea>')}<button class="btn primary">احجز</button></form>`);
    $('#af', m).onsubmit = act(async (e) => { const f = form(e.target); await POST('/appointments', { ...f, starts_at: `${f.date}T${f.time}` }); closeModal(); pageAppointments(el); });
  };
}

// ------------------------------------------------------------------ reports
async function pageReports(el) {
  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const r = await GET('/reports?' + q);
  const max = Math.max(1, ...r.daily.map((x) => x.revenue));
  el.innerHTML = pageTop('التقارير', `<form class="row" id="rf"><input type="date" aria-label="من تاريخ" name="from" value="${esc(r.from)}"><input type="date" aria-label="لتاريخ" name="to" value="${esc(r.to)}"><button class="btn">اعرض</button><button type="button" class="btn" id="csv">نزّل إكسل</button></form>`) + `
  <div class="grid g4"><div class="card stat"><div class="n">${bigMoney(r.sales.revenue)}</div><div class="l">الإيراد (بالضريبة)</div></div><div class="card stat"><div class="n">${bigMoney(r.sales.gross_profit)}</div><div class="l">إجمالي الربح</div></div>
    <div class="card stat"><div class="n">${r.tickets_closed}<span class="muted" style="font-size:14px"> / ${r.tickets_created}</span></div><div class="l">اتقفل / اتسجّل</div></div><div class="card stat"><div class="n">${bigMoney(r.inventory_value)}</div><div class="l">قيمة المخزون (بالتكلفة)</div></div></div>
  <div class="grid g2" style="margin-top:14px">
    <div class="card"><h2>صافي الربح</h2><table><tr><td>إجمالي الربح</td><td class="right">${money(r.net.gross_profit)}</td></tr><tr><td>المصاريف</td><td class="right">−${money(r.net.expenses)}</td></tr>${r.net.staff_paid == null ? `<tr><td>عمولات الفنيين</td><td class="right">−${money(r.net.commissions)}</td></tr>` : `<tr><td>اللي اتدفع للموظفين (مرتبات وعمولات وسلف)</td><td class="right">−${money(r.net.staff_paid)}</td></tr>`}
      ${r.net.warranty_cost ? `<tr><td>قطع رجوع الضمان</td><td class="right">−${money(r.net.warranty_cost)}</td></tr>` : ''}${r.net.shift_diff ? `<tr><td>عجز وزيادة الورديات</td><td class="right">${money(r.net.shift_diff)}</td></tr>` : ''}${r.net.other_income ? `<tr><td>دخل تاني</td><td class="right">${money(r.net.other_income)}</td></tr>` : ''}<tr><td><b>الصافي</b></td><td class="right"><b>${money(r.net.profit)}</b></td></tr></table></div>
    <div class="card"><h2>المصاريف</h2><table>${r.expenses.map((x) => `<tr><td>${esc(x.category)}</td><td class="right">${money(x.amount)}</td></tr>`).join('') || `<tr><td class="muted">${has('treasury') ? 'مفيش مصاريف في الفترة دي.' : 'شغّل الخزنة من الإعدادات علشان تسجّل المصاريف.'}</td></tr>`}</table></div>
    <div class="card"><h2>المبيعات اليومية</h2>${r.daily.map((x) => `<div class="row small" style="margin:3px 0"><span style="width:84px">${d(x.day)}</span><div class="grow"><div class="bar" style="width:${(x.revenue / max) * 100}%"></div></div><span style="width:80px" class="right">${money(x.revenue)}</span></div>`).join('') || '<div class="muted">مفيش مبيعات في الفترة دي.</div>'}</div>
    <div class="card"><h2>المدفوعات حسب الطريقة</h2><table>${r.payments_by_method.map((p) => `<tr><td>${esc(nameOf(p.method))}</td><td class="right">${money(p.amount)}</td></tr>`).join('') || '<tr><td class="muted">مفيش</td></tr>'}</table>
      <h2 style="margin-top:14px">ملخص</h2><table><tr><td>الفواتير</td><td class="right">${r.sales.invoices}</td></tr><tr><td>الضريبة المحصّلة</td><td class="right">${money(r.sales.tax)}</td></tr><tr><td>تكلفة البضاعة</td><td class="right">${money(r.sales.cogs)}</td></tr>${r.refunds.n ? `<tr><td>مرتجعات (${r.refunds.n})</td><td class="right">${money(r.refunds.amount)}</td></tr>` : ''}<tr><td>فلوس عند العملاء</td><td class="right">${money(r.sales.outstanding)}</td></tr></table></div>
    <div class="card"><h2>أكتر أجهزة اتصلحت</h2><table>${r.top_repairs.map((x) => `<tr><td>${esc(x.device)}</td><td class="right">${x.n}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table></div>
    <div class="card"><h2>الأكتر مبيعًا</h2><table>${r.top_items.map((x) => `<tr><td>${esc(x.description)}</td><td class="right">${x.qty}</td><td class="right">${money(x.revenue)}</td></tr>`).join('') || '<tr><td class="muted">—</td></tr>'}</table></div>
    <div class="card"><h2>المفتوح حسب الحالة</h2><table>${r.tickets_by_status.filter((x) => !S.closed_statuses.includes(x.status)).map((x) => `<tr><td>${statusPill(x.status)}</td><td class="right">${x.n}</td></tr>`).join('')}</table>
      ${r.deposits_held ? `<p class="small muted" style="margin-bottom:0">عرابين على أوامر لسه من غير فاتورة: <b>${money(r.deposits_held)}</b></p>` : ''}</div>
  </div>
  <div class="card" style="margin-top:14px"><h2>الربح حسب نوع الصيانة</h2>${r.by_repair_type.length ? `<div class="table-wrap"><table><tr><th>نوع الصيانة</th><th class="right">العدد</th><th class="right">الإيراد</th><th class="right">تكلفة القطع</th><th class="right">الربح</th><th class="right">للجهاز الواحد</th><th class="right">هامش الربح</th></tr>
    ${r.by_repair_type.map((x) => `<tr><td>${esc(x.repair_type)}</td><td class="right">${x.jobs}</td><td class="right">${money(x.revenue)}</td><td class="right">${money(x.cost)}</td><td class="right"><b>${money(x.profit)}</b></td><td class="right">${money(x.profit_per_job)}</td><td class="right">${x.margin_pct}%</td></tr>`).join('')}</table></div>` : '<div class="muted">مفيش صيانات طلعت لها فواتير في الفترة دي.</div>'}
    <p class="small muted" style="margin-bottom:0">الإيراد قبل الضريبة وبعد الخصم، من الصيانات اللي طلعت لها فواتير.</p></div>
  <div class="card" style="margin-top:14px"><h2>الفنيين</h2>${r.by_technician.length ? `<div class="table-wrap"><table><tr><th>الفني</th><th class="right">المقفول</th><th class="right">ساعات الشغل</th><th class="right">الإيراد</th><th class="right">الربح</th><th class="right">الإيراد / ساعة</th><th class="right">رجع ضمان</th><th class="right">العمولة</th></tr>
    ${r.by_technician.map((x) => `<tr><td>${esc(x.tech)}</td><td class="right">${x.closed}</td><td class="right">${x.hours}</td><td class="right">${money(x.revenue)}</td><td class="right">${money(x.profit)}</td><td class="right">${x.hours ? money(x.revenue / x.hours) : '—'}</td><td class="right">${x.returns || '—'}</td><td class="right">${x.commission_rate || x.commission ? `<b>${money(x.commission)}</b> <span class="small muted">(${x.commission_rate}%)</span>` : '<span class="muted small">من غير نسبة</span>'}</td></tr>`).join('')}</table></div>` : '<div class="muted">—</div>'}
    <p class="small muted" style="margin-bottom:0">العمولة بتتسجّل لما العميل يدفع كله، وبالنسبة اللي كانت وقتها. النسبة من الإعدادات ← الموظفين، وطريقة الحساب من الإعدادات ← الصيانة.</p></div>`;
  $('#rf').onsubmit = (e) => { e.preventDefault(); location.hash = '#/reports?' + new URLSearchParams(form(e.target)); };
  $('#csv').onclick = () => { const q2 = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`; const csv = ['اليوم,الفواتير,الإيراد', ...r.daily.map((x) => `${x.day},${x.invoices},${Number(x.revenue).toFixed(2)}`), '', 'نوع الصيانة,العدد,الإيراد,تكلفة القطع,الربح,هامش الربح %', ...r.by_repair_type.map((x) => [x.repair_type, x.jobs, x.revenue, x.cost, x.profit, x.margin_pct].map(q2).join(',')), '', 'الفني,المقفول,الساعات,الإيراد,الربح,العمولة', ...r.by_technician.map((x) => [x.tech, x.closed, x.hours, x.revenue, x.profit, x.commission].map(q2).join(','))].join('\n'); download(`sales-${r.from}-${r.to}.csv`, '\ufeff' + csv, 'text/csv'); };
}

// ------------------------------------------------------------------ settings
async function pageSettings(el, tab = 'store') {
  const tabs = [['store', 'المحل'], ['tickets', 'الصيانة'], ['modules', 'الشاشات الاختيارية'], ['users', 'الموظفين'], ['ai', 'الذكاء الاصطناعي و API'], ['integrations', 'الربط مع برامج تانية']];
  el.innerHTML = pageTop('الإعدادات') + `<div class="tabs">${tabs.map(([k, l]) => `<a href="#/settings/${k}" class="${k === tab ? 'on' : ''}">${l}</a>`).join('')}</div><div id="tab"></div>`;
  const t = $('#tab');
  const saveForm = (f, fields) => act(async (e) => { const v = form(e.target); const patch = {}; for (const k of fields) patch[k] = v[k]; S = await PUT('/settings', patch); refreshLogo(); toast('اتحفظ'); });
  if (tab === 'store') {
    t.innerHTML = `<form class="card" id="sf"><div class="grid g2">${field('اسم المحل', inp('store_name', S.store_name))}${field('الموبايل', inp('store_phone', S.store_phone))}${field('الإيميل', inp('store_email', S.store_email))}${field('العنوان', inp('store_address', S.store_address))}${field('مواعيد العمل', inp('store_hours', S.store_hours))}${field('العملة (كود زي EGP)', inp('currency', S.currency))}${field('الضريبة % (بتتضاف على السعر)', inp('tax_rate', S.tax_rate, 'type="number" step="0.001" min="0"'))}${field('المنطقة الزمنية', inp('timezone', S.timezone, 'list="tzs" placeholder="Africa/Cairo"') + `<datalist id="tzs">${(Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : []).map((z) => `<option value="${z}">`).join('')}</datalist>`)}${field('رابط البرنامج على الإنترنت (للينكات المتابعة)', inp('public_url', S.public_url, 'placeholder="https://repairs.myshop.com"'))}</div>
      ${field('الشروط (بتظهر في الإيصال ووقت التوقيع)', `<textarea name="terms">${esc(S.terms)}</textarea>`)}<button class="btn primary">حفظ</button></form>
      <div class="card" style="margin-top:14px"><h2>نسخة احتياطية</h2><p class="small muted">ملف فيه العملاء والأوامر والفواتير والمخزون وباسوردات الأجهزة. احفظه في مكان أمين، مرة كل أسبوع على الأقل.</p><button class="btn" id="backup">نزّل نسخة احتياطية</button>
      <h3 style="margin-top:18px">رجّع من نسخة احتياطية</h3><p class="small muted">بتمسح كل البيانات الموجودة دلوقتي وتحط مكانها اللي في الملف. الباسوردات مش في الملف، فأي موظف مش موجود هنا دلوقتي هتعمل له باسورد جديد.</p><input type="file" id="rfile" accept=".json,application/json" aria-label="ملف النسخة الاحتياطية"><button class="btn danger" id="restore" style="margin-top:8px" disabled>رجّع النسخة دي</button></div>`;
    let file = null;
    $('#rfile').onchange = act(async (e) => { file = null; $('#restore').disabled = true; try { file = JSON.parse(await e.target.files[0].text()); } catch { throw new Error('الملف ده مش نسخة احتياطية سليمة من السيستم'); } $('#restore').disabled = false; });
    $('#restore').onclick = act(async () => {
      const n = (k) => file.tables?.[k]?.length || 0;
      if (prompt(`النسخة من ${dt(file.exported_at)}: ${n('customers')} عميل، ${n('tickets')} أمر صيانة، ${n('invoices')} فاتورة.\nكل البيانات الحالية هتتمسح. نزّل نسخة منها الأول.\n\nاكتب كلمة "رجّع" علشان تكمّل`)?.trim().replace('ّ', '') !== 'رجع') return;
      await POST('/restore', file); alert('البيانات رجعت.'); location.hash = '#/'; location.reload();
    });
    $('#backup').onclick = act(async () => { download(`unifixer-backup-${today()}.json`, JSON.stringify(await GET('/backup')), 'application/json'); });
    $('#sf').onsubmit = saveForm($('#sf'), ['store_name', 'store_phone', 'store_email', 'store_address', 'store_hours', 'currency', 'tax_rate', 'timezone', 'public_url', 'terms']);
  }
  if (tab === 'tickets') {
    t.innerHTML = `<form class="card" id="sf"><div class="grid g2">${field('بداية رقم أمر الصيانة', inp('ticket_prefix', S.ticket_prefix, 'dir="ltr"'))}${field('بداية رقم الفاتورة', inp('invoice_prefix', S.invoice_prefix, 'dir="ltr"'))}${field('الضمان الافتراضي (أيام)', inp('default_warranty_days', S.default_warranty_days, 'type="number"'))}${field('رسوم الكشف', inp('diagnostic_fee', S.diagnostic_fee, 'type="number" step="0.01"'))}</div>
      ${field('الحالات بالترتيب (كل حالة في سطر)', `<textarea name="ticket_statuses" rows="8">${esc(S.ticket_statuses.join('\n'))}</textarea>`)}
      ${field('الحالات المقفولة (كل حالة في سطر)', `<textarea name="closed_statuses">${esc(S.closed_statuses.join('\n'))}</textarea>`)}
      <div class="grid g2">${field('حالات "جاهز للاستلام" (كل حالة في سطر)', `<textarea name="ready_statuses">${esc(S.ready_statuses.join('\n'))}</textarea>`)}
      ${field('حالات الإلغاء (مش بتظهر للعميل كخطوة)', `<textarea name="cancelled_statuses">${esc(S.cancelled_statuses.join('\n'))}</textarea>`)}</div>
      ${field('بلّغ العميل لما الحالة تبقى (كل حالة في سطر)', `<textarea name="notify_statuses">${esc(S.notify_statuses.join('\n'))}</textarea>`)}
      ${field('بنود فحص الجهاز (كل بند في سطر)', `<textarea name="checklist" rows="8">${esc(S.checklist.join('\n'))}</textarea>`)}
      <div class="grid g2">${field('أنواع الصيانة (كل نوع في سطر)', `<textarea name="repair_types" rows="8">${esc((S.repair_types || []).join('\n'))}</textarea>`)}
      ${field('خانات إضافية لأمر الصيانة (كل خانة في سطر)', `<textarea name="ticket_custom_fields" rows="8" placeholder="اللون\nالمساحة">${esc((S.ticket_custom_fields || []).join('\n'))}</textarea>`)}</div>
      ${field('عمولة الفني بتتحسب من', sel('commission_basis', [['net', 'الصافي (السعر − القطع − الخصومات اللي تحت)'], ['profit', 'الربح (السعر − القطع)'], ['revenue', 'السعر كله']], S.commission_basis))}
      <div class="grid g2">${field('خصم عن كل قطعة (في حساب الصافي)', inp('commission_part_fee', S.commission_part_fee, 'type="number" min="0" step="0.01"'))}${field('خصم الريسبشن عن كل جهاز (في حساب الصافي)', inp('commission_reception_fee', S.commission_reception_fee, 'type="number" min="0" step="0.01"'))}</div>
      <label class="check" style="margin-bottom:12px"><input type="checkbox" name="warranty_commission_back" ${S.warranty_commission_back ? 'checked' : ''}> لو الجهاز رجع ضمان، عمولته تتخصم من الفني</label>
      <p class="small muted">العمولة بتتسجّل لما العميل يدفع كله. الخصومات بتتشال من الحساب قبل نسبة الفني ومش بتتسجّل كمصروف.</p>
      <p class="small muted">الإبلاغ التلقائي بالإيميل أو SMS محتاج إعدادات على السيرفر (في README). واتساب بيتبعت بزرار من صفحة أمر الصيانة.</p><button class="btn primary">حفظ</button></form>`;
    $('#sf').onsubmit = act(async (e) => { const v = form(e.target); const lines = (k) => v[k].split('\n').map((x) => x.trim()).filter(Boolean); S = await PUT('/settings', { ticket_prefix: v.ticket_prefix, invoice_prefix: v.invoice_prefix, default_warranty_days: v.default_warranty_days, diagnostic_fee: v.diagnostic_fee, ticket_statuses: lines('ticket_statuses'), closed_statuses: lines('closed_statuses'), ready_statuses: lines('ready_statuses'), cancelled_statuses: lines('cancelled_statuses'), notify_statuses: lines('notify_statuses'), checklist: lines('checklist'), repair_types: lines('repair_types'), ticket_custom_fields: lines('ticket_custom_fields'), commission_basis: v.commission_basis, commission_part_fee: v.commission_part_fee, commission_reception_fee: v.commission_reception_fee, warranty_commission_back: v.warranty_commission_back }); toast('اتحفظ'); });
  }
  if (tab === 'modules') await modulesTab(t);
  if (tab === 'users') {
    const users = await GET('/users');
    t.innerHTML = `<div class="card"><div class="row" style="justify-content:space-between"><h2>الموظفين</h2><button class="btn primary" id="nu">+ موظف جديد</button></div><table><tr><th>الاسم</th><th>الإيميل</th><th>الصلاحية</th><th class="right">العمولة</th><th>الحالة</th><th></th></tr>${users.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(nameOf(u.role))}</td><td class="right">${u.commission_rate ? u.commission_rate + '%' : '—'}</td><td>${u.active ? '<span class="pill ok">نشط</span>' : '<span class="pill">موقوف</span>'}</td><td class="right"><button class="btn sm" data-u="${u.id}">تعديل</button></td></tr>`).join('')}</table>
      <p class="small muted"><b>فني</b>: الصيانة والعملاء، من غير أسعار الشراء · <b>كاشير</b>: زيادة عليهم البيع والدفع والوردية · <b>مدير</b>: زيادة عليهم المخزون والمرتجع والمشتريات والتقارير وإلغاء الفواتير · <b>صاحب المحل</b>: زيادة عليهم الإعدادات والموظفين.</p></div>`;
    const edit = (u) => { const m = modal(`<h2>${u ? 'تعديل المستخدم' : 'مستخدم جديد'}</h2><form id="uf">${field('الاسم', inp('name', u?.name, 'required autofocus'))}${field('الإيميل', inp('email', u?.email, 'type="email" required'))}${field('الصلاحية', sel('role', ROLES, u?.role || 'tech'))}${field(`نسبة العمولة % (التغيير بيمشي على الشغل الجديد بس)`, inp('commission_rate', u?.commission_rate || 0, 'type="number" min="0" max="100" step="0.5"'))}${field(u ? 'باسورد جديد (سيبه فاضي لو مش هتغيّره)' : 'الباسورد (8 حروف على الأقل)', inp('password', '', `type="password" ${u ? '' : 'required minlength="8"'}`))}${u ? `<label class="check" style="margin-bottom:12px"><input type="checkbox" name="active" ${u.active ? 'checked' : ''}> نشط</label>` : ''}<button class="btn primary">حفظ</button></form>`);
      $('#uf', m).onsubmit = act(async (e) => { const f = form(e.target); if (!f.password) delete f.password; u ? await PUT('/users/' + u.id, f) : await POST('/users', f); closeModal(); pageSettings(el, 'users'); }); };
    $('#nu').onclick = () => edit(null); $$('[data-u]', t).forEach((b) => (b.onclick = () => edit(users.find((u) => u.id == b.dataset.u))));
  }
  if (tab === 'ai') {
    const keys = await GET('/api-keys');
    const base = (S.public_url || location.origin).replace(/\/$/, '');
    t.innerHTML = `<div class="grid g2"><div class="card"><h2>وصّل Claude أو ChatGPT</h2>
      <p>البرنامج فيه <b>سيرفر MCP</b>، فتقدر تسأل المساعد عن أوامر الصيانة والأسعار والمخزون والتقارير، وتخليه يحجز مواعيد.</p>
      <h3>1. اعمل مفتاح</h3><p class="small">اعمل مفتاح من هنا وانسخه (بيظهر مرة واحدة).</p>
      <h3>2. ضيف الرابط في المساعد</h3><div class="small"><b>Claude</b> : <bdi dir="ltr">Settings → Connectors → Add custom connector</bdi> والصق الرابط اللي تحت.<br><b>ChatGPT</b>: <bdi dir="ltr">Settings → Apps & Connectors → Advanced → Developer mode → Create connector</bdi> والصق الرابط، واختار No authentication.<br><b>Claude Code</b>: <span class="mono">claude mcp add --transport http openrepairpos ${esc(base)}/mcp --header "Authorization: Bearer YOUR_KEY"</span></div>
      <div class="code" style="margin-top:8px">${esc(base)}/mcp/YOUR_KEY</div>
      <p class="small muted">لازم البرنامج يكون على الإنترنت بـ HTTPS علشان المساعد يوصل له. عامل الرابط ده زي الباسورد.</p></div>
      <div class="card"><div class="row" style="justify-content:space-between"><h2>المفاتيح</h2><button class="btn primary" id="nk">+ مفتاح جديد</button></div><div id="newkey"></div>
      ${keys.length ? `<table><tr><th>الاسم</th><th>المفتاح</th><th>آخر استخدام</th><th></th></tr>${keys.map((k) => `<tr><td>${esc(k.name)}</td><td class="mono">${esc(k.prefix)}…</td><td>${k.last_used_at ? dt(k.last_used_at) : 'لسه'}</td><td class="right"><button class="btn sm danger" data-k="${k.id}">إلغاء</button></td></tr>`).join('')}</table>` : '<div class="muted">مفيش مفاتيح لسه.</div>'}
      <p class="small muted">نفس المفاتيح بتشتغل مع REST API: <span class="mono">Authorization: Bearer orp_…</span></p></div></div>`;
    $('#nk').onclick = act(async () => { const name = prompt('اكتب اسم للمفتاح (مثلًا Claude أو ChatGPT)', 'Claude'); if (!name) return; const k = await POST('/api-keys', { name }); await pageSettings(el, 'ai'); $('#newkey').innerHTML = `<div class="card note-new" style="margin:10px 0"><b>انسخه دلوقتي، مش هيظهر تاني.</b><div class="code" style="margin-top:6px">MCP URL: ${esc(base)}/mcp/${esc(k.key)}\nKey: ${esc(k.key)}</div><p class="small muted" style="margin:6px 0">لو المساعد بيدعم Authorization: Bearer استخدمها، لأن الروابط ممكن تتسجّل في السجلات.</p><button class="btn sm" id="cp">انسخ الرابط</button></div>`; $('#cp').onclick = () => navigator.clipboard.writeText(`${base}/mcp/${k.key}`).then(() => toast('اتنسخ')); });
    $$('[data-k]', t).forEach((b) => (b.onclick = act(async () => { if (!confirm('تلغي المفتاح ده؟ أي مساعد مستخدمه هيقف.')) return; await DEL('/api-keys/' + b.dataset.k); pageSettings(el, 'ai'); })));
  }
  if (tab === 'integrations') {
    const EVENTS = ['ticket.created', 'ticket.status_changed', 'ticket.deposit', 'invoice.created', 'invoice.paid', 'invoice.voided', 'customer.created', 'appointment.booked', 'stock.low'];
    const hooks = [...(S.webhooks || [])];
    const draw = () => {
      t.innerHTML = `<div class="card"><h2>الربط مع برامج تانية</h2><p>ابعت الأحداث لبرامج تانية زي Zapier وMake وn8n. البرنامج بيبعت JSON لكل رابط لما الحدث يحصل.</p>
        ${hooks.map((h, i) => `<div class="card" style="margin-bottom:10px;box-shadow:none"><div class="row"><input class="grow" data-url="${i}" value="${esc(h.url)}" placeholder="https://hooks.zapier.com/…"><button class="btn sm danger" data-del="${i}">شيل</button></div>
          <div class="checks" style="margin-top:8px"><label class="check"><input type="checkbox" data-ev="${i}" value="*" ${(h.events || ['*']).includes('*') ? 'checked' : ''}> كل الأحداث</label>${EVENTS.map((e) => `<label class="check"><input type="checkbox" data-ev="${i}" value="${e}" ${(h.events || []).includes(e) ? 'checked' : ''}> ${e}</label>`).join('')}</div></div>`).join('') || '<div class="muted" style="margin-bottom:10px">مفيش روابط لسه.</div>'}
        <div class="row"><button class="btn" id="wadd">+ رابط جديد</button><button class="btn primary" id="wsave">حفظ</button><button class="btn" id="wtest">ابعت تجربة</button></div>
        <p class="small muted">شكل البيانات: <span class="mono">{ event, at, data }</span>. لو ضبطت <span class="mono">WEBHOOK_SECRET</span> على السيرفر، كل طلب بيتوقّع في <span class="mono">X-OpenRepairPOS-Signature</span>.</p></div>`;
      const collect = () => hooks.forEach((h, i) => { h.url = $(`[data-url="${i}"]`, t).value.trim(); const ev = $$(`[data-ev="${i}"]:checked`, t).map((x) => x.value); h.events = ev.includes('*') || !ev.length ? ['*'] : ev; });
      $('#wadd', t).onclick = () => { collect(); hooks.push({ url: '', events: ['*'] }); draw(); };
      $$('[data-del]', t).forEach((b) => (b.onclick = () => { collect(); hooks.splice(Number(b.dataset.del), 1); draw(); }));
      $('#wsave', t).onclick = act(async () => { collect(); S = await PUT('/settings', { webhooks: hooks.filter((h) => h.url) }); toast('الروابط اتحفظت'); });
      $('#wtest', t).onclick = act(async () => { await POST('/webhooks/test'); toast('التجربة اتبعتت للروابط المحفوظة'); });
    };
    draw();
  }
}

// ------------------------------------------------------------------ optional screens
async function modulesTab(t) {
  const accounts = has('treasury') ? (await GET('/treasury')).accounts : [];
  const toggle = (k, title, text) => `<label class="check" style="align-items:flex-start;margin:10px 0"><input type="checkbox" name="${k}" ${has(k) ? 'checked' : ''}><span><b>${title}</b><br><span class="small muted">${text}</span></span></label>`;
  t.innerHTML = `<form class="card" id="mf"><h2>شغّل اللي بتستخدمه بس</h2>
      ${toggle('treasury', 'الخزنة والمصاريف', 'رصيد الدرج والمحفظة وإنستاباي والبنك، والمصاريف، والتحويل بينهم، وصافي الربح.')}
      ${toggle('shifts', 'ورديات الكاشير', 'عدّ الدرج في أول وآخر كل وردية، والعجز والزيادة بيبانوا لوحدهم. محتاجة الخزنة.')}
      ${toggle('credit', 'البيع الآجل بحدود', 'محدش يشتري بالآجل غير اللي المدير سمح له، ولحد مبلغ معيّن.')}
      ${toggle('slots', 'أماكن الأجهزة', 'كل جهاز له مكان في الأدراج، وخريطة بالفاضي والمليان.')}
      ${toggle('suppliers', 'حسابات الموردين', 'اللي عليك لكل مورد. البضاعة اللي بتستلمها بتتضاف لوحدها، والدفعات بتتخصم.')}
      ${toggle('fits', 'توافق القطع', 'أنهي موديلات بتاخد نفس الشاشة أو البطارية، مع الموجود عندك منها.')}
      ${toggle('payroll', 'المرتبات والسلف', 'مرتب وعمولة وسلف كل موظف كل شهر، والباقي له. لصاحب المحل بس.')}
      ${toggle('wanted', 'طلبات العملاء', 'اللي العملاء سألوا عليه ومش عندك، ورسالة واتساب لما يوصل.')}
      ${toggle('followup', 'متابعة بعد التسليم', 'قايمة بالعملاء اللي تسأل عليهم بعد الصيانة بكام يوم.')}
      ${toggle('dealers', 'سعر التجار', 'سعر تاني لكل صنف، بيظهر لوحده للعميل اللي معلّم عليه إنه تاجر.')}
      <div class="hr"></div><div class="grid g2">${field('المتابعة بعد التسليم بكام يوم', inp('followup_days', S.followup_days, 'type="number" min="1" max="90"'))}${field('رسالة المتابعة. {الاسم} و{الجهاز} و{المحل} بيتبدّلوا لوحدهم', `<textarea name="followup_text" rows="3">${esc(S.followup_text)}</textarea>`)}
      ${field('أسماء الأدراج (كل درج في سطر)', `<textarea name="slot_sections" dir="ltr" rows="5">${esc(S.slot_sections.join('\n'))}</textarea>`)}${field('كام جهاز في الدرج', inp('slot_count', S.slot_count, 'type="number" min="1" max="9"'))}
      ${field('بنود المصاريف (كل بند في سطر)', `<textarea name="expense_categories" rows="9">${esc(S.expense_categories.join('\n'))}</textarea>`)}${field('أقصى خصم للي أقل من مدير (%)', inp('staff_max_discount', S.staff_max_discount, 'type="number" min="0" max="100"'))}</div>
      <label class="check" style="margin-bottom:12px"><input type="checkbox" name="tech_can_sell" ${S.tech_can_sell ? 'checked' : ''}> الفني يقدر يبيع ويستلم فلوس</label>
      <button class="btn primary">حفظ</button></form>
    ${has('treasury') ? `<div class="card" style="margin-top:14px"><div class="row" style="justify-content:space-between"><h2>الخزن والمحافظ</h2><button class="btn sm" id="acc">+ خزنة أو محفظة</button></div>
      <table>${accounts.map((a) => `<tr><td>${esc(a.name)} <span class="small muted">${ACCOUNT_TYPES[a.type]}</span>${a.active ? '' : ' <span class="pill">مقفولة</span>'}</td><td class="right">${money(a.balance)}</td><td class="right"><button class="btn sm" data-acc="${a.id}">تعديل</button></td></tr>`).join('')}</table>
      <h3 style="margin-top:14px">كل طريقة دفع بتدخل فين؟</h3><form id="mm"><div class="grid g3">${PAY_METHODS.map(([k, l]) => field(l, sel(k, accounts.filter((a) => a.active).map((a) => [a.id, a.name]), S.method_accounts[k]))).join('')}</div><button class="btn">احفظ الربط</button></form></div>` : ''}`;
  $('#mf').onsubmit = act(async (e) => {
    const v = form(e.target); const lines = (k) => v[k].split('\n').map((x) => x.trim()).filter(Boolean);
    const first = v.treasury && !has('treasury') && !Object.keys(S.method_accounts).length;
    S = await PUT('/settings', { features: { treasury: v.treasury || v.shifts, shifts: v.shifts, ...Object.fromEntries(['credit', 'slots', 'suppliers', 'fits', 'payroll', 'wanted', 'followup', 'dealers'].map((k) => [k, v[k]])) }, followup_days: v.followup_days, followup_text: v.followup_text, slot_sections: lines('slot_sections'), slot_count: v.slot_count, expense_categories: lines('expense_categories'), staff_max_discount: v.staff_max_discount, tech_can_sell: v.tech_can_sell });
    toast(first ? 'اتحفظ. اكتب الرصيد الموجود دلوقتي في كل خزنة من زرار تعديل' : 'اتحفظ');
    $('.shell').remove(); route(); // the side menu follows the choices
  });
  const edit = (a) => {
    const m = modal(`<h2>${a ? 'تعديل' : 'خزنة أو محفظة جديدة'}</h2><form id="af2">${field('الاسم', inp('name', a?.name, 'required autofocus'))}${a ? '' : field('النوع', sel('type', Object.entries(ACCOUNT_TYPES), 'wallet'))}${field('رصيد أول المدة (مرة واحدة، قبل أي حركة)', inp('opening', '', 'type="number" min="0" step="0.01"'))}${a ? `<label class="check" style="margin-bottom:12px"><input type="checkbox" name="active" ${a.active ? 'checked' : ''}> شغالة</label>` : ''}<button class="btn primary">حفظ</button></form>`);
    $('#af2', m).onsubmit = act(async (e) => { const f = form(e.target); await (a ? PUT('/accounts/' + a.id, f) : POST('/accounts', f)); closeModal(); modulesTab(t); });
  };
  if ($('#acc')) $('#acc').onclick = () => edit(null);
  $$('[data-acc]', t).forEach((b) => (b.onclick = () => edit(accounts.find((a) => a.id == b.dataset.acc))));
  if ($('#mm')) $('#mm').onsubmit = act(async (e) => { S = await PUT('/settings', { method_accounts: form(e.target) }); toast('اتحفظ'); });
}
const ACCOUNT_TYPES = { cash: 'درج كاش', wallet: 'محفظة موبايل', instapay: 'إنستاباي', bank: 'بنك' };
const MOVE_TYPES = { opening: 'رصيد أول المدة', sale: 'دفع فاتورة', deposit: 'عربون', deposit_back: 'رد عربون', void: 'إلغاء فاتورة', refund: 'مرتجع', expense: 'مصروف', purchase: 'شراء بضاعة', owner_in: 'صاحب المحل حط فلوس', owner_out: 'صاحب المحل سحب', other_income: 'دخل تاني', transfer: 'تحويل', supplier: 'دفعة لمورد', salary: 'مرتب أو سلفة', shift_diff: 'فرق وردية' };

async function pageTreasury(el) {
  const manager = isRole('manager');
  const [x, moves] = await Promise.all([GET('/treasury'), manager ? GET('/treasury/moves') : []]);
  const accounts = x.accounts.filter((a) => a.active);
  const pick = (name, label, id) => field(label, sel(name, accounts.map((a) => [a.id, a.name + (a.balance == null ? '' : ` (${money(a.balance)})`)]), id || accounts[0]?.id));
  el.innerHTML = pageTop('الخزنة', `<button class="btn primary" id="exp">+ مصروف</button>${manager ? '<button class="btn" id="mov">تحويل</button><button class="btn" id="oth">حركة تانية</button>' : ''}`) + `
  <div class="grid g4">${accounts.map((a) => `<div class="card stat"><div class="n">${a.balance == null ? '—' : bigMoney(a.balance)}</div><div class="l">${esc(a.name)}</div>
    ${a.type === 'cash' && x.shifts ? `<div class="small muted" style="margin:8px 0">${a.shift ? `وردية ${esc(a.shift.opened_name || '')} من ${dt(a.shift.opened_at)}` : 'مفيش وردية مفتوحة'}</div>${a.shift ? (manager || a.shift.opened_by === ME.id ? `<button class="btn sm" data-close="${a.id}">اقفل الوردية</button>` : '') : `<button class="btn sm primary" data-open="${a.id}">افتح وردية</button>`}` : ''}</div>`).join('')}</div>
  ${manager ? `<div class="card" style="margin-top:14px"><h2>آخر الحركات</h2>${moves.length ? `<div class="table-wrap"><table><tr><th>الحركة</th><th class="right">المبلغ</th><th>الخزنة</th><th>مين</th><th>التاريخ</th><th></th></tr>${moves.map((m) => `<tr><td>${MOVE_TYPES[m.type] || esc(m.type)}${m.category ? `: ${esc(m.category)}` : ''}<div class="small muted">${m.ref_type === 'invoice' ? `<a href="#/invoices/${m.ref_id}">${esc(m.note)}</a>` : m.ref_type === 'ticket' ? `<a href="#/tickets/${m.ref_id}">${esc(m.note)}</a>` : esc(m.note)}</div></td><td class="right"><b>${ltr(`${m.amount > 0 ? '+' : '−'}${Math.abs(m.amount).toLocaleString('en')}`)}</b></td><td>${esc(m.account_name)}</td><td>${esc(m.user_name || '')}</td><td>${dt(m.created_at)}</td><td class="right">${m.can_reverse ? `<button class="btn sm" data-rev="${m.id}">تراجع</button>` : m.reversed_by ? '<span class="pill">اتلغت</span>' : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty">مفيش حركات لسه.</div>'}</div>` : ''}
  ${manager && x.shifts ? `<div class="card" style="margin-top:14px"><h2>الورديات</h2>${x.recent_shifts.length ? `<div class="table-wrap"><table><tr><th>الدرج</th><th>فتحها</th><th>قفلها</th><th class="right">المفروض</th><th class="right">الموجود</th><th class="right">الفرق</th></tr>${x.recent_shifts.map((s) => `<tr class="click" data-href="#/shifts/${s.id}"><td>${esc(s.account_name)}</td><td>${esc(s.opened_name || '')}<div class="small muted">${dt(s.opened_at)}</div></td><td>${s.closed_at ? `${esc(s.closed_name || '')}<div class="small muted">${dt(s.closed_at)}</div>` : '<span class="pill ok">مفتوحة</span>'}</td><td class="right">${s.closed_at ? money(s.expected) : ''}</td><td class="right">${s.closed_at ? money(s.counted) : ''}</td><td class="right">${s.closed_at ? diffPill(s.diff) : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty">مفيش ورديات لسه.</div>'}</div>` : ''}`;
  bindRows(el);
  const reload = () => pageTreasury(el);
  const ask = (title, body, url, done = 'اتسجّل') => { const m = modal(`<h2>${title}</h2><form id="xf">${body}<button class="btn primary">سجّل</button></form>`); $('#xf', m).onsubmit = act(async (e) => { const r = await POST(url, form(e.target)); closeModal(); toast(typeof done === 'function' ? done(r) : done); reload(); }); };
  const amount = field('المبلغ', inp('amount', '', 'type="number" step="0.01" min="0.01" required autofocus'));
  $('#exp').onclick = () => ask('مصروف جديد', amount + field('البند', sel('category', x.categories, x.categories[0])) + pick('account_id', 'من فين') + field('ملاحظة', inp('note')), '/treasury/entries');
  if ($('#mov')) $('#mov').onclick = () => ask('تحويل بين الخزن', amount + pick('from', 'من') + pick('to', 'لـ', accounts[1]?.id) + field('ملاحظة', inp('note')), '/treasury/transfers');
  if ($('#oth')) $('#oth').onclick = () => ask('حركة تانية', field('النوع', sel('type', ['owner_out', 'owner_in', 'purchase', 'other_income'].map((k) => [k, MOVE_TYPES[k]]), 'owner_out')) + amount + pick('account_id', 'الخزنة') + field('ملاحظة', inp('note')), '/treasury/entries');
  $$('[data-rev]', el).forEach((b) => (b.onclick = act(async () => { const reason = prompt('سبب التراجع؟'); if (!reason) return; await POST(`/treasury/moves/${b.dataset.rev}/reverse`, { reason }); toast('الحركة اتلغت'); reload(); })));
  $$('[data-open]', el).forEach((b) => (b.onclick = () => ask('افتح وردية', field('عدّ الدرج. فيه كام؟', inp('counted', '', 'type="number" step="0.01" min="0" required autofocus')) + `<input type="hidden" name="account_id" value="${b.dataset.open}">`, '/shifts', 'الوردية اتفتحت')));
  $$('[data-close]', el).forEach((b) => (b.onclick = () => {
    const a = accounts.find((y) => y.id == b.dataset.close); const others = accounts.filter((y) => y.id !== a.id);
    ask('اقفل الوردية', field('عدّ الدرج. فيه كام؟', inp('counted', '', 'type="number" step="0.01" min="0" required autofocus')) + (others.length ? `<div class="grid g2">${field('هتورّد كام؟ (اختياري)', inp('move_amount', '', 'type="number" step="0.01" min="0"'))}${field('هتروح فين', sel('move_to', others.map((y) => [y.id, y.name]), others[0].id))}</div>` : '') + field('ملاحظة', inp('note')), `/shifts/${a.shift.id}/close`, (r) => (!r.diff ? 'اتقفلت، والدرج مظبوط' : r.diff < 0 ? `اتقفلت، وفيه عجز ${money(-r.diff)}` : `اتقفلت، وفيه زيادة ${money(r.diff)}`));
  }));
}
const diffPill = (n) => (!n ? '<span class="pill ok">مظبوط</span>' : `<span class="pill bad">${n < 0 ? 'عجز' : 'زيادة'} ${money(Math.abs(n))}</span>`);
async function pageShift(el, id) {
  const s = await GET('/shifts/' + id);
  el.innerHTML = pageTop(`وردية ${esc(s.account_name)}`, '<button class="btn" id="printdoc">اطبع</button>') + `<div class="card" id="shift"><table>
    <tr><td>فتحها</td><td>${esc(s.opened_name || '')} · ${dt(s.opened_at)}</td></tr><tr><td>في الدرج أول الوردية</td><td>${money(s.opening_counted)}</td></tr>
    ${s.totals.map((x) => `<tr><td>${MOVE_TYPES[x.type] || esc(x.type)} (${x.n})</td><td>${money(x.amount)}</td></tr>`).join('')}
    ${s.closed_at ? `<tr><td>قفلها</td><td>${esc(s.closed_name || '')} · ${dt(s.closed_at)}</td></tr><tr><td>المفروض في الدرج</td><td>${money(s.expected)}</td></tr><tr><td>اللي اتعدّ</td><td>${money(s.counted)}</td></tr><tr><td><b>الفرق</b></td><td>${diffPill(s.diff)}</td></tr>` : ''}
    ${s.other_methods.map((x) => `<tr><td>${esc(nameOf(x.method))} في نفس الوقت</td><td>${money(x.amount)}</td></tr>`).join('')}${s.note ? `<tr><td>ملاحظة</td><td>${esc(s.note)}</td></tr>` : ''}</table></div>`;
  $('#printdoc').onclick = () => printHTML(`<div class="doc">${docHead('تقرير وردية', s.account_name, s.opened_at)}${$('#shift').innerHTML}</div>`);
}

// Free places for the device drop-downs; null when the shop doesn't use places.
const freePlaces = async () => (has('slots') ? (await GET('/slots')).sections.flatMap((s) => s.places.filter((p) => !p.ticket).map((p) => p.place)) : null);
async function pageSlots(el) {
  const x = await GET('/slots');
  const box = (p, t) => `<a class="slot ${t ? 'full' : ''}" ${t ? `href="#/tickets/${t.id}"` : ''}><b>${ltr(p)}</b>${t ? `<span>${esc([t.brand, t.model].join(' ').trim() || t.number)}</span><span class="small">${esc(t.customer_name)}</span>${statusPill(t.status)}` : '<span class="small muted">فاضي</span>'}</a>`;
  el.innerHTML = pageTop('أماكن الأجهزة') + `<div class="grid g2">${x.sections.map((s) => `<div class="card"><div class="row" style="justify-content:space-between"><h2>درج ${ltr(s.name)}</h2><span class="muted small">${s.places.filter((p) => !p.ticket).length} فاضي</span></div><div class="slots">${s.places.map((p) => box(p.place, p.ticket)).join('')}</div></div>`).join('')}</div>
    ${x.elsewhere.length ? `<div class="card" style="margin-top:14px"><h2>في أماكن مش في القايمة</h2><div class="slots">${x.elsewhere.map((t) => box(t.place, t)).join('')}</div></div>` : ''}`;
}

async function pageStatement(el, id) {
  const x = await GET(`/customers/${id}/statement`); const c = x.customer;
  const doc = () => `<div class="doc">${docHead('كشف حساب', `${c.first_name} ${c.last_name}`, new Date().toISOString())}<p>${ltr(c.phone)}</p>
    <div class="table-wrap"><table><tr><th>التاريخ</th><th>البيان</th><th style="text-align:end">عليه</th><th style="text-align:end">دفع</th><th style="text-align:end">الرصيد</th></tr>${x.rows.map((r) => `<tr><td>${d(r.at)}</td><td>${esc(r.text)}</td><td style="text-align:end">${r.amount > 0 ? money(r.amount) : ''}</td><td style="text-align:end">${r.amount < 0 ? money(-r.amount) : ''}</td><td style="text-align:end">${money(r.balance)}</td></tr>`).join('') || '<tr><td colspan="5">مفيش حركات.</td></tr>'}</table></div>
    <p><b>المطلوب: ${money(x.debt)}</b></p>${x.debt ? `<p class="small">${['لحد 30 يوم', 'من 31 لـ 60', 'من 61 لـ 90', 'أكتر من 90'].map((l, i) => (x.ages[i] ? `${l}: ${money(x.ages[i])}` : '')).filter(Boolean).join(' · ')}</p>` : ''}</div>`;
  el.innerHTML = pageTop(`كشف حساب ${esc(c.first_name)} ${esc(c.last_name)}`, `<button class="btn" id="printdoc">اطبع</button><a class="btn" href="#/customers/${c.id}">صفحة العميل</a>`) + `<div class="card">${doc()}</div>`;
  $('#printdoc').onclick = () => printHTML(doc());
}

// Goods back, money back, or both. The server works out the final figures; the summary here uses the same sums.
function refundForm(i, done) {
  const factor = i.subtotal ? (i.subtotal - i.discount) / i.subtotal : 0;
  const taxed = i.lines.reduce((a, l) => a + (l.taxable ? l.qty * l.unit_price * factor : 0), 0); const rate = taxed ? i.tax / taxed : 0;
  const due = i.total - i.refunded; const rows = i.lines.filter((l) => l.qty - l.returned > 0.004);
  const m = modal(`<h2>مرتجع من ${esc(i.number)}</h2><form id="rf2"><table><tr><th>البند</th><th>رجع كام</th><th>يدخل المخزون</th></tr>
      ${rows.map((l) => `<tr><td>${esc(l.description)}<div class="small muted">من ${l.qty - l.returned}</div></td><td style="width:90px"><input type="number" min="0" max="${l.qty - l.returned}" step="any" value="0" data-l="${l.id}" aria-label="الكمية الراجعة"></td><td>${l.item_id ? `<input type="checkbox" data-s="${l.id}" aria-label="يدخل المخزون" ${l.from_ticket ? '' : 'checked'}>` : ''}</td></tr>`).join('')}</table>
    ${field('أو رجّع مبلغ من غير بضاعة', inp('amount', '', `type="number" min="0" max="${due}" step="0.01"`))}
    <div class="grid g2">${field('الفلوس هترجع إزاي', sel('method', [...PAY_METHODS, ...(i.customer_id ? [['store_credit', 'رصيد للعميل']] : [])], 'cash'))}${field('السبب', inp('reason', '', 'required'))}</div>
    <p id="rsum"></p><button class="btn primary">سجّل المرتجع</button></form>`, { wide: true });
  const read = () => rows.map((l) => ({ line_id: l.id, qty: Number($(`[data-l="${l.id}"]`, m).value) || 0, restock: !!$(`[data-s="${l.id}"]`, m)?.checked })).filter((l) => l.qty > 0);
  const show = () => {
    const lines = read(); const amt = Math.min(due, lines.length ? lines.reduce((a, r) => { const l = i.lines.find((x) => x.id === r.line_id); return a + r.qty * l.unit_price * factor * (1 + (l.taxable ? rate : 0)); }, 0) : Number($('[name=amount]', m).value) || 0);
    const off = Math.min(amt, i.balance);
    $('[name=amount]', m).disabled = lines.length > 0;
    $('#rsum', m).innerHTML = amt ? `قيمة المرتجع ${money(amt)}. ${off ? `هيتشال ${money(off)} من اللي عليه، و` : ''}<b>يرجع له في إيده ${money(amt - off)}</b>` : '<span class="muted">اكتب الكمية الراجعة أو المبلغ.</span>';
  };
  $('#rf2', m).addEventListener('input', show); show();
  $('#rf2', m).onsubmit = act(async (e) => { const f = form(e.target); const lines = read(); await POST(`/invoices/${i.id}/refunds`, { lines: lines.length ? lines : null, amount: f.amount, method: f.method, reason: f.reason }); closeModal(); toast('المرتجع اتسجّل'); done(); });
}

// A small form in a dialog: post it, close, refresh.
function ask(title, body, send, done) {
  const m = modal(`<h2>${title}</h2><form id="xf">${body}<button class="btn primary">سجّل</button></form>`);
  $('#xf', m).onsubmit = act(async (e) => { const r = await send(form(e.target)); closeModal(); toast('اتسجّل'); done(r); });
}
const amountField = (value = '') => field('المبلغ', inp('amount', value, 'type="number" step="0.01" min="0.01" required autofocus'));
const accountField = async () => { if (!has('treasury')) return ''; const a = (await GET('/treasury')).accounts.filter((x) => x.active); return field('من فين', sel('account_id', a.map((x) => [x.id, `${x.name} (${money(x.balance)})`]), a[0]?.id)); };

async function pageSuppliers(el) {
  const rows = await GET('/suppliers');
  el.innerHTML = pageTop('الموردين', '<button class="btn primary" id="new">+ مورد</button>') + `<div class="card">${rows.length ? `<table><tr><th>المورد</th><th>الموبايل</th><th class="right">عليك له</th></tr>${rows.map((s) => `<tr class="click" data-href="#/suppliers/${s.id}"><td>${esc(s.name)}</td><td>${ltr(s.phone)}</td><td class="right"><b>${money(s.owed)}</b></td></tr>`).join('')}</table><p>الإجمالي: <b>${money(rows.reduce((a, s) => a + s.owed, 0))}</b></p>` : '<div class="empty">مفيش موردين لسه. المورد بيتضاف لوحده لما تستلم أمر شراء باسمه.</div>'}</div>`;
  bindRows(el);
  $('#new').onclick = () => ask('مورد جديد', field('الاسم', inp('name', '', 'required autofocus')) + field('الموبايل', inp('phone', '', 'type="tel"')) + field('ملاحظة', inp('note')), (f) => POST('/suppliers', f), (s) => (location.hash = '#/suppliers/' + s.id));
}
async function pageSupplier(el, id) {
  const s = await GET('/suppliers/' + id); const reload = () => pageSupplier(el, id);
  const TYPES = { purchase: 'بضاعة', payment: 'دفعة', opening: 'رصيد قديم', return: 'مرتجع للمورد' };
  el.innerHTML = pageTop(esc(s.name), `${s.owed > 0 ? '<button class="btn primary" id="pay">ادفع له</button><button class="btn" id="ret">مرتجع</button>' : ''}<button class="btn" id="open">رصيد قديم عليك</button><button class="btn" id="edit">تعديل</button>`) + `
    <div class="card stat"><div class="n">${bigMoney(s.owed)}</div><div class="l">عليك له</div><div class="muted">${ltr(s.phone)} ${esc(s.note)}</div></div>
    <div class="card" style="margin-top:14px"><h2>الحركات</h2>${s.moves.length ? `<div class="table-wrap"><table><tr><th>الحركة</th><th class="right">المبلغ</th><th>التاريخ</th><th>مين</th></tr>${s.moves.map((m) => `<tr><td>${TYPES[m.type]}${m.po_id ? ` <a href="#/purchase-orders/${m.po_id}">${esc(m.po_number)}</a>` : ''}<div class="small muted">${m.po_id ? '' : esc(m.note)}</div></td><td class="right">${m.amount > 0 ? '' : '−'}${money(Math.abs(m.amount))}</td><td>${dt(m.created_at)}</td><td>${esc(m.user_name || '')}</td></tr>`).join('')}</table></div>` : '<div class="empty">مفيش حركات لسه.</div>'}</div>`;
  const move = (type, title, extra = '') => ask(title, amountField() + extra + field('ملاحظة', inp('note')), (f) => POST(`/suppliers/${id}/moves`, { ...f, type }), reload);
  if ($('#pay')) $('#pay').onclick = act(async () => move('payment', `دفعة لـ ${esc(s.name)}`, await accountField()));
  if ($('#ret')) $('#ret').onclick = () => move('return', 'بضاعة رجعت للمورد', '<p class="small muted">ده بينزّل الحساب بس. عدّل كمية الصنف من المخزون.</p>');
  $('#open').onclick = () => move('opening', 'رصيد قديم عليك');
  $('#edit').onclick = () => ask('تعديل المورد', field('الاسم', inp('name', s.name, 'required autofocus')) + field('الموبايل', inp('phone', s.phone, 'type="tel"')) + field('ملاحظة', inp('note', s.note)), (f) => PUT('/suppliers/' + id, f), reload);
}

async function pageFits(el) {
  const manager = isRole('manager'); const q0 = new URLSearchParams(location.hash.split('?')[1] || '').get('q') || '';
  el.innerHTML = pageTop('توافق القطع', manager ? '<button class="btn primary" id="new">+ مجموعة</button><button class="btn" id="imp">استيراد من إكسل</button>' : '') + `<div class="card"><input id="q" aria-label="بحث بالموديل" placeholder="اكتب الموديل، مثلًا A54…" value="${esc(q0)}" autofocus><div id="res" style="margin-top:10px"></div></div><div id="sug"></div>`;
  let rows = [];
  const edit = (g, done = load) => {
    const m = modal(`<h2>${g?.id ? 'تعديل المجموعة' : 'موديلات بتاخد نفس القطعة'}</h2><form id="ff">${field('نوع القطعة', inp('part_type', g?.part_type, 'required list="ptypes" autofocus'))}<datalist id="ptypes">${['شاشة', 'باغة', 'بطارية', 'سوكت شحن', 'ضهر', 'اسكرينة'].map((x) => `<option value="${x}">`).join('')}</datalist>${field('الموديلات (كل موديل في سطر)', `<textarea name="models" rows="7" required>${esc((g?.models || []).join('\n'))}</textarea>`)}${field('ملاحظة', inp('note', g?.note))}
      <label class="check" style="margin-bottom:12px"><input type="checkbox" name="merge"> لو موديل متسجّل في مجموعة تانية من نفس النوع، ادمجهم</label><button class="btn primary">حفظ</button></form>`);
    $('#ff', m).onsubmit = act(async (e) => { const f = form(e.target); const b = { ...f, models: f.models.split('\n') }; await (g?.id ? PUT('/fits/' + g.id, b) : POST('/fits', b)); closeModal(); toast('اتحفظ'); done(); });
  };
  const load = async () => {
    rows = await GET('/fits?q=' + encodeURIComponent($('#q').value));
    $('#res').innerHTML = rows.map((g) => `<div class="note"><div class="row" style="justify-content:space-between"><b>${esc(g.part_type)}</b>${manager ? `<span><button class="btn sm" data-e="${g.id}">تعديل</button> <button class="btn sm danger" data-d="${g.id}" aria-label="مسح">✕</button></span>` : ''}</div><div>${g.models.map((x) => `<span class="pill">${ltr(x)}</span>`).join(' ')}</div>${g.note ? `<div class="small muted">${esc(g.note)}</div>` : ''}
      <div class="small" style="margin-top:6px">${g.parts.map((p) => `<a href="#/inventory/${p.id}">${esc(p.name)}</a> <span class="pill ${p.stock > 0 ? 'ok' : 'bad'}">${p.stock > 0 ? `عندك ${p.stock}` : 'خلصان'}</span> ${money(p.price)}`).join('<br>') || '<span class="muted">مفيش قطعة منها في المخزون.</span>'}</div></div>`).join('') || `<div class="empty">${$('#q').value ? 'الموديل ده مش متسجّل في أي مجموعة.' : 'مفيش مجموعات لسه.'}</div>`;
    $$('[data-e]', el).forEach((b) => (b.onclick = () => edit(rows.find((g) => g.id == b.dataset.e))));
    $$('[data-d]', el).forEach((b) => (b.onclick = act(async () => { if (!confirm('تمسح المجموعة دي؟')) return; await DEL('/fits/' + b.dataset.d); load(); })));
  };
  const suggest = async () => {
    const list = manager ? await GET('/fits/suggestions') : [];
    $('#sug').innerHTML = list.length ? `<div class="card" style="margin-top:14px"><h2>اقتراحات من شغلك</h2><p class="small muted">قطع اتركّبت على أكتر من موديل واتسلّمت من غير ما ترجع. راجعها قبل ما تأكد.</p>${list.map((x, i) => `<div class="row" style="justify-content:space-between;margin:8px 0"><span><b>${esc(x.item)}</b><br><span class="small">${x.models.map(ltr).join('، ')} · ${x.repairs} صيانة</span></span><button class="btn sm" data-s="${i}">راجع وأكد</button></div>`).join('')}</div>` : '';
    $$('[data-s]', el).forEach((b) => (b.onclick = () => edit(list[b.dataset.s], () => { load(); suggest(); })));
  };
  let t; $('#q').oninput = () => { clearTimeout(t); t = setTimeout(load, 200); };
  if ($('#new')) $('#new').onclick = () => edit(null);
  if ($('#imp')) $('#imp').onclick = () => {
    const m = modal('<h2>استيراد من CSV</h2><p class="small muted">كل سطر مجموعة: نوع القطعة، وبعده الموديلات، كل موديل في خانة. مثال: شاشة,Galaxy A54,Galaxy A34. استخدم بيانات من شغلك أو من مصدر مسموح تنقل منه.</p><input type="file" id="file" accept=".csv,text/csv" aria-label="ملف CSV"><div id="prev" class="small" style="margin:8px 0"></div><button class="btn primary" id="gof" disabled>استيراد</button>');
    let list = [];
    $('#file', m).onchange = act(async (e) => { list = parseCSV((await e.target.files[0].text()).replace(/^\ufeff/, '')).filter((r) => r.some((x) => x.trim())); $('#prev', m).textContent = `${list.length} سطر`; $('#gof', m).disabled = !list.length; });
    $('#gof', m).onclick = act(async () => { const r = await POST('/fits/import', { rows: list }); if (r.bad.length) { $('#prev', m).innerHTML = `اتضاف ${r.added}. السطور دي ما اتضافتش:<br>${r.bad.slice(0, 10).map((b) => `سطر ${b.line}: ${esc(b.error)}`).join('<br>')}`; $('#gof', m).disabled = true; } else { closeModal(); toast(`اتضاف ${r.added}`); } load(); });
  };
  await load(); await suggest();
}

async function pagePayroll(el) {
  const month = new URLSearchParams(location.hash.split('?')[1] || '').get('month') || '';
  const x = await GET('/payroll?month=' + month); const reload = () => pagePayroll(el);
  const TYPES = { pay: 'صرف', advance: 'سلفة', bonus: 'مكافأة', deduction: 'خصم' };
  el.innerHTML = pageTop('المرتبات', `<input type="month" id="mon" aria-label="الشهر" value="${x.month}">`) + `<div class="card"><div class="table-wrap"><table><tr><th>الموظف</th><th class="right">المرتب</th><th class="right">العمولة</th><th class="right">مكافآت</th><th class="right">خصومات</th><th class="right">سلف</th><th class="right">اتصرف</th><th class="right">الباقي له</th><th></th></tr>
    ${x.staff.map((u) => `<tr><td>${esc(u.name)}<div class="small muted">${u.days} يوم حضور · ${u.hours} ساعة</div></td>${[u.salary, u.commission, u.bonus, u.deduction, u.advance, u.paid].map((n) => `<td class="right">${n ? money(n) : '—'}</td>`).join('')}<td class="right"><b>${money(u.left)}</b></td><td class="right"><button class="btn sm primary" data-pay="${u.id}">صرف</button> <button class="btn sm" data-oth="${u.id}">حركة</button> <button class="btn sm" data-sal="${u.id}">المرتب</button></td></tr>`).join('')}</table></div>
    <p class="small muted">العمولة بتتجاب لوحدها من اللي اتسجّل في الشهر. الحضور من زرار "حضور" في القايمة.</p></div>
    ${x.moves.length ? `<div class="card" style="margin-top:14px"><h2>حركات الشهر</h2><table>${x.moves.map((m) => `<tr><td>${esc(m.name)}</td><td>${TYPES[m.type]}<div class="small muted">${esc(m.note)}</div></td><td class="right">${money(m.amount)}</td><td>${d(m.created_at)}</td></tr>`).join('')}</table></div>` : ''}`;
  $('#mon').onchange = (e) => (location.hash = '#/payroll?month=' + e.target.value);
  const who = (id) => x.staff.find((u) => u.id == id); const send = (id, type) => (f) => POST(`/payroll/${id}/moves`, { type, ...f, month: x.month });
  $$('[data-pay]', el).forEach((b) => (b.onclick = act(async () => { const u = who(b.dataset.pay); ask(`صرف لـ ${esc(u.name)}`, amountField(u.left > 0 ? u.left : '') + await accountField() + field('ملاحظة', inp('note')), send(u.id, 'pay'), reload); })));
  $$('[data-oth]', el).forEach((b) => (b.onclick = act(async () => { const u = who(b.dataset.oth); ask(`حركة على ${esc(u.name)}`, field('النوع', sel('type', [['advance', 'سلفة'], ['bonus', 'مكافأة'], ['deduction', 'خصم']], 'advance')) + amountField() + (await accountField()).replace('من فين', 'من فين (للسلفة بس)') + field('ملاحظة', inp('note')), send(u.id), reload); })));
  $$('[data-sal]', el).forEach((b) => (b.onclick = () => { const u = who(b.dataset.sal); ask(`مرتب ${esc(u.name)}`, field('المرتب الشهري', inp('salary', u.salary, 'type="number" min="0" step="0.01" required autofocus')), (f) => PUT(`/payroll/${u.id}/salary`, f), reload); }));
}

async function pageWanted(el) {
  const rows = await GET('/wanted'); const STATES = [['open', 'مطلوب'], ['ordered', 'اتطلب'], ['arrived', 'وصل'], ['done', 'خلص']];
  el.innerHTML = pageTop('طلبات العملاء', '<button class="btn primary" id="new">+ طلب</button>') + `<div class="card">${rows.length ? `<div class="table-wrap"><table><tr><th>المطلوب</th><th>العميل</th><th>الحالة</th><th></th></tr>${rows.map((w) => `<tr><td>${esc(w.name)}<div class="small muted">${esc(w.note)} ${d(w.created_at)}</div></td><td>${esc(w.customer_name)}<div class="small">${ltr(w.phone)}</div></td><td>${sel('st' + w.id, STATES, w.status, 'الحالة').replace('<select', `<select data-w="${w.id}"`)}</td><td>${w.status === 'arrived' ? waLink(w.whatsapp, 'بلّغه على واتساب') : ''}</td></tr>`).join('')}</table></div>` : '<div class="empty">مفيش طلبات مفتوحة.</div>'}</div>`;
  $('#new').onclick = () => ask('طلب جديد', field('مطلوب إيه؟', inp('name', '', 'required autofocus')) + field('اسم العميل', inp('customer_name')) + field('الموبايل', inp('phone', '', 'type="tel"')) + field('ملاحظة', inp('note')), (f) => POST('/wanted', f), () => pageWanted(el));
  $$('[data-w]', el).forEach((s) => (s.onchange = act(async () => { await PUT('/wanted/' + s.dataset.w, { status: s.value }); pageWanted(el); })));
}
async function pageFollowups(el) {
  const rows = await GET('/followups');
  el.innerHTML = pageTop('متابعة العملاء') + `<div class="card"><p class="small muted">أجهزة اتسلّمت من ${esc(S.followup_days)} يوم أو أكتر. ابعت الرسالة وبعدين علّم إنك تابعت.</p>${rows.length ? `<table>${rows.map((t) => `<tr><td><a href="#/customers/${t.customer_id}">${esc(t.customer_name)}</a><div class="small">${ltr(t.phone)}</div></td><td><a href="#/tickets/${t.id}">${esc([t.brand, t.model].join(' ').trim() || t.number)}</a><div class="small muted">اتسلّم ${d(t.delivered_at)}</div></td><td class="right">${waLink(t.whatsapp, 'واتساب')} <button class="btn sm" data-f="${t.id}">تابعته</button></td></tr>`).join('')}</table>` : '<div class="empty">مفيش حد محتاج متابعة دلوقتي.</div>'}</div>`;
  $$('[data-f]', el).forEach((b) => (b.onclick = act(async () => { await POST('/followups/' + b.dataset.f); pageFollowups(el); })));
}
async function repriceForm() {
  const cats = [...new Set((await GET('/items?limit=5000')).map((i) => i.category).filter(Boolean))].sort();
  const m = modal(`<h2>غيّر أسعار البيع مرة واحدة</h2><form id="rp"><div class="grid g2">${field('التصنيف', sel('category', [['', 'كل التصنيفات'], ...cats], ''))}${field('النوع', sel('kind', [['', 'كل الأنواع'], ...KINDS], ''))}${field('النسبة % (بالسالب علشان تنزّل)', inp('percent', '', 'type="number" step="0.1" required autofocus'))}${field('قرّب لأقرب', sel('step', [1, 5, 10, 50], 5))}</div><button class="btn">شوف قبل ما تطبّق</button></form><div id="rpv" style="margin-top:12px"></div>`, { wide: true });
  $('#rp', m).oninput = () => ($('#rpv', m).innerHTML = ''); // a changed rule needs a new look
  $('#rp', m).onsubmit = act(async (e) => {
    const f = form(e.target); const r = await POST('/reprice', f);
    $('#rpv', m).innerHTML = r.count ? `${r.below_cost ? `<p><span class="pill bad">${r.below_cost} صنف هيبقى أقل من تكلفته</span></p>` : ''}<div class="table-wrap" style="max-height:300px;overflow:auto"><table><tr><th>الصنف</th><th class="right">دلوقتي</th><th class="right">هيبقى</th></tr>${r.rows.map((i) => `<tr><td>${esc(i.name)}</td><td class="right">${money(i.price)}</td><td class="right"><b>${money(i.new_price)}</b></td></tr>`).join('')}</table></div><button class="btn primary" id="rpgo" style="margin-top:10px">طبّق على ${r.count} صنف</button>` : '<div class="muted">مفيش أسعار هتتغيّر.</div>';
    if ($('#rpgo', m)) $('#rpgo', m).onclick = act(async () => { await POST('/reprice', { ...f, apply: true }); closeModal(); toast('الأسعار اتغيّرت'); route(); });
  });
}

window.closeModal = closeModal;
boot();
