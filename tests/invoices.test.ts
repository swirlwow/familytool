import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { fetchInvoices, mergeRows, readRpc } from "@/lib/invoices/client";
import { addInvoiceNote, amountGap, canImport, contentFor, evenSplit, findRecorded, gapLabel, importKey, merchantFor, namesInvoice, pointsUsed, removeInvoiceNote, type RecordedEntry } from "@/lib/invoices/draft";
import { invoiceDate, itemsTotal, parseInvoicePage } from "@/lib/invoices/parse";
import { isDrawn, isPeriod, periodLabel, periodOf, periodRange, recentPeriods, taiwanToday } from "@/lib/invoices/period";

const raw = (number: string, extra: Record<string, unknown> = {}) => ({
  invoice_number: number, issued_at: "2026-12-20T09:15:00", amount: 120, currency: "TWD",
  seller: { tax_id: "12345678", name: "測試商店", category: "超商" },
  items: [{ name: "牛奶", quantity: 2, unit_price: 60, subtotal: 120 }],
  prize_status: "未開獎", prize_amount: 0, ...extra,
});
const page = (invoices: unknown[], paging = { current_page: 1, total_pages: 1, total_count: invoices.length }) => ({ invoices, paging });

describe("invoice periods", () => {
  it("uses the closing even month in ROC years and crosses the new year", () => {
    expect(periodOf("2026-12-26")).toBe("11512");
    expect(periodOf("2027-01-01")).toBe("11602");
    expect(recentPeriods("2027-01-05", 3)).toEqual(["11602", "11512", "11510"]);
    expect(recentPeriods("2026-12-31", 1)).toEqual(["11512"]);
    expect(periodRange("11602")).toEqual({ from: "2027-01-01", to: "2027-02-28" });
    expect(periodLabel("11512")).toBe("2026 年 11–12 月");
    expect(isPeriod("11505")).toBe(false);
    expect(isDrawn("11508", "2026-09-25")).toBe(false);
    expect(isDrawn("11508", "2026-09-26")).toBe(true);
  });
  it("takes today from Taiwan, not from the server clock", () => {
    expect(taiwanToday(new Date("2026-12-31T17:00:00Z"))).toBe("2027-01-01");
  });
});

