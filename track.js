// Public repair-status page. Shows only what the shop chose to share (no internal notes or passcodes).
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const LOC = 'ar-EG-u-nu-latn';
const money = (n, cur) => { try { return new Intl.NumberFormat(LOC, { style: 'currency', currency: cur || 'EGP', trailingZeroDisplay: 'stripIfInteger' }).format(Number(n) || 0); } catch { return (Number(n) || 0).toFixed(2); } };
const code = new URLSearchParams(location.search).get('c') || '';
fetch('/api/track/' + encodeURIComponent(code)).then((r) => r.ok ? r.json() : Promise.reject()).then((t) => {
  document.title = `${t.store.name} – ${t.number}`;
  const idx = t.statuses.indexOf(t.status);
  const date = (v) => new Date(v).toLocaleDateString(LOC, { weekday: 'long', day: 'numeric', month: 'long' });
  const row = (k, v) => (v ? `<div><dt>${k}</dt><dd>${v}</dd></div>` : '');
  document.getElementById('app').innerHTML = `
    <img class="word on-light" src="brand/unifixer-word-light.svg" alt="${esc(t.store.name)}"><img class="word on-dark" src="brand/unifixer-word-dark.svg" alt="">
    <h1 class="muted" style="font-size:17px;font-weight:500">${esc(t.device)}</h1>
    <p class="now">${t.ready ? `<span class="fix">${esc(t.status)}</span>` : esc(t.status)}</p>
    ${idx < 0 ? '' : `<ol class="steps">${t.statuses.map((s, i) => `<li class="${i < idx ? 'done' : i === idx ? 'cur' : ''}"${i === idx ? ' aria-current="step"' : ''}>${esc(s)}</li>`).join('')}</ol>`}
    <dl>${row('رقم أمر الصيانة', `<bdi dir="ltr">${esc(t.number)}</bdi>`)}${row('العطل', esc(t.issue))}${row('موعد التسليم', t.due_date && date(t.due_date + 'T12:00'))}${row('السعر المتوقع', t.estimate && esc(money(t.estimate, t.currency)))}</dl>
    ${t.updates.length ? `<h2>ملاحظات الفني</h2>${t.updates.map((u) => `<div class="upd"><div class="small muted">${date(u.at.replace(' ', 'T') + 'Z')}</div>${esc(u.body)}</div>`).join('')}` : ''}
    <div class="reach"><h2>كلّمنا</h2>
      ${t.store.phone ? `<p><a href="tel:${esc(t.store.phone.replace(/[^\d+]/g, ''))}"><bdi dir="ltr">${esc(t.store.phone)}</bdi></a></p>` : ''}
      ${t.store.address ? `<p>${esc(t.store.address)}</p>` : ''}${t.store.hours ? `<p class="muted">${esc(t.store.hours)}</p>` : ''}
      ${t.store.whatsapp ? `<a class="btn hot" target="_blank" rel="noopener" href="https://wa.me/${esc(t.store.whatsapp)}?text=${encodeURIComponent(`أهلًا ${t.store.name}، بسأل عن أمر الصيانة ${t.number}`)}">اسأل على واتساب</a>` : ''}</div>`;
}).catch(() => { document.getElementById('app').innerHTML = '<div class="card empty">مش لاقيين أمر الصيانة ده. اتأكد من اللينك أو كلّم المحل.</div>'; });
