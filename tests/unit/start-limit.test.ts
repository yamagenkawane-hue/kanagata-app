import test from "node:test";
import assert from "node:assert/strict";
import {at, schedule} from "../../src/domain/planning.ts";
import {createDemo} from "../../src/domain/demo.ts";
import {checkPlanStarts, firstStart} from "../../src/domain/start-limit.ts";
import {machineDay} from "../../src/domain/available-starts.ts";
import {applyDrag,replayDrags} from "../../src/domain/drag-schedule.ts";
import {previewMaintenance} from "../../src/domain/maintenance.ts";

const day="2026-09-30";
const now=Date.parse(at(day,610)); // 10:10 JST
const start=at(day,630);
const slot={id:"1",equipmentId:"A",earliestStart:start,plannedStart:start};

test("当日は現在以降の30分枠だけを選択でき、夜間は翌日に繰り越す",()=>{
  assert.equal(firstStart(now),day+"T10:30");
  assert.equal(firstStart(Date.parse(start)),day+"T10:30");
  assert.equal(firstStart(Date.parse(start)+1),day+"T11:00");
  assert.equal(firstStart(Date.parse(at(day,1439))),"2026-10-01T00:00");
  const data=createDemo();
  const task={...data.tasks[0],equipmentId:"wire-4",process:"wire",duration:30,overnight:true};
  const today=machineDay(day,task,data,firstStart(now));
  assert.equal(today.options[0],day+"T10:30");
  assert.equal(today.rows[0].start,start);
  assert.deepEqual(machineDay("2026-09-29",task,data,firstStart(now)).options,[]);
  assert.equal(machineDay("2026-10-01",task,data,firstStart(now)).options[0],"2026-10-01T00:00");
});

test("新規・編集・機械変更と確認中の時刻超過は拒否、既存予定は維持",()=>{
  const old={...slot,plannedStart:at(day,540),earliestStart:at(day,540)};
  assert.throws(()=>checkPlanStarts([], [old],now),/現在時刻/);
  assert.throws(()=>checkPlanStarts([slot],[old],now),/現在時刻/);
  assert.throws(()=>checkPlanStarts([old],[{...old,equipmentId:"B"}],now),/現在時刻/);
  assert.doesNotThrow(()=>checkPlanStarts([old],[{...old,plannedStart:day+"T09:00:00+09:00"},{...slot,id:"2"}],now));
  assert.doesNotThrow(()=>checkPlanStarts([], [slot],Date.parse(start)));
  assert.throws(()=>checkPlanStarts([], [slot],Date.parse(start)+1),/現在時刻/);
  assert.throws(()=>checkPlanStarts([], [{...slot,earliestStart:old.earliestStart}],now),/現在時刻/);
});

test("過去へのドラッグを機械内・機械間・サーバーの再計算で拒否",()=>{
  const data=createDemo();
  const move={kind:"time",sourceId:"a2-machining",start:at(day,600),mode:"move"} as const;
  assert.throws(()=>applyDrag(data,move,now),/現在時刻/);
  assert.throws(()=>applyDrag(data,{kind:"machine",sourceId:move.sourceId,equipmentId:"machining-1",start:move.start},now),/現在時刻/);
  assert.throws(()=>replayDrags(data,[move],now),/現在時刻/);
  const next=applyDrag(data,{...move,start},now);
  assert.equal(next.tasks.find(t=>t.id===move.sourceId)?.plannedStart,start);
  assert.equal(next.tasks[0].actualStart,data.tasks[0].actualStart);
});

test("再計算では過去の枠へ前倒ししない。過去から続く故障の復旧は可能",()=>{
  const data=createDemo();
  const t=data.tasks.find(t=>t.id==="a2-machining")!;
  t.plannedStart=at(day,690);t.plannedEnd=at(day,960);t.segments=[{start:t.plannedStart,end:t.plannedEnd}];
  assert.equal(schedule(data,30,false,now).find(x=>x.id===t.id)?.plannedStart,start);
  const stop={action:"create",id:crypto.randomUUID(),kind:"故障",equipmentId:"wire-4",start:at(day,540),end:null,workerId:"w1",notes:""} as const;
  assert.throws(()=>previewMaintenance(data,stop,now),/現在時刻/);
  assert.doesNotThrow(()=>previewMaintenance({...data,maintenance:[stop]},{...stop,action:"update",end:at(day,605)},now));
});
