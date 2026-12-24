const $ = (s, r = document) => r.querySelector(s);
const store = CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY ? new SupaStore() : window.claude?.use ? new CloudStore()
  : new DeviceStore();
const hosted = !!window.claude?.use; /* معاينة داخل إطار يمنع الطباعة والتنزيل المباشر */
let dl = null; if (hosted) window.claude.use('downloads').then(d => dl = d).catch(() => {});
const who = (id, role, name) => name || store.who?.(id, role) || 'النظام';
const ui = { docs: 'current', log: '' };

const PATHS = {
  home: 'M4 11l8-7 8 7v9H4zM10 20v-6h4v6', path: 'M6 21c0-7 12-6 12-12 0-3-3-5-6-5S6 6 6 9', vault: 'M4 7l8-4 8 4v6c0 4-3 7-8 8-5-1-8-4-8-8zM9 12l2 2 4-4',
  meetings: 'M5 5h14v15H5zM5 10h14M9 3v4M15 3v4', activities: 'M12 3l2.6 5.8 6.4.6-4.8 4.2 1.4 6.2L12 16.6 6.4 19.8l1.4-6.2L3 9.4l6.4-.6z', finance: 'M5 20V10M12 20V4M19 20v-7',
  bag: 'M4 8h16v12H4zM9 8V5h6v3M4 13h16', log: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', org: 'M12 9a3 3 0 100 6 3 3 0 000-6zM4 12h3M17 12h3M12 4v3M12 17v3',
  ok: 'M5 12.5l4.5 4.5L19 7.5', lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3', bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 21h4', up: 'M12 16V4M7 9l5-5 5 5M4 20h16', x: 'M6 6l12 12M18 6L6 18', dot: 'M12 11.5v1', out: 'M10 4H5v16h5M15 8l4 4-4 4M19 12H9',
};
const ic = n => h`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;
const NAV = [['home', 'الرئيسية'], ['path', 'مسار المئة يوم'], ['vault', 'خزينة التراخيص'], ['meetings', 'الاجتماعات'], ['activities', 'الأنشطة'], ['finance', 'المؤشرات المالية'], ['bag', 'حقيبة الحوكمة'], ['log', 'سجل التدقيق'], ['org', 'بيانات الجمعية']];
const ST = { locked: ['مقفولة', ''], open: ['مفتوحة', 'yellow'], early: ['فتح استثنائي', 'yellow'], submitted: ['بانتظار الاعتماد', 'yellow'], returned: ['أُعيدت للاستكمال', 'red'], approved: ['معتمدة', 'green'] };
const can = k => CAN[k].includes(store.role);

/* ---------- الهوية التلقائية ---------- */
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const hex = a => '#' + a.map(x => pad16(x)).join('');
const pad16 = x => Math.round(x).toString(16).padStart(2, '0');
const lum = c => { const [r, g, b] = rgb(c).map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * r + .7152 * g + .0722 * b; };
const readable = c => { while (1.05 / (lum(c) + .05) < 5.5) c = hex(rgb(c).map(v => v * .92)); return c; };
function applyBrand(o) {
  const c = /^#[0-9a-f]{6}$/i.test(o?.color || '') ? o.color : '#0f4c5c';
  document.documentElement.style.setProperty('--brand', readable(c));
  document.title = o?.name ? `${o.name}: مسار 100` : 'مسار 100';
}
async function readLogo(file) { /* تصغير الشعار واستخراج لونه الغالب */
  const url = URL.createObjectURL(file), img = new Image();
  await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('تعذّرت قراءة الصورة. استخدم PNG أو JPG.')); img.src = url; });
  const w = img.naturalWidth || 256, ht = img.naturalHeight || 256, k = Math.min(1, 256 / Math.max(w, ht)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(ht * k)); const g = c.getContext('2d'); g.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
  const d = g.getImageData(0, 0, c.width, c.height).data, b = {};
  for (let i = 0; i < d.length; i += 16) { const [r, gg, bl, a] = d.slice(i, i + 4), mx = Math.max(r, gg, bl), mn = Math.min(r, gg, bl), s = mx ? (mx - mn) / mx : 0; if (a < 200 || s < .25 || mx < 40) continue; const key = [r, gg, bl].map(v => v >> 5).join(); (b[key] ??= [0, 0, 0, 0, 0]); b[key][0] += r; b[key][1] += gg; b[key][2] += bl; b[key][3]++; b[key][4] += s; }
  const top = Object.values(b).sort((x, y) => y[4] - x[4])[0];
  return { logo: c.toDataURL('image/png'), color: top ? hex(top.slice(0, 3).map(v => v / top[3])) : null };
}

/* ---------- أدوات الواجهة ---------- */
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3800); };
const ERR = e => { console.error(e); return e?.message === 'Failed to fetch' ? 'تعذّر الاتصال بالخادم. أعد المحاولة.' : e?.message || 'حدث خطأ. أعد المحاولة.'; };
async function saveFile(filename, data) {
  if (hosted) {
    if (!dl) return toast('التنزيل غير متاح في هذه المعاينة.');
    try { await dl.save({ filename, data }); toast('حُفظ الملف.'); } catch (e) { toast(e.code === 'declined' ? 'أُلغي التنزيل.' : 'تعذّر تنزيل هذا النوع من الملفات هنا.'); } return;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(data instanceof Blob ? data : new Blob([data])); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
const field = f => {
  const id = 'f-' + f.n, at = h`id="${id}" name="${f.n}" ${f.req ? 'required' : ''}`;
  if (f.t === 'check') return h`<label class="chk w"><input type="checkbox" ${at} ${f.v ? 'checked' : ''}><span>${f.l}${f.hint && h` <small>${f.hint}</small>`}</span></label>`;
  const c = f.t === 'select' ? h`<select ${at}>${f.opts.map(([v, l]) => h`<option value="${v}" ${String(v) === String(f.v ?? '') ? 'selected' : ''}>${l}</option>`)}</select>`
    : f.t === 'area' ? h`<textarea ${at}>${f.v || ''}</textarea>`
    : h`<input type="${f.t || 'text'}" ${at} value="${f.v ?? ''}" ${f.t === 'number' ? 'min="0" step="any" inputmode="decimal"' : ''} ${f.min ? h`minlength="${f.min}"` : ''} ${f.t === 'email' || f.t === 'password' ? 'dir="ltr"' : ''} ${f.t === 'file' && (f.accept || store.accept) ? h`accept="${f.accept || store.accept}"` : ''}>`;
  return h`<label class="${f.w || f.t === 'area' ? 'w' : ''}"><span>${f.l}${f.req ? '' : h` <small>(اختياري)</small>`}</span>${c}${f.hint && h`<small>${f.hint}</small>`}</label>`;
};
const values = form => { const o = {}; for (const e of form.elements) if (e.name) o[e.name] = e.type === 'checkbox' ? e.checked : e.type === 'file' ? e.files[0] : e.value.trim(); return o; };
function ask({ title, intro, fields = [], ok = 'حفظ', danger, run }) {
  const d = $('#dlg');
  d.innerHTML = h`<form novalidate><div class="row"><h2 id="dlg-t">${title}</h2><button type="button" class="x push" data-act="shut" aria-label="إغلاق">${ic('x')}</button></div>${intro && h`<p class="mute">${intro}</p>`}<div class="form">${fields.map(field)}</div><p class="err" role="alert"></p><div class="row"><button class="btn ${danger ? 'red' : 'go'}">${ok}</button><button type="button" class="btn" data-act="shut">إلغاء</button></div></form>`;
  const f = $('form', d); f.onsubmit = e => { e.preventDefault(); submit(f, v => run(v), () => d.close()); };
  if (!d.open) d.showModal(); (f.querySelector('.form input,.form select,.form textarea') || f.querySelector('.btn')).focus();
}
async function submit(f, run, done) {
  const err = $('.err', f), b = $('.btn', f); err.textContent = '';
  const bad = [...f.elements].find(e => e.willValidate && !e.checkValidity());
  if (bad) { err.textContent = `${bad.closest('label')?.querySelector('span')?.firstChild.textContent || 'الحقل'}: ${bad.validity.valueMissing ? 'مطلوب' : 'قيمة غير صحيحة'}`; bad.focus(); return; }
  b.disabled = true;
  try { const m = await run(values(f)); done?.(); render(); if (typeof m === 'string') toast(m); } catch (e) { err.textContent = ERR(e); } finally { b.disabled = false; }
}
async function act(fn, msg) { try { await fn(); render(); if (msg) toast(msg); } catch (e) { toast(ERR(e)); render(); } }
function paper(title, body, foot) {
  const sheet = letterhead(store.db.org, body, foot), d = $('#paper');
  d.innerHTML = h`<div class="tools row"><b>${title}</b><span class="push"></span>${hosted ? '' : h`<button class="btn sm go" data-act="print">طباعة</button>`}<button class="btn sm" data-act="paper-save">${hosted ? 'تنزيل' : 'تنزيل Word'}</button><button class="x" data-act="shut" aria-label="إغلاق">${ic('x')}</button></div>${sheet}`;
  d.save = () => saveFile(`${safeName(title)}.${hosted ? 'html' : 'doc'}`, new Blob(['\ufeff<!DOCTYPE html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>' + esc(title) + '</title></head><body>' + sheet + '</body></html>'], { type: hosted ? 'text/html' : 'application/msword' }));
  d.showModal(); d.scrollTop = 0;
}

/* ---------- قطع مشتركة ---------- */
const head = (t, p, b) => h`<div class="head"><div><h1>${t}</h1>${p && h`<p>${p}</p>`}</div>${b}</div>`;
const empty = (t, p) => h`<div class="empty"><b>${t}</b>${p}</div>`;
const size = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB';
function reqRow(type, id, r) {
  const files = Rules.files(store.db, type, id).filter(a => a.req_key === r.key), w = store.canAttach(type, id);
  return h`<div class="req ${files.length ? 'ok' : ''}"><div class="row"><h3>${ic(files.length ? 'ok' : 'dot')}${r.title}</h3><span class="mute small">${type === 'pre' ? r.opt ? 'اختياري' : '' : r.c ? CRITERIA[r.c] : ''}</span>
