// Optional extras: suppliers and what the shop owes them, which parts fit which phones, staff pay,
// parts customers asked for, follow-up after delivery, and changing many prices at once.
const { all, get, run, tx } = require('./db');
const S = require('./services'); // services.js loads this file; use S only inside functions
const M = require('./money');
const { fold, foldSql, intlPhone } = require('./text');

const r2 = (n) => Math.round((Number(n) || 0) * 100) / 100;
const err = (m, status) => { throw new S.AppError(m, status); };
const text = (v, max = 300) => String(v ?? '').trim().slice(0, max);
const positive = (v) => { const n = r2(v); if (!(n > 0)) err('المبلغ لازم يكون أكبر من صفر'); return n; };
const on = (f) => !!S.getSettings().features[f];
const need = (f) => { if (!on(f)) err('الشاشة دي مقفولة. افتحها من الإعدادات'); };
// Cash leaves an account only when the shop uses the treasury; otherwise the payment is just recorded.
const payOut = ({ account_id, amount, type, note, ref_type, ref_id }, actor) => { if (on('treasury')) M.postCash({ account_id, amount: -amount, type, note, ref_type, ref_id }, actor); };

// ---------------------------------------------------------------- suppliers
const OWED = '(SELECT ROUND(COALESCE(SUM(amount),0),2) FROM supplier_moves m WHERE m.supplier_id = s.id)';
function suppliers() { need('suppliers'); return all(`SELECT s.*, ${OWED} AS owed FROM suppliers s ORDER BY owed DESC, s.name`); }
function supplier(id) {
  const s = get(`SELECT s.*, ${OWED} AS owed FROM suppliers s WHERE s.id = ?`, Number(id) || -1);
  if (!s) err('المورد مش موجود', 404);
  s.moves = all('SELECT m.*, u.name AS user_name, p.number AS po_number FROM supplier_moves m LEFT JOIN users u ON u.id = m.user_id LEFT JOIN purchase_orders p ON p.id = m.po_id WHERE supplier_id = ? ORDER BY m.id DESC LIMIT 300', s.id);
  return s;
}
function supplierByName(name) {
  const n = text(name, 80);
  if (!n) return null;
  return get(`SELECT id FROM suppliers WHERE ${foldSql('name')} = ?`, fold(n))?.id || Number(run('INSERT INTO suppliers (name) VALUES (?)', n).lastInsertRowid);
}
function saveSupplier({ name, phone, note }, id) {
  if (id) { const s = supplier(id); run('UPDATE suppliers SET name = ?, phone = ?, note = ? WHERE id = ?', text(name ?? s.name, 80) || s.name, text(phone ?? s.phone, 40), text(note ?? s.note), s.id); return supplier(id); }
  if (!text(name)) err('اكتب اسم المورد');
  if (get(`SELECT 1 FROM suppliers WHERE ${foldSql('name')} = ?`, fold(text(name, 80)))) err('المورد ده متسجّل قبل كده');
  const n = supplierByName(name);
  run('UPDATE suppliers SET phone = ?, note = ? WHERE id = ?', text(phone, 40), text(note), n);
  return supplier(n);
}
// Positive = the shop owes more, negative = it owes less.
function supplierMove({ supplier_id, type, amount, account_id, note = '' }, actor) {
  need('suppliers');
  if (!['payment', 'opening', 'return'].includes(type)) err('نوع الحركة مش معروف');
  const amt = positive(amount);
  return tx(() => {
    const s = supplier(supplier_id);
    if (type !== 'opening' && amt > s.owed + 0.004) err(`المبلغ أكبر من اللي عليك له (${s.owed.toFixed(2)})`);
    const id = Number(run('INSERT INTO supplier_moves (supplier_id, type, amount, note, user_id) VALUES (?,?,?,?,?)', s.id, type, type === 'opening' ? amt : -amt, text(note), actor?.id || null).lastInsertRowid);
    if (type === 'payment') payOut({ account_id, amount: amt, type: 'supplier', note: `دفعة لـ ${s.name}`, ref_type: 'supplier', ref_id: s.id }, actor);
    S.audit(actor?.name, 'supplier.' + type, { id, supplier: s.name, amount: amt });
    return supplier(s.id);
  });
}
// Goods received on a purchase order are owed to its supplier until paid.
function goodsReceived(po, value, actor) {
  if (!on('suppliers') || !(value > 0)) return;
  const id = supplierByName(po.supplier);
  if (id) run("INSERT INTO supplier_moves (supplier_id, type, amount, note, po_id, user_id) VALUES (?, 'purchase', ?, ?, ?, ?)", id, r2(value), `بضاعة ${po.number}`, po.id, actor?.id || null);
}

