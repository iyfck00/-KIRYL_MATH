import { supabase } from "./supabase";

const MESSAGES: Record<string, string> = {
  forbidden: "Недостаточно прав", not_started: "Сначала нажмите «Приступить к тесту»", not_found: "Запись не найдена", lesson_cancelled: "Отменённое занятие нельзя провести или оплатить",
  already_conducted: "Проведённое занятие нельзя отменить", not_conducted: "Оплатить можно только проведённое занятие", bad_time: "Время окончания должно быть позже начала",
  bad_weeks: "Число недель: от 1 до 52", student_not_found: "Ученик не найден или в архиве", overlap: "В это время уже есть другое занятие",
  due_in_past: "Дедлайн должен быть в будущем", already_completed: "Тест уже завершён", expired: "Срок выполнения истёк", not_available: "Задание недоступно",
  folder_not_empty: "Папка не пуста: сначала переместите содержимое", folder_cycle: "Нельзя переместить папку внутрь самой себя", bad_test: "В файле теста есть ошибка",
  bad_timezone: "Неизвестный часовой пояс", cannot_pay_unconducted_or_cancelled: "Оплата недоступна для этого занятия",
};
export function humanError(e: unknown): string {
  const err = e as { message?: string; code?: string };
  if (err?.code === "23505") return "Такая запись уже существует (например, этот Telegram ID уже используется)";
  const msg = err?.message ?? "";
  const key = Object.keys(MESSAGES).find((k) => msg === k || msg.startsWith(`${k}:`) || msg.includes(k));
  if (key) { const extra = msg.split(":")[1]; return MESSAGES[key] + (key === "overlap" && extra ? ` (${extra})` : ""); }
  return msg || "Что-то пошло не так. Попробуйте ещё раз";
}
export async function rpc<T = unknown>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw new Error(humanError(error));
  return data as T;
}
type Res<T> = PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>;
export async function q<T>(b: Res<T>): Promise<T> {
  const { data, error } = await b;
  if (error) throw new Error(humanError(error));
  return data as T;
}
export const one = <T,>(x: T | T[] | null | undefined): T | null => (Array.isArray(x) ? x[0] ?? null : x ?? null);