${w ? h`<button class="btn sm push" data-act="attach" data-type="${type}" data-id="${id}" data-key="${r.key}" data-title="${r.title}">${ic('up')}${files.length ? 'إضافة ملف' : 'إرفاق'}</button>` : files.length ? '' : h`<span class="tag push">غير مرفق</span>`}</div>
${type === 'pre' && PRE_HINT[r.key] ? h`<p class="mute small">${PRE_HINT[r.key]}</p>` : ''}${files.map(a => h`<div class="f"><button data-act="file" data-id="${a.id}">${a.file_name || a.ref_text}</button><small class="mute">${a.file_size ? h`<bdi>${size(a.file_size)}</bdi>، ` : ''}${who(a.created_by, a.created_role, a.created_name)}، ${fDate(a.created_at)}</small>${w ? h`<button class="x" data-act="detach" data-id="${a.id}" aria-label="حذف ${a.title}">${ic('x')}</button>` : ''}</div>`)}</div>`;
}
const alertList = as => h`<ul class="list">${as.map(a => h`<li><span class="dot ${a.level}"></span><div class="t"><b>${a.title}</b><small>${a.sub}</small></div><a class="btn sm" href="#${a.go}">افتح</a></li>`)}</ul>`;

/* ---------- الرئيسية ---------- */
const V = {};
const preList = db => { const o = db.org, n = PRE.filter(r => !r.opt).length, k = n - Rules.missing(db, 'pre', 'pre', PRE).length, adm = store.me.is_admin && !Rules.licensed(db);
  return { n, k, html: h`<div class="cols"><section><h2>ملف التأسيس</h2>${PRE.map(r => reqRow('pre', 'pre', r))}</section>
<section><h2>من الطلب إلى الترخيص</h2><ul class="list"><li><div class="t"><b>تجهيز الملف</b><small>${k} من ${n} مكتمل، ويمكن العمل على البنود معاً</small></div></li><li><div class="t"><b>تقديم الطلب للمركز</b><small>${o.applied_at ? `اكتمل في ${fDate(o.applied_at)}` : 'سجّل التاريخ بعد قيد الطلب مكتملاً'}</small></div>${adm ? h`<button class="btn sm" data-act="applied">${o.applied_at ? 'تعديل' : 'سجّل التقديم'}</button>` : ''}</li><li><div class="t"><b>قرار المركز</b><small>${o.applied_at ? `المتوقع حتى ${fDate(addDays(o.applied_at, DECISION_DAYS))}` : `خلال ${DECISION_DAYS} يوماً من اكتمال الطلب`}</small></div></li><li><div class="t"><b>استلام الترخيص</b><small>${Rules.licensed(db) ? `بدأت الخطة في ${fDate(o.start_date)}` : 'يبدأ معه عدّ المئة يوم'}</small></div>${adm ? h`<button class="btn sm" data-act="licensed">سجّل الترخيص</button>` : ''}</li></ul>
<h2 style="margin-top:24px">مسودات تساعدك</h2><p class="mute small">من إعداد التطبيق. طلب التأسيس واللائحة الأساسية على نماذج المركز نفسها.</p><ul class="list">${PRE_TPL.map(x => h`<li><b class="t">${TEMPLATES[x].title}</b><button class="btn sm" data-act="tpl" data-id="${x}">افتح</button></li>`)}</ul></section></div>` }; };
V.pre = db => h`<div class="pad"><p><a href="#path">مسار المئة يوم</a></p>${head('ما قبل الترخيص', 'المتطلبات وفق اللائحة التنفيذية لنظام الجمعيات والمؤسسات الأهلية.')}${preList(db).html}</div>`;
V.home = db => {
  if (!Rules.licensed(db)) {
    const p = preList(db), al = Rules.alerts(db);
    return h`<div class="hero"><div class="hrow"><div><span>ملف التأسيس</span><div class="num">${p.k}</div><span>من ${p.n}</span></div><div style="flex:1 1 280px"><h1>${db.org.name}، قبل الترخيص</h1><p>${p.k < p.n ? 'جهّز متطلبات طلب التأسيس. مسار المئة يوم يُفتح عند استلام الترخيص.' : 'الملف مكتمل. قدّم الطلب، ثم سجّل الترخيص عند استلامه.'}</p></div>${store.me.is_admin ? h`<button class="btn" data-act="licensed">استلمت الترخيص</button>` : ''}</div><svg id="road" role="img" aria-label="مسار المئة يوم مقفول حتى استلام الترخيص"></svg></div><div class="pad">${al.length ? h`<section style="margin-bottom:34px"><h2>يحتاج تصرفاً</h2>${alertList(al.slice(0, 5))}</section>` : ''}${p.html}</div>`;
  }
  const as = Rules.alerts(db), closed = Rules.closed(db), items = Rules.bag(db), day = Rules.day(db);
  let hero;
  if (!closed) {
    const c = Rules.current(db), st = Rules.status(db, c.id), miss = Rules.missing(db, 'step', c.id, Rules.stepReqs(db, c)).length;
    const say = st === 'submitted' ? 'مكتملة المرفقات، وبانتظار اعتماد مجلس الإدارة.' : st === 'returned' ? `أعادها المجلس: ${Rules.row(db, c.id).note}` : miss ? `بقي ${nFiles(miss)} لرفعها للاعتماد.` : 'المرفقات مكتملة. ارفعها للاعتماد.';
    hero = h`<div class="hero"><div class="hrow"><div><span>اليوم</span><div class="num">${day}</div><span>${day <= 100 ? 'من 100' : 'تجاوزت الخطة يومها المئة'}</span></div>
<div style="flex:1 1 280px"><h1>الخطوة الحالية: ${c.title}</h1><p>${say}</p></div><a class="btn" href="#step-${c.id}">${store.role === 'board' && st === 'submitted' ? 'راجع واعتمد' : 'افتح الخطوة'}</a></div><svg id="road" role="img" aria-label="طريق الخطة: ${STEPS.filter(s => Rules.status(db, s.id) === 'approved').length} من 12 خطوة معتمدة"></svg></div>`;
  } else {
    hero = h`<div class="hero"><div class="hrow" style="align-items:center"><div><span>جاهزية حقيبة الحوكمة</span><div class="num">${Rules.readiness(items)}%</div><span>أُغلقت خطة المئة يوم في ${fDate(db.org.plan_closed_at)}</span></div>
<div class="meters">${Object.entries(CRITERIA).map(([k, t]) => { const p = Rules.readiness(items.filter(i => i.c === k)); return h`<div><span>${t}<b>${p}%</b></span><div class="bar"><i style="width:${p}%"></i></div></div>`; })}</div><a class="btn" href="#bag">افتح الحقيبة</a></div></div>`;
  }
  const next = Rules.cadence(db).sort((a, b) => a.due < b.due ? -1 : 1);
  return h`${hero}<div class="pad cols"><section><h2>يحتاج تصرفاً</h2>${as.length ? alertList(as.slice(0, 7)) : empty('لا يوجد ما يستدعي التدخل.', 'تظهر هنا التراخيص القريبة من الانتهاء والمرفقات الناقصة والمواعيد المتأخرة.')}</section>
