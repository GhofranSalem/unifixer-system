// Database layer. The app talks to SQLite through a tiny "driver" so the same code runs:
//   • on Node.js (self-hosting / Docker)  → src/drivers/node.js  (node:sqlite)
//   • on Cloudflare (one-click deploy)    → src/worker.js        (Durable Object SQLite)
// A driver provides: all(sql, params), get(sql, params), run(sql, params) → {lastInsertRowid, changes},
// exec(sql) for multi-statement scripts, and transaction(fn).
let driver = null;
function setDriver(d) { driver = d; }
function need() { if (!driver) throw new Error('Database driver not set'); return driver; }

// SQLite can't bind undefined or booleans; normalise once here for every driver.
const norm = (p) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));
const all = (sql, ...p) => need().all(sql, norm(p));
const get = (sql, ...p) => need().get(sql, norm(p));
const run = (sql, ...p) => need().run(sql, norm(p));
const tx = (fn) => need().transaction(fn);

// Each migration runs once, in order. Add new ones at the end; never edit old ones.
const MIGRATIONS = [
  `
  CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
  CREATE TABLE users (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'tech', active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, last_used_at TEXT);
  CREATE TABLE customers (
    id INTEGER PRIMARY KEY, first_name TEXT NOT NULL, last_name TEXT DEFAULT '', phone TEXT DEFAULT '',
    email TEXT DEFAULT '', company TEXT DEFAULT '', address TEXT DEFAULT '', notes TEXT DEFAULT '',
    store_credit REAL NOT NULL DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE items (
    id INTEGER PRIMARY KEY, sku TEXT UNIQUE, name TEXT NOT NULL, category TEXT DEFAULT '',
    kind TEXT NOT NULL DEFAULT 'part', cost REAL NOT NULL DEFAULT 0, price REAL NOT NULL DEFAULT 0,
    stock REAL NOT NULL DEFAULT 0, min_stock REAL NOT NULL DEFAULT 0, supplier TEXT DEFAULT '',
    supplier_sku TEXT DEFAULT '', barcode TEXT DEFAULT '', taxable INTEGER NOT NULL DEFAULT 1,
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE serials (
    id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id), serial TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'in_stock', ref TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE stock_moves (
    id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id), qty REAL NOT NULL,
    reason TEXT NOT NULL, ref TEXT DEFAULT '', user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE price_list (
    id INTEGER PRIMARY KEY, brand TEXT NOT NULL, model TEXT NOT NULL, repair TEXT NOT NULL,
    price REAL NOT NULL DEFAULT 0, item_id INTEGER REFERENCES items(id), minutes INTEGER DEFAULT 60,
    warranty_days INTEGER DEFAULT 90);
  CREATE TABLE tickets (
    id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, customer_id INTEGER NOT NULL REFERENCES customers(id),
    status TEXT NOT NULL, priority TEXT NOT NULL DEFAULT 'normal', assigned_to INTEGER REFERENCES users(id),
    due_date TEXT, device_type TEXT DEFAULT '', brand TEXT DEFAULT '', model TEXT DEFAULT '',
    serial TEXT DEFAULT '', passcode TEXT DEFAULT '', issue TEXT DEFAULT '',
    pre_checklist TEXT DEFAULT '{}', post_checklist TEXT DEFAULT '{}', estimate REAL DEFAULT 0,
    warranty_days INTEGER DEFAULT 90, signature TEXT DEFAULT '', terms_accepted_at TEXT,
    tracking_code TEXT UNIQUE NOT NULL, invoice_id INTEGER, created_by INTEGER,
    created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP, closed_at TEXT);
  CREATE TABLE ticket_notes (
    id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id), user_id INTEGER,
    type TEXT NOT NULL DEFAULT 'internal', body TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE ticket_items (
    id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id), item_id INTEGER REFERENCES items(id),
    description TEXT NOT NULL, qty REAL NOT NULL DEFAULT 1, unit_price REAL NOT NULL DEFAULT 0,
    unit_cost REAL NOT NULL DEFAULT 0, kind TEXT NOT NULL DEFAULT 'part', taxable INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE invoices (
    id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, customer_id INTEGER REFERENCES customers(id),
    ticket_id INTEGER REFERENCES tickets(id), status TEXT NOT NULL DEFAULT 'unpaid',
    subtotal REAL NOT NULL DEFAULT 0, discount REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0, paid REAL NOT NULL DEFAULT 0, notes TEXT DEFAULT '',
    created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE invoice_lines (
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), item_id INTEGER,
    description TEXT NOT NULL, qty REAL NOT NULL, unit_price REAL NOT NULL, unit_cost REAL NOT NULL DEFAULT 0,
    taxable INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE payments (
    id INTEGER PRIMARY KEY, invoice_id INTEGER NOT NULL REFERENCES invoices(id), method TEXT NOT NULL,
    amount REAL NOT NULL, reference TEXT DEFAULT '', user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE purchase_orders (
    id INTEGER PRIMARY KEY, number TEXT UNIQUE NOT NULL, supplier TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'draft', notes TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP,
    received_at TEXT);
  CREATE TABLE po_lines (
    id INTEGER PRIMARY KEY, po_id INTEGER NOT NULL REFERENCES purchase_orders(id), item_id INTEGER NOT NULL REFERENCES items(id),
    qty REAL NOT NULL, received_qty REAL NOT NULL DEFAULT 0, unit_cost REAL NOT NULL DEFAULT 0);
  CREATE TABLE appointments (
    id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers(id), name TEXT DEFAULT '', phone TEXT DEFAULT '',
    starts_at TEXT NOT NULL, minutes INTEGER NOT NULL DEFAULT 30, title TEXT NOT NULL DEFAULT '',
    notes TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'booked', source TEXT DEFAULT 'staff',
    created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE time_clock (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), clock_in TEXT NOT NULL, clock_out TEXT);
  CREATE TABLE audit_log (
    id INTEGER PRIMARY KEY, actor TEXT, action TEXT NOT NULL, detail TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_tickets_status ON tickets(status);
  CREATE INDEX idx_tickets_customer ON tickets(customer_id);
  CREATE INDEX idx_invoices_created ON invoices(created_at);
  CREATE INDEX idx_customers_phone ON customers(phone);
  `,
  `
  CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
  `,
  `
  ALTER TABLE tickets ADD COLUMN repair_type TEXT NOT NULL DEFAULT '';
  ALTER TABLE tickets ADD COLUMN custom TEXT NOT NULL DEFAULT '{}';
  ALTER TABLE users ADD COLUMN commission_rate REAL NOT NULL DEFAULT 0;
  CREATE TABLE ticket_deposits (
    id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id), method TEXT NOT NULL, amount REAL NOT NULL,
    reference TEXT DEFAULT '', user_id INTEGER, invoice_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE ticket_time (
    id INTEGER PRIMARY KEY, ticket_id INTEGER NOT NULL REFERENCES tickets(id), user_id INTEGER NOT NULL REFERENCES users(id),
    started_at TEXT NOT NULL, stopped_at TEXT, minutes REAL NOT NULL DEFAULT 0);
  CREATE INDEX idx_ticket_time_user ON ticket_time(user_id, stopped_at);
  CREATE INDEX idx_deposits_ticket ON ticket_deposits(ticket_id);
  `,
  `
  ALTER TABLE invoice_lines ADD COLUMN from_ticket INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE payments ADD COLUMN deposit_id INTEGER;
  ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 0;
  UPDATE invoice_lines SET from_ticket = 1 WHERE invoice_id IN (SELECT id FROM invoices WHERE ticket_id IS NOT NULL) AND description LIKE '%(' || (SELECT number FROM tickets WHERE tickets.id = (SELECT ticket_id FROM invoices WHERE invoices.id = invoice_lines.invoice_id)) || ')';
  UPDATE payments SET deposit_id = (SELECT d.id FROM ticket_deposits d WHERE d.invoice_id = payments.invoice_id AND d.amount = payments.amount AND d.method = payments.method LIMIT 1) WHERE reference LIKE 'Deposit%';
  `,
  // Accounts, shifts, refunds, customer credit, commission records, storage places and warranty returns.
  `
  CREATE TABLE accounts (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'cash' CHECK (type IN ('cash','wallet','instapay','bank')),
    active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE shifts (
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id),
    opened_by INTEGER REFERENCES users(id), opened_at TEXT DEFAULT CURRENT_TIMESTAMP, opening_expected REAL NOT NULL, opening_counted REAL NOT NULL,
    closed_by INTEGER REFERENCES users(id), closed_at TEXT, expected REAL, counted REAL, diff REAL, note TEXT NOT NULL DEFAULT '');
  CREATE UNIQUE INDEX idx_shift_open ON shifts(account_id) WHERE closed_at IS NULL;
  CREATE TABLE cash_moves (
    id INTEGER PRIMARY KEY, account_id INTEGER NOT NULL REFERENCES accounts(id), amount REAL NOT NULL CHECK (amount <> 0),
    type TEXT NOT NULL, category TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', ref_type TEXT NOT NULL DEFAULT '', ref_id INTEGER,
    shift_id INTEGER REFERENCES shifts(id), reverses_id INTEGER UNIQUE REFERENCES cash_moves(id), user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_cash_moves_acc ON cash_moves(account_id, id);
  CREATE INDEX idx_cash_moves_ref ON cash_moves(ref_type, ref_id);
  CREATE TABLE refunds (
    id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, invoice_id INTEGER NOT NULL REFERENCES invoices(id),
    amount REAL NOT NULL CHECK (amount > 0), from_debt REAL NOT NULL DEFAULT 0, paid_back REAL NOT NULL DEFAULT 0, tax REAL NOT NULL DEFAULT 0, cost REAL NOT NULL DEFAULT 0,
    method TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL, user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_refunds_invoice ON refunds(invoice_id);
  CREATE TABLE refund_lines (
    id INTEGER PRIMARY KEY, refund_id INTEGER NOT NULL REFERENCES refunds(id), invoice_line_id INTEGER NOT NULL REFERENCES invoice_lines(id),
    qty REAL NOT NULL, amount REAL NOT NULL, restocked INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE commissions (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), ticket_id INTEGER REFERENCES tickets(id), invoice_id INTEGER REFERENCES invoices(id),
    price REAL NOT NULL DEFAULT 0, parts REAL NOT NULL DEFAULT 0, part_fees REAL NOT NULL DEFAULT 0, reception_fee REAL NOT NULL DEFAULT 0,
    rate REAL NOT NULL DEFAULT 0, base REAL NOT NULL DEFAULT 0, amount REAL NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_commissions_user ON commissions(user_id, created_at);
  CREATE INDEX idx_commissions_invoice ON commissions(invoice_id);
  ALTER TABLE customers ADD COLUMN credit_allowed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE customers ADD COLUMN credit_limit REAL NOT NULL DEFAULT 0;
  ALTER TABLE invoices ADD COLUMN refunded REAL NOT NULL DEFAULT 0;
  ALTER TABLE tickets ADD COLUMN place TEXT NOT NULL DEFAULT '';
  ALTER TABLE tickets ADD COLUMN warranty_of INTEGER REFERENCES tickets(id);
  ALTER TABLE tickets ADD COLUMN delivered_at TEXT;
  ALTER TABLE tickets ADD COLUMN warranty_until TEXT;
  UPDATE tickets SET delivered_at = closed_at, warranty_until = CASE WHEN warranty_days > 0 THEN date(closed_at, '+' || warranty_days || ' days') END
    WHERE closed_at IS NOT NULL AND invoice_id IS NOT NULL;
  `,
  // Suppliers' balances, part compatibility, staff pay, requested parts, follow-up and dealer prices.
  `
  CREATE TABLE suppliers (id INTEGER PRIMARY KEY, name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE supplier_moves (
    id INTEGER PRIMARY KEY, supplier_id INTEGER NOT NULL REFERENCES suppliers(id), type TEXT NOT NULL, amount REAL NOT NULL CHECK (amount <> 0),
    note TEXT NOT NULL DEFAULT '', po_id INTEGER REFERENCES purchase_orders(id), user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_supplier_moves ON supplier_moves(supplier_id);
  CREATE TABLE fit_groups (id INTEGER PRIMARY KEY, part_type TEXT NOT NULL, note TEXT NOT NULL DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE TABLE fit_models (id INTEGER PRIMARY KEY, group_id INTEGER NOT NULL REFERENCES fit_groups(id), model TEXT NOT NULL, model_key TEXT NOT NULL, UNIQUE (group_id, model_key));
  CREATE INDEX idx_fit_key ON fit_models(model_key);
  CREATE TABLE payroll_moves (
    id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id), month TEXT NOT NULL, type TEXT NOT NULL CHECK (type IN ('advance','bonus','deduction','pay')),
    amount REAL NOT NULL CHECK (amount > 0), note TEXT NOT NULL DEFAULT '', created_by INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  CREATE INDEX idx_payroll_month ON payroll_moves(month, user_id);
  CREATE TABLE wanted (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, customer_name TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'open', user_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
  ALTER TABLE users ADD COLUMN salary REAL NOT NULL DEFAULT 0;
  ALTER TABLE tickets ADD COLUMN followed_up_at TEXT;
  ALTER TABLE customers ADD COLUMN dealer INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE items ADD COLUMN dealer_price REAL NOT NULL DEFAULT 0;
  `,
];

function migrate() {
  const d = need();
  d.exec('CREATE TABLE IF NOT EXISTS _migrations (id INTEGER PRIMARY KEY)');
  const done = new Set(all('SELECT id FROM _migrations').map((r) => r.id));
  MIGRATIONS.forEach((sql, i) => {
    if (done.has(i + 1)) return;
    tx(() => {
      d.exec(sql);
      run('INSERT INTO _migrations (id) VALUES (?)', i + 1);
    });
  });
}

// Small key/value store for internal values that must never be exposed through settings.
function kvGet(key) { return get('SELECT value FROM kv WHERE key = ?', key)?.value; }
function kvSet(key, value) { run('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value); }

module.exports = { setDriver, migrate, tx, all, get, run, kvGet, kvSet };
