// Sample data so a new shop can try every screen. Used by `npm run seed` and the setup wizard.
const { run } = require('./db');
const S = require('./services');
const M = require('./money');
const X = require('./shop');

function seedDemo(admin, tech = null) {
  // Every optional screen is on, so there is something to try; a real shop starts with them off.
  S.updateSettings({ features: { treasury: true, shifts: false, credit: true, slots: true, suppliers: true, fits: true, payroll: true, wanted: true, followup: true, dealers: true } });
  const [drawer] = M.treasury(admin).accounts;
  M.saveAccount({ opening: 2000 }, drawer.id, admin);
  // Prices, people and suppliers below are made up.
  const items = [
    ['باغة Samsung A54', 'باغات', 'part', 180, 6, 3, 'مورد تجريبي'],
    ['شاشة Samsung A54', 'شاشات', 'part', 1800, 2, 2, 'مورد تجريبي'],
    ['بطارية iPhone 13', 'بطاريات', 'part', 650, 4, 2, 'مورد تجريبي'],
    ['شاشة iPhone 13', 'شاشات', 'part', 3200, 1, 2, 'مورد تجريبي'],
    ['سوكت شحن Redmi Note 12', 'سوكتات', 'part', 60, 8, 3, 'مورد تجريبي'],
    ['شاحن Type-C 25W', 'إكسسوار', 'product', 180, 15, 5, ''],
    ['اسكرينة زجاج', 'إكسسوار', 'product', 20, 60, 20, ''],
    ['كشف وتشخيص', 'خدمات', 'service', 0, 0, 0, ''],
  ].map(([name, category, kind, cost, stock, min_stock, supplier], i) =>
    S.saveItem({ name, category, kind, cost, price: [450, 2400, 950, 4200, 150, 300, 60, 100][i], stock, min_stock, supplier }, null, admin));

  [
    ['Samsung', 'Galaxy A54', 'تغيير باغة', 700, items[0].id],
    ['Samsung', 'Galaxy A54', 'تغيير شاشة', 2800, items[1].id],
    ['Apple', 'iPhone 13', 'تغيير بطارية', 1200, items[2].id],
    ['Apple', 'iPhone 13', 'تغيير شاشة', 4700, items[3].id],
    ['Xiaomi', 'Redmi Note 12', 'سوكت شحن', 350, items[4].id],
  ].forEach(([brand, model, repair, price, item_id]) => S.savePrice({ brand, model, repair, price, item_id, minutes: 60, warranty_days: 90 }));

  const person = (first_name, last_name, phone) => S.saveCustomer({ first_name, last_name, phone });
  const c1 = person('أحمد', 'حسن', '01000000001'); const c2 = person('منى', 'إبراهيم', '01000000002');
  const c3 = person('كريم', 'سمير', '01000000003'); const c4 = person('هبة', 'مصطفى', '01000000004');

  const st = S.getSettings().ticket_statuses; // new, diagnosing, approval, parts, in repair, ready, collected, cancelled
  const d = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10);
  const ticket = (c, brand, model, issue, repair_type, estimate, due, extra = {}) =>
    S.createTicket({ customer_id: c.id, device_type: 'موبايل', brand, model, issue, repair_type, estimate, due_date: d(due), ...extra }, admin);
  const move = (t, i) => S.setTicketStatus({ ticket_id: t.id, status: st[i], notify_customer: false }, admin);

  // Made-up sales on the days before today, so the week chart has something to show. Only sample data is ever back-dated.
  [[6, 'جراب سيليكون', 900], [5, 'سماعة بلوتوث', 2100], [3, 'باور بانك', 1450], [2, 'ساعة ذكية', 3200], [1, 'كابل وشاحن', 780]].forEach(([ago, description, unit_price]) => {
    const { id } = S.createInvoice({ lines: [{ description, unit_price }], payments: [{ method: 'instapay' }] }, admin);
    const at = new Date(Date.now() - ago * 864e5).toISOString().slice(0, 19).replace('T', ' ');
    run('UPDATE invoices SET created_at = ? WHERE id = ?', at, id);
    run("UPDATE cash_moves SET created_at = ? WHERE ref_type = 'invoice' AND ref_id = ?", at, id);
    run('UPDATE payments SET created_at = ? WHERE invoice_id = ?', at, id);
  });

  const t1 = ticket(c1, 'Samsung', 'Galaxy A54', 'الباغة مكسورة والصورة واللمس شغالين', 'تغيير باغة', 700, 0, { place: 'A1-1', serial: '356789101112131', assigned_to: tech?.id || admin.id, deposit: { amount: 200, method: 'vodafone_cash' } });
  S.addTicketItem({ ticket_id: t1.id, item_id: items[0].id }, admin);
  S.addTicketItem({ ticket_id: t1.id, description: 'مصنعية تغيير باغة', unit_price: 250 }, admin);
  S.addNote({ ticket_id: t1.id, type: 'diagnostic', body: 'غيّرنا الباغة والشاشة الأصلية زي ما هي.' }, admin);
  move(t1, 5);
  const t2 = ticket(c2, 'Apple', 'iPhone 13', 'وقع والشاشة سودا', 'تغيير شاشة', 4700, -1, { place: 'A0' });
  S.addNote({ ticket_id: t2.id, type: 'diagnostic', body: 'الشاشة تالفة والبوردة سليمة. مستنيين الشاشة الجديدة.' }, admin);
  move(t2, 3);
  move(ticket(c3, 'Oppo', 'Reno 8', 'وقع في المياه ومش بيفتح', 'أضرار مياه', 0, 2, { place: 'B0' }), 1);
  ticket(c4, 'Samsung', 'Galaxy S23', 'البطارية بتخلص بسرعة', 'تغيير بطارية', 1300, 1);
  const t5 = ticket(c4, 'Xiaomi', 'Redmi Note 12', 'مش بيشحن', 'سوكت شحن', 350, 0, { assigned_to: tech?.id || admin.id });
  S.addTicketItem({ ticket_id: t5.id, item_id: items[4].id }, admin);
  S.addTicketItem({ ticket_id: t5.id, description: 'مصنعية تغيير سوكت', unit_price: 200 }, admin);
  move(t5, 5);
  S.recordPayment({ invoice_id: S.createInvoice({ ticket_id: t5.id }, admin).id, method: 'instapay' }, admin);
  move(t5, 6);
  S.createInvoice({ customer_id: c1.id, lines: [{ item_id: items[5].id, qty: 1 }, { item_id: items[6].id, qty: 2 }], payments: [{ method: 'cash' }] }, admin);
  S.saveCustomer({ first_name: 'هبة', last_name: 'مصطفى', phone: '01000000004', credit_allowed: true, credit_limit: 1000 }, c4.id);
  S.createInvoice({ customer_id: c4.id, lines: [{ item_id: items[5].id, qty: 2 }] }, admin);
  M.addCashEntry({ account_id: drawer.id, amount: 150, category: 'مواصلات وشحن', note: 'توصيل قطع' }, admin);
  X.supplierMove({ supplier_id: X.saveSupplier({ name: 'مورد تجريبي', phone: '01000000009' }).id, type: 'opening', amount: 3500, note: 'بضاعة قديمة' }, admin);
  X.saveFit({ part_type: 'شاشات', models: ['Samsung A54', 'موديل تجريبي أ'], note: 'مثال للتجربة، مش معلومة حقيقية' });
  X.setSalary({ user_id: tech?.id || admin.id, salary: 5000 }, admin);
  X.saveWanted({ name: 'جراب iPhone 13 شفاف', customer_name: 'منى إبراهيم', phone: '01000000002' }, null, admin);
  S.bookAppointment({ name: 'سارة', phone: '01000000005', starts_at: `${d(0)}T18:00`, title: 'كشف على iPad' }, admin);
}

module.exports = { seedDemo };
