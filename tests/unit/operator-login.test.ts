import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { operatorRegistration, promotionSchema } from "../../src/domain/operator-registration.ts";
import { passwordChangeSchema } from "../../src/domain/password-change.ts";
import { dragSchema, replayDrags } from "../../src/domain/drag-schedule.ts";
import type { PlanData } from "../../src/domain/planning.ts";

test("氏名のみで一般登録し、昇格時はIDと確認済みのパスワードが必要", () => {
  const base = { name: " 田中 ", expected: 4 };
  assert.deepEqual(operatorRegistration.parse(base), { name: "田中", expected: 4, role: "operator", initial: false });
  for (const extra of [{name:" "}, {role:"admin"}, {password:"12345678"}, {userId:"abc"}]) {
    assert.equal(operatorRegistration.safeParse({...base,...extra}).success, false);
  }
  const promote = {...base, operatorId:randomUUID(), active:true, userId:"tanaka", password:"12345678", confirmation:"12345678"};
  assert.ok(promotionSchema.safeParse(promote).success);
  for (const extra of [{userId:""}, {password:""}, {confirmation:""}, {password:"1234567",confirmation:"1234567"}]) {
    assert.equal(promotionSchema.safeParse({...promote,...extra}).success, false);
  }
  const password = {currentPassword:"previous", newPassword:"12345678", confirmation:"12345678"};
  assert.ok(passwordChangeSchema.safeParse(password).success);
  assert.ok(passwordChangeSchema.safeParse({...password, operatorId:randomUUID()}).success);
  for (const extra of [{currentPassword:""}, {userId:randomUUID()}, {confirmation:"x"}, {currentPassword:"12345678"},
    {newPassword:"あ".repeat(25),confirmation:"あ".repeat(25)}]) {
    assert.equal(passwordChangeSchema.safeParse({...password,...extra}).success, false);
  }
});

