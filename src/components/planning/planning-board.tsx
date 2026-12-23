"use client";
import { useStartMinimum } from "@/components/business/use-start-minimum";
import { checkPlanStarts, requireStart } from "@/domain/start-limit";
import {resolveMachineOverlap} from "@/domain/resolve-machine-overlap";
import { MaintenanceDialog } from "@/components/business/maintenance-dialog";
import { checkDrop } from "@/domain/planning";
import {ganttPeriod} from "@/domain/gantt-period";
import { applyDrag, type DragMove } from "@/domain/drag-schedule";
import SchedulePreview from "./schedule-preview";
import { moldWarnings } from "@/domain/mold-readiness";
import DashboardDetails from "./dashboard-details";
import AutoPlateForm from "@/components/business/auto-plate-form";
import PanScroll from "./pan-scroll";
import {useOverdueAdjustment} from "./use-overdue-adjustment";
import StartDateInput, { ConflictDetails } from "@/components/business/start-date-input";
import { placeInMachineGap } from "@/domain/available-starts";
import { enteredDuration, usesDays, WORK_DAY_MINUTES } from "@/domain/duration";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BoardHeader, BoardIcon, BoardSummary, type SummaryKind } from "./board-header";
import { TimeAxis, DayHeading, shortDate } from "./time-axis";
import { scheduleChanges, scheduleFields, taskChanges } from "@/domain/task-changes";
import { inspectMove, canReorderTask, propagateOrder } from "@/domain/reorder-tasks";
import {fullMachines} from "@/domain/full-machines";
import MachineRows from "@/components/planning/machine-rows";
import { barColors } from "./process-colors";
import MoldProcessForm from "@/components/business/mold-process-form";
import WireRepairForm from "@/components/business/wire-repair-form";
import {jobDueDate, pastDue, repairMoldNames} from "@/domain/wire-repairs";
import BatchForm from "@/components/business/batch-form";
import UrgentPosition from "@/components/business/urgent-position";
import { activePlan } from "@/domain/business";
import { mutateBusiness, SaveOutcomeUnknownError } from "@/lib/business/client";
import { createDemo } from "@/domain/demo";
import { bomProcessCatalog, processCatalog, BREAKS, addDays, at, calculateWorkMinutes, dateTimeLabel, fromLocalInput, localInput, minutesLabel, movePriority, overlaps, placeAtRequestedStart, renumber, schedule, taskConflicts, timeLabel } from "@/domain/planning";
import type { PlanData, Task, TaskStatus, WorkLog } from "@/domain/planning";

