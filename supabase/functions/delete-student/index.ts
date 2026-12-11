// Permanent student removal. The name is verified both here and inside the SQL transaction.
import { cors, fail, HttpError, json, requireAdmin } from "../_shared/auth.ts";

const normalizeName = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase("ru");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  try {
    const { db, userId } = await requireAdmin(req);
    const raw = await req.text();
    if (raw.length > 8_192) throw new HttpError(413, "request_too_large");
    let body: { studentId?: string; confirmationName?: string };
    try { body = JSON.parse(raw) as typeof body; } catch { throw new HttpError(400, "bad_request"); }
    if (!body.studentId || !UUID.test(body.studentId) || typeof body.confirmationName !== "string") {
      throw new HttpError(400, "confirmation_required");
    }

    const { data: student, error: lookupError } = await db
      .from("students")
      .select("first_name,last_name")
      .eq("id", body.studentId)
      .maybeSingle();
    if (lookupError) throw new HttpError(500, "student_lookup_failed");
    if (!student) throw new HttpError(404, "not_found");
    const expected = normalizeName(`${student.last_name ?? ""} ${student.first_name ?? ""}`);
    if (!expected || normalizeName(body.confirmationName) !== expected) {
      throw new HttpError(400, "confirmation_mismatch");
    }

    const { data: linkedUser, error } = await db.rpc("delete_student_full", {
      p_student: body.studentId,
      p_actor: userId,
      p_confirmation_name: body.confirmationName,
    });
    if (error) {
      const status = error.message === "not_found" ? 404 : error.message === "confirmation_mismatch" ? 400 : 400;
      throw new HttpError(status, error.message);
    }

    if (linkedUser) {
      const { error: authError } = await db.auth.admin.deleteUser(linkedUser);
      if (authError) {
        // Invalidate the app profile if Auth deletion is temporarily unavailable.
        await db.from("profiles").delete().eq("id", linkedUser);
        throw new HttpError(500, "auth_user_delete_failed");
      }
    }
    return json({ ok: true });
  } catch (e) { return fail(e); }
});
