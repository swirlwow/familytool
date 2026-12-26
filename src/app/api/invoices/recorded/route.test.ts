import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock("@/lib/supabaseClient", () => ({ supabase: mocks }));
vi.mock("@/lib/api/workspaceAccess", () => ({ assertWorkspaceAccess: async (id: string) => id, WorkspaceAccessError: class extends Error {} }));
import { PATCH } from "./route";

const key = "invoice:11512:AB12345678", note = "發票 AB12345678";
const send = (extra: Record<string, unknown> = {}) => PATCH(new Request("http://localhost/api/invoices/recorded", {
  method: "PATCH", body: JSON.stringify({ workspace_id: "w", period: "11512", number: "AB12345678", entry_id: "e", matched: true, ...extra }),
}));
let entry: Record<string, unknown> | null, saved: { data: unknown; error: unknown };
let chain: Record<string, ReturnType<typeof vi.fn>>;
beforeEach(() => {
  entry = { id: "e", type: "expense", note: null, request_key: "old" };
  saved = { data: [{ id: "e" }], error: null };
  chain = {};
  for (const name of ["select", "eq", "is", "update"]) chain[name] = vi.fn(() => chain);
  chain.maybeSingle = vi.fn(async () => ({ data: entry, error: null }));
  (chain as unknown as { then: unknown }).then = (done: (value: unknown) => void) => done(saved);
  mocks.from.mockReturnValue(chain);
});

describe("matching an invoice to an existing entry", () => {
  it("changes only the key and the note, and only while the entry is unchanged", async () => {
    // The chain is thenable, so awaiting maybeSingle first keeps the read and the write apart.
    expect((await send()).status).toBe(200);
    expect(chain.update).toHaveBeenCalledExactlyOnceWith({ request_key: key, note });
    expect(chain.eq).toHaveBeenCalledWith("request_key", "old");
  });
  it("matches an entry that has no key yet", async () => {
    entry!.request_key = null;
    expect((await send()).status).toBe(200);
    expect(chain.is).toHaveBeenCalledWith("request_key", null);
  });
  it("refuses an entry that already belongs to another invoice, changed meanwhile, or is missing", async () => {
    entry!.request_key = "invoice:11512:ZZ99999999";
    expect((await send()).status).toBe(409);
    expect(chain.update).not.toHaveBeenCalled();
    entry!.request_key = "old"; saved = { data: [], error: null };
    expect((await send()).status).toBe(409);
    saved = { data: null, error: { code: "23505" } };
    expect((await send()).status).toBe(409);
    entry = null;
    expect((await send()).status).toBe(404);
  });
  it("updates the content only when asked and only over the text that was shown", async () => {
    entry!.consumption_content = null;
    expect((await send({ content: " 芋頭鮮奶 ", seen_content: null })).status).toBe(200);
    expect(chain.update).toHaveBeenLastCalledWith({ request_key: key, note, consumption_content: "芋頭鮮奶" });
    chain.update.mockClear();
    entry!.consumption_content = "剛改過";
    expect((await send({ content: "芋頭鮮奶", seen_content: null })).status).toBe(409);
    expect((await send({ content: "x".repeat(1001), seen_content: "剛改過" })).status).toBe(400);
    expect(chain.update).not.toHaveBeenCalled();
  });
  it("puts the earlier text back when a match is undone", async () => {
    entry = { id: "e", type: "expense", note: null, request_key: key, consumption_content: "芋頭鮮奶" };
    expect((await send({ matched: false, content: null, seen_content: "芋頭鮮奶" })).status).toBe(200);
    expect(chain.update).toHaveBeenCalledWith({ request_key: null, note: null, consumption_content: null });
  });
  it("keeps the note's own text when matching and undoing, and guards against a changed note", async () => {
    entry!.note = "早餐";
    expect(await (await send()).json()).toEqual({ success: true, note: `早餐；${note}` });
    expect(chain.eq).toHaveBeenCalledWith("note", "早餐");
    entry = { id: "e", type: "expense", note: `早餐；${note}`, request_key: key };
    expect((await send({ matched: false })).status).toBe(200);
    expect(chain.update).toHaveBeenLastCalledWith({ request_key: null, note: "早餐" });
  });
  it("leaves a number that was in the note before the match", async () => {
    entry = { id: "e", type: "expense", note, request_key: key };
    expect((await send({ matched: false, keep_note: true })).status).toBe(200);
    expect(chain.update).toHaveBeenLastCalledWith({ request_key: null, note });
  });
  it("rejects malformed input", async () => {
    for (const bad of [{ period: "11505" }, { number: "x" }, { entry_id: "" }, { matched: "yes" }]) expect((await send(bad)).status).toBe(400);
  });
});
