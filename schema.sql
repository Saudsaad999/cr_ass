-- مسار 100: قاعدة بيانات الجمعية (نسخة مستقلة لكل جمعية)
-- نفّذ الملف كاملاً مرة واحدة في Supabase > SQL Editor على مشروع جديد.
-- كل قيود البوابات والأقفال مطبقة هنا في الخادم، لا في الواجهة وحدها.

create extension if not exists pgcrypto;

-- ============ الجداول ============
create table public.org (
  id boolean primary key default true check (id),
  name text not null check (length(trim(name)) > 1),
  logo text,                       -- صورة مصغرة data URL تظهر قبل تسجيل الدخول
  color text not null default '#0f4c5c' check (color ~ '^#[0-9a-fA-F]{6}$'),
  license_no text, license_date date, supervisor text, national_no text, official_email text,
  is_family_fund boolean not null default false,
  applied_at date,
  start_date date,                 -- يوم استلام الترخيص. فارغ = قبل الترخيص والمسار مقفول
  reserve_target numeric not null default 3 check (reserve_target >= 0),
  disclaimer_at timestamptz not null default now(),
  plan_closed_at timestamptz
);
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text, full_name text not null default '',
  role text check (role in ('board','exec','governance','finance')),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
create table public.steps (
  id text primary key, ord int not null unique, phase int not null, title text not null, roles text[] not null,
  status text not null default 'open' check (status in ('open','submitted','returned','approved')),
  early_reason text, note text,
  submitted_by uuid, submitted_at timestamptz, approved_by uuid, approved_at timestamptz
);
create table public.step_reqs (step_id text references public.steps(id), key text, primary key (step_id, key));
create table public.meetings (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('board','assembly','committee')),
  title text not null, date date not null, place text, attendees text, agenda text, decisions text,
  status text not null default 'planned' check (status in ('planned','held','closed')),
  created_at timestamptz not null default now()
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null default gen_random_uuid(),
  version int not null default 1,
  type text not null check (type in ('license','bylaw','policy','contract','certificate')),
  title text not null, ref_no text, issuer text, issue_date date,
  due_date date, due_kind text not null default 'expiry' check (due_kind in ('expiry','review')),
  criterion text not null check (criterion in ('compliance','transparency','financial')),
  meeting_id uuid references public.meetings(id),
  status text not null default 'current' check (status in ('current','archived')),
  created_at timestamptz not null default now(),
  unique (group_id, version)
);
create unique index one_current_version on public.documents(group_id) where status = 'current';
create table public.activities (
  id uuid primary key default gen_random_uuid(),
  title text not null, date date not null, license_group uuid not null,
  budget numeric check (budget >= 0), spent numeric check (spent >= 0), notes text,
  status text not null default 'planned' check (status in ('planned','done','closed')),
  created_at timestamptz not null default now()
);
create table public.finance (
  id uuid primary key default gen_random_uuid(),
  quarter text not null unique check (quarter ~ '^\d{4}-Q[1-4]$'),
  total_revenue numeric not null check (total_revenue >= 0),
  top_donor numeric not null check (top_donor >= 0 and top_donor <= total_revenue),
  total_expense numeric not null check (total_expense >= 0),
  admin_expense numeric not null check (admin_expense >= 0 and admin_expense <= total_expense),
  reserve numeric not null check (reserve >= 0)
);
create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  owner_type text not null check (owner_type in ('pre','step','meeting','activity','document','finance')),
  owner_id text not null, req_key text not null, title text not null,
  file_name text, file_path text unique, file_size bigint, ref_text text,
  created_by uuid default auth.uid(), created_name text, created_at timestamptz not null default now(),
  check (file_path is not null or length(trim(ref_text)) > 0),
  check (file_path is null or file_path like owner_type || '/' || owner_id || '/%')
);
create index on public.attachments(owner_type, owner_id);
create table public.audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(), actor uuid, actor_name text not null,
  action text not null, entity text not null, label text, detail text
);
create table public.notifications (
  id text primary key, title text not null, sub text, level text not null check (level in ('red','yellow','green')),
  go text, at timestamptz not null default now(), read_by uuid[] not null default '{}'
);