describe("reading the service's reply", () => {
  it("reads the documented facts", () => {
    const { invoices, totalPages } = parseInvoicePage(page([raw("AB-12345678")]));
    expect(totalPages).toBe(1);
    expect(invoices[0]).toEqual({ number: "AB12345678", date: "2026-12-20", amount: 120, currency: "TWD", seller: "測試商店",
      sellerCategory: "超商", items: [{ name: "牛奶", quantity: 2, unitPrice: 60, amount: 120 }], prize: { won: null, amount: null, status: "未開獎" } });
  });
  it("reads every line of a receipt, with discounts, and settles what a bare price means", () => {
    const items = (total: number, rows: Record<string, unknown>[]) => parseInvoicePage(page([raw("AB12345678", { amount: total, items: rows })])).invoices[0].items;
    const receipt = items(44, [{ name: "紅茶", quantity: 2, unit_price: 29, subtotal: 58 }, { name: "飲料促", quantity: 1, unit_price: 0, subtotal: -14 }]);
    expect(receipt).toEqual([{ name: "紅茶", quantity: 2, unitPrice: 29, amount: 58 }, { name: "飲料促", quantity: 1, unitPrice: 0, amount: -14 }]);
    expect(itemsTotal(receipt)).toBe(44);
    expect(items(58, [{ name: "紅茶", quantity: 2, price: 29 }])).toEqual([{ name: "紅茶", quantity: 2, unitPrice: 29, amount: 58 }]);
    expect(items(58, [{ name: "紅茶", quantity: 2, price: 58 }])).toEqual([{ name: "紅茶", quantity: 2, unitPrice: null, amount: 58 }]);
    expect(items(44, [{ name: "紅茶", quantity: 2, price: 29, amount: 58 }, { name: "飲料促", quantity: 1, price: 0, amount: -14 }])[1]).toEqual({ name: "飲料促", quantity: 1, unitPrice: 0, amount: -14 });
    const unread = parseInvoicePage(page([raw("AB12345678", { items: [{ name: "秘密品項", cost: 5 }] })]));
    expect(itemsTotal(unread.invoices[0].items)).toBeNull();
    expect(unread.notes.join()).toContain("品項金額欄位：name、cost");
    expect(unread.notes.join()).not.toContain("秘密");
  });
  it("converts times to the Taiwan calendar day and rejects impossible dates", () => {
    expect(invoiceDate("2026-12-31T17:30:00Z")).toBe("2027-01-01");
    expect(invoiceDate("2026-12-31 23:30:00")).toBe("2026-12-31");
    expect(invoiceDate("2026/1/5")).toBe("2026-01-05");
    expect(invoiceDate("1151226")).toBe("2026-12-26");
    expect(invoiceDate("20261226")).toBe("2026-12-26");
    expect(invoiceDate("115/12/26")).toBe("2026-12-26");
    expect(invoiceDate(1798300800)).toBe("2026-12-27");
    expect(invoiceDate("2026-02-30")).toBe("");
  });
  it("tells a win, a loss and an undrawn invoice apart", () => {
    const prize = (extra: Record<string, unknown>) => parseInvoicePage(page([raw("AB12345678", { prize_status: undefined, prize_amount: undefined, ...extra })])).invoices[0].prize;
    expect(prize({ prize_status: "中獎", prize_amount: 200 })).toMatchObject({ won: true, amount: 200 });
    expect(prize({ prize: { is_won: true, amount: "1,000" } })).toMatchObject({ won: true, amount: 1000 });
    expect(prize({ prize_status: "未中獎", prize_amount: 0 }).won).toBe(false);
    expect(prize({ winning_status: "not_won" }).won).toBe(false);
    expect(prize({ prize_status: "未開獎", prize_amount: 0 }).won).toBeNull();
    expect(prize({ prize_status: "pending" }).won).toBeNull();
    expect(prize({}).won).toBeNull();
  });
  it("reads the field names of a real reply and names what it cannot read, without values", () => {
    const real = { id: 1, carrier: "x", currency: "TWD", invoice_datetime: "2026-12-20T09:15:00+08:00", invoice_number: "AB12345678",
      is_donated: false, is_donatable: true, items: [{ title: "秘密品項", cost: 5 }], local_price: 120, memo: "", needs_display_time: true,
      term: "11512", price: 120, random_code: "1234", seller: { label: "秘密店家" }, sync_status: "ok", type: "b2c", winning_amount: 0, winning_status: "code_7" };
    const result = parseInvoicePage(page([real]));
    expect(result.invoices[0]).toMatchObject({ number: "AB12345678", date: "2026-12-20", amount: 120, prize: { won: null } });
    expect(result.notes).toEqual(["店家欄位：label", "品項欄位：title、cost", "中獎狀態代碼：code_7"]);
    const differs = parseInvoicePage(page([{ ...real, local_price: 100 }]));
    expect(differs.invoices[0].amount).toBe(120);
    expect(differs.notes).toContain("price 與 local_price 的金額不同，目前採用 price");
    expect(parseInvoicePage(page([{ ...real, winning_amount: 200, winning_status: "x" }])).invoices[0].prize).toMatchObject({ won: true, amount: 200 });
  });
  it("refuses an unknown format with field names only, never values", () => {
    const odd = { invoice_number: "AB12345678", when: "2026-12-20", cost: 987 };
    try {
      parseInvoicePage(page([odd]));
      expect.unreachable();
    } catch (error) {
      expect((error as { fields: string[] }).fields).toEqual(["讀不到日期、金額", "invoice_number", "when", "cost"]);
      expect(JSON.stringify(error)).not.toContain("987");
    }
    expect(() => parseInvoicePage({ rows: [{ a: 1 }], paging: { total_pages: 1, total_count: 1 } })).toThrow();
    expect(() => parseInvoicePage({ invoices: [] })).toThrow();
    expect(parseInvoicePage(page([])).invoices).toEqual([]);
  });
});

