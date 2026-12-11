-- KIRYL_MATH · 0008
-- Финансовая сводка для самого ученика и уведомления о новых материалах теории.
-- Не меняет существующие платежи, назначения, результаты и доступы.

-- Ученику не открываем прямой SELECT к lesson_finance. Сводка выдаётся
-- security-definer функцией, которая всегда ограничивает данные my_student_id().
create or replace function public.student_finance_summary()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare sid uuid := public.my_student_id(); result jsonb;
begin
  if sid is null then raise exception 'forbidden'; end if;
  select jsonb_build_object(
    'conducted', count(*)::int,
    'received', coalesce(sum(case when lf.paid_at is not null then lf.price_snapshot else 0 end), 0),
    'outstanding', coalesce(sum(case when lf.paid_at is null then lf.price_snapshot else 0 end), 0),
    'items', coalesce(jsonb_agg(jsonb_build_object(
      'starts_at', l.starts_at,
      'price', lf.price_snapshot,
      'paid_at', lf.paid_at
    ) order by l.starts_at desc), '[]'::jsonb)
  ) into result
  from public.lessons l
  join public.lesson_finance lf on lf.lesson_id = l.id
  where l.student_id = sid and l.status = 'scheduled' and l.conducted_at is not null;
  return coalesce(result, '{"conducted":0,"received":0,"outstanding":0,"items":[]}'::jsonb);
end;
$$;
revoke all on function public.student_finance_summary() from public, anon;
grant execute on function public.student_finance_summary() to authenticated;

-- Настройка уведомлений о материалах теории.
alter table public.notification_preferences
  add column if not exists new_theory boolean not null default true;

alter table public.notification_jobs
  drop constraint if exists notification_jobs_kind_check;
alter table public.notification_jobs
  add constraint notification_jobs_kind_check
  check (kind in ('lesson_reminder', 'new_test', 'new_theory'));

create or replace function public.set_notification_pref(p_kind text, p_value boolean)
returns void language plpgsql security definer set search_path = public as $$
declare sid uuid := public.my_student_id();
begin
  if sid is null then raise exception 'forbidden'; end if;
  insert into public.notification_preferences(student_id) values (sid) on conflict do nothing;
  if p_kind = 'lesson_reminder' then
    update public.notification_preferences set lesson_reminder = p_value where student_id = sid;
  elsif p_kind = 'new_test' then
    update public.notification_preferences set new_test = p_value where student_id = sid;
  elsif p_kind = 'new_theory' then
    update public.notification_preferences set new_theory = p_value where student_id = sid;
  else
    raise exception 'bad_kind';
  end if;
end;
$$;
revoke all on function public.set_notification_pref(text, boolean) from public, anon;
grant execute on function public.set_notification_pref(text, boolean) to authenticated, service_role;

-- Периодический вызов из notify-dispatch. Доступ наследуется от любой папки-предка.
-- Уникальный dedupe_key не позволяет отправить одно и то же уведомление повторно.
create or replace function public.enqueue_theory_notifications()
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  with recursive folder_chain(file_id, folder_id, parent_id) as (
    select tf.id, f.id, f.parent_id
    from public.theory_files tf
    join public.theory_folders f on f.id = tf.folder_id
    where tf.created_at >= now() - interval '24 hours'
    union all
    select fc.file_id, parent.id, parent.parent_id
    from folder_chain fc
    join public.theory_folders parent on parent.id = fc.parent_id
  )
  insert into public.notification_jobs(student_id, kind, payload, dedupe_key)
  select distinct a.student_id, 'new_theory',
    jsonb_build_object('title', tf.title),
    'theoryfile:' || tf.id::text || ':' || a.student_id::text
  from public.theory_files tf
  join folder_chain fc on fc.file_id = tf.id
  join public.theory_access a on a.folder_id = fc.folder_id
  join public.students st on st.id = a.student_id and st.active
  left join public.notification_preferences np on np.student_id = a.student_id
  where coalesce(np.new_theory, true)
  on conflict (dedupe_key) do nothing;
  get diagnostics n = row_count;
  return n;
end;
$$;
revoke all on function public.enqueue_theory_notifications() from public, anon, authenticated;
grant execute on function public.enqueue_theory_notifications() to service_role;
