"use client";
import { useStartMinimum } from "./use-start-minimum";
import { pastStartMessage } from "@/domain/start-limit";

import { useEffect, useMemo, useRef, useState, type ComponentProps } from "react";
import { checkMachineStart, machineDay } from "@/domain/available-starts";
import { validDuration } from "@/domain/duration";
import { dateTimeLabel, localInput, timeLabel, type PlanData, type Segment, type Task } from "@/domain/planning";
import styles from "./start-date-input.module.css";

function roundStart(value:string):string {
  if(!value)return value;
  const parsed=Date.parse(`${value}:00+09:00`);
  if(!Number.isFinite(parsed))return value;
  return localInput(new Date(Math.ceil(parsed/1_800_000)*1_800_000).toISOString());
}

type Props=Omit<ComponentProps<"input">,"type"|"onClick"> & {
  data?:PlanData;
  task?:Task;
  repairPrefix?:string;
  stageKeys?:string[];
};

function interval(day:string, segment:Segment) {
  const stamp=(value:string)=>localInput(value).startsWith(day) ? timeLabel(value) : dateTimeLabel(value);
  if(segment.end.startsWith("9999-"))return stamp(segment.start)+"～復旧日時未定";
  return stamp(segment.start)+"～"+stamp(segment.end);
}

function bookingName(data:PlanData,id:string) {
  if(!id)return "機械メンテナンス";
  const part=data.parts.find(p=>p.id===id);
  if(!part)return "登録済みの予定";
  if(part.scope==="repair" && part.repairItems?.length){
    return "修理 ・ "+part.repairItems.map(item=>[item.moldName,item.kind].filter(Boolean).join(" / ")).join("、");
  }
  return [data.products.find(p=>p.id===part.productId)?.name,part.name].filter(Boolean).join(" / ");
}

export function ConflictDetails({data,day,conflicts}:{data:PlanData;day:string;conflicts:ReturnType<typeof checkMachineStart>["conflicts"]}) {
  return conflicts.map((item,index)=><span className={styles.detail} key={index}>
    <b>{bookingName(data,item.partId)}</b>
    <span>登録済み　{interval(day,item)}</span>
    <span>重複時間　{interval(day,item.overlap)}</span>
  </span>);
}

function startRanges(values:string[]) {
  const ranges:{start:string;end:string}[]=[];
  for(const value of values){
    const last=ranges.at(-1);
    if(last&&Date.parse(value+"+09:00")-Date.parse(last.end+"+09:00")===1_800_000)last.end=value;
    else ranges.push({start:value,end:value});
  }
  return ranges;
}

