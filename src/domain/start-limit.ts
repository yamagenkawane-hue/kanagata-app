import { localInput, type Task } from "./planning.ts";


export const pastStartMessage="現在時刻より前には加工予定を登録・移動できません。現在以降の開始日時を選択してください。";

export function firstStart(now:number, step=1_800_000) {
  return localInput(new Date(Math.ceil(now/step)*step).toISOString());
}
export function requireStart(start:string,now:number) {
  if(!(Date.parse(start)>=now))throw new Error(pastStartMessage);
}

type Slot=Pick<Task,"id"|"equipmentId"|"earliestStart"|"plannedStart">;
// A plan save includes every row. Keep historical slots and their original
// release times intact; changing machines also counts as a new reservation.
export function checkPlanStarts(previous:Slot[],proposed:Slot[],now=Date.now()) {
  const byId=new Map(previous.map(t=>[t.id,t]));
  for(const task of proposed){
    const old=byId.get(task.id);
    if(!old || old.equipmentId!==task.equipmentId || Date.parse(old.plannedStart)!==Date.parse(task.plannedStart))
      requireStart(task.plannedStart,now);
    if(!old || Date.parse(old.earliestStart)!==Date.parse(task.earliestStart))
      requireStart(task.earliestStart,now);
  }
}
