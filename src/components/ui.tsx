import { ReactNode } from "react";
import type { Tone } from "../domain/lessonState";

export const Loading = () => <p className="muted">Загрузка…</p>;
export const ErrorBox = ({ msg }: { msg: string | null }) => (msg ? <p className="err" role="alert">{msg}</p> : null);
export const Empty = ({ children }: { children: ReactNode }) => <div className="card muted">{children}</div>;
export const Tag = ({ tone, children }: { tone: Tone; children: ReactNode }) => <span className={`tag ${tone}`}>{children}</span>;
export function Btn({ children, onClick, primary, disabled, type = "button" }: { children: ReactNode; onClick?: () => void; primary?: boolean; disabled?: boolean; type?: "button" | "submit" }) {
  return <button type={type} className={primary ? "btn primary" : "btn"} onClick={onClick} disabled={disabled}>{children}</button>;
}
export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className="sheet" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><b>{title}</b><button className="btn" onClick={onClose} aria-label="Закрыть">✕</button></div>
        {children}
      </div>
    </div>
  );
}
export function Async<T>({ s, children, empty }: { s: { data: T | null; error: string | null; loading: boolean }; children: (d: T) => ReactNode; empty?: (d: T) => boolean }) {
  if (s.loading && !s.data) return <Loading />;
  if (s.error) return <ErrorBox msg={s.error} />;
  if (s.data === null) return null;
  return <>{children(s.data)}</>;
}
