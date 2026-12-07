import test from "node:test";
import assert from "node:assert/strict";
import {readFile,readdir} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import {addWireRepairs,type RepairJob} from "../../src/domain/wire-repairs.ts";
import {activePlan,planSchema} from "../../src/domain/business.ts";
import {type PlanData} from "../../src/domain/planning.ts";

test("ワイヤー修理の明細、機械別予約、実績を一連のRPCで保存する",async()=>{
  const db=new PGlite();
  try {
    await db.exec("create role anon; create role authenticated; create role service_role; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;");
    const folder=new URL("../../supabase/migrations/",import.meta.url);
    for(const file of (await readdir(folder)).filter(f=>f.endsWith(".sql")).sort()) await db.exec(await readFile(new URL(file,folder),"utf8"));
    const user=randomUUID();
    await db.query("insert into auth.users values($1)",[user]);
    await db.query("insert into public.profiles(user_id,display_name,role) values($1,'担当者','admin')",[user]);
    await db.exec("set request.jwt.claim.sub='"+user+"'");
    await db.query("select public.seed_test_data((select revision from public.schedule_state where id=true))");
    async function read() {
      const data=(await db.query<{data:PlanData}>("select public.read_planning() data")).rows[0].data;
      data.parts.forEach(p=>{p.bomId??=undefined;});
      data.tasks.forEach(t=>{t.equipmentId??=""; t.pressNo??="";});
      return activePlan(data);
    }
    const data=await read();
    const wires=data.equipment.filter(e=>e.process==="wire");
    const job:RepairJob={equipmentId:wires[0].id,workerId:user,start:"2035-12-08T00:00:00.000Z",duration:60,overnight:true,items:[
      {kind:"パンチ",moldId:data.products[0].id,moldName:"",quantity:2},
      {kind:"シム加工",moldName:"旧型",quantity:4,dueDate:"2035-12-09"}]};
    const candidate=addWireRepairs(data,[job,job,{...job,equipmentId:wires[1].id}]);
    const [a,b,c]=candidate.tasks.slice(-3);
    assert.equal(a.plannedEnd,b.plannedStart);
    assert.equal(a.plannedStart,c.plannedStart);
    const commit=(plan:PlanData)=>db.query("select public.commit_plan($1,$2,false)",[JSON.stringify(planSchema.parse(plan)),plan.revision]);
    const invalid=structuredClone(candidate);
    invalid.parts.at(-1)!.repairItems![0].moldId=randomUUID();
    await assert.rejects(commit(invalid));
    assert.equal((await read()).parts.length,data.parts.length);
    await commit(candidate);
    await assert.rejects(commit(candidate));
    let saved=await read();
    assert.equal(saved.products.length,data.products.length);
    assert.equal(saved.bom?.length,data.bom?.length);
    assert.equal(saved.tasks.length,data.tasks.length+3);
    const item=saved.parts.find(p=>p.id===a.partId)!;
    assert.equal(item.scope,"repair");
    assert.deepEqual(item.repairItems,[{...job.items[0],moldName:data.products[0].name},job.items[1]]);
    await commit(saved);
    saved=await read();
    const log={taskId:a.id,workerId:user,start:a.plannedStart,end:new Date(Date.parse(a.plannedEnd)-600000).toISOString(),status:"completed",reason:"",acceptOverlap:false};
    await db.query("select public.save_actual($1,$2,false)",[JSON.stringify(log),saved.revision]);
    saved=await read();
    assert.equal(saved.tasks.find(t=>t.id===a.id)?.status,"completed");
    assert.equal(saved.logs.filter(l=>l.taskId===a.id).length,1);
  } finally { await db.close(); }
});
