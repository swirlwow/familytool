import { reachableTransfers } from "@/lib/repaymentPaths";
import { getOffsets } from "@/services/settlement/offsets";
import { offsetLegs } from "@/lib/settlementAllocations";
import { creditSummary } from "@/lib/prepaid";
import { allocations, posted, reconcileBalances } from "@/lib/settlementAllocations";
// src/services/settlement/summary.ts
import {

  calcNet,
  suggestTransfers,
  round2,
  type SettlementRow,
  type SplitEdge,
} from "@/lib/settlementCalc";
import { SplitLine } from "./types";
import { r2, toNum } from "./utils";
import {
  getSplitsInRange,
  getSettledItemsForUI,
  getRecentSettlementHeaders,
  getSettlementHeadersThroughDate,
} from "./repo";

type SettlementHeader = SettlementRow & {
  id:string;
  carries_credit?:boolean;
  note?: string | null;
  settled_date?: string | null;
  created_at?: string | null;
};

async function loadSplitLines(params: {
  workspace_id: string;
  from: string;
  to: string;
  bySplit: Map<string,number>;
}) {
  const { workspace_id, from, to } = params;

  const splitRows = await getSplitsInRange({ workspace_id, from, to });
  const rawSplits = (splitRows ?? [])
    .map((r: any) => {
      const e = r.ledger_entries;
      if (!e || e.type !== "expense") return null;

      const split_id = String(r.id || "");
      const entry_id = String(r.entry_id || e.id || "");
      const entry_date = String(e.entry_date || "");
      const creditor_id = String(e.payer_id || "");
      const debtor_id = String(r.payer_id || "");
      const split_amount = round2(toNum(r.amount));

      if (!split_id || !entry_id || !entry_date) return null;
      if (!creditor_id || !debtor_id) return null;
      if (creditor_id === debtor_id) return null;
      if (split_amount <= 0) return null;

      return { label: [e.merchant,e.consumption_content?.replace(/^Bill payment: /,"")].filter(Boolean).join(" · ") || e.ledger_categories?.name, split_id, entry_id, entry_date, creditor_id, debtor_id, split_amount };
    })
    .filter(Boolean) as Array<{
    label:string;
    split_id: string;
    entry_id: string;
    entry_date: string;
    creditor_id: string;
    debtor_id: string;
    split_amount: number;
  }>;

  const lines: SplitLine[] = rawSplits
    .sort((a, b) => a.entry_date.localeCompare(b.entry_date))
    .map((s) => {
      const settled = params.bySplit.get(s.split_id) || 0;
      const remaining = r2(Math.max(0,s.split_amount-settled));
      return {
        label:s.label,
        split_id: s.split_id,
        entry_id: s.entry_id,
        entry_date: s.entry_date,
        creditor_id: s.creditor_id,
        debtor_id: s.debtor_id,
        split_amount: s.split_amount,
        settled_amount: settled,
        remaining_amount: remaining,
      };
    });

  return lines;
}

export async function getSettlementSummary(params: { workspace_id: string; from: string; to: string }) {
  const { workspace_id, from, to } = params;

  const settlementRows = (await getSettlementHeadersThroughDate({
    workspace_id,
    to,
  })) as SettlementHeader[];
  const settled_items = (await getSettledItemsForUI({ workspace_id, to })).filter(posted);
  const offsets=await getOffsets(workspace_id,to);
  const allocation = allocations([...settled_items,...offsetLegs(offsets)]);
  const splitLines = await loadSplitLines({ workspace_id, from, to, bySplit:allocation.bySplit });

  const edges: SplitEdge[] = splitLines
    .map((x) => ({
      creditor_id: x.creditor_id,
      debtor_id: x.debtor_id,
      amount: round2(x.split_amount),
    }));

  const preSettlementNet = calcNet(edges);
  const preSettlementSuggestions = suggestTransfers(preSettlementNet);
  const {credits,posted:cashPayments}=creditSummary(settlementRows,settled_items,splitLines);
  const {edges:adjustedEdges,unassigned} = reconcileBalances(splitLines.map(x=>({...x,amount:x.split_amount})),cashPayments,settled_items);
  const net = calcNet(adjustedEdges);
  const suggestions = unassigned>0 ? suggestTransfers(net) : reachableTransfers(splitLines.filter(l=>l.remaining_amount>0).map(l=>({debtor_id:l.debtor_id,creditor_id:l.creditor_id,amount:l.remaining_amount})));
  const labels=new Map(splitLines.map(l=>[l.split_id,[l.entry_date,l.label].filter(Boolean).join(" · ")]));


  const recent_settlements = await getRecentSettlementHeaders({ workspace_id, limit: 10 });
  const splitAmountById = new Map(
    splitLines.map((row) => [row.split_id, r2(row.split_amount)])
  );
  const allocatedBySplit = allocation.bySplit;
  let overallocatedSplitCount = 0;
  let overallocatedAmount = 0;
  for (const [splitId, allocated] of allocatedBySplit) {
    const splitAmount = splitAmountById.get(splitId);
    if (splitAmount !== undefined && allocated > splitAmount + 0.005) {
      overallocatedSplitCount += 1;
      overallocatedAmount += allocated - splitAmount;
    }
  }
  const totals = {
    split_amount: r2(splitLines.reduce((sum, row) => sum + row.split_amount, 0)),
    pre_settlement_amount: r2(
      preSettlementSuggestions.reduce((sum, row) => sum + toNum(row.amount), 0)
    ),
    settled_amount: r2(settlementRows.reduce((sum, row) => sum + toNum(row.amount), 0)),
    remaining_amount: r2(suggestions.reduce((sum, row) => sum + toNum(row.amount), 0)),
  };

  return {
    offsets,
    credits,
    net,
    suggestions,
    pre_settlement_suggestions: preSettlementSuggestions,
    splits: splitLines,
    settled_items: settled_items.map(i=>({...i,split_label:labels.get(i.split_id)})),
    recent_settlements,
    totals,
    diagnostics: {
      unassigned_amount:unassigned,
      overallocated_split_count: overallocatedSplitCount,
      overallocated_amount: r2(overallocatedAmount),
    },
  };
}
