"use client";
import Link from "next/link";
import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import LogoutButton from "@/app/workspace/logout-button";
import type { PlanData } from "@/domain/planning";

const Account = createContext<{name:string; hosted:boolean} | null>(null);
export function AccountProvider({name, hosted, children}: {name:string; hosted:boolean; children:ReactNode}) {
  return <Account.Provider value={{name, hosted}}>{children}</Account.Provider>;
}

const navigation = [
  ["計画", ""], ["設備", "/equipment"], ["稼働日", "/calendar"],
  ["金型", "/products"], ["BOM", "/bom"], ["実績", "/actuals"], ["利用者", "/users"],
];

const icons = {
  edit: <path d="M15 5l4 4M4 16l-1 5 5-1L21 7a2.8 2.8 0 0 0-4-4z"/>,
  trash: <path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/>,
  schedule: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18M9 15l2 2 4-4"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/></>,
  layers: <path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>,
  planned: <><rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 8h.1M16 8h.1M8 16h.1M16 16h.1" strokeWidth="3"/></>,
  pending: <><rect x="8" y="2" width="8" height="5" rx="2"/><path d="M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 12h8M8 16h5"/></>,
  completed: <><circle cx="12" cy="12" r="10"/><path d="m7.5 12 3 3 6-6"/></>,
  warning: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 4h.01"/></>,
  overdue: <path d="M10.3 4a2 2 0 0 1 3.4 0l8 14a2 2 0 0 1-1.7 3H4a2 2 0 0 1-1.7-3zM12 9v4m0 4h.01"/>,
  account: <><circle cx="12" cy="7" r="5"/><path d="M3 22a9 9 0 0 1 18 0"/></>,
  adjust: <path d="M3 6h4m4 0h10M3 12h11m4 0h3M3 18h4m4 0h10M7 4v4m11 2v4M7 16v4"/>,
  search: <><circle cx="10.5" cy="10.5" r="7.5"/><path d="m16 16 5 5"/></>,
  list: <path d="M4 6h.1M4 12h.1M4 18h.1M9 6h11M9 12h11M9 18h11"/>,
  arrow: <path d="m9 5 7 7-7 7"/>,
};

export function BoardIcon({ name }: { name: keyof typeof icons }) {
  return <svg width="1em" height="1em" viewBox="0 0 24 24" stroke="currentColor" fill="none"
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>;
}

function Dropdown({ label, trigger, children }: { label: string; trigger: ReactNode; children: ReactNode }) {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const closeOutside = (event: Event) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node)) menu.current.open = false;
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("focusin", closeOutside);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("focusin", closeOutside);
    };
  }, []);
  return <details ref={menu} className="board-dropdown" onKeyDown={event => {
    if (event.key === "Escape" && event.currentTarget.open) {
      event.currentTarget.open = false;
      event.currentTarget.querySelector("summary")?.focus();
    }
  }}>
    <summary aria-label={label}>{trigger}</summary>
    <div className="board-options" onClick={event => {
      if (menu.current && (event.target as Element).closest("button, a")) menu.current.open = false;
    }}>{children}</div>
  </details>;
}

type HeaderProps = {
  basePath: string;
  database: boolean;
  role: "admin" | "operator";
  onRoleChange: (role: HeaderProps["role"]) => void;
  title: string;
  children: ReactNode;
};

export function AppHeader({ basePath, database = basePath !== "/demo", role, onRoleChange, active }: {
  basePath: string;
  database?: boolean;
  role: HeaderProps["role"];
  onRoleChange?: HeaderProps["onRoleChange"];
  active: string;
}) {
  const account = useContext(Account);
  const identity = [account?.name ?? (database ? "" : "デモ"), role === "admin" ? "管理者" : "一般ユーザー"].filter(Boolean).join(" ・ ");
  return (
    <header className="board-header">
      <Link className="board-logo" href={basePath}><i aria-hidden="true">K</i>KPLAN</Link>
      <nav aria-label="業務メニュー">{navigation.filter(([, path]) => path !== "/calendar" || role === "admin").map(([label, path]) =>
        <Link key={path} href={basePath + path} aria-current={path === active ? "page" : undefined}>{label}</Link>
      )}</nav>
      {!database && onRoleChange && <select aria-label="デモの操作権限" value={role}
        onChange={event => onRoleChange(event.target.value as HeaderProps["role"])}>
        <option value="admin">デモ・管理者</option><option value="operator">デモ・工程担当者</option>
      </select>}
      <Dropdown label={`アカウント　${identity}`} trigger={<>
        <BoardIcon name="account"/>
        <span role="tooltip" className="account-tooltip">{identity}</span>
      </>}>
        <strong>{identity}</strong>
        {account?.hosted && <Link href="/workspace/history" prefetch={false}>操作履歴</Link>}
        <Link href={basePath+"/bom-names"}>BOM名称リスト</Link>
        {database ? <><Link href="/workspace/readiness">運用確認</Link><LogoutButton/></> : <Link href="/login">ログイン</Link>}
      </Dropdown>
    </header>
  );
}

export function BoardHeader({ basePath, database, role, onRoleChange, title, children }: HeaderProps) {
  return <>
    <AppHeader basePath={basePath} database={database} role={role} onRoleChange={onRoleChange} active="" />
    <div className="board-title">
      <h1>{title}</h1>
      {!database && <span>デモの変更は再読み込みで消えます。</span>}
      {role === "admin" && <Dropdown label="予定を追加" trigger={<>＋ 予定を追加 <BoardIcon name="arrow"/></>}>
        {children}
      </Dropdown>}
    </div>
  </>;
}

export const summaryTitles = {
  planned: "計画中の金型",
  pending: "未着手の工程",
  completed: "完了した工程",
  warning: "型組・トライ警告",
  overdue: "納期超過の予定",
} as const;
export type SummaryKind = keyof typeof summaryTitles;

export function BoardSummary({ data, warningCount, lateCount, onSelect }: {
  data: PlanData; warningCount:number; lateCount: number; onSelect: (kind: SummaryKind) => void;
}) {
  const scheduledParts = new Set(data.tasks.map(task => task.partId));
  const molds = new Set(data.parts.filter(part => scheduledParts.has(part.id)).map(part => part.productId));
  const stats = [
    { value: data.products.filter(product => molds.has(product.id)).length, icon: "planned" },
    { value: data.tasks.filter(task => task.status === "pending").length, icon: "pending" },
    { value: data.tasks.filter(task => task.status === "completed").length, icon: "completed" },
    { value: lateCount, icon: "overdue" },
    { value: warningCount, icon: "warning" },
  ] as const;
  return <div className="summary-grid">{stats.map(stat =>
    <button className="summary-card" data-status={stat.icon} key={stat.icon}
      aria-label={summaryTitles[stat.icon] + "の一覧を表示"} onClick={() => onSelect(stat.icon)}>
      <div className="stat-icon"><BoardIcon name={stat.icon}/></div>
      <div><span>{summaryTitles[stat.icon]}</span><strong>{stat.value}<small>{stat.icon === "overdue" ? "パーツ" : "件"}</small></strong></div>
      <BoardIcon name="arrow"/>
    </button>
  )}</div>;
}
