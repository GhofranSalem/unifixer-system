// Cash drawers and wallets, shifts, refunds, customer debt and technician commission.
// Everything that moves the shop's own money goes through postCash(), so a balance is always the sum of its moves.
const { all, get, run, tx } = require('./db');
const S = require('./services'); // services.js loads this file; use S only inside functions

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const EPS = 0.004;
const err = (m, status) => { throw new S.AppError(m, status); };
const isManager = (actor) => !actor || ['manager', 'admin'].includes(actor.role);
const canSell = (actor) => !actor || actor.role !== 'tech' || !!S.getSettings().tech_can_sell;
const positive = (v, what = 'المبلغ') => { const n = r2(v); if (!(n > 0)) err(`${what} لازم يكون أكبر من صفر`); return n; };
const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const on = (feature) => !!S.getSettings().features[feature];

// ---------------------------------------------------------------- accounts (drawer, wallet, bank…)
const ACCOUNT_TYPES = ['cash', 'wallet', 'instapay', 'bank'];
const balanceOf = (id) => r2(get('SELECT COALESCE(SUM(amount),0) AS b FROM cash_moves WHERE account_id = ?', id).b);
const openShiftOf = (accountId) => get('SELECT * FROM shifts WHERE account_id = ? AND closed_at IS NULL', accountId);
function account(id) {
  const a = get('SELECT * FROM accounts WHERE id = ?', Number(id) || -1);
  if (!a) err('الخزنة دي مش موجودة', 404);
  return a;
}
// Turning the feature on for the first time creates the accounts an Egyptian shop uses and links the payment methods to them.
function ensureAccounts() {
  if (get('SELECT 1 FROM accounts')) return null;
  const add = (name, type) => Number(run('INSERT INTO accounts (name, type) VALUES (?, ?)', name, type).lastInsertRowid);
  const cash = add('درج الكاش', 'cash'); const insta = add('إنستاباي', 'instapay'); const wallet = add('محفظة فودافون كاش', 'wallet'); const bank = add('البنك', 'bank');
  return { cash, instapay: insta, vodafone_cash: wallet, card: bank, transfer: bank, other: cash };
}
function saveAccount({ name, type, active, opening }, id, actor) {
  if (type !== undefined && !ACCOUNT_TYPES.includes(type)) err('نوع الخزنة مش معروف');
  return tx(() => {
    if (id) {
      const a = account(id);
      if (active !== undefined && !active) {
        if (balanceOf(a.id)) err('الخزنة فيها رصيد. حوّله الأول وبعدين اقفلها');
        if (openShiftOf(a.id)) err('فيه وردية مفتوحة على الخزنة دي');
        if (Object.values(S.getSettings().method_accounts).includes(a.id)) err('الخزنة مربوطة بطريقة دفع. غيّر الربط الأول');
      }
      run('UPDATE accounts SET name = ?, active = ? WHERE id = ?', text(name ?? a.name, 60) || a.name, active === undefined ? a.active : active ? 1 : 0, a.id);
    } else {
      if (!text(name)) err('اكتب اسم الخزنة');
      id = Number(run('INSERT INTO accounts (name, type) VALUES (?, ?)', text(name, 60), type || 'cash').lastInsertRowid);
    }
    if (opening) {
      if (get('SELECT 1 FROM cash_moves WHERE account_id = ?', id)) err('رصيد أول المدة بيتكتب قبل أي حركة بس');
      postCash({ account_id: id, amount: positive(opening, 'الرصيد'), type: 'opening' }, actor);
    }
    return account(id);
  });
}

