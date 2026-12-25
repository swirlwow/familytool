import { round2, type SettlementRow, type SplitEdge } from "./settlementCalc";
type Parent = { id?: string; note?: string | null };
export type Allocation = {
  split_id: string | null;
  amount: unknown;
  route_step?: number;
  settlements?: Parent | Parent[] | null;
};
function parent(item: Allocation) {
  return Array.isArray(item.settlements)
    ? item.settlements[0]
    : item.settlements;
}
export function posted(item: Allocation) {
  return !parent(item)?.note?.startsWith("[DRAFT]");
}
export function allocations(items: Allocation[]) {
  const bySplit = new Map<string, number>();
  const byHeader = new Map<string, number>();
  for (const item of items) {
    if (!posted(item) || !item.split_id) continue;
    const amt = Number(item.amount);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    bySplit.set(item.split_id, round2((bySplit.get(item.split_id) || 0) + amt));
    const id = parent(item)?.id;
    if (id && Number(item.route_step??0)<=1) byHeader.set(id, round2((byHeader.get(id) || 0) + amt));
  }
  return { bySplit, byHeader };
}
// Split status comes exclusively from actual links. Unassigned payments
// remain credits in the pair balance, never inferred links to older entries.
export function reconcileBalances(
  lines: (SplitEdge & { split_id: string })[],
  headers: (SettlementRow & { id: string })[],
  items: Allocation[],
) {
  const { bySplit, byHeader } = allocations(items);
  const edges: SplitEdge[] = [];
  const add = (row: SettlementRow, amount: number) => {
    if (!amount) return;
    edges.push({
      debtor_id: amount > 0 ? row.debtor_id : row.creditor_id,
      creditor_id: amount > 0 ? row.creditor_id : row.debtor_id,
      amount: Math.abs(round2(amount)),
    });
  };
  const ids = new Set(lines.map((x) => x.split_id));
  const headerById = new Map(headers.map((h) => [h.id, h]));
  for (const line of lines)
    add(line, Number(line.amount) - (bySplit.get(line.split_id) || 0));
  let unassigned = 0;
  for (const header of headers) {
    const remainder = round2(
      Number(header.amount) - (byHeader.get(header.id) || 0),
    );
    if (remainder > 0) unassigned = round2(unassigned + remainder);
    add(header, -remainder);
  }
  // Match the requested date window. A linked split outside it is not a
  // second payment against a different split inside it.
  for (const item of items)
    if (
      posted(item) &&
      item.split_id &&
      !ids.has(item.split_id) &&
      parent(item)?.id
    ) {
      const header = headerById.get(parent(item)?.id || "");
      if (header) add(header, -Number(item.amount));
    }
  return { edges, unassigned, bySplit };
}

export type MutualOffset = {
  id: string;
  a_id: string;
  b_id: string;
  amount: number;
  effective_date: string;
};
// Expand both legs for split status only. Neither leg is a cash receipt.
export function offsetLegs(rows: MutualOffset[]) {
  return rows.flatMap((o) =>
    [o.a_id, o.b_id].map((split_id) => ({
      split_id,
      amount: Number(o.amount),
    })),
  );
}
