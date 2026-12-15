import { Async, Empty, Tag } from "../../components/ui";
import { fmtDateTime } from "../../domain/time";
import { rpc } from "../../lib/api";
import { useAsync } from "../../lib/hooks";
import { useAuth } from "../../app/AuthContext";

type Item = { starts_at: string; price: number; paid_at: string | null };
type Summary = { conducted: number; received: number; outstanding: number; items: Item[] };
const money = (n: number) => new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(n);

export default function StudentFinance() {
  const { role, tz } = useAuth();
  if (role !== "student") return <div className="muted">Доступ разрешён только студентам.</div>;
  
  const s = useAsync(() => rpc<Summary>("student_finance_summary"), []);
  return <><h1>Мои финансы</h1><p className="muted">Здесь показана стоимость проведённых занятий и состояние оплаты.</p>
    <Async s={s}>{(x) => <>
      <div className="student-finance-metrics">
        <div className="card"><span className="muted">Оплачено</span><strong>{money(x.received)}</strong></div>
        <div className="card"><span className="muted">К оплате</span><strong>{money(x.outstanding)}</strong></div>
        <div className="card"><span className="muted">Проведено занятий</span><strong>{x.conducted}</strong></div>
      </div>
      <h2>История занятий</h2>
      {!x.items.length ? <Empty>Проведённых занятий пока нет.</Empty> : x.items.map((it, i) => <div className="card student-finance-row" key={`${it.starts_at}-${i}`}>
        <div><b>{fmtDateTime(it.starts_at, tz)}</b><span className="muted">Стоимость занятия</span></div>
        <div className="student-finance-price"><strong>{money(it.price)}</strong><Tag tone={it.paid_at ? "green" : "orange"}>{it.paid_at ? "Оплачено" : "Ожидает оплаты"}</Tag></div>
      </div>)}
      <p className="muted">Если сумма или статус оплаты выглядят неверно, свяжись с преподавателем.</p>
    </>}</Async>
  </>;
}
