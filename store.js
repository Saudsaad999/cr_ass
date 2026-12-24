/* طبقة البيانات: واجهة واحدة بثلاثة تنفيذات: Supabase لنسخة الجمعية المستقلة، وتخزين صفحة Claude، والتخزين على الجهاز */
const EMPTY = () => ({ org: null, profiles: [], steps: [], attachments: [], documents: [], meetings: [], activities: [], finance: [], audit: [], notifications: [] });
const fail = m => { throw new Error(m); };
const uid = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx'.replace(/x/g, () => (Math.random() * 16 | 0).toString(16));
const MAX_FILE = 25 * 1024 * 1024;
const extOf = n => (/\.([a-z0-9]{1,8})$/i.exec(n) || [, 'bin'])[1].toLowerCase();

/* ---------- القواعد المشتركة: تعدّل this.db ثم يتولى الصنف الوارث الحفظ ---------- */
class CoreStore {
  constructor() { this.db = EMPTY(); this.role = null; }
  log(action, entity, label, detail) { this.db.audit.unshift({ id: uid(), at: new Date().toISOString(), actor: this.me.id, actor_role: this.role, action, entity, label, detail: detail || null }); }
  need(ok, m = 'ليست لديك صلاحية لهذا الإجراء.') { if (!ok) fail(m); }

