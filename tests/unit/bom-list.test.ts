import test from "node:test";
import assert from "node:assert/strict";
import { createDemo } from "../../src/domain/demo.ts";
import { bomList } from "../../src/domain/bom-list.ts";

test("同名の部品を金型・BOMごとにまとめ、分割しても予定数量を二重計上しない",()=>{
  const data=createDemo();
  const part=data.parts[0], item=data.bom!.find(row=>row.id===part.bomId)!;
  item.quantity=4;
  data.bom!.push({...item,id:"other",productId:"p2"});
  data.parts.push({...part,id:"split",name:"先行分",quantity:2},
    {...part,id:"hidden",quantity:1,archived:true},
    {...part,id:"separate",productId:"p2",bomId:"other"});
  const {rows}=bomList(data,undefined,false,"");
  const group=rows.find(row=>row.item.id===item.id)!;
  assert.equal(group.registered,3);
  assert.deepEqual(group.lots.map(l=>l.id),[part.id,"split"]);
  assert.equal(rows.find(row=>row.item.id==="other")!.registered,1);
  const search=bomList(data,part.productId,true,"先行分");
  assert.equal(search.rows.length,1);
  assert.equal(search.rows[0].matchedLot,true);
  assert.equal(search.rows[0].lots.length,3);
  assert.equal(search.rows[0].registered,3);
  assert.equal(search.standalone.length,0);
});

test("型組・トライ・BOM外のロットは別枠に残し、修理加工は含めない",()=>{
  const data=createDemo(),part=data.parts[0];
  data.parts.push({...part,id:"orphan",bomId:undefined},{...part,id:"repair",scope:"repair",bomId:undefined});
  const {standalone}=bomList(data,part.productId,false,"");
  assert.deepEqual(standalone.map(row=>row.id),["p1-assembly","p1-trial","orphan"]);
  data.bom!.find(b=>b.id===part.bomId)!.archived=true;
  assert.ok(bomList(data,part.productId,false,"").standalone.some(row=>row.id===part.id));
  const all=bomList(data,part.productId,true,"");
  assert.ok(!all.standalone.some(row=>row.id===part.id));
  assert.equal(all.rows.find(row=>row.item.id===part.bomId)!.registered,part.quantity);
});
