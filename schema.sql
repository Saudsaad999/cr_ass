-- مسار 100: تحديث قاعدة سبق تجهيزها. آمن للتكرار، ولا يحذف أي بيانات.
-- الصقه كاملاً في Supabase > SQL Editor ثم Run.

do $$ begin
  if to_regclass('public.steps') is null or to_regclass('public.step_reqs') is null or to_regclass('public.attachments') is null
     or not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'org' and column_name = 'is_family_fund') then
    raise exception 'جدول org الموجود ليس من مسار 100. لم يتغير شيء. استخدم مشروع Supabase جديداً.';
  end if;
end $$;

alter table public.org add column if not exists applied_at date;
alter table public.org alter column start_date drop not null;
alter table public.attachments drop constraint if exists attachments_owner_type_check;
alter table public.attachments add constraint attachments_owner_type_check
  check (owner_type in ('pre','step','meeting','activity','document','finance'));

create or replace function public.prev_done(p_id text) returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.org where start_date is not null)
   and not exists (select 1 from public.steps p, public.steps s where s.id = p_id and p.ord = s.ord - 1 and p.status <> 'approved') $$;

create or replace function public.can_attach(p_type text, p_id text) returns boolean language plpgsql stable security definer set search_path = '' as $$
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

create or replace function public.save_org(p jsonb) returns void language plpgsql security definer set search_path = '' as $$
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

create or replace function public.open_early(p_id text, p_reason text) returns void language plpgsql security definer set search_path = '' as $$
declare s public.steps;
begin
  if public.my_role() is distinct from 'board' then raise exception 'الفتح الاستثنائي لمجلس الإدارة فقط.'; end if;
  if not exists (select 1 from public.org where start_date is not null) then raise exception 'سجّل الترخيص أولاً.'; end if;
  if coalesce(trim(p_reason),'') = '' then raise exception 'اكتب سبب الفتح الاستثنائي.'; end if;
  update public.steps set early_reason = p_reason where id = p_id and status = 'open' and early_reason is null returning * into s;
  if not found then raise exception 'لا يمكن فتح هذه الخطوة.'; end if;
  perform public.log_it('فتح استثنائي', 'خطوة', s.title, p_reason);
end $$;

-- حسابات سُجّلت قبل تجهيز القاعدة: الأقدم يصبح المسؤول إن لم يوجد مسؤول
insert into public.profiles(id, email, full_name)
  select id, email, coalesce(raw_user_meta_data->>'full_name', '') from auth.users on conflict (id) do nothing;
update public.profiles set is_admin = true, role = coalesce(role, 'exec')
  where not exists (select 1 from public.profiles where is_admin)
    and id = (select id from auth.users order by created_at limit 1);

notify pgrst, 'reload schema';

select 'القاعدة جاهزة' as "الحالة", (select count(*) from public.steps) as "الخطوات (12)",
       coalesce((select email from public.profiles where is_admin order by created_at limit 1), 'أول من يسجّل') as "المسؤول",
       coalesce((select name from public.org), 'لم يُدخل بعد') as "الجمعية";
