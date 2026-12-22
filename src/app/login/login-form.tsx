"use client";

import Link from "next/link";
import { useState } from "react";
import type { OperatorChoice } from "@/lib/supabase/operator";
import styles from "./login.module.css";

const icons = {
  person: <><circle cx="12" cy="7" r="4"/><path d="M4 21a8 8 0 0 1 16 0Z"/></>,
  shield: <path d="m12 2 9 4v5c0 5-5 10-9 11-4-1-9-6-9-11V6Z"/>,
  lock: <><rect x="4" y="10" width="16" height="12" rx="2"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 5v2"/></>,
  eye: <><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></>,
  info: <><circle cx="12" cy="12" r="10"/><path d="M12 11v6m0-10v.3"/></>,
  arrow: <path d="M3 12h18m-7-7 7 7-7 7"/>,
  down: <path d="m6 9 6 6 6-6"/>,
};

function Icon({ name }: { name: keyof typeof icons }) {
  return <svg aria-hidden="true" width="1em" height="1em" viewBox="0 0 24 24" stroke="currentColor"
    strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round">{icons[name]}</svg>;
}

export default function LoginForm({ configured, choices, allowNames, listError, changed }: {
  configured: boolean; choices: OperatorChoice[]; allowNames: boolean; listError: boolean; changed: boolean;
}) {
  const [admin, setAdmin] = useState(changed || !choices.length);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  function switchMode(value: boolean) {
    setError(""); setVisible(false); setAdmin(value);
  }
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const body = admin ? { userId: form.get("userId"), password: form.get("password") }
        : { mode: "operator", id: form.get("id") };
      const response = await fetch("/api/auth/login", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "ログインに失敗しました。");
      window.location.replace(result.demo === true ? "/demo" : "/workspace");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "接続できませんでした。");
      setBusy(false);
    }
  }

  return <main className={styles.screen}>
    <section className={styles.card}>
      <div className={styles.logo}><i aria-hidden="true">K</i>KPLAN</div>
      <h1>金型生産管理システム</h1>
      {allowNames && <div className={styles.tabs} role="group" aria-label="ログイン方法">
        <button type="button" aria-pressed={!admin} disabled={busy} onClick={() => switchMode(false)}>
          <Icon name="person"/>一般ユーザー
        </button>
        <button type="button" aria-pressed={admin} disabled={busy} onClick={() => switchMode(true)}>
          <Icon name="shield"/>管理者
        </button>
      </div>}
      {changed && admin && <p className={styles.note} role="status">変更しました。新しいパスワードでログインしてください。</p>}
      {listError && <p role="alert" className="inline-error">担当者一覧を取得できません。画面を更新するか、IDでログインしてください。</p>}
      {!configured && <p className={styles.note}>接続設定が未完了です。デモは admin / admin で利用できます。</p>}
      <form onSubmit={submit} key={admin ? "password" : "name"}>
        {admin ? <>
          <label>ユーザーID
            <span className={styles.field}><Icon name="person"/>
              <input name="userId" autoComplete="username" autoCapitalize="none" spellCheck={false} required minLength={3} maxLength={32}/>
            </span>
          </label>
          <div>
            <label htmlFor="password">パスワード</label>
            <span className={styles.field}><Icon name="lock"/>
              <input id="password" type={visible ? "text" : "password"} name="password" autoComplete="current-password" required maxLength={1024}/>
              <button type="button" aria-label={visible ? "パスワードを隠す" : "パスワードを表示"} aria-pressed={visible}
                onClick={() => setVisible(!visible)}><Icon name="eye"/></button>
            </span>
          </div>
        </> : <>
          <label>担当者名
            <span className={styles.field}><Icon name="person"/>
              <select name="id" required defaultValue="">
                <option value="" disabled>名前を選択してください</option>
                {choices.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>
              <Icon name="down"/>
            </span>
          </label>
          <p className={styles.note}><Icon name="info"/>一般ユーザー権限でログインします。</p>
        </>}
        {error && <div className="inline-error" role="alert">{error}</div>}
        <button className={styles.submit} type="submit" disabled={busy || (!admin && !choices.length)}>
          {busy ? "ログイン中…" : "ログイン"} <Icon name="arrow"/>
        </button>
      </form>
      {!choices.length && <Link className={styles.setup} href="/setup">初回のみ：管理者を登録</Link>}
    </section>
  </main>;
}
