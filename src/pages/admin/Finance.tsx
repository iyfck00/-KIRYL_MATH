import { useState } from "react";
import { useAuth } from "../../app/AuthContext";
import { Async, Empty, Tag } from "../../components/ui";
import { totals } from "../../domain/lessonState";
import { addDays, fmtDateTime, localDate, monthStart, nextMonthStart, weekStart, zonedToUtc } from "../../domain/time";
import { one, q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type R = { id: string; student_id: string; starts_at: string; conducted_at: string | null; students: { first_name: string; last_name: string } | { first_name: string; last_name: string }[] | null;
  lesson_finance: { price_snapshot: number; paid_at: string | null } | { price_snapshot: number; paid_at: string | null }[] | null };
type Preset = "today" | "week" | "month" | "custom";

export default function Finance() {
  const { tz } = useAuth();
  const today = localDate(new Date(), tz);
  const [preset, setPreset] = useState<Preset>("month");
  const [custom, setCustom] = useState({ from: monthStart(today), to: today });
  const [from, to] = preset === "today" ? [today, addDays(today, 1)] : preset === "week" ? [weekStart(today), addDays(weekStart(today), 7)] : preset === "month" ? [monthStart(today), nextMonthStart(today)] : [custom.from, addDays(custom.to, 1)];
  const s = useAsync(() => q<R[]>(supabase.from("lessons").select("id,student_id,starts_at,conducted_at,students(first_name,last_name),lesson_finance(price_snapshot,paid_at)")
    .eq("status", "scheduled").not("conducted_at", "is", null).gte("starts_at", zonedToUtc(from, "00:00", tz).toISOString()).lt("starts_at", zonedToUtc(to, "00:00", tz).toISOString()).order("starts_at", { ascending: false })), [from, to, tz]);
  const label: Record<Preset, string> = { today: "Сегодня", week: "Неделя", month: "Месяц", custom: "Период" };
  return (
    <>
      <h1>Финансы</h1>
      <div className="seg">{(Object.keys(label) as Preset[]).map((p) => <button key={p} className={`btn ${preset === p ? "on" : ""}`} onClick={() => setPreset(p)}>{label[p]}</button>)}</div>
      {preset === "custom" && <div className="row" style={{ marginTop: 8 }}><label className="grow">С<input type="date" value={custom.from} onChange={(e) => setCustom({ ...custom, from: e.target.value })} /></label><label className="grow">По<input type="date" value={custom.to} onChange={(e) => setCustom({ ...custom, to: e.target.value })} /></label></div>}
      <Async s={s}>{(rows) => {
        const t = totals(rows.map((r) => ({ status: "scheduled", conducted: !!r.conducted_at, paid: !!one(r.lesson_finance)?.paid_at, price: Number(one(r.lesson_finance)?.price_snapshot ?? 0) })));
        const perStudent = new Map<string, { id: string; name: string; received: number; pending: number; count: number }>();
        rows.forEach((r) => { const student = one(r.students); const key = r.student_id; const x = perStudent.get(key) ?? { id: key, name: `${student?.last_name ?? ""} ${student?.first_name ?? ""}`.trim() || "Ученик", received: 0, pending: 0, count: 0 }; const f = one(r.lesson_finance); const price = Number(f?.price_snapshot ?? 0); if (f?.paid_at) x.received += price; else x.pending += price; x.count++; perStudent.set(key, x); });
        return (
          <>
            <div className="row"><div className="card grow"><span className="muted">Получено</span><b>{t.received}</b></div><div className="card grow"><span className="muted">Ожидает оплаты</span><b>{t.pending}</b></div></div>
            <div className="row"><div className="card grow"><span className="muted">Проведено занятий</span><b>{rows.length}</b></div><div className="card grow"><span className="muted">Учеников с занятиями</span><b>{perStudent.size}</b></div></div>
            <h2>Сводка по ученикам</h2>
            {perStudent.size === 0 ? <Empty>Нет финансовых записей за выбранный период.</Empty> : [...perStudent.values()].sort((a,b) => b.received + b.pending - (a.received + a.pending)).map((x) => <div className="card" key={x.id}><b>{x.name}</b><span className="muted">Занятий: {x.count}</span><div className="row between"><span>Получено</span><b>{x.received.toFixed(2)}</b></div><div className="row between"><span>Долг</span><b>{x.pending.toFixed(2)}</b></div></div>)}
            <h2>История</h2>
            {rows.length === 0 ? <Empty>Проведённых занятий за выбранный период нет.</Empty> : rows.map((r) => { const f = one(r.lesson_finance); const st = one(r.students); return (
              <div className="card" key={r.id}><div className="row between"><span>{st?.last_name} {st?.first_name}</span><b>{f?.price_snapshot}</b></div>
                <div className="row between"><span className="muted">{fmtDateTime(r.starts_at, tz)}</span><Tag tone={f?.paid_at ? "green" : "orange"}>{f?.paid_at ? "Оплачено" : "Ожидает оплаты"}</Tag></div></div>); })}
          </>
        );
      }}</Async>
    </>
  );
}
