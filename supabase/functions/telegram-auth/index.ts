// Серверная проверка Telegram initData и выдача одноразовой magic-link сессии.
// Секреты BOT_TOKEN и ADMIN_TELEGRAM_ID хранятся только в Supabase Secrets.
import { cors, json, serviceClient } from "../_shared/auth.ts";

const enc = new TextEncoder();
const MAX_INIT_DATA_LENGTH = 16_384;
const MAX_AUTH_AGE_SECONDS = 60 * 60;

async function hmac(key: Uint8Array, data: string): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, enc.encode(data)));
}
const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

async function verify(initData: string, botToken: string) {
  if (!initData || initData.length > MAX_INIT_DATA_LENGTH) return null;

  const p = new URLSearchParams(initData);
  const entries = [...p.entries()];
  // Дубликаты параметров неоднозначны и не должны приниматься.
  if (new Set(entries.map(([k]) => k)).size !== entries.length) return null;

  const hash = p.get("hash");
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) return null;
  p.delete("hash");

  const dataCheckString = [...p.entries()]
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([k, v]) => `${k}=${v}`)
    .join("\n");

  const secretKey = await hmac(enc.encode("WebAppData"), botToken);
  const calculated = hex(await hmac(secretKey, dataCheckString));
  let diff = calculated.length ^ hash.length;
  for (let i = 0; i < Math.min(calculated.length, hash.length); i++) {
    diff |= calculated.charCodeAt(i) ^ hash.toLowerCase().charCodeAt(i);
  }
  if (diff !== 0) return null;

  const authDateRaw = p.get("auth_date");
  if (!authDateRaw || !/^\d+$/.test(authDateRaw)) return null;
  const authDate = Number(authDateRaw);
  const age = Math.floor(Date.now() / 1000) - authDate;
  if (!Number.isSafeInteger(authDate) || age < 0 || age > MAX_AUTH_AGE_SECONDS) return null;

  try {
    const user = JSON.parse(p.get("user") ?? "null") as { id?: unknown } | null;
    if (!user || !Number.isSafeInteger(user.id) || Number(user.id) <= 0) return null;
    return { id: Number(user.id) };
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);

  try {
    const botToken = Deno.env.get("BOT_TOKEN");
    const adminRaw = Deno.env.get("ADMIN_TELEGRAM_ID");
    const adminId = Number(adminRaw);
    if (!botToken || !adminRaw || !Number.isSafeInteger(adminId) || adminId <= 0) {
      return json({ error: "server_configuration_error" }, 500);
    }

    const rawBody = await req.text();
    if (rawBody.length > 32_768) return json({ error: "request_too_large" }, 413);
    const body = JSON.parse(rawBody) as { initData?: unknown };
    const user = await verify(String(body.initData ?? ""), botToken);
    if (!user) return json({ error: "invalid_init_data" }, 401);

    const db = serviceClient();
    const isAdmin = user.id === adminId;
    const { data: student, error: studentError } = await db
      .from("students").select("id").eq("telegram_id", user.id).eq("active", true).maybeSingle();
    if (studentError) return json({ error: "server_error" }, 500);
    if (!isAdmin && !student) return json({ error: "not_registered" }, 403);

    const email = `tg${user.id}@users.kirylmath.invalid`;
    const { error: createError } = await db.auth.admin.createUser({ email, email_confirm: true });
    if (createError && createError.code !== "email_exists") {
      return json({ error: "auth_failed" }, 500);
    }

    const { data: link, error: linkError } = await db.auth.admin.generateLink({ type: "magiclink", email });
    if (linkError || !link?.user?.id || !link.properties?.hashed_token) {
      return json({ error: "auth_failed" }, 500);
    }

    const uid = link.user.id;
    const { error: profileError } = await db.from("profiles").upsert(
      { id: uid, role: isAdmin ? "admin" : "student", telegram_id: user.id },
      { onConflict: "id" },
    );
    if (profileError) return json({ error: "auth_failed" }, 500);

    if (!isAdmin) {
      const { error: bindError } = await db.from("students").update({ profile_id: uid }).eq("id", student!.id);
      if (bindError) return json({ error: "auth_failed" }, 500);
    }

    return json({ token_hash: link.properties.hashed_token });
  } catch {
    return json({ error: "server_error" }, 500);
  }
});
