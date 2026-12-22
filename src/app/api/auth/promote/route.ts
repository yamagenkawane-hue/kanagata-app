import { NextResponse } from "next/server";
import { loginEmail } from "@/domain/login-user";
import { promotionSchema } from "@/domain/operator-registration";
import { boundedBody, sameOrigin } from "@/lib/business/http";
import { businessContext, BusinessError } from "@/lib/business/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { withOperatorChange } from "@/lib/supabase/operator-change";
import { recordPasswordChange } from "@/lib/supabase/password-history";

const headers = { "Cache-Control": "private, no-store" };
const fail = (error: string, status: number) => NextResponse.json({ error }, { status, headers });

export async function POST(request: Request) {
  if (!sameOrigin(request) || process.env.DATABASE_URL) return fail("許可されていない操作です。", 403);
  try {
    const context = await businessContext();
    if (context.role !== "admin" || !context.hosted) return fail("管理者でログインしてください。", 403);
    const parsed = promotionSchema.safeParse(JSON.parse(new TextDecoder().decode(await boundedBody(request, 4096))));
    if (!parsed.success) return fail("氏名・ユーザーID・8文字以上のパスワードと確認入力を確認してください。", 400);
    const { operatorId, userId, password, expected, name, active } = parsed.data;
    await withOperatorChange(context.userId, operatorId, expected, async promote => {
      const admin = createSupabaseAdmin();
      const { error } = await admin.auth.admin.updateUserById(operatorId, {
        email: loginEmail(userId), password, email_confirm: true, app_metadata: { login_user_id: userId },
      });
      if (error) throw new BusinessError("IDの重複とパスワードの条件を確認してください。", 400);
      await recordPasswordChange(context.userId, context.name, operatorId, name);
      await promote(name, active);
    });
    return NextResponse.json({ ok: true }, { headers });
  } catch (cause) {
    if (cause instanceof BusinessError) return fail(cause.message, cause.status);
    if (cause instanceof SyntaxError) return fail("入力内容を確認してください。", 400);
    return fail("管理者に変更できませんでした。接続を確認してください。", 503);
  }
}