// The only place that writes cash_moves. Call it inside the tx() of the thing that caused it.
function postCash({ account_id, amount, type, category = '', note = '', ref_type = '', ref_id = null, reverses_id = null }, actor) {
  const a = account(account_id);
  const amt = r2(amount);
  if (!amt) err('المبلغ لازم يكون رقم غير الصفر');
  if (!a.active) err(`"${a.name}" مقفولة`);
  const shift = openShiftOf(a.id);
  if (on('shifts') && a.type === 'cash' && !shift && !['opening', 'shift_diff'].includes(type)) err(`افتح وردية على "${a.name}" الأول من صفحة الخزنة`);
  if (amt < 0 && balanceOf(a.id) + amt < -EPS) err(`الرصيد في "${a.name}" مش كفاية`);
  return Number(run('INSERT INTO cash_moves (account_id, amount, type, category, note, ref_type, ref_id, shift_id, reverses_id, user_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
    a.id, amt, type, category, text(note), ref_type, ref_id, shift?.id || null, reverses_id, actor?.id || null).lastInsertRowid);
}
// Money received (+) or given back (−) through a payment method. Store credit is not cash, so it never lands in an account.
function postPayment({ method, amount, type, note, ref_type, ref_id }, actor) {
  if (method === 'store_credit' || !on('treasury') || !r2(amount)) return;
  const id = S.getSettings().method_accounts[method];
  if (!id) err(`اربط "${S.PAY_METHODS[method] || method}" بخزنة من الإعدادات الأول`);
  postCash({ account_id: id, amount, type, note, ref_type, ref_id }, actor);
}

function treasury(actor) {
  if (!on('treasury')) err('الخزنة مقفولة. افتحها من الإعدادات');
  const manager = isManager(actor);
  const accounts = all('SELECT * FROM accounts ORDER BY active DESC, id').map((a) => {
    const shift = a.type === 'cash' && on('shifts') ? get('SELECT s.id, s.opened_at, s.opened_by, u.name AS opened_name FROM shifts s LEFT JOIN users u ON u.id = s.opened_by WHERE s.account_id = ? AND s.closed_at IS NULL', a.id) || null : undefined;
    // A cashier counts the drawer without being told what should be in it.
    return { ...a, balance: manager || !(a.type === 'cash' && on('shifts')) ? balanceOf(a.id) : null, shift };
  });
  return { accounts, categories: S.getSettings().expense_categories, shifts: on('shifts'), ...(manager ? { recent_shifts: listShifts() } : {}) };
}
const MANUAL = ['expense', 'purchase', 'owner_in', 'owner_out', 'other_income', 'transfer'];
function cashMoves({ account_id, limit = 100 } = {}) {
  return all(`SELECT m.*, a.name AS account_name, u.name AS user_name, (SELECT id FROM cash_moves r WHERE r.reverses_id = m.id) AS reversed_by
              FROM cash_moves m JOIN accounts a ON a.id = m.account_id LEFT JOIN users u ON u.id = m.user_id
              WHERE (? IS NULL OR m.account_id = ?) ORDER BY m.id DESC LIMIT ?`, Number(account_id) || null, Number(account_id) || null, Math.min(Math.max(Number(limit) || 100, 1), 1000))
    .map((m) => ({ ...m, can_reverse: MANUAL.includes(m.type) && !m.reversed_by && !m.reverses_id }));
}
function addCashEntry({ account_id, amount, type = 'expense', category = '', note = '' }, actor) {
  if (!on('treasury')) err('الخزنة مقفولة. افتحها من الإعدادات');
  if (!['expense', 'purchase', 'owner_in', 'owner_out', 'other_income'].includes(type)) err('نوع الحركة مش معروف');
  if (type !== 'expense' && !isManager(actor)) err('الحركة دي محتاجة صلاحية مدير', 403);
  if (type === 'expense' && !S.getSettings().expense_categories.includes(category)) err('اختار بند المصروف');
  const amt = positive(amount);
  return tx(() => {
    const id = postCash({ account_id, amount: ['owner_in', 'other_income'].includes(type) ? amt : -amt, type, category: type === 'expense' ? category : '', note }, actor);
    return get('SELECT * FROM cash_moves WHERE id = ?', id);
  });
}
function transferCash({ from, to, amount, note = '' }, actor) {
  const amt = positive(amount);
  if (Number(from) === Number(to)) err('اختار خزنتين مختلفتين');
  return tx(() => {
    const out = postCash({ account_id: from, amount: -amt, type: 'transfer', note, ref_type: 'transfer' }, actor);
    run('UPDATE cash_moves SET ref_id = ? WHERE id = ?', out, out);
    postCash({ account_id: to, amount: amt, type: 'transfer', note, ref_type: 'transfer', ref_id: out }, actor);
    return { ok: true };
  });
}
// A mistake is undone by an opposite move that points at it; nothing is ever deleted. Sales and refunds are undone from their own invoice.
function reverseMove({ id, reason }, actor) {
  if (!text(reason)) err('اكتب سبب التراجع');
  return tx(() => {
    const m = get('SELECT * FROM cash_moves WHERE id = ?', Number(id) || -1);
    if (!m) err('الحركة مش موجودة', 404);
    if (!MANUAL.includes(m.type) || m.reverses_id) err('الحركة دي بتتلغي من الفاتورة أو أمر الصيانة بتاعها');
    const rows = m.type === 'transfer' ? all("SELECT * FROM cash_moves WHERE ref_type = 'transfer' AND ref_id = ? AND reverses_id IS NULL ORDER BY amount DESC", m.ref_id) : [m];
    for (const x of rows) {
      if (get('SELECT 1 FROM cash_moves WHERE reverses_id = ?', x.id)) err('الحركة دي اتلغت قبل كده');
      postCash({ account_id: x.account_id, amount: -x.amount, type: x.type, category: x.category, note: `تراجع: ${text(reason)}`, ref_type: x.ref_type, ref_id: x.ref_id, reverses_id: x.id }, actor);
    }
    S.audit(actor?.name, 'cash.reverse', { move: m.id, amount: m.amount, reason: text(reason) });
    return { ok: true };
  });
}

