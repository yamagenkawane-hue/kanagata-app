import { Fragment, useState, type ReactNode } from "react";
import type { BomGroup } from "@/domain/bom-list";
import { procurementNames, procurementOf } from "@/domain/mold-readiness";
import { dateTimeLabel, processCatalog, type BomItem, type Part, type PlanData } from "@/domain/planning";
import BomArrivalDate from "./bom-arrival-date";

type Props = {
  data: PlanData;
  rows: BomGroup[];
  standalone: Part[];
  showProduct: boolean;
  editable: boolean;
  actions: (entity: "part" | "bom", row: BomItem | Part) => ReactNode;
  processTag: (code: string) => ReactNode;
  onSaved: (data: PlanData, name: string) => void;
};

export default function BomTable({data, rows, standalone, showProduct, editable, actions, processTag, onSaved}: Props) {
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const products = new Map(data.products.map(p => [p.id, p.name]));
  const processes = new Map(processCatalog(data).map(p => [p.code, p.name]));
  const tasksByLot = new Map<string, PlanData["tasks"]>();
  for (const task of data.tasks) {
    const tasks = tasksByLot.get(task.partId) ?? [];
    tasks.push(task);
    tasksByLot.set(task.partId, tasks);
  }
  const columns = showProduct ? 7 : 6;

  function lotDetails(lot: Part) {
    const tasks = tasksByLot.get(lot.id) ?? [];
    const codes = lot.processes?.length ? lot.processes : tasks.map(task=>task.process);
    return <div className="lot-route">{codes.map(code => {
      const task = tasks.find(t => t.process === code);
      const when = task?.plannedStart ? dateTimeLabel(task.plannedStart) : "";
      return <span key={code}>{processes.get(code) ?? code}
        <small>{lot.archived ? "取消" : !task ? "予定未登録" :
          task.status === "completed" ? "完了" : task.status === "running" ? "作業中" : when || "日程未確定"}</small>
      </span>;
    })}</div>;
  }

  return <div className="table-scroll">
    <table className="management-table bom-table">
      <thead><tr>{showProduct && <th>金型</th>}<th>名称・区分</th><th>必要数量</th><th>予定登録済み</th>
        <th>未登録</th><th>調達区分・対象工程</th><th>操作</th></tr></thead>
      <tbody>
        {rows.map(({item, lots, registered, matchedLot}) => {
          const remaining = item.quantity - registered;
          const internal = item.processes.length > 0;
          const open = expanded[item.id] ?? matchedLot;
          const category = data.categories?.find(c=>c.id===item.categoryId)?.name;
          return <Fragment key={item.id}>
            <tr>
              {showProduct && <td>{products.get(item.productId)}</td>}
              <td><div className="bom-item">
                <span className={"kind-tag " + item.kind}>{category ?? (item.kind === "plate" ? "プレート" : "パーツ")}</span>
                <strong>{item.name}{item.archived && "（非表示）"}
                  {item.widthMm && item.lengthMm ? <small>{item.widthMm} × {item.lengthMm} mm</small> : null}
                </strong>
              </div></td>
              <td>{item.quantity}</td>
              <td>{internal ? registered : "対象外"}
                {lots.length>0 && <button type="button" className="lot-toggle" aria-expanded={open}
                  aria-label={item.name+"の製作ロット内訳 "+lots.length+"件"}
                  onClick={()=>setExpanded(prev=>({...prev,[item.id]:!open}))}>
                  内訳 {lots.length}件<span aria-hidden="true">{open?"▴":"▾"}</span>
                </button>}
              </td>
              <td>{internal ? <span className={remaining>0?"state-tag pending":"state-tag done"}>{remaining}</span> : "対象外"}</td>
              <td>{procurementNames[procurementOf(item)]}
                {internal ? <div className="process-tags">{item.processes.map(processTag)}</div> :
                  <div><BomArrivalDate key={data.revision} item={item} revision={data.revision}
                    editable={editable} onSaved={saved=>onSaved(saved,item.name)} /></div>}
              </td>
              <td><div className="table-buttons">{actions("bom",item)}</div></td>
            </tr>
            {open && lots.length>0 && <tr className="lot-breakdown">
              <td colSpan={columns}>
                <div className="lot-group">
                  <strong>製作ロット内訳</strong>
                  {lots.map((lot,index) => <div className="lot-line" key={lot.id}>
                    <span>{index+1}. {lot.name}{lot.archived && "（取消）"}</span>
                    <b>{lot.quantity}{item.kind==="plate"?"枚":"個"}</b>
                    {lotDetails(lot)}
                    {actions("part",lot)}
                  </div>)}
                </div>
              </td>
            </tr>}
          </Fragment>;
        })}
        {standalone.length>0 && <tr className="lot-section"><th colSpan={columns}>金型単体工程・その他の予定</th></tr>}
        {standalone.map(lot => <tr key={lot.id}>
          {showProduct && <td>{products.get(lot.productId)}</td>}
          <td>{lot.name}{lot.archived && "（取消）"}</td>
          <td>—</td><td>{lot.quantity}</td><td>—</td>
          <td>{lotDetails(lot)}</td><td>{actions("part",lot)}</td>
        </tr>)}
      </tbody>
    </table>
  </div>;
}
