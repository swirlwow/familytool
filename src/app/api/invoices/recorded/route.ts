import { NextResponse } from "next/server";
import { apiError, apiInternalError } from "@/lib/api/http";
import { assertWorkspaceAccess, WorkspaceAccessError } from "@/lib/api/workspaceAccess";
import type { RecordedEntry } from "@/lib/invoices/draft";
import { isPeriod, periodRange, shiftDate } from "@/lib/invoices/period";
import { readAllPages } from "@/lib/read-all-pages";
import { supabase } from "@/lib/supabaseClient";

const fields = "id,entry_date,amount,merchant,consumption_content,request_key";

/** Ledger expenses that may already cover this period's invoices. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const workspace = await assertWorkspaceAccess(params.get("workspace_id") || "");
    const period = params.get("period") || "";
    if (!isPeriod(period)) return apiError("發票期別不正確");
    const { from, to } = periodRange(period);
    const base = () => supabase.from("ledger_entries").select(fields, { count: "exact" }).eq("workspace_id", workspace);
    const [nearby, imported] = await Promise.all([
      readAllPages<RecordedEntry>((start, end) => base().eq("type", "expense")
        .gte("entry_date", shiftDate(from, -3)).lte("entry_date", shiftDate(to, 3)).order("id").range(start, end), row => row.id),
      // The date of an imported entry may have been edited since, so match these by key.
      readAllPages<RecordedEntry>((start, end) => base()
        .like("request_key", `invoice:${period}:%`).order("id").range(start, end), row => row.id),
    ]);
    const data = [...new Map([...nearby, ...imported].map(row => [row.id, row])).values()];
    return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status });
    return apiInternalError(error, { context: "Load recorded invoices", message: "記帳資料讀取失敗，請重試" });
  }
}