// ---------------------------------------------------------------- which part fits which phones
// A group is a set of models that take the same part of one type. A model is in one group per type at most.
const modelKey = (v) => fold(v).replace(/[^\p{L}\p{N}+]/gu, '');
const cleanModels = (list) => { const seen = new Map(); for (const m of Array.isArray(list) ? list : String(list || '').split(/[\n,،]/)) { const n = text(m, 60); if (modelKey(n)) seen.set(modelKey(n), n); } return seen; };
function saveFit({ part_type, models, note = '', merge = false }, id = null) {
  need('fits');
  const type = text(part_type, 40); const list = cleanModels(models);
  if (!type) err('اكتب نوع القطعة');
  if (list.size < 2) err('اكتب موديلين على الأقل');
  return tx(() => {
    if (id && !get('SELECT 1 FROM fit_groups WHERE id = ?', id)) err('المجموعة مش موجودة', 404);
    const others = [...new Set([...list.keys()].map((k) => get(`SELECT g.id FROM fit_models m JOIN fit_groups g ON g.id = m.group_id WHERE m.model_key = ? AND ${foldSql('g.part_type')} = ?`, k, fold(type))?.id).filter((g) => g && g !== Number(id)))];
    if (others.length && !merge) { const hit = all('SELECT model FROM fit_models WHERE group_id = ?', others[0]).map((m) => m.model); err(`فيه موديل متسجّل قبل كده مع: ${hit.join('، ')}. لو كلهم بنفس القطعة اختار "ادمجهم"`, 409); }
    for (const g of others) { for (const m of all('SELECT * FROM fit_models WHERE group_id = ?', g)) if (!list.has(m.model_key)) list.set(m.model_key, m.model); run('DELETE FROM fit_models WHERE group_id = ?', g); run('DELETE FROM fit_groups WHERE id = ?', g); }
    if (id) { run('UPDATE fit_groups SET part_type = ?, note = ? WHERE id = ?', type, text(note), id); run('DELETE FROM fit_models WHERE group_id = ?', id); } else id = Number(run('INSERT INTO fit_groups (part_type, note) VALUES (?, ?)', type, text(note)).lastInsertRowid);
    for (const [k, m] of list) run('INSERT INTO fit_models (group_id, model, model_key) VALUES (?,?,?)', id, m, k);
    return fitGroup(id);
  });
}
const fitGroup = (id) => { const g = get('SELECT * FROM fit_groups WHERE id = ?', id); return { ...g, models: all('SELECT model FROM fit_models WHERE group_id = ? ORDER BY id', id).map((m) => m.model) }; };
function deleteFit(id) { return tx(() => { run('DELETE FROM fit_models WHERE group_id = ?', id); run('DELETE FROM fit_groups WHERE id = ?', id); return { ok: true }; }); }
// One group per line: type, model, model, …  Lines that can't be read are reported, not skipped silently.
function importFits({ rows }) {
  if (!Array.isArray(rows) || rows.length > 3000) err('الملف كبير أو مش مقروء');
  const bad = []; let added = 0;
  return tx(() => {
    rows.forEach((r, i) => { try { saveFit({ part_type: r?.[0], models: (r || []).slice(1), merge: true }); added++; } catch (e) { if (!(e instanceof S.AppError)) throw e; bad.push({ line: i + 1, error: e.message }); } });
    return { added, bad };
  });
}
// Everything that fits a model, with the stock the shop has for any model of the group.
function findFits({ q = '' } = {}) {
  need('fits');
  const k = modelKey(q);
  const ids = all(`SELECT DISTINCT group_id AS id FROM fit_models WHERE ? = '' OR instr(model_key, ?) > 0 ORDER BY group_id DESC LIMIT 100`, k, k).map((x) => x.id);
  const parts = ids.length ? all("SELECT id, name, category, stock, price FROM items WHERE active = 1 AND kind = 'part'").map((p) => ({ ...p, key: modelKey(p.name), about: fold(`${p.name} ${p.category}`) })) : [];
  // "A5" must not match "A54": the model has to end where the next letter or digit of the same run doesn't continue it.
  const names = (p, m) => { const at = p.key.indexOf(m); return at >= 0 && !(/\d$/.test(m) && /\d/.test(p.key[at + m.length] || '')); };
  return ids.map((id) => { const g = fitGroup(id); const keys = g.models.map(modelKey); return { ...g, parts: parts.filter((p) => p.about.includes(fold(g.part_type)) && keys.some((m) => names(p, m))).map(({ key, about, ...p }) => p) }; });
}
// The shop's own repairs already show what fits: one stock part used on different models. A person confirms before it is saved.
function suggestFits() {
  need('fits');
  const rows = all(`SELECT i.id, i.name, i.category, TRIM(t.brand || ' ' || t.model) AS model, COUNT(*) AS n FROM ticket_items x JOIN items i ON i.id = x.item_id AND i.kind = 'part' JOIN tickets t ON t.id = x.ticket_id
    WHERE t.model <> '' AND t.delivered_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM tickets w WHERE w.warranty_of = t.id) GROUP BY i.id, model`);
  const by = new Map();
  for (const r of rows) { const x = by.get(r.id) || { item: r.name, part_type: r.category, models: new Map(), repairs: 0 }; x.models.set(modelKey(r.model), r.model); x.repairs += r.n; by.set(r.id, x); }
  return [...by.values()].filter((x) => x.models.size > 1).filter((x) => {
    const groups = [...x.models.keys()].map((k) => get(`SELECT group_id FROM fit_models m JOIN fit_groups g ON g.id = m.group_id WHERE model_key = ? AND ${foldSql('g.part_type')} = ?`, k, fold(x.part_type))?.group_id);
    return !groups[0] || new Set(groups).size > 1;
  }).map((x) => ({ ...x, models: [...x.models.values()] })).sort((a, b) => b.repairs - a.repairs).slice(0, 30);
}

