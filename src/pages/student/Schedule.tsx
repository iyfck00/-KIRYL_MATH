import { useAuth } from "../../app/AuthContext";
import { Async, Empty, Tag } from "../../components/ui";
import { fmtDayLong, fmtTimeRange, localDate } from "../../domain/time";
import { q } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { supabase } from "../../lib/supabase";

type L = { id: string; starts_at: string; ends_at: string; status: "scheduled" | "cancelled" };
export default function StudentSchedule() {
  const { tz } = useAuth();
  const s = useAsync(() => q<L[]>(supabase.from("lessons").select("id,starts_at,ends_at,status").gte("starts_at", new Date(Date.now() - 3600_000).toISOString()).order("starts_at").limit(60)), []);
  return (
    <>
      <h1>Моё расписание</h1>
      <Async s={s}>{(list) => list.length === 0 ? <Empty>Ближайших занятий нет.</Empty> : list.map((l) => (
        <div className="card" key={l.id}><b style={{ textTransform: "capitalize" }}>{fmtDayLong(localDate(l.starts_at, tz))}</b><span>{fmtTimeRange(l.starts_at, l.ends_at, tz)}</span>{l.status === "cancelled" && <span><Tag tone="red">Отменено</Tag></span>}</div>
      ))}</Async>
    </>
  );
}
