import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { at, nextMoldStart, placeAtRequestedStart, schedule, type PlanData, type Task } from "../../src/domain/planning.ts";
import { moldReadiness, moldWarnings } from "../../src/domain/mold-readiness.ts";

const day="2030-01-04";
const calendar={"2030-01-03":true,[day]:true,"2030-01-05":false,"2030-01-06":false,"2030-01-07":true,"2030-01-08":true,"2030-01-09":true,"2030-01-10":true};
function task(partId:string,process:string,start=at(day,540)):Task {
  return {id:randomUUID(),partId,process,workerId:"w",equipmentId:process==="wire"?"e":"",priority:1,
    earliestStart:start,plannedStart:start,plannedEnd:at(day,600),duration:process==="wire"?60:470,
    overnight:false,breakRun:false,fixed:false,status:"pending",segments:[]};
}

test("分割ロットの数量、未設定、入荷延期、加工実績の遅れと型組取消を検出",()=>{
  const productId="m", name="ダイ", part={productId,name,drawingNumber:"",quantity:1,bomId:"b",processes:["wire"]};
  const item={productId,name,quantity:2,kind:"part" as const,notes:"",archived:false};
  const data:PlanData={calendar,revision:1,logs:[],products:[{id:productId,name,customer:"",notes:"",dueDate:day}],
    equipment:[{id:"e",name:"ワイヤー",process:"wire"}],workers:[{id:"w",name:"担当者"}],
    bom:[{...item,id:"b",processes:["wire"]},{...item,id:"s",processes:[]}],
    parts:[{...part,id:"1"},{...part,id:"2"},{...part,id:"3",archived:true},
      {...part,id:"a",scope:"mold",bomId:undefined,processes:["assembly"]},
      {...part,id:"t",scope:"mold",bomId:undefined,processes:["trial"]}],
    tasks:[task("1","wire"),task("3","wire"),task("a","assembly",at(day,660)),task("t","trial",at("2030-01-07",540))]};
  assert.match(moldReadiness(data,productId).missing.join(),/ワイヤー（1\/2個）/);
  assert.match(moldWarnings(data)[0].reasons.join(),/調達区分未設定/);
  data.parts=data.parts.filter(p=>p.id!=="3");
  data.tasks=data.tasks.filter(t=>t.partId!=="3");
  data.tasks.push({...task("2","wire"),priority:2});
  const supply=data.bom![1];
  supply.procurement="purchase";
  assert.match(moldWarnings(data)[0].reasons.join(),/入荷予定日未登録/);
  supply.arrivalDate="2030-01-05";
  assert.match(moldWarnings(data)[0].reasons.join(),/入荷が/);
  const monday=at("2030-01-07",540);
  assert.equal(nextMoldStart(moldReadiness(data,productId).assemblyFloor,calendar),monday);
  assert.equal(schedule(data,30).find(t=>t.process==="assembly")!.plannedStart,monday);
  supply.arrivalDate=day;
  assert.deepEqual(moldWarnings(data),[]);
  Object.assign(data.tasks[0],{status:"completed",actualEnd:at(day,720)});
  assert.match(moldWarnings(data)[0].reasons.join(),/加工終了/);
  data.tasks=data.tasks.filter(t=>t.process!=="assembly");
  assert.match(moldWarnings(data)[0].reasons.join(),/型組予定が未登録/);
});

