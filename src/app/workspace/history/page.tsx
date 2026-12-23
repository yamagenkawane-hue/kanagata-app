import Link from "next/link";
import { redirect } from "next/navigation";
import { AccountProvider, AppHeader } from "@/components/planning/board-header";
import { businessContext, BusinessError } from "@/lib/business/server";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
import { localInput, PROCESSES } from "@/domain/planning";
import styles from "./history.module.css";

export const dynamic = "force-dynamic";
const pageSize = 50;
const categories: Record<string,string> = {
  tasks:"工程予定", work_logs:"作業実績", profiles:"利用者", products:"金型", parts:"製作ロット",
  machine_maintenance:"機械メンテナンス", equipment:"設備", calendar_days:"会社カレンダー", process_definitions:"工程", wire_repair_items:"修理部品",
  estimate_settings:"概算時間", bom_items:"BOM", bom_categories:"BOM区分", bom_names:"BOM名称",
  company_breaks:"休憩", company_settings:"勤務設定", password:"パスワード",
};
const labels: Record<string,string> = {
  name:"名称", display_name:"氏名", role:"権限", is_active:"利用可否", is_deleted:"削除済み",
  is_archived:"非表示", customer_name:"取引先", due_date:"納期", notes:"備考", date:"日付", label:"名称",
  is_working:"稼働日", kind:"種類", quantity:"数量", width_mm:"幅 (mm)", length_mm:"長さ (mm)",
  plate_width_mm:"共通幅 (mm)", plate_length_mm:"共通長さ (mm)", individual_width:"個別の幅",individual_length:"個別の長さ",
  procurement:"調達区分",arrival_date:"入荷予定日",arrival_status:"入荷状況",processes:"必要工程",required_processes:"必要工程", drawing_number:"図番", scope:"対象", value:"設定値",
  process_code:"工程", equipment_id:"機械", worker_id:"作業者", assignee_id:"担当者", press_no:"使用プレスNo",
  duration_minutes:"所要時間 (分)", requested_start:"開始可能日時", planned_start:"予定開始", planned_end:"予定終了",
  actual_start:"実績開始", actual_end:"実績終了", priority_order:"加工順", status:"状態", allow_break_run:"休憩中稼働",
  allow_overnight:"夜間稼働", is_fixed:"固定", is_manual_override:"手動配置", start_at:"開始", end_at:"終了",
  calculated_minutes:"作業時間 (分)",override_minutes:"修正時間 (分)",override_reason:"修正理由",
  category_id:"区分",product_id:"金型",mold_id:"金型",mold_name:"金型名",position:"明細番号",
  work_start:"始業",work_end:"終業",start_time:"開始",end_time:"終了",sort_order:"表示順",
};
const terms: Record<string,string> = {scheduled:"入荷予定日確定",undecided:"入荷日未定",received:"入荷済み",internal:"社内加工",purchase:"購入品",outsource:"外注品",unknown:"調達区分未設定",admin:"管理者",operator:"一般ユーザー",pending:"未着手",running:"作業中",
  completed:"完了",plate:"プレート",part:"パーツ",mold:"金型",repair:"修理",...Object.fromEntries(PROCESSES.map(p=>[p.code,p.name]))};
type Fields = Record<string,unknown>;
type Entry = { id:string; created_at:string; entity_type:string; before_data:Fields|null;
  after_data:{actor:string;label:string;operator?:boolean;action:string;values:Fields|null} };

function display(field:string,value:unknown, names:Map<string,string>):string {
  if (value == null || value === "") return "—";
  if (Array.isArray(value)) return value.map(v=>display(field,v,names)).join("、") || "なし";
  if (typeof value === "boolean") return value ? "はい" : "いいえ";
  if (typeof value === "object") return JSON.stringify(value);
  const raw = String(value);
  if (/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(raw) && Number.isFinite(Date.parse(raw))) return localInput(raw).replace("T"," ");
  if (field.endsWith("_id")) return names.get(raw) ?? raw;
  return ["arrival_status","procurement","role","status","process_code","processes","required_processes","kind","scope"].includes(field) && Object.hasOwn(terms,raw) ? terms[raw] : raw;
}

