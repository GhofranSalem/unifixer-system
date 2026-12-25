// SQLite inside the browser (sql.js) behind the same small driver interface as Node.js and Cloudflare.
export function browserDriver(db, changed) {
  let depth = 0;
  const rows = (sql, p) => { const st = db.prepare(sql); try { st.bind(p); const out = []; while (st.step()) out.push(st.getAsObject()); return out; } finally { st.free(); } };
  return {
    all: rows,
    get: (sql, p) => rows(sql, p)[0],
    run(sql, p) { db.run(sql, p); changed(); return { lastInsertRowid: Number(db.exec('SELECT last_insert_rowid()')[0].values[0][0]), changes: db.getRowsModified() }; },
    exec: (sql) => { db.exec(sql); changed(); },
    transaction(fn) {
      const sp = `sp${depth}`;
      db.exec(depth === 0 ? 'BEGIN' : `SAVEPOINT ${sp}`); depth++;
      try { const r = fn(); depth--; db.exec(depth === 0 ? 'COMMIT' : `RELEASE ${sp}`); return r; } catch (e) { depth--; db.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${sp}`); throw e; }
    },
  };
}
