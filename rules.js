/* قواعد العمل: دوال نقية تستخدمها الواجهة والنسخة التجريبية. نظيرتها الملزمة في schema.sql */
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const parse = s => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
const addMonths = (s, n) => { const d = parse(s), day = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate())); return iso(d); };
const daysTo = s => Math.round((parse(s) - parse(today())) / 864e5);
const quarterOf = s => { const d = parse(s); return `${d.getFullYear()}-Q${Math.floor(d.getMonth() / 3) + 1}`; };
const quarterEnd = q => { const [y, n] = q.split('-Q').map(Number); return iso(new Date(y, n * 3, 0)); };

const Rules = {
  licensed: db => !!db.org.start_date,
  files: (db, type, id) => db.attachments.filter(a => a.owner_type === type && a.owner_id === id),
  stepReqs: (db, s) => s.reqs.filter(r => !(r.key === 'nawa' && db.org.is_family_fund)),
  missing(db, type, id, reqs) {
    const have = new Set(Rules.files(db, type, id).map(a => a.req_key));
    return reqs.filter(r => !r.opt && !have.has(r.key));
  },
  row: (db, id) => db.steps.find(x => x.id === id) || { id, status: 'open' },
  prevDone(db, id) {
    const i = STEPS.findIndex(s => s.id === id);
    return i === 0 || Rules.row(db, STEPS[i - 1].id).status === 'approved';
  },
  status(db, id) { /* locked | open | early | submitted | returned | approved */
    const r = Rules.row(db, id);
    if (r.status !== 'open') return r.status;
    if (!Rules.licensed(db)) return 'locked';
    if (Rules.prevDone(db, id)) return 'open';
    return r.early_reason ? 'early' : 'locked';
  },
  current: db => STEPS.find(s => Rules.row(db, s.id).status !== 'approved'),
  closed: db => !Rules.current(db),
  phaseDone: (db, p) => STEPS.filter(s => s.phase === p).every(s => Rules.row(db, s.id).status === 'approved'),
  day: db => Math.max(1, 1 - daysTo(db.org.start_date)),
  late: (db, s) => Rules.licensed(db) && Rules.row(db, s.id).status !== 'approved' && Rules.day(db) > s.target,
  currentDocs: db => db.documents.filter(d => d.status === 'current'),
  docLevel(d) { /* expired | red | yellow | green | ok | none */
    if (!d.due_date) return 'none';
    const n = daysTo(d.due_date);
    return n < 0 ? 'expired' : n <= 7 ? 'red' : n <= 30 ? 'yellow' : n <= 90 ? 'green' : 'ok';
  },
  /* سبب منع النشاط، أو نص فارغ */
  activityBlock(db, groupId, date, isNew = true) {
    if (!Rules.phaseDone(db, 1)) return 'الأنشطة مقفولة حتى يُعتمد التأسيس القانوني كاملاً.';
    const d = Rules.currentDocs(db).find(x => x.group_id === groupId);
    if (!d) return 'اختر الترخيص المرتبط بالنشاط.';
    if (isNew && d.due_date && daysTo(d.due_date) < 0) return `«${d.title}» منتهٍ. جدّده في الخزينة ثم سجّل النشاط.`;
    if (d.due_date && date && date > d.due_date) return `تاريخ النشاط بعد انتهاء «${d.title}».`;
    return '';
  },
  ratios(f) {
    const pct = (a, b) => b > 0 ? a / b * 100 : null;
    return { admin: pct(f.admin_expense, f.total_expense), donor: pct(f.top_donor, f.total_revenue), reserve: f.total_expense > 0 ? f.reserve / (f.total_expense / 3) : null };
  },
  lastQuarter() { return quarterOf(addDays(addMonths(today().slice(0, 8) + '01', -((parse(today()).getMonth() % 3))), -1)); },
  /* دورة الامتثال: موعد كل اجتماع وتقرير دوري */
  cadence(db) {
    const base = db.org.plan_closed_at ? db.org.plan_closed_at.slice(0, 10) : db.org.start_date;
    const out = Object.entries(CADENCE).map(([k, m]) => {
      const done = db.meetings.filter(x => x.kind === k && x.status !== 'planned').map(x => x.date).sort();
      const planned = db.meetings.filter(x => x.kind === k && x.status === 'planned').map(x => x.date).sort()[0];
      const last = done.at(-1);
      return { key: k, title: k === 'committee' ? 'اجتماع اللجان' : k === 'board' ? 'اجتماع مجلس الإدارة' : 'اجتماع الجمعية العمومية', last, planned, due: addMonths(last || base, m) };
    });
    const q = Rules.lastQuarter(), has = db.finance.some(f => f.quarter === q);
    const dueQ = has ? quarterOf(today()) : q;
    /* لا يُطلب تقرير ربع انتهى قبل ترخيص الجمعية */
    const real = quarterEnd(dueQ) < db.org.start_date ? quarterOf(today()) : dueQ;
    out.push({ key: 'finance', title: `التقرير المالي ${qName(real)}`, last: has ? quarterEnd(q) : null, due: addDays(quarterEnd(real), 30) });
    return out;
  },
  /* كل ما يحتاج تصرفاً الآن، مرتباً حسب الخطورة */
  alerts(db) {
    const a = [];
    for (const d of Rules.currentDocs(db)) {
      const l = Rules.docLevel(d), n = d.due_date ? daysTo(d.due_date) : 0;
      const w = d.due_kind === 'review' ? 'موعد مراجعة' : 'انتهاء';
      if (l === 'expired') a.push({ level: 'red', sort: n - 1000, title: d.due_kind === 'review' ? `فات موعد مراجعة «${d.title}»` : `انتهى «${d.title}»`, sub: d.type === 'license' ? 'الأنشطة المرتبطة به مقفولة' : `منذ ${nDays(-n)}`, go: 'vault' });
      else if (['red', 'yellow', 'green'].includes(l)) a.push({ level: l, sort: n, title: `${w} «${d.title}»`, sub: n === 0 ? 'اليوم' : `بعد ${nDays(n)}`, go: 'vault' });
    }
    for (const m of db.meetings.filter(x => x.status === 'held')) {
      const k = Rules.missing(db, 'meeting', m.id, SLOTS.meeting).length;
      a.push({ level: k ? 'yellow' : 'green', sort: -5, title: m.title, sub: k ? `ينقصه ${nFiles(k)}` : 'مكتمل وجاهز للإغلاق', go: 'meetings' });
    }
    for (const x of db.activities.filter(x => x.status === 'done')) {
      const k = Rules.missing(db, 'activity', x.id, SLOTS.activity).length;
      a.push({ level: k ? 'yellow' : 'green', sort: -4, title: x.title, sub: k ? `ينقصه ${nFiles(k)}` : 'مكتمل وجاهز للإغلاق', go: 'activities' });
    }
    if (Rules.closed(db)) for (const c of Rules.cadence(db)) {
      const n = daysTo(c.due);
      if (n <= 30 && !(c.planned && c.planned >= today())) a.push({ level: n < 0 ? 'red' : 'yellow', sort: n, title: c.title, sub: n < 0 ? `متأخر ${nDays(-n)}` : n === 0 ? 'يستحق اليوم' : `يستحق بعد ${nDays(n)}`, go: c.key === 'finance' ? 'finance' : 'meetings' });
    }
    else if (!Rules.licensed(db)) {
      if (db.org.applied_at) { const n = daysTo(addDays(db.org.applied_at, DECISION_DAYS)); if (n <= 7) a.push({ level: 'yellow', sort: -7, title: 'قرار الترخيص', sub: n < 0 ? `مضت ${nDays(DECISION_DAYS - n)} على اكتمال الطلب. تابع مع المركز` : 'اقتربت نهاية مدة الستين يوماً', go: 'home' }); }
    }
    else {
      for (const s of STEPS.filter(s => Rules.row(db, s.id).status === 'submitted')) a.push({ level: 'yellow', sort: -6, title: s.title, sub: 'بانتظار اعتماد المجلس' + (Rules.late(db, s) ? `، ومتأخرة ${nDays(Rules.day(db) - s.target)}` : ''), go: 'step-' + s.id });
      const c = Rules.current(db);
      if (Rules.late(db, c) && Rules.row(db, c.id).status !== 'submitted') a.push({ level: 'red', sort: -7, title: c.title, sub: `متأخرة ${nDays(Rules.day(db) - c.target)} عن اليوم المستهدف`, go: 'step-' + c.id });
    }
    const f = [...db.finance].sort((x, y) => x.quarter < y.quarter ? 1 : -1)[0];
    if (f) {
      const r = Rules.ratios(f);
      if (r.admin >= LIMITS.admin) a.push({ level: 'yellow', sort: 50, title: 'المصاريف الإدارية', sub: `${r.admin.toFixed(1)}%، والمفضّل أقل من ${LIMITS.admin}%`, go: 'finance' });
      if (r.donor >= LIMITS.donor) a.push({ level: 'yellow', sort: 51, title: 'الاعتماد على مانح واحد', sub: `${r.donor.toFixed(1)}%، والمفضّل أقل من ${LIMITS.donor}%`, go: 'finance' });
    }
    const o = { red: 0, yellow: 1, green: 2 };
    return a.sort((x, y) => o[x.level] - o[y.level] || x.sort - y.sort);
  },
  /* حقيبة الحوكمة: كل بند متوقع ومرفقه، مصنفاً على المعايير */
  bag(db) {
    const items = [];
    const add = (type, id, r, src) => items.push({ c: r.c, title: r.title, src, files: Rules.files(db, type, id).filter(a => a.req_key === r.key) });
    for (const r of PRE) if (Rules.licensed(db) || r.opt ? Rules.files(db, 'pre', 'pre').some(a => a.req_key === r.key) : true) add('pre', 'pre', r, 'ما قبل الترخيص');
    if (Rules.licensed(db)) for (const s of STEPS) for (const r of Rules.stepReqs(db, s)) if (!r.opt) add('step', s.id, r, s.title);
    for (const m of db.meetings.filter(m => m.status !== 'planned')) for (const r of SLOTS.meeting) add('meeting', m.id, r, m.title);
    for (const m of db.activities.filter(m => m.status !== 'planned')) for (const r of SLOTS.activity) add('activity', m.id, r, m.title);
    for (const d of Rules.currentDocs(db)) {
      const bad = d.due_kind === 'expiry' && Rules.docLevel(d) === 'expired';
      items.push({ c: d.criterion, title: d.title, src: 'خزينة التراخيص والسياسات', files: Rules.files(db, 'document', d.id), bad: bad && 'منتهٍ' });
    }
    for (const f of db.finance) items.push({ c: 'financial', title: `التقرير المالي ${qName(f.quarter)}`, src: 'المؤشرات المالية', files: Rules.files(db, 'finance', f.id) });
    return items.map(i => ({ ...i, ok: i.files.length > 0 && !i.bad }));
  },
  readiness(items) { return items.length ? Math.round(items.filter(i => i.ok).length / items.length * 100) : 0; },
};
/* صياغة الأعداد بالعربية */
const nWord = (n, one, two, few, many) => n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${many}`;
const nDays = n => nWord(n, 'يوم واحد', 'يومين', 'أيام', 'يوماً');
const nFiles = n => nWord(n, 'مرفق واحد', 'مرفقان', 'مرفقات', 'مرفقاً');
const qName = q => { const [y, n] = q.split('-Q'); return `للربع ${['الأول', 'الثاني', 'الثالث', 'الرابع'][n - 1]} ${y}`; };
if (typeof module !== 'undefined') module.exports = { Rules };
