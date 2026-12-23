import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir,readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { createDemo } from "../../src/domain/demo.ts";
import { at, heldByStop, hitsStop, schedule, type PlanData } from "../../src/domain/planning.ts";
import { availableStarts,placeInMachineGap } from "../../src/domain/available-starts.ts";
import { fullMachines } from "../../src/domain/full-machines.ts";
import { previewMaintenance } from "../../src/domain/maintenance.ts";
import { inspectMove } from "../../src/domain/reorder-tasks.ts";
const day="2026-09-30";
const stop={action:"create",id:randomUUID(),equipmentId:"machining-2",workerId:"w1",kind:"故障",start:at(day,540),end:at(day,630),notes:""} as const;

test("停止の影響を受ける加工、同じ機械の後続と次工程のみ繰り下げる",()=>{
  const data=createDemo();
  const result=previewMaintenance(data,stop);
  assert.equal(result.changes.find(t=>t.id==="a2-machining")?.plannedStart,stop.end);
  assert.ok(result.changes.some(t=>t.id==="a2-grinding"));
  assert.ok(result.changes.some(t=>t.id==="a4-machining"));
  assert.ok(!result.changes.some(t=>t.id==="a3-machining"));
  assert.ok(!result.data.tasks.some(t=>hitsStop(t,stop)));
  assert.throws(()=>previewMaintenance(result.data,{...stop,id:randomUUID()}),/重なって/);
  assert.throws(()=>inspectMove(result.data,"a2-machining",stop.start),/メンテナンス/);
  assert.throws(()=>previewMaintenance(data,{...stop,end:stop.start}),/終了日時/);
  data.tasks.find(t=>t.id==="a2-machining")!.fixed=true;
  assert.throws(()=>previewMaintenance(data,stop),/固定/);
});

test("復旧未定は保留、別機械の使用可、復旧日時設定で再計算",()=>{
  const result=previewMaintenance(createDemo(),{...stop,end:null});
  assert.equal(result.held.length,2);
  assert.equal(result.changes.length,0);
  assert.ok(heldByStop(result.data,result.held[0]));
  assert.ok(fullMachines(result.data,[day]).has(stop.equipmentId));
  const task={...result.held[0],id:"new",partId:"new",earliestStart:stop.start};
  assert.throws(()=>placeInMachineGap(result.data,task),/未定/);
  assert.deepEqual(availableStarts(day,task,result.data),[]);
  assert.ok(availableStarts(day,{...task,equipmentId:"wire-4"},result.data).length);
  assert.doesNotThrow(()=>schedule(result.data,30));
  const recovered=previewMaintenance(result.data,{...stop,action:"update"});
  assert.ok(recovered.changes.length);
  assert.deepEqual(previewMaintenance(recovered.data,{id:stop.id,action:"delete"}).data.maintenance,[]);
});

test("DBで保留・復旧・削除と履歴、権限・競合・巻き戻しを検証",async()=>{
  const db=new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
    const folder=new URL("../../supabase/migrations/",import.meta.url);
    for(const file of (await readdir(folder)).filter(f=>f.endsWith(".sql")).sort())
      await db.exec(await readFile(new URL(file,folder),"utf8"));
    const admin=randomUUID();
    await db.query("insert into auth.users values($1)",[admin]);
    await db.query("insert into public.profiles(user_id,display_name,role) values($1,'テスト','admin')",[admin]);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
    await db.exec("select public.seed_test_data((select revision from public.schedule_state where id=true))");
    const read=async()=>(await db.query<{data:PlanData}>("select public.read_planning() data")).rows[0].data;
    const before=await read();
    const t=before.tasks.find(t=>t.status==="pending"&&!t.fixed&&t.equipmentId)!;
    const payload={...stop,equipmentId:t.equipmentId,workerId:admin,start:t.plannedStart,end:null};
    const save=(p:object,r:number,changes:unknown[]=[])=>db.query("select public.save_maintenance(null,$1,$2,$3,$4)",[admin,p,JSON.stringify(changes),r]);
    assert.equal((await db.query<{ok:boolean}>("select has_function_privilege('authenticated','public.save_maintenance(text,uuid,jsonb,jsonb,bigint)','EXECUTE') ok")).rows[0].ok,false);
    await save(payload,before.revision);
    await assert.rejects(save(payload,before.revision),/更新/);
    const held=await read();
    assert.equal(held.maintenance?.[0].id,payload.id);
    await assert.rejects(db.query("update public.tasks set planned_end=planned_end+interval '30 minutes' where id=$1",[t.id]),/メンテナンス/);
    const update={...payload,action:"update" as const,end:t.plannedEnd};
    await assert.rejects(save(update,held.revision),/加工予定/);
    assert.equal((await read()).maintenance?.[0].end,null);
    const adjusted=previewMaintenance(held,update);
    await save(update,held.revision,adjusted.changes);
    const saved=await read();
    assert.ok(Date.parse(saved.tasks.find(x=>x.id===t.id)!.plannedStart)>=Date.parse(t.plannedEnd));
    await save({action:"delete",id:payload.id},saved.revision);
    assert.deepEqual((await read()).maintenance,[]);
    assert.equal((await db.query("select id from public.change_logs where entity_type='history:machine_maintenance'")).rows.length,3);
  }finally{await db.close();}
});
