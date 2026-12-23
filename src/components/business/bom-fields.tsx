"use client";
import { openDatePicker } from "./bom-arrival-date";
import PlateSizeFields from "./plate-size-fields";
import { useState } from "react";
import { BOM_PROCESSES, type BomItem, type Product, type BomCategory, type BomName, type ProcessDefinition } from "@/domain/planning";
import { availableBomNames } from "@/domain/bom-names";
import { DEFAULT_BOM_CATEGORIES } from "@/domain/bom-categories";

export default function BomFields({ row, products, items, categories = DEFAULT_BOM_CATEGORIES, names = [], processes = BOM_PROCESSES }: { row: Partial<BomItem>; products: Product[]; items: BomItem[]; categories?: BomCategory[]; names?: BomName[];processes?:ProcessDefinition[] }) {
  const originalCategoryId = row.categoryId ?? categories.find(category => category.kind === (row.kind ?? "part") && (category.active || Boolean(row.id)))?.id;
  const [categoryId, setCategoryId] = useState(originalCategoryId ?? "");
  const kind = categories.find(category => category.id === categoryId)?.kind ?? row.kind ?? "part";
  const [productId, setProductId] = useState(row.productId ?? products.find(item => !item.archived)?.id ?? "");
  const [name, setName] = useState(row.name ?? "");
  const [bulk,setBulk] = useState(false);
  const [procurement,setProcurement]=useState(row.procurement==="unknown"?"":row.procurement??(row.id&&!row.processes?.length?"":"internal"));
  const [arrivalStatus,setArrivalStatus]=useState(row.arrivalStatus??"scheduled");
  const [arrivalDate,setArrivalDate]=useState(row.arrivalDate??"");
  const plateCategory=categories.find(category=>category.active&&category.kind==="plate");
  const options = availableBomNames(names, items, productId, categoryId, kind, row.id);
  const legacyName = Boolean(row.id) && categoryId === originalCategoryId && row.name === name && name && !options.includes(name);
  return <>
    {!row.id&&<label className="checkbox"><input name="standardPlates" type="checkbox" checked={bulk} disabled={!plateCategory} onChange={event=>{setBulk(event.target.checked);if(event.target.checked&&plateCategory){setCategoryId(plateCategory.id);setName("");}}} />プレート一括登録（PB・PP・SB・SP・DB1・DP・DS1・DS2）</label>}
    {bulk&&<input type="hidden" name="categoryId" value={categoryId} />}
    <label>区分<select disabled={bulk} name="categoryId" value={categoryId} required onChange={event => { setCategoryId(event.target.value); setName(""); }}><option value="">区分を選択</option>{categories.filter(category => category.active || (Boolean(row.id) && category.id === originalCategoryId)).map(category => <option key={category.id} value={category.id}>{category.name}{!category.active && "（停止中）"}</option>)}</select></label>
    <input type="hidden" name="kind" value={kind} />
    {!bulk&&<label>名称<select name="name" value={name} onChange={event => setName(event.target.value)} required><option value="">名称を選択</option>{legacyName && <option value={name}>{name}（現在の登録）</option>}{options.map(item => <option key={item} value={item}>{item}</option>)}</select></label>}
    {!bulk && !options.length && !legacyName && <p role="status">選択できる名称がありません。名称リストへ登録してください。プレートは同じ金型の登録済み名称を除外します。</p>}
    <label>金型<select name="productId" value={productId} onChange={event => { setProductId(event.target.value); setName(""); }} disabled={Boolean(row.id)} required>{products.filter(item => !item.archived || item.id === row.productId).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
    {row.id && <input type="hidden" name="productId" value={productId} />}
    {bulk&&<div className="form-row" key={productId}><label>幅（mm）<input name="widthMm" type="number" min="0.1" max="10000" step="0.1" defaultValue={products.find(product=>product.id===productId)?.plateWidthMm??""} required /></label><label>長さ（mm）<input name="lengthMm" type="number" min="0.1" max="10000" step="0.1" defaultValue={products.find(product=>product.id===productId)?.plateLengthMm??""} required /></label></div>}
    {kind==="plate"&&!bulk&&<PlateSizeFields key={`${productId}-${categoryId}-${name}`} row={row} product={products.find(product=>product.id===productId)} name={name} />}
    {bulk&&<p className="help-text">各1枚、マシニング・自動研磨・ワイヤーの3工程で登録します。登録済みの同名プレートは追加しません。共通サイズは既存の共通寸法対象にも反映します。数量・個別サイズは登録後に編集できます。DS1・DS2は長さを共通のまま、幅だけ変更できます。</p>}
    {!bulk&&<label>必要数量<input name="quantity" type="number" min={1} defaultValue={row.quantity ?? 1} required /></label>}
    {!bulk&&<label>調達区分<select name="procurement" value={procurement} onChange={e=>setProcurement(e.target.value)} required>
      <option value="" disabled>調達区分を選択</option><option value="internal">社内加工</option><option value="purchase">購入品</option><option value="outsource">外注品</option>
    </select></label>}
    {!bulk && (procurement==="purchase" || procurement==="outsource") && <>
      <input type="hidden" name="arrivalStatus" value={arrivalStatus}/>
      <fieldset className="arrival-fields">
        <legend>入荷状況</legend>
        <div className="arrival-options">
          <label className="checkbox"><input type="checkbox" checked={arrivalStatus==="undecided"} onChange={e=>setArrivalStatus(e.target.checked?"undecided":"scheduled")}/>入荷日未定</label>
          <label className="checkbox"><input type="checkbox" checked={arrivalStatus==="received"} onChange={e=>setArrivalStatus(e.target.checked?"received":"scheduled")}/>入荷済み</label>
        </div>
        <label>入荷予定日<input type="date" name="arrivalDate" onClick={event=>openDatePicker(event.currentTarget)} required={arrivalStatus==="scheduled"} disabled={arrivalStatus!=="scheduled"}
          value={arrivalStatus==="scheduled"?arrivalDate:""} onChange={e=>setArrivalDate(e.target.value)}/></label>
      </fieldset>
      <p className="help-text" role="status">{arrivalStatus==="undecided"?"BOMは保存できます。型組を登録する前に、入荷予定日を入力するか入荷済みに変更してください。":arrivalStatus==="received"?"入荷済みのため、型組の開始に入荷待ちはありません。":"入荷予定日以降に型組を開始できます。"}</p>
    </>}
    {!bulk&&procurement==="internal"&&<fieldset><legend>必要工程</legend>{processes.map(item => {const mandatory=kind==="plate"&&["machining","grinding","wire"].includes(item.code);return <label className="checkbox" key={`${kind}-${item.code}`}><input name="processes" type="checkbox" value={item.code} defaultChecked={mandatory||row.processes?.includes(item.code)} disabled={mandatory||(item.active===false&&!row.processes?.includes(item.code))} />{mandatory&&<input type="hidden" name="processes" value={item.code} />}{item.name}{item.active===false&&"（停止中）"}</label>;})}</fieldset>}
    {!bulk && procurement==="internal" && kind!=="plate" && <p className="help-text">必要工程を1つ以上選択してください。</p>}
    {kind === "plate" && !bulk && procurement==="internal" && <p className="help-text">プレートはマシニング・自動研磨・ワイヤーが必須です。追加工程は必要なものを選択します。型組・トライは金型単位で別途登録します。</p>}
  </>;
}
