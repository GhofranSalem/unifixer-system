// Download and restore of everything the shop entered. Password hashes, API keys and internal secrets never leave the database.
const { all, get, run, tx } = require('./db');
const S = require('./services');

const NEVER = ['kv', 'api_keys'];
const NO_LOGIN = 'pbkdf2$1$00$'; // matches no password: the owner sets a new one
const tableNames = () => all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((t) => t.name).filter((n) => !NEVER.includes(n) && !/^(sqlite|_)/.test(n));
const columns = (table) => all(`SELECT name FROM pragma_table_info('${table}')`).map((c) => c.name);
const schema = () => get('SELECT MAX(id) AS v FROM _migrations').v;

function backup(actor) {
  S.audit(actor?.name, 'backup.download');
  return { app: 'unifixer', schema: schema(), exported_at: new Date().toISOString(), tables: Object.fromEntries(tableNames().map((n) => [n, all(`SELECT * FROM "${n}"`).map(({ password_hash, session_version, ...row }) => row)])) };
}

// Replaces all shop data with the file's, or changes nothing. Returns the user id of the person restoring.
function restore(file, actor) {
  const bad = (m = 'الملف ده مش نسخة احتياطية سليمة من السيستم') => { throw new S.AppError(m); };
  if (file?.app !== 'unifixer' || !file.tables || typeof file.tables !== 'object') bad();
  if ((Number(file.schema) || 0) > schema()) bad('النسخة دي من إصدار أحدث. حدّث السيستم الأول');
  for (const t of ['settings', 'users', 'customers', 'items', 'tickets', 'invoices']) if (!Array.isArray(file.tables[t])) bad();
  const me = get('SELECT * FROM users WHERE id = ?', actor.id);
  const email = (u) => String(u.email || '').toLowerCase();
  let myId = null;
  tx(() => {
    run('PRAGMA defer_foreign_keys = ON');
    const before = all('SELECT * FROM users');
    const version = Math.max(0, ...before.map((u) => u.session_version)) + 1; // everyone signs in again
    const names = tableNames();
    for (const t of names) run(`DELETE FROM "${t}"`);
    const insert = (t, row, cols) => {
      const keys = cols.filter((c) => Object.hasOwn(row, c));
      if (!keys.length) bad();
      for (const k of keys) if (row[k] !== null && !['string', 'number'].includes(typeof row[k])) bad();
      run(`INSERT INTO "${t}" (${keys.map((k) => `"${k}"`).join(',')}) VALUES (${keys.map(() => '?').join(',')})`, ...keys.map((k) => row[k]));
    };
    for (const t of names) {
      const cols = columns(t);
      for (const row of file.tables[t] || []) {
        if (!row || typeof row !== 'object') bad();
        if (t !== 'users') { insert(t, row, cols); continue; }
        const known = before.find((u) => email(u) === email(row));
        const mine = known?.id === me.id;
        insert(t, { ...row, password_hash: known?.password_hash || NO_LOGIN, session_version: version, ...(mine ? { role: 'admin', active: 1 } : {}) }, cols);
        if (mine) myId = row.id;
      }
    }
    // People who can sign in today keep their access, even if the file is older than them.
    const inFile = new Set(file.tables.users.map(email));
    for (const u of before.filter((x) => !inFile.has(email(x)))) {
      const { id, ...rest } = u;
      insert('users', { ...rest, session_version: version }, columns('users'));
      if (u.id === me.id) myId = get('SELECT id FROM users WHERE email = ?', u.email).id;
    }
    S.audit(me.name, 'backup.restore', String(file.exported_at || ''));
    try { S.dashboard(); } catch { bad(); } // a file that breaks the first screen is not a good backup
  });
  return { user_id: myId, customers: file.tables.customers.length, tickets: file.tables.tickets.length, invoices: file.tables.invoices.length };
}

module.exports = { backup, restore };