test("名前ログインの権限、セッション失効、役割変更の制限・同時操作", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon;create role authenticated;create role service_role;
      create schema auth;create table auth.users(id uuid primary key,deleted_at timestamptz,banned_until timestamptz);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
    const folder = new URL("../../supabase/migrations/",import.meta.url);
    for (const file of (await readdir(folder)).filter(f=>f.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file,folder),"utf8"));
    }
    const [admin,other,operator,disabled] = Array.from({length:4},()=>randomUUID());
    await db.query("insert into auth.users(id) values ($1),($2),($3),($4)", [admin, other, operator, disabled]);
    await db.query(`insert into public.profiles(user_id,display_name,role,is_active) values
      ($1,'管理者A','admin',true), ($2,'管理者B','admin',true), ($3,'担当','operator',true), ($4,'停止','operator',false)`,
      [admin,other,operator,disabled]);
    await db.exec("update public.schedule_state set revision=1");
    const added = randomUUID();
    await db.exec("begin");
    await db.query("insert into auth.users(id) values ($1)",[added]);
    await db.exec("set local role service_role");
    await db.query("select public.register_login_profile($1,$2,'新規担当','operator',1)",[added,admin]);
    await db.exec("reset role");
    const registration = await db.query(
      "select actor_id, after_data->>'action' as action, after_data->>'label' as label from public.change_logs where entity_type='history:profiles' and entity_id=$1",[added]);
    assert.deepEqual(registration.rows,[{actor_id:admin,action:"登録",label:"新規担当"}]);
    await db.exec("rollback");
    const key = randomUUID();
    const token = "a".repeat(64);
    const request = async (action:string,id:string|null=null) => (await db.query<{v:unknown}>(
      "select public.operator_request($1,$2,$3) v",[action,token,id])).rows[0].v;
    const change = (action:string,target:string,rev:number|null=null) => db.query(
      "select public.operator_change($1,$2,$3,$4,$5,$6)",[action,admin,target,key,{name:"担当",active:true},rev]);
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role "+role);
      await assert.rejects(db.query("select public.save_drag(null,$1,'[]',1)",[operator]), /permission denied/);
      await assert.rejects(request("list"), /permission denied/);
      await assert.rejects(change("reserve",operator), /permission denied/);
    }
    await db.exec("reset role; set request.jwt.claim.sub='"+admin+"'");
    await assert.rejects(db.query("select public.manage_entity('user',$1,1)",[{id:operator,role:"admin",name:"担当",active:true}]),/パスワード/);
    await db.exec("reset request.jwt.claim.sub; set role service_role");
    const people = await request("list") as object[];
    assert.equal(people.length,3);
    assert.deepEqual(Object.keys(people[0]).sort(),["id","name"]);
    assert.equal(await request("login",disabled),false);
    assert.equal(await request("login",admin),true);
    assert.deepEqual(await request("member"),{id:admin,name:"管理者A"});
    assert.ok(await request("read"));
    await assert.rejects(request("deleteActual"),/Invalid action/);
    await assert.rejects(request("manage_entity"),/Invalid action/);
    await assert.rejects(change("reserve",other),/一般ユーザー/);
    await assert.rejects(change("reserve",admin),/一般ユーザー/);
    await change("reserve",operator);
    await assert.rejects(change("reserve",operator,1),/duplicate key/);
    await change("release",operator);
    await assert.rejects(change("promote",operator,1),/操作/);
    await change("reserve",operator,1);
    await change("promote",operator,1);
    await change("release",operator);
    await assert.rejects(change("reserve",operator),/一般ユーザー/);
    await db.exec("reset role; set request.jwt.claim.sub='"+admin+"'");
    await db.query("select public.seed_test_data((select revision from public.schedule_state where id=true))");
    await db.exec("reset request.jwt.claim.sub; set role service_role");
    const original = await request("read") as PlanData;
    const first = original.tasks.find(t=>t.process==="machining" && t.priority===1)!;
    const start = new Date(Math.ceil(Date.parse(first.plannedStart)/1800000)*1800000+1800000).toISOString();
    const move = {kind:"time",sourceId:first.id,mode:"move",start};
    assert.equal(dragSchema.safeParse([{...move,workerId:operator}]).success,false);
    assert.equal(dragSchema.safeParse([{...move,start:"2030-01-01T01:10:00Z"}]).success,false);
    const changes = replayDrags(original,dragSchema.parse([move]));
    assert.ok(changes.length>0);
    const saveDrag = (items:unknown,revision:number) => db.query("select public.save_drag($1,null,$2,$3)",[token,JSON.stringify(items),revision]);
    await assert.rejects(saveDrag([{...changes[0],id:randomUUID()}],original.revision),/未着手/);
    await saveDrag(changes,original.revision);
    await assert.rejects(saveDrag(changes,original.revision),/再読み込み/);
    const plan = await request("read") as PlanData;
    assert.equal(plan.revision, original.revision+1);
    assert.equal(Date.parse(plan.tasks.find(t=>t.id===first.id)!.plannedStart), Date.parse(changes.find(t=>t.id===first.id)!.plannedStart));
    await db.exec("reset role");
    const history = await db.query<{actor_id:string;old_start:string;new_start:string}>(
      "select actor_id,before_data->>'planned_start' old_start,after_data->'values'->>'planned_start' new_start from public.change_logs where entity_type='history:tasks' and entity_id=$1 and after_data->>'operator'='true'",[first.id]);
    assert.equal(history.rows.length,1);
    assert.equal(history.rows[0].actor_id,admin);
    assert.notEqual(history.rows[0].old_start,history.rows[0].new_start);
    await db.exec("set role service_role");
    const work = {taskId:plan.tasks[0].id,workerId:admin,start:"2030-01-02T00:00:00Z",
      end:"2030-01-02T01:00:00Z",status:"completed",acceptOverlap:false,reason:""};
    await db.query("select public.operator_request('actual',$1,null,$2,$3)",[token,work,plan.revision]);
    const saved = await request("read") as {logs:{editedBy:string}[]};
    assert.ok(saved.logs.some(item=>item.editedBy===admin));
    await assert.rejects(saveDrag([{...changes[0],id:work.taskId}],plan.revision+1),/未着手/);
    await db.exec("reset role; set request.jwt.claim.sub='"+admin+"'");
    const logId = (await db.query<{id:string}>("select id from public.work_logs where task_id=$1",[work.taskId])).rows[0].id;
    await db.query("select public.save_actual($1,$2,true)",[{id:logId},plan.revision+1]);
    const actions = await db.query<{action:string}>("select after_data->>'action' as action from public.change_logs where entity_type='history:work_logs' and entity_id=$1",[logId]);
    assert.deepEqual(actions.rows.map(x=>x.action).sort(),["登録","削除"].sort());
    await db.exec("reset request.jwt.claim.sub; set role service_role");
    const current=await request("read") as PlanData;
    const stop={action:"create",id:randomUUID(),equipmentId:first.equipmentId,workerId:admin,
      kind:"定期点検",start:"2040-01-02T00:00:00Z",end:"2040-01-02T02:00:00Z",notes:""};
    const saveStop=()=>db.query("select public.save_maintenance($1,null,$2,'[]',$3)",[token,stop,current.revision]);
    await saveStop();
    assert.equal((await request("read") as PlanData).maintenance?.[0].id,stop.id);
    await db.exec("reset role");
    const stopLog=await db.query<{actor_id:string}>("select actor_id from public.change_logs where entity_type='history:machine_maintenance' and entity_id=$1 and after_data->>'operator'='true'",[stop.id]);
    assert.equal(stopLog.rows[0].actor_id,admin);
    await db.exec("set role service_role");
    await request("logout");
    await assert.rejects(saveStop(),/Invalid session/);
    await assert.rejects(request("member"),/Invalid session/);
    await request("login",operator);
    await db.exec("reset role");
    await db.exec("begin");
    await request("read");
    assert.equal((await db.query<{r:string}>("select app_private.member_role() as r")).rows[0].r,"operator");
    // Name login remains operator-only even after the profile was promoted.
    const day = "2040-05-01";
    const revision = (await db.query<{revision:string}>("select revision from public.schedule_state where id=true")).rows[0].revision;
    const setWorkingDay = () => db.query("select public.manage_entity('calendar',$1,$2)",[{days:[{date:day,working:true}]},revision]);
    await assert.rejects(setWorkingDay,/管理者/);
    await db.exec("rollback");
    await db.query("update public.profiles set is_active=false where user_id=$1",[operator]);
    await assert.rejects(request("read"),/Invalid session/);

    await db.query("select set_config('request.jwt.claim.sub',$1,false)",[admin]);
    await setWorkingDay();
    assert.deepEqual((await db.query("select is_working from public.calendar_days where date=$1",[day])).rows,[{is_working:true}]);
  } finally { await db.close(); }
});