<section>${closed ? h`<h2>المواعيد الدورية القادمة</h2><ul class="list">${next.map(c => h`<li><div class="t"><b>${c.title}</b><small>${c.planned ? `مجدول في ${fDate(c.planned)}` : c.last ? `آخر مرة ${fDate(c.last)}` : 'لم يُسجّل بعد'}</small></div><span class="tag ${daysTo(c.due) < 0 ? 'red' : daysTo(c.due) <= 30 ? 'yellow' : ''}">${fDate(c.due)}</span></li>`)}</ul>`
    : h`<h2>التقدم في المراحل</h2><ul class="list">${PHASES.map(p => { const s = STEPS.filter(x => x.phase === p.id), k = s.filter(x => Rules.status(db, x.id) === 'approved').length; return h`<li><div class="t"><b>${p.title}</b><small>حتى اليوم ${s.at(-1).target}</small></div><span class="tag ${k === s.length ? 'green' : ''}">${k} من ${s.length}</span></li>`; })}</ul>`}</section></div>`;
};
function drawRoad() {
  const svg = $('#road'); if (!svg) return; const db = store.db, W = svg.clientWidth; if (!W) return;
  const n = W > 720 ? 6 : W > 460 ? 4 : 3, rows = Math.ceil(12 / n), rh = W > 720 ? 118 : 112, m = W > 720 ? 90 : 62, Hh = rows * rh + 4, y = r => 34 + r * rh, gap = (W - 2 * m) / (n - 1), R = rh / 2;
  const at = i => { const r = Math.floor(i / n), k = i % n; return [r % 2 ? m + k * gap : W - m - k * gap, y(r)]; };
  const inset = Math.min(m - 14, R); let d = `M${W - 6} ${y(0)}`;
  const seg = []; /* مسار تراكمي حتى كل محطة */
  for (let i = 0; i < 12; i++) { const [x, yy] = at(i); if (i && i % n === 0) { const l = Math.floor(i / n) % 2; const ex = l ? m : W - m, cx = l ? m - inset * 1.33 : W - m + inset * 1.33; d += ` C${cx} ${yy - rh} ${cx} ${yy} ${ex} ${yy}`; } else d += ` L${x} ${yy}`; seg.push(d); }
  const done = STEPS.filter(s => Rules.status(db, s.id) === 'approved').length;
  let o = `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".2" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>`;
  if (done) o += `<path d="${seg[Math.min(done, 11)]}" fill="none" stroke="#f2b632" stroke-width="22" stroke-linecap="round" stroke-linejoin="round"/>`;
  o += `<path d="${d}" fill="none" stroke="#fff" stroke-opacity=".75" stroke-width="2" stroke-dasharray="9 11"/>`;
  STEPS.forEach((s, i) => {
    const [x, yy] = at(i), st = Rules.status(db, s.id), cur = i === done && Rules.licensed(db), ok = st === 'approved', big = cur ? 19 : 15;
    if (i < 11 && STEPS[i + 1].phase !== s.phase) { /* بوابة بين مرحلتين: عارضة مرفوعة إن أُغلقت المرحلة */
      const nx = at(i + 1), same = nx[1] === yy, gx = same ? (x + nx[0]) / 2 : (Math.floor(i / n) % 2 ? W - m + inset : m - inset), gy = same ? yy : yy + R, open = Rules.phaseDone(db, s.phase);
      o += same ? `<g stroke-linecap="round"><path d="M${gx} ${gy + 21}V${gy - 19}" stroke="#fff" stroke-width="5"/><path d="M${gx} ${gy - 17}${open ? 'l-13 -13' : 'v32'}" stroke="${open ? '#fff' : '#e8573f'}" stroke-width="7"/></g>` : `<g stroke-linecap="round"><path d="M${gx - 20} ${gy}h40" stroke="${open ? '#fff' : '#e8573f'}" stroke-width="7" stroke-opacity="${open ? .5 : 1}"/></g>`;
    }
    const [a, b] = W > 720 || s.short.length < 11 ? [s.short] : s.short.split(' ');
    o += `<a href="#step-${s.id}" aria-label="${esc(s.title)}، ${ST[st][0]}"><rect x="${x - 44}" y="${yy - 26}" width="88" height="88" fill="transparent"/>${cur ? `<circle cx="${x}" cy="${yy}" r="25" fill="none" stroke="#fff" stroke-width="3"/>` : ''}<circle cx="${x}" cy="${yy}" r="${big}" fill="${ok ? '#fff' : cur ? '#f2b632' : 'var(--brand)'}" stroke="#fff" stroke-width="${ok || cur ? 0 : 2}"/>
<g transform="translate(${x - 10} ${yy - 10}) scale(.84)" fill="none" stroke="${ok ? 'var(--brand)' : cur ? '#2b1f00' : '#fff'}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="${PATHS[ok ? 'ok' : st === 'locked' ? 'lock' : 'up']}"/></g>
<text x="${x}" y="${yy + 42}" text-anchor="middle" font-size="14" font-weight="${cur ? 600 : 400}">${a}</text>${b ? `<text x="${x}" y="${yy + 58}" text-anchor="middle" font-size="14">${b}</text>` : ''}<text x="${x}" y="${yy + (b ? 74 : 60)}" text-anchor="middle" font-size="13" opacity=".8">يوم ${s.target}</text></a>`;
  });
  svg.setAttribute('viewBox', `0 0 ${W} ${Hh}`); svg.setAttribute('height', Hh); svg.innerHTML = o;
}

/* ---------- المسار ---------- */
V.path = db => h`<div class="pad">${head('مسار المئة يوم', 'كل خطوة تُفتح بعد اعتماد سابقتها. المدد من الدليل الإرشادي، والأيام المستهدفة موزّعة عليها بالتناسب لتنتهي الخطة عند اليوم 100.', h`<a class="btn" href="${GUIDE_URL}" target="_blank" rel="noopener">الأدلة الرسمية لدى المركز</a>`)}
<div class="phase"><h2>ما قبل الترخيص</h2><a class="st ${Rules.licensed(db) ? 'approved' : 'open'}" href="#pre"><span class="o">${ic(Rules.licensed(db) ? 'ok' : 'up')}</span><span><b>ملف التأسيس وطلب الترخيص</b><br><small class="mute">خارج عدّ المئة يوم</small></span><span class="tag ${Rules.licensed(db) ? 'green' : 'yellow'}">${Rules.licensed(db) ? 'صدر الترخيص' : 'جارية'}</span></a></div>
${PHASES.map(p => { const s = STEPS.filter(x => x.phase === p.id); return h`<div class="phase"><h2>${p.title}<span class="mute small">من اليوم ${s[0].from || 1} إلى ${s.at(-1).target}</span></h2>${s.map(x => { const st = Rules.status(db, x.id); return h`<a class="st ${st}" href="#step-${x.id}"><span class="o">${ic(st === 'approved' ? 'ok' : st === 'locked' ? 'lock' : 'up')}</span><span><b>${x.title}</b><br><small class="mute">${x.min === x.max ? nDays(x.max) : `${x.min}–${nDays(x.max)}`}، المستهدف يوم ${x.target}</small></span><span class="tag ${Rules.late(db, x) && st !== 'locked' ? 'red' : ST[st][1]}">${Rules.late(db, x) && st === 'open' ? 'متأخرة' : ST[st][0]}</span></a>`; })}</div>`; })}</div>`;
V.step = (db, id) => {
  const s = STEPS.find(x => x.id === id); if (!s) return V.path(db);
  const r = Rules.row(db, id), st = Rules.status(db, id), reqs = Rules.stepReqs(db, s), miss = Rules.missing(db, 'step', id, reqs).length, i = STEPS.indexOf(s), board = store.role === 'board';
  const note = st === 'locked' ? !Rules.licensed(db) ? h`<div class="note">تُفتح بعد تسجيل الترخيص. <a href="#home">ملف التأسيس</a></div>` : h`<div class="note">تُفتح بعد اعتماد «${STEPS[i - 1].title}».${board ? h` <button class="btn sm" data-act="early" data-id="${id}">فتح استثنائي</button>` : ''}</div>`
    : st === 'returned' ? h`<div class="note red"><b>أعادها المجلس:</b> ${r.note}</div>` : st === 'submitted' ? h`<div class="note yellow">رُفعت للاعتماد في ${fDate(r.submitted_at)}، والمرفقات مقفولة حتى يصدر القرار.</div>`
    : st === 'approved' ? h`<div class="note green">اعتُمدت في ${fDate(r.approved_at)}${r.note ? `. ${r.note}` : ''}</div>` : '';
  return h`<div class="pad"><p><a href="#path">مسار المئة يوم</a> / ${PHASES[s.phase - 1].title}</p>${head(s.title, s.about, h`<span class="tag ${ST[st][1]}">${ST[st][0]}</span>`)}${note}${r.early_reason && st !== 'approved' ? h`<div class="note yellow"><b>فُتحت استثنائياً:</b> ${r.early_reason}. لا تُعتمد قبل سابقتها.</div>` : ''}
<div class="cols"><section><h2>المرفقات المطلوبة</h2>${reqs.map(q => reqRow('step', id, q))}
<div class="row" style="margin-top:18px">${board && st === 'submitted' ? h`<button class="btn go" data-act="approve" data-id="${id}">اعتماد الخطوة</button><button class="btn red" data-act="return" data-id="${id}">إعادة للاستكمال</button>` : store.canAttach('step', id) ? h`<button class="btn go" data-act="submit" data-id="${id}" ${miss ? 'disabled' : ''}>رفع لاعتماد المجلس</button>${miss ? h`<span class="mute">بقي ${nFiles(miss)}</span>` : ''}` : ''}</div></section>
<section><h2>تفاصيل الخطوة</h2><ul class="list"><li><div class="t"><small>المدة الإرشادية</small><b>${s.min === s.max ? nDays(s.max) : `من ${s.min} إلى ${nDays(s.max)}`}</b></div></li><li><div class="t"><small>اليوم المستهدف</small><b>يوم ${s.target}${Rules.licensed(db) ? `، ${fDate(addDays(db.org.start_date, s.target - 1))}` : ''}</b></div></li><li><div class="t"><small>يرفع المرفقات</small><b>${s.by.map(x => ROLES[x]).join('، ')}</b></div></li><li><div class="t"><small>يعتمد البوابة</small><b>مجلس الإدارة</b></div></li></ul>
${s.tpl ? h`<h2 style="margin-top:24px">مسودات تساعدك</h2><p class="mute small">مسودات بترويسة الجمعية من إعداد التطبيق، وليست نماذج رسمية.</p><ul class="list">${s.tpl.map(k => h`<li><b class="t">${TEMPLATES[k].title}</b><button class="btn sm" data-act="tpl" data-id="${k}">افتح</button></li>`)}</ul>` : ''}</section></div></div>`;
};

/* ---------- الخزينة ---------- */
const LV = { expired: ['منتهٍ', 'red'], red: ['حرج', 'red'], yellow: ['قريب الانتهاء', 'yellow'], green: ['ابدأ التجديد', 'green'], ok: ['سارٍ', ''], none: ['بلا تاريخ', ''] };
V.vault = db => {
  const cur = Rules.currentDocs(db), list = (ui.docs === 'archived' ? db.documents.filter(d => d.status === 'archived') : ui.docs === 'due' ? cur.filter(d => !['ok', 'none'].includes(Rules.docLevel(d))) : ui.docs in DOC_TYPES ? cur.filter(d => d.type === ui.docs) : cur).sort((a, b) => (a.due_date || '9') < (b.due_date || '9') ? -1 : 1);
  return h`<div class="pad">${head('خزينة التراخيص والسياسات', 'النسخة السارية هنا، والسابقة في الأرشيف. تصلك التنبيهات قبل 90 ثم 30 ثم 7 أيام من الانتهاء.', can('vault') && h`<button class="btn go" data-act="doc-new">إضافة وثيقة</button>`)}
