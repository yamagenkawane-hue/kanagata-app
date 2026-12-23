import test from "node:test";
import assert from "node:assert/strict";
import { availableStarts, checkMachineStart, machineDay } from "../../src/domain/available-starts.ts";
import { at, type PlanData, type Task } from "../../src/domain/planning.ts";
import { inspectMove } from "../../src/domain/reorder-tasks.ts";
const day="2026-10-07";
const task:Task={id:"new",partId:"p",process:"machining",equipmentId:"MC1",workerId:"w",duration:60,earliestStart:at(day,530),priority:1,status:"pending",overnight:false,breakRun:false,fixed:false,plannedStart:at(day,530),plannedEnd:at(day,590),segments:[{start:at(day,530),end:at(day,590)}]};
const calendar={[day]:true,"2026-10-08":true};
function booked(id:string,from:number,to:number):Task {
 const start=at(day,from), end=at(day,to);
 return {...task,id,partId:id,plannedStart:start,plannedEnd:end,segments:[{start,end}]};
}
test("修理の終了時刻から開始可能。予約時間と実際に重なる時間を区別する",()=>{
 const source={...task,duration:120};
 const data={calendar,tasks:[booked("repair",540,660),booked("plate",780,900),source,
   {...booked("other",660,780),equipmentId:"MC2"}]};
 const {rows,options}=machineDay(day,source,data);
 assert.deepEqual(rows.filter(row=>"partId" in row).map(row=>row.partId),["repair","plate"]);
 assert.deepEqual(rows.find(row=>row.start===at(day,660)),{start:at(day,660),end:at(day,780),starts:[day+"T11:00"]});
 assert.ok(options.includes(day+"T11:00"));
 assert.ok(!options.includes(day+"T11:30"));
 const invalid=checkMachineStart(day+"T10:00",source,data);
 assert.equal(invalid.next,day+"T11:00");
 assert.deepEqual(invalid.conflicts,[{partId:"repair",taskId:"repair",start:at(day,540),end:at(day,660),
   overlap:{start:at(day,600),end:at(day,660)}}]);
 assert.deepEqual(checkMachineStart(invalid.next,source,data).conflicts,[]);
});
test("重複が複数ある場合は全件を時刻順に表示し、完了済みは実績時間で照合する",()=>{
 const done={...booked("done",900,960),status:"completed" as const,actualStart:at(day,570),actualEnd:at(day,630)};
 const data={calendar,tasks:[done,booked("fixed",630,690),booked("first",540,600)]};
 const result=checkMachineStart(day+"T09:00",{...task,duration:120},data);
 assert.deepEqual(result.conflicts.map(c=>c.partId),["first","done","fixed"]);
 assert.equal(result.next,day+"T11:30");
 assert.equal(machineDay(day,task,data).options.includes(day+"T15:30"),true);
});
test("日をまたぐ予定の照合と次の稼働日の候補。カレンダー未設定時も重複を表示する",()=>{
 const data={calendar,tasks:[booked("late",1020,1440+510)]};
 const result=checkMachineStart(day+"T16:30",task,data);
 assert.equal(result.next,"2026-10-08T09:00");
 assert.deepEqual(result.conflicts[0].overlap,{start:at(day,1020),end:at(day,1050)});
 const night={...task,overnight:true};
 assert.equal(checkMachineStart(day+"T23:30",night,data).next,"2026-10-08T08:30");
 const rows=machineDay("2026-10-08",night,data).rows;
 assert.ok("partId" in rows[0] && rows[0].partId==="late");
 const noCalendar=checkMachineStart(day+"T16:30",task,{...data,calendar:{[day]:true}});
 assert.equal(noCalendar.next,"");
 assert.equal(noCalendar.conflicts.length,1);
});
test("occupied times and starts with insufficient free processing time are excluded",()=>{
 const busy={...task,id:"busy",plannedStart:at(day,590),plannedEnd:at(day,650),segments:[{start:at(day,590),end:at(day,650)}]};
 const slots=availableStarts(day,task,{tasks:[busy],calendar});
 assert.ok(!slots.includes(`${day}T08:50`));assert.ok(!slots.includes(`${day}T09:00`));assert.ok(!slots.includes(`${day}T09:30`));assert.ok(slots.includes(`${day}T11:00`));
});
test("other machines and the task being edited do not block selection",()=>{
 const slots=availableStarts(day,task,{tasks:[task,{...task,id:"other",equipmentId:"MC2"}],calendar});
 assert.ok(slots.includes(`${day}T09:00`));assert.ok(!slots.includes(`${day}T12:00`));assert.ok(!slots.includes(`${day}T12:50`));assert.ok(slots.includes(`${day}T13:00`));
 assert.ok(slots.every(value=>["00","30"].includes(value.slice(-2))));
});
test("別の機械へのドラッグでは移動先だけを照合し、次の空きを案内する",()=>{
 const data:PlanData={calendar,tasks:[task,{...booked("other",540,660),equipmentId:"MC2"}],
   parts:[],products:[],workers:[],equipment:[],logs:[],revision:1};
 assert.equal(inspectMove(data,task.id,at(day,600)),null);
 const result=inspectMove(data,task.id,at(day,600),"MC2");
 assert.equal(result?.check.conflicts[0].partId,"other");
 assert.equal(result?.check.next,day+"T11:00");
 assert.equal(inspectMove(data,task.id,at(day,660),"MC2"),null);
});
test("holiday, night operation and cross-day conflicts follow scheduling rules",()=>{
 assert.deepEqual(availableStarts(day,task,{tasks:[],calendar:{[day]:false}}),[]);
 const night={...task,overnight:true,duration:120};
 const next={...task,id:"next",segments:[{start:at("2026-10-08",0),end:at("2026-10-08",60)}]};
 const slots=availableStarts(day,night,{tasks:[next],calendar:{}});
 assert.ok(slots.includes(`${day}T22:00`));assert.ok(!slots.includes(`${day}T23:00`));
});
