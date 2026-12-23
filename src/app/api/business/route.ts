import { checkPlanStarts } from "@/domain/start-limit";
import { maintenanceSchema, previewMaintenance } from "@/domain/maintenance";
import { NextResponse } from "next/server";
import { z } from "zod";
import { boundedBody, sameOrigin } from "@/lib/business/http";
import { actualSchema, masterSchemas, planSchema } from "@/domain/business";
import { businessContext, BusinessError, readPlanning } from "@/lib/business/server";
import { validatePlate } from "@/domain/plates";
import { processCatalog } from "@/domain/planning";
import { activePlan } from "@/domain/business";
import { resolveMachineOverlap } from "@/domain/resolve-machine-overlap";
import { dragSchema, replayDrags } from "@/domain/drag-schedule";
import { createSupabaseAdmin } from "@/lib/supabase/admin";
const headers={"Cache-Control":"private, no-store"};
function errorResponse(cause:unknown){
 if(cause instanceof z.ZodError) return NextResponse.json({error:cause.issues.map(x=>x.message).join(" / ")},{status:400,headers});
 if(cause instanceof BusinessError) return NextResponse.json({error:cause.message},{status:cause.status,headers});
 return NextResponse.json({error:"処理に失敗しました。接続と入力を確認してください"},{status:500,headers});
}
export async function GET(){try{const context=await businessContext();return NextResponse.json({data:await readPlanning(context.client),role:context.role,userId:context.userId},{headers});}catch(cause){return errorResponse(cause);}}
export async function POST(request:Request){
 try{
  if(!sameOrigin(request)) throw new BusinessError("許可されていない要求です",403);
  let raw:string;try{raw=new TextDecoder().decode(await boundedBody(request,5_000_000));}catch{throw new BusinessError("送信データが大きすぎます",413);}
  let parsed:unknown;try{parsed=JSON.parse(raw);}catch{throw new BusinessError("JSONの形式が不正です");}
  const input=z.object({operation:z.enum(["master","plan","actual","deleteActual","seed","resolveOverlap","drag","maintenance"]),expected:z.number().int().positive(),entity:z.string().optional(),payload:z.unknown(),acceptOverlap:z.boolean().optional()}).parse(parsed);
  const context=await businessContext();
  if (input.operation === "maintenance") {
    const payload=maintenanceSchema.parse(input.payload);
    const snapshot=await readPlanning(context.client);
    if(snapshot.revision!==input.expected)throw new BusinessError("他の利用者が更新しました。再読み込みしてください。",409);
    let changes;
    try { changes=previewMaintenance(activePlan(snapshot),payload,Date.now()).changes; }
    catch(cause){throw new BusinessError(cause instanceof Error?cause.message:"停止日時を確認してください。");}
    const args={payload,changes,expected:input.expected,actor_id:context.userId};
    const result=context.hosted
      ? await createSupabaseAdmin().rpc("save_maintenance",{...args,session_hash:null})
      : await context.client.rpc("save_maintenance",args);
    if(result.error){
      if(["PT409","40001"].includes(result.error.code))throw new BusinessError("他の利用者が更新しました。再読み込みしてください。",409);
      throw new BusinessError(result.error.code==="P0001"?result.error.message:"メンテナンスを保存できません。DB設定とログイン状態を確認してください。");
    }
    return NextResponse.json({data:await readPlanning(context.client)},{headers});
  }
  if (input.operation === "drag") {
    if (process.env.DATABASE_URL || context.role !== "operator" || input.acceptOverlap) throw new BusinessError("許可されていない予定変更です。",403);
    const moves = dragSchema.safeParse(input.payload);
    if (!moves.success) throw new BusinessError("移動する予定と30分単位の開始時刻を確認してください。");
    const snapshot = await readPlanning(context.client);
    if (snapshot.revision !== input.expected) throw new BusinessError("他の利用者が更新しました。画面を再読み込みしてください。",409);
    let changes;
    try { changes = replayDrags(activePlan(snapshot), moves.data, Date.now()); }
    catch (cause) { throw new BusinessError(cause instanceof Error ? cause.message : "予定を移動できません。"); }
    if (!changes.length) return NextResponse.json({data:snapshot},{headers});
    const args = {changes, expected:input.expected};
    const result = context.hosted
      ? await createSupabaseAdmin().rpc("save_drag",{...args,session_hash:null,actor_id:context.userId})
      : await context.client.rpc("save_drag",args);
    if (result.error) {
      if (["PT409","40001"].includes(result.error.code)) throw new BusinessError("他の利用者が更新しました。再読み込みしてください。",409);
      throw new BusinessError(result.error.code==="P0001" ? result.error.message : "予定を保存できません。ログイン状態と予定を確認してください。",result.error.code==="42501"?403:400);
    }
    return NextResponse.json({data:await readPlanning(context.client)},{headers});
  }
  if(input.operation!=="actual"&&context.role!=="admin")throw new BusinessError("管理者のみ操作できます",403);
  let rpc:string; let args:Record<string,unknown>;
  if(input.operation==="master"){
   if(!input.entity || !Object.hasOwn(masterSchemas,input.entity))throw new BusinessError("操作対象が不正です");
   const entity=input.entity as keyof typeof masterSchemas; let payload=masterSchemas[entity].parse(input.payload);
   if (context.hosted && entity === "user") {
     const user = masterSchemas.user.parse(payload);
     const { data: previous, error } = await context.hosted.from("profiles").select("role").eq("user_id", user.id).single();
     if (error || !previous) throw new BusinessError("登録済みの利用者を選択してください。", 400);
     if (user.role === "admin" && previous.role !== "admin") throw new BusinessError("管理者への変更にはIDとパスワードの設定が必要です。", 403);
   }
   if(context.hosted&&entity==="bom"&&(Object.hasOwn(payload,"individualWidth")||Object.hasOwn(payload,"individualLength"))){
    const schema=await context.hosted.from("bom_items").select("individual_width,individual_length").limit(0);
    if(schema.error)throw new BusinessError("プレート共通サイズのDB設定が必要です。202610210003_common_plate_size.sql を実行してください。",503);
   }
   if(context.hosted&&(entity==="estimates"||(entity==="bom"&&(Object.hasOwn(payload,"widthMm")||Object.hasOwn(payload,"lengthMm"))))){
    const schema=entity==="estimates"?await context.hosted.from("estimate_settings").select("id").limit(0):await context.hosted.from("bom_items").select("width_mm,length_mm").limit(0);
    if(schema.error)throw new BusinessError("プレート概算のDB設定が必要です。202610210002_plate_estimates.sql を実行してください。",503);
   }
   if(context.hosted&&entity==="process"){
    const schema=await context.hosted.from("process_definitions").select("code").limit(0);
    if(schema.error){
     if(["PGRST205","PGRST204","42P01"].includes(schema.error.code))throw new BusinessError("工程追加のDB設定が必要です。SupabaseのSQL Editorで 202610080001_custom_processes.sql を実行してください。",503);
     throw new BusinessError("工程のDB設定を確認できませんでした。接続を確認してください。",503);
    }
   }
   if(entity==="bom"){
    const bom=masterSchemas.bom.parse(payload);const data=await readPlanning(context.client);
    if(!bom.archived){
     if(bom.procurement==="unknown" || (!bom.procurement&&!bom.processes.length))throw new BusinessError("調達区分を選択してください。");
     if(bom.procurement==="purchase"||bom.procurement==="outsource"){
      if(bom.processes.length)throw new BusinessError("購入品・外注品に社内工程は設定できません。");
      const scheduled=(bom.arrivalStatus??"scheduled")==="scheduled";
      if(scheduled&&!bom.arrivalDate)throw new BusinessError("入荷予定日を入力するか、入荷日未定または入荷済みを選択してください。");
      if(!scheduled&&bom.arrivalDate)throw new BusinessError("入荷日未定・入荷済みの場合は予定日を外してください。");
     }else if(!bom.processes.length||bom.arrivalDate||bom.arrivalStatus)throw new BusinessError("社内加工の必要工程を1つ以上選択してください。");
    }
    if(bom.categoryId){const category=data.categories?.find(item=>item.id===bom.categoryId);if(!category)throw new BusinessError("BOM区分の追加SQLを適用し、有効な区分を選択してください");bom.kind=category.kind;payload=bom;}
    const catalog=processCatalog(data);const previous=data.bom?.find(item=>item.id===bom.id);
    if(new Set(bom.processes).size!==bom.processes.length||bom.processes.some(code=>!catalog.some(process=>process.code===code&&(process.active!==false||previous?.processes.includes(code)))))throw new BusinessError("有効な登録済み工程を選択してください。");
    const categoryId=bom.categoryId??data.categories?.find(item=>item.kind===bom.kind)?.id;
    const names=data.bomNames?.filter(item=>item.categoryId===categoryId&&item.active).map(item=>item.name);
    try{validatePlate(data.bom??[],bom,names);}catch(cause){throw new BusinessError(cause instanceof Error?cause.message:"プレートを確認してください");}
   }
   rpc="manage_entity";args={entity,payload,expected:input.expected};
  }else if(input.operation==="plan"){
   const payload=planSchema.parse(input.payload);
   if(context.hosted&&payload.tasks.some(task=>!task.equipmentId && (task.process==="assembly"||task.process==="trial"))){
    const schema=await context.hosted.from("tasks").select("press_no").limit(0);
    if(schema.error?.code==="42703"||schema.error?.code==="PGRST204")throw new BusinessError("型組・トライのDB設定が未完了です。SupabaseのSQL Editorで 202610050005_press_no.sql を実行し、画面を再読み込みしてください。",503);
    if(schema.error)throw new BusinessError("型組・トライのDB設定を確認できませんでした。接続を確認してください。",503);
   }
   // The client posts a complete snapshot, including historical and completed jobs.
   const current=await readPlanning(context.client);
   if(current.revision!==input.expected)throw new BusinessError("予定・実績が更新されました。画面を再読み込みしてください。",409);
   try { checkPlanStarts(current.tasks,payload.tasks,Date.now()); }
   catch(cause){throw new BusinessError(cause instanceof Error?cause.message:"開始日時を確認してください。");}
   rpc="commit_plan";args={payload,expected:input.expected,accept_overlap:input.acceptOverlap??false};
  }else if(input.operation==="resolveOverlap"){
   const choice=z.object({winnerId:z.string().uuid(),loserId:z.string().uuid()}).parse(input.payload);
   const current=activePlan(await readPlanning(context.client));
   if(current.revision!==input.expected)throw new BusinessError("予定・実績が更新されました。画面を再読み込みしてください。",409);
   let resolved:ReturnType<typeof resolveMachineOverlap>;
   try{resolved=resolveMachineOverlap(current,choice.winnerId,choice.loserId);}catch(cause){throw new BusinessError(cause instanceof Error?cause.message:"重複を解消できませんでした。");}
   rpc="resolve_machine_overlap";args={expected:input.expected,payload:{...choice,delta:resolved.delta,...planSchema.parse({parts:resolved.data.parts,tasks:resolved.data.tasks})}};
  }else if(input.operation==="actual"){
   rpc="save_actual";args={payload:actualSchema.parse(input.payload),expected:input.expected,remove_log:false};
  }else if(input.operation==="deleteActual"){
   rpc="save_actual";args={payload:z.object({id:z.string().uuid()}).parse(input.payload),expected:input.expected,remove_log:true};
  }else {rpc="seed_test_data";args={expected:input.expected};}
  const result=await context.client.rpc(rpc,args);
  if(result.error&&input.operation==="resolveOverlap"&&result.error.code==="PGRST202")throw new BusinessError("重複解消のDB設定が必要です。202610220001_resolve_machine_overlap.sql を実行してください。",503);
  if(result.error&&input.entity==="standardPlates"&&result.error.message.includes("操作対象が不正"))throw new BusinessError("標準プレート登録のDB設定が必要です。202610210004_standard_plate_bom.sql を実行してください。",503);
  if(result.error)throw new BusinessError(result.error.message,["PT409","40001"].includes(result.error.code)?409:result.error.code==="42501"?403:400);
  return NextResponse.json({data:await readPlanning(context.client)},{headers});
 }catch(cause){return errorResponse(cause);}
}
