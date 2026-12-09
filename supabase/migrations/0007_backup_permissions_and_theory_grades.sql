-- KIRYL_MATH · 0007: права журнала резервных копий и стартовые папки теории.
-- Безопасно повторно запускать: права выдаются идемпотентно, папки не дублируются.

grant usage on schema public to service_role;
grant insert, select on table public.backup_records, public.audit_log to service_role;

do $$
declare
  grade_name text;
begin
  foreach grade_name in array array[
    '5 класс', '6 класс', '7 класс', '8 класс',
    '9 класс', '10 класс', '11 класс'
  ] loop
    if not exists (
      select 1
      from public.theory_folders
      where parent_id is null and lower(name) = lower(grade_name)
    ) then
      insert into public.theory_folders(parent_id, name)
      values (null, grade_name);
    end if;
  end loop;
end;
$$;