  async saveOrg(o) {
    this.need(this.me.is_admin || !this.db.org, 'تعديل بيانات الجمعية لمسؤول النظام فقط.');
    if (!o.start_date && this.db.steps.some(s => s.status !== 'open')) fail('بدأت الخطة، فلا يمكن حذف تاريخ بدايتها.');
    this.db.org = { ...(this.db.org || { plan_closed_at: null }), ...o, reserve_target: +o.reserve_target || 3 };
    for (const k in this.db.org) if (this.db.org[k] === '') this.db.org[k] = null;
    this.log('حفظ', 'بيانات الجمعية', o.name); this.remind();
  }
  canAttach(type, id) {
    const db = this.db, r = this.role;
    if (type === 'pre') return !Rules.licensed(db) && ['exec', 'governance'].includes(r);
    if (type === 'step') return STEPS.find(s => s.id === id).by.includes(r) && ['open', 'early', 'returned'].includes(Rules.status(db, id)) && (Rules.prevDone(db, id) || !!Rules.row(db, id).early_reason);
    if (type === 'meeting') return CAN.meetings.includes(r) && db.meetings.some(m => m.id === id && m.status !== 'closed');
    if (type === 'activity') return CAN.activities.includes(r) && db.activities.some(a => a.id === id && a.status !== 'closed' && !Rules.activityBlock(db, a.license_group, a.date, false));
    if (type === 'document') return CAN.vault.includes(r) && db.documents.some(d => d.id === id && d.status === 'current');
    return CAN.finance.includes(r);
  }
  async attach(type, id, req, file, ref, path) {
    this.need(this.canAttach(type, id), 'هذا العنصر مقفول أو خارج صلاحيتك.');
    const a = { id: uid(), owner_type: type, owner_id: id, req_key: req.key, title: req.title, file_name: file?.name || null, file_size: file?.size || null, file_path: path || null, ref_text: ref || null, created_by: this.me.id, created_role: this.role, created_at: new Date().toISOString() };
    this.db.attachments.push(a); this.log('إضافة', 'مرفق', req.title, a.file_name || ref);
  }
  async detach(a) {
    this.need(this.canAttach(a.owner_type, a.owner_id), 'هذا العنصر مقفول أو خارج صلاحيتك.');
    this.db.attachments = this.db.attachments.filter(x => x.id !== a.id);
    this.log('حذف', 'مرفق', a.title, a.file_name);
  }
  upd(id, p) { let r = this.db.steps.find(x => x.id === id); if (!r) this.db.steps.push(r = { id, status: 'open' }); Object.assign(r, p); }
  async submitStep(id) {
    const s = STEPS.find(x => x.id === id);
    this.need(this.canAttach('step', id), 'الخطوة ليست مفتوحة لك.');
    if (Rules.missing(this.db, 'step', id, Rules.stepReqs(this.db, s)).length) fail('أكمل المرفقات المطلوبة أولاً.');
    this.upd(id, { status: 'submitted', submitted_at: new Date().toISOString() }); this.log('رفع للاعتماد', 'خطوة', s.title);
  }
  async decideStep(id, ok, note) {
    const s = STEPS.find(x => x.id === id);
    this.need(this.role === 'board', 'اعتماد البوابات لمجلس الإدارة فقط.');
    if (Rules.row(this.db, id).status !== 'submitted') fail('الخطوة لم تُرفع للاعتماد.');
    if (ok && !Rules.prevDone(this.db, id)) fail('اعتمد الخطوة السابقة أولاً.');
    if (!ok && !note) fail('اكتب سبب الإعادة.');
    this.upd(id, ok ? { status: 'approved', approved_at: new Date().toISOString(), note: note || null } : { status: 'returned', note });
    if (ok && Rules.closed(this.db)) this.db.org.plan_closed_at = new Date().toISOString();
    this.log(ok ? 'اعتماد' : 'إعادة', 'خطوة', s.title, note); this.remind();
  }
  async openEarly(id, reason) {
    this.need(this.role === 'board', 'الفتح الاستثنائي لمجلس الإدارة فقط.');
    if (!Rules.licensed(this.db)) fail('سجّل الترخيص أولاً.');
    if (!reason) fail('اكتب سبب الفتح الاستثنائي.');
    this.upd(id, { early_reason: reason }); this.log('فتح استثنائي', 'خطوة', STEPS.find(x => x.id === id).title, reason);
  }
  async put(table, row) {
    const db = this.db, names = { meetings: 'اجتماع', activities: 'نشاط', documents: 'وثيقة', finance: 'تقرير مالي' };
    this.need(CAN[table === 'documents' ? 'vault' : table].includes(this.role));
    const old = row.id && db[table].find(x => x.id === row.id), next = { ...old, ...row };
    if (table === 'finance' && db.finance.some(f => f.quarter === next.quarter && f.id !== next.id)) fail('يوجد تقرير لهذا الربع. افتحه للتعديل.');
    if (table === 'meetings' || table === 'activities') {
      const type = table === 'meetings' ? 'meeting' : 'activity';
      if (old?.status === 'closed') fail('العنصر مغلق.');
      if (next.status !== 'planned' && next.date > today()) fail('التاريخ لم يحن بعد.');
      if (type === 'activity') {
        const b = Rules.activityBlock(db, next.license_group, next.date, !old || next.status === 'planned'); if (b) fail(b);
        if (next.status === 'closed') this.need(CAN.closeActivity.includes(this.role), 'إغلاق النشاط للمدير التنفيذي.');
      }
      if (next.status === 'closed' && Rules.missing(db, type, next.id, SLOTS[type]).length) fail('أكمل المرفقات الخمسة قبل الإغلاق.');
    }
    const act = !old ? 'إضافة' : old.status !== next.status ? { closed: 'إغلاق', held: 'تسجيل انعقاد', done: 'تسجيل تنفيذ' }[next.status] || 'تعديل' : 'تعديل';
    if (old) Object.assign(old, row);
    else { next.id = uid(); if (table === 'documents') Object.assign(next, { group_id: uid(), version: 1, status: 'current' }); db[table].push(next); }
    this.log(act, names[table], next.title || next.quarter); this.remind();
    return next.id;
  }
  async renew(oldId, p) {
    this.need(CAN.vault.includes(this.role));
    const o = this.db.documents.find(d => d.id === oldId); if (o.status !== 'current') fail('هذه النسخة مؤرشفة.');
    o.status = 'archived'; const id = uid();
    this.db.documents.push({ ...o, ...p, id, version: o.version + 1, status: 'current', type: o.type });
    this.log('أرشفة نسخة', 'وثيقة', o.title); this.log('إضافة', 'وثيقة', p.title); this.remind(); return id;
  }
  async del(table, id) {
    this.need(CAN[table].includes(this.role));
    const r = this.db[table].find(x => x.id === id); if (r.status !== 'planned') fail('لا يُحذف عنصر منفّذ.');
    this.db[table] = this.db[table].filter(x => x.id !== id);
    this.db.attachments = this.db.attachments.filter(a => a.owner_id !== id);
    this.log('حذف', table === 'meetings' ? 'اجتماع' : 'نشاط', r.title);
  }
  remind() {
    const db = this.db, add = n => db.notifications.some(x => x.id === n.id) || db.notifications.push({ ...n, at: new Date().toISOString(), read_by: [] });
    for (const d of Rules.currentDocs(db)) {
      const l = Rules.docLevel(d); if (l === 'none' || l === 'ok') continue;
      const rev = d.due_kind === 'review';
      add({ id: `doc:${d.id}:${d.due_date}:${l}`, level: l === 'expired' ? 'red' : l, title: `${l === 'expired' ? (rev ? 'فات موعد مراجعة' : 'انتهى') : (rev ? 'اقترب موعد مراجعة' : 'اقترب انتهاء')} «${d.title}»`, sub: `التاريخ: ${d.due_date}`, go: 'vault' });
    }
    if (Rules.closed(db)) for (const c of Rules.cadence(db)) {
      const n = daysTo(c.due);
      if (n <= 30 && !(c.planned >= today())) add({ id: `due:${c.key}:${c.due}:${n < 0}`, level: n < 0 ? 'red' : 'yellow', title: `موعد ${c.title}`, sub: `يستحق في ${c.due}`, go: c.key === 'finance' ? 'finance' : 'meetings' });
    }
  }
}

