-- KIRYL_MATH · 0009: final project features.
-- Additive migration: preserves existing students, lessons, payments, assignments and results.

-- Reschedule one lesson without changing its recurring series.
create or replace function public.move_lesson(p_lesson uuid, p_date date, p_start time, p_end time)
returns void language plpgsql security definer set search_path = public as $$
declare l public.lessons; tz text := public.app_tz(); s timestamptz; e timestamptz;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_date is null or p_start is null or p_end is null or p_end <= p_start then raise exception 'bad_time'; end if;
  perform pg_advisory_xact_lock(721834761);
  select * into l from public.lessons where id = p_lesson for update;
  if not found then raise exception 'not_found'; end if;
  if l.status <> 'scheduled' or l.conducted_at is not null then raise exception 'lesson_not_movable'; end if;
  s := (p_date + p_start) at time zone tz; e := (p_date + p_end) at time zone tz;
  if s <= now() then raise exception 'lesson_time_in_past'; end if;
  if exists (select 1 from public.lessons x where x.id <> p_lesson and x.status = 'scheduled' and tstzrange(x.starts_at,x.ends_at) && tstzrange(s,e)) then raise exception 'overlap'; end if;
  update public.lessons set starts_at = s, ends_at = e where id = p_lesson;
  if l.starts_at is distinct from s then
    update public.notification_jobs
      set status = 'failed', locked_at = null, last_error = 'lesson_rescheduled'
      where student_id = l.student_id and kind = 'lesson_reminder'
        and dedupe_key like 'lesson:' || p_lesson::text || ':%' and status = 'pending';
    insert into public.notification_jobs(student_id,kind,payload,dedupe_key,send_at)
      select l.student_id,'lesson_reminder',jsonb_build_object('starts_at',s),
        'lesson:' || p_lesson::text || ':' || extract(epoch from s)::bigint::text,
        greatest(now(),s - interval '1 hour')
      from public.students st
      left join public.notification_preferences np on np.student_id = st.id
      where st.id = l.student_id and st.active and coalesce(np.lesson_reminder,true)
      on conflict (dedupe_key) do update
        set payload = excluded.payload, send_at = excluded.send_at, status = 'pending',
            attempts = 0, locked_at = null, last_error = null, sent_at = null
        where public.notification_jobs.status <> 'processing';
  end if;
  perform public.audit('lesson_move','lesson',p_lesson,jsonb_build_object('old_start',l.starts_at,'new_start',s,'new_end',e));
end $$;
revoke all on function public.move_lesson(uuid,date,time,time) from public, anon;
grant execute on function public.move_lesson(uuid,date,time,time) to authenticated;

-- Confirmation is checked in the database, not only in the browser dialog.
drop function if exists public.delete_cancelled_lesson(uuid);
create or replace function public.delete_cancelled_lesson(p_lesson uuid, p_confirmation text)
returns void language plpgsql security definer set search_path = public as $$
declare l public.lessons;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_confirmation is distinct from 'УДАЛИТЬ' then raise exception 'confirmation_required'; end if;
  select * into l from public.lessons where id = p_lesson for update;
  if not found then raise exception 'not_found'; end if;
  if l.status <> 'cancelled' then raise exception 'lesson_not_cancelled'; end if;
  if l.conducted_at is not null then raise exception 'lesson_already_conducted'; end if;
  perform public.audit('lesson_permanent_delete','lesson',p_lesson,jsonb_build_object('student_id',l.student_id,'starts_at',l.starts_at));
  delete from public.lesson_finance where lesson_id = p_lesson;
  delete from public.lesson_exceptions where lesson_id = p_lesson;
  delete from public.lessons where id = p_lesson;
end $$;
revoke all on function public.delete_cancelled_lesson(uuid,text) from public, anon;
grant execute on function public.delete_cancelled_lesson(uuid,text) to authenticated;

