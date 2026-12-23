"use client";

import Link from "next/link";
import { useEffect, useRef, type CSSProperties } from "react";
import { rangeLabel } from "./time-axis";
import { processCatalog, type PlanData } from "@/domain/planning";
import { jobDueDate, pastDue, repairMoldNames } from "@/domain/wire-repairs";
import { CatalogPicture } from "../business/catalog-picture";
import type { MoldWarning } from "@/domain/mold-readiness";
import { BoardIcon, summaryTitles, type SummaryKind } from "./board-header";
import { barColors } from "./process-colors";
import "./dashboard-details.css";

type Props = {
  kind: SummaryKind;
  warnings: MoldWarning[];
  data: PlanData;
  basePath: string;
  onClose: () => void;
  onSelect: (id: string) => void;
};

export default function DashboardDetails({ warnings, kind, data, basePath, onClose, onSelect }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  const title = summaryTitles[kind];
  const isMolds = kind === "planned";
  const overdue = kind === "overdue";
  const parts = new Map(data.parts.map(part => [part.id, part]));
  const products = new Map(data.products.map(product => [product.id, product]));
  const processes = new Map(processCatalog(data).map(process => [process.code, process]));
  const equipment = new Map(data.equipment.map(machine => [machine.id, machine.name]));
  const taskCounts = new Map<string, number>();

  // The summary covers the whole plan, independent of Gantt filters and dates.
  const rows = data.tasks.flatMap(task => {
    const part = parts.get(task.partId);
    if (!part) return [];
    if (isMolds) {
      taskCounts.set(part.productId, (taskCounts.get(part.productId) ?? 0) + 1);
      return [];
    }
    const product = products.get(part.productId);
    const due = jobDueDate(part, product);
    if (overdue ? !pastDue(task.plannedEnd, due) : task.status !== kind) return [];
    return [{ task, part, product, due }];
  }).sort((a, b) => Date.parse(a.task.plannedStart) - Date.parse(b.task.plannedStart));

  const molds = data.products.filter(product => taskCounts.has(product.id));
  const partCount = overdue ? new Set(rows.map(row => row.part.id)).size : 0;
  const count = kind==="warning" ? warnings.length+"件" : isMolds ? molds.length + "件" : (overdue ? partCount + "パーツ ／ " : "") + rows.length + "工程";
  const showActual = kind === "completed" || rows.some(({ task }) => task.status === "completed" && task.actualStart && task.actualEnd);
  const moldUrl = (id: string) => basePath + "/mold-details/" + id;

  return <dialog ref={dialog} className="summary-dialog" data-status={kind} aria-label={title + "の一覧"}
    onCancel={onClose} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="summary-content">
      <header>
        <span className="summary-symbol"><BoardIcon name={kind} /></span>
        <div>
          <h2>{title}<span>{count}</span></h2>
          <p>ガントの表示期間・検索条件にかかわらず全件を表示</p>
        </div>
        <button type="button" aria-label="一覧を閉じる" onClick={onClose}>×</button>
      </header>

      <div className="summary-scroll">
        {kind==="warning" ? (warnings.length ? warnings.map(({task,name,productId,reasons})=>
          <article className="mold-warning" key={task.id}>
            <Link href={moldUrl(productId)}>{name}</Link>　<strong>{task.process==="assembly"?"型組":"トライ"}</strong>
            <ul>{reasons.map((message,index)=><li key={index}>{message}</li>)}</ul>
            <button className="button" onClick={()=>onSelect(task.id)}>予定を確認</button>
            <Link className="button" href={basePath+"/bom?product="+productId}>BOM設定を開く</Link>
          </article>) : <p className="summary-empty">型組・トライの警告はありません。</p>) : !(isMolds ? molds.length : rows.length) ? (
          <p className="summary-empty">該当する{isMolds ? "金型" : "工程"}はありません。</p>
        ) : isMolds ? (
          <div className="summary-molds">
            {molds.map(product => (
              <Link key={product.id} href={moldUrl(product.id)} className="summary-mold">
                <CatalogPicture id={product.id} />
                <div>
                  <h3>{product.name}<BoardIcon name="arrow" /></h3>
                  <dl>
                    <dt>会社名</dt><dd>{product.customer || "未登録"}</dd>
                    <dt>納期</dt><dd>{product.dueDate.replaceAll("-", "/")}</dd>
                    <dt>工程数</dt><dd>{taskCounts.get(product.id)}工程</dd>
                  </dl>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <table className="summary-tasks">
            <thead><tr>
              <th scope="col">金型／パーツ</th><th scope="col">工程／機械</th>
              <th scope="col">{showActual ? "予定・実績" : "予定"}</th>
              <th scope="col">納期</th><th scope="col">操作</th>
            </tr></thead>
            <tbody>{rows.map(({ task, product, part, due }) => {
              const process = processes.get(task.process);
              const color = barColors[task.process] ?? process?.color ?? "#698098";
              return <tr key={task.id} style={{ "--process-color": color } as CSSProperties}>
                <td>
                  {product ? <Link href={moldUrl(product.id)}>{product.name}</Link> : <strong>{repairMoldNames(part)}</strong>}
                  <span>{part.name}</span>
                </td>
                <td>
                  <strong className="summary-process">{process?.name}</strong>
                  <span>{equipment.get(task.equipmentId) || task.pressNo || "—"}</span>
                </td>
                <td>
                  <div className="summary-time">{showActual && <span>予定</span>}{rangeLabel(task.plannedStart, task.plannedEnd)}</div>
                  {task.status === "completed" && task.actualStart && task.actualEnd &&
                    <div className="summary-time summary-actual"><span><BoardIcon name="completed" />実績</span>{rangeLabel(task.actualStart, task.actualEnd)}</div>}
                </td>
                <td><span className="summary-due">{overdue && <BoardIcon name="overdue" />}{due?.replaceAll("-", "/") ?? "—"}</span></td>
                <td><button type="button" onClick={() => onSelect(task.id)}>詳細<BoardIcon name="arrow" /></button></td>
              </tr>;
            })}</tbody>
          </table>
        )}
      </div>
    </div>
  </dialog>;
}