/* ---------- Supabase ---------- */
class SupaStore {
  constructor() { this.state = 'login'; }
  async init() {
    let role = ''; try { role = JSON.parse(atob(CONFIG.SUPABASE_ANON_KEY.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role; } catch { /* مفتاح بالصيغة الجديدة */ }
    if (/^\s*sb_secret_/.test(CONFIG.SUPABASE_ANON_KEY) || role === 'service_role') fail('المفتاح في js/config.js سرّي. استبدله بمفتاح Publishable أو anon، وألغِ المفتاح السري من Supabase.');
    await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'; s.onload = ok; s.onerror = () => no(new Error('تعذّر تحميل مكتبة Supabase. تحقق من الاتصال.')); document.head.append(s); });
    this.sb = supabase.createClient(new URL(CONFIG.SUPABASE_URL.trim()).origin, CONFIG.SUPABASE_ANON_KEY.trim());
    const b = await this.sb.rpc('public_brand');
    if (b.error) fail(/find the function|PGRST202/.test(b.error.message + b.error.code) ? 'القاعدة غير مجهزة. نفّذ ملف supabase/schema.sql في SQL Editor ثم حدّث الصفحة.' : /api key|jwt/i.test(b.error.message) ? 'المفتاح في js/config.js غير صحيح. انسخه من جديد من Supabase.' : 'تعذّر الاتصال بقاعدة الجمعية. تحقق من الاتصال ومن الرابط في js/config.js.');
    this.brand = b.data;
    this.sb.auth.onAuthStateChange(e => { if (e === 'PASSWORD_RECOVERY') { this.recovery = true; this.state = 'recovery'; this.onchange?.(); } });
    await this.refresh();
  }
  ok({ data, error }) {
    if (!error) return data;
    const m = error.message || '';
    if (/row-level security/.test(m)) fail('هذا العنصر مقفول أو خارج صلاحيتك.');
    if (/finance_quarter_key/.test(m)) fail('يوجد تقرير لهذا الربع. افتحه للتعديل.');
    if (/Invalid login/.test(m)) fail('البريد أو كلمة المرور غير صحيحة.');
    if (/not confirmed/.test(m)) fail('أكّد بريدك من الرسالة المرسلة إليك أولاً.');
    if (/already registered/.test(m)) fail('هذا البريد مسجّل. سجّل الدخول.');
    fail(m);
  }
  async refresh() {
    const { data: { session } } = await this.sb.auth.getSession();
    if (!session) { this.state = 'login'; return; }
    if (this.recovery) { this.state = 'recovery'; return; }
    const q = t => this.sb.from(t).select('*');
    this.me = this.ok(await q('profiles').eq('id', session.user.id).single());
    if (!this.me.role) { this.state = 'pending'; return; }
    const org = this.ok(await q('org').maybeSingle());
    if (org && !this.reminded) { this.ok(await this.sb.rpc('run_reminders')); this.reminded = true; }
    const T = ['profiles', 'steps', 'attachments', 'documents', 'meetings', 'activities', 'finance'];
    const rs = await Promise.all([...T.map(t => this.all(t)), q('audit').order('id', { ascending: false }).limit(500), q('notifications').order('at', { ascending: false }).limit(100)]);
    this.db = { org }; T.forEach((t, i) => this.db[t] = rs[i]);
    this.db.audit = this.ok(rs[T.length]); this.db.notifications = this.ok(rs[T.length + 1]);
    this.role = this.me.role; this.state = org ? 'ready' : 'setup';
  }
  async all(t) { /* Supabase يعيد 1000 صف كحد أقصى لكل طلب */
    const out = [];
    for (let i = 0; ; i += 1000) { const d = this.ok(await this.sb.from(t).select('*').order('id').range(i, i + 999)); out.push(...d); if (d.length < 1000) return out; }
  }
  async signIn(email, password) { this.ok(await this.sb.auth.signInWithPassword({ email, password })); await this.refresh(); }
  async signUp(email, password, full_name) { const d = this.ok(await this.sb.auth.signUp({ email, password, options: { data: { full_name } } })); await this.refresh(); return !!d.session; }
  async resetPassword(email) { this.ok(await this.sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname })); }
  async newPassword(password) { this.ok(await this.sb.auth.updateUser({ password })); this.recovery = false; await this.refresh(); }
  async signOut() { await this.sb.auth.signOut(); this.reminded = false; this.state = 'login'; }
  async rpc(f, a) { const d = this.ok(await this.sb.rpc(f, a)); await this.refresh(); return d; }
  saveOrg(p) { return this.rpc('save_org', { p }); }
  submitStep(p_id) { return this.rpc('submit_step', { p_id }); }
  decideStep(p_id, p_ok, p_note) { return this.rpc('decide_step', { p_id, p_ok, p_note }); }
  openEarly(p_id, p_reason) { return this.rpc('open_early', { p_id, p_reason }); }
  renew(p_old, p) { return this.rpc('renew_document', { p_old, p }); }
  setMember(p_id, p_role, p_admin) { return this.rpc('set_member', { p_id, p_role, p_admin }); }
  markRead() { return this.rpc('mark_read'); }
  canAttach(type, id) { return CoreStore.prototype.canAttach.call(this, type, id); }
  async attach(owner_type, owner_id, req, file, ref) {
    let file_path = null;
    if (file) { file_path = `${owner_type}/${owner_id}/${uid()}.${extOf(file.name)}`; this.ok(await this.sb.storage.from('attachments').upload(file_path, file)); }
    const r = await this.sb.from('attachments').insert({ owner_type, owner_id, req_key: req.key, title: req.title, file_name: file?.name || null, file_size: file?.size || null, file_path, ref_text: ref || null });
    if (r.error && file_path) await this.sb.storage.from('attachments').remove([file_path]);
    this.ok(r); await this.refresh();
  }
  async detach(a) {
    const d = this.ok(await this.sb.from('attachments').delete().eq('id', a.id).select());
    if (!d.length) fail('هذا العنصر مقفول أو خارج صلاحيتك.');
    if (a.file_path) await this.sb.storage.from('attachments').remove([a.file_path]);
    await this.refresh();
  }
  async blob(a) { return a.file_path ? this.ok(await this.sb.storage.from('attachments').download(a.file_path)) : null; }
  async put(table, row) {
    const c = { ...row }; for (const k in c) if (c[k] === '') c[k] = null;
    const { id, ...v } = c, t = this.sb.from(table);
    const d = this.ok(await (id ? t.update(v).eq('id', id).select() : t.insert(v).select()));
    if (!d.length) fail('هذا العنصر مقفول أو خارج صلاحيتك.');
    await this.refresh(); return d[0].id;
  }
  async del(table, id) {
    const paths = this.db.attachments.filter(a => a.owner_id === id && a.file_path).map(a => a.file_path);
    this.ok(await this.sb.from(table).delete().eq('id', id));
    if (paths.length) await this.sb.storage.from('attachments').remove(paths);
    await this.refresh();
  }
}

