-- KIRYL_MATH · 0002: серверные функции (security definer). Все критические действия проверяются здесь, а не в браузере.
create function audit(p_action text, p_entity text, p_id uuid, p_meta jsonb default null) returns void language sql security definer set search_path = public as
$$ insert into audit_log(actor, action, entity, entity_id, meta) values (auth.uid(), p_action, p_entity, p_id, p_meta) $$;

create function save_settings(p_tz text) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'forbidden'; end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then raise exception 'bad_timezone'; end if;
  update app_settings set timezone = p_tz, updated_at = now() where id = 1; perform audit('settings', 'app_settings', null, jsonb_build_object('tz', p_tz)); end $$;

-- Ученики
create function add_student(p_first text, p_last text, p_grade int, p_tg bigint, p_price numeric, p_note text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  insert into students(first_name, last_name, grade, telegram_id) values (trim(p_first), trim(p_last), p_grade, p_tg) returning id into sid;
  insert into student_private(student_id, lesson_price, note) values (sid, p_price, nullif(trim(coalesce(p_note, '')), ''));
  insert into notification_preferences(student_id) values (sid);
  perform audit('student_add', 'student', sid); return sid; end $$;

create function update_student(p_id uuid, p_first text, p_last text, p_grade int, p_tg bigint, p_price numeric, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare old_tg bigint; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  select telegram_id into old_tg from students where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  update students set first_name = trim(p_first), last_name = trim(p_last), grade = p_grade, telegram_id = p_tg, updated_at = now(),
    profile_id = case when old_tg = p_tg then profile_id else null end where id = p_id;   -- при смене Telegram ID привязка сбрасывается
  update student_private set lesson_price = p_price, note = nullif(trim(coalesce(p_note, '')), '') where student_id = p_id;   -- старые занятия хранят свой price_snapshot
  perform audit('student_update', 'student', p_id); end $$;

create function set_student_active(p_id uuid, p_active boolean) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'forbidden'; end if;
  update students set active = p_active, updated_at = now() where id = p_id; perform audit('student_active', 'student', p_id, jsonb_build_object('active', p_active)); end $$;

create function set_notification_pref(p_kind text, p_value boolean) returns void language plpgsql security definer set search_path = public as $$
declare sid uuid := my_student_id(); begin
  if sid is null then raise exception 'forbidden'; end if;
  insert into notification_preferences(student_id) values (sid) on conflict do nothing;
  if p_kind = 'lesson_reminder' then update notification_preferences set lesson_reminder = p_value where student_id = sid;
  elsif p_kind = 'new_test' then update notification_preferences set new_test = p_value where student_id = sid;
  else raise exception 'bad_kind'; end if; end $$;

-- Расписание
create function create_lessons(p_student uuid, p_date date, p_start time, p_end time, p_weeks int) returns int
language plpgsql security definer set search_path = public as $$
declare tz text := app_tz(); price numeric; sid uuid; lid uuid; i int; s timestamptz; e timestamptz; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_end <= p_start then raise exception 'bad_time'; end if;
  if p_weeks < 1 or p_weeks > 52 then raise exception 'bad_weeks'; end if;
  select sp.lesson_price into price from student_private sp join students st on st.id = sp.student_id where st.id = p_student and st.active;
  if price is null then raise exception 'student_not_found'; end if;
  if p_weeks > 1 then
    insert into schedule_series(student_id, weekday, start_time, end_time, starts_on, tz) values (p_student, extract(dow from p_date)::int, p_start, p_end, p_date, tz) returning id into sid; end if;
  for i in 0 .. p_weeks - 1 loop
    s := ((p_date + i * 7) + p_start) at time zone tz; e := ((p_date + i * 7) + p_end) at time zone tz;
    if exists (select 1 from lessons where status = 'scheduled' and tstzrange(starts_at, ends_at) && tstzrange(s, e)) then raise exception 'overlap:%', (p_date + i * 7); end if;
    insert into lessons(student_id, series_id, starts_at, ends_at) values (p_student, sid, s, e) returning id into lid;
    insert into lesson_finance(lesson_id, price_snapshot) values (lid, price);
  end loop;
  perform audit('lessons_create', 'student', p_student, jsonb_build_object('weeks', p_weeks, 'series', sid)); return p_weeks; end $$;

create function set_lesson_state(p_lesson uuid, p_action text) returns void language plpgsql security definer set search_path = public as $$
declare l lessons; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  select * into l from lessons where id = p_lesson for update;
  if not found then raise exception 'not_found'; end if;
  if l.status = 'cancelled' then raise exception 'lesson_cancelled'; end if;
  if p_action = 'cancel' then
    if l.conducted_at is not null then raise exception 'already_conducted'; end if;
    update lessons set status = 'cancelled', cancelled_at = now() where id = p_lesson;
    insert into lesson_exceptions(lesson_id, series_id, kind, reason) values (p_lesson, l.series_id, 'cancelled', 'single');
  elsif p_action in ('conduct', 'conduct_pay') then
    update lessons set conducted_at = coalesce(conducted_at, now()) where id = p_lesson;
    if p_action = 'conduct_pay' then update lesson_finance set paid_at = coalesce(paid_at, now()) where lesson_id = p_lesson; end if;
  elsif p_action = 'pay' then
    if l.conducted_at is null then raise exception 'not_conducted'; end if;
    update lesson_finance set paid_at = coalesce(paid_at, now()) where lesson_id = p_lesson;   -- повтор не меняет paid_at: доход не дублируется
  elsif p_action = 'unpay' then update lesson_finance set paid_at = null where lesson_id = p_lesson;
  else raise exception 'bad_action'; end if;
  perform audit('lesson_' || p_action, 'lesson', p_lesson); end $$;

create function cancel_series(p_series uuid) returns int language plpgsql security definer set search_path = public as $$
declare n int; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  with c as (update lessons set status = 'cancelled', cancelled_at = now() where series_id = p_series and starts_at > now() and conducted_at is null and status = 'scheduled' returning id)
  insert into lesson_exceptions(lesson_id, series_id, kind, reason) select id, p_series, 'cancelled', 'series' from c;
  get diagnostics n = row_count;
  update schedule_series set cancelled_at = now() where id = p_series;
  perform audit('series_cancel', 'series', p_series, jsonb_build_object('lessons', n)); return n; end $$;

-- Библиотека
create function folder_create(p_parent uuid, p_name text) returns uuid language plpgsql security definer set search_path = public as $$
declare id uuid; begin if not is_admin() then raise exception 'forbidden'; end if;
  insert into library_folders(parent_id, name) values (p_parent, trim(p_name)) returning library_folders.id into id; return id; end $$;
create function folder_rename(p_id uuid, p_name text) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'forbidden'; end if; update library_folders set name = trim(p_name) where id = p_id; end $$;
create function folder_move(p_id uuid, p_parent uuid) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'forbidden'; end if;
  if p_parent is not null and p_parent in (with recursive d as (select id from library_folders where id = p_id union all select f.id from library_folders f join d on f.parent_id = d.id) select id from d) then raise exception 'folder_cycle'; end if;
  update library_folders set parent_id = p_parent where id = p_id; end $$;
create function folder_delete(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'forbidden'; end if;
  if exists (select 1 from library_folders where parent_id = p_id) or exists (select 1 from tests where folder_id = p_id and deleted_at is null) then raise exception 'folder_not_empty'; end if;
  update tests set folder_id = null where folder_id = p_id;
  delete from library_folders where id = p_id; end $$;
create function test_move(p_test uuid, p_folder uuid) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'forbidden'; end if; update tests set folder_id = p_folder where id = p_test; end $$;
create function test_rename(p_test uuid, p_title text) returns void language plpgsql security definer set search_path = public as $$
begin if not is_admin() then raise exception 'forbidden'; end if; update tests set title = trim(p_title) where id = p_test; end $$;
create function test_delete(p_test uuid) returns void language plpgsql security definer set search_path = public as $$   -- мягкое удаление: история и результаты сохраняются
begin if not is_admin() then raise exception 'forbidden'; end if; update tests set deleted_at = now() where id = p_test; perform audit('test_delete', 'test', p_test); end $$;

-- Импорт теста: вопросы (без ключей) и ключи приходят раздельно; ключи хранятся только в test_keys
create function import_test(p_key text, p_meta jsonb, p_questions jsonb, p_keys jsonb, p_folder uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int; i int; q jsonb; k jsonb; content jsonb; h text; t tests; vid uuid; ver int; folder uuid := p_folder; g int := nullif(p_meta->>'grade', '')::int; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if jsonb_typeof(p_questions) <> 'array' or jsonb_typeof(p_keys) <> 'array' then raise exception 'bad_test'; end if;
  n := jsonb_array_length(p_questions);
  if n < 1 or n > 200 or n <> jsonb_array_length(p_keys) then raise exception 'bad_test'; end if;
  for i in 0 .. n - 1 loop
    q := p_questions -> i; k := p_keys -> i;
    if q->>'id' is distinct from k->>'id' or q->>'type' is distinct from k->>'type' or coalesce(q->>'text', '') = '' then raise exception 'bad_test:%', i + 1; end if;
    if q->>'type' in ('single', 'multiple') then
      if jsonb_typeof(k->'correct') <> 'array' or jsonb_array_length(k->'correct') < 1 or (q->>'type' = 'single' and jsonb_array_length(k->'correct') <> 1)
         or exists (select 1 from jsonb_array_elements_text(k->'correct') c where c not in (select o->>'id' from jsonb_array_elements(q->'options') o)) then raise exception 'bad_test:%', i + 1; end if;
    elsif q->>'type' = 'number' then if jsonb_typeof(k->'value') <> 'number' then raise exception 'bad_test:%', i + 1; end if;
    else raise exception 'bad_test:%', i + 1; end if;
  end loop;
  content := jsonb_build_object('title', p_meta->>'title', 'subject', p_meta->>'subject', 'grade', g, 'topic', p_meta->>'topic', 'description', p_meta->>'description',
    'duration_min', (p_meta->>'duration_min')::int, 'show_answers', (p_meta->>'show_answers')::boolean, 'questions', p_questions);
  h := md5((content || jsonb_build_object('keys', p_keys))::text);
  if folder is null and g is not null then select id into folder from library_folders where parent_id is null and lower(name) = g || ' класс'; end if;
  select * into t from tests where source_key = p_key for update;
  if not found then
    insert into tests(source_key, title, subject, grade, topic, description, folder_id, questions_count, duration_min, show_answers)
    values (p_key, p_meta->>'title', coalesce(p_meta->>'subject', 'Математика'), g, p_meta->>'topic', p_meta->>'description', folder, n, (p_meta->>'duration_min')::int, (p_meta->>'show_answers')::boolean) returning * into t;
    ver := 1;
  else
    select content_hash into h from test_versions where test_id = t.id and version = t.current_version and content_hash = h;
    if found then update tests set deleted_at = null where id = t.id; return jsonb_build_object('test_id', t.id, 'version', t.current_version, 'new_version', false); end if;
    h := md5((content || jsonb_build_object('keys', p_keys))::text); ver := t.current_version + 1;
    update tests set title = p_meta->>'title', subject = coalesce(p_meta->>'subject', 'Математика'), grade = g, topic = p_meta->>'topic', description = p_meta->>'description',
      questions_count = n, duration_min = (p_meta->>'duration_min')::int, show_answers = (p_meta->>'show_answers')::boolean, current_version = ver, deleted_at = null where id = t.id;
  end if;
  insert into test_versions(test_id, version, content, content_hash) values (t.id, ver, content, h) returning id into vid;
  insert into test_keys(version_id, answer_key) values (vid, p_keys);
  perform audit('test_import', 'test', t.id, jsonb_build_object('version', ver));
  return jsonb_build_object('test_id', t.id, 'version', ver, 'new_version', ver > 1); end $$;

-- Назначения и прохождение
create function assign_test(p_test uuid, p_student uuid, p_due timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare aid uuid; vid uuid; t tests; wants boolean; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_due <= now() then raise exception 'due_in_past'; end if;
  select * into t from tests where id = p_test and deleted_at is null; if not found then raise exception 'not_found'; end if;
  if not exists (select 1 from students where id = p_student and active) then raise exception 'student_not_found'; end if;
  select id into vid from test_versions where test_id = p_test and version = t.current_version;
  insert into test_assignments(test_id, test_version_id, student_id, due_at) values (p_test, vid, p_student, p_due) returning id into aid;   -- (test, student) уникальны
  select coalesce((select new_test from notification_preferences where student_id = p_student), true) into wants;
  if wants then insert into notification_jobs(student_id, kind, payload, dedupe_key) values (p_student, 'new_test', jsonb_build_object('title', t.title, 'due_at', p_due), 'newtest:' || aid) on conflict do nothing; end if;
  perform audit('test_assign', 'assignment', aid, jsonb_build_object('student', p_student)); return aid; end $$;

create function start_attempt(p_assignment uuid) returns timestamptz language plpgsql security definer set search_path = public as $$
declare s timestamptz; begin
  update test_assignments set started_at = coalesce(started_at, now()) where id = p_assignment and student_id = my_student_id() and status = 'assigned' and now() < grace_end(due_at) returning started_at into s;
  if not found then raise exception 'not_available'; end if; return s; end $$;

create function to_num(p text) returns numeric language plpgsql immutable as $$
begin return replace(translate(trim(p), '−– ', '--'), ',', '.')::numeric; exception when others then return null; end $$;

create function submit_attempt(p_assignment uuid, p_answers jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a test_assignments; k jsonb; q jsonb; ans jsonb; ok boolean; good int := 0; n int; i int; aid uuid; dur int; begin
  select * into a from test_assignments where id = p_assignment and student_id = my_student_id() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status = 'completed' then raise exception 'already_completed'; end if;
  if now() >= grace_end(a.due_at) then raise exception 'expired'; end if;
  if jsonb_typeof(p_answers) <> 'object' then raise exception 'bad_answers'; end if;
  select answer_key into k from test_keys where version_id = a.test_version_id; n := jsonb_array_length(k);
  dur := greatest(0, extract(epoch from now() - coalesce(a.started_at, now()))::int);
  insert into test_attempts(assignment_id, started_at, duration_sec, correct, total) values (p_assignment, coalesce(a.started_at, now()), dur, 0, n) returning id into aid;
  for i in 0 .. n - 1 loop
    q := k -> i; ans := p_answers -> (q->>'id'); ok := false;
    if ans is not null and jsonb_typeof(ans) <> 'null' then
      if q->>'type' = 'number' then
        ok := to_num(ans #>> '{}') is not null and abs(to_num(ans #>> '{}') - (q->>'value')::numeric) <= coalesce((q->>'tolerance')::numeric, 0);
      elsif jsonb_typeof(ans) = 'array' then
        ok := (select coalesce(jsonb_agg(x order by x), '[]') from jsonb_array_elements_text(ans) x) = (select coalesce(jsonb_agg(x order by x), '[]') from jsonb_array_elements_text(q->'correct') x);
      end if;
    end if;
    if ok then good := good + 1; end if;
    insert into test_answers(attempt_id, question_id, answer, is_correct) values (aid, q->>'id', case when jsonb_typeof(ans) = 'null' then null else ans end, ok);
  end loop;
  update test_attempts set correct = good where id = aid;
  update test_assignments set status = 'completed', completed_at = now() where id = p_assignment;
  perform audit('test_submit', 'assignment', p_assignment, jsonb_build_object('correct', good, 'total', n));
  return jsonb_build_object('correct', good, 'total', n); end $$;

create function get_attempt_review(p_assignment uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare a test_assignments; allowed boolean; k jsonb; res jsonb; begin
  select * into a from test_assignments where id = p_assignment and (student_id = my_student_id() or is_admin());
  if not found or a.status <> 'completed' then raise exception 'not_found'; end if;
  select show_answers or is_admin() into allowed from tests where id = a.test_id;
  if not allowed then return jsonb_build_object('allowed', false, 'items', '[]'::jsonb); end if;
  select answer_key into k from test_keys where version_id = a.test_version_id;
  select jsonb_agg(jsonb_build_object('id', ta.question_id, 'my', ta.answer, 'ok', ta.is_correct, 'key', (select x from jsonb_array_elements(k) x where x->>'id' = ta.question_id))) into res
    from test_answers ta join test_attempts t on t.id = ta.attempt_id where t.assignment_id = p_assignment;
  return jsonb_build_object('allowed', true, 'items', coalesce(res, '[]'::jsonb)); end $$;

-- Уведомления (вызываются только серверной функцией notify-dispatch с service_role)
create function enqueue_lesson_reminders() returns int language plpgsql security definer set search_path = public as $$
declare n int; begin
  insert into notification_jobs(student_id, kind, payload, dedupe_key)
  select l.student_id, 'lesson_reminder', jsonb_build_object('starts_at', l.starts_at), 'lesson:' || l.id from lessons l
  join students st on st.id = l.student_id and st.active left join notification_preferences np on np.student_id = l.student_id
  where l.status = 'scheduled' and l.conducted_at is null and l.starts_at between now() + interval '50 minutes' and now() + interval '70 minutes' and coalesce(np.lesson_reminder, true)
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count; return n; end $$;

create function claim_notification_jobs(p_limit int) returns table(job_id uuid, kind text, payload jsonb, telegram_id bigint) language plpgsql security definer set search_path = public as $$
begin return query
  with c as (select j0.id from notification_jobs j0 where j0.status = 'pending' and j0.send_at <= now() and j0.attempts < 3 order by j0.send_at limit p_limit for update skip locked)
  update notification_jobs j set attempts = j.attempts + 1 from c where j.id = c.id
  returning j.id, j.kind, j.payload, (select s.telegram_id from students s where s.id = j.student_id); end $$;

create function finish_notification_job(p_id uuid, p_ok boolean, p_retry boolean, p_err text) returns void language sql security definer set search_path = public as $$
  update notification_jobs set status = case when p_ok then 'sent' when p_retry and attempts < 3 then 'pending' else 'failed' end,
    sent_at = case when p_ok then now() else sent_at end, last_error = left(p_err, 300), send_at = case when p_ok then send_at else now() + attempts * interval '5 minutes' end where id = p_id $$;

-- Резервное копирование (только service_role, вызывается из Edge Functions после проверки роли admin)
create function backup_tables() returns text[] language sql immutable as $$ select array['app_settings','students','student_private','schedule_series','lessons','lesson_finance','lesson_exceptions','library_folders','tests','test_versions','test_keys','test_assignments','test_attempts','test_answers','notification_preferences','notification_jobs','audit_log'] $$;

create function backup_dump() returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; r jsonb; res jsonb := '{}'; begin
  foreach t in array backup_tables() loop
    execute format('select coalesce(jsonb_agg(to_jsonb(x) %s), ''[]''::jsonb) from %I x', case when t = 'students' then '|| ''{"profile_id": null}''::jsonb' else '' end, t) into r;   -- привязки к аккаунтам не копируются: восстановятся при входе
    res := res || jsonb_build_object(t, r);
  end loop; return res; end $$;

create function restore_from_dump(p_dump jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; counts jsonb := '{}'; n int; begin
  foreach t in array backup_tables() loop
    if jsonb_typeof(p_dump -> t) is distinct from 'array' then raise exception 'bad_dump:%', t; end if; end loop;
  truncate app_settings, students, student_private, schedule_series, lessons, lesson_finance, lesson_exceptions, library_folders, tests, test_versions, test_keys,
    test_assignments, test_attempts, test_answers, notification_preferences, notification_jobs, audit_log cascade;
  foreach t in array backup_tables() loop
    execute format('insert into %I select * from jsonb_populate_recordset(null::%I, $1)', t, t) using p_dump -> t;
    get diagnostics n = row_count; counts := counts || jsonb_build_object(t, n);
  end loop;
  insert into audit_log(action, entity) values ('backup_restore', 'backup'); return counts; end $$;

-- Права на функции: по умолчанию никому; клиенту — только нужные
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function is_admin(), my_student_id(), app_tz(), grace_end(timestamptz) to authenticated;
grant execute on function save_settings(text), add_student(text,text,int,bigint,numeric,text), update_student(uuid,text,text,int,bigint,numeric,text), set_student_active(uuid,boolean),
  set_notification_pref(text,boolean), create_lessons(uuid,date,time,time,int), set_lesson_state(uuid,text), cancel_series(uuid),
  folder_create(uuid,text), folder_rename(uuid,text), folder_move(uuid,uuid), folder_delete(uuid), test_move(uuid,uuid), test_rename(uuid,text), test_delete(uuid),
  import_test(text,jsonb,jsonb,jsonb,uuid), assign_test(uuid,uuid,timestamptz), start_attempt(uuid), submit_attempt(uuid,jsonb), get_attempt_review(uuid) to authenticated;
-- audit, to_num, enqueue_lesson_reminders, claim_notification_jobs, finish_notification_job, backup_tables, backup_dump, restore_from_dump — только service_role
