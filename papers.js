/* المستندات المطبوعة بترويسة الجمعية، والمسودات الاسترشادية، وحقيبة الحوكمة المضغوطة */
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const val = v => v instanceof Raw ? v.s : Array.isArray(v) ? v.map(val).join('') : v === false || v == null ? '' : esc(v);
const h = (s, ...v) => new Raw(s.reduce((a, x, i) => a + x + (i < v.length ? val(v[i]) : ''), ''));
const D = new Intl.DateTimeFormat('ar-SA-u-ca-gregory-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const H = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-latn', { day: 'numeric', month: 'long', year: 'numeric' });
const fDate = s => s ? D.format(s.length > 10 ? new Date(s) : parse(s)) : '';
const fHijri = s => s ? H.format(s.length > 10 ? new Date(s) : parse(s)) : '';
const fNum = n => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(n || 0);
const lines = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);

const PAPER_CSS = `.sheet table{border-collapse:collapse;width:100%;margin:10px 0}.sheet th,.sheet td{border:1px solid #999;padding:8px;text-align:right;color:#111;font-size:15px;vertical-align:top}.sheet th{background:#eee;font-weight:600}.sheet h1{font-size:24px;text-align:center;margin:22px 0 14px}.sheet h2{font-size:18px;margin:20px 0 6px}.sheet .lh{display:flex;align-items:center;gap:14px;border-bottom:3px solid VAR;padding-bottom:12px}.sheet .lh img{width:72px;height:72px;object-fit:contain}.sheet .lh b{font-size:18px;display:block}.sheet .lh small{color:#444;font-size:13px;display:block}.sheet .ft{margin-top:26px;font-size:13px;color:#555;border-top:1px solid #bbb;padding-top:8px}.sheet ol{margin:0;padding-right:22px}.sheet td.g{height:38px}`;
const letterhead = (o, body, foot) => h`<div class="sheet" dir="rtl"><style>${new Raw(PAPER_CSS.replace('VAR', /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : '#0f4c5c'))}</style>
<div class="lh">${o.logo ? h`<img src="${o.logo}" alt="" width="72" height="72">` : ''}<div><b>${o.name}</b><small>${[o.start_date ? '' : 'تحت التأسيس', o.license_no && `ترخيص رقم ${o.license_no}`, o.supervisor].filter(Boolean).join('، ')}</small></div><div style="margin-right:auto"><small>${fDate(today())}</small><small>${fHijri(today())}</small></div></div>${body}<div class="ft">${foot || 'أُعدّ عبر مسار 100. أداة تشغيل مستقلة لا تصدر تراخيص رسمية.'}</div></div>`;

const signs = who => h`<table><thead><tr><th>الاسم</th><th>الصفة</th><th>التوقيع</th></tr></thead><tbody>${who.map(w => h`<tr><td class="g">${w}</td><td></td><td></td></tr>`)}</tbody></table>`;
const grid = (heads, n = 5) => h`<table><thead><tr>${heads.map(x => h`<th>${x}</th>`)}</tr></thead><tbody>${Array(n).fill(0).map(() => h`<tr>${heads.map(() => h`<td class="g">&nbsp;</td>`)}</tr>`)}</tbody></table>`;
const dots = new Raw('..............................');

const minutesPaper = m => h`<h1>محضر ${m.title}</h1>
<table><tbody><tr><th>النوع</th><td>${MEETING_KINDS[m.kind]}</td><th>المكان</th><td>${m.place || ''}</td></tr><tr><th>التاريخ</th><td>${fDate(m.date)}</td><th>الموافق</th><td>${fHijri(m.date)}</td></tr></tbody></table>
<h2>جدول الأعمال</h2><ol>${lines(m.agenda).map(x => h`<li>${x}</li>`)}</ol><h2>القرارات</h2><ol>${lines(m.decisions).map(x => h`<li>${x}</li>`)}</ol>
<h2>الحضور والتوقيع</h2>${signs(lines(m.attendees).length ? lines(m.attendees) : ['', '', ''])}`;

