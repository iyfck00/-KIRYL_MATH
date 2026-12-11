import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { Async, Empty, Tag } from "../../components/ui";
import { taskState } from "../../domain/deadline";
import { dayRangeUtc, fmtDateTime, fmtTimeRange, fmtWeekday, localDate } from "../../domain/time";
import { one, q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type Asg = { id: string; due_at: string; tests: { title: string } | { title: string }[] | null };
type Att = { correct: number; total: number; finished_at: string; test_assignments: { tests: { title: string }[] }[] };

export default function StudentHome() {
  const { tz } = useAuth();
  const s = useAsync(async () => {
    const today = localDate(new Date(), tz);
    const range = dayRangeUtc(today, tz);
    const [me, lessons, tasks, attempts] = await Promise.all([
      q<{ first_name: string; grade: number }>(supabase.from("students").select("first_name,grade").single()),
      q<{ id: string; starts_at: string; ends_at: string }[]>(supabase.from("lessons").select("id,starts_at,ends_at").eq("status", "scheduled").is("conducted_at", null).gte("starts_at", range.from.toISOString()).lt("starts_at", range.to.toISOString()).order("starts_at")),
      q<Asg[]>(supabase.from("test_assignments").select("id,due_at,tests(title)").eq("status", "assigned").order("due_at")),   // просроченные > 7 дней сюда не попадают (RLS)
      q<Att[]>(supabase.from("test_attempts").select("correct,total,finished_at,test_assignments(tests(title))").order("finished_at", { ascending: false })),
    ]);
    return { me, lessons, tasks, attempts };
  }, [tz]);
  return (
    <Async s={s}>{({ me, lessons, tasks, attempts }) => {
      const avg = attempts.length ? Math.round(attempts.reduce((a, x) => a + (100 * x.correct) / x.total, 0) / attempts.length) : null;
      const pendingCount = tasks.length;
      const best = attempts.length ? Math.max(...attempts.map((x) => x.total > 0 ? Math.round((100 * x.correct) / x.total) : 0)) : null;
      return (
        <div className="student-dashboard">
          <section className="student-welcome">
            <div className="student-welcome-orbit" aria-hidden="true">∑</div>
            <span className="student-kicker">ТВОЯ МАТЕМАТИЧЕСКАЯ ТЕРРИТОРИЯ</span>
            <h1>Привет, {me.first_name}! 👋</h1>
            <p>{me.grade} класс — каждый шаг приближает тебя к большой цели.</p>
            <Link className="student-welcome-action" to="/schedule">Моё расписание <span>→</span></Link>
          </section>

          <section className="student-quick-grid" aria-label="Быстрый доступ">
            <Link to="/tasks" className="student-quick-card quick-tasks"><span className="quick-symbol">✎</span><strong>Задания</strong><span>{pendingCount ? `${pendingCount} ожидают выполнения` : 'Всё выполнено!'}</span><b>→</b></Link>
            <Link to="/theory" className="student-quick-card quick-theory"><span className="quick-symbol">▤</span><strong>Теория</strong><span>Правила и материалы</span><b>→</b></Link>
            <Link to="/schedule" className="student-quick-card quick-schedule"><span className="quick-symbol">▦</span><strong>Расписание</strong><span>{lessons.length ? `${lessons.length} занятия сегодня` : 'Планируй неделю'}</span><b>→</b></Link>
            <Link to="/results" className="student-quick-card quick-results"><span className="quick-symbol">★</span><strong>Результаты</strong><span>{attempts.length ? `${attempts.length} тестов пройдено` : 'Твои достижения'}</span><b>→</b></Link>
            <Link to="/finance" className="student-quick-card quick-finance"><span className="quick-symbol">₽</span><strong>Финансы</strong><span>Оплаты и история занятий</span><b>→</b></Link>
          </section>

          <div className="student-section-title"><div><span className="student-kicker">ТВОЙ ПЛАН</span><h2>Ближайшие занятия</h2></div><Link to="/schedule" className="student-text-link">Все →</Link></div>
          {lessons.length === 0 ? <div className="student-empty"><span>☀️</span><div><b>Пока свободное время</b><p>Ближайших занятий на сегодня нет. Можно повторить теорию или выполнить задания.</p></div></div> : lessons.map((l) => <div className="student-lesson-card" key={l.id}><span className="student-lesson-icon">▦</span><div><b>{fmtWeekday(l.starts_at, tz)}</b><span>{fmtTimeRange(l.starts_at, l.ends_at, tz)}</span></div><span className="student-lesson-time">{fmtDateTime(l.starts_at, tz).slice(0, 5)}</span></div>)}

          <div className="student-section-title"><div><span className="student-kicker">ТВОИ ДОСТИЖЕНИЯ</span><h2>Результаты</h2></div><Link to="/results" className="student-text-link">Подробнее →</Link></div>
          <section className="student-progress-card"><div><span className="student-kicker">УЖЕ ПОЛУЧАЕТСЯ</span><strong>{attempts.length ? `${avg}%` : 'Начни свой путь'}</strong><p>{attempts.length ? `Средний результат · лучший ${best}%` : 'Пройди первый тест — здесь появятся твои успехи.'}</p></div><div className="student-progress-mark" aria-hidden="true">✦</div></section>

          <div className="student-section-title"><div><span className="student-kicker">НЕ ЗАБЫВАЙ</span><h2>Мои задания</h2></div><Link to="/tasks" className="student-text-link">Все →</Link></div>
          {tasks.length === 0 ? <div className="student-empty"><span>🏆</span><div><b>Ты большой молодец!</b><p>Все задания выполнены. Можно немного отдохнуть!</p></div></div> : tasks.slice(0, 3).map((t) => {
            const late = taskState(t.due_at, new Date(), tz) === "overdue";
            return <Link key={t.id} to={`/task/${t.id}`} className="student-task-card"><span className="student-task-icon">✎</span><span className="student-task-copy"><b>{one(t.tests)?.title}</b><small>Срок: {fmtDateTime(t.due_at, tz)}</small></span><span className="student-task-arrow">{late ? '!' : '→'}</span>{late && <Tag tone="red">Просрочено</Tag>}</Link>;
          })}
        </div>
      );
    }}</Async>
  );
}