type Draft = { drag?: boolean; data: PlanData; revision: number; title: string };
const STATUS: Record<TaskStatus, string> = { pending: "未着手", running: "作業中", completed: "完了" };
export default function PlanningBoard({ operatorDrag = false, initialData, initialRole="admin", processFilter="", machineFilter="", basePath="/demo", initialDate="2026-09-30" }: { operatorDrag?: boolean; initialData?: PlanData; initialRole?: "admin"|"operator"; processFilter?: string; machineFilter?: string; basePath?: string; initialDate?: string }) {
  const minimumStart=Date.parse(fromLocalInput(useStartMinimum()));
  const [saveUncertain,setSaveUncertain]=useState(false); const database = Boolean(initialData); const [busy,setBusy]=useState(false); const [repairOpen,setRepairOpen]=useState(false); const [batchOpen,setBatchOpen]=useState<boolean|string>(false); const [moldOpen,setMoldOpen]=useState(false);
  const [staged, setStaged] = useState<{ baseline: PlanData; moves: DragMove[] } | null>(null);
  const stagedBaseline = staged?.baseline;
  const canDrag = !database || operatorDrag || initialRole === "admin";
  useEffect(()=>{if(!stagedBaseline)return;const warn=(event:BeforeUnloadEvent)=>{event.preventDefault();event.returnValue="";};window.addEventListener("beforeunload",warn);return()=>window.removeEventListener("beforeunload",warn);},[stagedBaseline]);
  const [pendingMove,setPendingMove]=useState<ReturnType<typeof inspectMove>>(null);
  const [listDrag,setListDrag]=useState<string|null>(null); const [listDrop,setListDrop]=useState<{id:string;after:boolean}|null>(null);
  const [draggedId,setDraggedId]=useState<string|null>(null);
  const [data, setData] = useState<PlanData>(()=>initialData?activePlan(initialData):createDemo());
  const [role, setRole] = useState<"admin" | "operator">(initialRole);
  const [autoPlateOpen,setAutoPlateOpen]=useState(false);
  const [maintenanceId,openMaintenance]=useState<string|null>(null);
  function showMaintenance(id:string){
    if(stagedBaseline||draft){setError("先に日程の変更を保存するか取り消してください。");return;}
    if(!saveUncertain&&!busy)openMaintenance(id);
  }
  const [dashboardDetail,setDashboardDetail]=useState<SummaryKind|null>(null);
  const [groupMode,setGroupMode]=useState<"machine"|"mold">("mold");
  const [defaultDay, setDefaultDay] = useState(initialDate);
  const [period, setPeriod] = useState<{start:string; end:string} | null>(null);
  const startDate = period?.start ?? defaultDay;
  const viewDays = period ? 1 + (Date.parse(period.end) - Date.parse(period.start)) / 86400000 : 2;
  function movePeriod(day:string) {
    if (period) setPeriod({start:day, end:addDays(day, viewDays-1)});
    else setDefaultDay(day);
  }
  const [activeProcessFilter,setActiveProcessFilter]=useState(processFilter);
  const [filter, setFilter] = useState(""); const [equipmentFilter, setEquipmentFilter] = useState(machineFilter); const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null); const [rowTaskIds,setRowTaskIds]=useState<string[]|null>(null); const [tab, setTab] = useState("plan");
  const [partProductId, setPartProductId] = useState(""); const partProduct = data.products.find((product) => product.id === partProductId);
  const [dialog, setDialog] = useState<"product" | "calendar" | "equipment" | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null); const [acknowledged, setAcknowledged] = useState(false);
  const dragEnabled = canDrag && !busy && !saveUncertain && !draft && !pendingMove;
  const canCommit = role === "admin" || Boolean(canDrag && staged && draft?.drag);
  const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [dirty, setDirty] = useState(Boolean(initialData?.needsRecalculation));
  const days = useMemo(() => Array.from({ length: viewDays }, (_, index) => addDays(startDate, index)), [startDate, viewDays]);
  const fullEquipment = useMemo(() => fullMachines(data, days), [data, days]);
  const [showFilters, setShowFilters] = useState(Boolean(machineFilter || processFilter));
  const [availableWidth, setAvailableWidth] = useState(0);
  const minDayWidth = viewDays === 1 ? 1080 : viewDays === 2 ? 285 : viewDays === 3 ? 450 : 210;
  const dayWidth = Math.max(minDayWidth, availableWidth / viewDays);
  const timelineWidth = dayWidth * viewDays;
  const windowStart = new Date(at(startDate, 0)).getTime(); const windowEnd = new Date(at(addDays(startDate, viewDays), 0)).getTime();
  const PROCESSES=processCatalog(data);const BOM_PROCESSES=bomProcessCatalog(data);
  const selected = data.tasks.find((task) => task.id === selectedId);
  const selectedMold = selected && data.parts.some(part=>part.id===selected.partId && part.scope==="mold");
  const overlapPairs=taskConflicts(data.tasks);
  const overlapPair=overlapPairs[0];
  const conflicts = new Set(overlapPairs.flat());
  async function resolveOverlap(winnerId:string,loserId:string){
   if(role!=="admin"||busy||saveUncertain||stagedBaseline||draft)return;
   setBusy(true);setError("");try{const saved=database?activePlan(await mutateBusiness("resolveOverlap",data.revision,{winnerId,loserId})):{...resolveMachineOverlap(data,winnerId,loserId).data,revision:data.revision+1};setData(saved);setDirty(false);setSelectedId(null);setNotice("優先順に合わせて時刻と実績履歴を修正し、後工程を再計算して保存しました。");}catch(cause){fail(cause);}finally{setBusy(false);}
  }
  function productFor(task: Task, source = data) { const part = source.parts.find((item) => item.id === task.partId)!; if(part.scope==="repair") return {id:"", name:repairMoldNames(part), customer:"", dueDate:jobDueDate(part)??"", notes:""}; return source.products.find((item) => item.id === part.productId)!; }
  function late(task: Task, source = data) { return pastDue(task.plannedEnd,productFor(task,source).dueDate); }
  const lateCount = data.parts.filter((part) => data.tasks.some((task) => task.partId === part.id && late(task))).length;
  function fail(cause: unknown) { if(cause instanceof SaveOutcomeUnknownError)setSaveUncertain(true); setError(cause instanceof Error ? cause.message : "処理に失敗しました。入力を確認してください。"); }
  const warnings=useMemo(()=>moldWarnings(data),[data]);
  const warningReasons=new Map(warnings.map(w=>[w.task.id,w.reasons]));
  useOverdueAdjustment({data,database,admin:role==="admin",blocked:maintenanceId!==null||overlapPairs.length>0||autoPlateOpen||Boolean(rowTaskIds)||Boolean(dashboardDetail)||busy||saveUncertain||Boolean(draft)||Boolean(pendingMove)||Boolean(stagedBaseline)||Boolean(selectedId)||Boolean(dialog)||Boolean(batchOpen)||moldOpen||repairOpen,onBusy:setBusy,onData:saved=>{setData(saved);setDirty(Boolean(saved.needsRecalculation));},onNotice:setNotice,onError:fail,onDate:setDefaultDay});
  function preview(candidate: PlanData, title: string, manualId?: string) {
    try { const original = candidate.tasks.find((task) => task.id === manualId); const input = original ? { ...candidate, tasks: candidate.tasks.map((task) => task.id === manualId ? { ...placeAtRequestedStart(task, candidate.calendar,30), fixed: true, manualOverride: true } : task) } : candidate; if(original)checkDrop(input,input.tasks.find(t=>t.id===manualId)!); const scheduled = schedule(input,30,false,minimumStart).map((task) => original && task.id === manualId ? { ...task, fixed: original.fixed, manualOverride: original.fixed } : task); checkPlanStarts(data.tasks,scheduled,minimumStart); setDraft({ data: { ...candidate, tasks: scheduled }, revision: candidate.revision, title }); setAcknowledged(false); setError(""); }
    catch (cause) { fail(cause); }
  }
  function stage(move: DragMove, notice: string) {
    if (role === "operator" && staged && staged.moves.length >= 100) throw new Error("一度に変更できるのは100操作までです。先に保存してください。");
    const next = applyDrag(data, move, minimumStart);
    const baseline = stagedBaseline ?? data;
    if (!scheduleChanges(baseline.tasks, next.tasks).length) {
      setData(baseline);
      setStaged(null);
      setError("");
      setNotice("変更が必要な予定はありません。");
      return;
    }
    setNotice(notice);
    setStaged({ baseline, moves: [...(staged?.moves ?? []), move] });
    setData(next);
    setError("");
  }
  function reorderFromList(sourceId:string,targetId:string,after:boolean){
   if(!dragEnabled)return;
   try{stage({kind:"list",sourceId,targetId,after}, "一覧の加工順を変更し、ガントと後工程を再計算しました（未保存）。");}catch(cause){fail(cause);}
  }
  function applyMachineMove(id:string,equipmentId:string,start:string){
    try{stage({kind:"machine",sourceId:id,equipmentId,start}, `加工機械を${data.equipment.find(machine=>machine.id===equipmentId)?.name}へ変更し、空き時間と後工程を再計算しました（未保存）。`);setPendingMove(null);}catch(cause){fail(cause);}
  }
  function moveTime(sourceId:string,start:string,destination?:string){
    if(!dragEnabled)return;
    try{
      requireStart(start,minimumStart);
      const collision=inspectMove(data,sourceId,start,destination);
      if(collision){setPendingMove(collision);setError("");return;}
      if(destination)applyMachineMove(sourceId,destination,start);
      else applyMove(sourceId,start,"move");
    }catch(cause){fail(cause);}
  }
  function applyMove(sourceId:string,start:string,mode:"move"|"shift"|"swap",targetId?:string){
    try{stage({kind:"time",sourceId,start,mode,targetId}, mode==="move"?"選択した予定を移動しました。影響のない予定の時刻は維持しています（未保存）。":mode==="shift"?"移動先の加工順と後続予定を調整しました。前へ移動した場合はその位置に挿入しています（未保存）。":"加工順を入れ替え、後工程を再計算しました（未保存）。");setPendingMove(null);}catch(cause){fail(cause);}
  }
  async function commit() {
    if (!draft || !canCommit || busy || saveUncertain) return;
    if (draft.revision !== data.revision) { setDraft(null); setError("実績や予定が更新されました。最新データで再計算してください。"); return; }
    if (taskConflicts(draft.data.tasks).length && (role !== "admin" || !acknowledged)) { setError("設備の重複を確認してください。"); return; }
    if(!dirty && JSON.stringify(draft.data.parts)===JSON.stringify((stagedBaseline??data).parts) && draft.data.tasks.length===(stagedBaseline??data).tasks.length && draft.data.tasks.every(task=>{const old=(stagedBaseline??data).tasks.find(item=>item.id===task.id);return old&&taskChanges(old,task).length===0;})){setDraft(null);setStaged(null);setNotice("変更が必要な予定はありません。");return;}
    setBusy(true); try {
      checkPlanStarts((stagedBaseline??data).tasks,draft.data.tasks);
      const saved = !database ? {...draft.data,revision:data.revision+1}
      : role === "operator" ? activePlan(await mutateBusiness("drag",data.revision,staged?.moves))
      : activePlan(await mutateBusiness("plan",data.revision,{parts:draft.data.parts,tasks:draft.data.tasks},undefined,acknowledged));
      setData(saved);setDraft(null);setStaged(null);setDirty(Boolean(saved.needsRecalculation));setNotice(database?"日程をDBに保存しました":"日程を確定しました。このデモの実行中のみ保持されます。"); } catch(cause){fail(cause);} finally{setBusy(false);}
  }
  function saveTask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected || role !== "admin") return;
    try {
      const form = new FormData(event.currentTarget); const equipmentId = selectedMold ? "" : String(form.get("equipment"));
      let tasks = data.tasks.map((task) => task.id === selected.id ? { ...task, equipmentId, pressNo: selectedMold ? String(form.get("pressNo") ?? "").trim() : task.pressNo, workerId: String(form.get("worker")), duration: enteredDuration(selected.process,Number(form.get("duration"))), earliestStart: fromLocalInput(String(form.get("earliest"))), overnight: form.get("overnight") === "on", breakRun: form.get("breakRun") === "on", fixed: form.get("fixed") === "on" } : task);
      const manual = (event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "manual";
      if (!selectedMold) {
        const edited = tasks.find(task=>task.id===selected.id)!;
        const urgent = form.get("urgent")==="on";
        const changedSlot = equipmentId!==selected.equipmentId || Date.parse(edited.earliestStart)!==Date.parse(selected.earliestStart);
        if (changedSlot && !manual && !edited.fixed && !urgent) {
          tasks = placeInMachineGap(data,edited).tasks;
          if (equipmentId!==selected.equipmentId) tasks = renumber(tasks,selected.equipmentId);
        } else {
          const rank = urgent ? Number(form.get("urgentRank")) : selected.priority;
          tasks = movePriority(renumber(renumber(tasks,selected.equipmentId),equipmentId),selected.id,rank);
        }
        tasks=propagateOrder(data,tasks,selected.id);
      }
      preview({ ...data, tasks }, manual ? (selectedMold ? "単体工程の手動配置" : "設備重複を許可した手動配置") : "工程予定の変更", manual ? selected.id : undefined);
    } catch (cause) { fail(cause); }
  }
  async function saveActual(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!selected || busy || saveUncertain) return; if(stagedBaseline){setError("先に日程の変更をまとめて保存するか、取り消してください。");return;} setBusy(true);
    try {
      const form = new FormData(event.currentTarget); const start = fromLocalInput(String(form.get("start"))); const end = fromLocalInput(String(form.get("end")));
      const workerId = String(form.get("worker")); const oldLogId = String(form.get("logId") || "");
      const originalLog = data.logs.find((item) => item.id === oldLogId); const breakSnapshot = originalLog?.breaks ?? BREAKS; const calculatedMinutes = calculateWorkMinutes(start, end, breakSnapshot); const overrideText = String(form.get("override")); const overrideMinutes = overrideText === "" ? undefined : Number(overrideText);
      if (overrideMinutes !== undefined && (!Number.isInteger(overrideMinutes) || overrideMinutes < 0)) throw new Error("修正時間は0以上の整数分で入力してください。");
      const machineOverlap=Boolean(selected.equipmentId)&&data.tasks.some(task=>task.id!==selected.id&&task.equipmentId===selected.equipmentId&&overlaps(ganttPeriod(task),{start,end}));
      if (!machineOverlap&&data.logs.some((log) => log.id !== oldLogId && log.workerId === workerId && overlaps(log, { start, end })) && form.get("acceptOverlap") !== "on") throw new Error("同じ作業者の実績が重複しています。重複を確認してチェックしてください。");
      const status = String(form.get("status")) as TaskStatus;
      const log: WorkLog = { id: oldLogId || crypto.randomUUID(), taskId: selected.id, workerId, start, end, calculatedMinutes, overrideMinutes, reason: String(form.get("reason")), breaks: breakSnapshot.map(([a, b]) => [a, b]), editedBy: role === "admin" ? "管理者（デモ）" : "担当者（デモ）" };
      const logs = oldLogId ? data.logs.map((item) => item.id === oldLogId ? log : item) : [...data.logs, log]; const related = logs.filter((item) => item.taskId === selected.id);
      let tasks = data.tasks.map((task) => task.id === selected.id ? { ...task, status, actualStart: related.map((item) => item.start).sort()[0], actualEnd: status === "completed" ? related.map((item) => item.end).sort().at(-1)! : undefined } : task);
      tasks = renumber(tasks, selected.equipmentId); const candidate = { ...data, logs, tasks, revision: data.revision + 1 };
      const persisted=database?activePlan(await mutateBusiness("actual",data.revision,{...log,overrideMinutes:log.overrideMinutes??null,status,acceptOverlap:machineOverlap||form.get("acceptOverlap")==="on"})):candidate;
      setData(persisted); if(taskConflicts(persisted.tasks).length){setSelectedId(null);setNotice("実績を記録しました。設備重複の優先順を選択してください。");return;} setDirty(true); setNotice("実績を記録しました。再計算した日程は管理者が確認して確定します。"); preview(persisted, "実績に合わせた後工程の再計算");
    } catch (cause) { fail(cause); } finally {setBusy(false);}
  }
  function addProduct(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (role !== "admin") return;
    try {
      const form = new FormData(event.currentTarget); const name = String(form.get("name")).trim(); const partName = String(form.get("partName")).trim(); const quantity = Number(form.get("quantity")); const dueDate = String(form.get("dueDate"));
      if (!name || !partName || !dueDate || !Number.isInteger(quantity) || quantity < 1) throw new Error("製品名・パーツ名・数量・納期を入力してください。");
      const existingId = String(form.get("productId") || ""); const existingProduct = data.products.find((product) => product.id === existingId); if (existingId && !existingProduct) throw new Error("製品を選択してください。"); const productId = existingProduct?.id ?? crypto.randomUUID(), partId = crypto.randomUUID(); const earliestStart = fromLocalInput(String(form.get("earliest"))); const urgent = form.get("urgent") === "on"; let tasks = [...data.tasks];
      for (const process of BOM_PROCESSES) {
        const equipmentId = String(form.get(`equipment-${process.code}`));
        const task: Task = { id: crypto.randomUUID(), partId, process: process.code, equipmentId, workerId: String(form.get(`worker-${process.code}`)), duration: enteredDuration(process.code,Number(form.get(`duration-${process.code}`))), earliestStart, priority: tasks.filter((item) => item.equipmentId === equipmentId && item.status === "pending").length + 1, status: "pending", overnight: form.get(`overnight-${process.code}`) === "on", breakRun: false, fixed: false, plannedStart: "", plannedEnd: "", segments: [] };
        tasks = urgent ? movePriority([...tasks,task], task.id, Number(form.get("urgentRank"))) : placeInMachineGap({...data,tasks},task).tasks;
      }
      preview({ ...data, products: existingProduct ? data.products : [...data.products, { id: productId, name, customer: String(form.get("customer")), dueDate, notes: String(form.get("notes")) }], parts: [...data.parts, { id: partId, productId, name: partName, quantity, drawingNumber: String(form.get("drawing")), processes: BOM_PROCESSES.map(process=>process.code) }], tasks }, urgent ? "飛び込みタスクの挿入" : "製品・パーツの新規予定");
      setDialog(null);
    } catch (cause) { fail(cause); }
  }
  const month = startDate.slice(0, 7); const monthLength = new Date(Number(month.slice(0, 4)), Number(month.slice(5)), 0).getDate();
  async function saveCalendar(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (role !== "admin") return;
    if(stagedBaseline){setError("先に日程の変更をまとめて保存するか、取り消してください。");return;}
    const form = new FormData(event.currentTarget); const calendar = { ...data.calendar };
    for (let index = 1; index <= monthLength; index++) { const day = `${month}-${String(index).padStart(2, "0")}`; calendar[day] = form.get(day) === "on"; }
    try{const candidate=database?activePlan(await mutateBusiness("master",data.revision,{days:Object.entries(calendar).filter(([day])=>day.startsWith(month)).map(([date,working])=>({date,working}))},"calendar")):{...data,calendar,revision:data.revision+1};setData(candidate);setDialog(null);setDirty(true);preview(candidate,"会社カレンダー変更後の予定");}catch(cause){fail(cause);}
  }
  const filtered = data.tasks.filter((task) => { const product = productFor(task); const part = data.parts.find((item) => item.id === task.partId)!; return (!activeProcessFilter || task.process===activeProcessFilter) && (!filter || product.id === filter || part.repairItems?.some(item=>item.moldId===filter)) && (!equipmentFilter || task.equipmentId === equipmentFilter) && (!query || `${product.name} ${part.name} ${product.customer}`.includes(query)); });
  const moldGroups = data.products.map(product=>({product,tasks:filtered.filter(task=>data.parts.some(part=>part.id===task.partId&&(part.productId===product.id || part.repairItems?.some(item=>item.moldId===product.id)))).sort((a,b)=>PROCESSES.findIndex(process=>process.code===a.process)-PROCESSES.findIndex(process=>process.code===b.process))})).filter(group=>group.tasks.length);
  const unlinkedRepairs=filtered.filter(task=>data.parts.find(part=>part.id===task.partId)?.repairItems?.some(item=>!data.products.some(product=>product.id===item.moldId)));
  if(!filter && unlinkedRepairs.length) moldGroups.push({product:{id:"",name:"修理部品（対象金型の登録なし）",customer:"",dueDate:"",notes:""},tasks:unlinkedRepairs});
  const machineGroups=PROCESSES.flatMap(process=>{const equipment=data.equipment.filter(machine=>machine.process===process.code);const rows=equipment.map(machine=>({product:{id:machine.id,name:machine.name,customer:"",dueDate:"",notes:""},tasks:filtered.filter(task=>task.equipmentId===machine.id),href:basePath+"/machines/"+machine.id}));const independent=filtered.filter(task=>task.process===process.code&&!task.equipmentId);if(independent.length)rows.push({product:{id:process.code,name:process.name,customer:"",dueDate:"",notes:""},tasks:independent,href:basePath+"/process/"+process.code});return rows.filter(row=>row.tasks.length||(!filter&&!query&&!["assembly","trial"].includes(process.code)&&(!activeProcessFilter||activeProcessFilter===process.code)&&(!equipmentFilter||equipmentFilter===row.product.id)&&data.equipment.some(machine=>machine.id===row.product.id&&machine.active!==false)));});
  const groups=groupMode==="machine"?machineGroups:moldGroups.map(group=>({...group,href:basePath+"/products/"+group.product.id}));
  // Show stops even when this machine has no rows for the displayed molds.
  if(groupMode==="mold"&&!filter&&!query){
    for(const e of data.equipment){
      if((equipmentFilter&&equipmentFilter!==e.id)||(activeProcessFilter&&activeProcessFilter!==e.process))continue;
      if(filtered.some(t=>t.equipmentId===e.id))continue;
      if(data.maintenance?.some(m=>m.equipmentId===e.id&&Date.parse(m.start)<windowEnd&&(!m.end||Date.parse(m.end)>windowStart))){
        groups.push({product:{id:e.id,name:e.name,customer:"",dueDate:"",notes:""},tasks:[],href:""});
      }
    }
  }
  if(repairOpen) return <WireRepairForm data={data} startDate={startDate} basePath={basePath} onClose={()=>setRepairOpen(false)} onSave={async candidate=>{
    if(role!=="admin"||busy||stagedBaseline||saveUncertain) throw new Error("登録できません。画面の状態を確認してください。");
    setBusy(true);
    try {
      checkPlanStarts(data.tasks,candidate.tasks);
      const saved=database?activePlan(await mutateBusiness("plan",candidate.revision,{parts:candidate.parts,tasks:candidate.tasks})):{...candidate,revision:data.revision+1};
      setData(saved);setDirty(Boolean(saved.needsRecalculation));setError("");setRepairOpen(false);
      const first=candidate.tasks[data.tasks.length];
      movePeriod(localInput(first.plannedStart).slice(0,10));
      setNotice(`ワイヤー修理加工を${candidate.tasks.length-data.tasks.length}件登録しました。最初の加工開始は${dateTimeLabel(first.plannedStart)}です。`);
    } catch(cause){if(cause instanceof SaveOutcomeUnknownError){fail(cause);setRepairOpen(false);}throw cause;}
    finally{setBusy(false);}
  }} />;
  return <div className="app-shell planning-dashboard" onClickCapture={event=>{if(stagedBaseline&&(event.target as HTMLElement).closest("a[href]")){event.preventDefault();setError("画面移動の前に、日程の変更をまとめて保存するか取り消してください。");}}}>{busy&&<div className="saving-overlay" role="status">保存しています…</div>}{autoPlateOpen&&<AutoPlateForm data={data} startDate={startDate} onClose={()=>setAutoPlateOpen(false)} onPreview={(candidate,title)=>{checkPlanStarts(data.tasks,candidate.tasks);setDraft({data:candidate,revision:data.revision,title});setAcknowledged(false);setError("");}} />}{moldOpen&&<MoldProcessForm basePath={basePath} onAdd={id=>{setMoldOpen(false);setBatchOpen(id);}} data={data} startDate={startDate} onPreview={preview} onClose={()=>setMoldOpen(false)} />}{batchOpen&&<BatchForm initialProductId={typeof batchOpen==="string"?batchOpen:undefined} data={data} startDate={startDate} onPreview={preview} onClose={()=>setBatchOpen(false)} />}
    {overlapPair&&!selectedId&&!draft&&!stagedBaseline&&<div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="設備重複の優先確認"><h2>加工時間が重複しています</h2><p>先に加工するプレートを選んでください。もう一方は終了時刻から開始し、実績・登録済み履歴も修正します。影響する未着手予定は再計算します。</p>{error&&<div className="inline-error" role="alert">{error}</div>}{overlapPair.map(id=>{const task=data.tasks.find(item=>item.id===id)!;return <button key={id} className="button full-width" disabled={role!=="admin"||busy||saveUncertain} onClick={()=>void resolveOverlap(id,overlapPair.find(other=>other!==id)!)}>{productFor(task).name} / {data.parts.find(part=>part.id===task.partId)?.name}を優先（{data.equipment.find(machine=>machine.id===task.equipmentId)?.name}）<small>{dateTimeLabel(ganttPeriod(task).start)} ～ {dateTimeLabel(ganttPeriod(task).end)} / {STATUS[task.status]}</small></button>;})}{role!=="admin"&&<p>管理者に優先順の確認を依頼してください。</p>}</section></div>}
    <div className="workspace">
      {maintenanceId!==null && <MaintenanceDialog data={data} selected={maintenanceId} day={startDate} machine={equipmentFilter}
        close={()=>openMaintenance(null)} busy={busy} save={async({change,result})=>{
          setBusy(true);
          try {
            checkPlanStarts(data.tasks,result.changes);
            const saved=database?activePlan(await mutateBusiness("maintenance",data.revision,change)):{...result.data,revision:data.revision+1};
            setData(saved);setDirty(Boolean(saved.needsRecalculation));setError("");
            setNotice(change.action==="delete"?"メンテナンスを削除しました。":"機械メンテナンスを保存しました。"+(result.held.length?result.held.length+"件が復旧待ちです。":result.changes.length+"件の日程を変更しました。"));
            openMaintenance(null);
          }catch(cause){if(cause instanceof SaveOutcomeUnknownError){fail(cause);openMaintenance(null);}throw cause;}
          finally{setBusy(false);}
        }} />}
      <BoardHeader basePath={basePath} database={database} role={role}
        onRoleChange={nextRole => { setRole(nextRole); setTab(nextRole === "operator" ? "actual" : "plan"); }}
        title={equipmentFilter ? `${data.equipment.find(item => item.id === equipmentFilter)?.name ?? "機械"} 加工予定`
          : activeProcessFilter ? `${PROCESSES.find(item => item.code === activeProcessFilter)?.name ?? "工程"} 工程予定`
          : groupMode === "machine" ? "機械別 生産計画" : "金型別 生産計画"}>
        {role==="admin"&&<>
        <button onClick={() => database ? setBatchOpen(true) : setDialog("product")}>BOMから予定を追加</button>
        <button disabled={busy || saveUncertain || Boolean(stagedBaseline)} onClick={() => setAutoPlateOpen(true)}>プレート予定を自動登録</button>
        <button onClick={() => setMoldOpen(true)}>型組・トライを登録</button>
        <button disabled={busy || saveUncertain || Boolean(stagedBaseline)} onClick={() => setRepairOpen(true)}>ワイヤー修理加工を登録</button>
        </>}
        <button disabled={busy||saveUncertain} onClick={()=>showMaintenance("")}>機械メンテナンスを登録</button>
      </BoardHeader>
      <main className="main-content">
      <BoardSummary warningCount={warnings.length} data={data} lateCount={lateCount} onSelect={setDashboardDetail}/>
    {error && <div className="message error" role="alert">⚠ {error}{saveUncertain && <button className="button" onClick={()=>window.location.reload()}>再読み込みして保存結果を確認</button>}<button onClick={() => setError("")} aria-label="エラーを閉じる">×</button></div>}{notice && <div className="message success" role="status">✓ {notice}<button onClick={() => setNotice("")} aria-label="通知を閉じる">×</button></div>}{dirty && <div className="recalculate-banner"><span>実績・カレンダーを反映した日程を管理者が確認してください。</span><button className="button small" disabled={role !== "admin"} onClick={() => preview(data, "最新データから再計算")}>↻ 再計算</button></div>}
    {stagedBaseline&&<div className="recalculate-banner" role="status"><span>日程を編集中です（未保存）。続けてドラッグできます。画面移動の前に保存してください。</span><div className="row-actions"><button className="button small" onClick={()=>{setData(stagedBaseline);setStaged(null);setError("");setNotice("日程の変更をすべて取り消しました。");}}>変更をすべて取消</button><button className="button primary small" onClick={()=>{setDraft({drag:true,data,revision:data.revision,title:"まとめて変更した日程の確認"});setAcknowledged(false);setError("");}}>変更をまとめて確認・保存</button></div></div>}
    <section className="planning-card">
      <div className="chart-toolbar">
        <div className="view-switch" role="group" aria-label="ガントのまとめ方">
          <button aria-pressed={groupMode === "mold"} onClick={() => setGroupMode("mold")}>金型別</button>
          <button aria-pressed={groupMode === "machine"} onClick={() => setGroupMode("machine")}>機械別</button>
        </div>
        <form className="date-controls" key={startDate+"-"+viewDays+"-"+Boolean(period)} onSubmit={event=>{
      event.preventDefault();
      const fields=new FormData(event.currentTarget);
      const from=String(fields.get("from")||"");
      const to=String(fields.get("to")||"");
      if(!from&&!to){setPeriod(null);return;}
      const start=from||addDays(to,-1);
      const end=to||addDays(start,1);
      if(end<start){setError("終了日は開始日以降を選択してください。");return;}
      if(Date.parse(end)-Date.parse(start)>365*86400000){setError("一度に表示できる期間は366日までです。");return;}
      setPeriod({start,end});setError("");
    }}>
      <strong className="sr-only">表示期間</strong>
      <button type="button" className="icon-button" aria-label="前の期間" onClick={()=>movePeriod(addDays(startDate,-viewDays))}>‹</button>
      <input aria-label="表示開始日" name="from" type="date" defaultValue={startDate}/> ～ <input aria-label="表示終了日" name="to" type="date" defaultValue={addDays(startDate,viewDays-1)}/>
      <button type="submit" className="button small">表示</button>
      <button type="button" className="icon-button" aria-label="次の期間" onClick={()=>movePeriod(addDays(startDate,viewDays))}>›</button>
      <button type="button" className="today-button" onClick={event=>{event.currentTarget.form?.reset();setPeriod(null);setDefaultDay(database?new Date(Date.now()+9*3600000).toISOString().slice(0,10):initialDate);}}>{database?"今日":"デモ基準日"}</button>
    </form>
      <select aria-label="工程の絞り込み" value={activeProcessFilter} onChange={event => {
        setActiveProcessFilter(event.target.value);
        setEquipmentFilter("");
        if (!event.target.value) { setFilter(""); setQuery(""); }
      }}>
        <option value="">全工程</option>
        {PROCESSES.map(process => <option value={process.code} key={process.code}>{process.name}</option>)}
      </select>
      <button type="button" aria-expanded={showFilters} aria-controls="board-filters" onClick={() => setShowFilters(!showFilters)}>
        <BoardIcon name="search"/>{query || filter || equipmentFilter ? "絞り込み中" : "検索"}
      </button>
      <button disabled={role !== "admin"} onClick={() => preview(data, "全体の自動調整")}>
        <BoardIcon name="adjust"/>自動調整
      </button>
    </div>
    <div className="filter-toolbar" id="board-filters" hidden={!showFilters}>
      <input className="search-field" aria-label="製品・パーツを検索" placeholder="製品名・パーツ名・取引先で検索" value={query} onChange={event => setQuery(event.target.value)}/>
      <select aria-label="製品の絞り込み" value={filter} onChange={event => setFilter(event.target.value)}>
        <option value="">すべての製品</option>
        {data.products.map(product => <option key={product.id} value={product.id}>{product.name}</option>)}
      </select>
      <select aria-label="設備の絞り込み" value={equipmentFilter} onChange={event => {
        setEquipmentFilter(event.target.value); setActiveProcessFilter("");
      }}>
        <option value="">すべての設備</option>
        {data.equipment.map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
      </select>
      <button className="button" onClick={() => {setEquipmentFilter(""); setActiveProcessFilter(""); setFilter(""); setQuery("");}}>全工程を表示</button>
      <span className="row-count">{filtered.length}工程</span>
    </div>
    <PanScroll onWidthChange={setAvailableWidth}>
      <div className={groupMode === "mold" ? "gantt-inner by-mold" : "gantt-inner by-machine"}
        style={{width: `calc(var(--frozen-width) + ${timelineWidth}px)`}}>
        <TimeAxis start={windowStart} end={windowEnd} dayWidth={dayWidth}>
          <div className="frozen heading-columns">
            {groupMode === "mold" && <span>金型名</span>}
            <span>工程</span>
            {groupMode === "machine" && <span>設備 / 使用プレスNo</span>}
            <span>担当</span>
          </div>
          <div className="date-heading">
            {days.map(day => <DayHeading key={day} day={day} width={dayWidth} working={data.calendar[day]} singleDay={viewDays === 1}/>)}
          </div>
        </TimeAxis>
        {groups.map(({product, tasks, href}) => <div key={product.id} className="schedule-group">
          {groupMode === "mold" && !tasks.length && <div className="mold-cell"><strong>メンテナンス</strong></div>}
          {groupMode === "mold" && tasks.length>0 && <div className="mold-cell" title={[product.name, product.customer, product.dueDate].filter(Boolean).join(" / ")}>
            {product.id ? <>
              <Link href={href}><strong className={product.name.length > 5 ? "long-name" : undefined}>{product.name}</strong><BoardIcon name="arrow"/></Link>
              <span>納期 {product.dueDate ? shortDate(product.dueDate) : "未設定"}</span>
            </> : <strong>{product.name}</strong>}
            <small title={product.customer}>{product.customer || "取引先未登録"}</small>
            <small>{new Set(tasks.filter(task => data.parts.find(part => part.id === task.partId)?.scope !== "mold").map(task => task.partId)).size}パーツ / {tasks.length}工程</small>
          </div>}
          <div className="schedule-rows">
            <MachineRows onStop={showMaintenance} warnings={warningReasons} fullEquipment={fullEquipment}
              onFilter={(process, machine) => {setActiveProcessFilter(process); setEquipmentFilter(machine); setShowFilters(true);}}
              emptyEquipmentId={groupMode === "machine" || !tasks.length ? product.id : undefined}
              stopOnly={groupMode==="mold"&&!tasks.length}
              canReorder={dragEnabled}
              draggedId={draggedId} onDrag={setDraggedId} onMove={moveTime} onMachineMove={(id,machine,start)=>moveTime(id,start,machine)}
              tasks={tasks} data={data} days={days} dayWidth={dayWidth} timelineWidth={timelineWidth}
              windowStart={windowStart} windowEnd={windowEnd} selectedId={selectedId} conflicts={conflicts}
              basePath={basePath} onSelect={id => {setSelectedId(id); setTab(role === "operator" ? "actual" : "plan"); setError("");}}
              onList={setRowTaskIds}/>
          </div>
        </div>)}
        {!groups.length && <div className="empty-state">条件に一致する工程はありません。</div>}
      </div>
    </PanScroll>
    <footer className="chart-footer"><div className="legend">{PROCESSES.map((process) => <span key={process.code}><i style={{ background: barColors[process.code] ?? process.color }} />{process.name}</span>)}</div><span>◷ 8:50–17:40 / 実働7時間50分</span></footer></section><details className="bottom-note"><summary>ガントの操作方法</summary><p>工程名・機械名から詳細画面へ移動できます。バーをクリックすると予定・実績を編集できます。固定されていない未着手のバーは左右にドラッグして開始時刻を変更できます（30分単位）。加工順の変更は後工程にも反映します。背景を左右にドラッグすると横スクロールできます。未着手の終了超過は管理者画面で1時間ごとに自動調整・保存します。マシニング・自動研磨・ワイヤーは開始後、所要時間分を連続加工します（17:30開始・1時間なら18:30終了）。休日は会社カレンダーの設定です。</p></details></main></div>
    {pendingMove&&<div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="重なった予定の調整方法">
      <div className="panel-header"><h2>移動先に加工予定があります</h2><button className="icon-button" aria-label="移動を取消" onClick={()=>setPendingMove(null)}>×</button></div>
      <p>{data.equipment.find(item=>item.id===pendingMove.equipmentId)?.name} ・ 移動希望 {dateTimeLabel(pendingMove.start)}</p>
      <div className="inline-error" role="alert">
        <ConflictDetails data={data} day={localInput(pendingMove.start).slice(0,10)} conflicts={pendingMove.check.conflicts}/>
      </div>
      {error&&<div className="inline-error">{error}</div>}
      {pendingMove.check.next&&<button className="button primary" onClick={()=>{
        const next=fromLocalInput(pendingMove.check.next);
        if(pendingMove.destination)applyMachineMove(pendingMove.sourceId,pendingMove.destination,next);
        else applyMove(pendingMove.sourceId,next,"move");
      }}>次の空き {dateTimeLabel(fromLocalInput(pendingMove.check.next))}から開始</button>}
      <div className="modal-actions">
        <button className="button" onClick={()=>setPendingMove(null)}>移動を取消</button>
        {pendingMove.destination ?
          <button className="button" onClick={()=>applyMachineMove(pendingMove.sourceId,pendingMove.equipmentId,pendingMove.start)}>指定時刻で機械を変更して再計算</button> :
          <>
            <button className="button" disabled={!pendingMove.conflicts.every(canReorderTask)} onClick={()=>applyMove(pendingMove.sourceId,pendingMove.start,"swap",pendingMove.conflicts[0].id)}>加工順を入れ替える</button>
            <button className="button primary" onClick={()=>applyMove(pendingMove.sourceId,pendingMove.start,"shift")}>移動して後続をずらす</button>
          </>}
      </div>
      <p className="help-text">固定・作業中・完了済みの予定は維持します。保存前に変更内容をまとめて確認できます。</p>
    </section></div>}
    {dashboardDetail&&<DashboardDetails warnings={warnings} kind={dashboardDetail} data={data} basePath={basePath} onClose={()=>setDashboardDetail(null)} onSelect={id=>{setDashboardDetail(null);setSelectedId(id);setTab(role==="operator"?"actual":"plan");setError("");}} />}
    {rowTaskIds && <div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="加工予定一覧"><div className="panel-header"><h2>加工予定一覧</h2><button className="icon-button" aria-label="閉じる" onClick={()=>setRowTaskIds(null)}>×</button></div><p className="help-text">固定されていない未着手の予定は上下にドラッグして加工順を変更できます。ガントに即時反映します。変更後は一覧下部の保存ボタンから確認・保存できます。</p>{error&&<div className="inline-error">{error}</div>}<div className="machine-task-list">{[...rowTaskIds].sort((a,b)=>{const first=data.tasks.find(task=>task.id===a),second=data.tasks.find(task=>task.id===b);return first&&second?(first.status==="pending"&&second.status==="pending"?first.priority-second.priority:first.status==="pending"?1:second.status==="pending"?-1:Date.parse(first.plannedStart)-Date.parse(second.plannedStart)):0;}).map(id=>{const task=data.tasks.find(task=>task.id===id);if(!task)return null;const part=data.parts.find(part=>part.id===task.partId)!;return <button key={id} className={`button schedule-list-item ${task.status} ${listDrag===id?"dragging-bar":""} ${listDrop?.id===id?(listDrop.after?"list-drop-after":"list-drop-before"):""}`} draggable={dragEnabled&&canReorderTask(task)&&!task.actualStart&&!data.logs.some(log=>log.taskId===id)} onDragStart={event=>{event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("application/x-kanagata-list-task",id);setListDrag(id);}} onDragEnd={()=>{setListDrag(null);setListDrop(null);}} onDragOver={event=>{const source=data.tasks.find(item=>item.id===listDrag);if(!source||source.id===id||source.equipmentId!==task.equipmentId||!canReorderTask(task)||task.actualStart||data.logs.some(log=>log.taskId===id))return;event.preventDefault();const rect=event.currentTarget.getBoundingClientRect();setListDrop({id,after:event.clientY>rect.top+rect.height/2});}} onDragLeave={event=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setListDrop(null);}} onDrop={event=>{event.preventDefault();const source=event.dataTransfer.getData("application/x-kanagata-list-task");if(source===listDrag&&listDrop?.id===id)reorderFromList(source,id,listDrop.after);setListDrag(null);setListDrop(null);}} onClick={()=>{setSelectedId(id);setRowTaskIds(null);setTab(role==="operator"?"actual":"plan");setError("");}}><strong>{part.name}</strong><span>{dateTimeLabel(task.plannedStart)} ～ {dateTimeLabel(task.plannedEnd)}</span><small>{STATUS[task.status]} / {data.workers.find(worker=>worker.id===task.workerId)?.name}{task.equipmentId&&task.status!=="completed"?` / 加工順 ${task.priority}`:""}</small></button>;})}</div>{stagedBaseline&&rowTaskIds.some(id=>{const task=data.tasks.find(task=>task.id===id);return task&&scheduleFields(stagedBaseline.tasks.find(old=>old.id===id),task).length>0;})&&<div className="modal-actions"><button className="button primary" disabled={!dragEnabled} onClick={()=>{setDraft({drag:true,data,revision:data.revision,title:"予定一覧で変更した日程の確認"});setAcknowledged(false);setError("");setRowTaskIds(null);}}>保存</button></div>}</section></div>}
    {selected && <div className="panel-overlay" onClick={() => setSelectedId(null)}><aside className="detail-panel" onClick={(event) => event.stopPropagation()}><div className="panel-header"><div><div className="eyebrow">TASK DETAIL</div><h2>{PROCESSES.find((process) => process.code === selected.process)?.name}</h2></div><button className="icon-button" aria-label="工程詳細を閉じる" onClick={() => setSelectedId(null)}>×</button></div>{warningReasons.has(selected.id)&&<div className="inline-error">⚠ {warningReasons.get(selected.id)?.join(" ／ ")}</div>}<div className="task-context"><strong>{productFor(selected).name}</strong><span>{data.parts.find((part) => part.id === selected.partId)?.name}</span><span className={`status-chip ${selected.status}`}>{STATUS[selected.status]}</span></div>{data.parts.find(part=>part.id===selected.partId)?.repairItems?.map((item,index)=><div className="repair-detail" key={index}><strong>{item.kind} × {item.quantity}</strong><span>{item.moldName}{item.dueDate && ` ／ 納期 ${item.dueDate}`}</span></div>)}<div className="panel-tabs"><button className={tab === "plan" ? "active" : ""} onClick={() => setTab("plan")}>予定</button><button className={tab === "actual" ? "active" : ""} onClick={() => setTab("actual")}>実績入力</button></div><div className="panel-body">{error && <div className="inline-error" role="alert">{error}</div>}
    {tab === "plan" ? <form key={`${selected.id}-${data.revision}`} onSubmit={saveTask}><div className="plan-period"><span>現在の予定</span><strong>{dateTimeLabel(selected.plannedStart)}</strong><span>↓</span><strong>{dateTimeLabel(selected.plannedEnd)}</strong></div><fieldset disabled={role !== "admin" || selected.status !== "pending"}>{selectedMold ? <label>使用プレスNo<input name="pressNo" defaultValue={selected.pressNo ?? ""} maxLength={40} placeholder="未定の場合は空欄" /></label> : <label>加工機械<select name="equipment" defaultValue={selected.equipmentId} required>{data.equipment.filter((item) => item.process === selected.process && (item.active !== false || item.id === selected.equipmentId)).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select><small className="help-text">同じ工程の機械へ変更できます。変更先の空き時間と後工程を再計算します。</small></label>}<label>担当者<select name="worker" defaultValue={selected.workerId}>{data.workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}</select></label><div className="form-row"><label>{usesDays(selected.process) ? "所要日数（日）" : "所要時間（分）"}<input name="duration" type="number" min={usesDays(selected.process) ? 1 : 30} step={usesDays(selected.process) ? 1 : 30} defaultValue={usesDays(selected.process) ? Math.ceil(selected.duration / WORK_DAY_MINUTES) : selected.duration} required /></label></div>{!selectedMold && <UrgentPosition />}<label>開始可能日時<StartDateInput data={data} task={selected} name="earliest" defaultValue={localInput(selected.earliestStart)} required /></label><label className="checkbox"><input name="fixed" type="checkbox" defaultChecked={selected.fixed} />予定を固定する</label>{usesDays(selected.process) ? <p className="help-text">1日＝実働7時間50分。休日・休憩を除いて計算します。{selected.duration % WORK_DAY_MINUTES !== 0 && `旧予定は${selected.duration}分です。保存すると入力した日数に変更します。`}</p> : <label className="checkbox"><input name="breakRun" type="checkbox" defaultChecked={selected.breakRun} />休憩中も設備を稼働する</label>}{["machining", "grinding", "wire"].includes(selected.process) && <label className="checkbox"><input name="overnight" type="checkbox" defaultChecked={selected.overnight} />勤務時間外・休日の加工開始を許可する</label>}<button className="button primary full-width" type="submit" value="auto">↻ 変更後の日程を確認</button><button className="button full-width" type="submit" value="manual">{selectedMold ? "指定開始で手動配置" : "指定開始で手動配置（設備重複を許可）"}</button></fieldset>{(role !== "admin" || selected.status !== "pending") && <p className="help-text">このフォームでの予定編集は管理者のみです。作業中・完了済みの予定は維持します。</p>}</form> : <ActualForm key={`${selected.id}-${data.revision}`} task={selected} data={data} onSubmit={saveActual} />}</div></aside></div>}
    {dialog && (dialog !== "calendar" || role === "admin") && <div className="modal-overlay" onClick={() => setDialog(null)}><section className={`modal ${dialog === "product" ? "wide-modal" : ""}`} role="dialog" aria-modal="true" aria-label={dialog === "product" ? "製品・パーツの追加" : dialog === "calendar" ? "会社カレンダー" : "設備一覧"} onClick={(event) => event.stopPropagation()}><div className="panel-header"><div><div className="eyebrow">{dialog === "product" ? "NEW PRODUCTION" : "SETTINGS"}</div><h2>{dialog === "product" ? "製品・パーツを追加" : dialog === "calendar" ? "会社カレンダー" : "設備一覧"}</h2></div><button className="icon-button" onClick={() => setDialog(null)} aria-label="ダイアログを閉じる">×</button></div>{error && <div className="inline-error">{error}{saveUncertain && <button className="button" onClick={()=>window.location.reload()}>再読み込みして保存結果を確認</button>}</div>}
    {dialog === "product" && <form key={partProductId} onSubmit={addProduct}><label>登録先の製品<select name="productId" value={partProductId} onChange={(event) => setPartProductId(event.target.value)}><option value="">新しい製品を登録</option>{data.products.map((product) => <option key={product.id} value={product.id}>{product.name}にパーツを追加</option>)}</select></label><div className="form-row"><label>製品名 <em>必須</em><input name="name" required maxLength={120} defaultValue={partProduct?.name ?? ""} readOnly={Boolean(partProduct)} /></label><label>取引先<input name="customer" maxLength={120} defaultValue={partProduct?.customer ?? ""} readOnly={Boolean(partProduct)} /></label></div><div className="form-row"><label>パーツ名 <em>必須</em><input name="partName" required maxLength={120} /></label><label>図番<input name="drawing" maxLength={100} /></label></div><div className="form-row three"><label>数量 <em>必須</em><input name="quantity" type="number" defaultValue={1} min={1} step={1} required /></label><label>納期 <em>必須</em><input name="dueDate" type="date" defaultValue={partProduct?.dueDate ?? addDays(startDate, 7)} readOnly={Boolean(partProduct)} required /></label><label>開始可能日時<StartDateInput data={data} name="earliest" defaultValue={localInput(at(startDate, 530))} required /></label></div><label>備考<input name="notes" maxLength={500} defaultValue={partProduct?.notes ?? ""} readOnly={Boolean(partProduct)} /></label><UrgentPosition /><h3>加工工程の予定条件</h3><div className="process-form-list">{BOM_PROCESSES.map((process, index) => <div key={process.code} className="process-form-row"><strong><i style={{ background: barColors[process.code] ?? process.color }} />{process.name}</strong><label>設備<select name={`equipment-${process.code}`}>{data.equipment.filter((item) => item.process === process.code).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label><label>担当者<select name={`worker-${process.code}`}>{data.workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}</select></label><label>{usesDays(process.code)?"所要日数（日）":"所要時間（分）"}<input name={`duration-${process.code}`} type="number" min={usesDays(process.code)?1:30} step={usesDays(process.code)?1:30} defaultValue={usesDays(process.code)?1:[180,120,180][index]} required /></label><label className="checkbox night-checkbox"><input name={`overnight-${process.code}`} type="checkbox" disabled={index > 2} />夜間</label></div>)}</div><div className="modal-actions"><button className="button" type="button" onClick={() => setDialog(null)}>キャンセル</button><button className="button primary" type="submit">日程を自動計算 →</button></div></form>}
    {dialog === "calendar" && <form onSubmit={saveCalendar}><p className="help-text">チェックした日が稼働日です。未設定の日は自動計算できません。</p><h3>{month.replace("-", "年")}月</h3><div className="calendar-grid">{Array.from({ length: monthLength }, (_, index) => { const day = `${month}-${String(index + 1).padStart(2, "0")}`; return <label key={day} className="calendar-day"><input type="checkbox" name={day} defaultChecked={data.calendar[day]} disabled={role !== "admin"} /><span>{index + 1}<small>{["日", "月", "火", "水", "木", "金", "土"][new Date(`${day}T12:00:00+09:00`).getUTCDay()]}</small></span></label>; })}</div><div className="work-hours"><strong>勤務 8:50–17:40</strong><span>昼休み 12:00–12:50 / 休憩 15:00–15:10</span></div><button className="button primary full-width" type="submit" disabled={role !== "admin"}>カレンダーを反映して予定を確認</button></form>}
    {dialog === "equipment" && <><p className="help-text">画面確認用の設備です。実際の設備・担当者はDB接続後に登録します。</p><div className="equipment-list">{PROCESSES.map((process) => <div key={process.code}><strong><i style={{ background: barColors[process.code] ?? process.color }} />{process.name}</strong><span>{data.equipment.filter((item) => item.process === process.code).map((item) => item.name).join(" / ")}</span></div>)}</div><h3>担当者（デモ）</h3><div className="worker-list">{data.workers.map((worker) => <span key={worker.id}>{worker.name.replace("（デモ）", "")}</span>)}</div></>}
    </section></div>}
    {draft && <SchedulePreview
      title={draft.title} baseline={stagedBaseline ?? data} candidate={draft.data} productFor={productFor}
      canCommit={canCommit} admin={role === "admin"} busy={busy} saveUncertain={saveUncertain} error={error}
      acknowledged={acknowledged} onAcknowledge={setAcknowledged} onClose={() => setDraft(null)} onCommit={commit}
    />}
  </div>;
}
function ActualForm({ task, data, onSubmit }: { task: Task; data: PlanData; onSubmit: (event: React.FormEvent<HTMLFormElement>) => void }) {
  const logs = data.logs.filter((log) => log.taskId === task.id); const [logId, setLogId] = useState(""); const log = logs.find((item) => item.id === logId);
  const [start, setStart] = useState(localInput(task.actualStart ?? task.plannedStart)); const [end, setEnd] = useState(localInput(task.actualEnd ?? task.plannedEnd));
  let calculated = "—"; try { calculated = minutesLabel(calculateWorkMinutes(fromLocalInput(start), fromLocalInput(end), log?.breaks ?? BREAKS)); } catch { /* 入力途中は未計算。保存時に入力を検証する。 */ }
  function chooseLog(value: string) { setLogId(value); const selected = logs.find((item) => item.id === value); setStart(localInput(selected?.start ?? task.plannedStart)); setEnd(localInput(selected?.end ?? task.plannedEnd)); }
  return <form key={logId} onSubmit={onSubmit}><input type="hidden" name="logId" value={logId} />{logs.length > 0 && <label>新規追加 / 修正<select value={logId} onChange={(event) => chooseLog(event.target.value)}><option value="">新しい作業実績を追加</option>{logs.map((item) => <option key={item.id} value={item.id}>{dateTimeLabel(item.start)} の実績を修正</option>)}</select></label>}<label>実際の作業者<select name="worker" defaultValue={log?.workerId ?? task.workerId}>{data.workers.map((worker) => <option key={worker.id} value={worker.id}>{worker.name}</option>)}</select></label><input type="hidden" name="status" value="completed" /><p className="help-text">完了した作業の開始・終了時刻を入力してください。保存すると完了になり、ガントに実績の時間帯を表示します。</p><label>実際の開始時刻<input type="datetime-local" name="start" value={start} onInput={(event) => setStart(event.currentTarget.value)} onChange={(event) => setStart(event.target.value)} required /></label><label>実際の終了時刻<input type="datetime-local" name="end" value={end} onInput={(event) => setEnd(event.currentTarget.value)} onChange={(event) => setEnd(event.target.value)} required /></label><div className="calculated-time"><span>休憩を除いた作業時間</span><strong>{calculated}</strong><small>無人稼働時間は自動加算しません。</small></div><label>作業時間の修正（分・任意）<input name="override" type="number" min={0} step={1} defaultValue={log?.overrideMinutes ?? ""} placeholder="空欄なら自動計算値" /></label><label>修正理由（任意）<input name="reason" defaultValue={log?.reason ?? ""} maxLength={500} /></label><label className="checkbox"><input type="checkbox" name="acceptOverlap" />実績の重複を確認して保存する</label><button className="button primary full-width" type="submit">✓ {log ? "実績を修正して再計算" : "実績を記録して再計算"}</button>{logs.length > 0 && <div className="log-history"><h3>登録済み実績</h3>{logs.map((item) => <div key={item.id}><strong>{dateTimeLabel(item.start)} 〜 {timeLabel(item.end)}</strong><span>{minutesLabel(item.overrideMinutes ?? item.calculatedMinutes)} / {data.workers.find((worker) => worker.id === item.workerId)?.name}</span><small>更新者: {item.editedBy}</small></div>)}</div>}</form>;
}
