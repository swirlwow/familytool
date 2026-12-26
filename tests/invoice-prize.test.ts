import { describe, expect, it } from "vitest";
import { claimRange, isWinning, knownWinning, officialPage, parseFeed, prizeFor, prizeOn, type Winning } from "@/lib/invoices/prize";
import type { Invoice } from "@/lib/invoices/parse";

const winning: Winning = { special: "89996565", grand: "91098182", first: ["54348835", "44991397", "06595111"], extraSixth: ["007"] };
const item = (title: string, body: string) => `<item><title>${title}</title><link>https://www.etax.nat.gov.tw/etw-main/ETW183W2_11509</link><description>${body}</description><pubDate>Wed, 25 Nov 2026 00:00:00 +0800</pubDate></item>`;
const body = "<p>特別獎：97606522</p><p>特獎：76160702</p><p>頭獎：02096005、28745017、76740352</p>";

describe("winning numbers", () => {
  it("reads one period from the feed, as CDATA or escaped markup", () => {
    const old = item("115年 07 ~ 08月", "<![CDATA[<p>特別獎：11111111</p><p>特獎：22222222</p><p>頭獎：33333333、44444444、55555555</p><p>增開六獎：123、456</p>]]>");
    const escaped = body.replace(/</g, "&lt;").replace(/>/g, "&gt;");
    for (const text of [`<![CDATA[${body}]]>`, escaped]) {
      const xml = `<rss><channel><title>統一發票</title>${old}${item("115年 09 ~ 10月", text)}</channel></rss>`;
      expect(parseFeed(xml, "11510")).toEqual(knownWinning("11510"));
      expect(parseFeed(xml, "11508")).toEqual({ special: "11111111", grand: "22222222", first: ["33333333", "44444444", "55555555"], extraSixth: ["123", "456"] });
      expect(parseFeed(xml, "11506")).toBeNull();
    }
  });
  it("refuses a period it cannot read in full, so a win is never missed silently", () => {
    expect(() => parseFeed(item("115年 09 ~ 10月", body.replace("、76740352", "")), "11510")).toThrow("WINNING_FORMAT");
    expect(() => parseFeed(item("115年 09 ~ 10月", "即將公布"), "11510")).toThrow("WINNING_FORMAT");
    expect([winning, null, {}, { ...winning, first: [] }, { ...winning, grand: "1" }].map(isWinning)).toEqual([true, false, false, false, false]);
  });
  it("awards the highest prize by trailing digits", () => {
    const cases: [string, string | null, number?][] = [
      ["89996565", "特別獎", 10_000_000], ["91098182", "特獎", 2_000_000], ["06595111", "頭獎", 200_000], ["16595111", "二獎", 40_000],
      ["11595111", "三獎", 10_000], ["11195111", "四獎", 4_000], ["11115111", "五獎", 1_000], ["11111111", "六獎", 200], ["11111007", "增開六獎", 200],
      ["09996565", null], ["11091182", null], ["54348836", null], ["11111011", null],
    ];
    for (const [digits, name, amount] of cases) expect(prizeFor(`AB${digits}`, winning)).toEqual(name ? { name, amount } : null);
  });
  it("keeps a prize that only the invoice service knows about", () => {
    const invoice = (number: string, won: boolean | null) => ({ number, prize: { won, amount: won ? 500 : null, status: "" } }) as Invoice;
    expect(prizeOn(invoice("AB00000000", true), winning)).toEqual({ name: "中獎", amount: 500 });
    expect(prizeOn(invoice("AB00000111", null), winning)).toEqual({ name: "六獎", amount: 200 });
    expect(prizeOn(invoice("AB00000111", null), null)).toBeNull();
  });
  it("gives the official claim dates, across the new year", () => {
    expect(claimRange("11508")).toEqual({ drawn: "2026-09-25", from: "2026-10-06", until: "2027-01-05" });
    expect(claimRange("11510")).toEqual({ drawn: "2026-11-25", from: "2026-12-06", until: "2027-03-05" });
    expect(claimRange("11512")).toEqual({ drawn: "2027-01-25", from: "2027-02-06", until: "2027-05-05" });
    expect(officialPage("11508")).toBe("https://www.etax.nat.gov.tw/etw-main/ETW183W2_11507");
  });
});
