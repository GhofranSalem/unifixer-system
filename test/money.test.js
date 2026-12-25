// Drawer, shifts, refunds, credit, commission, warranty returns, storage places, staff limits and restore.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'orp-money-'));
// Set MONEY_TEST_URL to a second, empty instance to run these against Cloudflare (wrangler dev).
const app = process.env.MONEY_TEST_URL ? null : require('../server');
let base; let server;
const as = () => { let cookie = ''; return async (method, url, body) => {
  const r = await fetch(`${base}/api${url}`, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
  const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0];
  const data = await r.json(); call.last = { status: r.status, data }; return data;
}; };
const call = {};
const owner = as(); const tech = as(); const cashier = as();
const refused = async (p, re, status = 400) => { const x = await p; assert.equal(call.last.status, status, JSON.stringify(x)); if (re) assert.match(x.error, re); };
test.before(async () => {
  if (!app) { base = process.env.MONEY_TEST_URL.replace(/\/$/, ''); return; }
  server = app.listen(0); await new Promise((r) => server.once('listening', r)); base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server?.close());

test('money, warranty and staff limits', async (t) => {
  await owner('POST', '/setup', { name: 'Owner', email: 'o@x.com', password: 'password123', store_name: 'Shop' });
  const me = await owner('GET', '/me');
  const mk = (name, role, extra) => owner('POST', '/users', { name, email: `${name}@x.com`, password: 'password123', role, ...extra });
  const T = await mk('tech', 'tech', { commission_rate: 50 }); await mk('cash', 'cashier');
  await tech('POST', '/login', { email: 'tech@x.com', password: 'password123' });
  await cashier('POST', '/login', { email: 'cash@x.com', password: 'password123' });
  const part = await owner('POST', '/items', { name: 'Screen', cost: 200, price: 300, stock: 20 });
  const acc = await owner('POST', '/items', { name: 'Case', kind: 'product', cost: 40, price: 100, stock: 10 });
  const cust = await owner('POST', '/customers', { first_name: 'Mona', phone: '01011112222' });
  const drawer = async () => (await owner('GET', '/treasury')).accounts[0];
  const sell = (lines, payments = [{ method: 'cash' }], extra = {}, who = owner) => who('POST', '/invoices', { customer_id: cust.id, lines, payments, ...extra });
  const repair = async (price, withPart, extra = {}) => {
    const k = await owner('POST', '/tickets', { customer_id: cust.id, brand: 'A', model: 'B', issue: 'x', assigned_to: T.id, warranty_days: 30, ...extra });
    if (withPart) await owner('POST', `/tickets/${k.id}/items`, { item_id: part.id, unit_price: 300 });
    await owner('POST', `/tickets/${k.id}/items`, { description: 'Labor', unit_price: price - (withPart ? 300 : 0) });
    return k;
  };
  const earned = async (id = T.id) => (await owner('GET', '/reports')).by_technician.find((x) => x.id === id)?.commission || 0;
  const DONE = (await owner('GET', '/settings')).closed_statuses[0];

  await t.test('technicians see no costs, emails or rates, and cannot take money', async () => {
    assert.ok(!JSON.stringify(await tech('GET', '/items')).includes('"cost"'));
    assert.ok(!('cost' in await tech('GET', `/items/${part.id}`)));
    assert.deepEqual(Object.keys((await tech('GET', '/users'))[0]).sort(), ['active', 'id', 'name', 'role']);
    await refused(tech('POST', '/invoices', { lines: [{ item_id: acc.id, unit_price: 1 }] }), null, 403);
    await refused(tech('POST', '/tickets', { customer_id: cust.id, issue: 'x', deposit: { amount: 5 } }), null, 403);
    await refused(tech('GET', '/treasury'), null, 403);
    const k = await tech('POST', '/tickets', { customer_id: cust.id, issue: 'x' });
    await refused(tech('POST', `/tickets/${k.id}/items`, { item_id: part.id, unit_price: 1 }), null, 403);
    assert.ok(!JSON.stringify(await tech('POST', `/tickets/${k.id}/items`, { item_id: part.id })).includes('unit_cost'));
  });

  await t.test('a cashier sells within the discount limit and is asked about missing stock', async () => {
    await refused(sell([{ item_id: acc.id, unit_price: 1 }], [], {}, cashier), /الخصم/, 403);
    await refused(sell([{ item_id: acc.id }], [], { discount: 11 }, cashier), /الخصم/, 403);
    await refused(sell([{ item_id: acc.id, qty: 50 }], [], {}, cashier), /المتاح/);
    assert.equal((await sell([{ item_id: acc.id }], undefined, { discount: 10 }, cashier)).total, 90);
    await refused(cashier('GET', '/reports'), null, 403);
  });

  await t.test('commission: written when paid in full, fees taken off first, frozen at that rate', async () => {
    const a = await repair(500, false);
    const inv = await owner('POST', `/tickets/${a.id}/invoice`, { payments: [{ method: 'cash', amount: 499 }] });
    assert.equal(await earned(), 0);
    await owner('POST', `/invoices/${inv.id}/payments`, { method: 'cash' });
    assert.equal(await earned(), 245); // (500 − 10) × 50%
    const b = await repair(500, true);
    await owner('POST', `/tickets/${b.id}/invoice`, { payments: [{ method: 'cash' }] });
    assert.equal(await earned(), 377.5); // + (500 − 200 − 25 − 10) × 50% = 132.50
    await owner('PUT', `/users/${T.id}`, { commission_rate: 10 });
    assert.equal(await earned(), 377.5);
    await owner('PUT', `/users/${T.id}`, { commission_rate: 50 });
  });

  await t.test('a warranty return is free, keeps the first end date and takes the commission back', async () => {
    const before = await earned();
    const k = await repair(500, false);
    await refused(tech('POST', `/tickets/${k.id}/warranty-return`, { issue: 'again' }), /ماتسلّمش/);
    await owner('POST', `/tickets/${k.id}/invoice`, { payments: [{ method: 'cash' }] });
    const done = await owner('PUT', `/tickets/${k.id}`, { status: DONE });
    assert.equal(await earned(), before + 245);
    const back = await tech('POST', `/tickets/${k.id}/warranty-return`, { issue: 'again' });
    assert.equal(back.original.id, k.id); assert.equal(await earned(), before);
    await refused(tech('POST', `/tickets/${k.id}/warranty-return`, { issue: 'x' }), /مفتوح/);
    assert.equal((await owner('POST', `/tickets/${back.id}/items`, { item_id: part.id })).items_total, 0);
    const closed = await owner('PUT', `/tickets/${back.id}`, { status: DONE });
    assert.equal(closed.warranty_until, done.warranty_until);
    assert.equal(await earned(), before);
    const none = await repair(100, false, { warranty_days: 0 });
    await owner('PUT', `/tickets/${none.id}`, { status: DONE });
    await refused(tech('POST', `/tickets/${none.id}/warranty-return`, { issue: 'x' }), /ضمان/);
    assert.ok((await owner('POST', `/tickets/${none.id}/warranty-return`, { issue: 'x', reason: 'goodwill' })).id);
  });

  await t.test('drawer: opening balance, sales, expenses, transfers, reversal, never below zero', async () => {
    await owner('PUT', '/settings', { features: { treasury: true } });
    const x = await owner('GET', '/treasury'); const wallet = x.accounts.find((a) => a.type === 'wallet');
    await owner('PUT', `/accounts/${x.accounts[0].id}`, { opening: 1000 });
    await refused(owner('PUT', `/accounts/${x.accounts[0].id}`, { opening: 1000 }), /أول المدة/);
    const s = await sell([{ item_id: acc.id, qty: 1 }]);
    assert.equal((await drawer()).balance, 1100);
    await owner('POST', `/invoices/${s.id}/void`);
    assert.equal((await drawer()).balance, 1000);
    const entry = await cashier('POST', '/treasury/entries', { account_id: x.accounts[0].id, amount: 100, category: x.categories[0] });
    await refused(cashier('POST', '/treasury/entries', { account_id: x.accounts[0].id, amount: 100, type: 'owner_out' }), null, 403);
    await refused(owner('POST', '/treasury/entries', { account_id: x.accounts[0].id, amount: 5000, category: x.categories[0] }), /مش كفاية/);
    await owner('POST', '/treasury/transfers', { from: x.accounts[0].id, to: wallet.id, amount: 300 });
    assert.equal((await drawer()).balance, 600);
    await owner('POST', `/treasury/moves/${entry.id}/reverse`, { reason: 'typo' });
    await refused(owner('POST', `/treasury/moves/${entry.id}/reverse`, { reason: 'typo' }), /قبل كده/);
    assert.equal((await drawer()).balance, 700);
    const tr = (await owner('GET', '/treasury/moves')).find((m) => m.type === 'transfer');
    await owner('POST', `/treasury/moves/${tr.id}/reverse`, { reason: 'typo' });
    assert.equal((await drawer()).balance, 1000);
    const k = await owner('POST', '/tickets', { customer_id: cust.id, issue: 'x', estimate: 200, deposit: { amount: 50 } });
    assert.equal((await drawer()).balance, 1050);
    await owner('POST', `/tickets/${k.id}/invoice`, { payments: [{ method: 'cash' }] });
    assert.equal((await drawer()).balance, 1200); // the deposit is not counted twice
  });

  await t.test('refunds cancel debt first and pay out only what was received', async () => {
    const start = (await drawer()).balance;
    const unpaid = await sell([{ description: 'x', unit_price: 500 }], []);
    let r = await owner('POST', `/invoices/${unpaid.id}/refunds`, { amount: 500, reason: 'r' });
    assert.equal(r.status, 'refunded'); assert.equal(r.refunds[0].paid_back, 0); assert.equal((await drawer()).balance, start);
    const partly = await sell([{ description: 'x', unit_price: 500 }], [{ method: 'cash', amount: 200 }]);
    r = await owner('POST', `/invoices/${partly.id}/refunds`, { amount: 500, method: 'cash', reason: 'r' });
    assert.equal(r.refunds[0].from_debt, 300); assert.equal(r.refunds[0].paid_back, 200); assert.equal((await drawer()).balance, start);
    const three = await sell([{ item_id: acc.id, qty: 3, unit_price: 33.3333 }], [{ method: 'cash' }], { discount: 0 });
    const stock = (await owner('GET', `/items/${acc.id}`)).stock;
    for (let n = 0; n < 3; n++) r = await owner('POST', `/invoices/${three.id}/refunds`, { lines: [{ line_id: three.lines[0].id, qty: 1 }], method: 'cash', reason: 'r' });
    assert.equal(r.refunded, three.total); assert.equal((await owner('GET', `/items/${acc.id}`)).stock, stock + 3); assert.equal((await drawer()).balance, start);
    await refused(owner('POST', `/invoices/${three.id}/refunds`, { amount: 1, method: 'cash', reason: 'r' }), /قبل كده/);
    await refused(cashier('POST', `/invoices/${partly.id}/refunds`, { amount: 1, reason: 'r' }), null, 403);
    const before = await earned(); const k = await repair(500, false);
    const inv = await owner('POST', `/tickets/${k.id}/invoice`, { payments: [{ method: 'cash' }] });
    await owner('POST', `/invoices/${inv.id}/refunds`, { amount: 250, method: 'cash', reason: 'half' });
    assert.equal(await earned(), before + 122.5);
    await refused(owner('POST', `/invoices/${inv.id}/void`), /مرتجع/);
  });

  await t.test('credit: only allowed customers, up to the limit; money collected pays the oldest first', async () => {
    await owner('PUT', '/settings', { features: { credit: true } });
    await refused(sell([{ item_id: acc.id }], [], {}, cashier), /بالآجل/);
    await cashier('PUT', `/customers/${cust.id}`, { first_name: 'Mona', phone: '01011112222', credit_allowed: true });
    assert.equal((await owner('GET', `/customers/${cust.id}`)).credit_allowed, 0); // not the cashier's decision
    const debt0 = (await owner('GET', `/customers/${cust.id}`)).debt;
    await owner('PUT', `/customers/${cust.id}`, { first_name: 'Mona', phone: '01011112222', credit_allowed: true, credit_limit: debt0 + 150 });
    const one = await sell([{ item_id: acc.id }], [], {}, cashier);
    await refused(sell([{ item_id: acc.id }], [], {}, cashier), /حد العميل/);
    const two = await sell([{ item_id: acc.id }], []); // a manager may go over; it is logged
    const st = await owner('GET', `/customers/${cust.id}/statement`);
    assert.equal(st.debt, debt0 + 200); assert.equal(st.rows.at(-1).balance, st.debt);
    await refused(owner('POST', `/customers/${cust.id}/collect`, { amount: 9999 }), /أكبر/);
    await cashier('POST', `/customers/${cust.id}/collect`, { amount: 150, method: 'cash' });
    assert.equal((await owner('GET', `/invoices/${one.id}`)).status, 'paid'); assert.equal((await owner('GET', `/invoices/${two.id}`)).balance, 50);
  });

  await t.test('shifts: the cashier counts blind, the difference is recorded', async () => {
    await owner('PUT', '/settings', { features: { shifts: true } });
    const d0 = await drawer();
    await refused(sell([{ item_id: acc.id }], undefined, {}, cashier), /وردية/);
    const sh = await cashier('POST', '/shifts', { account_id: d0.id, counted: d0.balance });
    await refused(owner('POST', '/shifts', { account_id: d0.id, counted: 1 }), /مفتوحة/);
    await sell([{ item_id: acc.id }], undefined, {}, cashier);
    assert.equal((await cashier('GET', '/treasury')).accounts[0].balance, null);
    await refused(cashier('GET', `/shifts/${sh.id}`), null, 403);
    const wallet = (await owner('GET', '/treasury')).accounts.find((a) => a.type === 'wallet');
    const z = await cashier('POST', `/shifts/${sh.id}/close`, { counted: d0.balance + 90, move_to: wallet.id, move_amount: 50 });
    assert.equal(z.diff, -10); assert.equal((await drawer()).balance, d0.balance + 40);
    await refused(cashier('POST', `/shifts/${sh.id}/close`, { counted: 1 }), /مقفولة/);
    await owner('PUT', '/settings', { features: { shifts: false } });
  });

  await t.test('places: one device each, a full drawer says so, handing over frees the place', async () => {
    await owner('PUT', '/settings', { features: { slots: true }, slot_sections: ['a1', 'B1'], slot_count: 2 });
    const k = (place) => owner('POST', '/tickets', { customer_id: cust.id, issue: 'x', place });
    const a = await k('A1'); assert.equal(a.place, 'A1-1');
    await refused(k('A1-1'), /فيه جهاز/); assert.equal((await k('a1')).place, 'A1-2');
    await refused(k('A1'), /كامل/); await refused(k('Z9'), /مفيش مكان/);
    await owner('PUT', `/tickets/${a.id}`, { status: DONE });
    assert.equal((await k('A1')).place, 'A1-1');
    assert.equal((await owner('PUT', `/tickets/${a.id}`, { status: 'جديد' })).place ?? '', '');
    assert.ok(!('place' in await as()('GET', `/track/${a.tracking_code}`)));
  });

  await t.test('suppliers: goods received are owed, payments leave the drawer, cost is averaged', async () => {
    await owner('PUT', '/settings', { features: { suppliers: true } });
    const it = await owner('POST', '/items', { name: 'Battery', cost: 100, price: 200, stock: 10 });
    const po = await owner('POST', '/purchase-orders', { supplier: 'مؤسسة النور', lines: [{ item_id: it.id, qty: 10, unit_cost: 200 }] });
    await owner('POST', `/purchase-orders/${po.id}/receive`, { lines: [{ line_id: po.lines[0].id, qty: 4 }] });
    await owner('POST', `/purchase-orders/${po.id}/receive`, {});
    assert.equal((await owner('GET', `/items/${it.id}`)).cost, 150);
    const [sup] = await owner('GET', '/suppliers'); assert.equal(sup.owed, 2000);
    const d0 = await drawer();
    await refused(owner('POST', `/suppliers/${sup.id}/moves`, { type: 'payment', amount: 2001, account_id: d0.id }), /أكبر/);
    assert.equal((await owner('POST', `/suppliers/${sup.id}/moves`, { type: 'payment', amount: 200, account_id: d0.id })).owed, 1800);
    assert.equal((await drawer()).balance, d0.balance - 200);
    await refused(owner('POST', '/suppliers', { name: 'مؤسسه النور' }), /قبل كده/);
  });

  await t.test('parts compatibility: search, merge only when asked, stock shown, suggestions from repairs', async () => {
    await owner('PUT', '/settings', { features: { fits: true } });
    const g = await owner('POST', '/fits', { part_type: 'شاشة', models: ['Galaxy A54', 'Galaxy A34'] });
    await refused(owner('POST', '/fits', { part_type: 'شاشه', models: ['galaxy a34', 'Galaxy X1'] }), /ادمجهم/, 409);
    assert.equal((await tech('GET', '/fits?q=A34'))[0].models.length, 2);
    assert.equal((await owner('POST', '/fits', { part_type: 'شاشة', models: ['galaxy a34', 'Galaxy X1'], merge: true })).models.length, 3);
    assert.equal((await tech('GET', '/fits')).length, 1);
    await owner('POST', '/items', { name: 'شاشة Galaxy X1', stock: 3 }); await owner('POST', '/items', { name: 'شاشة Galaxy X12', stock: 3 }); await owner('POST', '/items', { name: 'بطارية Galaxy X1', stock: 3 });
    assert.deepEqual((await tech('GET', '/fits?q=a54'))[0].parts.map((p) => p.name), ['شاشة Galaxy X1']);
    const used = await owner('POST', '/items', { name: 'Flex', category: 'فلاتة', stock: 5 });
    for (const model of ['M1', 'M2']) { const k = await owner('POST', '/tickets', { customer_id: cust.id, brand: 'Z', model, issue: 'x', items: [{ item_id: used.id }] }); await owner('PUT', `/tickets/${k.id}`, { status: DONE }); }
    assert.deepEqual((await owner('GET', '/fits/suggestions')).find((x) => x.item === 'Flex').models, ['Z M1', 'Z M2']);
    const r = await owner('POST', '/fits/import', { rows: [['بطارية', 'P1', 'P2'], ['بطارية', 'P3']] });
    assert.equal(r.added, 1); assert.equal(r.bad[0].line, 2);
    await refused(tech('POST', '/fits', { part_type: 'x', models: ['a', 'b'] }), null, 403);
    await owner('DELETE', `/fits/${g.id}`);
  });

  await t.test('staff pay: salary, commission, advance and what is left', async () => {
    await owner('PUT', '/settings', { features: { payroll: true } });
    await owner('PUT', `/payroll/${T.id}/salary`, { salary: 3000 });
    const row = (x) => x.staff.find((u) => u.id === T.id);
    const a = row(await owner('GET', '/payroll')); assert.equal(a.left, 3000 + a.commission); assert.equal(a.commission, await earned());
    const d0 = await drawer();
    let s = row(await owner('POST', `/payroll/${T.id}/moves`, { type: 'advance', amount: 100, account_id: d0.id }));
    s = row(await owner('POST', `/payroll/${T.id}/moves`, { type: 'deduction', amount: 50 }));
    assert.equal(s.left, a.left - 150); assert.equal((await drawer()).balance, d0.balance - 100);
    await refused(owner('POST', `/payroll/${T.id}/moves`, { type: 'pay', amount: s.left + 1, account_id: d0.id }), /الباقي/);
    assert.equal((await owner('GET', '/reports')).net.staff_paid, 100);
    await refused(cashier('GET', '/payroll'), null, 403);
  });

  await t.test('requested parts, follow-up, dealer prices and bulk price change', async () => {
    await owner('PUT', '/settings', { features: { wanted: true, followup: true, dealers: true } });
    await tech('POST', '/wanted', { name: 'Case', phone: '01011112222' }); const [w] = await tech('GET', '/wanted');
    assert.equal(w.whatsapp.phone, '201011112222');
    await tech('PUT', `/wanted/${w.id}`, { status: 'done' }); assert.equal((await tech('GET', '/wanted')).length, 0);
    assert.deepEqual(await tech('GET', '/followups'), []); // nothing was delivered a week ago
    const it = await owner('POST', '/items', { name: 'Cable', category: 'كابلات', kind: 'product', cost: 30, price: 100, dealer_price: 60, stock: 9 });
    const dealer = await owner('POST', '/customers', { first_name: 'Dealer', dealer: true });
    assert.equal((await cashier('POST', '/invoices', { customer_id: dealer.id, lines: [{ item_id: it.id }], payments: [{ method: 'cash' }] })).total, 60);
    await refused(cashier('POST', '/invoices', { customer_id: cust.id, lines: [{ item_id: it.id, unit_price: 60 }], payments: [{ method: 'cash' }] }), /الخصم/, 403);
    const look = await owner('POST', '/reprice', { category: 'كابلات', percent: 12 });
    assert.equal(look.rows[0].new_price, 110); assert.equal((await owner('GET', `/items/${it.id}`)).price, 100);
    await owner('POST', '/reprice', { category: 'كابلات', percent: 12, apply: true }); assert.equal((await owner('GET', `/items/${it.id}`)).price, 110);
  });

  await t.test('dashboard: the week adds up, and only managers see it', async () => {
    const x = await owner('GET', '/dashboard');
    assert.equal(x.week.length, 7); assert.equal(x.week.at(-1).day, x.today); assert.equal(x.week.at(-1).amount, x.today_revenue);
    assert.equal((await tech('GET', '/dashboard')).week, null); assert.equal((await cashier('GET', '/dashboard')).week, null);
  });

  await t.test('restore brings everything back, or changes nothing', async () => {
    const file = await owner('GET', '/backup');
    assert.ok(!JSON.stringify(file).includes('password_hash'));
    const rep = await owner('GET', '/reports');
    await owner('POST', '/customers', { first_name: 'Later' });
    const late = await mk('late', 'tech');
    await refused(owner('POST', '/restore', { app: 'other' }));
    const n = (await owner('GET', '/customers')).length;
    await refused(owner('POST', '/restore', { ...file, tables: { ...file.tables, customers: [...file.tables.customers, { id: 1, nope: 1 }] } }));
    assert.equal((await owner('GET', '/customers')).length, n);
    await refused(tech('POST', '/restore', file), null, 403);
    const r = await owner('POST', '/restore', file);
    assert.equal(call.last.status, 200, JSON.stringify(r));
    assert.equal((await owner('GET', '/customers')).length, n - 1); // still signed in, on the old data
    assert.deepEqual((await owner('GET', '/reports')).net, rep.net);
    assert.ok((await owner('GET', '/users')).some((u) => u.email === late.email)); // nobody loses their login
    await tech('GET', '/me'); assert.equal(call.last.status, 401); // everyone else signs in again
    await tech('POST', '/login', { email: 'tech@x.com', password: 'password123' }); assert.equal(call.last.status, 200);
    assert.equal((await owner('GET', '/me')).id, me.id);
  });
});
