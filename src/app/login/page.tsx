import { headers } from "next/headers";
import { supabaseConfig } from "@/lib/supabase/config";
import { allowNameLogin, operatorChoices, type OperatorChoice } from "@/lib/supabase/operator";
import LoginForm from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ changed?: string }> }) {
  const configured = Boolean(process.env.DATABASE_URL || supabaseConfig());
  const allowNames = configured && allowNameLogin((await headers()).get("host"));
  let choices: OperatorChoice[] = [];
  let listError = false;
  if (allowNames) {
    try { choices = await operatorChoices(); }
    catch { listError = true; }
  }
  return <LoginForm configured={configured} choices={choices} allowNames={allowNames}
    listError={listError} changed={(await searchParams).changed === "1"} />;
}
