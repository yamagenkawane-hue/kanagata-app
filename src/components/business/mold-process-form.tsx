"use client";
import {useStartMinimum} from "./use-start-minimum";
import StartDateInput from "@/components/business/start-date-input";
import { useState } from "react";
import { enteredDuration } from "@/domain/duration";
import Link from "next/link";
import { moldReadiness } from "@/domain/mold-readiness";
import { at, dateTimeLabel, fromLocalInput, localInput, nextMoldStart, type PlanData, type ProcessCode, type Task } from "@/domain/planning";

export default function MoldProcessForm({ basePath, onAdd, data, startDate, onPreview, onClose }: { basePath:string; onAdd:(id:string)=>void; data: PlanData; startDate: string; onPreview: (data: PlanData, title: string) => void; onClose: () => void }) {
  const [productId, setProductId] = useState(data.products.find(p=>!p.archived)?.id ?? "");
  const [process, setProcess] = useState<ProcessCode>("assembly");
  const [error, setError] = useState("");
  const exists = data.parts.some(part => part.productId === productId && part.scope === "mold" && !part.archived && part.processes?.includes(process));
  const state=moldReadiness(data,productId);
  const isAssembly=process==="assembly";
  const gaps=isAssembly ? [...state.supply,...state.missing] : state.assembly ? [] : ["先に型組の予定を登録してください。"];
  const current=useStartMinimum();
  const floor=Math.max(Date.parse(fromLocalInput(current)),isAssembly ? state.assemblyFloor : state.trialFloor);
  let minimum="", initial="";
  if(productId && !exists && !gaps.length) {
    try {
      if(floor) minimum=nextMoldStart(floor,data.calendar);
      initial=nextMoldStart(Math.max(floor, Date.parse(at(startDate,540))),data.calendar);
    } catch(cause) { gaps.push(cause instanceof Error?cause.message:"会社カレンダーを確認してください。"); }
  }
  const blocked=!!gaps.length || exists || !productId;
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      if (blocked || !data.products.some(product => product.id === productId) || exists) throw new Error("金型を選択してください。登録済みの単体工程はガントから編集できます。");
      const form = new FormData(event.currentTarget);
      const equipmentId = "", workerId = String(form.get("worker"));
      if (!data.workers.some(item => item.id === workerId && item.active !== false)) throw new Error("担当者を選択してください。");
      const partId = crypto.randomUUID(), name = process === "assembly" ? "型組" : "トライ";
      const task: Task = { id: crypto.randomUUID(), partId, process, equipmentId, workerId, pressNo: String(form.get("pressNo") ?? "").trim(), duration: enteredDuration(process, Number(form.get("days"))), earliestStart: fromLocalInput(String(form.get("earliest"))), priority: 1, status: "pending", breakRun: false, overnight: false, fixed: false, plannedStart: "", plannedEnd: "", segments: [] };
      if(Date.parse(task.earliestStart)<floor) throw new Error("開始可能日時を確認してください。");
      onPreview({ ...data, parts: [...data.parts, { id: partId, productId, scope: "mold", name, quantity: 1, drawingNumber: "", processes: [process] }], tasks: [...data.tasks, task] }, `${name}を金型単位で登録`);
      onClose();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "入力を確認してください。"); }
  }
  return <div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="金型単体工程を登録">
    <div className="panel-header"><h2>型組・トライを登録</h2><button className="icon-button" onClick={onClose} aria-label="閉じる">×</button></div>
    {error && <div className="inline-error" role="alert">{error}</div>}
    <form onSubmit={submit}>
      <label>金型<select value={productId} onChange={event=>{setProductId(event.target.value);setError("");}} required>
        <option value="">選択してください</option>{data.products.filter(p=>!p.archived).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <label>工程<select value={process} onChange={event=>{setProcess(event.target.value as ProcessCode);setError("");}}>
        <option value="assembly">型組</option><option value="trial">トライ</option>
      </select></label>
      {productId && <section role="status" className={"mold-check"+(gaps.length?" blocked":"")}>
        {isAssembly ? <>
          <strong>加工予定 {state.registered}/{state.total}工程　入荷予定確定・入荷済み {state.received}/{state.external}件</strong>
          {state.lastEnd && <div>最終加工終了　{dateTimeLabel(state.lastEnd)}</div>}
          {state.arrival && <div>最終入荷予定　{localInput(state.arrival).slice(0,10)}</div>}
        </> : state.assembly && <strong>型組の予定終了　{dateTimeLabel(state.assembly.plannedEnd)}</strong>}
        {exists && <div>登録済みです。ガントから編集できます。</div>}
        {minimum && <div>最短開始　{dateTimeLabel(minimum)}</div>}
        {gaps.length>0 && <><ul>{gaps.map((message,index)=><li key={index}>{message}</li>)}</ul>
          {isAssembly && state.missing.length>0 && <button className="button" type="button" onClick={()=>onAdd(productId)}>加工予定を追加</button>}
          {isAssembly && <Link className="button" href={basePath+"/bom?product="+productId}>BOM設定を開く</Link>}
          {!isAssembly && !state.assembly && <button className="button" type="button" onClick={()=>setProcess("assembly")}>型組の登録へ</button>}
        </>}
      </section>}
      <label>使用プレスNo<input name="pressNo" maxLength={40} placeholder="未定の場合は空欄" /></label>
      <label>担当者<select name="worker" required>{data.workers.filter(item=>item.active!==false).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>所要日数（日）<input name="days" type="number" min={1} step={1} defaultValue={1} required /></label>
      <label>開始可能日時<StartDateInput key={productId+process+initial} name="earliest" disabled={blocked} min={minimum?localInput(minimum):undefined} defaultValue={initial?localInput(initial):""} required /></label>
      <p className="help-text">1日＝実働7時間50分。型組は加工終了後かつ入荷予定日以降に、トライは型組の予定終了日の翌稼働日から開始できます。</p>
      <div className="modal-actions"><button className="button" type="button" onClick={onClose}>取消</button><button className="button primary" disabled={blocked}>日程を計算して確認</button></div>
    </form>
  </section></div>;
}
