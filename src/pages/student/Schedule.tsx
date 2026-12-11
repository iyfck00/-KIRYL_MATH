import { useState } from "react";
import { useAuth } from "../../app/AuthContext";
import { Async, Btn, Empty, Tag } from "../../components/ui";
import { addDays, fmtDayLong, fmtTimeRange, localDate, weekStart, zonedToUtc } from "../../domain/time";
import { q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type L = { id: string; starts_at: string; ends_at: string; status: "scheduled" | "cancelled" };

/** Недельный список: выводятся только даты, на которые реально назначены занятия. */
export default function StudentSchedule() {
  const { tz } = useAuth();
  const today = localDate(new Date(), tz);
  const [anchor, setAnchor] = useState(today);
  const from = weekStart(anchor);
  const to = addDays(from, 7);
  const s = useAsync(
    () => q<L[]>(supabase.from("lessons").select("id,starts_at,ends_at,status")
      .gte("starts_at", zonedToUtc(from, "00:00", tz).toISOString())
      .lt("starts_at", zonedToUtc(to, "00:00", tz).toISOString())
      .order("starts_at").limit(100)),
    [from, to, tz],
  );
  const weekTitle = `${fmtDayLong(from)} — ${fmtDayLong(addDays(from, 6))}`;
  return <>
    <h1>Моё расписание</h1>
    <section className="student-week-nav" aria-label="Выбор недели">
      <Btn onClick={() => setAnchor(addDays(from, -7))}>←</Btn>
      <div className="student-week-title"><b>{weekTitle}</b><span className="muted">Расписание на неделю</span></div>
      <Btn onClick={() => setAnchor(addDays(from, 7))}>→</Btn>
    </section>
    {from !== weekStart(today) && <div className="student-week-current"><Btn onClick={() => setAnchor(today)}>Текущая неделя</Btn></div>}
    <Async s={s}>{(list) => {
      if (!list.length) return <Empty>На этой неделе занятий нет.</Empty>;
      const days = new Map<string, L[]>();
      for (const lesson of list) {
        const day = localDate(lesson.starts_at, tz);
        days.set(day, [...(days.get(day) ?? []), lesson]);
      }
      return <div className="student-week-list">{[...days.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([day, lessons]) => (
        <section className={`card student-week-day ${day === today ? "is-today" : ""}`} key={day}>
          <div className="student-week-day-heading"><b>{fmtDayLong(day)}</b>{day === today && <Tag tone="green">Сегодня</Tag>}<span className="muted">{lessons.length} {lessons.length === 1 ? "занятие" : lessons.length < 5 ? "занятия" : "занятий"}</span></div>
          <div className="student-week-lessons">{lessons.map((lesson) => <div className={`student-week-lesson ${lesson.status === "cancelled" ? "is-cancelled" : ""}`} key={lesson.id}>
            <strong>{fmtTimeRange(lesson.starts_at, lesson.ends_at, tz)}</strong>{lesson.status === "cancelled" && <Tag tone="red">Отменено</Tag>}
          </div>)}</div>
        </section>
      ))}</div>;
    }}</Async>
  </>;
}
