"use client";

import { useId, useRef, useState, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { arrivalLabel } from "@/domain/mold-readiness";
import type { BomItem, PlanData } from "@/domain/planning";
import { mutateBusiness, SaveOutcomeUnknownError } from "@/lib/business/client";

export function openDatePicker(input: HTMLInputElement) {
  if (input.disabled || input.readOnly) return;
  try { input.showPicker(); } catch { input.focus(); }
}

type Props = {
  item: BomItem;
  revision: number;
  editable: boolean;
  onSaved?: (data: PlanData) => void;
};

export default function BomArrivalDate({ item, revision, editable, onSaved }: Props) {
  const router = useRouter();
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const current = item.arrivalDate ?? "";
  const [date, setDate] = useState(current);
  const [received, setReceived] = useState(false);
  const canSave = !busy && !uncertain && (received || (!!date && date !== current));
  const label = arrivalLabel(item);
  const undecided = item.arrivalStatus === "undecided";
  if (!label) return null;
  if (!editable || item.archived || item.arrivalStatus === "received") {
    return <span className={undecided ? "arrival-undecided" : undefined}> {label}</span>;
  }

  function open() {
    if (!uncertain) setError("");
    dialog.current?.showModal();
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSave) return;
    const arrivalStatus = received ? "received" : "scheduled";
    const arrivalDate = received ? null : date;
    setBusy(true);
    setError("");
    try {
      const saved = await mutateBusiness("master", revision, {
        ...item, arrivalStatus, arrivalDate,
      }, "bom");
      const updated = saved.bom?.find(bom => bom.id === item.id);
      if (!updated || updated.arrivalDate !== arrivalDate || updated.arrivalStatus !== arrivalStatus) {
        throw new SaveOutcomeUnknownError("保存結果を確認できません。再読み込みしてください。");
      }
      dialog.current?.close();
      if (onSaved) onSaved(saved);
      else startRefresh(() => router.refresh());
    } catch (cause) {
      setUncertain(cause instanceof SaveOutcomeUnknownError);
      setError(cause instanceof Error ? cause.message : "入荷状況を保存できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className={"arrival-link"+(undecided?" arrival-undecided":"")}
      aria-haspopup="dialog" aria-label={item.name+" "+label+" 入荷予定日・入荷状況を編集"}
      disabled={busy || refreshing} onClick={open}>{label}</button>
    <dialog ref={dialog} className="modal due-date-dialog arrival-dialog" aria-labelledby={titleId}
      onCancel={event=>{if(busy) event.preventDefault();}} onClose={()=>{setDate(current);setReceived(false);}}>
      <div className="panel-header">
        <h2 id={titleId}>入荷予定日・入荷状況の変更</h2>
        <button type="button" className="icon-button" aria-label="閉じる" disabled={busy} onClick={()=>dialog.current?.close()}>×</button>
      </div>
      <p><strong>{item.name}</strong>　{label}</p>
      <form onSubmit={save}>
        <label className="checkbox">
          <input type="checkbox" checked={received} disabled={busy || uncertain}
            onChange={event=>setReceived(event.target.checked)} />入荷済み
        </label>
        <label>入荷予定日
          <input type="date" required={!received} max="9999-12-31" disabled={busy || uncertain || received} value={received?"":date}
            onClick={event=>openDatePicker(event.currentTarget)} onChange={event=>setDate(event.target.value)} />
        </label>
        {received && <p className="help-text">保存すると入荷予定日をクリアし、この部品の入荷待ちを解除します。</p>}
        {error && <div role="alert" className="inline-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="button" disabled={busy} onClick={()=>dialog.current?.close()}>キャンセル</button>
          {uncertain
            ? <button type="button" className="button primary" onClick={()=>window.location.reload()}>再読み込み</button>
            : <button type="submit" className="button primary" disabled={!canSave}>{busy?"保存中…":"保存"}</button>}
        </div>
      </form>
    </dialog>
  </>;
}
