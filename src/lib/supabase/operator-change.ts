import "server-only";
import { randomUUID } from "node:crypto";
import { BusinessError } from "@/lib/business/server";
import { createSupabaseAdmin } from "./admin";

export async function withOperatorChange<T>(
  actorId: string, operatorId: string, revision: number | undefined,
  work: (promote: (name: string, active: boolean) => Promise<void>) => Promise<T>,
) {
  const admin = createSupabaseAdmin();
  const key = { actor_id: actorId, target_id: operatorId, change_key: randomUUID() };
  const { error } = await admin.rpc("operator_change", { ...key, revision, action: "reserve" });
  if (error?.code === "42501") throw new BusinessError("一般ユーザーを選択してください。", 403);
  if (error) throw new BusinessError("更新状態を確認できません。画面を更新してやり直してください。", 409);
  try {
    return await work(async (name, active) => {
      const result = await admin.rpc("operator_change", {
        ...key, revision, action: "promote", details: { name, active },
      });
      if (result.error) throw new BusinessError("IDとパスワードは設定済みですが、役割を変更できませんでした。画面を更新して再度設定してください。", 409);
    });
  } finally {
    await admin.rpc("operator_change", { ...key, action: "release" });
  }
}
