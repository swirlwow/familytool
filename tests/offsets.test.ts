import { expect, it } from "vitest";
import { allocations, offsetLegs } from "../src/lib/settlementAllocations";
it("counts each matched portion on both splits but never as a receipt", () => {
  const links = offsetLegs(
    ["a", "b"].map((a_id, i) => ({
      a_id,
      b_id: "x",
      amount: 10.5 + i,
      id: a_id,
      effective_date: "2026-01-02",
    })),
  );
  const { bySplit, byHeader } = allocations([
    ...links,
    { split_id: "a", amount: 3, settlements: { id: "cash" } },
  ]);
  expect([...byHeader]).toEqual([["cash", 3]]);
  expect(bySplit.get("x")).toBe(22);
  expect(bySplit.get("a")).toBe(13.5);
  expect(bySplit.get("b")).toBe(11.5);
});
