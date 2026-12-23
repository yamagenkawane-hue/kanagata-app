"use client";

import { useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { Product } from "@/domain/planning";
import { mutateBusiness, SaveOutcomeUnknownError } from "@/lib/business/client";

export default function MoldDueDate({ product, revision, demo }: {
  product: Product; revision: number; demo: boolean;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [snapshot, setSnapshot] = useState({ product, revision });
  const current = snapshot.product.dueDate;
  const [date, setDate] = useState(current);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const unchanged = !date || current === date;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || unchanged || uncertain) return;
    setBusy(true);
    setError("");
    try {
      if (demo) {
        setSnapshot({ product: { ...product, dueDate: date }, revision });
      } else {
        const { id, name, customer, notes, archived = false } = snapshot.product;
        const saved = await mutateBusiness("master", snapshot.revision, { id, name, customer, notes, archived, dueDate: date }, "product");
        const updated = saved.products.find(item => item.id === id);
        if (!updated || updated.dueDate !== date) {
          throw new SaveOutcomeUnknownError("納期の保存結果を確認できません。再読み込みしてください。");
        }
        setSnapshot({ product: updated, revision: saved.revision });
        router.refresh();
      }
      dialog.current?.close();
    } catch (cause) {
      setUncertain(cause instanceof SaveOutcomeUnknownError);
      setError(cause instanceof Error ? cause.message : "納期を変更できませんでした。");
    } finally {
      setBusy(false);
    }
  }

  return <>
    <div className="mold-due-date">
      <time dateTime={current} aria-live="polite">{current.replaceAll("-", "/")}</time>
      <button type="button" className="button small" aria-haspopup="dialog" onClick={() => {
        setDate(current);
        if (!uncertain) setError("");
        dialog.current?.showModal();
      }}>納期を変更</button>
    </div>
    <dialog className="modal due-date-dialog" ref={dialog} aria-labelledby="due-date-title"
      onCancel={event => { if (busy) event.preventDefault(); }}>
      <div className="panel-header">
        <h2 id="due-date-title">金型納期の変更</h2>
        <button type="button" className="icon-button" aria-label="閉じる" disabled={busy} onClick={() => dialog.current?.close()}>×</button>
      </div>
      <p><strong>{snapshot.product.name}</strong>　現在の納期　{current.replaceAll("-", "/")}</p>
      <form onSubmit={save}>
        <label>新しい納期
          <input type="date" required value={date} max="9999-12-31" disabled={busy || uncertain}
            onChange={event => setDate(event.target.value)} />
        </label>
        <p className="help-text">工程の開始・終了日時は変更しません。{demo && "デモではこの画面内だけに反映されます。"}</p>
        {error && <div role="alert" className="inline-error">{error}</div>}
        <div className="modal-actions">
          <button type="button" className="button" disabled={busy} onClick={() => dialog.current?.close()}>キャンセル</button>
          {uncertain
            ? <button type="button" className="button primary" onClick={() => window.location.reload()}>再読み込み</button>
            : <button type="submit" className="button primary" disabled={busy || unchanged}>{busy ? "保存中…" : "保存"}</button>}
        </div>
      </form>
    </dialog>
  </>;
}
