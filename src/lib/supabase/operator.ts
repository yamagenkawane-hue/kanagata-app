import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createSupabaseAdmin } from "./admin";
import { createSupabaseServer } from "./server";

const cookieName = "kplan_operator";
const hash = (token: string) => createHash("sha256").update(token).digest("hex");
export type OperatorChoice = { id: string; name: string };

// Name selection is for the PC running KPLAN. Do not publish the directory on a public site.
export function allowNameLogin(host: string | null) {
  return !process.env.DATABASE_URL && !!host && /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(host);
}

export async function operatorChoices(): Promise<OperatorChoice[]> {
  const { data, error } = await createSupabaseAdmin().rpc("operator_request", { action: "list" });
  if (error || !Array.isArray(data)) throw new Error("担当者一覧を取得できませんでした。");
  return data;
}

export async function operatorLogout() {
  const jar = await cookies();
  const token = jar.get(cookieName)?.value;
  if (!token) return;
  const { error } = await createSupabaseAdmin().rpc("operator_request", { action: "logout", session_hash: hash(token) });
  if (error) throw new Error("ログアウトできませんでした。");
  jar.delete(cookieName);
}

export async function operatorLogin(id: string, secure: boolean) {
  // Clear any password session first so removing the operator cookie cannot restore admin access.
  const client = await createSupabaseServer(true);
  const { error: signOutError } = await client.auth.signOut({ scope: "local" });
  if (signOutError) throw signOutError;
  await operatorLogout();
  const token = randomBytes(32).toString("hex");
  const { data, error } = await createSupabaseAdmin().rpc("operator_request", {
    action: "login", member_id: id, session_hash: hash(token),
  });
  if (error) throw error;
  if (data !== true) return false;
  (await cookies()).set(cookieName, token, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 43200 });
  return true;
}

export async function operatorContext() {
  const token = (await cookies()).get(cookieName)?.value;
  if (!token) return undefined;
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const admin = createSupabaseAdmin();
  const session_hash = hash(token);
  const { data, error } = await admin.rpc("operator_request", { action: "member", session_hash });
  if (error?.code === "42501") return null;
  if (error || !data?.id) throw new Error("ログイン状態を確認できませんでした。");
  const client = {
    async rpc(name: string, args: Record<string, unknown> = {}) {
      if (name === "read_planning") return admin.rpc("operator_request", { action: "read", session_hash });
      if (name === "save_maintenance") return admin.rpc("save_maintenance", {...args,session_hash,actor_id:null});
      if (name === "save_drag") return admin.rpc("save_drag", {
        session_hash, actor_id: null, changes: args.changes, expected: args.expected,
      });
      if (name === "save_actual" && args.remove_log === false) {
        return admin.rpc("operator_request", { action: "actual", session_hash, work: args.payload, revision: args.expected });
      }
      throw new Error("一般ユーザーでは操作できません。");
    },
  };
  return { client, hosted: null, userId: data.id as string, name: data.name as string, role: "operator" as const };
}
