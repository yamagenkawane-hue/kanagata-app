"use client";

import { processCatalog, taskConflicts, type PlanData, type Task } from "@/domain/planning";
import { usesDays, WORK_DAY_MINUTES } from "@/domain/duration";
import { scheduleChanges } from "@/domain/task-changes";
import { pastDue } from "@/domain/wire-repairs";
import { BoardIcon } from "./board-header";
import { barColors } from "./process-colors";
import { rangeLabel } from "./time-axis";
import "./dashboard-details.css";
import "./schedule-preview.css";

type PreviewProps = {
  title: string;
  baseline: PlanData;
  candidate: PlanData;
  productFor: (task: Task, source: PlanData) => { name: string; dueDate: string };
  admin: boolean;
  canCommit: boolean;
  busy: boolean;
  saveUncertain: boolean;
  error: string;
  acknowledged: boolean;
  onAcknowledge: (checked: boolean) => void;
  onClose: () => void;
  onCommit: () => void;
};

function ScheduleCell({ task, machine, worker, fields, after = false }: {
  task: Task;
  machine?: string;
  worker?: string;
  fields: string[];
  after?: boolean;
}) {
  const changed = (...names: string[]) =>
    after && (fields.includes("新規登録") || names.some(name => fields.includes(name))) ? "is-changed" : undefined;
  return <div className="schedule-value">
    <strong className={changed("予定開始", "予定終了")}>{rangeLabel(task.plannedStart, task.plannedEnd)}</strong>
    {task.equipmentId && <div className="schedule-machine">
      <span className={changed("設備")}>{machine ?? "未登録"}</span>
    </div>}
    {(task.pressNo || fields.includes("使用プレスNo")) && <small className={changed("使用プレスNo")}>
      使用プレスNo：{task.pressNo || "未指定"}
    </small>}
    {fields.includes("担当者") && <small className={changed("担当者")}>担当者：{worker ?? "未指定"}</small>}
    {fields.includes("所要時間・日数") && <small className={changed("所要時間・日数")}>
      {usesDays(task.process) && task.duration % WORK_DAY_MINUTES === 0
        ? `所要日数：${task.duration / WORK_DAY_MINUTES}日` : `所要時間：${task.duration}分`}
    </small>}
  </div>;
}

export default function SchedulePreview({
  title, baseline, candidate, productFor, admin, canCommit, busy, saveUncertain, error,
  acknowledged, onAcknowledge, onClose, onCommit,
}: PreviewProps) {
  const parts = new Map([...baseline.parts,...candidate.parts].map(part => [part.id, part]));
  const processes = new Map(processCatalog(candidate).map(process => [process.code, process]));
  const oldMachines = new Map(baseline.equipment.map(machine => [machine.id, machine.name]));
  const newMachines = new Map(candidate.equipment.map(machine => [machine.id, machine.name]));
  const oldWorkers = new Map(baseline.workers.map(worker => [worker.id, worker.name]));
  const newWorkers = new Map(candidate.workers.map(worker => [worker.id, worker.name]));
  const changes = scheduleChanges(baseline.tasks, candidate.tasks);
  const conflicts = taskConflicts(candidate.tasks).length;
  const disabled = busy || saveUncertain || !canCommit || (conflicts > 0 && (!admin || !acknowledged));

  return <div className="modal-overlay preview-overlay">
    <section className="summary-dialog schedule-preview" role="dialog" aria-modal="true" aria-label="日程変更のプレビュー">
      <div className="summary-content">
        <header>
          <span className="summary-symbol"><BoardIcon name="schedule" /></span>
          <div>
            <h2>{title}<span>{changes.length}工程</span></h2>
            <p>変更のある工程のみ表示しています。作業中・完了済み・固定予定は維持されます。</p>
          </div>
          <button type="button" aria-label="プレビューを閉じる" onClick={onClose}>×</button>
        </header>

        <div className="summary-scroll">
          {changes.length === 0 ? <p className="summary-empty">日程・設備・担当者・所要時間に変更はありません。</p> :
            <table className="schedule-table">
              <thead><tr>
                <th scope="col">金型／パーツ／工程</th>
                <th scope="col">変更前</th>
                <th scope="col">変更後</th>
                <th scope="col">納期</th>
              </tr></thead>
              <tbody>{changes.map(({ task, old, fields, removed }) => {
                const product = productFor(task, removed ? baseline : candidate);
                const process = processes.get(task.process);
                const late = pastDue(task.plannedEnd, product.dueDate);
                return <tr key={task.id}>
                  <td>
                    <strong>{product.name}</strong>
                    <div className="schedule-part">
                      <span>{parts.get(task.partId)?.name}</span>
                      <span><i style={{ background: barColors[task.process] ?? process?.color }} />{process?.name}</span>
                    </div>
                    <small>変更：{fields.join("・")}</small>
                  </td>
                  <td>
                    {old ? <ScheduleCell task={old} machine={oldMachines.get(old.equipmentId)} worker={oldWorkers.get(old.workerId)} fields={fields} /> :
                      <span className="schedule-new">新規</span>}
                  </td>
                  <td>
                    <div className="schedule-after">
                      <span aria-hidden="true">→</span>
                      {removed ? <strong>削除</strong> :
                        <ScheduleCell task={task} machine={newMachines.get(task.equipmentId)} worker={newWorkers.get(task.workerId)} fields={fields} after />}
                    </div>
                  </td>
                  <td>
                    {removed || !product.dueDate ? "—" : <span className={late ? "schedule-due late" : "schedule-due"}>
                      <BoardIcon name={late ? "overdue" : "completed"} />{late ? "納期超過" : "納期内"}
                    </span>}
                  </td>
                </tr>;
              })}</tbody>
            </table>}
        </div>

        <footer>
          {conflicts > 0 && !admin && <p role="alert">設備の重複があるため、管理者の確認が必要です。</p>}
          {conflicts > 0 && admin && <label className="checkbox conflict-confirm">
            <input type="checkbox" checked={acknowledged} onChange={event => onAcknowledge(event.target.checked)} />
            設備の重複 {conflicts}件を確認して保存する
          </label>}
          {error && <div className="inline-error" role="alert">
            {error}
            {saveUncertain && <button className="button" onClick={() => window.location.reload()}>再読み込みして保存結果を確認</button>}
          </div>}
          <div className="schedule-actions">
            <button type="button" className="button" onClick={onClose}>予定変更を取消</button>
            <button type="button" className="button primary" onClick={onCommit} disabled={disabled}>
              {canCommit ? "✓ 確認して日程を確定" : "管理者の確認が必要"}
            </button>
          </div>
        </footer>
      </div>
    </section>
  </div>;
}