<div class="row filters">${[['current', 'الكل'], ['due', 'تحتاج إجراء'], ...Object.entries(DOC_TYPES), ['archived', 'الأرشيف']].map(([k, l]) => h`<button class="btn sm" data-act="docs" data-id="${k}" aria-pressed="${ui.docs === k}">${l}</button>`)}</div>
${list.length ? list.map(d => { const l = ui.docs === 'archived' ? ['مؤرشف', ''] : d.due_kind === 'review' && Rules.docLevel(d) === 'expired' ? ['فاتت المراجعة', 'red'] : LV[Rules.docLevel(d)], n = d.due_date && daysTo(d.due_date), m = db.meetings.find(x => x.id === d.meeting_id);
    return h`<details class="item" style="display:block"><summary style="color:inherit"><span style="flex:1"><b>${d.title}</b><br><small class="mute">${DOC_TYPES[d.type]}، نسخة ${d.version}${d.due_date ? `، ${d.due_kind === 'review' ? 'المراجعة' : 'الانتهاء'} ${fDate(d.due_date)}` : ''}</small></span><span class="tag ${l[1]}">${l[0]}${d.status === 'current' && d.due_date && n >= 0 && n <= 90 ? `، ${nDays(n)}` : ''}</span></summary>
<div class="card"><table><tbody>${[['الرقم المرجعي', d.ref_no], ['الجهة المصدرة أو المشرفة', d.issuer], ['تاريخ الإصدار', fDate(d.issue_date)], ['معيار الحوكمة', CRITERIA[d.criterion]], ...(d.type === 'policy' || d.type === 'bylaw' ? [['محضر الاعتماد', m ? `${m.title}، ${fDate(m.date)}` : 'غير مربوط بمحضر']] : [])].map(([a, b]) => h`<tr><th>${a}</th><td>${b || 'غير مسجّل'}</td></tr>`)}</tbody></table>${reqRow('document', d.id, { key: 'file', title: 'ملف الوثيقة' })}${can('vault') && d.status === 'current' ? h`<button class="btn" style="margin-top:12px" data-act="doc-renew" data-id="${d.id}">${d.type === 'policy' || d.type === 'bylaw' ? 'إصدار نسخة محدّثة' : 'تجديد أو تصحيح البيانات'}</button>` : ''}</div></details>`; }) : empty('لا توجد وثائق هنا.', can('vault') ? 'أضف ترخيص الجمعية أولاً، فهو شرط لتسجيل الأنشطة.' : 'يضيفها مسؤول الحوكمة.')}</div>`;
};
function docForm(old) {
  const db = store.db, ms = db.meetings.filter(m => m.kind !== 'committee' && m.status !== 'planned');
  ask({ title: old ? `نسخة جديدة من «${old.title}»` : 'إضافة وثيقة', intro: old && 'تنتقل النسخة الحالية إلى الأرشيف مع مرفقاتها.', ok: old ? 'حفظ النسخة' : 'إضافة', fields: [
    !old && { n: 'type', l: 'النوع', t: 'select', opts: Object.entries(DOC_TYPES), req: 1 }, { n: 'title', l: 'اسم الوثيقة', v: old?.title, req: 1 }, { n: 'ref_no', l: 'الرقم المرجعي', v: old?.ref_no }, { n: 'issuer', l: 'الجهة المصدرة أو المشرفة', v: old?.issuer },
    { n: 'issue_date', l: 'تاريخ الإصدار', t: 'date', v: old ? '' : '' }, { n: 'due_date', l: 'تاريخ الانتهاء أو المراجعة', t: 'date' }, { n: 'due_kind', l: 'معنى هذا التاريخ', t: 'select', opts: [['expiry', 'انتهاء صلاحية'], ['review', 'مراجعة دورية']], v: old?.due_kind, req: 1 },
    { n: 'criterion', l: 'معيار الحوكمة', t: 'select', opts: Object.entries(CRITERIA), v: old?.criterion, req: 1 }, { n: 'meeting_id', l: 'محضر اعتماد المجلس', t: 'select', opts: [['', 'بلا ربط'], ...ms.map(m => [m.id, `${m.title}، ${fDate(m.date)}`])], hint: 'للوائح والسياسات' }, { n: 'file', l: 'ملف الوثيقة', t: 'file', w: 1, hint: store.fileHint }].filter(Boolean),
    run: async v => {
      const { file, ...p } = v; if (p.issue_date && p.due_date && p.due_date < p.issue_date) fail('تاريخ الانتهاء قبل تاريخ الإصدار.'); if (file) checkFile(file);
      for (const k of ['issue_date', 'due_date', 'meeting_id']) p[k] ||= null;
      const id = old ? await store.renew(old.id, p) : await store.put('documents', p);
      ui.docs = 'current'; if (file) await store.attach('document', id, { key: 'file', title: p.title }, file); return 'حُفظت الوثيقة.';
    } });
}
const checkFile = f => { if (f.size > MAX_FILE) fail('حجم الملف أكبر من 25 ميجابايت.'); if (!f.size) fail('الملف فارغ.'); };

/* ---------- الاجتماعات والأنشطة ---------- */
const slotCard = (type, x, title, sub, more) => { const reqs = SLOTS[type], miss = Rules.missing(store.db, type, x.id, reqs).length, live = x.status === 'held' || x.status === 'done', w = can(type === 'meeting' ? 'meetings' : 'activities');
  return h`<div class="card" id="c-${x.id}"><div class="row"><div style="flex:1 1 220px"><h3>${title}</h3><small class="mute">${sub}</small></div><span class="tag ${x.status === 'closed' ? 'green' : live ? miss ? 'red' : 'yellow' : ''}">${x.status === 'closed' ? 'مغلق ومؤرشف' : live ? miss ? `ينقصه ${nFiles(miss)}` : 'جاهز للإغلاق' : 'مجدول'}</span></div>
<div class="row" style="margin-top:10px">${more}${w && x.status !== 'closed' ? h`<button class="btn sm" data-act="${type}-edit" data-id="${x.id}">تعديل</button>` : ''}${w && x.status === 'planned' ? h`<button class="btn sm" data-act="${type}-held" data-id="${x.id}">${type === 'meeting' ? 'تم انعقاده' : 'تم تنفيذه'}</button><button class="btn sm red" data-act="${type}-del" data-id="${x.id}">حذف</button>` : ''}${live && !miss && (type === 'meeting' ? w : can('closeActivity')) ? h`<button class="btn sm go" data-act="${type}-close" data-id="${x.id}">إغلاق وأرشفة</button>` : ''}</div>
<details ${live && miss ? 'open' : ''}><summary>المرفقات (${reqs.length - miss} من ${reqs.length})</summary>${reqs.map(r => reqRow(type, x.id, r))}</details></div>`; };
const byDate = a => [...a].sort((x, y) => (x.status === 'closed') - (y.status === 'closed') || (x.date < y.date ? 1 : -1));
V.meetings = db => h`<div class="pad">${head('الاجتماعات', 'بعد انعقاد أي اجتماع تُفتح خمس خانات إلزامية، ولا يُغلق حتى تكتمل.', can('meetings') && h`<button class="btn go" data-act="meeting-new">إضافة اجتماع</button>`)}
${db.meetings.length ? byDate(db.meetings).map(m => slotCard('meeting', m, m.title, `${MEETING_KINDS[m.kind]}، ${fDate(m.date)}`, h`<button class="btn sm" data-act="minutes" data-id="${m.id}">محضر جاهز للتوقيع</button>`)) : empty('لم يُسجّل أي اجتماع.', 'ابدأ بالاجتماع التأسيسي لمجلس الإدارة.')}</div>`;
const meetingForm = m => ask({ title: m ? 'تعديل الاجتماع' : 'إضافة اجتماع', fields: [{ n: 'title', l: 'عنوان الاجتماع', v: m?.title, req: 1, w: 1 }, { n: 'kind', l: 'النوع', t: 'select', opts: Object.entries(MEETING_KINDS), v: m?.kind, req: 1 }, { n: 'date', l: 'التاريخ', t: 'date', v: m?.date || today(), req: 1 }, { n: 'place', l: 'المكان', v: m?.place }, { n: 'attendees', l: 'الحضور', t: 'area', v: m?.attendees, hint: 'اسم في كل سطر' }, { n: 'agenda', l: 'جدول الأعمال', t: 'area', v: m?.agenda, hint: 'بند في كل سطر' }, { n: 'decisions', l: 'القرارات', t: 'area', v: m?.decisions, hint: 'قرار في كل سطر' }],
  run: async v => { await store.put('meetings', { ...(m ? { id: m.id } : { status: 'planned' }), ...v }); return 'حُفظ الاجتماع.'; } });
V.activities = db => { const gate = !Rules.phaseDone(db, 1), lic = db.documents.filter(d => d.status === 'current' && d.type === 'license'), nm = g => lic.find(d => d.group_id === g);
  return h`<div class="pad">${head('الأنشطة والبرامج', 'كل نشاط مرتبط بترخيص سارٍ. إذا انتهى الترخيص قُفل تسجيل الأنشطة عليه.', can('activities') && !gate && h`<button class="btn go" data-act="activity-new">إضافة نشاط</button>`)}
