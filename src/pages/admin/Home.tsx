import { Link } from "react-router-dom";
import { Async, Empty } from "../../components/ui";
import { dayRangeUtc, fmtTimeRange, localDate } from "../../domain/time";
import { one, q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";
import { useAuth } from "../../app/AuthContext";

type Les = { id: string; starts_at: string; ends_at: string; students: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null };
type Att = { correct: number; total: number; finished_at: string; test_assignments: { students: { first_name: string; last_name: string }[]; tests: { title: string }[] }[] };

export default function AdminHome() {
  const { tz } = useAuth();
  const s = useAsync(async () => {
    const today = localDate(new Date(), tz);
    const range = dayRangeUtc(today, tz);
    const [next, students, pending, recent, settings] = await Promise.all([
      q<Les[]>(supabase.from("lessons").select("id,starts_at,ends_at,students(first_name,last_name)").eq("status", "scheduled").is("conducted_at", null).gte("starts_at", range.from.toISOString()).lt("starts_at", range.to.toISOString()).order("starts_at")),
      supabase.from("students").select("id", { count: "exact", head: true }).eq("active", true),
      supabase.from("test_assignments").select("id", { count: "exact", head: true }).eq("status", "assigned"),
      q<Att[]>(supabase.from("test_attempts").select("correct,total,finished_at,test_assignments(students(first_name,last_name),tests(title))").order("finished_at", { ascending: false }).limit(5)),
      q<{ teacher_name: string | null }>(supabase.from("app_settings").select("teacher_name").eq("id", 1).single()),
    ]);
    if (students.error) throw students.error;
    if (pending.error) throw pending.error;
    return { next, students: students.count ?? 0, pending: pending.count ?? 0, recent, teacherName: settings.teacher_name || "Преподаватель" };
  }, [tz]);
  return <Async s={s}>{(d) => <>
    <section className="welcome">
      <div className="welcome-copy">
        <span className="eyebrow">ВАШЕ ПРОСТРАНСТВО ПРЕПОДАВАТЕЛЯ</span>
        <h1>Добро пожаловать, {d.teacherName}!<br />Всё для ваших занятий.</h1>
        <p>Ученики, занятия и учебные материалы — в одном пространстве.</p>
        <Link className="btn welcome-btn" to="/schedule">Перейти к занятиям <span aria-hidden="true">→</span></Link>
      </div>
      <div className="chalk-art" aria-hidden="true">
        <span className="formula formula-a">a² + b² = c²</span>
        <span className="formula formula-b">∫ x² dx</span>
        <span className="formula formula-c">π</span>
        <svg viewBox="0 0 220 145" role="presentation"><path d="M12 116H202M25 15V116M25 116C53 116 57 28 90 28s40 88 76 88" /><path d="M111 33l70 38-70 31zM111 33v69M111 102l70-31" /><path d="M20 110l12 6-12 6M196 110l8 6-8 6" /></svg>
      </div>
    </section>
    <section className="admin-action-panel">
      <div className="section-heading"><h2>Быстрые действия</h2><span className="muted">Самое нужное под рукой</span></div>
      <div className="admin-action-grid">
        <Link to="/students" className="admin-action"><span>＋</span><b>Ученики</b><small>Список и карточки</small></Link>
        <Link to="/library" className="admin-action"><span>✎</span><b>Тесты</b><small>Материалы и задания</small></Link>
        <Link to="/theory" className="admin-action"><span>▤</span><b>Теория</b><small>Папки и доступы</small></Link>
        <Link to="/schedule" className="admin-action"><span>▦</span><b>Расписание</b><small>Занятия недели</small></Link>
      </div>
    </section>
    <div className="dashboard-grid">
      <Link to="/students" className="metric-card"><span className="metric-icon">♟</span><span className="metric-title">Мои ученики</span><strong className="metric-value">{d.students}</strong><span className="metric-caption">активных учеников</span><span className="metric-arrow">›</span></Link>
      <Link to="/schedule" className="metric-card"><span className="metric-icon">▦</span><span className="metric-title">Расписание</span><strong className="metric-value">{d.next.length}</strong><span className="metric-caption">занятий сегодня</span><span className="metric-arrow">›</span></Link>
      <Link to="/library" className="metric-card"><span className="metric-icon">✓</span><span className="metric-title">Тесты</span><strong className="metric-value">{d.pending}</strong><span className="metric-caption">заданий ожидают</span><span className="metric-arrow">›</span></Link>
      <Link to="/finance" className="metric-card"><span className="metric-icon">▣</span><span className="metric-title">Финансы</span><strong className="metric-value">₽</strong><span className="metric-caption">учёт оплат и занятий</span><span className="metric-arrow">›</span></Link>
    </div>
    <div className="section-heading"><h2>Занятия сегодня</h2><Link to="/schedule">Все занятия →</Link></div>
    {d.next.length === 0 ? <Empty>На сегодня занятий нет.</Empty> : d.next.map((lesson) => <div className="lesson-highlight" key={lesson.id}>
      <span className="lesson-symbol">▦</span><div className="lesson-info"><strong>{fmtTimeRange(lesson.starts_at, lesson.ends_at, tz)}</strong><span>{one(lesson.students)?.last_name} {one(lesson.students)?.first_name}</span></div><span className="online-pill">● Запланировано</span>
    </div>)}
    <section className="stats-panel">
      <div><span className="stats-kicker">ВАШЕ ПРОСТРАНСТВО</span><h2>Всё под контролем</h2><p>Ученики, занятия и результаты — в одном месте.</p></div>
      <div className="stats-bars" aria-hidden="true"><i/><i/><i/><i/><i/></div>
      <div className="stats-links"><Link to="/students">Ученики <b>{d.students}</b></Link><Link to="/library">Ожидают выполнения <b>{d.pending}</b></Link><Link to="/schedule">Сегодня <b>{d.next.length}</b></Link></div>
    </section>
    <div className="section-heading"><h2>Последние результаты</h2><Link to="/library">Библиотека →</Link></div>
    {d.recent.length === 0 ? <Empty>Выполненных тестов пока нет.</Empty> : d.recent.map((a, i) => {
      const assignment = one(a.test_assignments), st = one(assignment?.students), t = one(assignment?.tests);
      const pct = a.total > 0 ? Math.round((100 * a.correct) / a.total) : 0;
      return <div className="card result-card" key={`${a.finished_at}-${i}`}><b>{t?.title ?? "Тест"}</b><span>{st?.last_name} {st?.first_name}: {a.correct} из {a.total} — {pct}%</span></div>;
    })}
  </>}</Async>;
}
