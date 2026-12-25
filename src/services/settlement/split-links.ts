import { readAllPages } from "@/lib/read-all-pages";
import { supabase } from "@/lib/supabaseClient";
import {
  allocations,
  offsetLegs,
  type MutualOffset,
} from "@/lib/settlementAllocations";

// Filter by split, never by receipt date. Both legs can span different months.
export async function allocationsForSplits(workspace: string, ids: string[]) {
  const unique = [...new Set(ids)];
  const offsets = new Map<string, MutualOffset>();
  const items = [];
  for (let i = 0; i < unique.length; i += 40) {
    const batch = unique.slice(i, i + 40);
    const legs = (column: "a_id" | "b_id") =>
      readAllPages(
        (start, end) =>
          supabase
            .from("settlement_offsets")
            .select("id,a_id,b_id,amount,effective_date", { count: "exact" })
            .eq("workspace_id", workspace)
            .in(column, batch)
            .order("id")
            .range(start, end),
        (row) => String(row.id),
      );
    const [payments, left, right] = await Promise.all([
      readAllPages(
        (start, end) =>
          supabase
            .from("settlement_items")
            .select("id,split_id,amount,settlements!inner(id,note)", {
              count: "exact",
            })
            .eq("workspace_id", workspace)
            .in("split_id", batch)
            .order("id")
            .range(start, end),
        (row) => String(row.id),
      ),
      legs("a_id"),
      legs("b_id"),
    ]);
    items.push(...payments);
    for (const row of [...left, ...right]) offsets.set(row.id, row);
  }
  return allocations([...items, ...offsetLegs([...offsets.values()])]).bySplit;
}
