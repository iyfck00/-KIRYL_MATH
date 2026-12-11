import { createClient, SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, content-type, x-confirm, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export class HttpError extends Error {
  constructor(public status: number, msg: string) {
    super(msg);
  }
}

export const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), {
    status: s,
    headers: {
      ...cors,
      "Content-Type": "application/json",
    },
  });

export const serviceClient = (): SupabaseClient =>
  createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

/** Проверяет JWT вызывающего и роль admin в БД. */
export async function requireAdmin(req: Request) {
  const jwt = (req.headers.get("Authorization") ?? "").replace(
    /^Bearer\s+/i,
    "",
  );

  if (!jwt) throw new HttpError(401, "unauthorized");

  const db = serviceClient();

  const { data, error } = await db.auth.getUser(jwt);

  if (error || !data.user) {
    throw new HttpError(401, "unauthorized");
  }

  const { data: p } = await db
    .from("profiles")
    .select("role")
    .eq("id", data.user.id)
    .maybeSingle();

  if (p?.role !== "admin") {
    throw new HttpError(403, "forbidden");
  }

  return {
    db,
    userId: data.user.id,
  };
}

export const fail = (e: unknown) =>
  e instanceof HttpError
    ? json({ error: e.message }, e.status)
    : json({ error: "server_error" }, 500);