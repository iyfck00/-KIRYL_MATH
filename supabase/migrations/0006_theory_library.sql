-- KIRYL_MATH · 0006: библиотека теории с наследуемым доступом и приватными файлами.
-- Доступ ученика проверяется на каждом чтении папки, файла и Storage-объекта.

create table public.theory_folders (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references public.theory_folders(id) on delete restrict deferrable initially deferred,
  name text not null check (length(trim(name)) between 1 and 100),
  created_at timestamptz not null default now()
);
create unique index theory_folders_unique_name
  on public.theory_folders (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
create index theory_folders_parent on public.theory_folders(parent_id);

create table public.theory_files (
  id uuid primary key default gen_random_uuid(),
  folder_id uuid not null references public.theory_folders(id) on delete restrict,
  title text not null check (length(trim(title)) between 1 and 160),
  file_name text not null check (length(trim(file_name)) between 1 and 255),
  mime_type text not null check (mime_type in (
    'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain',
    'application/msword', 'application/vnd.ms-powerpoint', 'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  )),
  size_bytes bigint not null check (size_bytes between 1 and 52428800),
  storage_path text not null unique check (storage_path like 'theory/%'),
  created_by uuid,
  created_at timestamptz not null default now()
);
create index theory_files_folder_created on public.theory_files(folder_id, created_at desc);

create table public.theory_access (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students(id) on delete cascade,
  folder_id uuid not null references public.theory_folders(id) on delete cascade,
  granted_by uuid,
  granted_at timestamptz not null default now(),
  unique(student_id, folder_id)
);
create index theory_access_folder on public.theory_access(folder_id);
create index theory_access_student on public.theory_access(student_id);

alter table public.theory_folders enable row level security;
alter table public.theory_files enable row level security;
alter table public.theory_access enable row level security;

create or replace function public.student_can_access_theory_folder(p_folder uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive ancestors(id, parent_id) as (
    select f.id, f.parent_id from public.theory_folders f where f.id = p_folder
    union all
    select parent.id, parent.parent_id
    from public.theory_folders parent join ancestors child on child.parent_id = parent.id
  )
  select exists (
    select 1 from public.theory_access a
    join ancestors x on x.id = a.folder_id
    where a.student_id = public.my_student_id()
  );
$$;

-- Родительские папки прямого доступа видны как навигационный путь,
-- но их соседние папки и файлы остаются скрытыми без собственного разрешения.
create or replace function public.student_can_view_theory_folder(p_folder uuid)
returns boolean language sql stable security definer set search_path = public as $$
  with recursive descendants(id) as (
    select f.id from public.theory_folders f where f.id = p_folder
    union all
    select child.id from public.theory_folders child join descendants parent on child.parent_id = parent.id
  )
  select public.student_can_access_theory_folder(p_folder)
    or exists (
      select 1 from public.theory_access a
      join descendants d on d.id = a.folder_id
      where a.student_id = public.my_student_id()
    );
$$;

create or replace function public.prevent_theory_folder_cycle()
returns trigger language plpgsql set search_path = public as $$
declare has_cycle boolean;
begin
  if new.parent_id is null then return new; end if;
  if new.id is not null and new.parent_id = new.id then raise exception 'theory_folder_cycle'; end if;
  with recursive descendants(id) as (
    select new.id
    union all
    select f.id from public.theory_folders f join descendants d on f.parent_id = d.id
    where new.id is not null
  )
  select exists(select 1 from descendants where id = new.parent_id) into has_cycle;
  if has_cycle then raise exception 'theory_folder_cycle'; end if;
  return new;
end;
$$;
create trigger theory_folder_cycle_guard before insert or update of parent_id on public.theory_folders
for each row execute function public.prevent_theory_folder_cycle();

create policy theory_folders_admin_all on public.theory_folders
  for all using (public.is_admin()) with check (public.is_admin());
create policy theory_folders_student_read on public.theory_folders
  for select using (public.student_can_view_theory_folder(id));
create policy theory_files_admin_all on public.theory_files
  for all using (public.is_admin()) with check (public.is_admin());
create policy theory_files_student_read on public.theory_files
  for select using (public.student_can_access_theory_folder(folder_id));
create policy theory_access_admin_all on public.theory_access
  for all using (public.is_admin()) with check (public.is_admin());

-- GRANT нужен PostgREST; фактические строки по-прежнему ограничивает RLS.
grant select, insert, update, delete on public.theory_folders, public.theory_files, public.theory_access to authenticated;
grant all privileges on public.theory_folders, public.theory_files, public.theory_access to service_role;
revoke all on function public.student_can_access_theory_folder(uuid), public.student_can_view_theory_folder(uuid) from public, anon;
grant execute on function public.student_can_access_theory_folder(uuid), public.student_can_view_theory_folder(uuid) to authenticated, service_role;
revoke all on function public.prevent_theory_folder_cycle() from public, anon;
grant execute on function public.prevent_theory_folder_cycle() to authenticated, service_role;

-- Материалы хранятся в закрытом бакете. Администратор загружает/удаляет,
-- ученик может читать только объекты, связанные с доступными ему файлами.
update storage.buckets
set public = false,
    file_size_limit = 52428800,
    allowed_mime_types = array[
      'application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'text/plain',
      'application/msword', 'application/vnd.ms-powerpoint', 'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    ]
where id = 'materials';

drop policy if exists theory_student_download on storage.objects;
create policy theory_student_download on storage.objects for select to authenticated
using (
  bucket_id = 'materials'
  and exists (
    select 1 from public.theory_files f
    where f.storage_path = name
      and public.student_can_access_theory_folder(f.folder_id)
  )
);

-- Расширяем резервное копирование новыми таблицами. Старые ZIP v1 остаются совместимыми
-- на уровне Edge Function: при восстановлении им добавляются пустые массивы теории.
create or replace function public.backup_tables()
returns text[] language sql immutable as $$
  select array[
    'app_settings','students','student_private','schedule_series','lessons','lesson_finance','lesson_exceptions',
    'library_folders','tests','test_versions','test_keys','test_assignments','test_attempts','test_answers',
    'notification_preferences','notification_jobs','audit_log',
    'theory_folders','theory_files','theory_access'
  ]
$$;

create or replace function public.backup_dump()
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; r jsonb; res jsonb := '{}'; begin
  foreach t in array public.backup_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) %s), ''[]''::jsonb) from %I x',
      case when t = 'students' then '|| ''{"profile_id": null}''::jsonb' else '' end, t) into r;
    res := res || jsonb_build_object(t, r);
  end loop;
  return res;
end;
$$;

create or replace function public.restore_from_dump(p_dump jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; counts jsonb := '{}'; n int; begin
  foreach t in array public.backup_tables() loop
    if jsonb_typeof(p_dump -> t) is distinct from 'array' then raise exception 'bad_dump:%', t; end if;
  end loop;
  truncate public.app_settings, public.students, public.student_private, public.schedule_series,
    public.lessons, public.lesson_finance, public.lesson_exceptions, public.library_folders,
    public.tests, public.test_versions, public.test_keys, public.test_assignments,
    public.test_attempts, public.test_answers, public.notification_preferences,
    public.notification_jobs, public.audit_log, public.theory_access, public.theory_files,
    public.theory_folders cascade;
  set constraints all deferred;
  foreach t in array public.backup_tables() loop
    execute format('insert into %I select * from jsonb_populate_recordset(null::%I, $1)', t, t)
      using p_dump -> t;
    get diagnostics n = row_count;
    counts := counts || jsonb_build_object(t, n);
  end loop;
  insert into public.audit_log(action, entity) values ('backup_restore', 'backup');
  return counts;
end;
$$;

comment on table public.theory_access is 'Прямые права доступа; доступ к дочерним папкам вычисляется по цепочке родителей.';
