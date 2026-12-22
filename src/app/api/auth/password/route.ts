import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { passwordChangeSchema } from "@/domain/password-change";
import { boundedBody, sameOrigin } from "@/lib/business/http";
import { businessContext, BusinessError } from "@/lib/business/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { supabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServer } from "@/lib/supabase/server";
import { withOperatorChange } from "@/lib/supabase/operator-change";
import { recordPasswordChange } from "@/lib/supabase/password-history";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function POST(request: Request) {
  if (!sameOrigin(request) || process.env.DATABASE_URL) return fail("許可されていない操作です。", 403);
  try {
    const context = await businessContext();
    if (context.role !== "admin" || !context.hosted) return fail("管理者でログインしてください。", 403);
    const parsed = passwordChangeSchema.safeParse(JSON.parse(new TextDecoder().decode(await boundedBody(request, 4096))));
    if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "入力内容を確認してください。", 400);
    const { currentPassword, newPassword, operatorId } = parsed.data;
    const config = supabaseConfig();
    const { data: { user } } = await context.hosted.auth.getUser();
    if (!config || !user?.email || user.id !== context.userId) return fail("再ログインしてください。", 401);

    // Reauthenticate without replacing the browser session or the server-only admin client.
    const verifier = createClient(config.url, config.key, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
    const verified = await verifier.auth.signInWithPassword({ email: user.email, password: currentPassword });
    if (verified.error?.status === 429) return fail("しばらく待ってから再度お試しください。", 429);
    if (verified.error || !verified.data.user) return fail("現在の管理者パスワードを確認してください。", 403);
    try {
      if (verified.data.user.id !== context.userId) return fail("再ログインしてください。", 403);
      const admin = createSupabaseAdmin();
      const targetId = operatorId ?? context.userId;
      const { data: members, error } = await admin.from("profiles").select("user_id,role,is_active,display_name")
        .in("user_id", [context.userId, targetId]);
      if (error) return fail("利用者情報を取得できませんでした。", 503);
      const actor = members.find(row => row.user_id === context.userId);
      const target = members.find(row => row.user_id === targetId);
      if (!actor?.is_active || actor.role !== "admin" ||
          (operatorId && (!target?.is_active || target.role !== "operator"))) {
        return fail("変更できるのはご自身と有効な一般ユーザーのみです。", 403);
      }
      const updated = operatorId
        ? await withOperatorChange(context.userId, operatorId, undefined, async () =>
            admin.auth.admin.updateUserById(operatorId, { password: newPassword }))
        : await verifier.auth.updateUser({ password: newPassword });
      if (updated.error) return fail("パスワードを変更できませんでした。別のパスワードでお試しください。", 400);
      if (!operatorId) await (await createSupabaseServer(true)).auth.signOut({ scope: "local" });
      await recordPasswordChange(context.userId, context.name, targetId, target?.display_name ?? context.name);
      return NextResponse.json({ ok: true }, { headers });
    } finally {
      await verifier.auth.signOut({ scope: "local" });
    }
  } catch (cause) {
    if (cause instanceof BusinessError) return fail(cause.message, cause.status);
    if (cause instanceof SyntaxError) return fail("入力内容を確認してください。", 400);
    return fail("パスワード変更の結果を確認できませんでした。接続を確認してください。", 503);
  }
}
