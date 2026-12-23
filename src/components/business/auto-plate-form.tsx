"use client";
import {useStartMinimum} from "./use-start-minimum";
import StartDateInput from "./start-date-input";
import {useState} from "react";
import {autoPlatePlans} from "@/domain/estimates";
import {at,fromLocalInput,localInput,type PlanData} from "@/domain/planning";
export default function AutoPlateForm({data,startDate,onPreview,onClose}:{data:PlanData;startDate:string;onPreview:(data:PlanData,title:string)=>void;onClose:()=>void}){
 const minimum=useStartMinimum();
 const [error,setError]=useState("");
 return <div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="プレート予定を自動登録"><div className="panel-header"><h2>プレート予定を自動登録</h2><button className="icon-button" onClick={onClose} aria-label="閉じる">×</button></div><p>選択した金型の未登録プレートを1枚ずつ登録し、概算時間と機械の空きを使って配置します。パーツ・購入品は対象外です。</p>{error&&<div className="inline-error" role="alert">{error}</div>}<form onSubmit={event=>{event.preventDefault();try{const form=new FormData(event.currentTarget);const candidate=autoPlatePlans(data,String(form.get("product")),fromLocalInput(String(form.get("start"))),String(form.get("worker")),form.get("overnight")==="on",Date.parse(fromLocalInput(minimum)));onPreview(candidate,"プレートの概算による自動登録");onClose();}catch(cause){setError(cause instanceof Error?cause.message:"予定を作成できません。");}}}><label>金型<select name="product" required>{data.products.filter(product=>!product.archived).map(product=><option key={product.id} value={product.id}>{product.name}</option>)}</select></label><label>開始可能日時<StartDateInput name="start" defaultValue={localInput(at(startDate,540))} step={1800} required /></label><label>担当者<select name="worker" required>{data.workers.filter(worker=>worker.active!==false).map(worker=><option key={worker.id} value={worker.id}>{worker.name}</option>)}</select></label><label className="checkbox"><input type="checkbox" name="overnight" />勤務時間外・休日の加工開始を許可</label><p className="help-text">実績からの推定はまだ行いません。概算設定はBOM設定画面、個別の所要時間は予定の編集画面で変更できます。</p><div className="modal-actions"><button type="button" className="button" onClick={onClose}>取消</button><button className="button primary">概算で日程を計算</button></div></form></section></div>;
}