${gate ? h`<div class="note yellow">الأنشطة مقفولة حتى يُعتمد التأسيس القانوني كاملاً. <a href="#path">افتح المسار</a></div>` : ''}
${db.activities.length ? byDate(db.activities).map(a => { const d = nm(a.license_group), bad = a.status !== 'closed' && Rules.activityBlock(db, a.license_group, a.date, a.status === 'planned'); return slotCard('activity', a, a.title, `${fDate(a.date)}، ${d ? d.title : 'ترخيص غير موجود'}${a.budget ? `، الموازنة ${fNum(a.budget)} ريال` : ''}${a.spent ? `، المصروف ${fNum(a.spent)} ريال` : ''}`, bad ? h`<span class="tag red" style="white-space:normal">${bad}</span>` : ''); }) : !gate && empty('لا توجد أنشطة بعد.', lic.length ? 'سجّل أول نشاط واربطه بترخيصه.' : 'أضف الترخيص في الخزينة أولاً.')}</div>`; };
const activityForm = a => { const lic = Rules.currentDocs(store.db).filter(d => d.type === 'license'); if (!lic.length) return toast('أضف ترخيصاً في الخزينة أولاً.');
  ask({ title: a ? 'تعديل النشاط' : 'إضافة نشاط', fields: [{ n: 'title', l: 'اسم النشاط', v: a?.title, req: 1, w: 1 }, { n: 'date', l: 'التاريخ', t: 'date', v: a?.date || today(), req: 1 }, { n: 'license_group', l: 'الترخيص المرتبط', t: 'select', v: a?.license_group, req: 1, opts: lic.map(d => [d.group_id, `${d.title}${Rules.docLevel(d) === 'expired' ? ' (منتهٍ)' : ''}`]) }, { n: 'budget', l: 'الموازنة بالريال', t: 'number', v: a?.budget }, { n: 'spent', l: 'المصروف الفعلي بالريال', t: 'number', v: a?.spent }, { n: 'notes', l: 'ملاحظات', t: 'area', v: a?.notes }],
    run: async v => { await store.put('activities', { ...(a ? { id: a.id } : { status: 'planned' }), ...v, budget: v.budget === '' ? null : +v.budget, spent: v.spent === '' ? null : +v.spent }); return 'حُفظ النشاط.'; } }); };

/* ---------- المالية ---------- */
V.finance = db => {
  const fs = [...db.finance].sort((a, b) => a.quarter < b.quarter ? 1 : -1), f = fs[0], r = f && Rules.ratios(f), T = +db.org.reserve_target;
  const k = (t, v, u, lim, max, bad, sub) => h`<div><h3>${t}</h3><div class="num">${v == null ? '—' : v.toFixed(1)}<small style="font-size:18px"> ${u}</small></div><div class="bar ${bad ? 'bad' : ''}"><i style="width:${Math.min(100, (v || 0) / max * 100)}%"></i><u style="inset-inline-start:${lim / max * 100}%"></u></div><span class="${bad ? 'err' : 'mute'} small">${sub}</span></div>`;
  return h`<div class="pad">${head('المؤشرات المالية', f ? `آخر تقرير ${qName(f.quarter)}.` : 'أدخل أرقام كل ربع لتُحسب النسب تلقائياً.', can('finance') && h`<button class="btn go" data-act="fin-new">إضافة تقرير ربعي</button>`)}
${f ? h`<div class="kpis">${k('المصاريف الإدارية', r.admin, '%', LIMITS.admin, 50, r.admin >= LIMITS.admin, `المفضّل أقل من ${LIMITS.admin}%`)}${k('أكبر مانح من الإيرادات', r.donor, '%', LIMITS.donor, 100, r.donor >= LIMITS.donor, `المفضّل أقل من ${LIMITS.donor}%`)}${k('احتياطي الطوارئ', r.reserve, 'شهر', T, Math.max(T * 2, 6), r.reserve != null && r.reserve < T, `هدف الجمعية ${T} أشهر من المصروفات`)}</div>
<section><h2>التقارير الربعية</h2><table class="stack"><thead><tr>${['الربع', 'الإيرادات', 'أكبر مانح', 'المصروفات', 'الإدارية', 'الاحتياطي'].map(x => h`<th>${x}</th>`)}<th></th></tr></thead><tbody>${fs.map(x => h`<tr><td data-l="الربع">${qName(x.quarter).slice(5)}</td>${[['الإيرادات', x.total_revenue], ['أكبر مانح', x.top_donor], ['المصروفات', x.total_expense], ['الإدارية', x.admin_expense], ['الاحتياطي', x.reserve]].map(([l, v]) => h`<td class="n" data-l="${l}">${fNum(v)}</td>`)}<td>${can('finance') ? h`<button class="btn sm" data-act="fin-edit" data-id="${x.id}">تعديل</button>` : ''}</td></tr>`)}</tbody></table>
<div class="card" style="margin-top:18px"><h3>ملفات التقارير</h3>${fs.map(x => reqRow('finance', x.id, { key: 'report', title: `التقرير المالي ${qName(x.quarter)}`, c: 'financial' }))}</div></section>` : empty('لا يوجد تقرير مالي بعد.', 'خمسة أرقام تكفي: الإيرادات، أكبر مانح، المصروفات، الإدارية، والاحتياطي.')}</div>`;
};
const finForm = f => { const y = parse(today()).getFullYear(), qs = []; for (let i = 0; i < 8; i++) { const q = i ? quarterOf(addMonths(today().slice(0, 8) + '01', -3 * i)) : quarterOf(today()); qs.push([q, qName(q).slice(5)]); }
  ask({ title: f ? 'تعديل التقرير' : 'تقرير مالي ربعي', intro: 'المبالغ بالريال عن الربع نفسه، والاحتياطي رصيده في نهاية الربع.', fields: [f ? null : { n: 'quarter', l: 'الربع', t: 'select', opts: qs, v: Rules.lastQuarter(), req: 1, w: 1 }, ...[['total_revenue', 'إجمالي الإيرادات'], ['top_donor', 'منها من أكبر مانح'], ['total_expense', 'إجمالي المصروفات'], ['admin_expense', 'منها مصاريف إدارية'], ['reserve', 'رصيد احتياطي الطوارئ']].map(([n, l]) => ({ n, l, t: 'number', v: f?.[n], req: 1 }))].filter(Boolean),
    run: async v => { for (const k of ['total_revenue', 'top_donor', 'total_expense', 'admin_expense', 'reserve']) v[k] = +v[k]; if (v.top_donor > v.total_revenue) fail('مبلغ أكبر مانح يتجاوز إجمالي الإيرادات.'); if (v.admin_expense > v.total_expense) fail('المصاريف الإدارية تتجاوز إجمالي المصروفات.'); await store.put('finance', f ? { id: f.id, ...v } : v); return 'حُفظ التقرير.'; } }); };

/* ---------- الحقيبة والسجل والبيانات ---------- */
V.bag = db => { const it = Rules.bag(db);
  return h`<div class="pad">${head('حقيبة الحوكمة', `${it.filter(i => i.ok).length} من ${it.length} بنداً مكتمل. النسبة مقياس داخلي لاكتمال المرفقات، وليست درجة التقييم الرسمية.`, h`<div class="row"><button class="btn" data-act="bag-report">تقرير الجاهزية</button><button class="btn go" data-act="bag-zip">تنزيل الحقيبة</button></div>`)}
${Object.entries(CRITERIA).map(([k, t]) => { const x = it.filter(i => i.c === k), p = Rules.readiness(x), no = x.filter(i => !i.ok), yes = x.filter(i => i.ok); return h`<section><h2>${t}، ${p}%</h2><div class="bar" style="color:var(--mute);margin-bottom:6px"><i style="width:${p}%;background:var(--link)"></i></div>
${no.length ? h`<ul class="list">${no.map(i => h`<li><span class="dot red"></span><div class="t"><b>${i.title}</b><small>${i.src}</small></div><span class="tag red">${i.bad || 'ناقص'}</span></li>`)}</ul>` : ''}${yes.length ? h`<details><summary>المكتمل (${yes.length})</summary><ul class="list">${yes.map(i => h`<li><span class="dot green"></span><div class="t"><b>${i.title}</b><small>${i.src}</small></div>${i.files.map(a => h`<button class="btn sm" data-act="file" data-id="${a.id}">${a.file_name ? 'الملف' : a.ref_text}</button>`)}</li>`)}</ul></details>` : ''}</section>`; })}</div>`; };
const bagTable = it => Object.entries(CRITERIA).map(([k, t]) => { const x = it.filter(i => i.c === k); return h`<h2>${t}: ${Rules.readiness(x)}%</h2><table><thead><tr><th>البند</th><th>المصدر</th><th>الحالة</th><th>المرفق</th></tr></thead><tbody>${x.map(i => h`<tr><td>${i.title}</td><td>${i.src}</td><td>${i.ok ? 'مكتمل' : i.bad || 'ناقص'}</td><td>${i.files.map(a => a.file_name || a.ref_text).join('، ')}</td></tr>`)}</tbody></table>`; });
async function zipBag() {
  toast('جارٍ تجهيز الحقيبة…'); const it = Rules.bag(store.db), out = [], used = new Set(); let lost = 0;
  for (const i of it) for (const a of i.files) if (a.file_path) { let b = null; try { b = await store.blob(a); } catch { /* يُحصى أدناه */ } if (!b) { lost++; continue; }
    const ext = extOf(a.file_name), base = `${CRITERIA[i.c]}/${safeName(i.src)}/${safeName(i.title)}`; let n = `${base}.${ext}`; for (let k = 2; used.has(n); k++) n = `${base} ${k}.${ext}`; used.add(n); out.push({ name: n, blob: b }); }
  const rep = letterhead(store.db.org, h`<h1>فهرس حقيبة الحوكمة</h1>${bagTable(it)}`);
  out.unshift({ name: 'فهرس الحقيبة.html', text: '<!DOCTYPE html><html lang="ar" dir="rtl"><meta charset="utf-8"><title>فهرس الحقيبة</title><body>' + rep });
  await saveFile(`حقيبة الحوكمة ${today()}.zip`, await makeZip(out));
  if (lost) toast(`تعذّر جلب ${nFiles(lost)}. أعد المحاولة.`);
}
V.log = db => { const q = ui.log, l = db.audit.filter(a => !q || [who(a.actor, a.actor_role, a.actor_name), a.action, a.entity, a.label, a.detail].join(' ').includes(q)).slice(0, 200), T = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
  return h`<div class="pad">${head('سجل التدقيق', 'من أنجز ماذا ومتى. لا يمكن تعديل السجل أو حذفه من التطبيق.')}<label style="max-width:420px;margin-bottom:14px"><span>بحث في السجل</span><input id="log-q" type="search" value="${q}"></label>
