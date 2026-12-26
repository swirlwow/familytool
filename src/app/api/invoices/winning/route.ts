import { NextResponse } from "next/server";
import { apiError, apiInternalError } from "@/lib/api/http";
import { assertWorkspaceAccess, WorkspaceAccessError } from "@/lib/api/workspaceAccess";
import { isDrawn, isPeriod, taiwanToday } from "@/lib/invoices/period";
import { FEED_URL, knownWinning, parseFeed } from "@/lib/invoices/prize";

export const dynamic = "force-dynamic";

/** The ministry's winning numbers for one period. Nothing about the family's invoices is sent out. */
export async function GET(request: Request) {
  try {
    const params = new URL(request.url).searchParams;
    await assertWorkspaceAccess(params.get("workspace_id") || "");
    const period = params.get("period") || "";
    if (!isPeriod(period)) return apiError("發票期別不正確");
    if (!isDrawn(period, taiwanToday())) return apiError("這一期還沒開獎", { status: 409 });

    let winning = knownWinning(period);
    if (!winning) {
      try {
        const response = await fetch(FEED_URL, { cache: "no-store", signal: AbortSignal.timeout(15_000) });
        if (!response.ok) throw new Error(`HTTP_${response.status}`);
        winning = parseFeed(await response.text(), period);
      } catch (error) {
        console.warn("Winning numbers failed", error instanceof Error ? error.message : "UNKNOWN");
        return apiError("目前讀不到財政部的中獎號碼，請稍後再試。", { status: 502 });
      }
    }
    if (!winning) return apiError("財政部的資料裡沒有這一期，請稍後再試或到官方網站查詢。", { status: 404 });
    return NextResponse.json({ data: winning }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status });
    return apiInternalError(error, { context: "Load winning numbers" });
  }
}
