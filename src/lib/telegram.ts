import { ANON_KEY, SUPABASE_URL, supabase } from "./supabase";
export type Role = "admin" | "student";
type Tg = { initData: string; ready(): void; expand(): void };
export const tg = () => (window as unknown as { Telegram?: { WebApp?: Tg } }).Telegram?.WebApp;

/** initData уходит на сервер, там проверяется подпись. Роль берём из БД (profiles), а не из ответа клиенту. */
export async function login(): Promise<Role> {
  const app = tg();
  if (!app?.initData) throw new Error("open_in_telegram");
  app.ready(); app.expand();
  const r = await fetch(`${SUPABASE_URL}/functions/v1/telegram-auth`, {
    method: "POST", headers: { "Content-Type": "application/json", apikey: ANON_KEY, Authorization: `Bearer ${ANON_KEY}` }, body: JSON.stringify({ initData: app.initData }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error ?? "auth_failed");
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: j.token_hash, type: "magiclink" });
  if (error || !data.user) throw new Error("auth_failed");
  const { data: p } = await supabase.from("profiles").select("role").eq("id", data.user.id).single();
  if (!p) throw new Error("auth_failed");
  return p.role as Role;
}
export const authMessage = (code: string) =>
  code === "not_registered" ? "Аккаунт пока не подключён. Обратитесь к преподавателю"
  : code === "open_in_telegram" ? "Откройте приложение через Telegram-бота"
  : "Не удалось войти. Попробуйте позже";
