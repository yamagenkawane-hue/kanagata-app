import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { masterSchemas } from "../../src/domain/business.ts";
import type { PlanData } from "../../src/domain/planning.ts";

test("金型納期は管理者だけが変更でき、工程日時を維持して変更前後を記録する", async () => {
  const db = new PGlite();
  try {
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create schema auth; create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;`);
    const folder = new URL("../../supabase/migrations/", import.meta.url);
    for (const file of (await readdir(folder)).filter(name => name.endsWith(".sql")).sort()) {
      await db.exec(await readFile(new URL(file, folder), "utf8"));
    }
    const admin = randomUUID(), operator = randomUUID();
    await db.query("insert into auth.users values ($1),($2)", [admin, operator]);
    await db.query("insert into public.profiles(user_id,display_name,role) values ($1,'管理者','admin'),($2,'担当者','operator')", [admin, operator]);
    const login = (id:string) => db.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
    const read = async () => (await db.query<{data:PlanData}>("select public.read_planning() data")).rows[0].data;
    await login(admin);
    await db.exec("select public.seed_test_data((select revision from public.schedule_state where id=true))");
    const before = await read();
    const mold = before.products[0];
    const dueDate = mold.dueDate === "2030-12-12" ? "2030-12-13" : "2030-12-12";
    const payload = masterSchemas.product.parse({ ...mold, dueDate });
    const update = () => db.query("select public.manage_entity('product',$1,$2)", [payload, before.revision]);
    await login(operator);
    await assert.rejects(update, /管理者/);
    await login(admin);
    await update();
    await assert.rejects(update, /更新/);
    const after = await read();
    assert.deepEqual(after.products.find(p => p.id === mold.id), { ...mold, dueDate });
    const slots = (data:PlanData) => data.tasks.map(t => [t.id,t.plannedStart,t.plannedEnd]).sort();
    assert.ok(before.tasks.length);
    assert.deepEqual(slots(after), slots(before));
    const history = await db.query(`select actor_id, before_data->>'due_date' as previous,
      after_data->'values'->>'due_date' as updated from public.change_logs
      where entity_type='history:products' and entity_id=$1 and after_data->>'action'='変更'`, [mold.id]);
    assert.deepEqual(history.rows, [{ actor_id: admin, previous: mold.dueDate, updated: dueDate }]);
  } finally {
    await db.close();
  }
});
