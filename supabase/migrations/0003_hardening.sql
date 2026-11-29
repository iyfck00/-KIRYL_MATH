-- KIRYL_MATH · 0003: исправления безопасности и конкурентного доступа.
-- Выполнять после 0002_server_logic.sql. Не удаляет пользовательские данные.

-- Явные права для Edge Functions, использующих service_role.
grant execute on function public.enqueue_lesson_reminders() to service_role;
grant execute on function public.claim_notification_jobs(integer) to service_role;
grant execute on function public.finish_notification_job(uuid, boolean, boolean, text) to service_role;
grant execute on function public.backup_tables() to service_role;
grant execute on function public.backup_dump() to service_role;
grant execute on function public.restore_from_dump(jsonb) to service_role;

-- Дополнительное ограничение на конкурентное создание занятий.
create or replace function public.create_lessons(p_student uuid, p_date date, p_start time, p_end time, p_weeks int) returns int
language plpgsql security definer set search_path = public as $$
declare tz text := app_tz(); price numeric; sid uuid; lid uuid; i int; s timestamptz; e timestamptz; begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_end <= p_start then raise exception 'bad_time'; end if;
  if p_weeks < 1 or p_weeks > 52 then raise exception 'bad_weeks'; end if;
  select sp.lesson_price into price from student_private sp join students st on st.id = sp.student_id where st.id = p_student and st.active;
  if price is null then raise exception 'student_not_found'; end if;
  -- Сериализуем создание занятий, чтобы два одновременных запроса не прошли проверку пересечения.
  perform pg_advisory_xact_lock(721834761);
  if p_weeks > 1 then
    insert into schedule_series(student_id, weekday, start_time, end_time, starts_on, tz) values (p_student, extract(dow from p_date)::int, p_start, p_end, p_date, tz) returning id into sid; end if;
  for i in 0 .. p_weeks - 1 loop
    s := ((p_date + i * 7) + p_start) at time zone tz; e := ((p_date + i * 7) + p_end) at time zone tz;
    if exists (select 1 from lessons where status = 'scheduled' and tstzrange(starts_at, ends_at) && tstzrange(s, e)) then raise exception 'overlap:%', (p_date + i * 7); end if;
    insert into lessons(student_id, series_id, starts_at, ends_at) values (p_student, sid, s, e) returning id into lid;
    insert into lesson_finance(lesson_id, price_snapshot) values (lid, price);
  end loop;
  perform audit('lessons_create', 'student', p_student, jsonb_build_object('weeks', p_weeks, 'series', sid)); return p_weeks; end $$;

-- Нельзя отправить тест, который не был начат через start_attempt().
create or replace function public.submit_attempt(p_assignment uuid, p_answers jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare a test_assignments; k jsonb; q jsonb; ans jsonb; ok boolean; good int := 0; n int; i int; aid uuid; dur int; begin
  select * into a from test_assignments where id = p_assignment and student_id = my_student_id() for update;
  if not found then raise exception 'not_found'; end if;
  if a.started_at is null then raise exception 'not_started'; end if;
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

-- Права после CREATE OR REPLACE остаются прежними; фиксируем назначение явно.
revoke execute on function public.create_lessons(uuid, date, time, time, integer) from public, anon;
grant execute on function public.create_lessons(uuid, date, time, time, integer) to authenticated;
revoke execute on function public.submit_attempt(uuid, jsonb) from public, anon;
grant execute on function public.submit_attempt(uuid, jsonb) to authenticated;