/* ---------- تخزين صفحة Claude ---------- */
const COLS = ['org', 'members', 'steps', 'attachments', 'documents', 'meetings', 'activities', 'finance', 'audit'];
const DOC_EXT = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', csv: 'text/csv', txt: 'text/plain' };
class CloudStore extends CoreStore {
  constructor() { super(); this.seen = Object.fromEntries(COLS.map(c => [c, new Map()])); this.names = {}; this.queue = {}; this.accept = Object.keys(DOC_EXT).map(x => '.' + x).join(); this.fileHint = 'PDF أو صورة أو CSV، حتى 25 ميجابايت. احفظ ملفات Word وExcel بصيغة PDF أولاً.'; }
  async init() {
    const [d, u, a] = await Promise.all(['db', 'user', 'assets'].map(n => window.claude.use(n)));
    if (!d) fail('لا يمكن الوصول إلى البيانات. سجّل الدخول إلى Claude ثم افتح الصفحة من جديد.');
    this.d = d; this.u = u; this.a = a;
    this.uid = await u?.id() || null; this.owner = await u?.isOwner() || false;
    const slow = setTimeout(() => { const b = $('.boot'); if (b) b.textContent = 'الاتصال بالبيانات أبطأ من المعتاد. ننتظر الرد…'; }, 10000);
    try {
      await Promise.all(COLS.map(c => new Promise((ok, no) => {
        const col = d.collection(c), q = c === 'audit' ? col.orderBy('at', 'desc').limit(500) : col;
        q.onSnapshot(s => { if (s.metadata.fromCache && !this.ready) return; if (this.writing) this.queue[c] = s; else this.take(c, s); ok(); if (this.ready) this.changed(); },
          e => { no(new Error('تعذّر الاتصال بالبيانات. أغلق الصفحة وافتحها من جديد.')); if (this.ready) toast('انقطع الاتصال بالبيانات. أعد فتح الصفحة قبل المتابعة.'); });
      })));
    } finally { clearTimeout(slow); }
    this.rebuild(); await this.resolve(); this.ready = true;
  }
  take(c, s) { this.seen[c] = new Map(s.docs.map(x => [x.id, JSON.stringify(x.data())])); if (this.ready) this.rebuild(); }
  changed() { this.resolve().then(() => this.onchange?.(true)); }
  /* من آخر حالة مؤكدة إلى this.db */
  rebuild() {
    const rows = c => [...this.seen[c]].map(([id, j]) => ({ ...JSON.parse(j), id })), db = EMPTY();
    for (const c of COLS) if (c !== 'org' && c !== 'members') db[c] = rows(c);
    db.audit.sort((a, b) => a.at < b.at ? 1 : -1); db.attachments.sort((a, b) => a.created_at < b.created_at ? -1 : 1);
    db.profiles = rows('members'); db.org = rows('org').find(o => o.id === 'main') || null; this.db = db;
    if (this.owner) { let r; try { r = localStorage.getItem('masar100-as'); } catch { /* */ } this.role = this.role || (r in ROLES ? r : 'exec'); }
    else this.role = db.profiles.find(m => m.id === this.uid)?.role || null;
    if (!db.org) return;
    if (Rules.closed(db)) db.org.plan_closed_at = db.steps.map(s => s.approved_at).sort().at(-1);
    this.remind();
  }
  remind() { super.remind(); let k = []; try { k = JSON.parse(localStorage.getItem('masar100-read') || '[]'); } catch { /* */ } for (const n of this.db.notifications) if (k.includes(n.id) || this.readNow?.has(n.id)) n.read_by = [this.me.id]; }
  get state() { return !this.db.org ? 'setup' : this.role ? 'ready' : 'pending'; }
  get me() { return { id: this.uid, role: this.role, is_admin: this.owner }; }
  get canSwitch() { return this.owner; }
  setRole(r) { this.role = r; try { localStorage.setItem('masar100-as', r); } catch { /* */ } }
  async resolve() {
    const ids = [...new Set([this.uid, ...this.db.profiles.map(p => p.id), ...this.db.audit.map(a => a.actor), ...this.db.attachments.map(a => a.created_by)].filter(Boolean))];
    if (this.u && ids.length) { const p = await this.u.profiles(ids); for (const i of ids) this.names[i] = p[i]?.name || ''; }
  }
  who(id, role) { return [this.names[id], ROLES[role]].filter(Boolean).join('، ') || 'عضو'; }
  /* يكتب الفروق فقط، والسجل آخرها */
  async flush() {
    const strip = (c, r) => { const { id, ...v } = r; if (c === 'org') delete v.plan_closed_at; return JSON.stringify(v); }, jobs = [];
    for (const c of COLS) {
      const now = new Map((c === 'org' ? this.db.org ? [{ ...this.db.org, id: 'main' }] : [] : c === 'members' ? this.db.profiles : this.db[c]).map(r => [r.id, strip(c, r)]));
      for (const [id, j] of now) if (!same(this.seen[c].get(id), j)) jobs.push([c, id, j]);
      if (c !== 'audit' && c !== 'org') for (const id of this.seen[c].keys()) if (!now.has(id)) jobs.push([c, id, null]);
    }
    for (const [c, id, j] of jobs) {
      const ref = this.d.doc(`${c}/${id}`), go = () => j ? ref.set(JSON.parse(j)) : ref.delete();
      try { await go(); } catch (e) { if (e.code !== 'unavailable') throw e; await new Promise(r => setTimeout(r, 600 + Math.random() * 600)); await go(); }
      j ? this.seen[c].set(id, j) : this.seen[c].delete(id);
    }
  }
  async run(fn) {
    if (this.writing) fail('انتظر حتى يكتمل الحفظ السابق.');
    this.writing = true;
    try { const r = await fn(); await this.flush(); return r; }
    catch (e) { fail({ quota_exceeded: 'امتلأت مساحة التخزين. لم يُحفظ التغيير.', invalid_argument: 'لا تملك صلاحية الحفظ هنا. اطلب من مالك الصفحة رفع مستوى وصولك.', unavailable: 'تعذّر الاتصال، ولم يكتمل الحفظ. أعد المحاولة.', revoked: 'انقطع الوصول إلى البيانات. أعد فتح الصفحة.', resource_exhausted: 'طلبات كثيرة. انتظر قليلاً ثم أعد المحاولة.' }[e?.code] || e?.message || 'تعذّر الحفظ.'); }
    finally { this.writing = false; const q = this.queue; this.queue = {}; for (const c in q) this.take(c, q[c]); this.rebuild(); await this.resolve(); }
  }
  async attach(type, id, req, file, ref) {
    let up = null;
    if (file) {
      this.need(this.canAttach(type, id), 'هذا العنصر مقفول أو خارج صلاحيتك.');
      if (!this.a) fail('رفع الملفات لمن مستواه «محرر» في مشاركة الصفحة. اكتب رقماً مرجعياً، أو اطلب رفع مستواك.');
      const mime = DOC_EXT[extOf(file.name)]; if (!mime) fail('هذا النوع غير مدعوم. احفظ الملف بصيغة PDF ثم أرفقه.');
      try { up = await this.a.upload(file, { type: mime }); } catch (e) { fail({ too_large: 'الملف أكبر من المسموح.', unsupported_type: e.message, quota_or_state: 'امتلأت مساحة الملفات.', invalid_request: 'الملف فارغ أو ترميزه غير مدعوم.' }[e.code] || 'تعذّر رفع الملف. أعد المحاولة.'); }
    }
    try { await this.run(() => super.attach(type, id, req, file, ref, up?.id)); } catch (e) { if (up) this.a.delete(up.id).catch(() => {}); throw e; }
  }
  async drop(paths) { for (const p of paths) if (p) await this.a?.delete(p).catch(() => {}); }
  async detach(a) { await this.run(() => super.detach(a)); await this.drop([a.file_path]); }
  async del(t, id) { const p = this.db.attachments.filter(a => a.owner_id === id).map(a => a.file_path); await this.run(() => super.del(t, id)); await this.drop(p); }
  async blob(a) { if (!a.file_path) return null; const r = await fetch('/_blob/' + encodeURIComponent(a.file_path)); if (!r.ok) fail('الملف غير متاح الآن.'); return r.blob(); }
  async setMember(id, role) {
    this.need(this.owner, 'إدارة الصلاحيات لمالك الصفحة فقط.');
    return this.run(async () => { const m = this.db.profiles.find(p => p.id === id); if (role === 'remove') this.db.profiles = this.db.profiles.filter(p => p.id !== id); else if (m) m.role = role || null; else this.db.profiles.push({ id, role: role || null }); this.log('تغيير صلاحية', 'عضو', role === 'remove' ? 'إزالة من الفريق' : ROLES[role] || 'بلا صلاحية'); });
  }
  search(q) { return this.u ? this.u.search(q) : []; }
  async markRead() { this.readNow = new Set(this.db.notifications.map(n => n.id)); try { localStorage.setItem('masar100-read', JSON.stringify([...this.readNow])); } catch { /* */ } this.remind(); }
}
const canon = v => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, canon(v[k])])) : Array.isArray(v) ? v.map(canon) : v;
const same = (a, b) => a === b || (!!a && !!b && JSON.stringify(canon(JSON.parse(a))) === JSON.stringify(canon(JSON.parse(b))));
for (const m of ['saveOrg', 'submitStep', 'decideStep', 'openEarly', 'put', 'renew']) CloudStore.prototype[m] = function (...a) { return this.run(() => CoreStore.prototype[m].apply(this, a)); };

