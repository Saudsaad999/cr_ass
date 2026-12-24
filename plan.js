/* تعريف الخطة: المراحل والخطوات والمتطلبات.
   c = معيار الحوكمة: compliance الامتثال والالتزام | transparency الشفافية والإفصاح | financial السلامة المالية
   opt = اختياري لا يمنع الإغلاق. عند تعديل المتطلبات عدّل جدول step_reqs في schema.sql بالمثل. */
const CRITERIA = {
  compliance: 'الامتثال والالتزام',
  transparency: 'الشفافية والإفصاح',
  financial: 'السلامة المالية',
};
const PHASES = [
  { id: 1, title: 'التأسيس القانوني' },
  { id: 2, title: 'بناء الهوية المؤسسية' },
  { id: 3, title: 'التوجه والخطة الاستراتيجية' },
  { id: 4, title: 'التخطيط التنفيذي والتشغيلي' },
];
const R = (key, title, c = 'compliance', opt = false) => ({ key, title, c, opt });
const STEPS = [
  { id: 's11', phase: 1, short: 'المقر', title: 'تأمين مقر للمنظمة', min: 20, max: 20, by: ['exec', 'governance'],
    about: 'مقر مستقل أو احتضان ضمن كيان قائم بعقد مكتوب.',
    reqs: [R('license', 'نسخة الترخيص'), R('lease', 'عقد المقر أو عقد الاحتضان'), R('nawa', 'إثبات التواصل مع الجهة المشرفة فنياً عبر منصة نوى')] },
  { id: 's12', phase: 1, short: 'العنوان الوطني', title: 'استخراج العنوان الوطني', min: 1, max: 2, by: ['exec', 'governance'],
    about: 'يُسجّل عنوان المقر لدى سبل بعد توقيع العقد.',
    reqs: [R('address', 'إثبات العنوان الوطني (سبل)')] },
  { id: 's13', phase: 1, short: 'التأمينات', title: 'فتح حساب التأمينات الاجتماعية', min: 1, max: 3, by: ['exec', 'governance', 'finance'],
    about: 'يحتاج الرقم الوطني الموحد (700) وتفويضاً لموظف مختص.',
    reqs: [R('n700', 'الرقم الوطني الموحد (700)'), R('gosi_auth', 'خطاب تفويض مسؤول التأمينات'), R('gosi', 'شهادة فتح حساب التأمينات')], tpl: ['auth'] },
  { id: 's14', phase: 1, short: 'الحساب البنكي', title: 'فتح الحساب البنكي', min: 5, max: 10, by: ['exec', 'finance'],
    about: 'باسم الجمعية، وبتوقيع المفوضين في محضر مجلس الإدارة.',
    reqs: [R('bank_auth', 'محضر تفويض المخولين بالتوقيع', 'financial'), R('iban', 'خطاب البنك أو شهادة الآيبان', 'financial')], tpl: ['bank'] },
  { id: 's21', phase: 2, short: 'الهوية البصرية', title: 'بناء الهوية البصرية', min: 7, max: 10, by: ['exec'],
    about: 'الشعار والألوان والخطوط ونماذج المراسلات والختم.',
    reqs: [R('brand', 'دليل الهوية البصرية', 'transparency')] },
  { id: 's22', phase: 2, short: 'قنوات التواصل', title: 'إطلاق قنوات التواصل الاجتماعي', min: 3, max: 5, by: ['exec'],
    about: 'حسابات رسمية ببريد الجمعية لا ببريد شخصي.',
    reqs: [R('social', 'بيانات حسابات التواصل الرسمية', 'transparency')] },
  { id: 's23', phase: 2, short: 'الموارد البشرية', title: 'الموارد البشرية والهيكل التنظيمي والاستقطاب', min: 7, max: 14, by: ['exec', 'finance'],
    about: 'هيكل معتمد، ثم أوصاف وظيفية، ثم الاستقطاب.',
    reqs: [R('org_chart', 'الهيكل التنظيمي'), R('jobs', 'الوصف الوظيفي'), R('hr_policy', 'سياسات الموارد البشرية')], tpl: ['job'] },
  { id: 's31', phase: 3, short: 'التحليلات', title: 'التحليلات (SWOT / PESTLE / الأثر)', min: 10, max: 14, by: ['exec', 'governance'],
    about: 'ورش عمل للمؤسسين والمجلس تُوثّق بمحاضر.',
    reqs: [R('workshops', 'محاضر ورش عمل المؤسسين والمجلس'), R('analysis', 'نماذج التحليل المعبأة')], tpl: ['workshop', 'swot'] },
  { id: 's32', phase: 3, short: 'التوجه', title: 'بناء التوجه الاستراتيجي', min: 5, max: 7, by: ['exec', 'governance'],
    about: 'الرؤية والرسالة والقيم والأهداف، ولكل هدف مؤشر.',
    reqs: [R('strategy', 'وثيقة الخطة الاستراتيجية', 'transparency'), R('kpis', 'مؤشرات الأداء الاستراتيجية', 'transparency')] },
  { id: 's41', phase: 4, short: 'الخطة التنفيذية', title: 'تحويل الاستراتيجية إلى خطة تنفيذية', min: 10, max: 15, by: ['exec', 'finance'],
    about: 'كل هدف يتحول إلى مبادرات لها مالك وميزانية ومخاطر.',
    reqs: [R('initiatives', 'بطاقات المبادرات'), R('risks', 'سجل المخاطر')], tpl: ['initiative', 'risks'] },
  { id: 's42', phase: 4, short: 'الخطة التشغيلية', title: 'إعداد الخطة التشغيلية', min: 3, max: 5, by: ['exec', 'finance'],
    about: 'توزيع المبادرات على شهور السنة مع موازنتها.',
    reqs: [R('op_plan', 'الخطة التشغيلية السنوية'), R('budget', 'الموازنة التقديرية', 'financial')], tpl: ['budget'] },
  { id: 's43', phase: 4, short: 'الحزمة المكملة', title: 'الحزمة المكملة (المالية، المنح، الحوكمة، الاتصال)', min: 20, max: 30, by: ['exec', 'governance', 'finance'],
    about: 'السياسات والخطط الداعمة التي تعمل بها الجمعية بعد اليوم المئة.',
    reqs: [R('fin_policy', 'السياسة المالية', 'financial'), R('gov_policy', 'سياسات الحوكمة'), R('grants', 'خطة المنح', 'financial'), R('comms', 'خطة الاتصال والتسويق', 'transparency')] },
];
/* ما قبل الترخيص: المادتان 7 و9 من اللائحة التنفيذية لنظام الجمعيات والمؤسسات الأهلية. بنود متوازية بلا بوابات */
const PRE = [
  R('founders', 'كشف المؤسسين وبياناتهم'), R('delegate', 'اسم المفوّض عن المؤسسين وبيانات التواصل'), R('bylaw', 'اللائحة الأساسية وفق نموذج المركز'),
  R('board1', 'بيانات أعضاء مجلس الإدارة للدورة الأولى'), R('request', 'طلب التأسيس على نموذج المركز'), R('entity', 'موافقات المؤسسين من ذوي الصفة الاعتبارية', 'compliance', true),
];
const PRE_HINT = {
  founders: 'عشرة أشخاص على الأقل. لكل منهم الاسم حسب الهوية ورقمها والمهنة والعنوان الوطني والبريد والجوال.', delegate: 'من يتابع الطلب مع المركز نيابة عن المؤسسين.',
  bylaw: 'الأهداف والعضوية والانتخاب واختصاصات المجلس ومدة دورته.', request: 'يُقدّم إلكترونياً. أرفق نسخة الطلب أو اكتب رقمه.', entity: 'خطاب موافقة صاحب الصلاحية ومستندات الجهة، إن كان بين المؤسسين جهة غير حكومية.',
};
const PRE_TPL = ['founders', 'board1', 'delegate'];
const DECISION_DAYS = 60, LICENSE_YEARS = 5;
/* مجموع الحدود القصوى 135 يوماً، فتُوزّع الأيام المستهدفة نسبياً لتنتهي الخطة عند اليوم 100 */
{
  const total = STEPS.reduce((a, s) => a + s.max, 0);
  let run = 0;
  for (const s of STEPS) { s.from = Math.round(run * 100 / total); run += s.max; s.target = Math.round(run * 100 / total); }
}
const SLOTS = {
  meeting: [R('invite', 'الدعوة'), R('agenda', 'جدول الأعمال'), R('attendance', 'كشف الحضور'), R('minutes', 'المحضر الموقّع'), R('decisions', 'القرارات الصادرة')],
  activity: [R('invite', 'الدعوة أو الإعلان', 'transparency'), R('agenda', 'برنامج النشاط'), R('attendance', 'كشف الحضور أو المستفيدين'), R('minutes', 'التقرير الختامي الموقّع', 'transparency'), R('decisions', 'القرارات والتوصيات')],
};
const ROLES = {
  board: 'مجلس الإدارة', exec: 'المدير التنفيذي', governance: 'مسؤول الحوكمة', finance: 'المالية والمشاريع والموارد البشرية',
};
const CAN = {
  approve: ['board'],
  vault: ['governance', 'exec'],
  meetings: ['governance', 'exec'],
  activities: ['exec', 'finance'],
  finance: ['finance', 'exec'],
  closeActivity: ['exec'],
};
const DOC_TYPES = { license: 'ترخيص', bylaw: 'لائحة', policy: 'سياسة', contract: 'عقد', certificate: 'شهادة' };
const MEETING_KINDS = { board: 'مجلس الإدارة', assembly: 'الجمعية العمومية', committee: 'لجنة' };
const CADENCE = { board: 3, assembly: 12, committee: 3 }; /* بالأشهر */
const LIMITS = { admin: 25, donor: 40 };
const GUIDE_URL = 'https://ncnp.gov.sa/ar/evidence-procedures';
