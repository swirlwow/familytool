import { beforeEach, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn(), snapshot: vi.fn() }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: { rpc: mocks.rpc } }));
vi.mock("@/lib/api/workspaceAccess", () => ({ assertWorkspaceAccess: async (id: string) => id, WorkspaceAccessError: class extends Error {} }));
vi.mock("@/lib/investments", async (original) => ({ ...(await original<typeof import("@/lib/investments")>()), getInvestmentSnapshot: mocks.snapshot }));
import { POST } from "@/app/api/investments/import/route";

const header = "日期,類型,券商帳戶,市場,股票代號,股票名稱,股數,成交價,手續費,交易稅,委託單號";
const send = (...rows: string[]) => POST(new Request("http://localhost", { method: "POST", body: JSON.stringify({ workspace_id: "w", csv: [header, ...rows].join("\n") }) }));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.snapshot.mockResolvedValue({ accounts: [], securities: [], transactions: [], dividends: [], corporate_actions: [] });
  mocks.rpc.mockImplementation(async (_name, args) => ({ data: args.p_transactions.length, error: null }));
});

it("sends one write with shared new accounts and securities", async () => {
  const response = await send("2026-01-02,買進,帳戶,TWSE,2330,台積電,10,500,1,0,A", "2026-01-03,賣出,帳戶,TWSE,2330,台積電,5,600,1,2,B");
  expect(await response.json()).toEqual({ success: true, imported: 2 });
  expect(mocks.rpc).toHaveBeenCalledTimes(1);
  const args = mocks.rpc.mock.calls[0][1];
  expect([args.p_accounts.length, args.p_securities.length]).toEqual([1, 1]);
  expect(args.p_transactions.every((row: { account_id: string }) => row.account_id === args.p_accounts[0].id)).toBe(true);
});
it("replays a newest-first export in chronological order", async () => {
  expect((await send("2026-01-03,賣出,帳戶,TWSE,2330,台積電,10,600,0,0,C", "2026-01-02,賣出,帳戶,TWSE,2330,台積電,10,600,0,0,B", "2026-01-02,買進,帳戶,TWSE,2330,台積電,20,500,0,0,A")).status).toBe(200);
  expect(mocks.rpc.mock.calls[0][1].p_transactions.map((row: { order_number: string }) => row.order_number)).toEqual(["A", "B", "C"]);
});
it.each([
  ["2026-02-31,買進,帳戶,TWSE,2330,台積電,10,500,0,0,", "第 3 列交易日期"],
  ["2026-01-03,買進,帳戶,TWSE,2330,台積電,abc,500,0,0,", "第 3 列：股數格式不正確"],
  ["2026-01-03,贈與,帳戶,TWSE,2330,台積電,10,500,0,0,", "第 3 列：交易類型不正確"],
  ["2026-01-03,賣出,帳戶,TWSE,2330,台積電,99,500,0,0,", "賣出股數超過"],
])("writes nothing when a later row is invalid: %s", async (row, message) => {
  const response = await send("2026-01-02,買進,帳戶,TWSE,2330,台積電,10,500,0,0,", row);
  expect(response.status).toBe(400);
  expect((await response.json()).error).toContain(message);
  expect(mocks.rpc).not.toHaveBeenCalled();
});
it("reports a duplicate order number without exposing database text", async () => {
  mocks.rpc.mockResolvedValue({ data: null, error: { code: "23505", message: "secret" } });
  const response = await send("2026-01-02,買進,帳戶,TWSE,2330,台積電,10,500,0,0,A");
  expect(response.status).toBe(400);
  expect((await response.json()).error).toBe("檔案內有重複的委託單號，或資料已存在。整份檔案未匯入。");
});