-- ============ دوال مساعدة ============
create function public.today_sa() returns date language sql stable set search_path = '' as
$$ select (now() at time zone 'Asia/Riyadh')::date $$;
create function public.my_role() returns text language sql stable security definer set search_path = '' as
$$ select role from public.profiles where id = auth.uid() $$;
create function public.is_admin() returns boolean language sql stable security definer set search_path = '' as
$$ select coalesce((select is_admin from public.profiles where id = auth.uid()), false) $$;
create function public.is_member() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.profiles where id = auth.uid() and role is not null) $$;
create function public.prev_done(p_id text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.org where start_date is not null)
   and not exists (select 1 from public.steps p, public.steps s where s.id = p_id and p.ord = s.ord - 1 and p.status <> 'approved') $$;
create function public.log_it(p_action text, p_entity text, p_label text, p_detail text default null) returns void
language sql security definer set search_path = '' as
$$ insert into public.audit(actor, actor_name, action, entity, label, detail)
   values (auth.uid(), coalesce((select nullif(full_name,'') from public.profiles where id = auth.uid()),
                                (select email from public.profiles where id = auth.uid()), 'النظام'), p_action, p_entity, p_label, p_detail) $$;
revoke execute on function public.log_it from public, anon, authenticated;

-- المستخدم الأول هو مسؤول الجمعية، ومن بعده ينتظر إسناد صلاحية
create function public.new_user() returns trigger language plpgsql security definer set search_path = '' as $$
declare v_first boolean;
begin
  perform pg_advisory_xact_lock(100);
  v_first := not exists (select 1 from public.profiles);
  insert into public.profiles(id, email, full_name, role, is_admin)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', ''), case when v_first then 'exec' end, v_first);
  return new;
end $$;
create trigger on_new_user after insert on auth.users for each row execute function public.new_user();

-- هوية الجمعية لشاشة الدخول فقط
create function public.public_brand() returns jsonb language sql stable security definer set search_path = '' as
$$ select jsonb_build_object('name', name, 'logo', logo, 'color', color) from public.org $$;
grant execute on function public.public_brand to anon, authenticated;

create function public.missing_slots(p_type text, p_id text) returns int language sql stable security definer set search_path = '' as
$$ select count(*)::int from unnest(array['invite','agenda','attendance','minutes','decisions']) k
   where not exists (select 1 from public.attachments a where a.owner_type = p_type and a.owner_id = p_id and a.req_key = k) $$;

-- سبب منع النشاط أو null
create function public.activity_block(p_group uuid, p_date date, p_new boolean) returns text language plpgsql stable security definer set search_path = '' as $$
declare d public.documents;
begin
  if exists (select 1 from public.steps where phase = 1 and status <> 'approved') then
    return 'الأنشطة مقفولة حتى يُعتمد التأسيس القانوني كاملاً.'; end if;
  select * into d from public.documents where group_id = p_group and status = 'current' and type = 'license';
  if not found then return 'اختر الترخيص المرتبط بالنشاط.'; end if;
  if p_new and d.due_date < public.today_sa() then return 'الترخيص المرتبط منتهٍ. جدّده في الخزينة أولاً.'; end if;
  if d.due_date < p_date then return 'تاريخ النشاط بعد انتهاء الترخيص المرتبط.'; end if;
  return null;
end $$;

