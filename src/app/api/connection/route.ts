import {localMember} from "@/lib/postgres/auth";
import { NextResponse } from "next/server";
import { supabaseConfig } from "@/lib/supabase/config";
import { createSupabaseServer } from "@/lib/supabase/server";
import { operatorContext } from "@/lib/supabase/operator";
export async function GET() {
  const headers = { "Cache-Control": "private, no-store" };
  if(process.env.DATABASE_URL){try{const member=await localMember();return NextResponse.json({configured:true,authenticated:Boolean(member),role:member?.role,backend:"postgresql"},{status:member?200:401,headers});}catch{return NextResponse.json({configured:true,message:"PostgreSQLに接続できません。"},{status:503,headers});}}
  if (!supabaseConfig()) return NextResponse.json({ configured: false, message: "URLまたはPublishable keyが未設定です。" }, { headers });
  try {
    const operator = await operatorContext();
    if (operator !== undefined) return NextResponse.json({configured:true, authenticated:!!operator, role:operator?.role, databaseReady:!!operator}, {status:operator?200:401,headers});
    const client = await createSupabaseServer(); const { data, error } = await client.auth.getUser();
    if (error || !data.user) return NextResponse.json({ configured: true, authenticated: false }, { status: 401, headers });
    const result = await client.from("profiles").select("role,is_active").eq("user_id", data.user.id).maybeSingle();
    if (result.error) return NextResponse.json({ configured: true, authenticated: true, databaseReady: false, message: "テーブルの作成とRLS設定を確認してください。" }, { headers });
    if (!result.data?.is_active) return NextResponse.json({ configured: true, authenticated: true, databaseReady: true, authorized: false }, { status: 403, headers });
    return NextResponse.json({ configured: true, authenticated: true, databaseReady: true, role: result.data.role }, { headers });
  } catch { return NextResponse.json({ message: "Supabaseに接続できません。" }, { status: 503, headers }); }
}