// ---------------------------------------------------------------- shifts
const counted = (v) => { const n = Number(v); if (v === '' || v == null || !Number.isFinite(n) || n < 0) err('اكتب الفلوس اللي عدّيتها'); return r2(n); };
function openShift({ account_id, counted: c }, actor) {
  if (!on('shifts')) err('الورديات مقفولة. افتحها من الإعدادات');
  return tx(() => {
    const a = account(account_id);
    if (a.type !== 'cash') err('الوردية بتتفتح على درج كاش بس');
    if (openShiftOf(a.id)) err('فيه وردية مفتوحة على الدرج ده');
    const n = counted(c); const expected = balanceOf(a.id);
    const id = Number(run('INSERT INTO shifts (account_id, opened_by, opening_expected, opening_counted) VALUES (?,?,?,?)', a.id, actor?.id || null, expected, n).lastInsertRowid);
    // The very first count of an empty drawer is its opening balance, not a surplus.
    if (n !== expected) postCash({ account_id: a.id, amount: r2(n - expected), type: get('SELECT 1 FROM cash_moves WHERE account_id = ?', a.id) ? 'shift_diff' : 'opening', note: 'فرق عند فتح الوردية' }, actor);
    return { id, opened: true };
  });
}
function closeShift({ id, counted: c, note = '', move_to = null, move_amount = 0 }, actor) {
  return tx(() => {
    const s = get('SELECT * FROM shifts WHERE id = ?', Number(id) || -1);
    if (!s) err('الوردية مش موجودة', 404);
    if (s.closed_at) err('الوردية مقفولة قبل كده');
    if (s.opened_by !== actor?.id && !isManager(actor)) err('الوردية بيقفلها اللي فتحها أو المدير', 403);
    const n = counted(c); const expected = balanceOf(s.account_id); const diff = r2(n - expected);
    if (diff) postCash({ account_id: s.account_id, amount: diff, type: 'shift_diff', note: diff < 0 ? 'عجز وردية' : 'زيادة وردية' }, actor);
    if (r2(move_amount) > 0) transferCash({ from: s.account_id, to: move_to, amount: move_amount, note: 'توريد آخر الوردية' }, actor);
    run('UPDATE shifts SET closed_by = ?, closed_at = ?, expected = ?, counted = ?, diff = ?, note = ? WHERE id = ?', actor?.id || null, new Date().toISOString(), expected, n, diff, text(note), s.id);
    S.audit(actor?.name, 'shift.close', { shift: s.id, expected, counted: n, diff });
    return getShift(s.id);
  });
}
const shiftSql = `SELECT s.*, a.name AS account_name, o.name AS opened_name, c.name AS closed_name FROM shifts s JOIN accounts a ON a.id = s.account_id
  LEFT JOIN users o ON o.id = s.opened_by LEFT JOIN users c ON c.id = s.closed_by`;