/* ---------- على هذا الجهاز: يعمل بفتح index.html مباشرة، بلا خادم ---------- */
const reqP = q => new Promise((ok, no) => { q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
class DeviceStore extends CoreStore {
  constructor() { super(); this.device = true; }
  async init() {
    try {
      const q = indexedDB.open('masar100-app', 1);
      q.onupgradeneeded = () => { q.result.createObjectStore('kv'); q.result.createObjectStore('files'); };
      this.idb = await reqP(q);
    } catch { fail('المتصفح يمنع حفظ البيانات. افتح الملف في نافذة عادية من Chrome أو Edge، لا في وضع التصفح الخفي.'); }
    try { this.role = localStorage.getItem('masar100-as'); } catch { /* */ }
    if (!(this.role in ROLES)) this.role = 'exec';
    await this.pull(); navigator.storage?.persist?.().catch(() => {});
  }
  async pull() { this.db = await reqP(this.idb.transaction('kv').objectStore('kv').get('db')) || EMPTY(); if (this.db.org) this.remind(); }
  get state() { return this.db.org ? 'ready' : 'setup'; }
  get me() { return { id: 'device', role: this.role, is_admin: true }; }
  get canSwitch() { return true; }
  setRole(r) { this.role = r; try { localStorage.setItem('masar100-as', r); } catch { /* */ } }
  who(id, role) { return ROLES[role] || 'النظام'; }
  /* البيانات وملفاتها في عملية حفظ واحدة: تكتمل كلها أو لا يتغير شيء */
  async run(fn, put, gone = []) {
    await this.pull(); /* قد تكون نافذة أخرى حفظت بعد فتح هذه */
    try {
      const out = await fn(), tx = this.idb.transaction(['kv', 'files'], 'readwrite');
      const end = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(new Error(tx.error?.name === 'QuotaExceededError' ? 'لا توجد مساحة كافية على الجهاز. لم يُحفظ التغيير.' : 'تعذّر الحفظ على الجهاز. أعد المحاولة.')); });
      tx.objectStore('kv').put(JSON.parse(JSON.stringify(this.db)), 'db');
      if (put) tx.objectStore('files').put(put[1], put[0]);
      for (const k of gone) if (k) tx.objectStore('files').delete(k);
      await end; return out;
    } catch (e) { await this.pull(); throw e; }
  }
  attach(type, id, req, file, ref) { const k = file ? uid() : null; return this.run(() => super.attach(type, id, req, file, ref, k), file && [k, file]); }
  detach(a) { return this.run(() => super.detach(a), null, [a.file_path]); }
  del(t, id) { return this.run(() => super.del(t, id), null, this.db.attachments.filter(a => a.owner_id === id).map(a => a.file_path)); }
  async blob(a) { return a.file_path ? await reqP(this.idb.transaction('files').objectStore('files').get(a.file_path)) || null : null; }
  markRead() { return this.run(() => { for (const n of this.db.notifications) if (!n.read_by.includes('device')) n.read_by.push('device'); }); }
  async backup() {
    await this.pull(); const files = {};
    for (const a of this.db.attachments) { const b = await this.blob(a); if (b) files[a.file_path] = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = () => no(f.error); f.readAsDataURL(b); }); }
    return new Blob([JSON.stringify({ app: 'masar100', v: 1, db: this.db, files })], { type: 'application/json' });
  }
  async restore(file) {
    let j; try { j = JSON.parse(await file.text()); } catch { fail('الملف ليس نسخة احتياطية صالحة.'); }
    if (j?.app !== 'masar100' || !j.db?.org?.name || !Object.keys(EMPTY()).every(k => k === 'org' || Array.isArray(j.db[k]))) fail('الملف ليس نسخة احتياطية من مسار 100.');
    const blobs = Object.entries(j.files || {}).map(([k, u]) => { const [h1, d] = u.split(','), s = atob(d); return [k, new Blob([Uint8Array.from(s, c => c.charCodeAt(0))], { type: h1.slice(5).split(';')[0] })]; });
    const tx = this.idb.transaction(['kv', 'files'], 'readwrite'), end = new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = tx.onerror = () => no(new Error('تعذّرت الاستعادة، ولم تتغير بياناتك.')); });
    tx.objectStore('files').clear(); for (const [k, b] of blobs) tx.objectStore('files').put(b, k); tx.objectStore('kv').put(j.db, 'db');
    await end; await this.pull();
  }
}
for (const m of ['saveOrg', 'submitStep', 'decideStep', 'openEarly', 'put', 'renew']) DeviceStore.prototype[m] = function (...a) { return this.run(() => CoreStore.prototype[m].apply(this, a)); };
