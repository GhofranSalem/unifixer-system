// Builds the static browser demo into dist-demo/:  npm run demo
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'dist-demo');
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(path.join(root, 'public'), out, { recursive: true, filter: (f) => path.basename(f) !== '_headers' });
fs.copyFileSync(path.join(root, 'node_modules/sql.js/dist/sql-wasm.wasm'), path.join(out, 'sql-wasm.wasm'));

// A project site lives under /<repo>/, so every absolute path becomes relative. Fail loudly if the source no longer matches.
const edit = (file, pairs) => {
  const f = path.join(out, file); let s = fs.readFileSync(f, 'utf8');
  for (const [a, b] of pairs) { if (!s.includes(a)) throw new Error(`${file}: expected "${a}"`); s = s.replaceAll(a, b); }
  fs.writeFileSync(f, s);
};
const demo = '<script src="demo.js"></script>\n  <script src="';
edit('index.html', [['"/brand/', '"brand/'], ['"/manifest', '"manifest'], ['"/app.css"', '"app.css"'], ['<script src="/', demo], ['<title>', '<meta name="robots" content="noindex">\n  <title>']]);
edit('track.html', [['"/brand/', '"brand/'], ['"/app.css"', '"app.css"'], ['<script src="/', demo]]);
edit('app.css', [['url(/brand/', 'url(brand/']]);
fs.appendFileSync(path.join(out, 'app.css'), '\n.demo-bar { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; justify-content: center; padding: 8px 16px; background: var(--orange); color: var(--night); font-size: 13px; }\n.demo-bar .btn { color: #fff; } .demo-bar .btn::before { background: var(--night); }\n@media print { .demo-bar { display: none; } }\n');
edit('app.js', [['src="/brand/', 'src="brand/'], ['`${S.public_url ? S.public_url.replace(/\\/$/, \'\') : location.origin}/track/${t.tracking_code}`', '`${new URL("track.html", location.href.split("#")[0]).href}?c=${t.tracking_code}`']]);
edit('track.js', [['src="/brand/', 'src="brand/'], ["location.pathname.split('/').pop()", "new URLSearchParams(location.search).get('c') || ''"]]);
edit('manifest.webmanifest', [['"/brand/', '"brand/'], ['"start_url": "/"', '"start_url": "."']]);
fs.writeFileSync(path.join(out, '.nojekyll'), '');

await build({
  entryPoints: [path.join(root, 'demo/main.js')], outfile: path.join(out, 'demo.js'), bundle: true, minify: true, format: 'iife', platform: 'browser', target: 'es2022',
  define: { 'process.env.SETUP_CODE': 'undefined', 'process.env': '{}' },
  plugins: [{ name: 'demo', setup(b) {
    b.onResolve({ filter: /^\.\/auth$/ }, () => ({ path: path.join(root, 'demo/auth.js') }));
    b.onResolve({ filter: /^node:crypto$/ }, () => ({ path: path.join(root, 'demo/crypto.js') }));
    b.onResolve({ filter: /^(fs|path|crypto)$/ }, (a) => ({ path: a.path, namespace: 'empty' }));
    b.onLoad({ filter: /.*/, namespace: 'empty' }, () => ({ contents: 'module.exports = {}' }));
  } }],
});
console.log('dist-demo ready');
