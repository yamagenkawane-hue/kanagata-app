import test from "node:test";
import assert from "node:assert/strict";
import { scheduleChanges, taskChanges } from "../../src/domain/task-changes.ts";
import { applyDrag, replayDrags } from "../../src/domain/drag-schedule.ts";
import { createDemo } from "../../src/domain/demo.ts";
import { at, type PlanData, type Task } from "../../src/domain/planning.ts";

const hour=(value:number)=>at("2026-12-23",value*60);
function job(id:string,equipmentId:string,priority:number,start:number,end:number):Task {
 return {id,partId:id,equipmentId,priority,process:"wire",workerId:"w",status:"pending",
  earliestStart:hour(9),duration:(end-start)*60,overnight:false,breakRun:true,fixed:false,
  plannedStart:hour(start),plannedEnd:hour(end),segments:[{start:hour(start),end:hour(end)}]};
}
function plan(tasks:Task[]):PlanData {
 return {tasks,workers:[{id:"w",name:"担当者"}],products:[],logs:[],revision:1,
  parts:tasks.map(t=>({id:t.id,productId:t.id,processes:["wire"],name:t.id,quantity:1,drawingNumber:""})),
  equipment:["1","2"].map(id=>({id,process:"wire",name:id})),calendar:{"2026-12-23":true}};
}

test("preview separates schedule changes from internal scheduling fields and handles removal",()=>{
 const a=job("A","1",1,9,10),b=job("B","2",1,9,10),c=job("C","2",2,10,11);
 const internal={...a,priority:3,earliestStart:hour(8),overnight:true,breakRun:false,fixed:true,manualOverride:true,
  plannedStart:a.plannedStart.replace(".000Z","+00:00"),segments:[{start:hour(9),end:hour(9.5)}]};
 assert.deepEqual(scheduleChanges([a],[internal]),[]);
 assert.ok(taskChanges(a,internal).includes("加工順"));
 for(const [field,value,label] of [
  ["equipmentId","2","設備"],["pressNo","P1","使用プレスNo"],["workerId","other","担当者"],
  ["duration",90,"所要時間・日数"],["plannedStart",hour(8),"予定開始"],["plannedEnd",hour(11),"予定終了"]
 ] as const)assert.deepEqual(scheduleChanges([a],[{...internal,[field]:value}])[0].fields,[label]);
 assert.deepEqual(scheduleChanges([a,b],[internal,c]),[
  {task:c,old:undefined,fields:["新規登録"],removed:false},
  {task:b,old:b,fields:["削除"],removed:true}
 ]);
});

test("temporary time bounds on a second machine never enter the preview or drag payload",()=>{
 const data=plan([job("A","1",1,9,10),job("B","2",1,9,13),job("C","2",2,13,14)]);
 const before=structuredClone(data);
 const move={kind:"time",sourceId:"A",mode:"move",start:hour(10)} as const;
 const next=applyDrag(data,move);
 assert.deepEqual(next.tasks.slice(1),before.tasks.slice(1));
 assert.deepEqual(scheduleChanges(data.tasks,next.tasks).map(row=>[row.task.id,row.fields]),[["A",["予定開始","予定終了"]]]);
 assert.deepEqual(replayDrags(data,[move]).map(task=>task.id),["A"]);
 assert.deepEqual(replayDrags(data,[move,{...move,start:hour(9)}]),[]);
 assert.deepEqual(data,before);
});

test("an earlier insertion shows delayed jobs, keeps real queue changes and omits rank-only rows",()=>{
 const data=plan([job("A","1",1,10,11),job("B","1",2,13,14),job("C","1",3,15,16)]);
 const move={kind:"time",sourceId:"C",mode:"shift",start:hour(10)} as const;
 const next=applyDrag(data,move);
 assert.deepEqual(scheduleChanges(data.tasks,next.tasks).map(row=>[row.task.id,row.task.plannedStart]),[["A",hour(11)],["C",hour(10)]]);
 const b=replayDrags(data,[move]).find(task=>task.id==="B")!;
 assert.equal(b.priority,3);
 assert.equal(b.earliestStart,hour(9));
 assert.equal(b.plannedStart,hour(13));
});

test("equivalent DB timestamps, property order and optional defaults are not schedule changes",()=>{
 const old=createDemo().tasks[0];const next={...old,manualOverride:false,pressNo:"",plannedStart:old.plannedStart.replace(".000Z","+00:00"),segments:[...old.segments].reverse().map(segment=>({end:segment.end.replace(".000Z","+00:00"),start:segment.start.replace(".000Z","+00:00")}))};
 assert.deepEqual(taskChanges(old,next),[]);
});
test("new, moved, priority-only and start-request-only changes are distinguished",()=>{
 const old=createDemo().tasks[0];assert.deepEqual(taskChanges(undefined,old),["新規登録"]);
 assert.ok(taskChanges(old,{...old,plannedStart:at("2026-10-07",530)}).includes("予定開始"));
 assert.deepEqual(taskChanges(old,{...old,priority:old.priority+1}),["加工順"]);
 assert.deepEqual(taskChanges(old,{...old,earliestStart:at("2026-10-07",530)}),["開始可能日時"]);
});
test("equivalent segment splits do not create rows, while actual work interval changes do",()=>{
 const old={...createDemo().tasks[0],plannedStart:at("2026-10-07",530),plannedEnd:at("2026-10-07",590),segments:[{start:at("2026-10-07",530),end:at("2026-10-07",590)}]};
 assert.deepEqual(taskChanges(old,{...old,segments:[{start:at("2026-10-07",530),end:at("2026-10-07",560)},{start:at("2026-10-07",560),end:at("2026-10-07",590)}]}),[]);
 assert.deepEqual(taskChanges(old,{...old,segments:[{start:at("2026-10-07",540),end:at("2026-10-07",590)}]}),["稼働区間"]);
});
