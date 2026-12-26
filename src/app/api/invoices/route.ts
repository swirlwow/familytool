import { NextResponse } from "next/server";
import { apiError, apiInternalError } from "@/lib/api/http";
import { assertWorkspaceAccess, WorkspaceAccessError } from "@/lib/api/workspaceAccess";
import { fetchInvoices, InvoiceServiceError, type InvoiceErrorCode } from "@/lib/invoices/client";
import { isPeriod } from "@/lib/invoices/period";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const messages: Record<InvoiceErrorCode, string> = {
  NOT_CONFIGURED: "尚未設定發票存摺金鑰",
  KEY_REJECTED: "發票存摺不接受這把金鑰，可能已到期或已刪除。請在 App 建立新的金鑰並更新設定。",
  RATE_LIMITED: "發票存摺暫時限制查詢次數，請稍後再試。",
  UNAVAILABLE: "目前連不上發票存摺，請稍後再試。",
  TOOL_FAILED: "發票存摺無法查詢這一期，請稍後再試或改選其他期別。",
  FORMAT: "發票存摺回傳的格式和預期不同，沒有匯入任何資料。",
  TOO_MANY: "這一期的發票太多，超過一次能讀取的上限。",
};

/** Read only. The key belongs to the configured workspace, so no other workspace may use it. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    const workspace = await assertWorkspaceAccess(params.get("workspace_id") || "");
    if (workspace !== process.env.NEXT_PUBLIC_WORKSPACE_ID) return apiError("沒有此工作區的存取權限", { status: 403 });
    const period = params.get("period") || "";
    if (!isPeriod(period)) return apiError("發票期別不正確");
    const { invoices, ...summary } = await fetchInvoices(period);
    return NextResponse.json({ data: invoices, ...summary }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status });
    if (error instanceof InvoiceServiceError) {
      console.warn("Invoice service failed", error.code);
      return apiError(messages[error.code], { status: error.code === "NOT_CONFIGURED" ? 409 : 502, payload: { code: error.code, fields: error.fields } });
    }
    return apiInternalError(error, { context: "Load invoices" });
  }
}