function listShifts() { return all(`${shiftSql} ORDER BY s.id DESC LIMIT 60`); }
function getShift(id, actor = null) {
  const s = get(`${shiftSql} WHERE s.id = ?`, Number(id) || -1);
  if (!s) err('الوردية مش موجودة', 404);
  if (actor && !isManager(actor) && (s.opened_by !== actor.id || !s.closed_at)) err('التقرير بيظهر للمدير، أو للي فتح الوردية بعد ما تتقفل', 403);
  s.totals = all('SELECT type, ROUND(SUM(amount),2) AS amount, COUNT(*) AS n FROM cash_moves WHERE shift_id = ? GROUP BY type', s.id);
  s.other_methods = all(`SELECT method, ROUND(SUM(amount),2) AS amount FROM (SELECT method, amount, created_at FROM payments WHERE deposit_id IS NULL UNION ALL SELECT method, amount, created_at FROM ticket_deposits)
    WHERE method NOT IN ('cash','store_credit') AND datetime(created_at) BETWEEN datetime(?) AND datetime(?) GROUP BY method`, s.opened_at, s.closed_at || new Date().toISOString());
  return s;
}

// ---------------------------------------------------------------- refunds
// Give back all or part of an invoice. What the customer still owes is cancelled first; only money really received is paid out.
function refundInvoice({ invoice_id, lines = null, amount, method = '', reason = '' }, actor) {
  if (!text(reason)) err('اكتب سبب المرتجع');
  return tx(() => {
    const inv = S.getInvoice(invoice_id);
    if (inv.status === 'void') err('الفاتورة ملغية');
    const due = r2(inv.total - inv.refunded);
    if (due <= 0) err('الفاتورة اترجعت كلها قبل كده');
    const back = [];
    if (Array.isArray(lines) && lines.length) {
      const factor = inv.subtotal ? (inv.subtotal - inv.discount) / inv.subtotal : 0;
      const taxed = inv.lines.reduce((a, l) => a + (l.taxable ? l.qty * l.unit_price * factor : 0), 0);
      const rate = taxed ? inv.tax / taxed : 0;
      if (new Set(lines.map((l) => Number(l?.line_id))).size !== lines.length) err('البند متكرر في المرتجع');
      for (const l of lines) {
        const line = inv.lines.find((x) => x.id === Number(l.line_id));
        if (!line) err('البند مش في الفاتورة دي');
        const qty = Number(l.qty); const left = r2(line.qty - line.returned);
        if (!(qty > 0)) err('الكمية لازم تكون أكبر من صفر');
        if (qty > left + EPS) err(`"${line.description}": الباقي منه ${left} بس`);
        const full = r2(line.qty * line.unit_price * factor * (1 + (line.taxable ? rate : 0)));
        back.push({ line, qty, last: qty >= left - EPS, amount: qty >= left - EPS ? r2(full - line.returned_amount) : r2((full * qty) / line.qty), restock: l.restock !== false });
      }
      const whole = inv.lines.every((x) => x.returned >= x.qty - EPS || back.some((b) => b.line === x && b.last));
      amount = whole ? due : r2(back.reduce((a, b) => a + b.amount, 0)); // the last return takes the leftover piasters
    }
    const amt = positive(amount);
    if (amt > due + EPS) err(`أقصى مبلغ يترجع ${due.toFixed(2)}`);
    const fromDebt = r2(Math.min(amt, inv.balance)); const paidBack = r2(amt - fromDebt);
    if (paidBack > 0) {
      if (!Object.hasOwn(S.PAY_METHODS, method)) err('اختار الفلوس هترجع إزاي');
      if (method === 'store_credit' && !inv.customer_id) err('الفاتورة من غير عميل، فمفيش رصيد يتضاف له');
    }
    const cost = r2(back.reduce((a, b) => a + (b.restock && b.line.item_id ? b.qty * b.line.unit_cost : 0), 0));
    const number = S.nextNumber('refunds', 'SR-');
    const id = Number(run('INSERT INTO refunds (number, invoice_id, amount, from_debt, paid_back, tax, cost, method, reason, user_id) VALUES (?,?,?,?,?,?,?,?,?,?)',
      number, inv.id, amt, fromDebt, paidBack, inv.total ? r2((amt * inv.tax) / inv.total) : 0, cost, paidBack > 0 ? method : '', text(reason), actor?.id || null).lastInsertRowid);
    for (const b of back) {
      run('INSERT INTO refund_lines (refund_id, invoice_line_id, qty, amount, restocked) VALUES (?,?,?,?,?)', id, b.line.id, b.qty, b.amount, b.restock ? 1 : 0);
      if (b.restock && b.line.item_id && get("SELECT 1 FROM items WHERE id = ? AND kind <> 'service'", b.line.item_id)) S.adjustStock({ item_id: b.line.item_id, qty: b.qty, reason: 'مرتجع', ref: number }, actor);
    }
    run('UPDATE invoices SET refunded = ROUND(refunded + ?, 2) WHERE id = ?', amt, inv.id);
    if (paidBack > 0) {
      run('INSERT INTO payments (invoice_id, method, amount, reference, user_id) VALUES (?,?,?,?,?)', inv.id, method, -paidBack, `مرتجع ${number}`, actor?.id || null);
      if (method === 'store_credit') run('UPDATE customers SET store_credit = store_credit + ? WHERE id = ?', paidBack, inv.customer_id);
      postPayment({ method, amount: -paidBack, type: 'refund', note: `مرتجع ${number} من ${inv.number}`, ref_type: 'invoice', ref_id: inv.id }, actor);
    }
    S.syncPaid(inv.id);
    settleCommission(inv.id);
    if (inv.ticket_id) S.addNote({ ticket_id: inv.ticket_id, type: 'system', body: `مرتجع ${number} بمبلغ ${amt.toFixed(2)}: ${text(reason)}` }, actor);
    S.audit(actor?.name, 'invoice.refund', { number, invoice: inv.number, amount: amt, paid_back: paidBack, reason: text(reason) });
    return S.getInvoice(inv.id);
  });
}

