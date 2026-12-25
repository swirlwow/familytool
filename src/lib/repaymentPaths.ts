import { calcNet, round2, type SplitEdge } from "./settlementCalc";

// Match open liabilities along reachable paths. A net creditor in an unrelated
// group cannot receive a payment for these expenses.
export function reachableTransfers(edges: SplitEdge[]) {
  const outgoing = new Map<string, Map<string, number>>();
  for (const { debtor_id: d, creditor_id: c, amount } of edges) {
    const dest = outgoing.get(d) ?? new Map<string, number>();
    dest.set(c, round2((dest.get(c) ?? 0) + amount));
    outgoing.set(d, dest);
  }
  const net = new Map(calcNet(edges).map((r) => [r.payer_id, r.amount]));
  const suggestions: SplitEdge[] = [];
  for (const [start] of net) {
    while ((net.get(start) ?? 0) < 0) {
      const queue = [start],
        parent = new Map<string, string>([[start, start]]);
      let end: string | undefined;
      for (const here of queue) {
        if (net.get(here)! > 0) {
          end = here;
          break;
        }
        for (const [next, amount] of [...(outgoing.get(here) ?? [])].sort(
          ([a], [b]) => a.localeCompare(b),
        )) {
          if (amount <= 0 || parent.has(next)) continue;
          parent.set(next, here);
          queue.push(next);
        }
      }
      if (!end) break;
      let amount = Math.min(-net.get(start)!, net.get(end)!);
      const path: string[] = [];
      for (let v = end; v !== start; v = parent.get(v)!) {
        path.push(v);
        amount = Math.min(amount, outgoing.get(parent.get(v)!)!.get(v)!);
      }
      for (const v of path) {
        const adj = outgoing.get(parent.get(v)!)!;
        adj.set(v, round2(adj.get(v)! - amount));
      }
      net.set(start, round2(net.get(start)! + amount));
      net.set(end, round2(net.get(end)! - amount));
      const prev = suggestions.find(
        (r) => r.debtor_id === start && r.creditor_id === end,
      );
      if (prev) prev.amount = round2(prev.amount + amount);
      else suggestions.push({ debtor_id: start, creditor_id: end, amount });
    }
  }
  return suggestions;
}
