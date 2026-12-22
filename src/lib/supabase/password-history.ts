import "server-only";
import { createSupabaseAdmin } from "./admin";
import { BusinessError } from "@/lib/business/server";

// Supabase Auth updates credentials outside the planning database transaction.
// Only send the actor and the affected account, never any password fields.
export async function recordPasswordChange(actorId:string, actorName:string, targetId:string, targetName:string) {
  const { error } = await createSupabaseAdmin().from("change_logs").insert({
    actor_id:actorId, entity_type:"history:password", entity_id:targetId,
    after_data:{actor:actorName, label:targetName, action:"変更", values:null},
  });
  if (error) throw new BusinessError("パスワードは設定されましたが、履歴の記録に失敗しました。利用者の状態を確認してください。",503);
}
