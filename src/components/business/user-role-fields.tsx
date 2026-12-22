"use client";

import { useState } from "react";

export function UserRoleFields({role, active, hosted}: {
  role: "admin" | "operator"; active: boolean; hosted: boolean;
}) {
  const [selected, setSelected] = useState<string>(role);
  return <>
    <label>役割
      <select name="role" value={selected} onChange={event => setSelected(event.target.value)}>
        <option value="operator">一般ユーザー</option>
        <option value="admin">管理者</option>
      </select>
    </label>
    {hosted && role === "operator" && selected === "admin" && <>
      <label>管理者用ユーザーID（半角英数字・_・-、3〜32文字）
        <input name="userId" required minLength={3} maxLength={32} pattern="[a-zA-Z0-9][a-zA-Z0-9_\-]*"
          autoComplete="off" autoCapitalize="none" spellCheck={false}/>
      </label>
      <label>管理者用パスワード（8文字以上）
        <input name="password" type="password" required minLength={8} maxLength={128} autoComplete="new-password"/>
      </label>
      <label>パスワードの確認
        <input name="confirmation" type="password" required minLength={8} maxLength={128} autoComplete="new-password"/>
      </label>
    </>}
    <label className="checkbox"><input name="active" type="checkbox" defaultChecked={active}/>利用を有効にする</label>
  </>;
}
