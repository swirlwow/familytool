import { readAllPages } from "@/lib/read-all-pages";
import { supabase } from "@/lib/supabaseClient";
export async function getOffsets(workspace: string, to?: string) {
  return readAllPages(
    (start, end) => {
      const q = supabase
        .from("settlement_offsets")
        .select("id,a_id,b_id,amount,effective_date", { count: "exact" })
        .eq("workspace_id", workspace);
      return (to ? q.lte("effective_date", to) : q)
        .order("effective_date")
        .order("id")
        .range(start, end);
    },
    (row) => String(row.id),
  );
}
