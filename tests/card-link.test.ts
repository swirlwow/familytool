import { expect, it } from "vitest";
import type { Bill } from "../src/app/cards/model";
import { reminders, reminderSection } from "../src/app/reminders/model";
import { addCardPayment, linkBill } from "../src/lib/card-link";

const template = { card_holder: "me", card_name: "台新" };
const invoice = { template_id: "t", name_snapshot: "台新信用卡", period: "2026-12", due_date: "2026-12-15" as string | null, amount_due: 13000 as number | null, paid_total: 0, status: "unpaid", payment_mode: "status_only" };
const card = (month: string, total: number, paid: number[] = [], extra: Partial<Bill> = {}): Bill => ({
  holder: "me", name: "台新", month, due: month + "-17", total, minimum: 12997, interest: null, fee: null, future: null, description: "", items: [],
  payments: paid.map(amount => ({ kind: "paid", date: month + "-20", amount, note: "" })), ...extra,
});
const awaiting = { ...invoice, amount_due: null, status: "awaiting_details" };
const list = (invoices: ReturnType<typeof linkBill<typeof invoice>>[], book: Bill[]) =>
  reminders("2026-12-26", invoices, book).filter(r => r.kind !== "回饋").map(r => [r.kind, r.date, reminderSection(r), r.amount]);

it("takes the due date and payment state from the card but keeps the planned amount", () => {
  const paid = linkBill(invoice, template, [card("2026-12", 101463, [13000])]);
  expect(paid).toMatchObject({ due_date: "2026-12-17", amount_due: 13000, paid_total: 13000, status: "paid", paid_at: "2026-12-20T00:00:00+08:00", card: { full: false, minimumMet: true, balance: 88463 } });
  expect(linkBill(invoice, template, [card("2026-12", 13000, [13000])])).toMatchObject({ status: "paid", card: { full: true, balance: 0 } });
  expect(linkBill(invoice, template, [card("2026-12", 101463, [500])])).toMatchObject({ status: "partial", paid_total: 500 });
  expect(linkBill(invoice, template, [card("2026-12", 101463)])).toMatchObject({ status: "unpaid", paid_total: 0 });
});
it("does not call a payment under the minimum paid, even when it covers the planned amount", () => {
  expect(linkBill({ ...invoice, amount_due: 500 }, template, [card("2026-12", 101463, [500])]).status).toBe("partial");
});
it("fills a blank bill from the statement, and a credit statement as nothing due", () => {
  expect(linkBill(awaiting, template, [card("2026-12", 99493, [13365, 500])])).toMatchObject({ status: "paid", amount_due: 13865, paid_total: 13865 });
  expect(linkBill(awaiting, template, [card("2026-12", 99493)])).toMatchObject({ status: "unpaid", amount_due: 99493 });
  expect(linkBill(awaiting, template, [card("2026-12", -139)])).toMatchObject({ status: "unpaid", amount_due: 0 });
});
it("keeps the bill's own date while the card has none, and a paid mark the card book lacks", () => {
  expect(linkBill(invoice, template, [card("2026-12", 101463, [], { due: "" })]).due_date).toBe("2026-12-15");
  const marked = linkBill({ ...invoice, status: "paid", paid_total: 13000 }, template, [card("2026-12", 101463)]);
  expect(marked).toMatchObject({ status: "paid", paid_total: 13000, card: { recorded: 0, paid: 13000, balance: 88463 } });
});
it("leaves unlinked bills, ledger bills, other holders and months without a statement as stored", () => {
  const book = [card("2026-12", 101463, [13000])];
  for (const same of [linkBill(invoice, null, book), linkBill({ ...invoice, payment_mode: "ledger" }, template, book), linkBill(invoice, { ...template, card_holder: "husband" }, book), linkBill({ ...invoice, period: "2027-01" }, template, book)])
    expect(same).toMatchObject({ due_date: "2026-12-15", status: "unpaid", paid_total: 0, card: null });
});
it("lists a linked card once and separates paid cards from overdue ones", () => {
  const book = [card("2026-12", 101463)];
  expect(list([linkBill(invoice, null, book)], book)).toHaveLength(2);
  expect(list([linkBill(invoice, template, book)], book)).toEqual([["信用卡", "2026-12-17", "已逾期未繳", 101463]]);
  const paid = [card("2026-12", 101463, [13000])];
  expect(list([linkBill(invoice, template, paid)], paid)).toEqual([["信用卡", "2026-12-17", "已繳款，尚未全額繳清", 88463]]);
  const noDate = [card("2026-12", 9347, [], { due: "" })];
  expect(list([linkBill({ ...invoice, due_date: "2027-01-04" }, template, noDate)], noDate)).toEqual([["信用卡", "2027-01-04", "未來 30 天", 9347]]);
});
it("reminds only the latest month when either side is ahead", () => {
  const november = { ...awaiting, period: "2026-11", due_date: "2026-11-15" };
  const december = [card("2026-12", 100, [100])];
  expect(list([linkBill(november, template, december)], december)).toEqual([]);
  const old = [card("2026-11", 500)];
  expect(list([linkBill(invoice, template, old)], old)).toEqual([["帳單", "2026-12-15", "已逾期未繳", undefined]]);
  expect(list([linkBill(awaiting, template, old)], old)).toEqual([["信用卡", "2026-11-17", "已逾期未繳", 500], ["帳單", "2026-12-15", "待補資料", undefined]]);
});
it("adds a payment only to the matching statement", () => {
  const book = [card("2026-11", 500), card("2026-12", 900, [100])];
  const next = addCardPayment(book, { holder: "me", name: "台新" }, "2026-12", "2026-12-25", 200);
  expect(next[0]).toBe(book[0]);
  expect(next[1].payments.map(p => p.amount)).toEqual([100, 200]);
  expect(book[1].payments).toHaveLength(1);
});
