"use client";
import {ganttPeriod} from "@/domain/gantt-period";
import styles from "../business/maintenance.module.css";
import { heldByStop } from "@/domain/planning";
import {chartMinute,chartTime} from "@/domain/chart-time";
import Link from "next/link";
import { useState, type DragEvent } from "react";
import { canMoveTask } from "@/domain/reorder-tasks";
import { ganttRows } from "@/domain/gantt-rows";
import { BREAKS, processCatalog, dateTimeLabel, type PlanData, type Task } from "@/domain/planning";

import {repairMoldNames} from "@/domain/wire-repairs";
import { BoardIcon } from "./board-header";
import { PLATE_NAMES } from "@/domain/plates";
import { barColors } from "./process-colors";

export default function MachineRows({onStop,stopOnly,warnings,fullEquipment,tasks,data,days,dayWidth,timelineWidth,windowStart,windowEnd,selectedId,conflicts,basePath,onFilter,onSelect,onList,canReorder,draggedId,onDrag,onMove,emptyEquipmentId,onMachineMove}:{stopOnly?:boolean;onStop:(id:string)=>void;warnings:Map<string,string[]>;fullEquipment:Set<string>;tasks:Task[];data:PlanData;days:string[];dayWidth:number;timelineWidth:number;windowStart:number;windowEnd:number;selectedId:string|null;conflicts:Set<string>;basePath:string;onFilter:(process:string,machine:string)=>void;onSelect:(id:string)=>void;onList:(ids:string[])=>void;canReorder:boolean;draggedId:string|null;onDrag:(id:string|null)=>void;onMove:(sourceId:string,start:string)=>void;emptyEquipmentId?:string;onMachineMove:(id:string,equipmentId:string,start:string)=>void}){
 const [dropTarget,setDropTarget]=useState<{row:string;left:number}|null>(null);
 const PROCESSES=processCatalog(data);const multipleMolds=new Set(tasks.map(task=>data.parts.find(part=>part.id===task.partId)?.productId)).size>1;
 function dropHandlers(equipmentId:string,process:string,rowId:string,taskId?:string){
  function allowed(){const source=data.tasks.find(task=>task.id===draggedId);return canReorder&&source&&canMoveTask(source)&&(source.equipmentId?Boolean(equipmentId)&&source.process===process&&data.equipment.some(machine=>machine.id===equipmentId&&machine.active!==false):source.id===taskId);}
  return {onDragOver:(event:DragEvent<HTMLDivElement>)=>{if(!allowed())return;event.preventDefault();event.dataTransfer.dropEffect="move";setDropTarget({row:rowId,left:event.clientX-event.currentTarget.getBoundingClientRect().left});},onDragLeave:(event:DragEvent<HTMLDivElement>)=>{if(!event.currentTarget.contains(event.relatedTarget as Node|null))setDropTarget(null);},onDrop:(event:DragEvent<HTMLDivElement>)=>{event.preventDefault();const id=event.dataTransfer.getData("application/x-kanagata-task"),source=data.tasks.find(task=>task.id===id);if(id===draggedId&&source&&allowed()){const pointer=chartTime((event.clientX-event.currentTarget.getBoundingClientRect().left)/dayWidth*900,windowStart);const offset=Number(event.dataTransfer.getData("application/x-kanagata-offset"));const original=Date.parse(source.plannedStart);const desired=original+Math.round((pointer-offset-original)/1_800_000)*1_800_000;const start=new Date(desired).toISOString();if(source.equipmentId&&source.equipmentId!==equipmentId)onMachineMove(id,equipmentId,start);else onMove(id,start);}onDrag(null);setDropTarget(null);}};
 }
 function stops(id:string){
   return data.maintenance?.filter(m=>m.equipmentId===id).map(m=>{
     const start=Math.max(windowStart,Date.parse(m.start));
     const end=m.end?Math.min(windowEnd,Date.parse(m.end)):windowEnd;
     const left=chartMinute(start,windowStart)/900*dayWidth;
     const width=chartMinute(end,windowStart)/900*dayWidth-left;
     if(width<=0)return null;
     const description="メンテナンス ・ "+m.kind+" "+dateTimeLabel(m.start)+" ～ "+(m.end?dateTimeLabel(m.end):"復旧日時未定");
     return <button type="button" key={m.id} className={styles.stop} style={{left,width,padding:0}} aria-label={description}
       title={description+" "+m.notes} onClick={()=>onStop(m.id)}>{m.kind}{!m.end&&" ・ 復旧待ち"}</button>;
   });
 }
 if(!tasks.length){const machine=data.equipment.find(item=>item.id===emptyEquipmentId);return <div className="gantt-row"><div className="frozen task-columns">{!stopOnly&&<span>{PROCESSES.find(process=>process.code===machine?.process)?.name}</span>}<span>{machine?.name}</span>{machine && fullEquipment.has(machine.id) ? <span className="capacity-warning">⚠ 空きなし</span> : <span>{data.maintenance?.some(m=>m.equipmentId===machine?.id&&Date.parse(m.start)<windowEnd&&(!m.end||Date.parse(m.end)>windowStart))?"停止枠あり":"空き"}</span>}</div><div className="timeline-row" style={{width:timelineWidth}} {...dropHandlers(machine?.id??"",machine?.process??"",machine?.id??"")}>{draggedId&&dropTarget?.row===machine?.id&&<div className="drag-time-marker" style={{left:dropTarget?.left}}/>}<div className="day-backgrounds">{days.map(day=><div key={day} className={`day-background ${!data.calendar[day]?"off-day":""}`} style={{width:dayWidth,backgroundSize:`${dayWidth/30}px 100%`}}><div className="off-hours before" style={{width:`${110/900*100}%`}}/><div className="off-hours after" style={{left:`${640/900*100}%`,width:`${260/900*100}%`}}/>{BREAKS.map(([from,to])=><div key={from} className="break-time" style={{left:`${(from-420)/900*100}%`,width:`${(to-from)/900*100}%`}}/>)}</div>)}</div>{stops(machine?.id??"")}</div></div>;}
 return ganttRows(tasks,PROCESSES).map(row=>{
  const first=row.tasks[0],process=PROCESSES.find(item=>item.code===first.process)!;
  const workers=[...new Set(row.tasks.map(task=>data.workers.find(worker=>worker.id===task.workerId)?.name.replace("（デモ）","")??"未設定"))];
  
  const machine = data.equipment.find(item => item.id === first.equipmentId);
  const machineLink = first.equipmentId
    ? <Link href={`${basePath}/machines/${first.equipmentId}`} title={machine?.name} onNavigate={() => onFilter("", first.equipmentId)}>{machine?.name}</Link>
    : first.pressNo ? "プレス " + first.pressNo : "未定";
  const full = fullEquipment.has(first.equipmentId);
  const byMold = emptyEquipmentId === undefined;
  return <div key={row.key} className={`gantt-row ${row.tasks.some(task => task.id === selectedId) ? "row-selected" : ""}`}>
    <div className="frozen task-columns">
      <span className="process-name">
        <span className="gantt-task-name">
          <Link href={`${basePath}/process/${process.code}`} title={process.name} onNavigate={() => onFilter(process.code, "")}>
            <strong>{process.name}</strong>
          </Link>
          {byMold && <small>{machineLink}</small>}
        </span>
        {full && <small className="capacity-warning" title="表示期間の通常勤務に連続1時間の加工枠がありません">空きなし</small>}
        <button className="task-edit-button" onClick={() => onList(row.tasks.map(task => task.id))}
          aria-label={`${process.name}の加工予定を選択`} title={`予定一覧（${row.tasks.length}件）`}>
          <BoardIcon name="list"/><span>{row.tasks.length}</span>
        </button>
      </span>
      {!byMold && <span>{machineLink}</span>}
      <span title={workers.join(" / ")}>{workers.length === 1 ? workers[0] : "複数"}</span>
    </div>
    <div className="timeline-row" style={{width:timelineWidth}} {...dropHandlers(first.equipmentId,first.process,row.key,first.id)}>{draggedId&&dropTarget?.row===row.key&&<div className="drag-time-marker" style={{left:dropTarget.left}}/>}<div className="day-backgrounds">{days.map(day=><div key={day} className={`day-background ${!data.calendar[day]?"off-day":""}`} style={{width:dayWidth,backgroundSize:`${dayWidth/30}px 100%`}}><div className="off-hours before" style={{width:`${110/900*100}%`}}/><div className="off-hours after" style={{left:`${640/900*100}%`,width:`${260/900*100}%`}}/>{BREAKS.map(([from,to])=><div key={from} className="break-time" style={{left:`${(from-420)/900*100}%`,width:`${(to-from)/900*100}%`}}/>)}</div>)}</div>{stops(first.equipmentId)}{row.tasks.map(task=>{
    const part=data.parts.find(item=>item.id===task.partId)!;
    const detailName=part.scope==="repair"?`${part.name} / ${repairMoldNames(part)}`:multipleMolds?`${data.products.find(product=>product.id===part.productId)?.name} / ${part.name}`:part.name;
    const label = part.scope === "repair" ? part.name.replace(/^修理｜/, "")
      : PLATE_NAMES.some(name => name === part.name) ? part.name.match(/^[A-Z]+\d*/)?.[0] ?? part.name : part.name;
    const held=heldByStop(data,task);
    const flags = [held && "復旧待ち",warnings.get(task.id)?.join(" ／ "),task.fixed && "固定", task.overnight && "夜間", conflicts.has(task.id) && "設備重複"].filter(Boolean).join("・");
    const period=ganttPeriod(task);
    const start=Math.max(windowStart,Date.parse(period.start)),end=Math.min(windowEnd,Date.parse(period.end));
    if(end<=start)return null;
    const left=chartMinute(start,windowStart)/900*dayWidth,width=(chartMinute(end,windowStart)-chartMinute(start,windowStart))/900*dayWidth;
    if(width<=0)return null;
    return <button key={task.id} className={`task-bar ${task.status} ${conflicts.has(task.id)?"conflict-bar":""} ${task.fixed?"fixed-bar":""} ${canReorder&&canMoveTask(task)?"reorderable-bar":""} ${draggedId===task.id?"dragging-bar":""} `} draggable={canReorder&&canMoveTask(task)} onDragStart={event=>{if(!canReorder||!canMoveTask(task)){event.preventDefault();return;}event.dataTransfer.effectAllowed="move";event.dataTransfer.setData("application/x-kanagata-task",task.id);event.dataTransfer.setData("application/x-kanagata-offset",String(chartTime((event.clientX-event.currentTarget.getBoundingClientRect().left+left)/dayWidth*900,windowStart)-Date.parse(task.plannedStart)));onDrag(task.id);}} onDragEnd={()=>{onDrag(null);setDropTarget(null);}} title={`${detailName} / ${process.name} / ${task.status==="completed"?"完了":task.status==="running"?"作業中":"未着手"}${flags ? ` / ${flags}` : ""}\n${period.actual?"実績":"予定"} ${dateTimeLabel(period.start)} ～ ${dateTimeLabel(period.end)}\n担当：${data.workers.find(item=>item.id===task.workerId)?.name??"未設定"}${task.equipmentId?` / 加工順：${task.priority}`:""}`} aria-label={`${detailName}の${process.name}を編集 ${dateTimeLabel(period.start)}から${dateTimeLabel(period.end)} ${flags}`} style={{left,width,...(held?{zIndex:3,opacity:0.8,border:"2px dashed #334155"}:{}),backgroundColor:barColors[process.code] ?? process.tint,color:process.code === "machining" || !barColors[process.code] ? "#101b30" : "#fff"}} onClick={()=>onSelect(task.id)}><span>{held?"保留 ":warnings.has(task.id)&&"⚠ "}{label}</span></button>;
  })}</div></div>;
 });
}
