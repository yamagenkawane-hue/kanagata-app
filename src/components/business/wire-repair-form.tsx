"use client";
import Link from "next/link";
import {useRef, useState, type FormEvent} from "react";
import {fromLocalInput, type PlanData} from "@/domain/planning";
import {addWireRepairs, repairKinds, type RepairItem, type RepairJob} from "@/domain/wire-repairs";
import StartDateInput from "./start-date-input";
import "./wire-repair-form.css";

function DurationField({name}:{name:string}) {
  const [choice,setChoice]=useState("60");
  return <label>加工時間（合計）<span><select aria-label="概算加工時間" name={choice==="custom"?undefined:name} value={choice} onChange={e=>setChoice(e.target.value)}>
    {Array.from({length:48},(_,index)=>(index+1)*30).map(minutes=><option key={minutes} value={minutes}>{minutes>=60?Math.floor(minutes/60)+"時間":""}{minutes%60?"30分":""}</option>)}
    <option value="custom">分数を指定</option>
  </select>{choice==="custom"&&<input type="number" aria-label="概算加工時間（分）" name={name} min={30} max={525600} step={30} required placeholder="分" />}</span></label>;
}

function RepairItemFields({data, prefix, remove}: {data:PlanData; prefix:string; remove?:()=>void}) {
  const [mold,setMold]=useState("");
  const [kind,setKind]=useState<RepairItem["kind"]>("パンチ");
  return <tr><td><select aria-label="種類" name={prefix+"kind"} value={kind} onChange={e=>setKind(e.target.value as RepairItem["kind"])}>{repairKinds.map(k=><option key={k}>{k}</option>)}</select></td>
    <td><select aria-label="対象の金型" name={prefix+"mold"} value={mold} onChange={e=>setMold(e.target.value)} required>
      <option value="">金型を選択</option>{data.products.filter(p=>!p.archived).map(p=><option key={p.id} value={p.id}>{p.name}</option>)}<option value="manual">未登録の金型（直接入力）</option>
    </select>{mold==="manual"&&<input aria-label="未登録の金型名" name={prefix+"name"} placeholder="金型名" maxLength={120} required />}</td>
    <td><div className="repair-quantity"><input aria-label="数量" name={prefix+"qty"} type="number" min={1} max={1000000} defaultValue={1} required /><span>{kind==="シム加工"||kind==="プレート追加工"?"枚":"個"}</span>
    {remove&&<button className="repair-remove" type="button" onClick={remove} aria-label="この部品を削除" title="この部品を削除">×</button>}</div></td></tr>;
}

export default function WireRepairForm({data,startDate,basePath,onSave,onClose}: {data:PlanData;startDate:string;basePath:string;onSave:(candidate:PlanData)=>Promise<void>;onClose:()=>void}) {
  const nextId=useRef(2);
  const saving=useRef(false);
  const [groups,setGroups]=useState([{id:0,rows:[1]}]);
  const [error,setError]=useState("");
  const [busy,setBusy]=useState(false);
  const machines=data.equipment.filter(m=>m.process==="wire"&&m.active!==false);
  const workers=data.workers.filter(w=>w.active!==false);
  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(saving.current) return;
    const fields=new FormData(event.currentTarget);
    const value=(key:string)=>String(fields.get(key)??"");
    saving.current=true;setBusy(true);setError("");
    try {
      const jobs:RepairJob[]=groups.map(group=>{
        const key=group.id+"-";
        return {equipmentId:value(key+"machine"),workerId:value(key+"worker"),duration:Number(value(key+"duration")),start:fromLocalInput(value(key+"start")),overnight:fields.has(key+"night"),
          items:group.rows.map(id=>{
            const prefix=id+"-";const mold=value(prefix+"mold");
            return {kind:value(prefix+"kind") as RepairItem["kind"],moldId:mold==="manual"?undefined:mold,moldName:value(prefix+"name"),quantity:Number(value(prefix+"qty")),dueDate:value(key+"due")||undefined};
          })};
      });
      await onSave(addWireRepairs(data,jobs));
    } catch(cause){setError(cause instanceof Error?cause.message:"修理予定を登録できませんでした。");}
    finally{saving.current=false;setBusy(false);}
  }
  return <div className="wire-repair-screen" role="dialog" aria-modal="true" aria-labelledby="repair-title" onKeyDown={e=>{if(e.key==="Escape"&&!busy)onClose();}}>
    <nav aria-label="業務メニュー"><b className="board-logo"><i aria-hidden="true">K</i>KPLAN</b><button type="button" disabled={busy} onClick={onClose}>生産計画</button>
      <Link href={basePath+"/actuals"}>加工実績</Link><Link href={basePath+"/products"}>金型管理</Link><Link href={basePath+"/bom"}>部品管理</Link><Link href={basePath+"/equipment"}>工程管理</Link>
    </nav>
    <div className="repair-sheet"><header className="repair-title"><h2 id="repair-title">ワイヤー修理部品を登録</h2><button autoFocus type="button" onClick={onClose} disabled={busy} aria-label="閉じる">×</button></header>
    <form onSubmit={submit}><fieldset disabled={busy}>
      {groups.map((group,index)=><section className="repair-job" key={group.id}>
        <header><h3>加工予定 {index+1}</h3>{groups.length>1&&<button type="button" onClick={()=>setGroups(groups.filter(g=>g.id!==group.id))}>この予定を削除</button>}</header>
        <div className="repair-job-body"><div className="repair-conditions">
          <label>使用機械<select name={group.id+"-machine"} required>{machines.map(m=><option key={m.id} value={m.id}>{m.name}</option>)}</select></label>
          <DurationField name={group.id+"-duration"} />
          <label>担当者<select name={group.id+"-worker"} required>{workers.map(w=><option key={w.id} value={w.id}>{w.name}</option>)}</select></label>
          <label className="repair-night">夜間加工<span><input type="checkbox" name={group.id+"-night"} /> 許可する</span></label>
          <label>納期<input aria-label="納期（任意）" type="date" name={group.id+"-due"} /></label>
          <label className="repair-start">開始可能日時<StartDateInput data={data} repairPrefix={group.id+"-"} name={group.id+"-start"} defaultValue={startDate+"T09:00"} required /></label>
        </div>
        <table className="repair-items"><thead><tr><th>種類</th><th>対象の金型</th><th>数量</th></tr></thead><tbody>{group.rows.map(id=><RepairItemFields key={id} data={data} prefix={id+"-"} remove={group.rows.length>1?()=>setGroups(groups.map(g=>g.id===group.id?{...g,rows:g.rows.filter(r=>r!==id)}:g)):undefined} />)}</tbody></table>
        <button type="button" className="repair-action" disabled={group.rows.length>=100} onClick={()=>{const id=nextId.current++;setGroups(groups.map(g=>g.id===group.id?{...g,rows:[...g.rows,id]}:g));}}>＋ この加工に部品を追加</button>
        </div></section>)}
      {!machines.length&&<p role="alert">有効なワイヤー設備を登録してください。</p>}{!workers.length&&<p role="alert">担当者を登録してください。</p>}
      {error&&<div className="inline-error" role="alert">{error}</div>}
      <footer><button className="repair-action" type="button" disabled={groups.length>=100} onClick={()=>{const group={id:nextId.current++,rows:[nextId.current++]};setGroups([...groups,group]);}}>＋ 次の加工を追加</button>
        <button type="button" className="repair-action" onClick={onClose}>取消</button><button type="submit" className="repair-action primary" disabled={!machines.length||!workers.length}>登録</button></footer>
    </fieldset></form></div></div>;
}
