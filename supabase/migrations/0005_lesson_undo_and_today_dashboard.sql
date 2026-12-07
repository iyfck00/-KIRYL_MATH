-- KIRYL_MATH · 0005: безопасная отмена случайной отметки о проведении занятия.
-- Если занятие уже оплачено, сначала снимите оплату, затем верните его в запланированные.

create or replace function public.set_lesson_state(p_lesson uuid, p_action text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  l lessons;
  paid timestamptz;
begin
  if not is_admin() then raise exception 'forbidden'; end if;

  select * into l from lessons where id = p_lesson for update;
  if not found then raise exception 'not_found'; end if;
  if l.status = 'cancelled' then raise exception 'lesson_cancelled'; end if;

  if p_action = 'cancel' then
    if l.conducted_at is not null then raise exception 'already_conducted'; end if;
    update lessons set status = 'cancelled', cancelled_at = now() where id = p_lesson;
    insert into lesson_exceptions(lesson_id, series_id, kind, reason)
      values (p_lesson, l.series_id, 'cancelled', 'single');

  elsif p_action in ('conduct', 'conduct_pay') then
    update lessons set conducted_at = coalesce(conducted_at, now()) where id = p_lesson;
    if p_action = 'conduct_pay' then
      update lesson_finance set paid_at = coalesce(paid_at, now()) where lesson_id = p_lesson;
    end if;

  elsif p_action = 'unconduct' then
    if l.conducted_at is null then raise exception 'not_conducted'; end if;
    select paid_at into paid from lesson_finance where lesson_id = p_lesson for update;
    if paid is not null then raise exception 'paid_cannot_unconduct'; end if;
    update lessons set conducted_at = null where id = p_lesson;

  elsif p_action = 'pay' then
    if l.conducted_at is null then raise exception 'not_conducted'; end if;
    update lesson_finance set paid_at = coalesce(paid_at, now()) where lesson_id = p_lesson;

  elsif p_action = 'unpay' then
    update lesson_finance set paid_at = null where lesson_id = p_lesson;

  else
    raise exception 'bad_action';
  end if;

  perform audit('lesson_' || p_action, 'lesson', p_lesson);
end;
$$;

revoke execute on function public.set_lesson_state(uuid, text) from public, anon;
grant execute on function public.set_lesson_state(uuid, text) to authenticated;
