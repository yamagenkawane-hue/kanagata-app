import { notFound, redirect } from "next/navigation";
import PlanningBoard from "@/components/planning/planning-board";
import MoldDetail from "@/components/business/mold-detail";
import Management from "@/components/business/management";
import { createDemo } from "@/domain/demo";
import { PROCESSES } from "@/domain/planning";
export default async function Page({params,searchParams}:{params:Promise<{section?:string[]}>;searchParams:Promise<{product?:string}>}){
 const {section=[]}=await params;const data=createDemo();const kind=section[0];
 if(!kind)return <PlanningBoard />;
 if(kind==="products"&&section.length===2){if(!data.products.some(product=>product.id===section[1]))notFound();redirect(`/demo/mold-details/${section[1]}`);}
 if(kind==="mold-details"){const product=data.products.find(item=>item.id===section[1]);if(section.length!==2||!product)notFound();return <MoldDetail role="admin" data={data} product={product} basePath="/demo" />;}
 if(kind==="process"||kind==="machines"){
  if(section.length!==2||(kind==="process"?!PROCESSES.some(x=>x.code===section[1]):!data.equipment.some(x=>x.id===section[1])))notFound();
  return <PlanningBoard processFilter={kind==="process"?section[1]:""} machineFilter={kind==="machines"?section[1]:""} />;
 }
 if(!["products","bom","bom-names","equipment","users","calendar","actuals"].includes(kind)||section.length>2||(section.length===2&&kind!=="products"))notFound();
 if(section[1]&&!data.products.some(x=>x.id===section[1]))notFound();
 const productId=kind==="bom"?(await searchParams).product:undefined;
 return <Management key={`${kind}-${productId??""}`} initialData={data} role="admin" section={kind} productId={productId} basePath="/demo" demo />;
}