${l.length ? h`<table class="stack"><thead><tr><th>الوقت</th><th>المنفّذ</th><th>الإجراء</th><th>العنصر</th></tr></thead><tbody>${l.map(a => h`<tr><td data-l="الوقت" class="n">${fDate(a.at)}، ${T.format(new Date(a.at))}</td><td data-l="المنفّذ">${who(a.actor, a.actor_role, a.actor_name)}</td><td data-l="الإجراء">${a.action} ${a.entity}</td><td data-l="العنصر"><span>${a.label}${a.detail ? h`<br><small class="mute">${a.detail}</small>` : ''}</span></td></tr>`)}</tbody></table>` : empty('لا نتائج.', 'جرّب كلمة أخرى.')}</div>`; };
const orgFields = o => [{ n: 'name', l: 'اسم الجمعية', v: o?.name, req: 1, w: 1 }, { n: 'logofile', l: 'الشعار', t: 'file', w: 1, accept: 'image/*', hint: o?.logo ? 'اترك الحقل فارغاً للإبقاء على الشعار الحالي' : 'يُستخرج لون الواجهة منه تلقائياً' }, ...(o.start_date ? [{ n: 'license_no', l: 'رقم الترخيص', v: o.license_no, req: 1 }, { n: 'license_date', l: 'تاريخ الترخيص', t: 'date', v: o.license_date, req: 1 }] : []), { n: 'supervisor', l: 'الجهة المشرفة فنياً', v: o.supervisor }, { n: 'national_no', l: 'الرقم الوطني الموحد (700)', v: o?.national_no }, { n: 'official_email', l: 'البريد الرسمي للجمعية', t: 'email', v: o?.official_email }, ...(o.start_date ? [{ n: 'start_date', l: 'بداية خطة المئة يوم', t: 'date', v: o.start_date, req: 1, hint: 'يوم استلام الترخيص' }] : []), { n: 'is_family_fund', l: 'الكيان صندوق عائلي', t: 'check', v: o?.is_family_fund, hint: 'يُستثنى من متطلب منصة نوى' }];
const orgSave = async (v, o) => { const { logofile, ...x } = v, p = { ...o, ...x }; delete p.plan_closed_at; p.color ||= '#0f4c5c'; if (logofile) { const r = await readLogo(logofile); p.logo = r.logo; if (r.color) p.color = r.color; } await store.saveOrg(p); };
V.org = db => { const o = db.org, adm = store.me.is_admin;
  return h`<div class="pad">${head('بيانات الجمعية', 'تظهر في الواجهة وترويسة المحاضر والتقارير.')}
${adm ? h`<form id="org-form" novalidate class="card"><div class="form">${orgFields(o).map(field)}${field({ n: 'color', l: 'لون الواجهة', t: 'color', v: o.color || '#0f4c5c', req: 1 })}${field({ n: 'reserve_target', l: 'هدف احتياطي الطوارئ (بالأشهر)', t: 'number', v: o.reserve_target, req: 1 })}</div><p class="err" role="alert"></p><button class="btn go" style="margin-top:18px">حفظ البيانات</button></form>` : h`<div class="card"><table><tbody>${[['الاسم', o.name], ['رقم الترخيص', o.license_no || (o.start_date ? '' : 'لم يصدر بعد')], ['الجهة المشرفة', o.supervisor], ['الرقم الوطني الموحد', o.national_no], ['بداية الخطة', fDate(o.start_date)]].map(([a, b]) => h`<tr><th>${a}</th><td>${b || 'غير مسجّل'}</td></tr>`)}</tbody></table><p class="mute small">يعدّلها مسؤول النظام.</p></div>`}
${store.device ? h`<section><h2>النسخة الاحتياطية</h2><p style="max-width:70ch">بياناتك محفوظة في هذا المتصفح على هذا الجهاز فقط. مسح بيانات المتصفح أو نقل المجلد قد يفقدها، فنزّل نسخة احتياطية بعد كل عمل مهم.</p><div class="row" style="margin-top:12px"><button class="btn go" data-act="backup">تنزيل نسخة احتياطية</button><button class="btn" data-act="restore">استعادة نسخة</button></div></section>` : ''}
<section><h2>الأعضاء والصلاحيات</h2>${store.device ? h`<p class="mute">هذه النسخة لمستخدم واحد. بدّل صفتك من الشريط العلوي. ليعمل الفريق معاً، اربط Supabase حسب README.md.</p>` : store.search ? h`<p class="mute" style="max-width:70ch">${adm ? 'أنت مالك الصفحة، وتبدّل صفتك من الشريط العلوي. لإشراك زميل: أضفه هنا، ثم شارك معه الصفحة من زر المشاركة بمستوى محرر ليتمكن من رفع الملفات.' : 'يسند الصلاحيات مالك الصفحة.'}</p>${adm ? h`<button class="btn" data-act="member-new" style="margin:10px 0">إضافة عضو</button>` : ''}<ul class="list">${db.profiles.map(p => h`<li><div class="t"><b>${store.names[p.id] || 'عضو'}</b></div>${adm ? h`<select id="ro-${p.id}" data-mem="${p.id}" style="width:auto" aria-label="صلاحية ${store.names[p.id] || 'العضو'}"><option value="">بلا صلاحية</option>${Object.entries(ROLES).map(([k, l]) => h`<option value="${k}" ${p.role === k ? 'selected' : ''}>${l}</option>`)}<option value="remove">إزالة من الفريق</option></select>` : h`<span class="tag">${ROLES[p.role] || 'بلا صلاحية'}</span>`}</li>`)}</ul>` : h`<ul class="list">${db.profiles.map(p => h`<li><div class="t"><b>${p.full_name || p.email}</b><small>${p.email}</small></div>${adm ? h`<label class="chk"><input type="checkbox" id="ad-${p.id}" data-mem="${p.id}" ${p.is_admin ? 'checked' : ''}><span>مسؤول النظام</span></label><select id="ro-${p.id}" data-mem="${p.id}" style="width:auto" aria-label="صلاحية ${p.full_name || p.email}"><option value="">بلا صلاحية</option>${Object.entries(ROLES).map(([k, l]) => h`<option value="${k}" ${p.role === k ? 'selected' : ''}>${l}</option>`)}</select>` : h`<span class="tag">${ROLES[p.role] || 'بلا صلاحية'}</span>`}</li>`)}</ul>`}
<ul class="list">${[['board', 'اعتماد البوابات أو إعادتها، والفتح الاستثنائي، والاطلاع على كل شيء'], ['exec', 'رفع مرفقات الخطوات، والاجتماعات والأنشطة وإغلاقها'], ['governance', 'خزينة التراخيص والسياسات، والمحاضر، وحقيبة الحوكمة'], ['finance', 'التقارير المالية والأنشطة، والخطوات المسموحة لها فقط']].map(([k, t]) => h`<li><div class="t"><b>${ROLES[k]}</b><small>${t}</small></div></li>`)}</ul></section>
<section><h2>إخلاء المسؤولية وملكية البيانات</h2><p style="max-width:70ch">${DISCLAIMER}</p></section></div>`; };
const DISCLAIMER = 'مسار 100 أداة تشغيل مستقلة تستند إلى أدلة القطاع غير الربحي المرجعية. ليست منصة حكومية، ولا تصدر تراخيص رسمية، ولا تغني عن منصة نوى وغيرها من المنصات المعتمدة. جميع البيانات والحسابات والمرفقات ملك للجمعية وباسمها.';

/* ---------- الدخول والإعداد ---------- */
const gate = (o, body) => h`<div class="gate"><div class="side">${o?.logo ? h`<img src="${o.logo}" alt="">` : ''}<h1>${o?.name || 'مسار 100'}</h1><p>${o?.name ? 'منصة التأسيس والحوكمة، مسار 100' : 'من فكرة الجمعية إلى الترخيص، ثم حوكمة مستمرة. خطوة تفتح الخطوة التي تليها.'}</p></div><div class="main">${body}</div></div>`;
const G = {
  setup: () => gate(null, store.me?.is_admin ? h`<form id="setup" novalidate style="display:grid;gap:18px"><h2>ما اسم الجمعية؟</h2>${field({ n: 'name', l: 'اسم الجمعية', req: 1, min: 2, hint: 'يكفي الاسم المقترح، ويمكن تعديله. الشعار وبقية البيانات تضاف لاحقاً.' })}<p class="err" role="alert"></p><div class="row"><button class="btn go">ابدأ</button>${store.device ? h`<button type="button" class="btn" data-act="restore">استعادة نسخة احتياطية</button>` : ''}</div><p class="mute small">بالمتابعة توافق على الآتي: ${DISCLAIMER}</p></form>` : h`<p>ينتظر التطبيق إكمال المسؤول بيانات الجمعية.</p>${outBtn}`),
  login: () => gate(store.brand, h`<form id="login" novalidate style="display:grid;gap:16px"><h2>${ui.signup ? 'حساب جديد' : 'تسجيل الدخول'}</h2>${ui.signup ? field({ n: 'full_name', l: 'الاسم الكامل', req: 1 }) : ''}${field({ n: 'email', l: 'البريد الإلكتروني', t: 'email', req: 1 })}${field({ n: 'password', l: 'كلمة المرور', t: 'password', req: 1, min: 8, hint: ui.signup ? '8 أحرف على الأقل' : '' })}<p class="err" role="alert"></p><div class="row"><button class="btn go">${ui.signup ? 'إنشاء الحساب' : 'دخول'}</button><button type="button" class="btn" data-act="signup">${ui.signup ? 'لدي حساب' : 'حساب جديد'}</button></div>${ui.signup ? '' : h`<button type="button" class="x" style="justify-self:start" data-act="forgot">نسيت كلمة المرور</button>`}</form>`),
  recovery: () => gate(store.brand, h`<form id="recover" novalidate style="display:grid;gap:16px"><h2>كلمة مرور جديدة</h2>${field({ n: 'password', l: 'كلمة المرور الجديدة', t: 'password', req: 1, min: 8 })}<p class="err" role="alert"></p><button class="btn go">حفظ ودخول</button></form>`),
  pending: () => gate(store.brand, h`<h2>حسابك بانتظار التفعيل</h2><p>يسند لك مسؤول الجمعية صلاحيتك، ثم تفتح لك المنصة.</p>${outBtn}`),
};
const outBtn = store.signOut ? h`<div><button class="btn" data-act="out">تسجيل الخروج</button></div>` : '';

/* ---------- العرض ---------- */
let lastRoute;
function render() {
  const app = $('#app');
  if (store.state !== 'ready') { applyBrand(store.brand); app.innerHTML = G[store.state](); wire(); return; }
  const db = store.db, o = db.org; applyBrand(o);
  let route = location.hash.slice(1) || 'home', id; if (/^step-/.test(route)) { id = route.slice(5); route = 'step'; } if (!V[route]) route = 'home';
  const unread = db.notifications.filter(n => !n.read_by.includes(store.me.id)).length, nav = route === 'step' || route === 'pre' ? 'path' : route;
  const y = scrollY, opened = new Set([...document.querySelectorAll('.card[id] details[open]')].map(d => d.closest('.card').id)), key = route + id;
  app.innerHTML = h`<header class="top">${o.logo ? h`<img src="${o.logo}" alt="">` : ''}<div><b>${o.name}</b><small>مسار 100</small></div><span class="push"></span>${store.canSwitch ? h`<label class="as"><span>أعمل بصفة</span><select id="role">${Object.entries(ROLES).map(([k, l]) => h`<option value="${k}" ${store.role === k ? 'selected' : ''}>${l}</option>`)}</select></label>` : ''}<button class="x" data-act="bell" aria-label="التنبيهات، ${unread} غير مقروء">${ic('bell')}${unread ? h`<i>${unread}</i>` : ''}</button>${!store.signOut ? '' : h`<button class="x" data-act="out" aria-label="تسجيل الخروج">${ic('out')}</button>`}</header>
