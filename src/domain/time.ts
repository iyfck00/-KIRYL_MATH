/** Работа со временем в явном часовом поясе (без внешних библиотек). В БД всегда UTC, показ и ввод — в поясе приложения. */
export function tzOffsetMinutes(utc: Date, tz: string): number {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(utc)) p[x.type] = x.value;
  const asUtc = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return Math.round((asUtc - Math.floor(utc.getTime() / 1000) * 1000) / 60000);
}
/** «Местная дата + время в поясе tz» → момент UTC. */
export function zonedToUtc(date: string, time: string, tz: string): Date {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm);
  let t = guess - tzOffsetMinutes(new Date(guess), tz) * 60000;
  t = guess - tzOffsetMinutes(new Date(t), tz) * 60000;
  return new Date(t);
}
export const localDate = (d: Date | string, tz: string) => new Date(d).toLocaleDateString("sv-SE", { timeZone: tz });
export const localTime = (d: Date | string, tz: string) => new Date(d).toLocaleTimeString("sv-SE", { timeZone: tz, hour: "2-digit", minute: "2-digit" });
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const dayRangeUtc = (date: string, tz: string) => ({ from: zonedToUtc(date, "00:00", tz), to: zonedToUtc(addDays(date, 1), "00:00", tz) });
/** День недели 0 (пн) … 6 (вс) для даты YYYY-MM-DD. */
export const weekdayMon0 = (date: string) => (new Date(`${date}T00:00:00Z`).getUTCDay() + 6) % 7;
export const weekStart = (date: string) => addDays(date, -weekdayMon0(date));
export const monthStart = (date: string) => `${date.slice(0, 7)}-01`;
export function nextMonthStart(date: string): string { const [y, m] = date.split("-").map(Number); return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`; }
export const fmtDateTime = (d: Date | string, tz: string) => new Date(d).toLocaleString("ru-RU", { timeZone: tz, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
export const fmtTimeRange = (a: string, b: string, tz: string) => `${localTime(a, tz)}–${localTime(b, tz)}`;
export const fmtWeekday = (d: Date | string, tz: string) => new Date(d).toLocaleDateString("ru-RU", { timeZone: tz, weekday: "long" });
export const fmtDayLong = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString("ru-RU", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
