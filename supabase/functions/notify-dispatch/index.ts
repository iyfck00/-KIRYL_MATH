// Очередь Telegram-уведомлений. Вызывать по расписанию каждые 5 минут с заголовком x-cron-secret. Токен бота — только в секретах.
import { json, serviceClient } from "../_shared/auth.ts";

const fmt = (iso: string, tz: string, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("ru-RU", { timeZone: tz, ...o }).format(new Date(iso));

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  if (!secret || req.headers.get("x-cron-secret") !== secret) return json({ error: "forbidden" }, 403);
  const token = Deno.env.get("BOT_TOKEN");
  if (!token) return json({ error: "bot_not_configured" }, 500);
  const db = serviceClient();
  const { data: s } = await db.from("app_settings").select("timezone").eq("id", 1).single();
  const tz = s?.timezone ?? "Europe/Minsk";
  const { error: enqueueError } = await db.rpc("enqueue_lesson_reminders");
  if (enqueueError) return json({ error: "enqueue_failed" }, 500);
  const { error: theoryError } = await db.rpc("enqueue_theory_notifications");
  if (theoryError) return json({ error: "theory_enqueue_failed" }, 500);
  let sent = 0, failed = 0;
  for (let round = 0; round < 5; round++) {
    const { data: jobs, error: claimError } = await db.rpc("claim_notification_jobs", { p_limit: 20 });
    if (claimError) return json({ error: "claim_failed", sent, failed }, 500);
    if (!jobs?.length) break;
    for (const j of jobs as { job_id: string; kind: string; payload: Record<string, string>; telegram_id: number }[]) {
      const text = j.kind === "lesson_reminder"
        ? `Напоминание: сегодня в ${fmt(j.payload.starts_at, tz, { hour: "2-digit", minute: "2-digit" })} занятие по математике.`
        : j.kind === "new_test"
          ? `Тебе назначен новый тест «${j.payload.title}». Выполнить до ${fmt(j.payload.due_at, tz, { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}.`
          : `В библиотеке теории появился новый материал: «${j.payload.title}». Открой раздел «Теория» в приложении.`;
      let ok = false, retry = true, err = "";
      try {
        const r = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ chat_id: j.telegram_id, text }) });
        ok = r.ok;
        if (!ok) { err = `tg_${r.status}`; retry = r.status === 429 || r.status >= 500; }   // 400/403: бот не запущен или заблокирован — повтор бесполезен
      } catch { err = "network"; }
      const { error: finishError } = await db.rpc("finish_notification_job", { p_id: j.job_id, p_ok: ok, p_retry: retry, p_err: err });
      if (finishError) failed++;
      else ok ? sent++ : failed++;
    }
  }
  return json({ sent, failed });
});