describe("MCP connection", () => {
  const calls: { headers: Record<string, string>; body: { id?: number; method: string; params?: { arguments?: { page: number } } } }[] = [];
  let pages: unknown[];
  beforeEach(() => {
    calls.length = 0;
    vi.stubEnv("INVOS_MCP_TOKEN", "inv_test");
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init: { headers: Record<string, string>; body: string }) => {
      const body = JSON.parse(init.body);
      calls.push({ headers: init.headers, body });
      if (body.method === "initialize") return Response.json({ jsonrpc: "2.0", id: body.id, result: { protocolVersion: "2025-06-18" } }, { headers: { "Mcp-Session-Id": "s1" } });
      if (!body.id) return new Response(null, { status: 202 });
      const result = { content: [{ type: "text", text: JSON.stringify(pages[body.params.arguments.page - 1]) }] };
      return new Response(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: body.id, result })}\n\n`, { headers: { "Content-Type": "text/event-stream" } });
    }));
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it("keeps the session, reads every page and sorts newest first", async () => {
    pages = [
      page([raw("AB00000001")], { current_page: 1, total_pages: 2, total_count: 2 }),
      page([raw("AB00000002", { issued_at: "2026-12-21" })], { current_page: 2, total_pages: 2, total_count: 2 }),
    ];
    expect((await fetchInvoices("11512")).invoices.map(item => item.number)).toEqual(["AB00000002", "AB00000001"]);
    expect(calls.map(call => call.body.method)).toEqual(["initialize", "notifications/initialized", "tools/call", "tools/call"]);
    expect(calls[3].headers).toMatchObject({ "Mcp-Session-Id": "s1", Authorization: "Bearer inv_test" });
  });
  it("returns a short period together with both counts, so the page can warn", async () => {
    pages = [page([raw("AB00000001")], { current_page: 1, total_pages: 1, total_count: 3 })];
    expect(await fetchInvoices("11512")).toMatchObject({ expected: 3, received: 1, repeated: 0 });
    expect(calls.filter(call => call.body.method === "tools/call")).toHaveLength(1);
  });
  it("folds one invoice listed twice instead of calling the period incomplete", async () => {
    pages = [page([raw("AB00000001", { id: 1 }), raw("AB00000001", { id: 2 }), raw("AB00000002", { id: 3 })])];
    const result = await fetchInvoices("11512");
    expect(result).toMatchObject({ expected: 3, received: 3, repeated: 1 });
    expect(result.invoices).toHaveLength(2);
  });
  it("reads again when a row repeats across pages, then reads more than 40 pages in full", async () => {
    const paging = (current_page: number, total_pages: number) => ({ current_page, total_pages, total_count: total_pages });
    pages = [page([raw("AB00000001", { id: 1 })], paging(1, 2)), page([raw("AB00000001", { id: 1 })], paging(2, 2))];
    await fetchInvoices("11512");
    expect(calls.filter(call => call.body.method === "tools/call")).toHaveLength(4);
    pages = Array.from({ length: 60 }, (_, index) => page([raw(`AB${String(index).padStart(8, "0")}`, { id: index })], paging(index + 1, 60)));
    expect((await fetchInvoices("11512")).invoices).toHaveLength(60);
  });
  it("blocks an invoice number that arrives with two amounts", () => {
    const [a] = parseInvoicePage(page([raw("AB00000001")])).invoices;
    const { invoices } = mergeRows([a, { ...a, amount: 5 }]);
    expect(invoices).toHaveLength(1);
    expect(canImport(invoices[0])).toBe(false);
  });
  it("reports a missing key without connecting, and a rejected key", async () => {
    vi.stubEnv("INVOS_MCP_TOKEN", "");
    await expect(fetchInvoices("11512")).rejects.toMatchObject({ code: "NOT_CONFIGURED" });
    expect(calls).toHaveLength(0);
    vi.stubEnv("INVOS_MCP_TOKEN", "inv_old");
    vi.stubGlobal("fetch", vi.fn(async () => new Response(null, { status: 401 })));
    await expect(fetchInvoices("11512")).rejects.toMatchObject({ code: "KEY_REJECTED" });
  });
  it("finds the matching reply among stream notifications", () => {
    const body = 'data: {"jsonrpc":"2.0","method":"notifications/message"}\n\ndata: {"jsonrpc":"2.0","id":4,\ndata: "result":{"ok":true}}\n\n';
    expect(readRpc("text/event-stream", body, 4).result).toEqual({ ok: true });
  });
});

describe("ledger drafts", () => {
  const invoice = parseInvoicePage(page([raw("AB12345678")])).invoices[0];
  const entry = (extra: Partial<RecordedEntry>): RecordedEntry => ({ id: "1", entry_date: "2026-12-20", amount: 120, merchant: null, consumption_content: null, request_key: null,
    note: null, category_id: null, pay_method: null, payer_id: null, bill_instance_id: null, ledger_splits: [], ...extra });
  it("recognises an imported invoice even after its date or amount was edited", () => {
    const done = entry({ entry_date: "2026-10-01", amount: 5, request_key: importKey("11512", "AB12345678") });
    expect(findRecorded("11512", invoice, [done]).imported).toBe(done);
    expect(findRecorded("11510", invoice, [done]).imported).toBeNull();
  });
  it("suggests manual entries of the same amount within three days", () => {
    const entries = [entry({ id: "near", entry_date: "2026-12-23" }), entry({ id: "far", entry_date: "2026-12-24" }), entry({ id: "price", amount: 121 }),
      entry({ id: "other-invoice", request_key: importKey("11512", "AB99999999") })];
    expect(findRecorded("11512", invoice, entries).similar.map(item => item.id)).toEqual(["near"]);
  });
  it("looks further for utility and phone bills, but only at entries for the same service", () => {
    const similar = (seller: string, item: string, date: string, extra: Partial<RecordedEntry>) => findRecorded("11512",
      { ...invoice, seller, date, items: [{ name: item, quantity: 1, amount: 120 }] }, [entry({ id: "x", entry_date: "2026-12-06", ...extra })]).similar.length;
    const gas = { merchant: "欣高石油氣", consumption_content: "Bill payment: 瓦斯費", bill_instance_id: "b" };
    expect(similar("欣高石油氣股份有限公司", "11511-氣費", "2026-12-10", gas)).toBe(1);
    expect(similar("欣高石油氣股份有限公司", "11511-氣費", "2026-11-01", { ...gas, merchant: null, bill_instance_id: null })).toBe(1);
    expect(similar("欣高石油氣股份有限公司", "11511-氣費", "2026-10-20", gas)).toBe(0);
    expect(similar("欣高石油氣股份有限公司", "11511-氣費", "2026-12-10", { merchant: "晚餐" })).toBe(0);
    expect(similar("台灣電力股份有限公司", "電費", "2026-12-10", gas)).toBe(0);
    expect(similar("測試商店", "牛奶", "2026-12-10", gas)).toBe(0);
    const phone = { merchant: null, consumption_content: "Bill payment: 網路費", bill_instance_id: "b" };
    expect(similar("中華電信股份有限公司", "電信費", "2026-12-26", phone)).toBe(1);
    expect(similar("中華電信股份有限公司", "電信費", "2026-12-27", phone)).toBe(0);
    expect(similar("測試影音股份有限公司", "月費", "2026-12-20", { merchant: "測試影音", bill_instance_id: "b" })).toBe(1);
    expect(similar("測試影音股份有限公司", "月費", "2026-12-20", { merchant: "測試影音" })).toBe(0);
  });
  it("trusts an invoice number in the note over date and amount", () => {
    const find = (...entries: RecordedEntry[]) => findRecorded("11512", invoice, entries);
    const same = entry({ note: "發票 AB12345678", entry_date: "2026-08-01" }), other = entry({ note: "ab-12345678", amount: 147 });
    expect(find(entry({ id: "near" }), same)).toEqual({ imported: same, similar: [] });
    expect(find(entry({ id: "near" }), other)).toEqual({ imported: null, similar: [other] });
    expect(namesInvoice("AB 12345678", "AB12345678")).toBe(true);
    expect(namesInvoice("AB12345679", "AB12345678")).toBe(false);
    expect([amountGap(invoice, other), amountGap(invoice, same), amountGap(invoice, entry({ amount: 100 }))]).toEqual(["比發票多 $27", "", "比發票少 $20"]);
  });
  it("suggests a slightly different amount only at the same shop within a day", () => {
    const similar = (extra: Partial<RecordedEntry>, ...more: RecordedEntry[]) =>
      findRecorded("11512", { ...invoice, seller: "富邦媒體科技股份有限公司", amount: 684 }, [entry({ id: "x", merchant: "momo", amount: 711, ...extra }), ...more]).similar.map(item => item.id);
    expect(similar({})).toEqual(["x"]);
    expect(similar({ entry_date: "2026-12-22" })).toEqual([]);
    expect(similar({ amount: 780 })).toEqual([]);
    expect(similar({ merchant: "全聯" })).toEqual([]);
    expect(similar({ merchant: null })).toEqual([]);
    expect(similar({ note: "發票 ZZ99999999" })).toEqual([]);
    expect(similar({}, entry({ id: "exact", amount: 684 }))).toEqual(["exact"]);
  });
  it("adds points back when the invoice lists them, whatever their sign", () => {
    for (const amount of [27, -27]) {
      const momo = { ...invoice, seller: "富邦媒體科技股份有限公司", amount: 684, items: [{ name: "濕紙巾", quantity: 1, amount: 711 }, { name: "紅利金/點數兌換", quantity: 1, amount }] };
      const paid = entry({ merchant: "momo", amount: 711, entry_date: "2026-12-23" }), named = { ...paid, note: "發票 AB12345678" };
      expect(pointsUsed(momo)).toBe(27);
      expect(findRecorded("11512", momo, [paid]).similar).toEqual([paid]);
      expect(findRecorded("11512", momo, [{ ...paid, merchant: "全聯" }]).similar).toEqual([]);
      expect(findRecorded("11512", momo, [named])).toEqual({ imported: named, similar: [] });
      expect(amountGap(momo, paid)).toBe("比發票多 $27，等於點數折抵");
    }
    expect(pointsUsed({ ...invoice, items: [{ name: "遊戲點數卡", quantity: 1, amount: 300 }, { name: "紅利金/點數兌換", quantity: 1, amount: null }] })).toBe(0);
  });
  it("lists the closest date first", () => {
    const entries = [entry({ id: "late", entry_date: "2026-12-22" }), entry({ id: "same" }), entry({ id: "early", entry_date: "2026-12-19" })];
    expect(findRecorded("11512", invoice, entries).similar.map(item => item.id)).toEqual(["same", "early", "late"]);
    expect([gapLabel("2026-12-20", "2026-12-20"), gapLabel("2026-12-20", "2026-12-19"), gapLabel("2026-12-20", "2026-12-22")]).toEqual(["同一天", "早 1 天", "晚 2 天"]);
  });
  it("adds the number to a note once and removes only what it added", () => {
    const number = "AB12345678";
    for (const [before, after] of [[null, "發票 AB12345678"], ["週末", "週末；發票 AB12345678"]] as const) {
      expect(addInvoiceNote(before, number)).toBe(after);
      expect(addInvoiceNote(after, number)).toBe(after);
      expect(removeInvoiceNote(after, number)).toBe(before);
    }
    expect(addInvoiceNote("AB12345678 已報帳", number)).toBe("AB12345678 已報帳");
    expect(removeInvoiceNote("AB12345678 已報帳", number)).toBe("AB12345678 已報帳");
    expect(removeInvoiceNote(null, number)).toBeNull();
  });
  it("prefills shop, content and an even split", () => {
    expect(merchantFor("統一超商股份有限公司第一門市", ["7-ELEVEN", "全聯"])).toBe("7-ELEVEN");
    expect(merchantFor("全聯實業股份有限公司", ["7-ELEVEN", "全聯"])).toBe("全聯");
    expect(merchantFor("巷口早餐", ["全聯"])).toBe("巷口早餐");
    expect(contentFor(invoice)).toBe("牛奶 x2");
    expect(contentFor({ ...invoice, items: Array.from({ length: 300 }, () => ({ name: "測試品項", quantity: 1, amount: 1 })) }).length).toBeLessThanOrEqual(1000);
    expect(evenSplit(121, "a", [{ id: "a" }, { id: "b" }])).toEqual([{ payer_id: "b", amount: 60.5 }]);
    expect(evenSplit(121, "", [{ id: "a" }, { id: "b" }])).toEqual([]);
  });
  it("leaves foreign-currency and zero invoices to be entered by hand", () => {
    expect(canImport(invoice)).toBe(true);
    expect(canImport({ ...invoice, currency: "USD" })).toBe(false);
    expect(canImport({ ...invoice, amount: 0 })).toBe(false);
  });
});
