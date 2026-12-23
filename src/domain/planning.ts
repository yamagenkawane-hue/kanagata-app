import { validDuration } from "./duration.ts";
export const PROCESSES = [
  { code: "machining", name: "マシニング", color: "#d4a23b", tint: "#fff2ca" },
  { code: "grinding", name: "自動研磨", color: "#38a578", tint: "#dbf3e5" },
  { code: "wire", name: "ワイヤー", color: "#358cb2", tint: "#dcf0fa" },
  { code: "assembly", name: "型組", color: "#8772bb", tint: "#ece5fa" },
  { code: "trial", name: "トライ", color: "#d1785b", tint: "#fae5dc" },
] as const;
export type ProcessCode = string;
export type ProcessDefinition = {code:string;name:string;color:string;tint:string;order?:number;active?:boolean};
export function processCatalog(data:Pick<PlanData,"processes">):ProcessDefinition[] {
 const catalog=new Map<string,ProcessDefinition>(PROCESSES.map((process,index)=>[process.code,{...process,order:index<3?(index+1)*10:1_000_000+index}]));
 for(const process of data.processes??[])catalog.set(process.code,process);
 return [...catalog.values()].sort((a,b)=>(a.order??40)-(b.order??40)||a.code.localeCompare(b.code));
}
export function bomProcessCatalog(data:Pick<PlanData,"processes">):ProcessDefinition[] {return processCatalog(data).filter(process=>process.code!=="assembly"&&process.code!=="trial");}
export const BOM_PROCESSES = PROCESSES.filter(process => process.code !== "assembly" && process.code !== "trial");
export type TaskStatus = "pending" | "running" | "completed";
export type Segment = { start: string; end: string };
export type Product = { plateWidthMm?:number|null;plateLengthMm?:number|null; archived?: boolean; id: string; name: string; customer: string; dueDate: string; notes: string };
export type BomCategory = { id: string; name: string; kind: "plate" | "part"; active: boolean };
export type BomName = { id: string; categoryId: string; name: string; active: boolean };
export type Procurement = "internal" | "purchase" | "outsource" | "unknown";
export type ArrivalStatus = "scheduled" | "undecided" | "received";
export type BomItem = { procurement?:Procurement; arrivalStatus?:ArrivalStatus|null; arrivalDate?:string|null; individualWidth?:boolean;individualLength?:boolean; widthMm?:number|null; lengthMm?:number|null; categoryId?: string; id: string; productId: string; name: string; kind: "plate" | "part"; quantity: number; notes: string; processes: ProcessCode[]; archived: boolean };
export type Part = { repairItems?: import("./wire-repairs.ts").RepairItem[]; scope?: "part" | "mold" | "repair"; bomId?: string; processes?: ProcessCode[]; archived?: boolean; id: string; productId: string; name: string; quantity: number; drawingNumber: string };
export type Equipment = { active?: boolean; id: string; name: string; process: ProcessCode };
export type Worker = { role?: "admin" | "operator"; active?: boolean; id: string; name: string };
export type Task = {
  pressNo?: string;
  id: string; partId: string; process: ProcessCode; equipmentId: string; workerId: string;
  duration: number; earliestStart: string; priority: number; status: TaskStatus;
  overnight: boolean; breakRun: boolean; fixed: boolean; manualOverride?: boolean;
  plannedStart: string; plannedEnd: string; segments: Segment[];
  actualStart?: string; actualEnd?: string;
};
export type WorkLog = {
  id: string; taskId: string; workerId: string; start: string; end: string;
  calculatedMinutes: number; overrideMinutes?: number; reason: string; breaks: [number, number][];
  editedBy: string;
};
export const maintenanceKinds = ["定期点検","故障","修理","清掃","その他"] as const;
export type Maintenance = {
  id:string; equipmentId:string; kind:typeof maintenanceKinds[number]; start:string;
  end:string|null; workerId:string; notes:string;
};
export type PlanData = {
  maintenance?: Maintenance[];
  estimates?:import("./estimates.ts").EstimateSettings;
  processes?:ProcessDefinition[];
  bomNames?: BomName[]; categories?: BomCategory[]; today?: string; bom?: BomItem[]; needsRecalculation?: boolean; products: Product[]; parts: Part[]; equipment: Equipment[]; workers: Worker[];
  tasks: Task[]; logs: WorkLog[]; calendar: Record<string, boolean>; revision: number;
};
// Open stops have no artificial recovery date in storage or the UI.
const openEnd = "9999-12-30T00:00:00Z";
export function maintenanceBlocks(data:Pick<PlanData,"maintenance">, equipmentId:string) {
  return (data.maintenance ?? []).filter(m=>m.equipmentId===equipmentId)
    .map(m=>({start:m.start,end:m.end ?? openEnd,taskId:m.id,partId:""}));
}
export function hitsStop(task:Task,stop:Maintenance) {
  return task.equipmentId===stop.equipmentId && (task.segments.length?task.segments:[{start:task.plannedStart,end:task.plannedEnd}])
    .some(segment=>overlaps(segment,{start:stop.start,end:stop.end??openEnd}));
}
export function heldByStop(data:Pick<PlanData,"maintenance">,task:Task) {
  return task.status==="pending" && data.maintenance?.some(m=>!m.end && hitsStop(task,m));
}
export function checkDrop(data:PlanData, task:Task) {
  const stop=data.maintenance?.find(m=>hitsStop(task,m));
  if(stop)throw new Error("機械メンテナンス（"+stop.kind+"）と重なります。"+(stop.end?dateTimeLabel(stop.end)+" 以降に移動してください。":"復旧日時は未定です。"));
}
export const BREAKS: [number, number][] = [[720, 770], [900, 910]];
export const SHIFT_START = 530;
export const SHIFT_END = 1060;
const MINUTE = 60_000;
export function dateKey(value: string | number | Date): string {
  const timestamp = value instanceof Date ? value.getTime() : typeof value === "number" ? value : new Date(value).getTime();
  return new Date(timestamp + 9 * 60 * MINUTE).toISOString().slice(0, 10);
}
export function at(date: string, minutes: number): string {
  return new Date(new Date(`${date}T00:00:00+09:00`).getTime() + minutes * MINUTE).toISOString();
}
export function addDays(date: string, count: number): string {
  return dateKey(new Date(`${date}T00:00:00+09:00`).getTime() + count * 1440 * MINUTE);
}
export function localInput(value: string): string {
  return new Date(new Date(value).getTime() + 9 * 60 * MINUTE).toISOString().slice(0, 16);
}
export function fromLocalInput(value: string): string {
  const result = new Date(`${value}:00+09:00`);
  if (!Number.isFinite(result.getTime())) throw new Error("日時を正しく入力してください。");
  return result.toISOString();
}
export function timeLabel(value: string): string { return localInput(value).slice(11); }
export function dateTimeLabel(value: string): string { const text = localInput(value); return `${text.slice(5, 10).replace("-", "/")} ${text.slice(11)}`; }
export function minutesLabel(minutes: number): string { return `${Math.floor(minutes / 60)}時間${minutes % 60 ? `${minutes % 60}分` : ""}`; }
export function overlaps(a: Segment, b: Segment): boolean {
  return new Date(a.start).getTime() < new Date(b.end).getTime() && new Date(b.start).getTime() < new Date(a.end).getTime();
}
export function calculateWorkMinutes(start: string, end: string, breaks: [number, number][] = BREAKS): number {
  const startMs = new Date(start).getTime(); const endMs = new Date(end).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw new Error("終了時刻は開始時刻より後にしてください。");
  if (endMs - startMs > 366 * 1440 * MINUTE) throw new Error("作業期間が長すぎます。");
  let deducted = 0;
  for (let day = dateKey(start); day <= dateKey(end); day = addDays(day, 1)) {
    for (const [from, to] of breaks) {
      deducted += Math.max(0, Math.min(endMs, new Date(at(day, to)).getTime()) - Math.max(startMs, new Date(at(day, from)).getTime()));
    }
  }
  return Math.round((endMs - startMs - deducted) / MINUTE);
}
export function workMinutesByDay(log: WorkLog): { date: string; minutes: number }[] {
  const result: { date: string; minutes: number }[] = [];
  for (let day = dateKey(log.start); day <= dateKey(log.end); day = addDays(day, 1)) {
    const start = Math.max(new Date(log.start).getTime(), new Date(at(day, 0)).getTime());
    const end = Math.min(new Date(log.end).getTime(), new Date(at(addDays(day, 1), 0)).getTime());
    if (end > start) result.push({ date: day, minutes: calculateWorkMinutes(new Date(start).toISOString(), new Date(end).toISOString(), log.breaks) });
  }
  return result;
}
function workingWindows(day: string, task: Pick<Task,"overnight"|"breakRun">, calendar: PlanData["calendar"]): Segment[] {
  if (task.overnight) return [{ start: at(day, 0), end: at(addDays(day, 1), 0) }];
  if (!(day in calendar)) throw new Error(`${day} の会社カレンダーが未設定です。`);
  if (!calendar[day]) return [];
  const intervals = task.breakRun ? [[SHIFT_START, SHIFT_END]] : [[SHIFT_START, 720], [770, 900], [910, SHIFT_END]];
  return intervals.map(([start, end]) => ({ start: at(day, start), end: at(day, end) }));
}
export function nextMoldStart(floor:number, calendar:PlanData["calendar"]):string {
  for(let offset=0;offset<366;offset++){
    const day=addDays(dateKey(floor),offset);
    for(const window of workingWindows(day,{overnight:false,breakRun:false},calendar)){
      const start=Math.ceil(Math.max(floor,Date.parse(window.start))/(30*MINUTE))*30*MINUTE;
      if(start<Date.parse(window.end)) return new Date(start).toISOString();
    }
  }
  throw new Error("会社カレンダーに稼働日がありません。");
}
function allocate(task: Task, startMs: number, calendar: PlanData["calendar"], busy: Segment[], startStepMinutes=1): Segment[] {
  let candidate = startMs;
  for (let attempt = 0; attempt < 1000; attempt++) {
    let remaining = task.duration; const segments: Segment[] = []; let blockedUntil: number | undefined;
    for (let offset = 0; offset < 366 && remaining > 0; offset++) {
      const day = addDays(dateKey(candidate), offset);
      for (const window of workingWindows(day, task, calendar)) {
        const available = Math.max(candidate, new Date(window.start).getTime());
        // Align only the task's first start; break/day continuation preserves processing time.
        const start = segments.length ? available : Math.ceil(available / (startStepMinutes * MINUTE)) * startStepMinutes * MINUTE;
        const limit = new Date(window.end).getTime();
        if (limit <= start) continue;
        const continuous = ["machining", "grinding", "wire"].includes(task.process);
        const end = continuous ? start + remaining * MINUTE : Math.min(limit, start + remaining * MINUTE);
        const segment = { start: new Date(start).toISOString(), end: new Date(end).toISOString() };
        const conflict = busy.filter((item) => overlaps(item, segment)).sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime())[0];
        if (conflict?.end === openEnd) throw new Error("機械メンテナンスの復旧日時が未定です。別の機械を選択してください。");
        if (conflict) { blockedUntil = new Date(conflict.end).getTime(); break; }
        segments.push(segment); remaining -= (end - start) / MINUTE;
        if (remaining === 0) return segments;
      }
      if (blockedUntil !== undefined) break;
    }
    if (blockedUntil !== undefined) { candidate = Math.max(candidate + MINUTE, blockedUntil); continue; }
    throw new Error("計算可能な稼働日が足りません。会社カレンダーを確認してください。");
  }
  throw new Error("空き時間を見つけられません。設備の固定予定を確認してください。");
}
export function renumber(tasks: Task[], equipmentId: string): Task[] {
  const queue = tasks.filter((task) => task.equipmentId === equipmentId && task.status === "pending").sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  const ranks = new Map(queue.map((task, index) => [task.id, index + 1]));
  return tasks.map((task) => ranks.has(task.id) ? { ...task, priority: ranks.get(task.id)! } : task);
}
export function movePriority(tasks: Task[], taskId: string, rank: number): Task[] {
  const task = tasks.find((item) => item.id === taskId);
  if (!task || task.status !== "pending") throw new Error("順位を変更できるのは未着手タスクだけです。");
  if (!Number.isInteger(rank) || rank < 1) throw new Error("順位は1以上の整数で入力してください。");
  const queue = tasks.filter((item) => item.id !== taskId && item.equipmentId === task.equipmentId && item.status === "pending").sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
  queue.splice(Math.min(rank - 1, queue.length), 0, task);
  const ranks = new Map(queue.map((item, index) => [item.id, index + 1]));
  return tasks.map((item) => ranks.has(item.id) ? { ...item, priority: ranks.get(item.id)! } : item);
}
export function arrivalFloor(data:PlanData, productId:string) {
  const dates = (data.bom ?? []).filter(item => !item.archived && item.productId === productId &&
    (item.procurement === "purchase" || item.procurement === "outsource") && (!item.arrivalStatus || item.arrivalStatus==="scheduled") && item.arrivalDate)
    .map(item => item.arrivalDate!).sort();
  return dates.length ? at(dates[dates.length - 1], 540) : undefined;
}
export function schedule(data: PlanData, startStepMinutes:1|30=1, delayOnly=false, minimumStart=-Infinity): Task[] {
  const processes=processCatalog(data);
  const tasks = data.tasks.map((task) => ({ ...task, segments: task.segments.map((item) => ({ ...item })) }));
  const byId = new Map(tasks.map((task) => [task.id, task])); const dependencies = new Map(tasks.map((task) => [task.id, new Set<string>()]));
  for (const part of data.parts) {
    const required = part.processes ?? PROCESSES.map((process) => process.code);
    if(required.some(code=>!processes.some(process=>process.code===code)))throw new Error(`${part.name} に未登録の工程があります。`);
    const chain = processes.filter((process) => required.includes(process.code)).map((process) => tasks.find((task) => task.partId === part.id && task.process === process.code));
    const registered = chain.filter((item): item is Task => Boolean(item));
    for (let index = 1; index < registered.length; index++) dependencies.get(registered[index].id)!.add(registered[index - 1].id);
  }
  for (const task of tasks) {
    const owner = data.parts.find(part => part.id === task.partId);
    if (owner?.scope !== "mold") continue;
    for (const previous of tasks) {
      const part = data.parts.find(part => part.id === previous.partId);
      if (part?.productId !== owner.productId) continue;
      if ((task.process === "assembly" && !["assembly","trial"].includes(previous.process)) ||
          (task.process === "trial" && previous.process!=="trial")) {
        dependencies.get(task.id)!.add(previous.id);
      }
    }
  }
  for (const equipment of data.equipment) {
    const queue = tasks.filter((task) => task.equipmentId === equipment.id && task.status === "pending" && !(task.fixed && task.manualOverride)).sort((a, b) => a.priority - b.priority || a.id.localeCompare(b.id));
    for (let index = 1; index < queue.length; index++) dependencies.get(queue[index].id)!.add(queue[index - 1].id);
  }
  const resourceKey = (task: Task) => task.equipmentId || task.id;
  const busy = new Map(tasks.map((task) => [resourceKey(task), [] as Segment[]]));
  for(const [key, intervals] of busy) intervals.push(...maintenanceBlocks(data,key));
  const delayed = new Set<string>();
  for (const task of tasks) {
    if(!processes.some(process=>process.code===task.process))throw new Error("未登録の工程です。");
    const moldProcess = data.parts.some(part => part.id === task.partId && part.scope === "mold") && (task.process === "assembly" || task.process === "trial");
    const equipment = data.equipment.find((item) => item.id === task.equipmentId);
    if ((!moldProcess || task.equipmentId) && (!equipment || equipment.process !== task.process)) throw new Error("工程に対応する設備を選択してください。");
    if (!data.workers.some((worker) => worker.id === task.workerId)) throw new Error("担当者を選択してください。");
    if (task.status === "pending" && !validDuration(task.process,task.duration)) throw new Error("所要時間・日数を正しく入力してください（時間は30分単位）。");
    if (task.overnight && !["machining","grinding","wire"].includes(task.process)) throw new Error("この工程は夜間稼働を指定できません。");
    if (task.fixed || task.status !== "pending" || heldByStop(data,task)) {
      if (!task.plannedStart || !task.plannedEnd) throw new Error("固定予定の開始・終了を指定してください。");
      busy.get(resourceKey(task))!.push(...(task.status === "completed" && task.actualStart && task.actualEnd ? [{ start: task.actualStart, end: task.actualEnd }] : task.segments.length ? task.segments : [{ start: task.plannedStart, end: task.plannedEnd }]));
    }
  }
  const processed = new Set<string>();
  while (processed.size < tasks.length) {
    const ready = tasks.filter((task) => !processed.has(task.id) && [...dependencies.get(task.id)!].every((id) => processed.has(id))).sort((a, b) => a.id.localeCompare(b.id));
    if (!ready.length) throw new Error("設備の順番と工程順が循環しています。優先順位を変更してください。");
    for (const task of ready) {
      const previous = [...dependencies.get(task.id)!].map((id) => byId.get(id)!);
      const ends = previous.map((item) => new Date(item.status === "completed" && item.actualEnd ? item.actualEnd : item.plannedEnd).getTime());
      const nextAssemblyDays = task.process === "trial" ? previous.filter(item=>item.process==="assembly").map(item=>new Date(at(addDays(dateKey(item.plannedEnd),1),530)).getTime()) : [];
      if (task.process === "assembly" && !task.fixed && task.status === "pending") {
        const owner = data.parts.find(part => part.id === task.partId && part.scope === "mold");
        const arrival = owner && arrivalFloor(data, owner.productId);
        if (arrival) ends.push(Date.parse(arrival));
      }
      const oldStart = Date.parse(task.plannedStart);
      const impacted = previous.some(p=>delayed.has(p.id) && (Date.parse(p.plannedEnd)>oldStart ||
        (task.process==="trial" && p.process==="assembly" && dateKey(p.plannedEnd)>=dateKey(oldStart))));
      const blocked = data.maintenance?.some(m=>hitsStop(task,m));
      if (heldByStop(data,task) || (delayOnly && !impacted && !blocked)) {
        if (delayOnly && task.status==="pending" && !task.fixed && !heldByStop(data,task)) busy.get(resourceKey(task))!.push(...task.segments);
        processed.add(task.id);
        continue;
      }
      const earliest = Math.max(new Date(task.earliestStart).getTime(), ...ends, ...nextAssemblyDays, delayOnly ? oldStart : -Infinity);
      if (!Number.isFinite(earliest)) throw new Error("開始日時を入力してください。");
      if (task.fixed && task.status === "pending" && earliest > new Date(task.plannedStart).getTime()) throw new Error("固定予定より前に先行工程を終えられません。固定を解除するか順位を変更してください。");
      if (!task.fixed && task.status === "pending") {
        // A full recalculation may include a job already due to have started.
        // Keep its original slot if still feasible. Never create another past start.
        const intervals=busy.get(resourceKey(task))!;
        if(oldStart<minimumStart && earliest<=oldStart && !blocked &&
           !task.segments.some(segment=>intervals.some(other=>overlaps(segment,other)))) {
          intervals.push(...task.segments);
          processed.add(task.id);
          continue;
        }
        task.segments = allocate(task, Math.max(earliest,minimumStart), data.calendar, intervals, startStepMinutes);
        if(delayOnly) delayed.add(task.id);
        task.plannedStart = task.segments[0].start; task.plannedEnd = task.segments.at(-1)!.end;
        busy.get(resourceKey(task))!.push(...task.segments);
      }
      processed.add(task.id);
    }
  }
  return tasks;
}
export function taskConflicts(tasks: Task[]): [string, string][] {
  const result: [string, string][] = [];
  for (let i = 0; i < tasks.length; i++) for (let j = i + 1; j < tasks.length; j++) {
    const a = tasks[i], b = tasks[j];
    const occupiedA = a.status === "completed" && a.actualStart && a.actualEnd ? [{ start: a.actualStart, end: a.actualEnd }] : a.segments; const occupiedB = b.status === "completed" && b.actualStart && b.actualEnd ? [{ start: b.actualStart, end: b.actualEnd }] : b.segments; if (a.equipmentId && a.equipmentId === b.equipmentId && occupiedA.some((segment) => occupiedB.some((other) => overlaps(segment, other)))) result.push([a.id, b.id]);
  }
  return result;
}


export function placeAtRequestedStart(task: Task, calendar: PlanData["calendar"], startStepMinutes:1|30=1, occupied: Segment[] = []): Task {
  if (!validDuration(task.process,task.duration)) throw new Error("所要時間・日数を正しく入力してください（時間は30分単位）。");
  const startMs = new Date(task.earliestStart).getTime();
  if (!Number.isFinite(startMs)) throw new Error("開始日時を入力してください。");
  const segments = allocate(task, startMs, calendar, occupied, startStepMinutes);
  return { ...task, plannedStart: segments[0].start, plannedEnd: segments.at(-1)!.end, segments };
}
