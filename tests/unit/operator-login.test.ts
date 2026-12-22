import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { operatorRegistration, promotionSchema } from "../../src/domain/operator-registration.ts";
import { passwordChangeSchema } from "../../src/domain/password-change.ts";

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
    const key = randomUUID();
    const token = "a".repeat(64);
    const request = async (action:string,id:string|null=null) => (await db.query<{v:unknown}>(
      "select public.operator_request($1,$2,$3) v",[action,token,id])).rows[0].v;
    const change = (action:string,target:string,rev:number|null=null) => db.query(
      "select public.operator_change($1,$2,$3,$4,$5,$6)",[action,admin,target,key,{name:"担当",active:true},rev]);
    for (const role of ["anon","authenticated"]) {
      await db.exec("set role "+role);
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
    const plan = await request("read") as {tasks:{id:string}[]; revision:number};
    const work = {taskId:plan.tasks[0].id,workerId:admin,start:"2030-01-02T00:00:00Z",
      end:"2030-01-02T01:00:00Z",status:"completed",acceptOverlap:false,reason:""};
    await db.query("select public.operator_request('actual',$1,null,$2,$3)",[token,work,plan.revision]);
    const saved = await request("read") as {logs:{editedBy:string}[]};
    assert.ok(saved.logs.some(item=>item.editedBy===admin));
    await request("logout");
    await assert.rejects(request("member"),/Invalid session/);
    await request("login",operator);
    await db.exec("reset role; begin");
    await request("read");
    assert.equal((await db.query<{r:string}>("select app_private.member_role() as r")).rows[0].r,"operator");
    await db.exec("commit");
    await db.query("update public.profiles set is_active=false where user_id=$1",[operator]);
    await assert.rejects(request("read"),/Invalid session/);
  } finally { await db.close(); }
});
