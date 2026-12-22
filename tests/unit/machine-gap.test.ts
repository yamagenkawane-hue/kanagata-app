import test from "node:test";
import assert from "node:assert/strict";
import { availableStarts, placeInMachineGap } from "../../src/domain/available-starts.ts";
import { addStagePlans } from "../../src/domain/bom-stage-plans.ts";
import { at, schedule, type PlanData, type Task } from "../../src/domain/planning.ts";

const day="2026-12-23", next="2026-12-24";
function booking(id:string, priority:number, date:string, hour:number, duration:number):Task {
  const start=at(date,hour*60),end=at(date,hour*60+duration);
  return {id,partId:id,process:"wire",equipmentId:"w1",workerId:"user",priority,duration,
    status:"pending",fixed:false,breakRun:true,overnight:false,earliestStart:start,
    plannedStart:start,plannedEnd:end,segments:[{start,end}]};
}
function fixture():PlanData {
  const tasks=[booking("repair",1,day,9,120),booking("plate",2,next,9,480),booking("last",3,next,17,60)];
  return {revision:1,calendar:{[day]:true,[next]:true,"2026-12-25":true},tasks,logs:[],
    products:[{id:"m",name:"金型",customer:"",dueDate:next,notes:""}],
    equipment:[{id:"w1",process:"wire",name:"ワイヤー1"}],workers:[{id:"user",name:"担当"}],
    parts:tasks.map(({id})=>({id,name:id,productId:id==="repair"?"":"m",scope:id==="repair"?"repair":"part",
      quantity:1,drawingNumber:"",processes:["wire"]})),
    bom:[{id:"die",name:"ダイコマ",productId:"m",kind:"part",quantity:3,processes:["wire"],notes:"",archived:false}]};
}

test("修理終了の11時から2時間のパーツを翌日の既存予定より前に挿入する",()=>{
  const data=fixture();
  const die=booking("die",4,day,11,120);
  const slots=availableStarts(day,die,data);
  assert.equal(slots[0],day+"T11:00");
  const ordinary=placeInMachineGap(data,die);
  const staged=addStagePlans(data,"m","wire",[{key:"new:die",duration:120}],{
    start:at(day,540),equipmentId:"w1",workerId:"user",overnight:false});
  for(const candidate of [staged,{...data,tasks:ordinary.tasks,parts:[...data.parts,{...data.parts[1],id:"die"}]}]){
    const result=schedule(candidate,30);
    const inserted=result.find(t=>t.priority===2)!;
    assert.equal(inserted.plannedStart,at(day,660));
    assert.equal(inserted.plannedEnd,at(day,780));
    for(const original of data.tasks)assert.equal(result.find(t=>t.id===original.id)?.plannedStart,original.plannedStart);
  }
});

test("予定編集では自分の旧枠を除き、短い隙間を飛ばし、完了実績と固定予定を維持する",()=>{
  const data=fixture();
  const repair={...data.tasks[0],status:"completed" as const,actualStart:at(day,540),actualEnd:at(day,690)};
  const fixed={...booking("fixed",1,day,12,60),fixed:true};
  const old=booking("die",4,"2026-12-25",9,120);
  data.tasks=[repair,fixed,...data.tasks.slice(1),old];
  const moved=placeInMachineGap(data,{...old,earliestStart:at(day,660)});
  assert.equal(moved.tasks.filter(t=>t.id==="die").length,1);
  assert.equal(moved.tasks.find(t=>t.id==="die")?.priority,2);
  assert.equal(moved.tasks.find(t=>t.id==="die")?.plannedStart,at(day,780));
  assert.equal(moved.end,at(day,900));
  assert.deepEqual(moved.tasks.slice(0,2),[repair,fixed]);
});

test("前工程の完了時刻より前の空きには入れない",()=>{
  const data=fixture();
  data.tasks.push({...booking("die",1,day,10,120),id:"previous",equipmentId:"grinder",process:"grinding"});
  const result=placeInMachineGap(data,booking("die",4,day,11,120));
  assert.equal(result.tasks.find(t=>t.id==="die")?.plannedStart,at(day,720));
});
