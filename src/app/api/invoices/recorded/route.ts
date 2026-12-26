import { NextResponse } from "next/server";
import { apiError, apiInternalError } from "@/lib/api/http";
import { assertWorkspaceAccess, WorkspaceAccessError } from "@/lib/api/workspaceAccess";
import { addInvoiceNote, ANY_INVOICE_NUMBER, importKey, MAX_MATCH_DAYS, removeInvoiceNote, type RecordedEntry } from "@/lib/invoices/draft";
import { validConsumptionContent } from "@/lib/ledger/details";
import { isPeriod, periodRange, shiftDate } from "@/lib/invoices/period";
import { readAllPages } from "@/lib/read-all-pages";
import { supabase } from "@/lib/supabaseClient";

const fields = "id,entry_date,amount,merchant,consumption_content,request_key,note,category_id,pay_method,payer_id,bill_instance_id,ledger_splits(payer_id,amount)";

/** Ledger expenses that may already cover this period's invoices. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const workspace = await assertWorkspaceAccess(params.get("workspace_id") || "");
    const period = params.get("period") || "";
    if (!isPeriod(period)) return apiError("發票期別不正確");
    const { from, to } = periodRange(period);
    const base = () => supabase.from("ledger_entries").select(fields, { count: "exact" }).eq("workspace_id", workspace);
    const [nearby, imported, named] = await Promise.all([
      readAllPages<RecordedEntry>((start, end) => base().eq("type", "expense")
        .gte("entry_date", shiftDate(from, -MAX_MATCH_DAYS)).lte("entry_date", shiftDate(to, MAX_MATCH_DAYS)).order("id").range(start, end), row => row.id),
      // The date of an imported entry may have been edited since, so match these by key.
      readAllPages<RecordedEntry>((start, end) => base()
        .like("request_key", `invoice:${period}:%`).order("id").range(start, end), row => row.id),
      // A note that names an invoice counts whatever its date.
      readAllPages<RecordedEntry>((start, end) => base().eq("type", "expense").or("request_key.is.null,request_key.not.like.invoice:*")
        .filter("note", "imatch", ANY_INVOICE_NUMBER).order("id").range(start, end), row => row.id),
    ]);
    const data = [...new Map([...nearby, ...imported, ...named].map(row => [row.id, row])).values()];
    return NextResponse.json({ data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status });
    return apiInternalError(error, { context: "Load recorded invoices", message: "記帳資料讀取失敗，請重試" });
  }
}

/**
 * Marks an existing expense as the record of one invoice, or takes that mark away.
 * Only request_key, the invoice number in the note and, when asked, consumption_content change. The amount, date, splits and offsets stay as they are.
 */
export async function PATCH(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    const workspace = await assertWorkspaceAccess(typeof body?.workspace_id === "string" ? body.workspace_id : "");
    const { period, number, entry_id, matched } = body;
    if (typeof period !== "string" || !isPeriod(period) || typeof number !== "string" || !/^[A-Z]{2}\d{8}$/.test(number)
      || typeof entry_id !== "string" || !entry_id || typeof matched !== "boolean") return apiError("核對資料不正確，請重新讀取");
    const replacing = body.content !== undefined;
    if (replacing && (!validConsumptionContent(body.content) || !validConsumptionContent(body.seen_content))) return apiError("消費內容不正確，請重新讀取");
    const key = importKey(period, number);

    const { data: entry, error } = await supabase.from("ledger_entries").select("id,type,note,request_key,consumption_content")
      .eq("workspace_id", workspace).eq("id", entry_id).maybeSingle();
    if (error) return apiInternalError(error, { context: "Read matched entry" });
    if (!entry || entry.type !== "expense") return apiError("找不到這筆記帳，請重新讀取", { status: 404 });
    if (matched && entry.request_key !== key && entry.request_key?.startsWith("invoice:")) return apiError("這筆記帳已對應到另一張發票，請重新讀取", { status: 409 });
    if (!matched && entry.request_key !== key) return apiError("這筆記帳的對應已變更，請重新讀取", { status: 409 });

    // The page showed what would be replaced, so never replace text that nobody has seen.
    if (replacing && (entry.consumption_content ?? "") !== (body.seen_content ?? "")) return apiError("這筆記帳的內容剛被更動，請重新讀取", { status: 409 });
    // keep_note: the number was in the note before the match, so it is not ours to remove.
    const note = matched ? addInvoiceNote(entry.note, number) : body.keep_note === true ? entry.note : removeInvoiceNote(entry.note, number);
    const changes = { request_key: matched ? key : null, note, ...(replacing ? { consumption_content: body.content?.trim() || null } : {}) };
    // Compare with the key and note just read, so two devices cannot match one entry to two invoices or lose an edited note.
    const target = supabase.from("ledger_entries").update(changes).eq("workspace_id", workspace).eq("id", entry_id);
    const update = entry.note === null ? target.is("note", null) : target.eq("note", entry.note);
    const { data, error: failure } = await (entry.request_key === null ? update.is("request_key", null) : update.eq("request_key", entry.request_key)).select("id");
    if (failure?.code === "23505") return apiError("這張發票已有對應的記帳，請重新讀取", { status: 409 });
    if (failure) return apiInternalError(failure, { context: "Match recorded invoice" });
    if (!data?.length) return apiError("這筆記帳剛被更動，請重新讀取", { status: 409 });
    return NextResponse.json({ success: true, note });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status });
    return apiInternalError(error, { context: "Match recorded invoice" });
  }
}
