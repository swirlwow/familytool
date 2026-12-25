import { expect, it, vi } from "vitest";
import { reachableTransfers } from "../src/lib/repaymentPaths";
import { creditSummary } from "../src/lib/prepaid";
import {
  allocations,
  reconcileBalances,
} from "../src/lib/settlementAllocations";
import { apiOperationError } from "../src/lib/api/http";
const edge = (debtor_id: string, creditor_id: string, amount = 100) => ({
  debtor_id,
  creditor_id,
  amount,
});
it("settles A to C once via B and preserves only the excess", () => {
  const lines = [
    { ...edge("a", "b"), split_id: "1" },
    { ...edge("b", "c"), split_id: "2" },
  ];
  expect(reachableTransfers(lines)).toEqual([edge("a", "c")]);
  const items = lines.map((l, i) => ({
    split_id: l.split_id,
    amount: 100,
    route_step: i + 1,
    from_credit: true,
    settlements: { id: "payment" },
  }));
  const { credits, posted } = creditSummary(
    [{ ...edge("a", "c", 125), id: "payment", carries_credit: true }],
    items,
    lines.map((l) => ({ ...l, entry_date: "2026-01-01" })),
  );
  expect(credits[0].balance).toBe(25);
  expect(allocations(items).byHeader.get("payment")).toBe(100);
  expect(reconcileBalances(lines, posted, items).edges).toEqual([]);
});
it("never recommends payment to an unrelated creditor", () => {
  const result = reachableTransfers([
    edge("a", "b"),
    edge("x", "y", 60),
    edge("x", "z", 50),
  ]);
  expect(result).toHaveLength(3);
  expect(result).toContainEqual(edge("a", "b"));
});
it("translates known Supabase objects and hides unexpected database details", async () => {
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  const err = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    const known = apiOperationError({
      message: "settled ledger entry cannot be deleted",
    });
    expect(known.status).toBe(400);
    expect((await known.json()).error).toContain("不能刪除");
    const unknown = apiOperationError({ message: "split private SQL" });
    expect(unknown.status).toBe(500);
    expect(await unknown.text()).not.toContain("private SQL");
  } finally {
    warn.mockRestore();
    err.mockRestore();
  }
});