const TEMPLATES = {
  founders: { title: 'كشف المؤسسين', body: () => h`<h1>كشف المؤسسين</h1><p>الحد الأدنى عشرة مؤسسين.</p>${grid(['م', 'الاسم حسب الهوية', 'رقم الهوية', 'المهنة', 'العنوان الوطني', 'البريد والجوال', 'التوقيع'], 12)}` },
  board1: { title: 'أعضاء مجلس الإدارة للدورة الأولى', body: () => h`<h1>أعضاء مجلس الإدارة للدورة الأولى</h1>${grid(['الاسم', 'المنصب', 'رقم الهوية', 'المؤهل والخبرة', 'الجوال والبريد', 'التوقيع'], 9)}` },
  delegate: { title: 'تفويض ممثل المؤسسين', body: o => h`<h1>تفويض ممثل المؤسسين</h1><p>نحن مؤسسي ${o.name} (تحت التأسيس) الموقعين أدناه، نفوّض ${dots} هوية رقم ${dots} بتقديم طلب التأسيس ومتابعته واستلام ما يصدر بشأنه.</p><p>الجوال: ${dots} البريد: ${dots}</p><h2>المؤسسون</h2>${signs(Array(10).fill(''))}` },
  auth: { title: 'خطاب تفويض مسؤول التأمينات', body: o => h`<h1>خطاب تفويض</h1><p>السادة المؤسسة العامة للتأمينات الاجتماعية، حفظهم الله</p><p>السلام عليكم ورحمة الله وبركاته،</p><p>تفوّض ${o.name} (الرقم الوطني الموحد: ${o.national_no || dots}) الموظف ${dots} هوية رقم ${dots} بفتح حساب الجمعية لديكم واستكمال إجراءاته ومتابعته.</p><p>ويسري هذا التفويض من تاريخه وحتى ${dots}.</p><h2>رئيس مجلس الإدارة</h2><p>الاسم: ${dots}</p><p>التوقيع والختم: ${dots}</p>` },
  bank: { title: 'محضر تفويض المخولين بالتوقيع البنكي', body: o => h`<h1>محضر تفويض بالتوقيع البنكي</h1><p>اجتمع مجلس إدارة ${o.name} بتاريخ ${dots} واكتمل النصاب، وقرر:</p><ol><li>فتح حساب بنكي باسم الجمعية لدى بنك ${dots}.</li><li>تفويض المذكورين أدناه بالتوقيع على الحساب، وصفة التوقيع: ${dots}.</li><li>العمل بهذا التفويض حتى ${dots} أو صدور قرار لاحق من المجلس.</li></ol><h2>المفوضون بالتوقيع</h2>${grid(['الاسم', 'الصفة', 'رقم الهوية', 'نموذج التوقيع'], 3)}<h2>أعضاء المجلس الحاضرون</h2>${signs(['', '', '', '', ''])}` },
  job: { title: 'بطاقة وصف وظيفي', body: () => h`<h1>بطاقة وصف وظيفي</h1><table><tbody>${['المسمى الوظيفي', 'الإدارة', 'المدير المباشر', 'الغرض من الوظيفة', 'المهام الرئيسة', 'المؤهل والخبرة', 'المهارات المطلوبة', 'مؤشرات الأداء', 'الصلاحيات'].map(x => h`<tr><th style="width:30%">${x}</th><td class="g">&nbsp;</td></tr>`)}</tbody></table>` },
  workshop: { title: 'محضر ورشة عمل استراتيجية', body: () => h`<h1>محضر ورشة عمل</h1><table><tbody><tr><th>موضوع الورشة</th><td>&nbsp;</td><th>التاريخ</th><td>&nbsp;</td></tr><tr><th>المكان</th><td>&nbsp;</td><th>الميسّر</th><td>&nbsp;</td></tr></tbody></table><h2>المحاور والمخرجات</h2>${grid(['المحور', 'أبرز ما نوقش', 'المخرج المتفق عليه'])}<h2>الحضور</h2>${signs(['', '', '', '', ''])}` },
  swot: { title: 'نموذج تحليل SWOT وPESTLE', body: () => h`<h1>التحليل الاستراتيجي</h1><h2>التحليل الرباعي (SWOT)</h2><table><tbody><tr><th>نقاط القوة</th><th>نقاط الضعف</th></tr><tr><td style="height:130px">&nbsp;</td><td>&nbsp;</td></tr><tr><th>الفرص</th><th>التهديدات</th></tr><tr><td style="height:130px">&nbsp;</td><td>&nbsp;</td></tr></tbody></table><h2>تحليل البيئة الخارجية (PESTLE)</h2><table><thead><tr><th>البعد</th><th>العامل المؤثر</th><th>أثره على الجمعية</th><th>الاستجابة</th></tr></thead><tbody>${['السياسي', 'الاقتصادي', 'الاجتماعي', 'التقني', 'النظامي', 'البيئي'].map(x => h`<tr><th>${x}</th><td class="g"></td><td></td><td></td></tr>`)}</tbody></table>` },
  initiative: { title: 'بطاقة مبادرة', body: () => h`<h1>بطاقة مبادرة</h1><table><tbody>${['اسم المبادرة', 'الهدف الاستراتيجي', 'الوصف', 'الفئة المستفيدة وعددها', 'مالك المبادرة', 'تاريخ البداية والنهاية', 'مؤشر الأداء والمستهدف', 'الموازنة ومصدر التمويل', 'أبرز المخاطر'].map(x => h`<tr><th style="width:32%">${x}</th><td class="g">&nbsp;</td></tr>`)}</tbody></table><h2>المراحل</h2>${grid(['المرحلة', 'البداية', 'النهاية', 'المخرج', 'المسؤول'], 4)}` },
  risks: { title: 'سجل المخاطر', body: () => h`<h1>سجل المخاطر</h1>${grid(['الخطر', 'الاحتمال (1–5)', 'الأثر (1–5)', 'الدرجة', 'الإجراء الوقائي', 'المالك'], 8)}` },
  budget: { title: 'الموازنة التقديرية', body: () => h`<h1>الموازنة التقديرية</h1><h2>الإيرادات المتوقعة</h2>${grid(['المصدر', 'المبلغ', 'النسبة من الإجمالي', 'ملاحظات'], 5)}<h2>المصروفات المتوقعة</h2>${grid(['البند', 'إداري أو برامج', 'المبلغ', 'ملاحظات'], 7)}<p>للتذكير: يُفضّل أن تقل المصاريف الإدارية عن ${LIMITS.admin}% من الإجمالي، وألا يصل الاعتماد على مانح واحد إلى ${LIMITS.donor}%.</p>` },
};

