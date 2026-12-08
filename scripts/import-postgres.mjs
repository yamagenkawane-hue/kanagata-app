import {readFile} from "node:fs/promises";
import {join} from "node:path";
import pg from "pg";
import {prepare,localUrls,stateDir} from "./prepare-local-db.mjs";

const tables=["users","profiles","process_definitions","products","company_settings","company_breaks","calendar_days","estimate_settings","bom_categories","bom_names","bom_items","equipment","parts","tasks","task_segments","work_logs","schedule_drafts","schedule_state","wire_repair_items","change_logs"];
const target=name=>name==="users"?"auth.users":name==="wire_repair_items"?"app_private.wire_repair_items":"public."+name;
const sourceUrl=process.env.SOURCE_DATABASE_URL??(await readFile(join(stateDir,"source.env"),"utf8")).trim().slice("SOURCE_DATABASE_URL=".length);
const origin=new URL(sourceUrl);
if(!origin.hostname.endsWith(".supabase.com")&&!origin.hostname.endsWith(".supabase.co"))throw Error("Supabaseの接続先を確認してください。");
origin.searchParams.delete("sslmode");
const source=new pg.Client({connectionString:origin.href,ssl:{rejectUnauthorized:true},connectionTimeoutMillis:10000});
const viewMode=origin.username.startsWith("kplan_transfer_");
const relation=name=>viewMode?"kplan_transfer."+name:target(name);
const {owner}=await localUrls();
await prepare();
owner.pathname="/kanagata";
const dest=new pg.Client({connectionString:owner.href});
let destinationConnected=false;
try{
  await source.connect(); await dest.connect();destinationConnected=true;
  await source.query("begin isolation level repeatable read read only");
  await source.query("set local timezone='UTC'");
  await dest.query("begin");
  await dest.query("set local timezone='UTC'");
  if((await dest.query("select exists(select id from auth.users union all select user_id from public.profiles union all select id from public.products union all select id from public.tasks) as used")).rows[0].used)throw Error("登録済みのローカルDBには上書きできません。");
  const metadata=(await source.query(viewMode?"select * from kplan_transfer.inventory":"select tablename as name from pg_tables where schemaname in ('public','app_private')")).rows.map(r=>r.name);
  if(metadata.some(t=>!tables.includes(t))||tables.filter(t=>!["users","process_definitions"].includes(t)).some(t=>!metadata.includes(t)))throw Error("移行元に想定外のテーブル構成があります。");
  const selected=tables.filter(t=>t==="users"||metadata.includes(t));
  if(!viewMode && (await source.query("select exists(select 1 from auth.mfa_factors where status='verified') or exists(select 1 from auth.users where deleted_at is not null or email_confirmed_at is null) as special")).rows[0].special)throw Error("個別の認証方式の引き継ぎが必要です。");
  // Only remove defaults inserted by migrations in an unused local database.
  for(const t of [...selected].reverse())await dest.query("delete from "+target(t));
  const counts={};
  await dest.query("alter table public.parts disable trigger snapshot_plate_dimensions");
  for(const t of selected){
    const fields=t==="users"?"id,email,encrypted_password,banned_until":"*";
    const snapshot=async(db,name)=>(await db.query("select coalesce(jsonb_agg(to_jsonb(r) order by to_jsonb(r)::text collate \"C\"),'[]'::jsonb)::text as body from (select "+fields+" from "+name+") r")).rows[0].body;
    const body=await snapshot(source,relation(t));
    const table=target(t);
    await dest.query("insert into "+table+" select * from jsonb_populate_recordset(null::"+table+",$1::jsonb)",[body]);
    if(await snapshot(dest,table)!==body)throw Error(t+" の内容が一致しません。");
    counts[t]=Number((await dest.query("select count(*) as n from "+table)).rows[0].n);
  }
  if((await dest.query("select exists(select 1 from auth.users where encrypted_password !~ '^\\$2[aby]\\$') as invalid")).rows[0].invalid)throw Error("移行対象に未対応の認証方式があります。");
  await dest.query("alter table public.parts enable trigger snapshot_plate_dimensions");
  await source.query("commit"); await dest.query("commit");
  console.log("Copied and verified:",counts);
}catch(error){
  if(destinationConnected)await dest.query("rollback").catch(()=>{});
  console.error("Migration failed:",error.code??"",String(error.message).replace(/(postgres(?:ql)?:\/\/)[^\s]+/gi,"[connection]"));
  process.exitCode=1;
}finally{await Promise.allSettled([source.end(),dest.end()]);}
