// Stands in for src/auth.js in the browser demo: one visitor, always the shop owner. No passwords are stored.
const { all, get, run } = require('../src/db');
const { AppError } = require('../src/services');
let signedIn = true;
const pub = (u) => (u ? { id: u.id, name: u.name, email: u.email, role: u.role } : null);
const owner = () => pub(get("SELECT * FROM users WHERE role = 'admin' ORDER BY id LIMIT 1"));
const off = () => { throw new AppError('الجزء ده مش شغال في النسخة التجريبية'); };
function saveUser({ name, email, role, active, commission_rate }, id = null) {
  if (id) {
    const u = get('SELECT * FROM users WHERE id = ?', id);
    if (u.role === 'admin' && ((role && role !== 'admin') || (active !== undefined && !active))) throw new AppError('لازم يفضل صاحب محل واحد نشط على الأقل');
    run('UPDATE users SET name = ?, email = ?, role = ?, active = ?, commission_rate = ? WHERE id = ?', name || u.name, email || u.email, role || u.role, active === undefined ? u.active : active ? 1 : 0, Number(commission_rate ?? u.commission_rate) || 0, id);
    return pub(get('SELECT * FROM users WHERE id = ?', id));
  }
  if (!name || !email) throw new AppError('الاسم والإيميل مطلوبين');
  const r = run('INSERT INTO users (name, email, password_hash, role, commission_rate) VALUES (?,?,?,?,?)', name, email, 'demo', role || 'tech', Number(commission_rate) || 0);
  return pub(get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid));
}
module.exports = {
  makeSession: () => { signedIn = true; return 'demo'; },
  readSession: () => (signedIn ? owner() : null),
  endSessions: () => { signedIn = false; },
  login: owner, needsSetup: () => false, saveUser,
  listUsers: () => all('SELECT id, name, email, role, active, commission_rate, created_at FROM users ORDER BY id'),
  createApiKey: off, listApiKeys: () => [], deleteApiKey: off, checkApiKey: () => null, ROLES: ['admin', 'manager', 'cashier', 'tech'],
};
