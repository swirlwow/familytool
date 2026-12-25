import { it, expect } from "vitest";
import { FinanceSubmission } from "../src/lib/finance-submission";
import {
  allocations,
  reconcileBalances,
} from "../src/lib/settlementAllocations";
import { calcNet } from "../src/lib/settlementCalc";
import {
  BACKUP_TABLES,
  makeBackup,
  verifyBackup,
} from "../src/lib/backup-format";

it("blocks rapid duplicate clicks, reuses a key on retry, rotates on success", () => {
  const gate = new FinanceSubmission();
  const first = gate.start()!;
  expect(gate.start()).toBeNull();
  const a = first.body({ amount: 200 });
  first.finish();
  const retry = gate.start()!;
  expect(retry.body({ amount: 200 })).toBe(a);
  retry.committed();
  retry.finish();
  expect(gate.start()!.body({ amount: 200 })).not.toBe(a);
});
it("does not reuse a key for an edited payment", () => {
  const gate = new FinanceSubmission();
  const a = gate.start()!;
  const first = JSON.parse(a.body({ amount: 100 }));
  a.finish();
  expect(JSON.parse(gate.start()!.body({ amount: 50 })).request_key).not.toBe(
    first.request_key,
  );
});
const pair = { debtor_id: "A", creditor_id: "B" };
const entries = ["early", "late"].map((split_id) => ({
  ...pair,
  split_id,
  amount: 100,
}));
const item = { split_id: "late", amount: 60, settlements: { id: "h" } };
it("does not move a specific settlement to the oldest split or count drafts", () => {
  const items = [
    item,
    { ...item, settlements: { id: "draft", note: "[DRAFT] test" } },
  ];
  expect(allocations(items).bySplit).toEqual(new Map([["late", 60]]));
  const r = reconcileBalances(
    entries,
    [{ ...pair, id: "h", amount: 80 }],
    items,
  );
  expect(r.unassigned).toBe(20);
  expect(calcNet(r.edges).find((x) => x.payer_id === "A")?.amount).toBe(-120);
});
it("preserves credits after offsetting reverse transactions", () => {
  const r = reconcileBalances(
    [
      ...entries,
      { debtor_id: "B", creditor_id: "A", amount: 140, split_id: "back" },
    ],
    [{ ...pair, id: "h", amount: 80 }],
    [item],
  );
  expect(calcNet(r.edges).find((x) => x.payer_id === "A")?.amount).toBe(20);
});
it("protects library attachments and card records and still accepts v2/v3", async () => {
  const tables = Object.fromEntries(
    BACKUP_TABLES.family.map((k) => [k, []]),
  ) as Record<string, Record<string, unknown>[]>;
  tables.card_books = [
    { owner: "one", revision: 2, bills: [{ month: "2026-12" }] },
  ];
  tables.library_entries = [
    {
      id: "a",
      owner: "one",
      cover: "thumb",
      attachment: "pdf",
      url: "https://example.org/",
    },
  ];
  const b = await makeBackup("family", "work", tables);
  expect(b.version).toBe(5);
  expect(
    (await verifyBackup(JSON.parse(JSON.stringify(b)), "family")).tables,
  ).toEqual(tables);
  for (const version of [2, 3, 4]) {
    const legacy = structuredClone(b);
    legacy.version = version as 2 | 3 | 4;
    for (const k of [
      "settlement_offsets", ...(version<4?["library_entries","card_books"]:[]), ...(version === 2 ? ["shopping_purchases"] : []),
    ]) {
      delete legacy.tables[k];
      delete legacy.checksums[k];
      delete legacy.counts[k];
    }
    await verifyBackup(legacy, "family");
  }
  b.tables.library_entries[0].attachment = "altered";
  await expect(verifyBackup(b, "family")).rejects.toThrow();
});
