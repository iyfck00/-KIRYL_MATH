-- KIRYL_MATH · 0001: таблицы, ограничения, индексы, RLS. Для чистого проекта Supabase.
-- Время везде хранится в timestamptz (UTC); часовой пояс приложения лежит в app_settings.timezone.

create table app_settings (id int primary key default 1 check (id = 1), timezone text not null default 'Europe/Minsk', updated_at timestamptz not null default now());
insert into app_settings default values;

create table profiles (id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin','student')), telegram_id bigint unique not null, created_at timestamptz not null default now());

create table students (id uuid primary key default gen_random_uuid(), profile_id uuid unique references profiles(id) on delete set null,
  first_name text not null check (length(trim(first_name)) > 0), last_name text not null check (length(trim(last_name)) > 0),
  grade int not null check (grade between 1 and 11), telegram_id bigint unique not null check (telegram_id > 0),
  active boolean not null default true, created_at timestamptz not null default now(), updated_at timestamptz not null default now());
create table student_private (student_id uuid primary key references students(id) on delete restrict,
  lesson_price numeric(10,2) not null check (lesson_price >= 0), note text);      -- цена и заметка видны только admin

create table schedule_series (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete restrict,
  weekday int not null check (weekday between 0 and 6), start_time time not null, end_time time not null, starts_on date not null,
  tz text not null, cancelled_at timestamptz, created_at timestamptz not null default now(), check (end_time > start_time));
create table lessons (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete restrict,
  series_id uuid references schedule_series(id) on delete restrict, starts_at timestamptz not null, ends_at timestamptz not null,
  status text not null default 'scheduled' check (status in ('scheduled','cancelled')), conducted_at timestamptz, cancelled_at timestamptz,
  created_at timestamptz not null default now(), check (ends_at > starts_at), check (status <> 'cancelled' or conducted_at is null));
create index lessons_student_start on lessons (student_id, starts_at);
create index lessons_start on lessons (starts_at);
create index lessons_series on lessons (series_id);
create table lesson_exceptions (id uuid primary key default gen_random_uuid(), lesson_id uuid not null references lessons(id) on delete restrict,
  series_id uuid references schedule_series(id) on delete restrict, kind text not null check (kind in ('cancelled')), reason text, created_at timestamptz not null default now());
create table lesson_finance (lesson_id uuid primary key references lessons(id) on delete restrict,
  price_snapshot numeric(10,2) not null check (price_snapshot >= 0), paid_at timestamptz);   -- цена фиксируется при создании занятия

create table library_folders (id uuid primary key default gen_random_uuid(), parent_id uuid references library_folders(id) on delete restrict,
  name text not null check (length(trim(name)) > 0), created_at timestamptz not null default now());
create unique index library_folders_unique_name on library_folders (coalesce(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));
insert into library_folders(name) select g || ' класс' from generate_series(5, 11) g;

create table tests (id uuid primary key default gen_random_uuid(), source_key text unique not null check (source_key ~ '^[a-z0-9][a-z0-9._-]{2,80}$'),
  title text not null, subject text not null default 'Математика', grade int check (grade between 1 and 11), topic text, description text,
  folder_id uuid references library_folders(id) on delete set null, questions_count int not null check (questions_count > 0),
  duration_min int not null default 20 check (duration_min > 0), show_answers boolean not null default true,
  current_version int not null default 1, deleted_at timestamptz, created_at timestamptz not null default now());
create table test_versions (id uuid primary key default gen_random_uuid(), test_id uuid not null references tests(id) on delete restrict,
  version int not null, content jsonb not null, content_hash text not null, created_at timestamptz not null default now(), unique (test_id, version));
create table test_keys (version_id uuid primary key references test_versions(id) on delete restrict, answer_key jsonb not null);   -- ключи только для admin

create table test_assignments (id uuid primary key default gen_random_uuid(), test_id uuid not null references tests(id) on delete restrict,
  test_version_id uuid not null references test_versions(id) on delete restrict, student_id uuid not null references students(id) on delete restrict,
  assigned_at timestamptz not null default now(), due_at timestamptz not null, status text not null default 'assigned' check (status in ('assigned','completed')),
  started_at timestamptz, completed_at timestamptz, unique (test_id, student_id));
create index assignments_student on test_assignments (student_id, status);
create table test_attempts (id uuid primary key default gen_random_uuid(), assignment_id uuid unique not null references test_assignments(id) on delete restrict,
  started_at timestamptz not null, finished_at timestamptz not null default now(), duration_sec int not null check (duration_sec >= 0),
  correct int not null check (correct >= 0), total int not null check (total > 0), check (correct <= total));
create table test_answers (attempt_id uuid not null references test_attempts(id) on delete restrict, question_id text not null,
  answer jsonb, is_correct boolean not null, primary key (attempt_id, question_id));

create table notification_preferences (student_id uuid primary key references students(id) on delete restrict,
  lesson_reminder boolean not null default true, new_test boolean not null default true);
create table notification_jobs (id uuid primary key default gen_random_uuid(), student_id uuid not null references students(id) on delete restrict,
  kind text not null check (kind in ('lesson_reminder','new_test')), payload jsonb not null default '{}', dedupe_key text unique not null,
  send_at timestamptz not null default now(), status text not null default 'pending' check (status in ('pending','sent','failed')),
  attempts int not null default 0, last_error text, sent_at timestamptz);
create index notification_jobs_due on notification_jobs (status, send_at);
create table audit_log (id uuid primary key default gen_random_uuid(), at timestamptz not null default now(), actor uuid,
  action text not null, entity text not null, entity_id uuid, meta jsonb);
create index audit_entity on audit_log (entity, entity_id);
create table backup_records (id uuid primary key default gen_random_uuid(), kind text not null check (kind in ('manual','snapshot')),
  created_by uuid, created_at timestamptz not null default now(), size_bytes bigint, sha256 text, format_version int, counts jsonb, storage_path text);

-- Защита данных на уровне БД
create function lesson_finance_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.price_snapshot is distinct from new.price_snapshot then raise exception 'price_snapshot_immutable'; end if;
  if new.paid_at is not null and (tg_op = 'INSERT' or old.paid_at is distinct from new.paid_at) then
    if not exists (select 1 from lessons where id = new.lesson_id and status = 'scheduled' and conducted_at is not null) then
      raise exception 'cannot_pay_unconducted_or_cancelled'; end if;
  end if;
  return new; end $$;
create trigger lesson_finance_guard before insert or update on lesson_finance for each row execute function lesson_finance_guard();
create function immutable_rows() returns trigger language plpgsql as $$ begin raise exception 'immutable'; end $$;
create trigger test_versions_immutable before update or delete on test_versions for each row execute function immutable_rows();
create trigger test_keys_immutable before update or delete on test_keys for each row execute function immutable_rows();

create function is_admin() returns boolean language sql stable security definer set search_path = public as
$$ select exists (select 1 from profiles where id = auth.uid() and role = 'admin') $$;
create function my_student_id() returns uuid language sql stable security definer set search_path = public as
$$ select id from students where profile_id = auth.uid() and active $$;
create function app_tz() returns text language sql stable security definer set search_path = public as $$ select timezone from app_settings where id = 1 $$;
-- Конец семидневного льготного периода: дедлайн + 7 календарных дней по местному времени приложения. Ровно в этот момент задание уже недоступно.
create function grace_end(p_due timestamptz) returns timestamptz language sql stable security definer set search_path = public as
$$ select ((p_due at time zone app_tz()) + interval '7 days') at time zone app_tz() $$;

-- RLS: включена везде; admin — всё; ученик — только своё и только чтение (изменения идут через серверные функции)
do $$ declare t text; begin
  foreach t in array array['app_settings','profiles','students','student_private','schedule_series','lessons','lesson_exceptions','lesson_finance','library_folders','tests','test_versions','test_keys','test_assignments','test_attempts','test_answers','notification_preferences','notification_jobs','audit_log','backup_records'] loop
    execute format('alter table %I enable row level security', t);
    execute format('create policy admin_all on %I for all using (is_admin()) with check (is_admin())', t);
  end loop; end $$;
create policy read_all on app_settings for select using (auth.uid() is not null);
create policy own on profiles for select using (id = auth.uid());
create policy own on students for select using (profile_id = auth.uid());
create policy own on lessons for select using (student_id = my_student_id());
create policy own on lesson_exceptions for select using (exists (select 1 from lessons l where l.id = lesson_id and l.student_id = my_student_id()));
create policy own on test_assignments for select using (student_id = my_student_id() and (status = 'completed' or now() < grace_end(due_at)));
create policy own on tests for select using (exists (select 1 from test_assignments a where a.test_id = tests.id and a.student_id = my_student_id()));
create policy own on test_versions for select using (exists (select 1 from test_assignments a where a.test_version_id = test_versions.id and a.student_id = my_student_id()));
create policy own on test_attempts for select using (exists (select 1 from test_assignments a where a.id = assignment_id and a.student_id = my_student_id()));
create policy own on test_answers for select using (exists (select 1 from test_attempts t join test_assignments a on a.id = t.assignment_id where t.id = attempt_id and a.student_id = my_student_id()));
create policy own_read on notification_preferences for select using (student_id = my_student_id());
-- test_keys, student_private, lesson_finance, library_folders, notification_jobs, audit_log, backup_records: ученику недоступны (только admin_all)

insert into storage.buckets (id, name, public) values ('materials','materials',false), ('backups','backups',false) on conflict do nothing;
create policy storage_admin on storage.objects for all using (bucket_id in ('materials','backups') and is_admin()) with check (bucket_id in ('materials','backups') and is_admin());