// ---------------------------------------------------------------- customer debt
const OWED = "SELECT COALESCE(SUM(MAX(total - refunded - paid, 0)),0) AS d FROM invoices WHERE status <> 'void' AND customer_id = ?";
const debtOf = (customerId) => r2(get(OWED, customerId).d);
// Called when a customer walks out owing money: a sale left unpaid, or a device handed over with a balance.
function checkCredit({ customer_id, owing, what }, actor) {
  if (!on('credit') || !(owing > EPS)) return;
  const c = customer_id ? get('SELECT * FROM customers WHERE id = ?', customer_id) : null;
  const debt = c ? debtOf(c.id) : owing;
  const problem = !c ? 'البيع الآجل لازم يكون لعميل متسجّل' : !c.credit_allowed ? `${c.first_name} ${c.last_name}: مش مسموح له بالآجل` : c.credit_limit > 0 && debt > c.credit_limit + EPS ? `المديونية هتبقى ${debt.toFixed(2)}، وحد العميل ${c.credit_limit.toFixed(2)}` : '';
  if (!problem) return;
  if (!c || !isManager(actor)) err(c ? `${problem}. المدير بس يقدر يعدّيها` : problem);
  S.audit(actor?.name, 'credit.override', { customer_id, what, owing: r2(owing), debt });
}
function collectDebt({ customer_id, amount, method = 'cash', reference = '' }, actor) {
  const amt = positive(amount);
  return tx(() => {
    const debt = debtOf(customer_id);
    if (amt > debt + EPS) err(debt ? `المبلغ أكبر من المديونية (${debt.toFixed(2)})` : 'العميل مفيش عليه فلوس');
    let left = amt; const paid = [];
    for (const i of all("SELECT id, number, ROUND(total - refunded - paid, 2) AS balance FROM invoices WHERE customer_id = ? AND status <> 'void' AND total - refunded - paid > 0.004 ORDER BY id", customer_id)) {
      if (left <= EPS) break;
      const part = r2(Math.min(left, i.balance));
      S.recordPayment({ invoice_id: i.id, method, amount: part, reference }, actor);
      paid.push({ number: i.number, amount: part }); left = r2(left - part);
    }
    return { paid, amount: amt, debt: debtOf(customer_id) };
  });
}
function statement(customer_id) {
  const c = get('SELECT id, first_name, last_name, phone, store_credit, credit_allowed, credit_limit FROM customers WHERE id = ?', Number(customer_id) || -1);
  if (!c) err('العميل مش موجود', 404);
  const rows = [];
  for (const i of all("SELECT * FROM invoices WHERE customer_id = ? AND status <> 'void'", c.id)) {
    rows.push({ at: i.created_at, order: 0, text: `فاتورة ${i.number}`, invoice_id: i.id, amount: i.total });
    // A deposit bigger than the bill became store credit; it is not a payment against this debt.
    const extra = r2(i.paid - (i.total - i.refunded));
    if (extra > 0) rows.push({ at: i.created_at, order: 2, text: `فرق عربون راح لرصيد العميل (${i.number})`, invoice_id: i.id, amount: extra });
    for (const p of all('SELECT * FROM payments WHERE invoice_id = ?', i.id)) rows.push({ at: p.created_at, order: p.amount > 0 ? 1 : 4, text: p.amount > 0 ? `دفع ${S.PAY_METHODS[p.method] || p.method} (${i.number})` : `فلوس رجعت للعميل (${i.number})`, invoice_id: i.id, amount: -p.amount });
    for (const f of all('SELECT * FROM refunds WHERE invoice_id = ?', i.id)) rows.push({ at: f.created_at, order: 3, text: `مرتجع ${f.number}`, invoice_id: i.id, amount: -f.amount });
  }
  const ms = (x) => Date.parse(x.includes('T') ? x : x.replace(' ', 'T') + 'Z');
  rows.sort((a, b) => ms(a.at) - ms(b.at) || a.invoice_id - b.invoice_id || a.order - b.order);
  let bal = 0;
  for (const r of rows) { bal = r2(bal + r.amount); r.balance = bal; delete r.order; }
  const ages = [0, 0, 0, 0];
  for (const i of all("SELECT created_at, MAX(total - refunded - paid, 0) AS b FROM invoices WHERE customer_id = ? AND status <> 'void'", c.id)) { const days = (Date.now() - ms(i.created_at)) / 864e5; ages[days <= 30 ? 0 : days <= 60 ? 1 : days <= 90 ? 2 : 3] += i.b; }
  return { customer: c, rows, debt: debtOf(c.id), ages: ages.map(r2) };
}

