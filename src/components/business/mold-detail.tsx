import Link from "next/link";
import { AppHeader } from "../planning/board-header";
import MoldSummary from "./mold-summary";
import type {PlanData,Product} from "@/domain/planning";

export default function MoldDetail({ data, product, basePath, role }: {
  data: PlanData;
  product: Product;
  basePath: string;
  role: "admin" | "operator";
}) {
  return <>
    <AppHeader role={role} active="/products" basePath={basePath} />
    <main className="management-page">
      <div className="page-heading">
        <h1>金型詳細</h1>
        <div className="row-actions">
          <Link className="button" href={basePath}>← ガントへ戻る</Link>
          <Link className="button" href={basePath + "/products"}>金型管理へ</Link>
          <Link className="button primary" href={basePath + "/bom?product=" + product.id}>BOM設定へ →</Link>
        </div>
      </div>
      <MoldSummary data={data} product={product} canEditDueDate={role === "admin"} demo={basePath === "/demo"} />
    </main>
  </>;
}
