import { deflateSync } from "node:zlib";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CloudListError, filePrefix, findCloudPrizes, parseTiers, readPages } from "@/lib/invoices/cloud";
import { prizeOn, type Winning } from "@/lib/invoices/prize";
import type { Invoice } from "@/lib/invoices/parse";

const link = (period: string, letter: string, title: string) => `<a href="pdf/${period}_20260925124717_sorted_AI_${letter}.pdf" title="${title}獎中獎號碼清單PDF檔(已排序)">`;
const all = (period: string) => [["D", "五百元"], ["E", "八百元"], ["B", "兩千元"], ["C", "百萬元"]].map(([letter, title]) => link(period, letter, title)).join("\n");

/** Same layout as the ministry's files: one compressed stream of 50 numbers per page, then objects without numbers. */
function pdf(numbers: string[], trailer = 0) {
  const parts: Buffer[] = [Buffer.from("%PDF-1.5\n")];
  let id = 5;
  const add = (content: string) => {
    const data = deflateSync(content);
    parts.push(Buffer.from(`${id += 1} 0 obj\n<</Filter/FlateDecode/Length ${data.length}>>stream\n`), data, Buffer.from("\nendstream\nendobj\n"));
  };
  for (let start = 0; start < numbers.length; start += 50) add(numbers.slice(start, start + 50).map(number => `BT\n/F1 18 Tf\n(${number})Tj\n0 g\nET`).join("\n"));
  parts.push(Buffer.alloc(trailer, " "), Buffer.from("%%EOF\n"));
  return Buffer.concat(parts);
}
function serve(files: Record<string, Buffer>, seen: string[] = []) {
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: { headers: Record<string, string> }) => {
    seen.push(url);
    const file = files[url], range = /bytes=(\d+)-(\d+)/.exec(init.headers.Range ?? "");
    if (!file) return new Response(null, { status: 404 });
    if (!range) return new Response(new Uint8Array(file));
    return new Response(new Uint8Array(file.subarray(Number(range[1]), Number(range[2]) + 1)), { status: 206, headers: { "content-range": `bytes ${range[1]}-${range[2]}/${file.length}` } });
  }));
  return seen;
}
const signal = new AbortController().signal;
const number = (prefix: string, value: number) => prefix + String(value).padStart(8, "0");
afterEach(() => vi.unstubAllGlobals());

describe("cloud invoice prizes", () => {
  it("finds the four sorted lists of one period and refuses an incomplete set", () => {
    expect(filePrefix("11508")).toBe("20260708");
    expect(filePrefix("11602")).toBe("20270102");
    const tiers = parseTiers(all("20260506") + all("20260708"), "11508")!;
    expect(tiers.map(tier => tier.amount)).toEqual([500, 800, 2_000, 1_000_000]);
    expect(tiers.every(tier => tier.url.startsWith("https://invoice.etax.nat.gov.tw/pdf/20260708_"))).toBe(true);
    expect(parseTiers(all("20260506"), "11508")).toBeNull();
    expect(() => parseTiers(link("20260708", "D", "五百元"), "11508")).toThrow(CloudListError);
    expect(() => parseTiers(all("20260708") + link("20260708", "F", "三百元"), "11508")).toThrow(CloudListError);
  });
  it("looks numbers up in a large file without downloading it", async () => {
    // Uneven on purpose: a dense prefix, a sparse one and a jump between prefixes.
    const list = [...Array.from({ length: 400_000 }, (_, index) => number("CG", 31 + index * 7)), ...Array.from({ length: 200_000 }, (_, index) => number("DV", 90_000_000 + index * 3))];
    const file = pdf(list, 3_000_000), url = "https://test/large.pdf";
    expect(file.length).toBeGreaterThan(5_000_000);
    const seen = serve({ [url]: file });
    const present = [list[0], list[49], list[50], list[123_456], list[399_999], list[400_000], list.at(-1)!];
    const absent = [number("CG", 30), number("CG", 32), number("CG", 7 * 200_000), number("CZ", 5), number("DV", 90_000_001), number("DV", 99_999_999), number("AA", 1), number("ZZ", 1)];
    const wins = await findCloudPrizes([{ url, amount: 500 }], [...present, ...absent], signal);
    expect(Object.keys(wins).sort()).toEqual([...present].sort());
    expect(seen.length).toBeLessThan(200);
  }, 30_000);
  it("reads small files whole and keeps the highest prize", async () => {
    serve({ "https://test/a": pdf([number("AB", 1), number("AB", 2)]), "https://test/b": pdf([number("AB", 2)]) });
    expect(await findCloudPrizes([{ url: "https://test/a", amount: 800 }, { url: "https://test/b", amount: 2_000 }], [number("AB", 1), number("AB", 2), number("AB", 3)], signal))
      .toEqual({ AB00000001: { name: "雲端發票專屬獎", amount: 800 }, AB00000002: { name: "雲端發票專屬獎", amount: 2_000 } });
  });
  it("fails instead of reporting no prize when a list cannot be read", async () => {
    serve({ "https://test/empty": pdf([]) });
    await expect(findCloudPrizes([{ url: "https://test/empty", amount: 500 }], ["AB00000001"], signal)).rejects.toThrow(CloudListError);
    await expect(findCloudPrizes([{ url: "https://test/gone", amount: 500 }], ["AB00000001"], signal)).rejects.toThrow("HTTP_404");
    const broken = pdf([number("AB", 1)]);
    broken.fill(0, broken.indexOf("stream\n") + 7, broken.indexOf("stream\n") + 20);
    expect(() => readPages(broken)).toThrow(CloudListError);
  });
  it("shows the higher of a regular and a cloud prize", () => {
    const invoice = { number: "AB00005111", prize: { won: null, amount: null, status: "" } } as Invoice;
    const winning: Winning = { special: "89996565", grand: "91098182", first: ["06595111"], extraSixth: [] };
    expect(prizeOn(invoice, winning, { name: "雲端發票專屬獎", amount: 500 })).toEqual({ name: "五獎", amount: 1_000 });
    expect(prizeOn(invoice, winning, { name: "雲端發票專屬獎", amount: 2_000 })).toEqual({ name: "雲端發票專屬獎", amount: 2_000 });
    expect(prizeOn(invoice, null, { name: "雲端發票專屬獎", amount: 500 })).toEqual({ name: "雲端發票專屬獎", amount: 500 });
  });
});