// ---------------------------------------------------------------- staff pay, month by month
const monthOf = (m) => { const v = /^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? m : S.localToday().slice(0, 7); return { month: v, from: `${v}-01`, to: new Date(Date.UTC(Number(v.slice(0, 4)), Number(v.slice(5)), 0)).toISOString().slice(0, 10) }; };
function payroll({ month } = {}) {
  need('payroll');
  const m = monthOf(month);
  const staff = all('SELECT id, name, role, active, salary FROM users ORDER BY active DESC, name').map((u) => {
    const sum = Object.fromEntries(all('SELECT type, ROUND(SUM(amount),2) AS a FROM payroll_moves WHERE user_id = ? AND month = ? GROUP BY type', u.id, m.month).map((x) => [x.type, x.a]));
    const { advance = 0, bonus = 0, deduction = 0, pay = 0 } = sum;
    const commission = M.myCommission(u, m.from, m.to);
    const clock = get(`SELECT COUNT(DISTINCT ${S.localDay('clock_in')}) AS days, ROUND(COALESCE(SUM((julianday(COALESCE(clock_out, clock_in)) - julianday(clock_in)) * 24),0),1) AS hours FROM time_clock WHERE user_id = ? AND ${S.localDay('clock_in')} BETWEEN ? AND ?`, u.id, m.from, m.to);
    return { ...u, commission, advance, bonus, deduction, paid: pay, ...clock, left: r2(u.salary + commission + bonus - deduction - advance - pay) };
  }).filter((u) => u.active || u.paid || u.commission || u.advance);
  return { ...m, staff, moves: all('SELECT p.*, u.name, b.name AS by_name FROM payroll_moves p JOIN users u ON u.id = p.user_id LEFT JOIN users b ON b.id = p.created_by WHERE month = ? ORDER BY p.id DESC', m.month) };
}
function setSalary({ user_id, salary }, actor) {
  const n = Number(salary);
  if (!(n >= 0)) err('المرتب مش مظبوط');
  if (!run('UPDATE users SET salary = ? WHERE id = ?', r2(n), user_id).changes) err('الموظف مش موجود', 404);
  S.audit(actor?.name, 'payroll.salary', { user_id });
  return { ok: true };
}
function payrollMove({ user_id, type, amount, month, account_id, note = '' }, actor) {
  if (!['advance', 'bonus', 'deduction', 'pay'].includes(type)) err('نوع الحركة مش معروف');
  const amt = positive(amount);
  return tx(() => {
    const sheet = payroll({ month }); const u = sheet.staff.find((x) => x.id === Number(user_id));
    if (!u) err('الموظف مش موجود', 404);
    if (type === 'pay' && amt > u.left + 0.004) err(`الباقي له ${u.left.toFixed(2)} بس. لو بتدّيه زيادة سجّلها مكافأة أو سلفة`);
    const id = Number(run('INSERT INTO payroll_moves (user_id, month, type, amount, note, created_by) VALUES (?,?,?,?,?,?)', u.id, sheet.month, type, amt, text(note), actor?.id || null).lastInsertRowid);
    if (type === 'pay' || type === 'advance') payOut({ account_id, amount: amt, type: 'salary', note: `${type === 'pay' ? 'مرتب' : 'سلفة'} ${u.name}`, ref_type: 'payroll', ref_id: id }, actor);
    return payroll({ month: sheet.month });
  });
}