// ---------------------------------------------------------------- technician commission
// A technician earns when the customer has paid the repair in full. The numbers and the rate are written down at that moment, so a
// later rate change never rewrites history. Voids, refunds, a new technician or a warranty return add a correcting row.
// Safe to call any time: it only writes the difference between what should be recorded and what is.
function settleCommission(invoiceId) {
  const inv = get('SELECT * FROM invoices WHERE id = ?', Number(invoiceId) || -1);
  if (!inv?.ticket_id) return;
  const s = S.getSettings();
  const t = get('SELECT id, assigned_to, warranty_of FROM tickets WHERE id = ?', inv.ticket_id);
  const rows = all('SELECT * FROM commissions WHERE invoice_id = ? ORDER BY id', inv.id);
  const cameBack = s.warranty_commission_back && get('SELECT 1 FROM tickets WHERE warranty_of = ? AND status NOT IN (SELECT value FROM json_each(?))', t.id, JSON.stringify(s.cancelled_statuses));
  const owed = r2(inv.total - inv.refunded - inv.paid);
  const share = inv.status === 'void' || t.warranty_of || cameBack || owed > 0 ? 0 : inv.total > 0 ? Math.max(0, 1 - inv.refunded / inv.total) : 1;
  const want = new Map(rows.map((r) => [r.user_id, null]));
  if (t.assigned_to) want.set(t.assigned_to, share);
  for (const [user, part] of want) {
    let n = rows.filter((r) => r.user_id === user).pop();
    if (!n) {
      if (!part) continue;
      const lines = all('SELECT l.*, i.kind FROM invoice_lines l LEFT JOIN items i ON i.id = l.item_id WHERE l.invoice_id = ? AND l.from_ticket = 1', inv.id);
      const price = r2(lines.reduce((a, l) => a + l.qty * l.unit_price, 0) * (inv.subtotal ? (inv.subtotal - inv.discount) / inv.subtotal : 0));
      const parts = r2(lines.reduce((a, l) => a + l.qty * l.unit_cost, 0));
      const pieces = lines.reduce((a, l) => a + (l.item_id && l.kind !== 'service' ? l.qty : 0), 0);
      const net = s.commission_basis === 'net';
      const part_fees = net ? r2(pieces * s.commission_part_fee) : 0; const reception_fee = net && price > 0 ? s.commission_reception_fee : 0;
      const rate = get('SELECT commission_rate AS r FROM users WHERE id = ?', user)?.r || 0;
      const earnOn = s.commission_basis === 'revenue' ? price : price - parts - part_fees - reception_fee;
      n = { price, parts, part_fees, reception_fee, rate, base: r2((Math.max(0, earnOn) * rate) / 100) };
    }
    const have = r2(rows.filter((r) => r.user_id === user).reduce((a, r) => a + r.amount, 0));
    const diff = r2(n.base * (part || 0) - have);
    if (diff) run('INSERT INTO commissions (user_id, ticket_id, invoice_id, price, parts, part_fees, reception_fee, rate, base, amount) VALUES (?,?,?,?,?,?,?,?,?,?)', user, t.id, inv.id, n.price, n.parts, n.part_fees, n.reception_fee, n.rate, n.base, diff);
  }
}
function myCommission(user, from, to) {
  return r2(get(`SELECT COALESCE(SUM(amount),0) AS a FROM commissions WHERE user_id = ? AND ${S.localDay('created_at')} BETWEEN ? AND ?`, user.id, from, to).a);
}

module.exports = {
  isManager, canSell, ensureAccounts, saveAccount, postCash, postPayment, treasury, cashMoves, addCashEntry, transferCash, reverseMove,
  openShift, closeShift, listShifts, getShift, refundInvoice, debtOf, checkCredit, collectDebt, statement, settleCommission, myCommission, ACCOUNT_TYPES,
};