/* ZIP بلا ضغط، يكفي لتجميع المرفقات في مجلدات */
const crcT = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
const crc = b => { let c = ~0; for (const x of b) c = crcT[(c ^ x) & 255] ^ c >>> 8; return ~c >>> 0; };
async function makeZip(files) { /* [{name, blob|text}] */
  const enc = new TextEncoder(), parts = [], dir = []; let off = 0;
  for (const f of files) {
    const data = f.blob ? new Uint8Array(await f.blob.arrayBuffer()) : enc.encode(f.text), name = enc.encode(f.name), c = crc(data);
    const head = (sig, extra) => { const v = new DataView(new ArrayBuffer(extra ? 46 : 30)); v.setUint32(0, sig, true); let p = 4; if (extra) { v.setUint16(p, 20, true); p += 2; } v.setUint16(p, 20, true); v.setUint16(p + 2, 0x800, true); v.setUint16(p + 8, 33, true); v.setUint32(p + 10, c, true); v.setUint32(p + 14, data.length, true); v.setUint32(p + 18, data.length, true); v.setUint16(p + 22, name.length, true); if (extra) v.setUint32(42, off, true); return new Uint8Array(v.buffer); };
    dir.push(head(0x02014b50, true), name); const l = head(0x04034b50); parts.push(l, name, data); off += l.length + name.length + data.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...dir, new Uint8Array(e.buffer)], { type: 'application/zip' });
}
const safeName = s => String(s).replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'ملف';