// ---------------------------------------------------------------- parts customers asked for
const WANTED = ['open', 'ordered', 'arrived', 'done'];
function wanted({ all: every } = {}) {
  need('wanted');
  const s = S.getSettings();
  return all(`SELECT w.*, u.name AS user_name FROM wanted w LEFT JOIN users u ON u.id = w.user_id WHERE ? = 1 OR w.status <> 'done' ORDER BY w.status = 'done', w.id DESC LIMIT 300`, every ? 1 : 0)
    .map((w) => ({ ...w, whatsapp: { phone: intlPhone(w.phone), text: `${s.store_name}: "${w.name}" وصل عندنا. تقدر تعدّي علينا في أي وقت.` } }));
}
function saveWanted(data, id, actor) {
  need('wanted');
  if (id) {
    const w = get('SELECT * FROM wanted WHERE id = ?', id);
    if (!w) err('الطلب مش موجود', 404);
    if (data.status !== undefined && !WANTED.includes(data.status)) err('الحالة مش معروفة');
    run('UPDATE wanted SET status = ? WHERE id = ?', data.status ?? w.status, w.id);
    return { ok: true };
  }
  if (!text(data.name)) err('اكتب اسم القطعة المطلوبة');
  run('INSERT INTO wanted (name, customer_name, phone, note, user_id) VALUES (?,?,?,?,?)', text(data.name, 120), text(data.customer_name, 80), text(data.phone, 40), text(data.note), actor?.id || null);
  return { ok: true };
}

// ---------------------------------------------------------------- asking after a repaired device
function followups() {
  need('followup');
  const s = S.getSettings();
  return all(`SELECT t.id, t.number, t.brand, t.model, t.delivered_at, c.id AS customer_id, c.first_name || ' ' || c.last_name AS customer_name, c.first_name, c.phone FROM tickets t JOIN customers c ON c.id = t.customer_id
    WHERE t.delivered_at IS NOT NULL AND t.followed_up_at IS NULL AND julianday('now') - julianday(t.delivered_at) BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM tickets w WHERE w.warranty_of = t.id) ORDER BY t.delivered_at LIMIT 200`, s.followup_days, s.followup_days + 30)
    .map((t) => ({ ...t, whatsapp: { phone: intlPhone(t.phone), text: s.followup_text.replaceAll('{الاسم}', t.first_name).replaceAll('{الجهاز}', [t.brand, t.model].join(' ').trim()).replaceAll('{المحل}', s.store_name) } }));
}
function followedUp(id) { if (!run('UPDATE tickets SET followed_up_at = ? WHERE id = ?', new Date().toISOString(), id).changes) err('أمر الصيانة مش موجود', 404); return { ok: true }; }

// ---------------------------------------------------------------- change many prices at once: look first, then apply
function reprice({ category = '', kind = '', percent, step = 5, apply = false }, actor) {
  const p = Number(percent); const st = Number(step) || 1;
  if (!p || !Number.isFinite(p) || p < -90 || p > 500) err('اكتب نسبة التغيير، من -90 لـ 500');
  return tx(() => {
    const rows = all("SELECT id, name, cost, price FROM items WHERE active = 1 AND price > 0 AND (? = '' OR category = ?) AND (? = '' OR kind = ?) ORDER BY name", category, category, kind, kind)
      .map((i) => ({ ...i, new_price: Math.max(st, Math.round((i.price * (1 + p / 100)) / st) * st) })).filter((i) => i.new_price !== i.price);
    if (apply) { for (const i of rows) run('UPDATE items SET price = ? WHERE id = ?', i.new_price, i.id); S.audit(actor?.name, 'items.reprice', { category, kind, percent: p, count: rows.length }); }
    return { count: rows.length, below_cost: rows.filter((i) => i.new_price < i.cost).length, rows: rows.slice(0, 500), applied: !!apply };
  });
}

module.exports = { suppliers, supplier, saveSupplier, supplierMove, goodsReceived, saveFit, deleteFit, importFits, findFits, suggestFits, payroll, setSalary, payrollMove, wanted, saveWanted, followups, followedUp, reprice };
