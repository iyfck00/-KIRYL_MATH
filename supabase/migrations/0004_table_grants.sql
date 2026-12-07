-- KIRYL_MATH · 0004: явные табличные права для PostgREST.
-- GRANT не отключает RLS: политики из 0001 продолжают ограничивать строки.
-- Применять один раз после 0003_hardening.sql.
grant usage on schema public to authenticated, service_role;
grant select on table
  public.app_settings, public.profiles, public.students, public.student_private,
  public.schedule_series, public.lessons, public.lesson_exceptions, public.lesson_finance,
  public.library_folders, public.tests, public.test_versions, public.test_keys,
  public.test_assignments, public.test_attempts, public.test_answers,
  public.notification_preferences, public.notification_jobs, public.audit_log,
  public.backup_records
to authenticated;
grant all privileges on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
