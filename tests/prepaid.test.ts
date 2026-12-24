import { it, expect } from "vitest";
import { creditSummary } from "../src/lib/prepaid";
const receipt = { id: "r", amount: 100, debtor_id: "a", creditor_id: "b" };
const initial = { settlements: { id: "r" }, split_id: "s", amount: 60 };
const carry = {
  settlements: [{ id: "r" }],
  split_id: "t",
  amount: 40,
  from_credit: true,
};
it("keeps unused money separate from paid splits", () => {
  const { credits, posted } = creditSummary(
    [{ ...receipt, carries_credit: true }],
    [initial],
    [],
  );
  expect(credits[0].balance).toBe(40);
  expect(posted[0].amount).toBe(60);
});
it("links historical credit without counting the receipt twice", () => {
  const { credits, posted } = creditSummary(
    [receipt],
    [initial, carry],
    [{ split_id: "t", entry_date: "2026-11-01", label: "test" }],
  );
  expect(posted).toEqual([receipt]);
  expect(credits[0].balance).toBe(0);
  expect(credits[0].links).toEqual([
    { split: "t", amount: 40, date: "2026-11-01", label: "test" },
  ]);
});
it("isolates receipts and preserves half dollars", () => {
  const result = creditSummary(
    [
      { ...receipt, carries_credit: true },
      { ...receipt, id: "other", carries_credit: true },
    ],
    [initial, { ...carry, amount: 39.5 }],
    [],
  );
  expect(result.credits.map((c) => c.balance)).toEqual([0.5, 100]);
  expect(result.posted.map((c) => c.amount)).toEqual([99.5, 0]);
});
