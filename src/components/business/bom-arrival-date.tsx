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
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const current = item.arrivalDate ?? "";
  const [date, setDate] = useState(current);
  const label = arrivalLabel(item);
  const undecided = item.arrivalStatus === "undecided";
  if (!label) return null;
  if (!editable || item.archived || item.arrivalStatus === "received") {
    return <span className={undecided ? "arrival-undecided" : undefined}> {label}</span>;
  }

  function open() {
    if (!uncertain) setError("");
    dialog.current?.showModal();
    if (input.current && !uncertain) openDatePicker(input.current);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || uncertain || !date || date === current) return;
    setBusy(true);
    setError("");
    try {
      const saved = await mutateBusiness("master", revision, {
        ...item, arrivalStatus: "scheduled", arrivalDate: date,
      }, "bom");
      const updated = saved.bom?.find(bom => bom.id === item.id);
      if (updated?.arrivalDate !== date || updated.arrivalStatus !== "scheduled") {
        throw new SaveOutcomeUnknownError("保存結果を確認できません。再読み込みしてください。");
      }
      dialog.current?.close();
      if (onSaved) onSaved(saved);
      else startRefresh(() => router.refresh());
    } catch (cause) {
      setUncertain(cause instanceof SaveOutcomeUnknownError);
      setError(cause instanceof Error ? cause.message : "入荷予定日を保存できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <button type="button" className={"arrival-link"+(undecided?" arrival-undecided":"")}
      aria-haspopup="dialog" aria-label={item.name+" "+label+" 入荷予定日を編集"}
      disabled={busy || refreshing} onClick={open}>{label}</button>
    <dialog ref={dialog} className="modal due-date-dialog arrival-dialog" aria-labelledby={titleId}
      onCancel={event=>{if(busy) event.preventDefault();}} onClose={()=>setDate(current)}>
      <div className="panel-header">
        <h2 id={titleId}>入荷予定日を{undecided?"登録":"変更"}</h2>
        <button type="button" className="icon-button" aria-label="閉じる" disabled={busy} onClick={()=>dialog.current?.close()}>×</button>
      </div>
      <p><strong>{item.name}</strong>　{label}</p>
      <form onSubmit={save}>
        <label>入荷予定日
          <input ref={input} type="date" required max="9999-12-31" disabled={busy || uncertain} value={date}
            onClick={event=>openDatePicker(event.currentTarget)} onChange={event=>setDate(event.target.value)} />
        </label>
        {error && <div role="alert" className="inline-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="button" disabled={busy} onClick={()=>dialog.current?.close()}>キャンセル</button>
          {uncertain
            ? <button type="button" className="button primary" onClick={()=>window.location.reload()}>再読み込み</button>
            : <button type="submit" className="button primary" disabled={busy || !date || date===current}>{busy?"保存中…":"保存"}</button>}
        </div>
      </form>
    </dialog>
  </>;
}
