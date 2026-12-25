import { NextResponse } from "next/server";
import { apiError, apiInternalError, parseJson } from "@/lib/api/http";
import { assertWorkspaceAccess, WorkspaceAccessError } from "@/lib/api/workspaceAccess";
import { InvestmentImportError, planInvestmentImport } from "@/lib/investmentImport";
import { getInvestmentSnapshot } from "@/lib/investments";
import { supabase } from "@/lib/supabaseClient";

export async function POST(request: Request) {
  try {
    const body = await parseJson<Record<string, unknown>>(request, {});
    const workspaceId = await assertWorkspaceAccess(String(body.workspace_id ?? ""));
    const plan = planInvestmentImport(workspaceId, String(body.csv ?? ""), await getInvestmentSnapshot(workspaceId));
    // One database transaction: any failure leaves no accounts, securities or trades behind.
    const { data, error } = await supabase.rpc("import_investments_atomic", {
      p_workspace_id: workspaceId,
      p_accounts: plan.accounts,
      p_securities: plan.securities,
      p_transactions: plan.transactions,
    });
    if (error?.code === "23505") throw new InvestmentImportError("檔案內有重複的委託單號，或資料已存在");
    if (error) throw error;
    return NextResponse.json({ success: true, imported: data });
  } catch (error) {
    if (error instanceof WorkspaceAccessError) return apiError(error.message, { status: error.status, successFalse: true });
    if (error instanceof InvestmentImportError) return apiError(`${error.message}。整份檔案未匯入。`, { successFalse: true });
    return apiInternalError(error, { context: "Investment import failed", message: "匯入股票資料失敗，整份檔案未匯入", successFalse: true });
  }
}