<div class="shell"><nav aria-label="الأقسام">${NAV.map(([k, l]) => h`<a href="#${k}" ${k === nav ? new Raw('aria-current="page"') : ''}>${ic(k)}${l}</a>`)}</nav><main>${V[route](db, id)}</main></div>`;
  if (key === lastRoute) { opened.forEach(i => { const d = document.getElementById(i)?.querySelector('details'); if (d) d.open = true; }); scrollTo(0, y); } else { scrollTo(0, 0); $('nav [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }); }
  lastRoute = key; wire(); drawRoad(); if (ro) { ro.disconnect(); const r = $('#road'); r && ro.observe(r); }
}
let rw; const ro = new ResizeObserver(e => { const w = Math.round(e[0].contentRect.width); if (w !== rw) { rw = w; drawRoad(); } });
function wire() {
  const on = (s, run) => { const f = $(s); if (f) f.onsubmit = e => { e.preventDefault(); submit(f, run); }; };
  on('#setup', async v => { await orgSave(v); location.hash = 'home'; return 'أهلاً بكم. ابدأ بملف التأسيس.'; });
  on('#org-form', async v => { await orgSave(v, store.db.org); return 'حُفظت البيانات وتحدّثت الواجهة.'; });
  on('#login', async v => { if (!ui.signup) return store.signIn(v.email, v.password); const ok = await store.signUp(v.email, v.password, v.full_name); ui.signup = false; return ok ? 'أُنشئ الحساب.' : 'أُنشئ الحساب. أكّد بريدك من الرسالة ثم سجّل الدخول.'; });
  on('#recover', v => store.newPassword(v.password));
}
const find = (t, id) => store.db[t].find(x => x.id === id);
const A = {
  shut: b => b.closest('dialog').close(), print: () => print(), 'paper-save': () => $('#paper').save(),
  docs: b => { ui.docs = b.dataset.id; render(); },
  attach: b => { const { type, id, key, title } = b.dataset; ask({ title, intro: 'أرفق ملفاً، أو اكتب رقماً مرجعياً أو رابطاً إن لم يوجد ملف.', ok: 'إرفاق', fields: [{ n: 'file', l: 'الملف', t: 'file', w: 1, hint: store.fileHint || 'حتى 25 ميجابايت' }, { n: 'ref', l: 'رقم مرجعي أو رابط', w: 1 }], run: async v => { if (!v.file && !v.ref) fail('أرفق ملفاً أو اكتب مرجعاً.'); if (v.file) checkFile(v.file); await store.attach(type, id, { key, title }, v.file, v.ref); return 'أُرفق وصُنّف في حقيبة الحوكمة.'; } }); },
  file: async b => { const a = find('attachments', b.dataset.id); if (!a.file_path) return /^https:\/\//.test(a.ref_text) ? ask({ title: a.title, intro: h`<a href="${a.ref_text}" target="_blank" rel="noopener">${a.ref_text}</a>`, ok: 'تم', run: async () => {} }) : toast(a.ref_text); let f; try { f = await store.blob(a); } catch (e) { return toast(ERR(e)); } f ? saveFile(a.file_name, f) : toast('الملف غير متاح.'); },
  detach: b => { const a = find('attachments', b.dataset.id); ask({ title: 'حذف المرفق', intro: `سيُحذف «${a.file_name || a.ref_text}» نهائياً.`, ok: 'حذف', danger: 1, run: async () => { await store.detach(a); return 'حُذف المرفق.'; } }); },
  submit: b => act(() => store.submitStep(b.dataset.id), 'رُفعت الخطوة لمجلس الإدارة.'),
  approve: b => ask({ title: 'اعتماد الخطوة', intro: 'بعد الاعتماد تُقفل المرفقات وتُفتح الخطوة التالية.', ok: 'اعتماد', fields: [{ n: 'note', l: 'ملاحظة', t: 'area' }], run: async v => { const was = Rules.closed(store.db); await store.decideStep(b.dataset.id, true, v.note); if (!was && Rules.closed(store.db)) { location.hash = 'home'; return 'أُغلقت خطة المئة يوم، وبدأت دورة الحوكمة المستمرة.'; } return 'اعتُمدت الخطوة وفُتحت التالية.'; } }),
  return: b => ask({ title: 'إعادة للاستكمال', ok: 'إعادة', fields: [{ n: 'note', l: 'ما المطلوب استكماله؟', t: 'area', req: 1 }], run: async v => { await store.decideStep(b.dataset.id, false, v.note); return 'أُعيدت الخطوة.'; } }),
  early: b => ask({ title: 'فتح استثنائي', intro: 'يسمح ببدء العمل ورفع المرفقات قبل اعتماد السابقة، ويُسجّل السبب. يبقى الاعتماد بالتسلسل.', ok: 'فتح', fields: [{ n: 'reason', l: 'السبب', t: 'area', req: 1 }], run: async v => { await store.openEarly(b.dataset.id, v.reason); return 'فُتحت الخطوة استثنائياً.'; } }),
  tpl: b => { const t = TEMPLATES[b.dataset.id]; paper(t.title, t.body(store.db.org), 'مسودة استرشادية من إعداد مسار 100، وليست نموذجاً رسمياً. راجعها قبل الاعتماد.'); },
  'doc-new': () => docForm(), 'doc-renew': b => docForm(find('documents', b.dataset.id)),
  'meeting-new': () => meetingForm(), 'meeting-edit': b => meetingForm(find('meetings', b.dataset.id)), 'activity-new': () => activityForm(), 'activity-edit': b => activityForm(find('activities', b.dataset.id)),
  'meeting-held': b => act(() => store.put('meetings', { id: b.dataset.id, status: 'held' }), 'فُتحت خانات المرفقات الإلزامية.'), 'activity-held': b => act(() => store.put('activities', { id: b.dataset.id, status: 'done' }), 'فُتحت خانات المرفقات الإلزامية.'),
  'meeting-close': b => act(() => store.put('meetings', { id: b.dataset.id, status: 'closed' }), 'أُغلق الاجتماع وأُرشفت مرفقاته.'), 'activity-close': b => act(() => store.put('activities', { id: b.dataset.id, status: 'closed' }), 'أُغلق النشاط وأُرشفت مرفقاته.'),
  'meeting-del': b => delAsk('meetings', b.dataset.id), 'activity-del': b => delAsk('activities', b.dataset.id),
  minutes: b => { const m = find('meetings', b.dataset.id); paper(`محضر ${m.title}`, minutesPaper(m)); },
  'fin-new': () => finForm(), 'fin-edit': b => finForm(find('finance', b.dataset.id)),
  'bag-report': () => { const it = Rules.bag(store.db); paper('تقرير جاهزية الحوكمة', h`<h1>تقرير جاهزية الحوكمة: ${Rules.readiness(it)}%</h1>${bagTable(it)}`, 'النسبة مقياس داخلي لاكتمال المرفقات في مسار 100، وليست درجة التقييم الرسمية.'); }, 'bag-zip': () => zipBag().catch(e => toast(ERR(e))),
  bell: () => { const l = [...store.db.notifications].sort((a, b) => a.at < b.at ? 1 : -1).slice(0, 30), d = $('#dlg'); d.innerHTML = h`<div class="in"><div class="row"><h2 id="dlg-t">التنبيهات</h2><button class="x push" data-act="shut" aria-label="إغلاق">${ic('x')}</button></div>${l.length ? h`<ul class="list">${l.map(n => h`<li><span class="dot ${n.level}"></span><div class="t"><b>${n.title}</b><small>${n.sub}</small></div><a class="btn sm" href="#${n.go}" data-act="shut">افتح</a></li>`)}</ul>` : empty('لا تنبيهات.', 'ستظهر هنا مواعيد التجديد والاجتماعات.')}</div>`; d.showModal(); act(() => store.markRead()); },
  backup: async () => { try { toast('جارٍ تجهيز النسخة…'); await saveFile(`نسخة مسار 100 ${today()}.json`, await store.backup()); toast('نُزّلت النسخة الاحتياطية.'); } catch (e) { toast(ERR(e)); } },
  restore: () => ask({ title: 'استعادة نسخة احتياطية', intro: 'تحل النسخة محل كل البيانات الموجودة الآن على هذا الجهاز.', ok: 'استعادة', danger: 1, fields: [{ n: 'file', l: 'ملف النسخة', t: 'file', w: 1, req: 1, accept: '.json' }], run: async v => { await store.restore(v.file); return 'استُعيدت البيانات.'; } }),
  applied: () => { const o = store.db.org; ask({ title: 'تقديم طلب التأسيس', fields: [{ n: 'applied_at', l: 'تاريخ اكتمال الطلب', t: 'date', v: o.applied_at || today(), req: 1, w: 1, hint: 'تاريخ قيد الطلب مكتملاً لدى المركز، ومنه تُحسب مدة الستين يوماً' }], run: async v => { if (v.applied_at > today()) fail('التاريخ لم يحن بعد.'); await orgSave(v, o); return 'سُجّل التقديم.'; } }); },
  licensed: () => { const o = store.db.org; if (!can('vault')) return toast('سجّل الترخيص بصفة المدير التنفيذي أو مسؤول الحوكمة.');
    ask({ title: 'تسجيل الترخيص', intro: 'يُفتح مسار المئة يوم، ويُقفل ملف التأسيس، ويُحفظ الترخيص في الخزينة.', ok: 'ابدأ المئة يوم', fields: [{ n: 'license_no', l: 'رقم الترخيص', req: 1 }, { n: 'supervisor', l: 'الجهة المشرفة فنياً', v: o.supervisor, req: 1 }, { n: 'license_date', l: 'تاريخ إصدار الترخيص', t: 'date', v: today(), req: 1 }, { n: 'due_date', l: 'تاريخ انتهاء الترخيص', t: 'date', v: addMonths(today(), 12 * LICENSE_YEARS), req: 1, hint: 'مدة الترخيص خمس سنوات. طابقه مع المكتوب في الترخيص' }, { n: 'start_date', l: 'يوم استلام الترخيص', t: 'date', v: today(), req: 1, hint: 'اليوم الأول في الخطة' }, { n: 'file', l: 'نسخة الترخيص', t: 'file', hint: store.fileHint }],
      run: async v => { const { file, due_date, ...p } = v; if (p.license_date > today() || p.start_date > today()) fail('التاريخ لم يحن بعد.'); if (p.start_date < p.license_date) fail('يوم الاستلام قبل تاريخ الإصدار.'); if (due_date <= p.license_date) fail('تاريخ الانتهاء قبل تاريخ الإصدار.'); if (file) checkFile(file);
        await orgSave(p, o); location.hash = 'home';
        try {
          const id = await store.put('documents', { type: 'license', title: 'ترخيص الجمعية', ref_no: p.license_no, issuer: 'المركز الوطني لتنمية القطاع غير الربحي', issue_date: p.license_date, due_date, due_kind: 'expiry', criterion: 'compliance', meeting_id: null });
          if (file) { await store.attach('document', id, { key: 'file', title: 'ترخيص الجمعية' }, file); if (store.canAttach('step', 's11')) await store.attach('step', 's11', STEPS[0].reqs[0], file); }
        } catch (e) { return `بدأت الخطة، لكن لم يكتمل حفظ الترخيص في الخزينة. أضفه منها. (${ERR(e)})`; }
        return 'مبارك الترخيص. بدأ اليوم الأول.'; } });
    $('#f-license_date').onchange = e => { if (e.target.value) $('#f-due_date').value = addMonths(e.target.value, 12 * LICENSE_YEARS); }; },
  'member-new': () => {
    ask({ title: 'إضافة عضو', intro: 'ابحث باسم زميل في مساحة Claude نفسها.', ok: 'إضافة', fields: [{ n: 'q', l: 'الاسم', w: 1, req: 1 }, { n: 'pick', l: 'النتيجة', t: 'select', opts: [['', 'اكتب الاسم أولاً']], req: 1 }, { n: 'role', l: 'الصلاحية', t: 'select', opts: Object.entries(ROLES), req: 1 }], run: async v => { await store.setMember(v.pick, v.role); return 'أُضيف العضو. شارك معه الصفحة ليدخل.'; } });
    $('#f-q').oninput = async e => { const l = await store.search(e.target.value.trim()), s = $('#f-pick'); if (s) s.innerHTML = l.length ? h`${l.filter(p => !p.isMe).map(p => h`<option value="${p.id}">${p.name}</option>`)}` : h`<option value="">لا نتائج</option>`; };
  },
  signup: () => { ui.signup = !ui.signup; render(); }, out: () => act(() => store.signOut()),
  forgot: () => ask({ title: 'استعادة كلمة المرور', ok: 'إرسال الرابط', fields: [{ n: 'email', l: 'البريد الإلكتروني', t: 'email', req: 1, w: 1 }], run: async v => { await store.resetPassword(v.email); return 'إن كان البريد مسجّلاً فستصله رسالة الاستعادة.'; } }),
};
const delAsk = (t, id) => ask({ title: 'حذف', intro: `سيُحذف «${find(t, id).title}» مع مرفقاته نهائياً.`, ok: 'حذف', danger: 1, run: async () => { await store.del(t, id); return 'تم الحذف.'; } });
document.addEventListener('click', e => { const b = e.target.closest('[data-act]'); if (b && !b.disabled) A[b.dataset.act](b); });
document.addEventListener('change', e => {
  const t = e.target; if (t.id === 'role') { store.setRole(t.value); render(); }
  if (t.dataset.mem) { const id = t.dataset.mem; act(() => store.setMember(id, document.getElementById('ro-' + id).value, document.getElementById('ad-' + id)?.checked), 'حُدّثت الصلاحية.'); }
});
document.addEventListener('input', e => { if (e.target.id === 'log-q') { ui.log = e.target.value; const p = e.target.selectionStart; render(); const i = $('#log-q'); i.focus(); i.setSelectionRange(p, p); } });
addEventListener('hashchange', render);
let typed = false; /* لا يُعاد الرسم فوق نموذج قيد التعبئة عند وصول تغيير من جهاز آخر */
document.addEventListener('input', e => { if (e.target.closest('#setup,#org-form')) typed = true; });
store.onchange = live => { if (!live || !(typed && $('#setup,#org-form')) && document.activeElement?.id !== 'log-q') { typed = false; render(); } };
const hot = window.claude?.hot;
hot?.snapshot(() => { const f = $('#setup,#org-form'); return { f: f && typed ? Object.fromEntries([...f.elements].filter(e => e.id && e.type !== 'file').map(e => [e.id, e.type === 'checkbox' ? e.checked : e.value])) : null }; });
const restore = d => { if (d?.f) for (const [k, v] of Object.entries(d.f)) { const e = document.getElementById(k); if (e) { typeof v === 'boolean' ? e.checked = v : e.value = v; typed = true; } } };
store.init().then(() => { render(); hot?.ready ? hot.ready(restore) : restore(hot?.data); }).catch(e => { $('#app').innerHTML = h`<p class="boot">${ERR(e)}</p>`; });