-- هل يحق للمستخدم تعديل مرفقات هذا العنصر الآن؟
create function public.can_attach(p_type text, p_id text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare r text := public.my_role();
begin
  if r is null then return false; end if;
  return case p_type
    when 'pre' then r in ('exec','governance') and p_id = 'pre' and not exists (select 1 from public.org where start_date is not null)
    when 'step' then exists (select 1 from public.steps s where s.id = p_id and r = any(s.roles) and s.status in ('open','returned')
                             and (s.early_reason is not null or public.prev_done(s.id)))
    when 'meeting' then r in ('governance','exec') and exists (select 1 from public.meetings where id::text = p_id and status <> 'closed')
    when 'activity' then r in ('exec','finance') and exists (select 1 from public.activities a where a.id::text = p_id and a.status <> 'closed'
                             and public.activity_block(a.license_group, a.date, false) is null)
    when 'document' then r in ('governance','exec') and exists (select 1 from public.documents where id::text = p_id and status = 'current')
    when 'finance' then r in ('finance','exec') and exists (select 1 from public.finance where id::text = p_id)
    else false end;
end $$;

-- ============ عمليات محكومة ============
create function public.save_org(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'تعديل بيانات الجمعية لمسؤول النظام فقط.'; end if;
  if length(coalesce(p->>'logo','')) > 400000 then raise exception 'حجم الشعار كبير.'; end if;
  if coalesce(p->>'logo','') <> '' and p->>'logo' !~ '^data:image/(png|jpeg|webp);base64,' then raise exception 'صيغة الشعار غير مدعومة.'; end if;
  if coalesce(p->>'start_date','') = '' and exists (select 1 from public.steps where status <> 'open') then raise exception 'بدأت الخطة، فلا يمكن حذف تاريخ بدايتها.'; end if;
  insert into public.org(id, applied_at, name, logo, color, license_no, license_date, supervisor, national_no, official_email, is_family_fund, start_date, reserve_target)
  values (true, nullif(p->>'applied_at','')::date, p->>'name', nullif(p->>'logo',''), coalesce(nullif(p->>'color',''),'#0f4c5c'), p->>'license_no', nullif(p->>'license_date','')::date, p->>'supervisor',
          p->>'national_no', p->>'official_email', coalesce((p->>'is_family_fund')::boolean, false), nullif(p->>'start_date','')::date, coalesce(nullif(p->>'reserve_target','')::numeric, 3))
  on conflict (id) do update set applied_at = excluded.applied_at, name = excluded.name, logo = excluded.logo, color = excluded.color, license_no = excluded.license_no,
    license_date = excluded.license_date, supervisor = excluded.supervisor, national_no = excluded.national_no, official_email = excluded.official_email,
    is_family_fund = excluded.is_family_fund, start_date = excluded.start_date, reserve_target = excluded.reserve_target;
  perform public.log_it('حفظ', 'بيانات الجمعية', p->>'name');
end $$;

create function public.missing_reqs(p_id text) returns int language sql stable security definer set search_path = '' as
$$ select count(*)::int from public.step_reqs q where q.step_id = p_id
   and not (q.key = 'nawa' and coalesce((select is_family_fund from public.org), false))
   and not exists (select 1 from public.attachments a where a.owner_type = 'step' and a.owner_id = p_id and a.req_key = q.key) $$;

create function public.submit_step(p_id text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.steps;
begin
  select * into s from public.steps where id = p_id for update;
  if not found or s.status not in ('open','returned') then raise exception 'الخطوة ليست مفتوحة للرفع.'; end if;
  if not coalesce(public.my_role() = any(s.roles), false) then raise exception 'ليست لديك صلاحية على هذه الخطوة.'; end if;
  if s.early_reason is null and not public.prev_done(p_id) then raise exception 'الخطوة مقفولة حتى تُعتمد سابقتها.'; end if;
  if public.missing_reqs(p_id) > 0 then raise exception 'أكمل المرفقات المطلوبة أولاً.'; end if;
  update public.steps set status = 'submitted', submitted_by = auth.uid(), submitted_at = now() where id = p_id;
  perform public.log_it('رفع للاعتماد', 'خطوة', s.title);
end $$;

create function public.decide_step(p_id text, p_ok boolean, p_note text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.steps;
begin
  if public.my_role() is distinct from 'board' then raise exception 'اعتماد البوابات لمجلس الإدارة فقط.'; end if;
  select * into s from public.steps where id = p_id for update;
  if not found or s.status <> 'submitted' then raise exception 'الخطوة لم تُرفع للاعتماد.'; end if;
  if p_ok then
    if not public.prev_done(p_id) then raise exception 'اعتمد الخطوة السابقة أولاً.'; end if;
    if public.missing_reqs(p_id) > 0 then raise exception 'المرفقات غير مكتملة.'; end if;
    update public.steps set status = 'approved', approved_by = auth.uid(), approved_at = now(), note = nullif(trim(p_note),'') where id = p_id;
    if not exists (select 1 from public.steps where status <> 'approved') then
      update public.org set plan_closed_at = now();
    end if;
  else
    if coalesce(trim(p_note),'') = '' then raise exception 'اكتب سبب الإعادة.'; end if;
    update public.steps set status = 'returned', note = p_note where id = p_id;
  end if;
  perform public.log_it(case when p_ok then 'اعتماد' else 'إعادة' end, 'خطوة', s.title, p_note);
end $$;

create function public.open_early(p_id text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.steps;
begin
  if public.my_role() is distinct from 'board' then raise exception 'الفتح الاستثنائي لمجلس الإدارة فقط.'; end if;
  if not exists (select 1 from public.org where start_date is not null) then raise exception 'سجّل الترخيص أولاً.'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'اكتب سبب الفتح الاستثنائي.'; end if;
  update public.steps set early_reason = p_reason where id = p_id and status = 'open' and early_reason is null returning * into s;
  if not found then raise exception 'لا يمكن فتح هذه الخطوة.'; end if;
  perform public.log_it('فتح استثنائي', 'خطوة', s.title, p_reason);
end $$;

create function public.renew_document(p_old uuid, p jsonb) returns uuid language plpgsql security definer set search_path = '' as $$
declare o public.documents; v uuid;
begin
  if coalesce(public.my_role(),'') not in ('governance','exec') then raise exception 'ليست لديك صلاحية على الخزينة.'; end if;
  select * into o from public.documents where id = p_old and status = 'current' for update;
  if not found then raise exception 'هذه النسخة مؤرشفة.'; end if;
  update public.documents set status = 'archived' where id = p_old;
  insert into public.documents(group_id, version, type, title, ref_no, issuer, issue_date, due_date, due_kind, criterion, meeting_id)
  values (o.group_id, o.version + 1, o.type, p->>'title', p->>'ref_no', p->>'issuer', nullif(p->>'issue_date','')::date, nullif(p->>'due_date','')::date,
          p->>'due_kind', p->>'criterion', nullif(p->>'meeting_id','')::uuid) returning id into v;
  return v;
end $$;

create function public.set_member(p_id uuid, p_role text, p_admin boolean) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'إدارة الصلاحيات لمسؤول النظام فقط.'; end if;
  if p_id = auth.uid() and not p_admin then raise exception 'لا يمكنك إزالة صفة المسؤول عن نفسك.'; end if;
  update public.profiles set role = nullif(p_role,''), is_admin = p_admin where id = p_id;
  perform public.log_it('تغيير صلاحية', 'مستخدم', (select email from public.profiles where id = p_id), coalesce(nullif(p_role,''),'بلا صلاحية'));
end $$;

create function public.mark_read() returns void language sql security definer set search_path = '' as
$$ update public.notifications set read_by = array_append(read_by, auth.uid()) where auth.uid() is not null and not (auth.uid() = any(read_by)) $$;

-- ============ قيود الاجتماعات والأنشطة ============
create function public.guard_meeting() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'planned' then raise exception 'لا يُحذف اجتماع منعقد.'; end if;
    delete from public.attachments where owner_type = 'meeting' and owner_id = old.id::text; return old;
  end if;
  if tg_op = 'INSERT' then if new.status = 'closed' then raise exception 'أكمل المرفقات قبل الإغلاق.'; end if;
  else
    if old.status = 'closed' then raise exception 'الاجتماع مغلق.'; end if;
    if old.status = 'held' and new.status = 'planned' then raise exception 'الاجتماع منعقد.'; end if;
    if new.status = 'closed' and public.missing_slots('meeting', new.id::text) > 0 then raise exception 'أكمل المرفقات الخمسة قبل الإغلاق.'; end if;
  end if;
  if new.status <> 'planned' and new.date > public.today_sa() then raise exception 'تاريخ الاجتماع لم يحن بعد.'; end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.meetings for each row execute function public.guard_meeting();

create function public.guard_activity() returns trigger language plpgsql security definer set search_path = '' as $$
declare b text;
begin
  if tg_op = 'DELETE' then
    if old.status <> 'planned' then raise exception 'لا يُحذف نشاط منفّذ.'; end if;
    delete from public.attachments where owner_type = 'activity' and owner_id = old.id::text; return old;
  end if;
  if tg_op = 'UPDATE' and old.status = 'closed' then raise exception 'النشاط مغلق.'; end if;
  if tg_op = 'UPDATE' and old.status = 'done' and new.status = 'planned' then raise exception 'النشاط منفّذ.'; end if;
  b := public.activity_block(new.license_group, new.date, tg_op = 'INSERT' or new.status = 'planned');
  if b is not null then raise exception '%', b; end if;
  if new.status <> 'planned' and new.date > public.today_sa() then raise exception 'تاريخ النشاط لم يحن بعد.'; end if;
  if new.status = 'closed' then
    if tg_op = 'INSERT' or public.missing_slots('activity', new.id::text) > 0 then raise exception 'أكمل المرفقات الخمسة قبل الإغلاق.'; end if;
    if public.my_role() is distinct from 'exec' then raise exception 'إغلاق النشاط للمدير التنفيذي.'; end if;
  end if;
  return new;
end $$;
create trigger guard before insert or update or delete on public.activities for each row execute function public.guard_activity();

create function public.stamp_attachment() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.created_by := auth.uid(); new.created_at := now();
  new.created_name := (select coalesce(nullif(full_name,''), email) from public.profiles where id = auth.uid());
  return new;
end $$;
create trigger stamp before insert on public.attachments for each row execute function public.stamp_attachment();

-- ============ سجل التدقيق ============
create function public.audit_row() returns trigger language plpgsql security definer set search_path = '' as $$
declare j jsonb := to_jsonb(coalesce(new, old)); act text; det text;
begin
  act := case tg_op when 'INSERT' then 'إضافة' when 'DELETE' then 'حذف' else 'تعديل' end;
  if tg_op = 'UPDATE' then
    if to_jsonb(new) = to_jsonb(old) then return null; end if;
    if j->>'status' is distinct from to_jsonb(old)->>'status' then
      act := case j->>'status' when 'closed' then 'إغلاق' when 'held' then 'تسجيل انعقاد' when 'done' then 'تسجيل تنفيذ' when 'archived' then 'أرشفة نسخة' else 'تعديل' end;
    end if;
  end if;
  det := coalesce(j->>'file_name', j->>'ref_text');
  perform public.log_it(act, tg_argv[0], coalesce(j->>'title', j->>'quarter'), det);
  return null;
end $$;
create trigger audit after insert or update or delete on public.meetings for each row execute function public.audit_row('اجتماع');
create trigger audit after insert or update or delete on public.activities for each row execute function public.audit_row('نشاط');
create trigger audit after insert or update or delete on public.documents for each row execute function public.audit_row('وثيقة');
create trigger audit after insert or update or delete on public.finance for each row execute function public.audit_row('تقرير مالي');
create trigger audit after insert or delete on public.attachments for each row execute function public.audit_row('مرفق');

-- ============ محرك التذكيرات ============
create function public.run_reminders() returns void language plpgsql security definer set search_path = '' as $$
declare t date := public.today_sa(); o public.org; r record; n int; base date; due date; q date;
begin
  select * into o from public.org; if not found then return; end if;
  for r in select * from public.documents where status = 'current' and due_date <= t + 90 loop
    n := r.due_date - t;
    insert into public.notifications(id, title, sub, level, go) values (
      'doc:' || r.id || ':' || r.due_date || ':' || case when n < 0 then 'x' when n <= 7 then '7' when n <= 30 then '30' else '90' end,
      case when n < 0 then case r.due_kind when 'review' then 'فات موعد مراجعة' else 'انتهى' end else case r.due_kind when 'review' then 'اقترب موعد مراجعة' else 'اقترب انتهاء' end end || ' «' || r.title || '»',
      'التاريخ: ' || r.due_date, case when n <= 7 then 'red' when n <= 30 then 'yellow' else 'green' end, 'vault')
    on conflict do nothing;
  end loop;
  if o.plan_closed_at is null then return; end if;
  base := (o.plan_closed_at at time zone 'Asia/Riyadh')::date;
  for r in select * from (values ('board',3,'اجتماع مجلس الإدارة'),('assembly',12,'اجتماع الجمعية العمومية'),('committee',3,'اجتماع اللجان')) v(k,m,ti) loop
    due := (coalesce((select max(date) from public.meetings where kind = r.k and status <> 'planned'), base) + make_interval(months => r.m))::date;
    if due - t <= 30 and not exists (select 1 from public.meetings where kind = r.k and status = 'planned' and date >= t) then
      insert into public.notifications(id, title, sub, level, go) values ('meet:' || r.k || ':' || due || case when due < t then ':x' else '' end, 'موعد ' || r.ti, 'يستحق في ' || due,
        case when due < t then 'red' else 'yellow' end, 'meetings') on conflict do nothing;
    end if;
  end loop;
  q := date_trunc('quarter', t)::date - 1;
  if q >= o.start_date and not exists (select 1 from public.finance where quarter = to_char(q, 'YYYY"-Q"Q')) then
    insert into public.notifications(id, title, sub, level, go) values ('fin:' || q, 'موعد التقرير المالي الربعي', 'الربع المنتهي في ' || q, 'yellow', 'finance') on conflict do nothing;
  end if;
end $$;
do $$ begin
  create extension if not exists pg_cron;
  perform cron.schedule('masar-reminders', '0 4 * * *', 'select public.run_reminders()'); -- 7 صباحاً بتوقيت الرياض
exception when others then raise notice 'pg_cron غير متاح، تُحدّث التذكيرات عند فتح التطبيق: %', sqlerrm;
end $$;

-- ============ الصلاحيات (RLS) ============
alter table public.org enable row level security;
alter table public.profiles enable row level security;
alter table public.steps enable row level security;
alter table public.step_reqs enable row level security;
alter table public.meetings enable row level security;
alter table public.documents enable row level security;
alter table public.activities enable row level security;
alter table public.finance enable row level security;
alter table public.attachments enable row level security;
alter table public.audit enable row level security;
alter table public.notifications enable row level security;

create policy r on public.org for select to authenticated using (public.is_member());
create policy r on public.profiles for select to authenticated using (id = auth.uid() or public.is_member());
create policy r on public.steps for select to authenticated using (public.is_member());
create policy r on public.step_reqs for select to authenticated using (public.is_member());
create policy r on public.audit for select to authenticated using (public.is_member());
create policy r on public.notifications for select to authenticated using (public.is_member());
create policy r on public.meetings for select to authenticated using (public.is_member());
create policy r on public.documents for select to authenticated using (public.is_member());
create policy r on public.activities for select to authenticated using (public.is_member());
create policy r on public.finance for select to authenticated using (public.is_member());
create policy r on public.attachments for select to authenticated using (public.is_member());

create policy w on public.meetings for insert to authenticated with check (public.my_role() in ('governance','exec'));
create policy u on public.meetings for update to authenticated using (public.my_role() in ('governance','exec')) with check (public.my_role() in ('governance','exec'));
create policy d on public.meetings for delete to authenticated using (public.my_role() in ('governance','exec'));
create policy w on public.documents for insert to authenticated with check (public.my_role() in ('governance','exec') and status = 'current' and version = 1);
create policy w on public.activities for insert to authenticated with check (public.my_role() in ('exec','finance'));
create policy u on public.activities for update to authenticated using (public.my_role() in ('exec','finance')) with check (public.my_role() in ('exec','finance'));
create policy d on public.activities for delete to authenticated using (public.my_role() in ('exec','finance'));
create policy w on public.finance for insert to authenticated with check (public.my_role() in ('finance','exec'));
create policy u on public.finance for update to authenticated using (public.my_role() in ('finance','exec')) with check (public.my_role() in ('finance','exec'));
create policy w on public.attachments for insert to authenticated with check (public.can_attach(owner_type, owner_id));
create policy d on public.attachments for delete to authenticated using (public.can_attach(owner_type, owner_id));

-- الزائر غير المسجّل لا ينفّذ سوى public_brand
revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.log_it from authenticated;
grant execute on function public.public_brand to anon;

-- ============ التخزين ============
insert into storage.buckets(id, name, public, file_size_limit) values ('attachments', 'attachments', false, 26214400) on conflict do nothing;
create policy masar_r on storage.objects for select to authenticated using (bucket_id = 'attachments' and public.is_member());
create policy masar_w on storage.objects for insert to authenticated with check (bucket_id = 'attachments' and public.can_attach(split_part(name,'/',1), split_part(name,'/',2)));
-- لا يُحذف ملف ما زال مرتبطاً بمرفق مسجّل
create policy masar_d on storage.objects for delete to authenticated using (bucket_id = 'attachments' and public.my_role() is not null
  and not exists (select 1 from public.attachments a where a.file_path = storage.objects.name));

-- ============ خطوات الخطة ============
insert into public.steps(id, ord, phase, title, roles) values
  ('s11', 1, 1, 'تأمين مقر للمنظمة', '{exec,governance}'),
  ('s12', 2, 1, 'استخراج العنوان الوطني', '{exec,governance}'),
  ('s13', 3, 1, 'فتح حساب التأمينات الاجتماعية', '{exec,governance,finance}'),
  ('s14', 4, 1, 'فتح الحساب البنكي', '{exec,finance}'),
  ('s21', 5, 2, 'بناء الهوية البصرية', '{exec}'),
  ('s22', 6, 2, 'إطلاق قنوات التواصل الاجتماعي', '{exec}'),
  ('s23', 7, 2, 'الموارد البشرية والهيكل التنظيمي والاستقطاب', '{exec,finance}'),
  ('s31', 8, 3, 'التحليلات (SWOT / PESTLE / الأثر)', '{exec,governance}'),
  ('s32', 9, 3, 'بناء التوجه الاستراتيجي', '{exec,governance}'),
  ('s41', 10, 4, 'تحويل الاستراتيجية إلى خطة تنفيذية', '{exec,finance}'),
  ('s42', 11, 4, 'إعداد الخطة التشغيلية', '{exec,finance}'),
  ('s43', 12, 4, 'الحزمة المكملة (المالية، المنح، الحوكمة، الاتصال)', '{exec,governance,finance}');
insert into public.step_reqs(step_id, key) values
  ('s11', 'license'), ('s11', 'lease'), ('s11', 'nawa'),
  ('s12', 'address'),
  ('s13', 'n700'), ('s13', 'gosi_auth'), ('s13', 'gosi'),
  ('s14', 'bank_auth'), ('s14', 'iban'),
  ('s21', 'brand'),
  ('s22', 'social'),
  ('s23', 'org_chart'), ('s23', 'jobs'), ('s23', 'hr_policy'),
  ('s31', 'workshops'), ('s31', 'analysis'),
  ('s32', 'strategy'), ('s32', 'kpis'),
  ('s41', 'initiatives'), ('s41', 'risks'),
  ('s42', 'op_plan'), ('s42', 'budget'),
  ('s43', 'fin_policy'), ('s43', 'gov_policy'), ('s43', 'grants'), ('s43', 'comms');
