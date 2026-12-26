import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: mocks }));
import { POST, PATCH } from "./route";
const input = { workspace_id: "workspace", id: "bill", period: "2026-11", name_snapshot: "測試信用卡", due_date: "2026-11-09", amount_due: 0 };
const request = (body: unknown) => new Request("http://localhost/api/bills", { method: "POST", body: JSON.stringify(body) });
let chain: Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => {
  vi.resetAllMocks();
  chain = Object.fromEntries(["select", "eq", "insert", "update", "single"].map(key => [key, vi.fn()]));
  for (const key of ["select", "eq", "insert", "update"]) chain[key].mockReturnValue(chain);
  chain.single.mockResolvedValue({ data: { id: "bill", amount_due: null, due_date: null, status: "awaiting_details" }, error: null });
  mocks.from.mockReturnValue(chain);
});
describe("bill API zero amount and bill-only notes", () => {
  it("creates explicit zero without calling any payment RPC", async () => {
    expect((await POST(request({ ...input, note: " 上期溢繳，本期免繳 " }))).status).toBe(200);
    expect(chain.insert).toHaveBeenCalledWith([expect.objectContaining({ amount_due: 0, note: "上期溢繳，本期免繳", paid_total: 0, status: "unpaid" })]);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("completes a variable bill with zero and keeps payment fields unchanged", async () => {
    expect((await PATCH(request({ ...input, note: "本期免繳" }))).status).toBe(200);
    expect(chain.update).toHaveBeenCalledWith(expect.objectContaining({ amount_due: 0, status: "unpaid", note: "本期免繳" }));
    expect(chain.update.mock.calls[0][0]).not.toHaveProperty("paid_total");
    expect(chain.update.mock.calls[0][0]).not.toHaveProperty("paid_at");
    expect(chain.eq).toHaveBeenCalledWith("workspace_id", "workspace");
    expect(chain.eq).toHaveBeenCalledWith("id", "bill");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("rejects blank, negative, null and invalid amounts instead of treating them as zero", async () => {
    for (const amount_due of ["", " ", null, "abc", -1, false, [], {}]) {
      expect((await POST(request({ ...input, amount_due }))).status).toBe(400);
      expect((await PATCH(request({ ...input, amount_due }))).status).toBe(400);
    }
    expect(chain.insert).not.toHaveBeenCalled(); expect(chain.update).not.toHaveBeenCalled();
  });
  it("preserves omitted notes, clears explicit empty notes, and supports note-only edits", async () => {
    await PATCH(request(input));
    expect(chain.update.mock.calls[0][0]).not.toHaveProperty("note");
    await PATCH(request({ workspace_id: "workspace", id: "bill", note: "" }));
    expect(chain.update.mock.calls[1][0]).toEqual({ note: null });
    await PATCH(request({ workspace_id: "workspace", id: "bill", note: "應繳資訊\n未繳資訊" }));
    expect(chain.update.mock.calls[2][0]).toEqual({ note: "應繳資訊\n未繳資訊" });
  });
  it("rejects malformed notes and attempts to change payment status", async () => {
    for (const note of [123, {}, "x".repeat(2001)]) {
      expect((await POST(request({ ...input, note }))).status).toBe(400);
      expect((await PATCH(request({ ...input, note }))).status).toBe(400);
    }
    for (const field of [{ status: "paid" }, { paid_total: 100 }]) expect((await PATCH(request({ ...input, ...field }))).status).toBe(400);
    expect(chain.update).not.toHaveBeenCalled();
  });
  it("edits paid bill notes without changing settled amounts, dates or status", async () => {
    chain.single.mockResolvedValue({ data: { id: "bill", amount_due: 500, due_date: "2026-11-08", status: "paid" }, error: null });
    expect((await PATCH(request({ workspace_id: "workspace", id: "bill", note: "已繳確認" }))).status).toBe(200);
    expect(chain.update).toHaveBeenCalledWith({ note: "已繳確認" });
    expect(mocks.rpc).not.toHaveBeenCalled();
  });
  it("keeps zero payments rejected and does not mark zero-due bills paid", async () => {
    expect((await POST(request({ ...input, action: "pay_to_ledger", bill_instance_id: "bill", pay_amount: 0, entry_date: "2026-11-09", payer_id: "payer", request_key: "key" }))).status).toBe(400);
    chain.single.mockResolvedValue({ data: { id: "bill", amount_due: 0, payment_mode: "status_only", status: "unpaid" }, error: null });
    expect((await POST(request({ ...input, action: "mark_paid", bill_instance_id: "bill" }))).status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled(); expect(chain.update).not.toHaveBeenCalled();
  });
  it("records the chosen payment day in Taiwan time and rejects impossible or future days", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-25T18:00:00Z") }); // 02:00 on the 26th in Taiwan
    try {
      const bill = { id: "bill", amount_due: 500, payment_mode: "status_only", status: "unpaid" };
      chain.single.mockResolvedValue({ data: bill, error: null });
      const mark = (paid_at?: unknown) => POST(request({ workspace_id: "workspace", action: "mark_paid", bill_instance_id: "bill", paid_at }));
      for (const day of ["2026-12-27", "2026-02-31", "", null, "2026-12-20T10:00:00Z"]) expect((await mark(day)).status).toBe(400);
      expect(chain.update).not.toHaveBeenCalled();
      expect((await mark("2026-12-20")).status).toBe(200);
      expect(chain.update).toHaveBeenLastCalledWith({ paid_total: 500, status: "paid", paid_at: "2026-12-20T00:00:00+08:00" });
      expect((await mark()).status).toBe(200);
      expect(chain.update).toHaveBeenLastCalledWith(expect.objectContaining({ paid_at: "2026-12-26T00:00:00+08:00" }));
    } finally { vi.useRealTimers(); }
  });
  it("rejects direct edits to every paid bill field except note", async () => {
    chain.single.mockResolvedValue({ data: { amount_due: 500, due_date: "2026-11-08", status: "paid" }, error: null });
    for (const change of [{ amount_due: 0 }, { due_date: "2026-12-01" }, { billing_start: null }, { billing_end: null }, { name_snapshot: "changed" }, { paid_at: null }, { status: "unpaid" }, { paid_total: 0 }]) {
      expect((await PATCH(request({ workspace_id: "workspace", id: "bill", note: "不得部分寫入", ...change }))).status).toBe(400);
    }
    expect(chain.update).not.toHaveBeenCalled();
  });
  it("guards updates against a payment completing after the initial read", async () => {
    await PATCH(request(input));
    expect(chain.eq).toHaveBeenCalledWith("status", "awaiting_details");
  });
  it("does not claim success if an update affected no bill", async () => {
    chain.single.mockResolvedValueOnce({ data: { amount_due: 0, due_date: "2026-11-09", status: "unpaid" }, error: null })
      .mockResolvedValueOnce({ data: null, error: null });
    expect((await PATCH(request(input))).status).toBe(400);
  });
  describe("correcting a paid bill", () => {
    const correct = (change = {}) => POST(request({ workspace_id: "workspace", action: "correct_paid", bill_instance_id: "bill", expected_amount: 411, amount: 511, splits: [{ payer_id: "p", amount: 255.5 }], ...change }));
    it("changes the bill, payment and splits in one database call", async () => {
      mocks.rpc.mockResolvedValue({ data: null, error: null });
      expect((await correct()).status).toBe(200);
      expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("correct_paid_bill_atomic", { p_workspace_id: "workspace", p_bill_instance_id: "bill", p_expected_amount: 411, p_amount: 511, p_splits: [{ payer_id: "p", amount: 255.5 }] });
      expect(mocks.from).not.toHaveBeenCalled();
    });
    it("rejects bad amounts and explains a refusal", async () => {
      for (const bad of [{ amount: 0 }, { amount: -1 }, { amount: "" }, { amount: 5.555 }, { expected_amount: null }, { bill_instance_id: "" }]) expect((await correct(bad)).status).toBe(400);
      expect(mocks.rpc).not.toHaveBeenCalled();
      mocks.rpc.mockResolvedValue({ data: null, error: { message: "settled ledger entry cannot be edited" } });
      const refused = await correct();
      expect(refused.status).toBe(400);
      expect((await refused.json()).error).toBe("已有結清紀錄的帳目不能修改");
    });
  });
  describe("card payments", () => {
    const statement = { holder: "me", name: "玉山", month: "2026-12", total: 79391, minimum: 6771, due: "", interest: null, fee: null, future: null, description: "", items: [], payments: [{ kind: "plan", date: "", amount: 7000, note: "超商" }] };
    const pay = (change = {}) => POST(request({ workspace_id: "workspace", action: "record_card_payment", bill_instance_id: "bill", paid_at: "2026-12-20", amount: 7000, recorded: 0, ...change }));
    beforeEach(() => {
      chain.maybeSingle = vi.fn().mockResolvedValueOnce({ data: { owner: "me-id", revision: 4, bills: [statement] }, error: null }).mockResolvedValue({ data: { revision: 5 }, error: null });
      chain.single.mockResolvedValue({ data: { id: "bill", period: "2026-12", due_date: "2026-12-30", amount_due: 6771, paid_total: 0, status: "unpaid", payment_mode: "status_only", template: { card_holder: "me", card_name: "玉山" } }, error: null });
    });
    it("writes one payment to the card book and leaves the bill row alone", async () => {
      expect((await pay()).status).toBe(200);
      expect(mocks.from.mock.calls.map(call => call[0])).toEqual(["bill_instances", "card_books", "card_books"]);
      expect(chain.update).toHaveBeenCalledExactlyOnceWith({ revision: 5, bills: [{ ...statement, payments: [{ kind: "paid", date: "2026-12-20", amount: 7000, note: "超商" }] }] });
      expect(chain.eq).toHaveBeenCalledWith("revision", 4);
    });
    it("refuses a repeated submission, a lost race, bad input and an unlinked bill", async () => {
      expect((await pay({ recorded: 500 })).status).toBe(409);
      for (const bad of [{ amount: 0 }, { amount: 1.5 }, { amount: "7000" }, { paid_at: "2999-01-01" }, { paid_at: "" }]) expect((await pay(bad)).status).toBe(400);
      expect(chain.update).not.toHaveBeenCalled();
      chain.maybeSingle.mockReset().mockResolvedValueOnce({ data: { owner: "me-id", revision: 4, bills: [statement] }, error: null }).mockResolvedValueOnce({ data: null, error: null });
      expect((await pay()).status).toBe(409);
      chain.maybeSingle.mockReset().mockResolvedValue({ data: null, error: null });
      expect((await pay()).status).toBe(400);
    });
  });
});
