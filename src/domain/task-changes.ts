import type { Segment, Task } from "./planning.ts";

function instant(value:string):number|string {
 const parsed=Date.parse(value);return Number.isFinite(parsed)?parsed:value;
}
function intervals(task:Task):string {
 const segments:Segment[]=task.segments.length?task.segments:[{start:task.plannedStart,end:task.plannedEnd}];
 const sorted=segments.map(segment=>[Number(instant(segment.start)),Number(instant(segment.end))]).sort((a,b)=>a[0]-b[0]||a[1]-b[1]);
 const merged:number[][]=[];
 for(const segment of sorted){const last=merged.at(-1);if(last&&segment[0]<=last[1])last[1]=Math.max(last[1],segment[1]);else merged.push([...segment]);}
 return JSON.stringify(merged);
}

// Only fields that affect the visible schedule belong in the confirmation table.
export function scheduleFields(before:Task|undefined,after:Task):string[] {
 if(!before)return ["新規登録"];
 const changes:string[]=[];
 for(const [field,label] of [["plannedStart","予定開始"],["plannedEnd","予定終了"]] as const){
  if(instant(before[field])!==instant(after[field]))changes.push(label);
 }
 for(const [field,label] of [["equipmentId","設備"],["workerId","担当者"],["duration","所要時間・日数"]] as const){if(before[field]!==after[field])changes.push(label);}
 if((before.pressNo??"")!==(after.pressNo??""))changes.push("使用プレスNo");
 return changes;
}

export function scheduleChanges(baseline:Task[],candidate:Task[]) {
 const previous=new Map(baseline.map(task=>[task.id,task]));
 const rows:{task:Task;old?:Task;fields:string[];removed:boolean}[]=[];
 for(const task of candidate){
  const old=previous.get(task.id);
  previous.delete(task.id);
  const fields=scheduleFields(old,task);
  if(fields.length)rows.push({task,old,fields,removed:false});
 }
 for(const old of previous.values())rows.push({task:old,old,fields:["削除"],removed:true});
 return rows;
}

// Persistence also needs queue order, explicit scheduling constraints and intervals.
export function taskChanges(before:Task|undefined,after:Task):string[] {
 const changes=scheduleFields(before,after);
 if(!before)return changes;
 if(instant(before.earliestStart)!==instant(after.earliestStart))changes.push("開始可能日時");
 if((before.equipmentId||after.equipmentId)&&before.priority!==after.priority)changes.push("加工順");
 for(const [field,label] of [["fixed","予定固定"],["breakRun","休憩中稼働"],["overnight","夜間稼働"],["manualOverride","手動配置"]] as const){if(Boolean(before[field])!==Boolean(after[field]))changes.push(label);}
 if(intervals(before)!==intervals(after)&&!changes.includes("予定開始")&&!changes.includes("予定終了"))changes.push("稼働区間");
 return changes;
}
