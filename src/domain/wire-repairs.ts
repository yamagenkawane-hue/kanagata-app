import {maintenanceBlocks, addDays, at, movePriority, placeAtRequestedStart, type Part, type PlanData, type Product, type Task} from "./planning.ts";

export const repairKinds = ["パンチ", "ダイ", "曲げコマ", "プレート追加工", "シム加工"] as const;
export type RepairItem = {kind: typeof repairKinds[number]; moldId?: string; moldName: string; quantity: number; dueDate?: string};
export type RepairJob = {equipmentId: string; workerId: string; start: string; duration: number; overnight: boolean; items: RepairItem[]};

export function repairMoldNames(part: Part) {
  return [...new Set(part.repairItems?.map(item => item.moldName))].join("・");
}

export function jobDueDate(part: Part, product?: Product) {
  return part.scope === "repair" ? (part.repairItems ?? []).map(item => item.dueDate).filter((day): day is string => Boolean(day)).sort()[0] : product?.dueDate;
}

export function pastDue(end: string, dueDate?: string) {
  return Boolean(dueDate && Date.parse(end) >= Date.parse(at(addDays(dueDate, 1), 0)));
}

export function addWireRepairs(data: PlanData, jobs: RepairJob[]): PlanData {
  if (!jobs.length || jobs.length > 100) throw new Error("加工予定は1〜100件で登録してください。");
  const parts = [...data.parts];
  let tasks = [...data.tasks];
  const lastEnd = new Map<string, string>();
  for (const job of jobs) {
    if (!data.equipment.some(machine => machine.id === job.equipmentId && machine.process === "wire" && machine.active !== false)) throw new Error("使用するワイヤーを選択してください。");
    if (!data.workers.some(worker => worker.id === job.workerId && worker.active !== false)) throw new Error("有効な担当者を選択してください。");
    if (!Number.isFinite(Date.parse(job.start)) || Date.parse(job.start) % 1800000 !== 0 || !Number.isInteger(job.duration) || job.duration < 30 || job.duration > 525600 || job.duration % 30) throw new Error("開始時刻と概算加工時間は30分単位で入力してください。");
    if (!job.items.length || job.items.length > 100) throw new Error("各予定に修理部品を1〜100行入力してください。");
    const items = job.items.map(item => {
      const moldName = item.moldId ? data.products.find(p => p.id === item.moldId && !p.archived)?.name : item.moldName.trim();
      if (!moldName || moldName.length > 120 || !repairKinds.includes(item.kind) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000000) throw new Error("修理部品の種類・対象の金型・数量を確認してください。");
      if (item.dueDate && (!/^\d{4}-\d{2}-\d{2}$/.test(item.dueDate) || !Number.isFinite(Date.parse(item.dueDate)) || new Date(item.dueDate).toISOString().slice(0,10) !== item.dueDate)) throw new Error("修理納期を確認してください。");
      return {...item, moldName};
    });
    const partId = crypto.randomUUID();
    parts.push({id:partId, scope:"repair", productId:"", name:"修理｜" + [...new Set(items.map(i => i.kind))].join("・"), quantity:1, processes:["wire"], drawingNumber:"", repairItems:items});
    const task: Task = {id:crypto.randomUUID(), partId, process:"wire", equipmentId:job.equipmentId, workerId:job.workerId,
      duration:job.duration, earliestStart:job.start, priority:Math.max(0,...tasks.filter(t => t.equipmentId === job.equipmentId && t.status === "pending").map(t => t.priority)) + 1,
      status:"pending", overnight:job.overnight, breakRun:true, fixed:false, plannedStart:"", plannedEnd:"", segments:[]};
    const machineTasks = tasks.filter(t => t.equipmentId === job.equipmentId);
    const occupied = machineTasks.flatMap(t => t.status === "completed" && t.actualStart && t.actualEnd
      ? [{start:t.actualStart, end:t.actualEnd}] : t.segments);
    occupied.push(...maintenanceBlocks(data,job.equipmentId));
    const earliest = Math.max(Date.parse(job.start), Date.parse(lastEnd.get(job.equipmentId) ?? job.start));
    const placed = placeAtRequestedStart({...task, earliestStart:new Date(earliest).toISOString()}, data.calendar, 30, occupied);
    lastEnd.set(job.equipmentId, placed.plannedEnd);
    const next = machineTasks.filter(t => t.status === "pending" && Date.parse(t.plannedStart) >= Date.parse(placed.plannedEnd)).sort((a,b) => a.priority-b.priority)[0];
    tasks.push(placed);
    if (next) tasks = movePriority(tasks, placed.id, next.priority);
  }
  return {...data, parts, tasks};
}
