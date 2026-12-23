import { z } from "zod";
import { hitsStop, maintenanceBlocks, maintenanceKinds, overlaps, schedule, type Maintenance, type PlanData } from "./planning.ts";

const id = z.string().uuid();
export const maintenanceSchema = z.discriminatedUnion("action", [
  z.object({action:z.literal("delete"),id}),
  z.object({action:z.enum(["create","update"]),id,equipmentId:z.string().min(1),kind:z.enum(maintenanceKinds),
    start:z.string().datetime({offset:true}),end:z.string().datetime({offset:true}).nullable(),
    workerId:z.string().min(1),notes:z.string().trim().max(500)}),
]);
export type MaintenanceChange = z.infer<typeof maintenanceSchema>;

export function checkStopStart(data:PlanData,change:MaintenanceChange,now:number) {
  if(change.action==="delete")return;
  const old=data.maintenance?.find(m=>m.id===change.id);
  if(old && old.equipmentId===change.equipmentId && Date.parse(old.start)===Date.parse(change.start))return;
  if(Date.parse(change.start)<now)throw new Error("現在時刻より前にメンテナンスを登録・移動できません。");
}

export function previewMaintenance(data:PlanData, change:MaintenanceChange, now=-Infinity) {
  const current=data.maintenance??[];
  const old=current.find(m=>m.id===change.id);
  if((change.action==="create")===Boolean(old))throw new Error("登録状況が変わりました。再読み込みしてください。");
  const remaining=current.filter(m=>m.id!==change.id);
  const next={...data,maintenance:remaining};
  if(change.action==="delete")return {data:next,changes:[],held:[]};
  checkStopStart(data,change,now);
  const {equipmentId,kind,start,end,workerId,notes}=change;
  const stop:Maintenance={id:change.id,equipmentId,kind,start,end,workerId,notes};
  if(!data.equipment.some(e=>e.id===equipmentId&&e.active!==false&&!["assembly","trial"].includes(e.process)))
    throw new Error("使用中の加工機を選択してください。");
  if(!data.workers.some(w=>w.id===workerId&&w.active!==false))throw new Error("担当者を選択してください。");
  if(!Number.isFinite(Date.parse(start)) || (end!==null && !(Date.parse(end)>Date.parse(start))))
    throw new Error("終了日時は開始日時より後にしてください。");
  const [interval]=maintenanceBlocks({maintenance:[stop]},equipmentId);
  if(maintenanceBlocks(next,equipmentId).some(m=>overlaps(interval,m)))
    throw new Error("同じ機械のメンテナンスと重なっています。登録済みの日時を確認してください。");
  remaining.push(stop);
  const affected=data.tasks.filter(t=>t.status!=="completed" && hitsStop(t,stop));
  if(affected.some(t=>t.status==="running" || t.actualStart || data.logs.some(l=>l.taskId===t.id)))
    throw new Error("作業中の予定と重なっています。先に実績を確認してください。");
  if(!end || !affected.length)return {data:next,changes:[],held:affected};
  if(affected.some(t=>t.fixed))throw new Error("固定予定と重なっています。先に固定を解除するか停止時間を変更してください。");
  next.tasks=schedule(next,30,true,now);
  const changes=next.tasks.filter((t,i)=>Date.parse(t.plannedStart)!==Date.parse(data.tasks[i].plannedStart));
  if(changes.some(t=>t.actualStart||data.logs.some(l=>l.taskId===t.id)))
    throw new Error("実績のある予定は移動できません。実績を確認してください。");
  return {data:next,changes,held:[]};
}
