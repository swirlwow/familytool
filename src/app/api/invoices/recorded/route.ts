import { NextResponse } from "next/server";
import { apiError, apiInternalError } from "@/lib/api/http";
import { assertWorkspaceAccess, WorkspaceAccessError } from "@/lib/api/workspaceAccess";
import { importKey, wasMatched, type RecordedEntry } from "@/lib/invoices/draft";
import { isPeriod, periodRange, shiftDate } from "@/lib/invoices/period";
import { readAllPages } from "@/lib/read-all-pages";
import { supabase } from "@/lib/supabaseClient";

const fields = "id,entry_date,amount,merchant,consumption_content,request_key,note,category_id,pay_method,payer_id,ledger_splits(payer_id,amount)";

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

/**
 * Marks an existing expense as the record of one invoice, or takes that mark away.
 * Only request_key changes: the amount, date, splits and offsets of the entry stay as they are.
 */
export async function PATCH(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const workspace = await assertWorkspaceAccess(typeof body?.workspace_id === "string" ? body.workspace_id : "");
    const { period, number, entry_id, matched } = body;
    if (typeof period !== "string" || !isPeriod(period) || typeof number !== "string" || !/^[A-Z]{2}\d{8}$/.test(number)
      || typeof entry_id !== "string" || !entry_id || typeof matched !== "boolean") return apiError("核對資料不正確，請重新讀取");
    const key = importKey(period, number);

    const { data: entry, error } = await supabase.from("ledger_entries").select("id,type,note,request_key")
      .eq("workspace_id", workspace).eq("id", entry_id).maybeSingle();
    if (error) return apiInternalError(error, { context: "Read matched entry" });
    if (!entry || entry.type !== "expense") return apiError("找不到這筆記帳，請重新讀取", { status: 404 });
    if (matched && entry.request_key === key) return NextResponse.json({ success: true });
    if (matched && entry.request_key?.startsWith("invoice:")) return apiError("這筆記帳已對應到另一張發票，請重新讀取", { status: 409 });
    if (!matched && entry.request_key !== key) return apiError("這筆記帳的對應已變更，請重新讀取", { status: 409 });
    if (!matched && !wasMatched(entry, number)) return apiError("這筆是由發票匯入的，請在記帳頁修改或刪除");

    // Compare with the key just read, so two devices cannot match one entry to two invoices.
    const update = supabase.from("ledger_entries").update({ request_key: matched ? key : null }).eq("workspace_id", workspace).eq("id", entry_id);
    const { data, error: failure } = await (entry.request_key === null ? update.is("request_key", null) : update.eq("request_key", entry.request_key)).select("id");
    if (failure?.code === "23505") return apiError("這張發票已有對應的記帳，請重新讀取", { status: 409 });
    if (failure) return apiInternalError(failure, { context: "Match recorded invoice" });
    if (!data?.length) return apiError("這筆記帳剛被更動，請重新讀取", { status: 409 });
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status });
    return apiInternalError(error, { context: "Match recorded invoice" });
  }
}
