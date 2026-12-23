"use client";
import BomArrivalDate from "./bom-arrival-date";
import { procurementNames, procurementOf } from "@/domain/mold-readiness";
import { useRef, useState } from "react";
import EstimateSettingsForm from "./estimate-settings";
import LoginUserForm from "./login-user-form";
import PasswordDialog from "./password-dialog";
import { UserRoleFields } from "./user-role-fields";
import BomFields from "./bom-fields";
import {repairMoldNames} from "@/domain/wire-repairs";
import Link from "next/link";
import { AppHeader, BoardIcon } from "../planning/board-header";
import { barColors } from "../planning/process-colors";
import { CatalogPicture } from "./catalog-picture";
import { useRouter } from "next/navigation";
import { processCatalog, type PlanData, type BomItem, type Product, type Equipment, type Worker, type Part, type BomCategory, type BomName, minutesLabel, workMinutesByDay } from "@/domain/planning";
import { mutateBusiness } from "@/lib/business/client";
import { remainingQuantity } from "@/domain/business";
type Entity="process"|"product"|"bom"|"equipment"|"user"|"part"|"category"|"bomName";
type EditRow=Partial<Product&BomItem&Equipment&Worker&Part&BomCategory&BomName>;
const entityNames: Record<Entity, string> = { process: "工程", product: "金型", bom: "BOM項目", equipment: "設備", user: "利用者", part: "製作ロット", category: "区分", bomName: "BOM名称" };
const titles:Record<string,string>={products:"金型管理",bom:"BOM設定","bom-names":"BOM名称リスト",equipment:"工程管理",users:"ユーザー設定",calendar:"会社カレンダー",actuals:"作業実績"};
export default function Management({initialData,role,section,productId,basePath="/workspace",demo=false,hostedAdminId}:{hostedAdminId?:string;initialData:PlanData;role:"admin"|"operator";section:string;productId?:string;basePath?:string;demo?:boolean}){
 const [calendarMonth, setCalendarMonth] = useState(initialData.today?.slice(0, 7) ?? "");
 const calendarFileInput=useRef<HTMLInputElement>(null);const [calendarFileName,setCalendarFileName]=useState("");
 const [passwordTarget, setPasswordTarget] = useState<Worker | null>(null);
 const [registerUser,setRegisterUser]=useState(false);const [data,setData]=useState(initialData);const [error,setError]=useState("");const [notice,setNotice]=useState("");const [busy,setBusy]=useState(false);const [edit,setEdit]=useState<{entity:Entity;row:EditRow}|null>(null);const [confirmation,setConfirmation]=useState<{entity:Entity;row:EditRow;label:string}|null>(null);const [seedConfirm,setSeedConfirm]=useState(false);const [showHidden,setShowHidden]=useState(false);const [importRows,setImportRows]=useState<{date:string;working:boolean;label?:string}[]|null>(null);const router=useRouter();const writable=role==="admin"&&!demo;
 const product=data.products.find(x=>x.id===productId);const PROCESSES=processCatalog(data);
 async function save(operation:string,payload:unknown,entity?:string){setBusy(true);setError("");try{const saved=await mutateBusiness(operation,data.revision,payload,entity);setData(saved);setEdit(null);setConfirmation(null);setImportRows(null);setSeedConfirm(false);setNotice("DBに保存しました");if(entity==="user")router.refresh();}catch(cause){setError(cause instanceof Error?cause.message:"保存できませんでした");}finally{setBusy(false);}}
 async function promote(operatorId:string, form:FormData) {
   setBusy(true);
   setError("");
   try {
     const response = await fetch("/api/auth/promote", {
       method:"POST", headers:{"Content-Type":"application/json"},
       body:JSON.stringify({operatorId, expected:data.revision, name:form.get("name"),
         active:form.get("active")==="on", userId:form.get("userId"),
         password:form.get("password"), confirmation:form.get("confirmation")}),
     });
     const result = await response.json();
     if (!response.ok) throw new Error(result.error || "管理者に変更できませんでした。");
     setEdit(null);
     setNotice("IDとパスワードを設定し、管理者に変更しました。");
     router.refresh();
   } catch (cause) { setError(cause instanceof Error ? cause.message : "接続できませんでした。"); }
   finally { setBusy(false); }
 }
 function submit(event:React.FormEvent<HTMLFormElement>){event.preventDefault();if(!edit)return;const f=new FormData(event.currentTarget);const id=edit.row.id??(edit.entity==="user"?String(f.get("userId")):undefined);let payload:unknown;
  if (hostedAdminId && edit.entity === "user" && edit.row.role === "operator" && f.get("role") === "admin" && id) {
    void promote(id, f);
    return;
  }
  if(edit.entity==="bom"&&!edit.row.id&&f.get("standardPlates")==="on"){void save("master",{productId:f.get("productId"),categoryId:f.get("categoryId"),widthMm:Number(f.get("widthMm")),lengthMm:Number(f.get("lengthMm"))},"standardPlates");return;}
  if(edit.entity==="product")payload={id,name:f.get("name"),customer:f.get("customer"),dueDate:f.get("dueDate"),notes:f.get("notes"),archived:edit.row.archived??false};
  else if(edit.entity==="bom")payload={id,categoryId:f.get("categoryId"),productId:f.get("productId"),name:f.get("name"),kind:f.get("kind"),quantity:Number(f.get("quantity")),individualWidth:f.get("individualWidth")==="on",individualLength:f.get("individualLength")==="on",widthMm:f.get("widthMm")?Number(f.get("widthMm")):null,lengthMm:f.get("lengthMm")?Number(f.get("lengthMm")):null,notes:f.get("notes"),procurement:f.get("procurement"),arrivalStatus:f.get("arrivalStatus"),arrivalDate:f.get("arrivalDate")||null,processes:f.getAll("processes"),archived:edit.row.archived??false};
  else if(edit.entity==="bomName")payload={id,name:f.get("name"),categoryId:f.get("categoryId"),active:edit.row.active??true};
  else if(edit.entity==="category")payload={id,name:f.get("name"),kind:f.get("kind"),active:edit.row.active??true};
  else if(edit.entity==="process")payload={id,name:f.get("name"),active:edit.row.active??true};
  else if(edit.entity==="equipment")payload={id,name:f.get("name"),process:edit.row.process,active:edit.row.active??true};
  else if(edit.entity==="user")payload={id,name:f.get("name"),role:f.get("role"),active:f.get("active")==="on"};
  else payload={id,name:f.get("name"),quantity:edit.row.quantity,archived:edit.row.archived??false};
  void save("master",payload,edit.entity);
 }
 function buttons(entity:Entity,row:EditRow){const hidden=(entity==="process"||entity==="equipment"||entity==="category"||entity==="bomName")?row.active===false:row.archived;return <div className="row-actions"><button className="button small" disabled={!writable||busy} onClick={()=>setEdit({entity,row})}><BoardIcon name="edit"/>編集</button>{entity==="user" && hostedAdminId && writable && row.active!==false && (row.id===hostedAdminId || row.role==="operator") &&
   <button className="button small" disabled={busy} onClick={()=>setPasswordTarget(data.workers.find(w=>w.id===row.id)??null)}>
     {row.id===hostedAdminId?"パスワード変更":"パスワード設定"}
   </button>}
   {entity!=="user"&&<button className={`button small${hidden?"":" danger"}`} disabled={!writable||busy} onClick={()=>setConfirmation({entity,row,label:hidden?"再表示・再開":"削除（非表示・使用停止）"})}>{!hidden && <BoardIcon name="trash"/>}{hidden?"再表示":"削除"}</button>}</div>;}
 async function importExcel(event:React.ChangeEvent<HTMLInputElement>){const file=event.target.files?.[0];if(!file)return;setCalendarFileName(file.name);setBusy(true);setError("");try{const form=new FormData();form.set("file",file);const response=await fetch("/api/calendar-import",{method:"POST",body:form});const result=await response.json();if(!response.ok)throw new Error(result.error);setImportRows(result.days);}catch(cause){setError(cause instanceof Error?cause.message:"Excelを読み込めませんでした");}finally{setBusy(false);event.target.value="";}}
 const [search, setSearch] = useState("");
 const [showLots, setShowLots] = useState(false);
 const query = search.normalize("NFKC").trim().toLowerCase();
 const matches = (...values: (string | undefined)[]) => !query || values.some(value => value?.normalize("NFKC").toLowerCase().includes(query));
 const moldName = (id?: string) => data.products.find(p => p.id === id)?.name;
 const processInfo = (code: string) => PROCESSES.find(p => p.code === code);
 const categoryName = (id?: string) => data.categories?.find(c => c.id === id)?.name;
 const bom = (data.bom ?? []).filter(x => (!productId || x.productId === productId) && (showHidden || !x.archived) && matches(x.name, moldName(x.productId)));
 const lots = product ? data.parts.filter(x => x.productId === product.id && (showHidden || !x.archived) && matches(x.name, product.name)) : [];
 const workers = data.workers.filter(x => matches(x.name));
 const logs = query && section === "actuals" ? data.logs.filter(log => {
   const task = data.tasks.find(t => t.id === log.taskId);
   const part = data.parts.find(p => p.id === task?.partId);
   return matches(part?.scope === "repair" ? repairMoldNames(part) : moldName(part?.productId), part?.name, data.workers.find(w => w.id === log.workerId)?.name);
 }) : data.logs;
 const placeholders: Record<string, string> = {
   products: "金型名・取引先で検索", equipment: "設備名・工程名で検索", bom: "金型名・プレート・パーツ名で検索",
   "bom-names": "名称・区分で検索", users: "氏名で検索", actuals: "金型名・パーツ名・作業者で検索",
 };
 function processTag(code: string) {
   const process = processInfo(code);
   return <span className="process-chip" key={code}><i style={{backgroundColor: barColors[code] ?? process?.color}}/>{process?.name ?? code}</span>;
 }
 const products = data.products.filter(item => (showHidden || !item.archived) && matches(item.name, item.customer));
 const equipment = data.equipment.filter(item => (showHidden || item.active !== false) && matches(item.name, processInfo(item.process)?.name));
 const names = (data.bomNames ?? []).filter(item => (showHidden || item.active) && matches(item.name, categoryName(item.categoryId)));
 const calendar = Object.entries(section === "calendar" ? data.calendar : {}).sort(([a], [b]) => a.localeCompare(b));
 const months = [...new Set(calendar.map(([date]) => date.slice(0, 7)))];
 const month = months.includes(calendarMonth) ? calendarMonth : "";
 const days = calendar.filter(([date]) => date.startsWith(month));
 const counts: Record<string, number> = { products: products.length, equipment: equipment.length, bom: showLots ? lots.length : bom.length, users: workers.length, "bom-names": names.length, actuals: logs.length, calendar: days.length };
 const editTitle = edit && entityNames[edit.entity] + (edit.row.id ? "を編集" : "を登録");
 const bomPath = basePath + "/bom";
 return <>
 <AppHeader basePath={basePath} active={section === "bom-names" ? "/bom" : "/" + section} role={role} />
 <main className="management-page">
   <div className="page-heading">
     <div className="management-title">
       <h1>{titles[section]}</h1>
       {section === "bom" && <select aria-label="金型を選択" value={productId ?? ""} onChange={event => router.push(event.target.value ? bomPath + "?product=" + encodeURIComponent(event.target.value) : bomPath)}>
         <option value="">すべての金型</option>
         {data.products.filter(x => !x.archived || showHidden || x.id === productId).map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
       </select>}
       {demo && <span className="demo-note">確認用デモ</span>}
     </div>
     <div className="row-actions">
       <Link className="button" href={basePath}>← ガントへ戻る</Link>
       {section==="products"&&!productId&&<button className="button primary" disabled={!writable} onClick={()=>setEdit({entity:"product",row:{}})}>＋ 金型を登録</button>}
       {(section==="bom"||productId)&&<button className="button primary" disabled={!writable} onClick={()=>setEdit({entity:"bom",row:{productId:productId??data.products.find(x=>!x.archived)?.id,kind:"part",quantity:1,processes:["machining"]}})}>＋ BOM項目を登録</button>}
       {section==="bom-names"&&<button className="button primary" disabled={!writable||!data.bomNames} onClick={()=>setEdit({entity:"bomName",row:{categoryId:data.categories?.find(x=>x.active)?.id,active:true}})}>＋ 名称を登録</button>}
       {section==="equipment"&&<button className="button primary" disabled={!writable||busy} onClick={()=>setEdit({entity:"process",row:{}})}>＋ 工程を登録</button>}
       {section==="users"&&<button className="button primary" disabled={!writable} onClick={()=>setRegisterUser(true)}>＋ 利用者を登録</button>}
     </div>
   </div>
   {(section === "bom" || section === "bom-names") && <nav className="bom-tabs" aria-label="BOMメニュー">
     {section === "bom" ? <>
       <button aria-pressed={!showLots} onClick={() => setShowLots(false)}>必要プレート・パーツ</button>
       {product && <button aria-pressed={showLots} onClick={() => setShowLots(true)}>製作ロット</button>}
     </> : <Link href={bomPath}>必要プレート・パーツ</Link>}
     <Link href={basePath + "/bom-names"} aria-current={section === "bom-names" ? "page" : undefined}>BOM名称リスト</Link>
   </nav>}
 {error&&<div className="inline-error" role="alert">{error}</div>}{notice&&<div className="message success" role="status">{notice}</div>}{busy&&<p role="status">処理中…</p>}
 <div className="list-controls">
   {placeholders[section] && <label className="management-search"><BoardIcon name="search" />
     <input type="search" value={search} aria-label={placeholders[section]} placeholder={placeholders[section]} onChange={event => setSearch(event.target.value)} />
   </label>}

   {section === "calendar" && <label className="month-filter">表示月<select value={month} onChange={event => setCalendarMonth(event.target.value)}>
     <option value="">すべての月</option>{months.map(key => <option key={key} value={key}>{key.replace("-", "年")}月</option>)}
   </select></label>}
   {["products", "equipment", "bom-names", "bom"].includes(section) && <label className="checkbox"><input type="checkbox" checked={showHidden} onChange={e=>setShowHidden(e.target.checked)} />非表示・停止中も表示</label>}
   <strong>{section === "calendar" ? `登録日数 ${counts[section]}日` : `一覧 ${counts[section]}件`}</strong>
 </div>
 {section === "products" && !productId && <div className="entity-grid">
   {products.map(x => <article key={x.id} className="entity-card catalog-card">
     <Link className="catalog-body" href={basePath + "/mold-details/" + x.id}>
       <CatalogPicture id={x.id}/>
       <div><h2>{x.name} <BoardIcon name="arrow"/></h2>
         <dl className="card-facts">
           <div><dt>取引先</dt><dd>{x.customer || "未登録"}</dd></div>
           <div><dt>納期</dt><dd>{x.dueDate.replaceAll("-", "/")}</dd></div>
         </dl>
         {x.notes && <p>{x.notes}</p>}{x.archived && <span className="state-tag">非表示</span>}
       </div>
     </Link>
     <footer>{buttons("product", x)}<Link href={bomPath + "?product=" + x.id}>BOMを設定 →</Link></footer>
   </article>)}
 </div>}
 {product && showLots && <table className="management-table"><thead><tr><th>名称</th><th>数量</th><th>工程</th><th>操作</th></tr></thead><tbody>{lots.map(x=><tr key={x.id}><td>{x.name}{x.archived&&"（取消）"}</td><td>{x.quantity}</td><td>{x.processes?.map(code=>PROCESSES.find(p=>p.code===code)?.name).join(" → ")}</td><td>{buttons("part",x)}</td></tr>)}</tbody></table>}

 {section === "bom" && !showLots && <div className="table-scroll">
   <table className="management-table bom-table">
     <thead><tr>{!product && <th>金型</th>}<th>名称・区分</th><th>必要数量</th><th>予定登録済み</th><th>未登録</th><th>調達区分・対象工程</th><th>操作</th></tr></thead>
     <tbody>{bom.map(x => {
       const remaining = remainingQuantity(data, x.id);
       return <tr key={x.id}>
         {!product && <td>{moldName(x.productId)}</td>}
         <td><div className="bom-item"><span className={"kind-tag " + x.kind}>{categoryName(x.categoryId) ?? (x.kind === "plate" ? "プレート" : "パーツ")}</span>
           <strong>{x.name}{x.archived && "（非表示）"}{x.widthMm && x.lengthMm ? <small>{x.widthMm} × {x.lengthMm} mm</small> : null}</strong></div></td>
         <td>{x.quantity}</td><td>{x.processes.length ? x.quantity - remaining : "対象外"}</td>
         <td>{x.processes.length ? <span className={remaining > 0 ? "state-tag pending" : "state-tag done"}>{remaining}</span> : "対象外"}</td>
         <td>{procurementNames[procurementOf(x)]}{x.processes.length ? <div className="process-tags">{x.processes.map(processTag)}</div> : <div><BomArrivalDate key={data.revision} item={x} revision={data.revision} editable={writable&&!busy} onSaved={saved=>{setData(saved);setError("");setNotice(x.name+"の入荷予定日を保存しました");}} /></div>}</td>
         <td><div className="table-buttons">{buttons("bom", x)}</div></td>
       </tr>;
     })}</tbody>
   </table>
 </div>}
 {product && <section className="entity-card bom-product"><div><h2>金型情報</h2><p>{product.customer} / 納期 {product.dueDate}</p>{product.notes && <p>{product.notes}</p>}</div>{buttons("product",product)}<div className="row-actions"><Link href={`${basePath}/mold-details/${product.id}`}>金型詳細へ</Link><Link href={`${basePath}/bom`}>すべての金型のBOMを表示</Link></div></section>}
 {section==="bom"&&<EstimateSettingsForm key={data.revision} data={data} disabled={!writable||busy} onSave={value=>void save("master",value,"estimates")} />}
 {section === "equipment" && <div className="entity-grid">
   {equipment.map(x => <article className="entity-card catalog-card machine-card" key={x.id} style={{ borderTopColor: barColors[x.process] ?? processInfo(x.process)?.color }}>
     <Link className="catalog-body" href={basePath + "/machines/" + x.id}>
       <CatalogPicture id={x.id} process={x.process}/>
       <div><h2>{x.name}</h2>{processTag(x.process)}{x.active === false && <span className="state-tag">停止中</span>}</div>
     </Link>
     <footer>{buttons(x.process === "custom_" + x.id ? "process" : "equipment", x)}<Link href={basePath + "/machines/" + x.id}>加工予定・加工順 →</Link></footer>
   </article>)}
 </div>}
 {section==="users"&&<><p className="help-text">{hostedAdminId?"一般ユーザーは氏名だけで登録できます。管理者に変更するには「編集」で役割を変更し、IDとパスワードを設定してください。":"利用者の氏名・役割・利用可否を確認できます。"}</p><table className="management-table"><thead><tr><th>氏名</th><th>役割</th><th>利用可否</th><th>操作</th></tr></thead><tbody>{workers.map(x=><tr key={x.id}><td><span className="staff-icon"><BoardIcon name="account"/></span><strong>{x.name}</strong></td><td>{x.role==="admin"?"管理者":"一般ユーザー"}</td><td><span className={x.active===false?"state-tag":"state-tag enabled"}>{x.active===false?"停止":"有効"}</span></td><td>{buttons("user",x)}</td></tr>)}</tbody></table></>}
 {section==="bom-names"&&<>{!data.bomNames&&<p role="alert">BOM名称リストの追加SQLを適用してください。</p>}<p className="help-text">区分ごとにBOMで選択する名称候補を登録します。既存BOMの名称は自動変更しません。</p><table className="management-table"><thead><tr><th>区分</th><th>名称</th><th>利用可否</th><th>操作</th></tr></thead><tbody>{names.map(x=><tr key={x.id}><td>{data.categories?.find(c=>c.id===x.categoryId)?.name}</td><td>{x.name}</td><td><span className={x.active?"state-tag enabled":"state-tag"}>{x.active?"有効":"停止"}</span></td><td>{buttons("bomName",x)}</td></tr>)}</tbody></table></>}{section==="calendar"&&<><section className="entity-card"><h2>Excel取り込み</h2><p>月別の会社カレンダー（休日を枠線で囲む形式）、または「日付」「稼働日」の一覧を読み込めます。月別形式はファイル名に対象年を入れてください（例：2026カレンダー.xlsx）。年間の稼働・休日合計を照合し、確認してから保存します。</p><a className="button" href="/api/calendar-import">Excelテンプレートを取得</a><div className="calendar-file-picker"><input ref={calendarFileInput} type="file" accept=".xlsx" hidden aria-label="会社カレンダーのExcelファイル" disabled={!writable||busy} onChange={importExcel} /><button type="button" className="button primary" disabled={!writable||busy} onClick={()=>calendarFileInput.current?.click()}>Excelファイルを選択</button><div className="calendar-file-info" aria-live="polite"><strong>{calendarFileName||"ファイルが選択されていません"}</strong><span>Excel形式（.xlsx）・1MB以内</span></div></div></section><table className="management-table"><thead><tr><th>日付</th><th>稼働日</th><th>操作</th></tr></thead><tbody>{days.map(([date,working])=><tr key={date} className={working ? undefined : "holiday-row"}><td>{date}</td><td><span className={working?"state-tag enabled":"state-tag holiday"}>{working?"稼働":"休日"}</span></td><td><button className="button small" disabled={!writable||busy} onClick={()=>void save("master",{days:[{date,working:!working}]},"calendar")}>{working?"休日に変更":"稼働日に変更"}</button></td></tr>)}</tbody></table></>}
 {section==="actuals"&&<table className="management-table"><thead><tr><th>金型・パーツ</th><th>作業者</th><th>開始〜終了</th><th>日別作業時間</th><th>操作</th></tr></thead><tbody>{logs.map(x=>{const task=data.tasks.find(t=>t.id===x.taskId);const part=data.parts.find(p=>p.id===task?.partId);return <tr key={x.id}><td>{part?.scope==="repair"?repairMoldNames(part):data.products.find(p=>p.id===part?.productId)?.name} / {part?.name}</td><td>{data.workers.find(w=>w.id===x.workerId)?.name}</td><td>{new Date(x.start).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})}〜{new Date(x.end).toLocaleString("ja-JP",{timeZone:"Asia/Tokyo"})}</td><td><strong>記録 {minutesLabel(x.overrideMinutes??x.calculatedMinutes)}</strong>{x.overrideMinutes!==undefined&&<div>自動計算 {minutesLabel(x.calculatedMinutes)} / 修正理由：{x.reason||"なし"}</div>}<details className="actual-breakdown"><summary>日別の内訳</summary>{workMinutesByDay(x).map(day=><div key={day.date}>{day.date} / {minutesLabel(day.minutes)}</div>)}</details></td><td><Link className="button small" href={basePath}>ガントから編集</Link><button className="button small danger" disabled={!writable||busy} onClick={()=>setConfirmation({entity:"part",row:{id:x.id},label:"実績を削除"})}>削除</button></td></tr>;})}</tbody></table>}
 {counts[section] === 0 && <p className="list-empty">{section === "calendar" ? "登録されている稼働日・休日はありません。" : "表示するデータはありません。"}</p>}
 {!demo&&role==="admin"&&<details className="setup-tools"><summary>初期セットアップ・テストデータ</summary><p>既存データを消さず、テスト金型・BOM・設備・カレンダーを追加します。BOMから予定を登録して操作できます。</p><button className="button" disabled={busy} onClick={()=>setSeedConfirm(true)}>テストデータを登録</button></details>}
 {passwordTarget && hostedAdminId && <PasswordDialog name={passwordTarget.name}
    operatorId={passwordTarget.id===hostedAdminId?undefined:passwordTarget.id}
    onClose={saved=>{if(saved)setNotice(passwordTarget.name+"さんのパスワードを設定しました。");setPasswordTarget(null);}}/>}
 {registerUser&&<div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="利用者を登録"><div className="panel-header"><h2>{hostedAdminId?"一般ユーザーを登録":"ログインユーザーを登録"}</h2><button className="icon-button" aria-label="閉じる" onClick={()=>setRegisterUser(false)}>×</button></div><LoginUserForm nameOnly={!!hostedAdminId} revision={data.revision} onSaved={()=>{setRegisterUser(false);router.refresh();}} /></section></div>}
 {edit&&<div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label={editTitle ?? undefined}><div className="panel-header"><h2>{editTitle}</h2><button className="icon-button" onClick={()=>setEdit(null)} aria-label="閉じる">×</button></div>{error&&<div className="inline-error" role="alert">{error}</div>}<form onSubmit={submit}>{edit.entity!=="bom"&&edit.entity!=="bomName"&&<label>名称<input name="name" defaultValue={edit.row.name??""} required maxLength={120} /></label>}{edit.entity==="product"&&<><label>取引先<input name="customer" defaultValue={edit.row.customer??""} maxLength={120} /></label><label>納期<input name="dueDate" type="date" defaultValue={edit.row.dueDate??""} required /></label></>}{edit.entity==="bom"&&<BomFields row={edit.row} products={data.products} items={data.bom??[]} categories={data.categories} names={data.bomNames} processes={PROCESSES.filter(item=>!["assembly","trial"].includes(item.code))} />}{["product","bom"].includes(edit.entity)&&<label>備考<textarea name="notes" defaultValue={edit.row.notes??""} maxLength={2000} /></label>}{edit.entity==="bomName"&&<><label>区分<select name="categoryId" defaultValue={edit.row.categoryId} required disabled={Boolean(edit.row.id)}>{data.categories?.filter(x=>x.active||x.id===edit.row.categoryId).map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select></label>{edit.row.id&&<input type="hidden" name="categoryId" value={edit.row.categoryId} />}<label>名称<input name="name" defaultValue={edit.row.name??""} required maxLength={120} /></label></>}{edit.entity==="category"&&<label>入力形式<select name="kind" defaultValue={edit.row.kind??"part"}><option value="plate">プレート型（名称選択・全3加工工程）</option><option value="part">パーツ型（名称自由入力・必要工程選択）</option></select></label>}{edit.entity==="user"&&<UserRoleFields role={edit.row.role??"operator"} active={edit.row.active!==false} hosted={!!hostedAdminId}/>} <div className="modal-actions"><button type="button" className="button" onClick={()=>setEdit(null)}>取消</button><button className="button primary" disabled={busy}>保存</button></div></form></section></div>}
 {(confirmation||seedConfirm)&&<div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="操作の確認"><h2>{confirmation?.label??"テストデータを追加"}しますか？</h2><p>削除は履歴を残します。未着手ロットの取消は数量枠を戻します。</p>{error&&<div className="inline-error">{error}</div>}<div className="modal-actions"><button className="button" onClick={()=>{setConfirmation(null);setSeedConfirm(false);}}>取消</button><button className="button primary" disabled={busy} onClick={()=>{if(seedConfirm)void save("seed",{});else if(confirmation?.label==="実績を削除")void save("deleteActual",{id:confirmation.row.id});else if(confirmation){const {entity,row}=confirmation;void save("master",entity==="bomName"?{id:row.id,categoryId:row.categoryId,name:row.name,active:row.active===false}:entity==="category"?{id:row.id,name:row.name,kind:row.kind,active:row.active===false}:entity==="process"?{id:row.id,name:row.name,active:row.active===false}:entity==="equipment"?{id:row.id,name:row.name,process:row.process,active:row.active===false}: {...row,archived:!row.archived},entity);}}}>確認して実行</button></div></section></div>}
 {importRows&&<div className="modal-overlay"><section className="modal" role="dialog" aria-modal="true" aria-label="カレンダー取り込み確認"><h2>{importRows.length}日の設定を取り込み</h2><p>対象期間：{importRows[0]?.date} ～ {importRows.at(-1)?.date}</p>{[...new Set(importRows.map(row=>row.date.slice(0,4)))].map(year=>{const rows=importRows.filter(row=>row.date.startsWith(year));return <p key={year}>{year}年：{rows.length}日分 / 稼働 {rows.filter(row=>row.working).length}日 / 休日 {rows.filter(row=>!row.working).length}日</p>;})}<p>同じ日付の設定を上書きします。取り込み後、ガントで再計算と確認を行ってください。</p><div className="import-preview">{importRows.map(x=><div key={x.date}>{x.date}：{x.working?"稼働":"休日"}</div>)}</div>{error&&<div className="inline-error">{error}</div>}<div className="modal-actions"><button className="button" onClick={()=>setImportRows(null)}>取消</button><button className="button primary" disabled={busy} onClick={()=>void save("master",{days:importRows},"calendar")}>確認して保存</button></div></section></div>}
 </main></>;
}
