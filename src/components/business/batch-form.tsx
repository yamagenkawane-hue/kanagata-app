"use client";
import {estimateMinutes,DEFAULT_ESTIMATES} from "@/domain/estimates";
import StartDateInput from "@/components/business/start-date-input";
import { enteredDuration, usesDays } from "@/domain/duration";
import { useState } from "react";
import BomStageForm from "./bom-stage-form";
import UrgentPosition from "./urgent-position";
import { bomProcessCatalog, at, fromLocalInput, localInput, movePriority, type PlanData, type Task } from "@/domain/planning";
import { remainingQuantity } from "@/domain/business";
import { placeInMachineGap } from "@/domain/available-starts";
export default function BatchForm({initialProductId,data,startDate,onPreview,onClose}:{initialProductId?:string;data:PlanData;startDate:string;onPreview:(data:PlanData,title:string)=>void;onClose:()=>void}){
 const [quantity,setQuantity]=useState(1); const [legacy,setLegacy]=useState(false);
 const [productId,setProductId]=useState(initialProductId??data.products[0]?.id??"");const [bomId,setBomId]=useState("");const [error,setError]=useState("");
 const BOM_PROCESSES=bomProcessCatalog(data);const item=data.bom?.find(x=>x.id===bomId);const remaining=remainingQuantity(data,bomId);
 function defaultMinutes(code:string){try{return item?.kind==="plate"?estimateMinutes(item,code,quantity,data.estimates??DEFAULT_ESTIMATES):60;}catch{return 60;}}
 function submit(event:React.FormEvent<HTMLFormElement>){event.preventDefault();try{
  if(item&&!item.processes.length)throw new Error("社内加工なしの項目はガントに登録できません");
  if(!item||item.archived)throw new Error("BOM項目を選択してください");const form=new FormData(event.currentTarget);const quantity=Number(form.get("quantity"));
  if(!Number.isInteger(quantity)||quantity<1||quantity>remaining)throw new Error("未登録数量の範囲で入力してください");
  const partId=crypto.randomUUID();let tasks=[...data.tasks];const earliestStart=fromLocalInput(String(form.get("earliest")));
  for(const {code} of BOM_PROCESSES.filter(p=>item.processes.includes(p.code))){
   const equipmentId=String(form.get(`equipment-${code}`));
   const task:Task={id:crypto.randomUUID(),partId,process:code,equipmentId,workerId:String(form.get(`worker-${code}`)),duration:enteredDuration(code,Number(form.get(`duration-${code}`))),earliestStart,priority:tasks.filter(x=>x.equipmentId===equipmentId&&x.status==="pending").length+1,status:"pending",overnight:form.get(`night-${code}`)==="on",breakRun:form.get(`break-${code}`)==="on",fixed:false,plannedStart:"",plannedEnd:"",segments:[]};
   tasks=form.get("urgent")==="on"
    ? movePriority([...tasks,task],task.id,Number(form.get("urgentRank")))
    : placeInMachineGap({...data,tasks},task).tasks;
  }
  onPreview({...data,parts:[...data.parts,{id:partId,productId,bomId:item.id,name:item.name,quantity,drawingNumber:"",processes:item.processes.filter(code=>BOM_PROCESSES.some(p=>p.code===code))}],tasks},"BOMから製作ロットを追加");onClose();
 }catch(cause){setError(cause instanceof Error?cause.message:"入力を確認してください");}}
 if(!legacy)return <BomStageForm initialProductId={initialProductId} data={data} startDate={startDate} onPreview={onPreview} onClose={onClose} onLegacy={()=>setLegacy(true)}/>;
 return <div className="modal-overlay"><section className="modal wide-modal" role="dialog" aria-modal="true" aria-label="BOMから予定を登録"><div className="panel-header"><h2>BOMから予定を登録</h2><button className="icon-button" onClick={onClose} aria-label="閉じる">×</button></div>{error&&<div className="inline-error" role="alert">{error}</div>}<form onSubmit={submit}><label>金型<select value={productId} onChange={e=>{setProductId(e.target.value);setBomId("");}} required><option value="">選択してください</option>{data.products.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label><label>BOM項目<select value={bomId} onChange={e=>{setBomId(e.target.value);setQuantity(1);}} required><option value="">選択してください</option>{data.bom?.filter(x=>x.productId===productId&&!x.archived).map(x=><option key={x.id} value={x.id} disabled={remainingQuantity(data,x.id)<=0||!x.processes.length}>{x.name}{!x.processes.length?"（社内加工なし）":` / 未登録 ${remainingQuantity(data,x.id)}個`}</option>)}</select></label>{item&&<>{item.kind==="plate"&&<p className="help-text">{item.widthMm&&item.lengthMm?`${item.widthMm}×${item.lengthMm}mm・概算を所要時間に初期入力します。必要に応じて修正してください。`:"サイズ未登録です。概算を使用する場合はBOMに幅・長さを登録してください。手動で時間を指定することもできます。"}</p>}<p className="help-text">必要 {item.quantity}個 / 登録済み {item.quantity-remaining}個 / 未登録 {remaining}個</p><label>今回の製作数量<input name="quantity" type="number" min={1} max={remaining} value={quantity} onChange={event=>setQuantity(Number(event.target.value))} required /></label><label>開始可能日時<StartDateInput key={`${bomId}-${quantity}`} data={data} name="earliest" defaultValue={localInput(at(startDate,530))} required /></label><UrgentPosition />{BOM_PROCESSES.filter(x=>item.processes.includes(x.code)).map(x=><fieldset key={x.code}><legend>{x.name}</legend><div className="form-row"><label>設備<select name={`equipment-${x.code}`} required>{data.equipment.filter(e=>e.active!==false&&e.process===x.code).map(e=><option key={e.id} value={e.id}>{e.name}</option>)}</select></label><label>担当者<select name={`worker-${x.code}`} required>{data.workers.filter(w=>w.active!==false).map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label><label>{usesDays(x.code)?"所要日数（日）":"所要時間（分）"}<input name={`duration-${x.code}`} type="number" min={usesDays(x.code)?1:30} step={usesDays(x.code)?1:30} key={`${bomId}-${quantity}-${x.code}`} defaultValue={usesDays(x.code)?1:defaultMinutes(x.code)} required /></label></div>{usesDays(x.code)?<p className="help-text">1日＝実働7時間50分。休日・休憩を除いて計算します。</p>:<label className="checkbox"><input name={`break-${x.code}`} type="checkbox" />休憩中も稼働</label>}{["machining","grinding","wire"].includes(x.code)&&<label className="checkbox"><input name={`night-${x.code}`} type="checkbox" />勤務時間外・休日の加工開始を許可</label>}</fieldset>)}</>}<div className="modal-actions"><button type="button" className="button" onClick={onClose}>取消</button><button className="button primary" disabled={!item||remaining<=0}>日程を計算して確認</button></div></form></section></div>;
}