export default function StartDateInput({data,task,repairPrefix,stageKeys,...props}:Props) {
  const current=useStartMinimum();
  const minimum=props.min && roundStart(String(props.min))>current?roundStart(String(props.min)):current;
  const [initial]=useState(()=>{
    const requested=roundStart(String(props.defaultValue??""));
    if(!requested||requested>=minimum)return requested;
    const planned=task?.plannedStart?roundStart(localInput(task.plannedStart)):"";
    return planned>minimum?planned:minimum;
  });
  const [day,setDay]=useState(initial.slice(0,10));
  const [time,setTime]=useState(initial.slice(11));
  const [criteria,setCriteria]=useState<Task|null>(null);
  const holder=useRef<HTMLSpanElement>(null);
  const timeInput=useRef<HTMLInputElement>(null);
  useEffect(()=>{
    const form=holder.current?.closest("form");
    if(!form||!data)return;
    const update=()=>{
      const fields=new FormData(form);
      const machine=repairPrefix ? form.elements.namedItem(repairPrefix+"machine") :
        form.querySelector('select[name="equipment"],select[name^="equipment-"]');
      const equipment=machine instanceof HTMLSelectElement && data.equipment.find(item=>item.id===machine.value);
      if(!equipment){setCriteria(null);return;}
      const suffix=machine.name.startsWith("equipment-")?"-"+equipment.process:"";
      const duration=Number(fields.get(repairPrefix ? repairPrefix+"duration" :
        stageKeys ? "duration-"+stageKeys[0] : "duration"+suffix));
      const overnight=repairPrefix ? fields.has(repairPrefix+"night") :
        fields.has("night"+suffix)||fields.has("overnight"+suffix);
      const breakRun=Boolean(repairPrefix||stageKeys)||fields.has(suffix?"break"+suffix:"breakRun");
      setCriteria({id:task?.id??"new-availability",partId:task?.partId??"",equipmentId:equipment.id,
        process:equipment.process,workerId:"",duration,earliestStart:"",priority:1,status:"pending",
        fixed:false,overnight,breakRun,plannedStart:"",plannedEnd:"",segments:[]});
    };
    update();
    // React can replace the duration or machine controls after the change event.
    const refresh=(event:Event)=>{
      if(!holder.current?.contains(event.target as Node))queueMicrotask(update);
    };
    form.addEventListener("change",refresh);
    form.addEventListener("input",refresh);
    return ()=>{form.removeEventListener("change",refresh);form.removeEventListener("input",refresh);};
  },[data,task,repairPrefix,stageKeys]);

  const {rows,options}=useMemo(()=>data&&criteria ? machineDay(day,criteria,data,minimum) : {rows:[],options:[]},[data,criteria,day,minimum]);
  const chosen=day&&time ? day+"T"+time : "";
  const past=!!chosen&&chosen<current;
  const valid=options.includes(chosen);
  const {conflicts,next}=useMemo(()=>data&&criteria&&!valid ? checkMachineStart(past?minimum:chosen,criteria,data) :
    {conflicts:[],next:""},[chosen,criteria,data,valid,past,minimum]);
  const ready=criteria && validDuration(criteria.process,criteria.duration);
  const warning=past||Boolean(ready&&chosen&&!valid);
  const message=past?pastStartMessage:conflicts.length ? "加工予定が重複しています" :
    time&&!/^(\d\d):(00|30)$/.test(time) ? "開始時刻は毎時00分・30分で入力してください" : "指定した時刻には開始できません";
  useEffect(()=>{timeInput.current?.setCustomValidity(warning ? message : "");},[warning,message]);
  function choose(value:string){
    setDay(value.slice(0,10));
    setTime(value.slice(11));
  }
  return <span ref={holder} className={styles.root}>{data&&criteria ? <>
    <span className={styles.fields}>
      <input key="available-day" aria-label="開始可能日" type="date" min={minimum.slice(0,10)} value={day} required={props.required} disabled={props.disabled}
        onChange={event=>{setDay(event.target.value);setTime("");}}
        onClick={event=>{try{event.currentTarget.showPicker();}catch{}}}/>
      <input ref={timeInput} aria-label="開始時刻" type="time" step={1800} min={day===minimum.slice(0,10)?minimum.slice(11):undefined} value={time} required={props.required}
        disabled={props.disabled} aria-invalid={warning} onChange={event=>setTime(event.target.value)}/>
    </span>
    <input type="hidden" name={props.name} value={valid?chosen:""}/>
    <span className={styles.panel}>
      <span className={styles.title}>{data.equipment.find(item=>item.id===criteria.equipmentId)?.name} の稼働状況
        {ready&&<small>{stageKeys&&stageKeys.length>1?"先頭の1件 ・ ":""}所要 {criteria.duration}分</small>}
      </span>
      {warning && <span className={styles.warning} role="alert">
        <strong>{message}</strong>
        {!past&&<ConflictDetails data={data} day={day} conflicts={conflicts}/>}
        <span className={styles.actions}>
          {next && next>=minimum && <button type="button" onClick={()=>choose(next)}>
            {next.startsWith(day)?next.slice(11):next.slice(5).replace("-","/").replace("T"," ")}から開始
          </button>}
          <button type="button" onClick={()=>{setTime("");timeInput.current?.focus();}}>時刻を変更</button>
        </span>
      </span>}
      {!day ? <span>日付を選択してください。</span> : <>
        <span className={styles.list}>
          {rows.map((row,index)=>"partId" in row ?
            <span className={styles.busy} key={index}>
              <b>{interval(day,row)}</b><span>使用中</span><span>{bookingName(data,row.partId)}</span>
            </span> :
            <span className={styles.free} key={index}>
              <b>{interval(day,row)}</b><span>空き</span>
              <span className={styles.starts}>
                {startRanges(row.starts).map(range=><button type="button" className="available-time-range" key={range.start}
                  disabled={props.disabled} aria-pressed={valid&&chosen>=range.start&&chosen<=range.end}
                  onClick={()=>choose(range.start)}>開始 {range.start.slice(11)}{range.start!==range.end&&"～"+range.end.slice(11)}</button>)}
                {!row.starts.length && (ready ? "開始不可" : "所要時間未指定")}
              </span>
            </span>)}
        </span>
        <small>{!ready ? (stageKeys&&!stageKeys.length?"登録する部品を選択してください。":"所要時間を入力してください。") :
          options.length ? "空き枠のボタンで最初の開始時刻を選択。時刻は30分単位で直接入力できます。" :
          "この日は開始できる時間帯がありません。別の日を選んでください。"}</small>
      </>}
    </span>
  </> : <input key="native-datetime" {...props} defaultValue={initial} min={minimum}
    step={1800} type="datetime-local" onClick={event=>{const input=event.currentTarget;if(input.disabled||input.readOnly||typeof input.showPicker!=="function")return;try{input.showPicker();}catch{}}}/>}</span>;
}
