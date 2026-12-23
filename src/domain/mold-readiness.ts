import { addDays, arrivalFloor, at, dateKey, dateTimeLabel, processCatalog, type BomItem, type PlanData, type Task } from "./planning.ts";

export const procurementNames = {internal:"社内加工", purchase:"購入品", outsource:"外注品", unknown:"調達区分未設定"};
export function procurementOf(item: Pick<BomItem,"procurement"|"processes">) {
  return item.procurement ?? (item.processes.length ? "internal" : "unknown");
}

export function arrivalLabel(item:BomItem) {
  if(item.arrivalStatus==="undecided") return "入荷日未定";
  if(item.arrivalStatus==="received") return "入荷済み";
  return item.arrivalDate ? "入荷予定 "+item.arrivalDate : "";
}

export function moldReadiness(data: PlanData, productId: string) {
  const bom = (data.bom ?? []).filter(item => item.productId === productId && !item.archived);
  const lots = new Map(data.parts.filter(p => p.productId === productId && !p.archived && p.scope !== "repair").map(p=>[p.id,p]));
  const tasks = data.tasks.filter(t => lots.has(t.partId));
  const single = (code:string) => tasks.find(t => lots.get(t.partId)?.scope === "mold" && t.process === code);
  const assembly = single("assembly"), trial = single("trial");
  const catalog = new Map(processCatalog(data).map(p=>[p.code,p.name]));
  const missing:string[] = [], supply:string[] = [];
  let total=0, registered=0, received=0, external=0;
  if (!bom.length) supply.push("BOMが未登録です。");
  for (const item of bom) {
    const kind = procurementOf(item);
    if (kind === "unknown") { supply.push(item.name+"：調達区分未設定"); continue; }
    if (kind !== "internal") {
      external++;
      if (item.arrivalStatus==="undecided") supply.push(item.name+"（"+procurementNames[kind]+"）：入荷日未定");
      else if (item.arrivalStatus==="received" || item.arrivalDate) received++;
      else supply.push(item.name+"（"+procurementNames[kind]+"）：入荷予定日未登録");
      continue;
    }
    if (!item.processes.length) supply.push(item.name+"：必要工程未設定");
    for (const code of item.processes) {
      total++;
      // A split lot counts once per required operation, even if a task is repeated.
      const done = new Set(tasks.filter(t => t.process===code && lots.get(t.partId)?.bomId===item.id).map(t=>t.partId));
      const quantity = [...done].reduce((sum,id)=>sum+lots.get(id)!.quantity,0);
      if (quantity >= item.quantity) registered++;
      else missing.push(item.name+"："+(catalog.get(code)??code)+"（"+quantity+"/"+item.quantity+"個）");
    }
  }
  const machining = tasks.filter(t=>!["assembly","trial"].includes(t.process));
  const finished = (t:Task) => t.status==="completed" && t.actualEnd ? t.actualEnd : t.plannedEnd;
  const last = machining.sort((a,b)=>Date.parse(finished(b))-Date.parse(finished(a)))[0];
  const lastEnd = last && finished(last);
  const arrival = arrivalFloor(data,productId);
  const assemblyFloor = Math.max(0,Date.parse(lastEnd || "") || 0,Date.parse(arrival || "") || 0);
  const trialFloor = assembly?.plannedEnd ? Date.parse(at(addDays(dateKey(assembly.plannedEnd),1),530)) : 0;
  return {assembly,trial,missing,supply,registered,total,external,received,lastEnd,arrival,assemblyFloor,trialFloor};
}

export type MoldWarning = {task:Task; productId:string; name:string; reasons:string[]};
export function moldWarnings(data:PlanData):MoldWarning[] {
  const result:MoldWarning[]=[];
  const active = new Set(data.parts.filter(p=>!p.archived && p.scope==="mold").map(p=>p.productId));
  for(const product of data.products) {
    if(product.archived || !active.has(product.id)) continue;
    const {assembly,trial,missing,supply,lastEnd,arrival,trialFloor}=moldReadiness(data,product.id);
    if(assembly && assembly.status!=="completed") {
      const reasons=[...missing,...supply];
      if(lastEnd && Date.parse(lastEnd)>Date.parse(assembly.plannedStart)) reasons.push("加工終了が型組開始より後です（"+dateTimeLabel(lastEnd)+"）");
      if(arrival && Date.parse(arrival)>Date.parse(assembly.plannedStart)) reasons.push("入荷が型組開始より後です（"+dateKey(arrival)+"）");
      if(reasons.length) result.push({task:assembly, productId:product.id,name:product.name,reasons});
    }
    if(trial && trial.status!=="completed" && (!assembly || Date.parse(trial.plannedStart)<trialFloor || data.calendar[dateKey(trial.plannedStart)]===false)) {
      result.push({task:trial,productId:product.id,name:product.name,reasons:[assembly?"トライ開始日を型組終了の翌稼働日以降の稼働日に変更してください。":"型組予定が未登録です。"]});
    }
  }
  return result;
}