test("DBの登録判定と調達区分の保存、既存予定の保護",async()=>{
  const db=new PGlite();
  try{
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
    const folder=new URL("../../supabase/migrations/",import.meta.url);
    const productId=randomUUID(),admin=randomUUID(),bomId=randomUUID();
    for(const file of (await readdir(folder)).filter(name=>name.endsWith(".sql")).sort()){
      if(file.endsWith("_mold_readiness.sql")){
        await db.query("insert into public.products(id,name,customer_name,due_date) values($1,'金型','テスト',$2)",[productId,day]);
        await db.query("insert into public.bom_items(id,product_id,name,kind,quantity,processes,category_id) values($1,$2,'部品','part',1,'{}','00000000-0000-4000-8000-000000000002')",[bomId,productId]);
      }
      if(file.endsWith("_bom_arrival_status.sql")){
        await db.query("insert into public.bom_items(product_id,name,kind,quantity,processes,category_id,procurement,arrival_date,is_archived) values($1,'旧購入品','part',1,'{}','00000000-0000-4000-8000-000000000002','purchase',$2,true)",[productId,day]);
      }
      await db.exec(await readFile(new URL(file,folder),"utf8"));
    }
    await db.query("insert into auth.users values($1)",[admin]);
    await db.query("insert into public.profiles(user_id,display_name,role) values($1,'管理者','admin')",[admin]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
    for(const [date,working] of Object.entries(calendar))await db.query("insert into public.calendar_days(date,is_working) values($1,$2)",[date,working]);
    const read=async()=>(await db.query<{data:PlanData}>("select public.read_planning() data")).rows[0].data;
    const initial=await read();
    const legacy=initial.bom!.find(b=>b.name==="旧購入品")!;
    assert.equal(legacy.arrivalStatus,"scheduled");
    assert.equal(legacy.arrivalDate,day);
    const bom=initial.bom!.find(b=>b.id===bomId)!;
    assert.equal(bom.procurement,"unknown");
    const save=async(procurement:string,arrivalDate:string|null,processes:string[]=[],arrivalStatus?:string)=>db.query("select public.manage_entity('bom',$1,$2)",[{...bom,procurement,arrivalDate,processes,arrivalStatus},(await read()).revision]);
    const register=async(process:string,date:string)=>{
      const partId=randomUUID(), start=at(date,540);
      const part={productId,id:partId,scope:"mold",processes:[process],quantity:1,name:process};
      const plan=placeAtRequestedStart({...task(partId,process,start),workerId:admin},calendar,30);
      return db.query("select public.commit_plan($1,$2,false)",[{parts:[part],tasks:[plan]},(await read()).revision]);
    };
    await assert.rejects(register("trial",day),/先に型組/);
    await assert.rejects(register("assembly",day),/調達区分/);
    await assert.rejects(save("purchase",null),/bom_procurement_check/);
    await assert.rejects(save("purchase",day,[],"undecided"),/bom_procurement_check/);
    await assert.rejects(save("internal",null,["wire"],"received"),/bom_procurement_check/);
    for(const kind of ["purchase","outsource"]){
      await save(kind,null,[],"undecided");
      const pending=await read();
      assert.equal(pending.bom!.find(b=>b.id===bomId)!.arrivalDate,null);
      assert.equal(pending.bom!.find(b=>b.id===bomId)!.arrivalStatus,"undecided");
      assert.match(moldReadiness(pending,productId).supply.join(),/部品.*入荷日未定/);
      await assert.rejects(register("assembly",day),/部品.*入荷日未定/);
    }
    await save("internal",null,["wire"]);
    await assert.rejects(register("assembly",day),/必要工程/);
    await save("outsource",day);
    assert.equal((await read()).bom!.find(b=>b.id===bomId)!.arrivalDate,day);
    await assert.rejects(register("assembly","2030-01-03"),/入荷予定日/);
    await save("outsource",null,[],"received");
    assert.deepEqual(moldReadiness(await read(),productId).supply,[]);
    await register("assembly",day);
    await assert.rejects(register("trial","2030-01-07"),/翌/);
    await register("trial","2030-01-08");
    await save("purchase",null,[],"undecided");
    assert.match(moldWarnings(await read())[0].reasons.join(),/入荷日未定/);
    await save("purchase",null,[],"received");
    assert.deepEqual(moldWarnings(await read()),[]);
    await save("purchase","2030-01-08");
    const after=await read();
    assert.equal(after.tasks.length,2);
    assert.equal(moldWarnings(after).length,1);
    await save("purchase",day,[],"scheduled");
    assert.deepEqual(moldWarnings(await read()),[]);
  } finally {await db.close();}
});
