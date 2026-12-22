import {registerLocalUser} from "@/lib/postgres/auth";
import { NextResponse } from "next/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { businessContext, BusinessError } from "@/lib/business/server";
import { boundedBody, sameOrigin } from "@/lib/business/http";
import { loginUserSchema, loginEmail } from "@/domain/login-user";
import { randomUUID } from "node:crypto";
import { operatorRegistration } from "@/domain/operator-registration";

export async function POST(request: Request) {
  try {
    if (!sameOrigin(request)) throw new BusinessError("許可されていない要求です", 403);
    const body = JSON.parse(new TextDecoder().decode(await boundedBody(request, 4096)));
    const parsed = !process.env.DATABASE_URL && body?.initial !== true
      ? operatorRegistration.safeParse(body)
      : loginUserSchema.safeParse(body);
    if (!parsed.success) throw new BusinessError("登録内容を確認してください。一般ユーザーは氏名のみで登録します。");
    const input = parsed.data;
    let actor: string | null = null;
    if (input.initial) {
      if (input.role !== "admin") throw new BusinessError("最初の利用者は管理者です");
    } else {
      const context = await businessContext();
      if (context.role !== "admin") throw new BusinessError("管理者のみ登録できます", 403);
      actor = context.userId;
      if (!input.expected) throw new BusinessError("画面を再読み込みしてください");
    }
    if(process.env.DATABASE_URL && "userId" in input){
      try{await registerLocalUser(input,actor);}catch(cause){const code=(cause as {code?:string}).code;if(code==="23505")throw new BusinessError("このユーザーIDは登録済みです",409);if(code==="42501"||code==="PT409"||code==="40001")throw new BusinessError("登録権限または更新状態を確認してください",code==="42501"?403:409);throw new BusinessError("登録できませんでした。パスワードはUTF-8で72バイト以内にしてください。",400);}
      return NextResponse.json({ok:true},{headers:{"Cache-Control":"no-store"}});
    }
    const admin = createSupabaseAdmin();
    if (!actor) {
      const check = await admin.from("profiles").select("user_id").limit(1);
      if (check.error) throw new BusinessError("初期SQLを適用してください", 503);
      if (check.data.length) throw new BusinessError("初回登録は完了しています。管理者でログインしてください", 409);
    }
    const created = await admin.auth.admin.createUser("userId" in input
      ? { email: loginEmail(input.userId), password: input.password, email_confirm: true, app_metadata: { login_user_id: input.userId } }
      : { email: `operator+${randomUUID()}@users.kanagata.invalid`, email_confirm: true });
    if (created.error || !created.data.user) throw new BusinessError("ユーザーを作成できませんでした。ユーザーIDの重複とパスワード条件を確認してください");
    const saved = await admin.rpc("register_login_profile", { new_user: created.data.user.id, actor, display_name: input.name, new_role: input.role, expected: input.expected ?? null });
    if (saved.error) {
      const rollback = await admin.auth.admin.deleteUser(created.data.user.id);
      if (rollback.error) throw new BusinessError("プロフィール登録に失敗しました。作成されたAuthアカウントの確認が必要です", 503);
      throw new BusinessError(["PT409", "40001"].includes(saved.error.code) ? "他の利用者が更新しました。再読み込みしてください" : "利用者登録に失敗しました。追加SQLの適用と初回登録状態を確認してください", ["PT409", "40001"].includes(saved.error.code) ? 409 : 400);
    }
    return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
  } catch (cause) {
    const status = cause instanceof BusinessError ? cause.status : cause instanceof SyntaxError ? 400 : 503;
    return NextResponse.json({ error: cause instanceof BusinessError ? cause.message : "登録に失敗しました。サーバー専用キーと追加SQLを確認してください" }, { status, headers: { "Cache-Control": "no-store" } });
  }
}
