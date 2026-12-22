"use client";

import { useEffect, useRef, useState } from "react";
import { passwordChangeSchema } from "@/domain/password-change";

export default function PasswordDialog({ name, operatorId, onClose }: {
  name: string; operatorId?: string; onClose: (saved: boolean) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    const parsed = passwordChangeSchema.safeParse({ ...fields, operatorId });
    if (!parsed.success) { setError(parsed.error.issues[0].message); return; }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/auth/password", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parsed.data),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "変更できませんでした。");
      if (!operatorId) window.location.replace("/login?changed=1");
      else onClose(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "接続できませんでした。");
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="modal password-dialog" aria-labelledby="password-title"
    onCancel={event => { event.preventDefault(); if (!busy) onClose(false); }}>
    <div className="panel-header">
      <h2 id="password-title">{operatorId ? "一般ユーザーのパスワード設定" : "自分のパスワード変更"}</h2>
      <button className="icon-button" aria-label="閉じる" disabled={busy} onClick={() => onClose(false)}>×</button>
    </div>
    <p>対象者　<strong>{name}</strong></p>
    <form onSubmit={submit}>
      <label>管理者ご本人の現在のパスワード
        <input name="currentPassword" type="password" required maxLength={1024} autoComplete="current-password"/>
      </label>
      <label>新しいパスワード（8文字以上）
        <input name="newPassword" type="password" required minLength={8} maxLength={128} autoComplete="new-password"/>
      </label>
      <label>新しいパスワード（確認）
        <input name="confirmation" type="password" required minLength={8} maxLength={128} autoComplete="new-password"/>
      </label>
      <p className="help-text">{operatorId ? "設定後も名前を選んでログインできます。" : "変更後は新しいパスワードで再ログインしてください。"}</p>
      {error && <div className="inline-error" role="alert">{error}</div>}
      <button className="button primary full-width" disabled={busy}>{busy ? "保存中…" : operatorId ? "パスワードを設定" : "パスワードを変更"}</button>
    </form>
  </dialog>;
}
