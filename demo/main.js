// Browser demo for static hosting (GitHub Pages): the real server code runs in the page and answers /api/… itself.
// Data is made up and kept only in this browser (IndexedDB).
import initSqlJs from 'sql.js';
import { setDriver, migrate, get } from '../src/db.js';
import { browserDriver } from './driver.js';
import { handleApi } from '../src/api.js';
import * as auth from './auth.js';
import { seedDemo } from '../src/seed.js';

const DB = 'unifixer-demo-3'; // a new name gives returning visitors the new sample data
const idb = (mode, fn) => new Promise((ok, no) => {
  const o = indexedDB.open(DB, 1);
  o.onupgradeneeded = () => o.result.createObjectStore('f');
  o.onerror = () => no(o.error);
  o.onsuccess = () => { const tx = o.result.transaction('f', mode); const r = fn(tx.objectStore('f')); tx.oncomplete = () => { o.result.close(); ok(r.result); }; tx.onerror = () => no(tx.error); };
});

const ready = (async () => {
  const SQL = await initSqlJs({ locateFile: () => 'sql-wasm.wasm' });
  const saved = await idb('readonly', (s) => s.get('db')).catch(() => null); // private windows may refuse storage; the demo still works
  const db = new SQL.Database(saved || undefined);
  let dirty = false;
  setDriver(browserDriver(db, () => { dirty = true; }));
  // export() closes open statements and transactions, so it only runs between requests.
  save = async () => { if (!dirty) return; dirty = false; const bytes = db.export(); await idb('readwrite', (s) => s.put(bytes, 'db')).catch(() => {}); };
  migrate();
  if (!get('SELECT 1 AS x FROM tickets')) {
    const owner = auth.saveUser({ name: 'صاحب المحل', email: 'owner@example.com', role: 'admin' });
    seedDemo(owner, auth.saveUser({ name: 'محمود', email: 'tech@example.com', role: 'tech', commission_rate: 10 }));
  }
  await save();
})();
let save = async () => {};

const realFetch = window.fetch.bind(window);
window.fetch = async (url, opts = {}) => {
  if (typeof url !== 'string' || !url.startsWith('/api/')) return realFetch(url, opts);
  await ready;
  const res = await handleApi(new Request(location.origin + url, opts), url.slice(4).split('?')[0]);
  await save();
  return res;
};

const bar = document.createElement('div');
bar.className = 'demo-bar';
bar.innerHTML = '<span><b>نسخة تجريبية.</b> الأسماء والأسعار مش حقيقية، واللي هتكتبه بيتحفظ على جهازك إنت بس.</span><button type="button" class="btn sm">ابدأ من الأول</button>';
bar.querySelector('button').onclick = () => { if (confirm('تمسح تعديلاتك وترجع لبيانات التجربة؟')) { save = async () => {}; const r = indexedDB.deleteDatabase(DB); r.onsuccess = r.onerror = r.onblocked = () => location.reload(); } };
document.body.prepend(bar);
