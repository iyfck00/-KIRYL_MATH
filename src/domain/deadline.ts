import { addDays, localDate, localTime, zonedToUtc } from "./time.ts";
export const GRACE_DAYS = 7;
/** Конец льготного периода = дедлайн + 7 календарных дней по местному времени (как grace_end() в БД). Ровно в этот момент задание уже недоступно. */
export function graceEnd(due: Date | string, tz: string): Date {
  return zonedToUtc(addDays(localDate(due, tz), GRACE_DAYS), localTime(due, tz), tz);
}
export type TaskState = "open" | "overdue" | "expired";
export function taskState(due: Date | string, now: Date, tz: string): TaskState {
  const d = new Date(due);
  if (now < d) return "open";
  return now < graceEnd(d, tz) ? "overdue" : "expired";
}