export default async function History({searchParams}:{searchParams:Promise<{page?:string}>}) {
  const context = await businessContext().catch(cause => {
    if (cause instanceof BusinessError && cause.status===401) redirect("/login");
    throw cause;
  });
  if (process.env.DATABASE_URL || (context.role !== "admin" && context.role !== "operator")) redirect("/workspace");
  const requested = Number((await searchParams).page);
  const page = Number.isSafeInteger(requested) && requested>0 && requested<=1000000 ? requested : 1;
  const offset = (page-1)*pageSize;
  // businessContext validates both name and password sessions. Operators have no
  // direct DB access to change_logs. Keep this read limited to the history page.
  const db = context.role === "operator" ? createSupabaseAdmin() : context.hosted;
  if (!db) redirect("/workspace");
  const [logs,people,machines,products,categoriesList] = await Promise.all([
    db.from("change_logs").select("id,created_at,entity_type,before_data,after_data")
      .like("entity_type","history:%").order("created_at",{ascending:false}).order("id",{ascending:false}).range(offset,offset+pageSize),
    db.from("profiles").select("user_id,display_name"), db.from("equipment").select("id,name"),
    db.from("products").select("id,name"), db.from("bom_categories").select("id,name"),
  ]);
  const names = new Map<string,string>();
  for (const person of people.data??[]) names.set(person.user_id,person.display_name);
  for (const item of [...machines.data??[],...products.data??[],...categoriesList.data??[]]) names.set(item.id,item.name);
  const rows = (logs.data??[]) as Entry[];
  return <AccountProvider name={context.name} hosted>
    <AppHeader role={context.role} basePath="/workspace" active="/history"/>
    <main className={`management-page ${styles.history}`}>
      <div className="page-heading"><h1>操作履歴</h1><Link className="button" href="/workspace">← ガントへ戻る</Link></div>
      <p>履歴機能の追加後に保存された全員の操作を、新しい順に表示します。日時は日本時間です。</p>
      {logs.error ? <p role="alert">履歴を取得できませんでした。再読み込みしてください。</p> :
        <table className="management-table"><thead><tr>
          <th>日時</th><th>操作者</th><th>操作</th><th>対象</th><th>内容</th>
        </tr></thead><tbody>
          {!rows.length && <tr><td colSpan={5}>このページに操作履歴はありません。</td></tr>}
          {rows.slice(0,pageSize).map(row=>{
            const kind = row.entity_type.slice("history:".length);
            const detail = row.after_data;
            const before = row.before_data ?? {};
            const after = detail.values ?? {};
            const keys = Object.keys(labels).filter(key => JSON.stringify(before[key])!==JSON.stringify(after[key]));
            return <tr key={row.id}>
              <td><time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo",hour12:false})}</time></td>
              <td>{detail.actor}{detail.operator && <small>名前ログイン</small>}</td>
              <td><span className={styles.action} data-action={detail.action}>{detail.action}</span></td>
              <td><b>{categories[kind]??kind}</b><small>{detail.label.split(" / ").map(t=>Object.hasOwn(terms,t)?terms[t]:t).join(" / ")}</small></td>
              <td>{kind==="password" ? "パスワードを設定・変更" : <details>
                <summary>{keys.slice(0,3).map(k=>labels[k]).join("、") || "詳細"}{keys.length>3 && ` ほか${keys.length-3}項目`}</summary>
                {keys.map(key=><div key={key}><b>{labels[key]}</b>　{display(key,before[key],names)} → {display(key,after[key],names)}</div>)}
              </details>}</td>
            </tr>;
          })}
        </tbody></table>}
      <nav aria-label="履歴のページ">
        {page>1 && <Link className="button" href={`/workspace/history?page=${page-1}`}>前へ</Link>}
        <span>{page} ページ</span>
        {rows.length>pageSize && <Link className="button" href={`/workspace/history?page=${page+1}`}>次へ</Link>}
      </nav>
    </main>
  </AccountProvider>;
}
