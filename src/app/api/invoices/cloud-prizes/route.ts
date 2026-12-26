import { NextResponse } from "next/server";
import { apiError, apiInternalError } from "@/lib/api/http";
import { assertWorkspaceAccess, WorkspaceAccessError } from "@/lib/api/workspaceAccess";
import { CloudListError, findCloudPrizes, findTiers } from "@/lib/invoices/cloud";
import { isDrawn, isPeriod, taiwanToday } from "@/lib/invoices/period";
import { CLOUD_BATCH } from "@/lib/invoices/prize";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Looks a few invoice numbers up in the ministry's public lists of cloud-invoice prizes.
 * The ministry only sees which parts of its files are read, never the numbers themselves.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    await assertWorkspaceAccess(typeof body?.workspace_id === "string" ? body.workspace_id : "");
    const { period, numbers } = body;
    if (typeof period !== "string" || !isPeriod(period)) return apiError("發票期別不正確");
    if (!Array.isArray(numbers) || !numbers.length || numbers.length > CLOUD_BATCH
      || !numbers.every(number => typeof number === "string" && /^[A-Z]{2}\d{8}$/.test(number))) return apiError("發票號碼不正確，請重新讀取");
    if (!isDrawn(period, taiwanToday())) return apiError("這一期還沒開獎", { status: 409 });
    try {
      const signal = AbortSignal.timeout(50_000);
      const tiers = await findTiers(period, signal);
      if (!tiers) return apiError("財政部網站沒有這一期的雲端發票專屬獎清冊。", { status: 404 });
      return NextResponse.json({ data: await findCloudPrizes(tiers, [...new Set<string>(numbers)], signal) }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (error) {
      console.warn("Cloud prize lists failed", error instanceof CloudListError ? error.message : error instanceof Error ? error.name : "UNKNOWN");
      return apiError("目前讀不到財政部的雲端發票專屬獎清冊，請稍後再試。", { status: 502 });
    }
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status });
    return apiInternalError(error, { context: "Check cloud prizes" });
  }
}
