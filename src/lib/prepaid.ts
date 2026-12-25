import { round2 } from "./settlementCalc";
export type Receipt = {
  id: string;
  settled_date?: string | null;
  debtor_id: string;
  creditor_id: string;
  amount: number;
  carries_credit?: boolean;
};
type Link = {
  settlements?: { id?: string } | { id?: string }[] | null;
  split_id: string | null;
  amount: unknown;
  from_credit?: boolean;
  route_step?: number;
};
export type CreditRow = {
  id: string;
  date: string;
  debtor: string;
  creditor: string;
  received: number;
  allocated: number;
  balance: number;
  links: { split: string; amount: number; date: string; label: string }[];
};
export function creditSummary(
  headers: Receipt[],
  items: Link[],
  lines: { split_id: string; entry_date: string; label?: string }[],
) {
  const byId = new Map(lines.map((l) => [l.split_id, l]));
  const grouped = new Map<string, Link[]>();
  for (const link of items) {
    const parent = Array.isArray(link.settlements)
      ? link.settlements[0]
      : link.settlements;
    if (!parent?.id || !link.split_id) continue;
    const list = grouped.get(parent.id) ?? [];
    list.push(link);
    grouped.set(parent.id, list);
  }
  const credits: CreditRow[] = [];
  const posted = headers.map((h) => {
    const links = (grouped.get(h.id) ?? []).filter(l=>Number(l.route_step??0)<=1);
    const tagged = links.filter((l) => l.from_credit);
    if (!h.carries_credit && !tagged.length) return h;
    const received = Number(h.amount);
    const allocated = round2(links.reduce((v, l) => v + Number(l.amount), 0));
    const balance = h.carries_credit
      ? Math.max(0, round2(received - allocated))
      : 0;
    credits.push({
      id: h.id,
      date: h.settled_date || "",
      debtor: h.debtor_id,
      creditor: h.creditor_id,
      received,
      allocated,
      balance,
      links: tagged
        .map((l) => {
          const line = byId.get(l.split_id!);
          return {
            split: l.split_id!,
            amount: Number(l.amount),
            date: line?.entry_date || "",
            label: line?.label || "拆帳明細",
          };
        })
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) || a.split.localeCompare(b.split),
        ),
    });
    // Only spent credit affects cash still due. Do not turn a deposit into a reverse transfer.
    return { ...h, amount: round2(received - balance) };
  });
  return { credits, posted };
}