-- Permanent student deletion: the typed full name is checked again inside the database.
drop function if exists public.delete_student_full(uuid,uuid);
create or replace function public.delete_student_full(p_student uuid, p_actor uuid, p_confirmation_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare linked_user uuid; s public.students; expected_name text;
begin
  if not exists (select 1 from public.profiles where id = p_actor and role = 'admin') then raise exception 'forbidden'; end if;
  select * into s from public.students where id = p_student for update;
  if not found then raise exception 'not_found'; end if;
  expected_name := lower(regexp_replace(trim(concat_ws(' ', nullif(trim(s.last_name), ''), trim(s.first_name))), '[[:space:]]+', ' ', 'g'));
  if lower(regexp_replace(trim(coalesce(p_confirmation_name, '')), '[[:space:]]+', ' ', 'g')) is distinct from expected_name then
    raise exception 'confirmation_mismatch';
  end if;
  linked_user := s.profile_id;
  insert into public.audit_log(actor,action,entity,entity_id,meta) values (p_actor,'student_permanent_delete','student',p_student,jsonb_build_object('permanent',true));
  delete from public.notification_jobs where student_id = p_student;
  delete from public.notification_preferences where student_id = p_student;
  delete from public.test_answers ta using public.test_attempts attempt_row, public.test_assignments a
    where ta.attempt_id = attempt_row.id and attempt_row.assignment_id = a.id and a.student_id = p_student;
  delete from public.test_attempts attempt_row using public.test_assignments a where attempt_row.assignment_id = a.id and a.student_id = p_student;
  delete from public.test_assignments where student_id = p_student;
  delete from public.lesson_finance lf using public.lessons l where lf.lesson_id = l.id and l.student_id = p_student;
  delete from public.lesson_exceptions le using public.lessons l where le.lesson_id = l.id and l.student_id = p_student;
  delete from public.lessons where student_id = p_student;
  delete from public.schedule_series where student_id = p_student;
  delete from public.student_private where student_id = p_student;
  delete from public.theory_access where student_id = p_student;
  delete from public.students where id = p_student;
  return linked_user;
end $$;
revoke all on function public.delete_student_full(uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.delete_student_full(uuid,uuid,text) to service_role;

-- Keep optional surname consistent across the form, RPC and database constraint.
alter table public.students drop constraint if exists students_last_name_check;
alter table public.students add constraint students_last_name_check check (length(trim(last_name)) <= 80);

create or replace function public.add_student(p_first text, p_last text, p_grade int, p_tg bigint, p_price numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare sid uuid; first_clean text := trim(coalesce(p_first,'')); last_clean text := trim(coalesce(p_last,''));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if length(first_clean) < 1 or length(first_clean) > 80 or length(last_clean) > 80 or p_grade is null or p_grade not between 1 and 11 or p_tg is null or p_tg <= 0 or p_price is null or p_price < 0 then raise exception 'bad_student'; end if;
  insert into public.students(first_name,last_name,grade,telegram_id) values(first_clean,last_clean,p_grade,p_tg) returning id into sid;
  insert into public.student_private(student_id,lesson_price,note) values(sid,p_price,nullif(trim(coalesce(p_note,'')),''));
  insert into public.notification_preferences(student_id) values(sid);
  perform public.audit('student_add','student',sid);
  return sid;
end $$;
revoke all on function public.add_student(text,text,integer,bigint,numeric,text) from public, anon;
grant execute on function public.add_student(text,text,integer,bigint,numeric,text) to authenticated;

create or replace function public.update_student(p_id uuid, p_first text, p_last text, p_grade int, p_tg bigint, p_price numeric, p_note text)
returns void language plpgsql security definer set search_path = public as $$
declare old_tg bigint; first_clean text := trim(coalesce(p_first,'')); last_clean text := trim(coalesce(p_last,''));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if length(first_clean) < 1 or length(first_clean) > 80 or length(last_clean) > 80 or p_grade is null or p_grade not between 1 and 11 or p_tg is null or p_tg <= 0 or p_price is null or p_price < 0 then raise exception 'bad_student'; end if;
  select telegram_id into old_tg from public.students where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  update public.students set first_name=first_clean,last_name=last_clean,grade=p_grade,telegram_id=p_tg,updated_at=now(),
    profile_id=case when old_tg=p_tg then profile_id else null end where id=p_id;
  update public.student_private set lesson_price=p_price,note=nullif(trim(coalesce(p_note,'')),'') where student_id=p_id;
  perform public.audit('student_update','student',p_id);
end $$;
revoke all on function public.update_student(uuid,text,text,integer,bigint,numeric,text) from public, anon;
grant execute on function public.update_student(uuid,text,text,integer,bigint,numeric,text) to authenticated;

-- Deadline can be changed only while assignment is still open and not started.
create or replace function public.update_assignment_deadline(p_assignment uuid, p_due timestamptz)
returns void language plpgsql security definer set search_path = public as $$
declare a public.test_assignments;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if p_due is null or p_due <= now() then raise exception 'due_in_past'; end if;
  select * into a from public.test_assignments where id = p_assignment for update;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'assigned' or a.started_at is not null then raise exception 'assignment_already_started'; end if;
  update public.test_assignments set due_at = p_due where id = p_assignment;
  perform public.audit('assignment_deadline_update','assignment',p_assignment,jsonb_build_object('old_due',a.due_at,'new_due',p_due));
end $$;
revoke all on function public.update_assignment_deadline(uuid,timestamptz) from public, anon;
grant execute on function public.update_assignment_deadline(uuid,timestamptz) to authenticated;

-- Text questions use normalized, case-insensitive accepted answers stored only in test_keys.
-- Existing test versions remain immutable and fully compatible.
create or replace function public.submit_attempt(p_assignment uuid, p_answers jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a public.test_assignments; k jsonb; q jsonb; ans jsonb; ok boolean; good int := 0; n int; i int; aid uuid; dur int; student_text text; accepted jsonb;
begin
  select * into a from public.test_assignments where id = p_assignment and student_id = public.my_student_id() for update;
  if not found then raise exception 'not_found'; end if;
  if a.started_at is null then raise exception 'not_started'; end if;
  if a.status = 'completed' then raise exception 'already_completed'; end if;
  if now() >= public.grace_end(a.due_at) then raise exception 'expired'; end if;
  if jsonb_typeof(p_answers) is distinct from 'object' then raise exception 'bad_answers'; end if;
  select answer_key into k from public.test_keys where version_id = a.test_version_id;
  n := jsonb_array_length(k);
  dur := greatest(0, extract(epoch from now() - a.started_at)::int);
  insert into public.test_attempts(assignment_id, started_at, duration_sec, correct, total)
    values (p_assignment, a.started_at, dur, 0, n) returning id into aid;
  for i in 0 .. n - 1 loop
    q := k -> i; ans := p_answers -> (q->>'id'); ok := false;
    if ans is not null and jsonb_typeof(ans) <> 'null' then
      if q->>'type' = 'number' then
        ok := public.to_num(ans #>> '{}') is not null and abs(public.to_num(ans #>> '{}') - (q->>'value')::numeric) <= coalesce((q->>'tolerance')::numeric, 0);
      elsif q->>'type' = 'short_text' then
        student_text := lower(regexp_replace(trim(ans #>> '{}'), '[[:space:]]+', '', 'g'));
        accepted := coalesce(q->'accepted', '[]'::jsonb);
        ok := exists (select 1 from jsonb_array_elements_text(accepted) x where lower(regexp_replace(trim(x), '[[:space:]]+', '', 'g')) = student_text);
      elsif jsonb_typeof(ans) = 'array' then
        ok := (select coalesce(jsonb_agg(x order by x), '[]') from jsonb_array_elements_text(ans) x) =
              (select coalesce(jsonb_agg(x order by x), '[]') from jsonb_array_elements_text(q->'correct') x);
      end if;
    end if;
    if ok then good := good + 1; end if;
    insert into public.test_answers(attempt_id, question_id, answer, is_correct)
      values (aid, q->>'id', case when jsonb_typeof(ans) = 'null' then null else ans end, ok);
  end loop;
  update public.test_attempts set correct = good where id = aid;
  update public.test_assignments set status = 'completed', completed_at = now() where id = p_assignment;
  perform public.audit('test_submit','assignment',p_assignment,jsonb_build_object('correct',good,'total',n));
  return jsonb_build_object('correct',good,'total',n);
end $$;
revoke all on function public.submit_attempt(uuid,jsonb) from public, anon;
grant execute on function public.submit_attempt(uuid,jsonb) to authenticated;

-- Claim jobs atomically so concurrent cron invocations cannot send the same pending job.
-- A ten-minute lease allows recovery if an Edge Function crashes while processing.
alter table public.notification_jobs add column if not exists locked_at timestamptz;
alter table public.notification_jobs drop constraint if exists notification_jobs_status_check;
alter table public.notification_jobs add constraint notification_jobs_status_check
  check (status in ('pending','processing','sent','failed'));

create or replace function public.claim_notification_jobs(p_limit int)
returns table(job_id uuid, kind text, payload jsonb, telegram_id bigint)
language plpgsql security definer set search_path = public as $$
begin
  update public.notification_jobs
    set status = 'failed', locked_at = null, last_error = coalesce(last_error, 'processing_timeout')
    where status = 'processing' and locked_at < now() - interval '10 minutes' and attempts >= 3;
  return query
    with candidates as (
      select j.id from public.notification_jobs j
      where j.attempts < 3 and (
        (j.status = 'pending' and j.send_at <= now()) or
        (j.status = 'processing' and j.locked_at < now() - interval '10 minutes')
      )
      order by j.send_at
      limit greatest(1, least(coalesce(p_limit, 20), 100))
      for update skip locked
    )
    update public.notification_jobs j
      set status = 'processing', locked_at = now(), attempts = j.attempts + 1
      from candidates c where j.id = c.id
    returning j.id, j.kind, j.payload,
      (select st.telegram_id from public.students st where st.id = j.student_id);
end $$;
revoke all on function public.claim_notification_jobs(integer) from public, anon, authenticated;
grant execute on function public.claim_notification_jobs(integer) to service_role;

-- Migrate reminder dedupe keys to include the scheduled start, so a rescheduled lesson
-- can receive a new reminder while a previously sent reminder remains in history.
update public.notification_jobs j
set dedupe_key = 'lesson:' || l.id::text || ':' || extract(epoch from l.starts_at)::bigint::text,
    payload = jsonb_build_object('starts_at', l.starts_at),
    status = case when j.status = 'pending' and l.starts_at <= now() then 'failed' else j.status end,
    last_error = case when j.status = 'pending' and l.starts_at <= now() then 'lesson_already_started' else j.last_error end,
    send_at = case when j.status = 'pending' and l.starts_at > now() then greatest(now(), l.starts_at - interval '1 hour') else j.send_at end
from public.lessons l
where j.kind = 'lesson_reminder' and j.student_id = l.student_id
  and j.dedupe_key = 'lesson:' || l.id::text;

create or replace function public.enqueue_lesson_reminders()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.notification_jobs(student_id,kind,payload,dedupe_key)
  select l.student_id,'lesson_reminder',jsonb_build_object('starts_at',l.starts_at),
    'lesson:' || l.id::text || ':' || extract(epoch from l.starts_at)::bigint::text
  from public.lessons l
  join public.students st on st.id = l.student_id and st.active
  left join public.notification_preferences np on np.student_id = l.student_id
  where l.status = 'scheduled' and l.conducted_at is null
    and l.starts_at between now() + interval '50 minutes' and now() + interval '70 minutes'
    and coalesce(np.lesson_reminder,true)
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.enqueue_lesson_reminders() from public, anon, authenticated;
grant execute on function public.enqueue_lesson_reminders() to service_role;

create or replace function public.finish_notification_job(p_id uuid, p_ok boolean, p_retry boolean, p_err text)
returns void language sql security definer set search_path = public as $$
  update public.notification_jobs
  set status = case when p_ok then 'sent' when p_retry and attempts < 3 then 'pending' else 'failed' end,
      locked_at = null,
      sent_at = case when p_ok then now() else sent_at end,
      last_error = left(p_err, 300),
      send_at = case when p_ok then send_at else now() + attempts * interval '5 minutes' end
  where id = p_id and status = 'processing'
$$;
revoke all on function public.finish_notification_job(uuid,boolean,boolean,text) from public, anon, authenticated;
grant execute on function public.finish_notification_job(uuid,boolean,boolean,text) to service_role;

-- Enqueue theory notices without a 24-hour blind spot. Existing files are marked as already handled.
alter table public.theory_files add column if not exists notification_enqueued_at timestamptz;
update public.theory_files set notification_enqueued_at = created_at where notification_enqueued_at is null;
create or replace function public.enqueue_theory_notifications()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with recursive pending_files as (
    select id, folder_id, title from public.theory_files where notification_enqueued_at is null
  ), folder_chain(file_id, folder_id, parent_id) as (
    select pf.id, f.id, f.parent_id from pending_files pf join public.theory_folders f on f.id = pf.folder_id
    union all
    select fc.file_id, parent.id, parent.parent_id from folder_chain fc join public.theory_folders parent on parent.id = fc.parent_id
  ), queued as (
    insert into public.notification_jobs(student_id, kind, payload, dedupe_key)
    select distinct a.student_id, 'new_theory', jsonb_build_object('title', pf.title),
      'theoryfile:' || pf.id::text || ':' || a.student_id::text
    from pending_files pf join folder_chain fc on fc.file_id = pf.id
    join public.theory_access a on a.folder_id = fc.folder_id
    join public.students st on st.id = a.student_id and st.active
    left join public.notification_preferences np on np.student_id = a.student_id
    where coalesce(np.new_theory,true)
    on conflict (dedupe_key) do nothing returning 1
  )
  update public.theory_files set notification_enqueued_at = now() where id in (select id from pending_files);
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.enqueue_theory_notifications() from public, anon, authenticated;
grant execute on function public.enqueue_theory_notifications() to service_role;

-- Add missing student deletion / lesson operations to audit descriptions.
comment on function public.delete_student_full(uuid,uuid,text) is 'Permanent student deletion; typed full name is validated inside the database.';
comment on function public.delete_cancelled_lesson(uuid,text) is 'Permanently deletes only a cancelled, unconducted lesson after database-validated confirmation.';


-- If access is granted after a file was uploaded, notify the newly authorized student too.
create or replace function public.enqueue_theory_for_new_access()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if current_setting('kiryl_math.restore_mode', true) = 'on' then return new; end if;
  with recursive descendants(id) as (
    select new.folder_id
    union all
    select f.id from public.theory_folders f join descendants d on f.parent_id = d.id
  )
  insert into public.notification_jobs(student_id,kind,payload,dedupe_key)
  select new.student_id,'new_theory',jsonb_build_object('title',tf.title),
    'theoryfile:' || tf.id::text || ':' || new.student_id::text
  from public.theory_files tf join descendants d on d.id = tf.folder_id
  join public.students st on st.id = new.student_id and st.active
  left join public.notification_preferences np on np.student_id = new.student_id
  where coalesce(np.new_theory,true)
  on conflict (dedupe_key) do nothing;
  return new;
end $$;
drop trigger if exists theory_access_notify_insert on public.theory_access;
create trigger theory_access_notify_insert after insert on public.theory_access
for each row execute function public.enqueue_theory_for_new_access();
revoke all on function public.enqueue_theory_for_new_access() from public, anon, authenticated;
grant execute on function public.enqueue_theory_for_new_access() to service_role;

-- Extend the secure test importer with short_text while keeping answer keys private.
create or replace function public.import_test(p_key text, p_meta jsonb, p_questions jsonb, p_keys jsonb, p_folder uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare n int; i int; q jsonb; k jsonb; content jsonb; h text; t public.tests; vid uuid; ver int; folder uuid := p_folder; g int := nullif(p_meta->>'grade','')::int;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if jsonb_typeof(p_questions) is distinct from 'array' or jsonb_typeof(p_keys) is distinct from 'array' then raise exception 'bad_test'; end if;
  n := jsonb_array_length(p_questions);
  if n < 1 or n > 200 or n <> jsonb_array_length(p_keys) then raise exception 'bad_test'; end if;
  for i in 0 .. n - 1 loop
    q := p_questions -> i; k := p_keys -> i;
    if q->>'id' is distinct from k->>'id' or q->>'type' is distinct from k->>'type' or coalesce(q->>'text','') = '' then raise exception 'bad_test:%',i+1; end if;
    if q->>'type' in ('single','multiple') then
      if jsonb_typeof(k->'correct') is distinct from 'array' then raise exception 'bad_test:%',i+1; end if;
      if jsonb_array_length(k->'correct') < 1 or (q->>'type' = 'single' and jsonb_array_length(k->'correct') <> 1) then raise exception 'bad_test:%',i+1; end if;
      if exists (select 1 from jsonb_array_elements_text(k->'correct') c where c not in (select o->>'id' from jsonb_array_elements(coalesce(q->'options','[]'::jsonb)) o)) then raise exception 'bad_test:%',i+1; end if;
    elsif q->>'type' = 'number' then
      if jsonb_typeof(k->'value') is distinct from 'number' then raise exception 'bad_test:%',i+1; end if;
    elsif q->>'type' = 'short_text' then
      if jsonb_typeof(k->'accepted') is distinct from 'array' then raise exception 'bad_test:%',i+1; end if;
      if jsonb_array_length(k->'accepted') < 1 or jsonb_array_length(k->'accepted') > 10 then raise exception 'bad_test:%',i+1; end if;
      if exists (select 1 from jsonb_array_elements_text(k->'accepted') x where length(trim(x)) = 0) then raise exception 'bad_test:%',i+1; end if;
    else raise exception 'bad_test:%',i+1; end if;
  end loop;
  content := jsonb_build_object('title',p_meta->>'title','subject',p_meta->>'subject','grade',g,'topic',p_meta->>'topic','description',p_meta->>'description',
    'duration_min',(p_meta->>'duration_min')::int,'show_answers',(p_meta->>'show_answers')::boolean,'questions',p_questions);
  h := md5((content || jsonb_build_object('keys',p_keys))::text);
  if folder is null and g is not null then select id into folder from public.library_folders where parent_id is null and lower(name) = g || ' класс'; end if;
  select * into t from public.tests where source_key = p_key for update;
  if not found then
    insert into public.tests(source_key,title,subject,grade,topic,description,folder_id,questions_count,duration_min,show_answers)
    values(p_key,p_meta->>'title',coalesce(p_meta->>'subject','Математика'),g,p_meta->>'topic',p_meta->>'description',folder,n,(p_meta->>'duration_min')::int,(p_meta->>'show_answers')::boolean) returning * into t;
    ver := 1;
  else
    perform 1 from public.test_versions where test_id = t.id and version = t.current_version and content_hash = h;
    if found then update public.tests set deleted_at = null where id = t.id; return jsonb_build_object('test_id',t.id,'version',t.current_version,'new_version',false); end if;
    ver := t.current_version + 1;
    update public.tests set title=p_meta->>'title',subject=coalesce(p_meta->>'subject','Математика'),grade=g,topic=p_meta->>'topic',description=p_meta->>'description',
      questions_count=n,duration_min=(p_meta->>'duration_min')::int,show_answers=(p_meta->>'show_answers')::boolean,current_version=ver,deleted_at=null where id=t.id;
  end if;
  insert into public.test_versions(test_id,version,content,content_hash) values(t.id,ver,content,h) returning id into vid;
  insert into public.test_keys(version_id,answer_key) values(vid,p_keys);
  perform public.audit('test_import','test',t.id,jsonb_build_object('version',ver));
  return jsonb_build_object('test_id',t.id,'version',ver,'new_version',ver > 1);
end $$;
revoke all on function public.import_test(text,jsonb,jsonb,jsonb,uuid) from public, anon;
grant execute on function public.import_test(text,jsonb,jsonb,jsonb,uuid) to authenticated;

-- Keep legacy backup archives compatible: files restored from older archives are not treated as new.
create or replace function public.restore_from_dump(p_dump jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare t text; counts jsonb := '{}'; n int;
begin
  perform set_config('kiryl_math.restore_mode', 'on', true);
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
  update public.theory_files set notification_enqueued_at = created_at where notification_enqueued_at is null;
  insert into public.audit_log(action, entity) values ('backup_restore', 'backup');
  return counts;
end $$;

-- Profile preferences: teacher display name and student-controlled name fields.
alter table public.app_settings add column if not exists teacher_name text;
update public.app_settings set teacher_name = 'Преподаватель' where teacher_name is null;
alter table public.app_settings alter column teacher_name set default 'Преподаватель';

create or replace function public.save_teacher_name(p_name text)
returns void language plpgsql security definer set search_path = public as $$
declare clean_name text := trim(coalesce(p_name,''));
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if length(clean_name) < 2 or length(clean_name) > 80 then raise exception 'bad_profile_name'; end if;
  update public.app_settings set teacher_name = clean_name, updated_at = now() where id = 1;
  perform public.audit('teacher_profile_update','app_settings',null,jsonb_build_object('name_changed',true));
end $$;
revoke all on function public.save_teacher_name(text) from public, anon;
grant execute on function public.save_teacher_name(text) to authenticated;

create or replace function public.update_my_student_profile(p_first text, p_last text)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid := public.my_student_id(); clean_first text := trim(coalesce(p_first,'')); clean_last text := trim(coalesce(p_last,''));
begin
  if sid is null then raise exception 'forbidden'; end if;
  if length(clean_first) < 1 or length(clean_first) > 80 or length(clean_last) > 80 then raise exception 'bad_profile_name'; end if;
  update public.students set first_name = clean_first, last_name = clean_last, updated_at = now() where id = sid;
  perform public.audit('student_profile_update','student',sid,jsonb_build_object('name_changed',true));
end $$;
revoke all on function public.update_my_student_profile(text,text) from public, anon;
grant execute on function public.update_my_student_profile(text,text) to authenticated;
