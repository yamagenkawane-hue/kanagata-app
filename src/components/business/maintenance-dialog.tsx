"use client";

import { useState } from "react";
import { at, dateKey, dateTimeLabel, fromLocalInput, localInput, maintenanceKinds, type Maintenance, type PlanData } from "@/domain/planning";
import { useStartMinimum } from "./use-start-minimum";
import { checkStopStart, previewMaintenance, type MaintenanceChange } from "@/domain/maintenance";
import styles from "./maintenance.module.css";

type Review={change:MaintenanceChange;result:ReturnType<typeof previewMaintenance>};
type Props={
  data:PlanData; day:string; machine:string; selected:string; busy:boolean;
  close:()=>void; save:(review:Review)=>Promise<void>;
};
const stamp=(iso:string)=>localInput(iso).replace("T"," ");

export function MaintenanceDialog({data,day,machine,selected,busy,close,save}:Props) {
  const machines=data.equipment.filter(e=>e.active!==false&&!["assembly","trial"].includes(e.process));
  const workers=data.workers.filter(w=>w.active!==false);
  const entries=[...data.maintenance??[]].sort((a,b)=>Number(!!a.end)-Number(!!b.end)||Date.parse(b.start)-Date.parse(a.start));
  const minimum=useStartMinimum(60_000);
  const defaultStart=Math.max(Date.parse(at(day,540)),Date.parse(fromLocalInput(minimum)));
  const fresh:Maintenance={id:"",kind:"定期点検",equipmentId:machines.find(m=>m.id===machine)?.id??machines[0]?.id??"",
    workerId:"",start:new Date(defaultStart).toISOString(),end:new Date(defaultStart+3600000).toISOString(),notes:""};
  const [entry,setEntry]=useState(entries.find(m=>m.id===selected)??fresh);
  const [open,setOpen]=useState(!entry.end);
  const [error,setError]=useState("");
  const [review,setReview]=useState<Review|null>(null);
  const machineName=(id:string)=>data.equipment.find(e=>e.id===id)?.name;
  function choose(m:Maintenance) {
    setEntry(m);setOpen(!m.end);setError("");
  }
  function preview(change:MaintenanceChange) {
    try{setError("");setReview({change,result:previewMaintenance(data,change,Date.now())});}
    catch(e){setError(e instanceof Error?e.message:"入力を確認してください。");}
  }
  const removing=review?.change.action==="delete";
  const subject=review?.change.action==="delete"?entry:review?.change;
  const items=review && [...review.result.changes,...review.result.held];
  return <div className="modal-overlay">
    <section className={"modal "+styles.dialog} role="dialog" aria-label="機械メンテナンス" aria-modal="true">
      <div className="panel-header"><h2>{review?removing?"メンテナンスの削除":"加工予定への影響を確認":"機械メンテナンス"}</h2>
        <button className="icon-button" aria-label="閉じる" disabled={busy} onClick={close}>×</button></div>
      {error&&<div role="alert" className="inline-error">{error}</div>}
      {review&&subject&&items ? <>
        <div className={styles.info}><strong>{machineName(subject.equipmentId)}　{subject.kind}</strong><br/>
          {stamp(subject.start)} ～ {subject.end?stamp(subject.end):"復旧日時未定"}</div>
        <p>{removing?"停止枠を削除します。変更済みの加工予定はそのまま残ります。":
          !subject.end?"復旧日時を入力するまで、この時間以降の新規加工は登録できません。既存の"+items.length+"件は元の日時で保留します。":
          items.length?items.length+"件の予定を繰り下げます。変更のある工程だけを表示しています。":"時刻が変わる加工予定はありません。"}</p>
        {!!items.length&&<div className={styles.list}><table><thead><tr><th>金型・部品 / 工程</th><th>変更前</th><th>変更後</th></tr></thead>
          <tbody>{items.map(t=>{
            const part=data.parts.find(p=>p.id===t.partId);
            const product=data.products.find(p=>p.id===part?.productId);
            const before=data.tasks.find(p=>p.id===t.id)!;
            return <tr key={t.id}><td>{product?.name} {part?.name}<br/>{machineName(t.equipmentId)??(t.process==="trial"?"トライ":"型組")}</td>
              <td>{dateTimeLabel(before.plannedStart)}<br/>～ {dateTimeLabel(before.plannedEnd)}</td>
              <td>{subject.end?<>{dateTimeLabel(t.plannedStart)}<br/>～ {dateTimeLabel(t.plannedEnd)}
                {product?.dueDate&&dateKey(t.plannedEnd)>product.dueDate&&<strong className={styles.warning}>納期超過</strong>}</>:"復旧待ち"}</td></tr>;
          })}</tbody></table></div>}
        <div className="modal-actions"><button className="button" disabled={busy} onClick={()=>{setReview(null);setError("");}}>戻る</button>
          <button className="button primary" disabled={busy} onClick={async()=>{
            try{checkStopStart(data,review.change,Date.now());await save(review);}catch(e){setError(e instanceof Error?e.message:"保存に失敗しました。");}
          }}>{removing?"削除を確定":review.result.changes.length?"日程を調整して保存":"確認して保存"}</button></div>
      </>:null}
      <div hidden={!!review}>
        {entries.length>0&&<div className={styles.tabs}>
          <label>登録済みの停止予定<select value={entry.id} onChange={e=>choose(entries.find(m=>m.id===e.target.value)??fresh)}>
            <option value="">新規登録</option>
            {entries.map(m=><option key={m.id} value={m.id}>{machineName(m.equipmentId)} ・ {m.kind}　{stamp(m.start)} ～ {m.end?stamp(m.end):"復旧日時未定"}</option>)}
          </select></label>
        </div>}
        <form key={entry.id} onSubmit={event=>{
          event.preventDefault();
          const values=new FormData(event.currentTarget);
          const get=(key:string)=>String(values.get(key)??"");
          preview({action:entry.id?"update":"create",id:entry.id||crypto.randomUUID(),kind:get("kind") as Maintenance["kind"],
            equipmentId:get("machine"),workerId:get("worker"),start:fromLocalInput(get("start")),
            end:open?null:fromLocalInput(get("end")),notes:get("notes").trim()});
        }} hidden={!!review}>
          <div className={styles.grid}>
            <label>機械<select name="machine" required defaultValue={entry.equipmentId}>{machines.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
            <label>種別<select name="kind" defaultValue={entry.kind}>{maintenanceKinds.map(k=><option key={k}>{k}</option>)}</select></label>
            <label>開始日時<input name="start" type="datetime-local" min={entry.id?undefined:minimum} required defaultValue={localInput(entry.start)}/></label>
            <label>終了予定日時<input name="end" type="datetime-local" disabled={open} required={!open} defaultValue={entry.end?localInput(entry.end):""}/></label>
            <label>担当者<select name="worker" required defaultValue={entry.workerId}><option value="">担当者を選択</option>{workers.map(w=><option value={w.id} key={w.id}>{w.name}</option>)}</select></label>
            <label className={styles.check}><input type="checkbox" checked={open} onChange={e=>setOpen(e.target.checked)}/>終了日時未定</label>
          </div>
          {open&&<p className={styles.info}>復旧後は「終了日時未定」を外し、実際の復旧日時を入力してください。</p>}
          <label>備考<textarea name="notes" rows={2} maxLength={500} defaultValue={entry.notes}/></label>
          <div className="modal-actions">
            {entry.id&&<button type="button" className="button" onClick={()=>preview({action:"delete",id:entry.id})}>削除</button>}
            <button type="submit" className="button primary">影響を確認</button>
          </div>
        </form>
      </div>
    </section>
  </div>;
}
