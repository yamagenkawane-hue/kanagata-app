import {readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import pg from "pg";

export const stateDir=join(process.env.LOCALAPPDATA??".","KPlan","Postgres18");
export async function localUrls(){
  const setting=async file=>(await readFile(join(stateDir,file),"utf8")).trim().split("=").slice(1).join("=");
  const owner=new URL(await setting("admin.env"));
  const app=new URL(await setting("app.env"));
  if(owner.hostname!=="127.0.0.1"||app.host!==owner.host||app.pathname!=="/kanagata")throw Error("金型用のローカルDB設定を確認してください。");
  return {owner,app};
}
export async function prepare(){
  const {owner,app}=await localUrls();
  const db=new pg.Client({connectionString:owner.href});
  await db.connect();
  try{
    if(!(await db.query("select 1 from pg_database where datname='kanagata'")).rowCount)await db.query("create database kanagata");
  }finally{await db.end();}
  owner.pathname="/kanagata";
  const client=new pg.Client({connectionString:owner.href});
  await client.connect();
  try{
    if((await client.query("select to_regclass('auth.app_sessions') is not null as ready")).rows[0].ready)return;
    await client.query("begin");
    for(const role of ["anon","authenticated","service_role","kplan_app"]){
      if((await client.query("select 1 from pg_roles where rolname=$1",[role])).rowCount)throw Error("金型専用の新規クラスタを指定してください。");
      if(role==="kplan_app"){
        const {rows}=await client.query("select quote_literal($1) as password",[decodeURIComponent(app.password)]);
        await client.query("create role kplan_app login password "+rows[0].password);
      }else await client.query("create role "+role+" nologin");
    }
    await client.query(`revoke all on database kanagata from public; grant connect on database kanagata to kplan_app;
      create schema auth; create table auth.users(id uuid primary key default gen_random_uuid(),email text not null,encrypted_password text not null,banned_until timestamptz);
      create unique index users_email on auth.users(lower(email));
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
    const root=new URL("../supabase/migrations/",import.meta.url);
    for(const file of (await readdir(root)).filter(f=>f.endsWith(".sql")).sort()){
      // Run the entire new database bootstrap in one transaction, including historical migrations.
      const sql=(await readFile(new URL(file,root),"utf8")).replace(/^\s*begin;\s*$/im,"").replace(/^\s*commit;\s*$/im,"");
      await client.query(sql);
    }
    await client.query(`create view auth.app_members as select user_id,display_name,role,is_active from public.profiles;
      create table auth.app_sessions(token_hash text primary key,user_id uuid not null references auth.users(id) on delete cascade,expires_at timestamptz not null);
      create index app_sessions_expiry on auth.app_sessions(expires_at);
      grant usage on schema public,auth to kplan_app;
      grant select on auth.app_members to kplan_app;
      grant select(id,email,encrypted_password,banned_until),insert(email,encrypted_password) on auth.users to kplan_app;
      grant select,insert,delete on auth.app_sessions to kplan_app;
      grant execute on function public.read_planning(),public.commit_plan(jsonb,bigint,boolean),public.manage_entity(text,jsonb,bigint),public.resolve_machine_overlap(jsonb,bigint),public.save_actual(jsonb,bigint,boolean),public.seed_test_data(bigint),public.register_login_profile(uuid,uuid,text,text,bigint) to kplan_app;`);
    await client.query("commit");
  }catch(error){await client.query("rollback");throw error;}finally{await client.end();}
}
