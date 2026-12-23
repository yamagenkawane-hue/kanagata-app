import type { BomItem, Part, PlanData } from "./planning.ts";

export type BomGroup = {
  item: BomItem;
  lots: Part[];
  registered: number;
  matchedLot: boolean;
};

export function bomList(data: PlanData, productId: string | undefined, showHidden: boolean, query: string) {
  const names = new Map(data.products.map(product => [product.id, product.name]));
  const groups = new Map<string, BomGroup>();
  const standalone: Part[] = [];
  const visible = (row: Part | BomItem) =>
    (!productId || row.productId === productId) && (showHidden || !row.archived);
  const matches = (value: string) => value.normalize("NFKC").toLowerCase().includes(query);

  for (const item of data.bom ?? []) {
    if (visible(item)) groups.set(item.id, {item, lots: [], registered: 0, matchedLot: false});
  }
  for (const lot of data.parts) {
    if (lot.scope === "repair" || !visible(lot)) continue;
    const group = lot.bomId ? groups.get(lot.bomId) : undefined;
    if (!group || group.item.productId !== lot.productId || lot.scope === "mold") {
      if (matches(lot.name) || matches(names.get(lot.productId) ?? "")) standalone.push(lot);
      continue;
    }
    // Keep the entire breakdown when a search only matches one renamed lot.
    group.lots.push(lot);
    if (!lot.archived) group.registered += lot.quantity;
    if (query && matches(lot.name) && !matches(group.item.name)) group.matchedLot = true;
  }
  const rows = [...groups.values()].filter(({item, matchedLot}) =>
    matchedLot || matches(item.name) || matches(names.get(item.productId) ?? ""));
  return { rows, standalone };
}
