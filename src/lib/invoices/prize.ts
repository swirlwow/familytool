import { isPeriod, periodRange, shiftDate } from "./period";
import type { Invoice } from "./parse";

/** Numbers published by the Ministry of Finance for one period. They never change once drawn. */
export type Winning = { special: string; grand: string; first: string[]; extraSixth: string[] };
export type Prize = { name: string; amount: number };

export const FEED_URL = "https://invoice.etax.nat.gov.tw/invoice.xml";
/** The ministry names its pages by the first month of the period. */
export const officialPage = (period: string) => `https://www.etax.nat.gov.tw/etw-main/ETW183W2_${Number(period) - 1}`;

/** Checked against the official pages on 2026-12-26, so these periods work even when the feed cannot be reached. */
const known: Record<string, Winning> = {
  "11508": { special: "89996565", grand: "91098182", first: ["54348835", "44991397", "06595111"], extraSixth: [] },
  "11510": { special: "97606522", grand: "76160702", first: ["02096005", "28745017", "76740352"], extraSixth: [] },
};
export const knownWinning = (period: string): Winning | null => known[period] ?? null;

export function isWinning(value: unknown): value is Winning {
  const item = value as Winning | null;
  const list = (numbers: unknown, digits: RegExp) => Array.isArray(numbers) && numbers.every(number => typeof number === "string" && digits.test(number));
  return !!item && typeof item === "object" && list([item.special, item.grand], /^\d{8}$/) && list(item.first, /^\d{8}$/) && item.first.length > 0 && list(item.extraSixth, /^\d{3}$/);
}

/** Reads one period from the ministry's feed. Returns null when the period is absent, and throws when it is there but unreadable. */
export function parseFeed(xml: string, period: string): Winning | null {
  for (const [item] of xml.matchAll(/<item\b[\s\S]*?<\/item>/g)) {
    const text = item.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/<!\[CDATA\[|\]\]>/g, "").replace(/<[^>]*>/g, "\n");
    const title = /(\d{3})\s*年\s*\d{1,2}\s*月?\s*[~～\-－至、]\s*(\d{1,2})\s*月/.exec(text);
    if (!title || `${title[1]}${title[2].padStart(2, "0")}` !== period) continue;
    const numbers = (label: string, digits: number) => {
      const found = new RegExp(`${label}[^\\d\\n]*((?:\\d+[^\\d\\n]*)+)`).exec(text)?.[1] ?? "";
      return found.match(/\d+/g)?.filter(number => number.length === digits) ?? [];
    };
    const winning = { special: numbers("特別獎", 8)[0], grand: numbers("特獎", 8)[0], first: numbers("頭獎", 8), extraSixth: numbers("增開六獎", 3) };
    // Three first prizes are always drawn. Fewer means that the text was misread, and a win could be missed.
    if (!isWinning(winning) || winning.first.length < 3) throw new Error("WINNING_FORMAT");
    return winning;
  }
  return null;
}

const tiers: [number, string, number][] = [[8, "頭獎", 200_000], [7, "二獎", 40_000], [6, "三獎", 10_000], [5, "四獎", 4_000], [4, "五獎", 1_000], [3, "六獎", 200]];

/** Only the highest prize counts: one invoice can claim one. Cloud-only prizes are looked up in cloud.ts. */
export function prizeFor(invoiceNumber: string, winning: Winning): Prize | null {
  const digits = invoiceNumber.slice(-8);
  if (digits === winning.special) return { name: "特別獎", amount: 10_000_000 };
  if (digits === winning.grand) return { name: "特獎", amount: 2_000_000 };
  for (const [length, name, amount] of tiers) {
    if (winning.first.some(number => number.slice(-length) === digits.slice(-length))) return { name, amount };
  }
  return winning.extraSixth.includes(digits.slice(-3)) ? { name: "增開六獎", amount: 200 } : null;
}

/** What the page shows: the higher of our own two checks, then whatever the invoice service reported. */
export function prizeOn(invoice: Invoice, winning: Winning | null, cloud: Prize | null = null): { name: string; amount: number | null } | null {
  const regular = winning && prizeFor(invoice.number, winning);
  return (cloud && regular ? (cloud.amount > regular.amount ? cloud : regular) : cloud ?? regular) ?? (invoice.prize.won ? { name: "中獎", amount: invoice.prize.amount } : null);
}

/** Drawn on the 25th after the period, then claimable from the 6th of the next month for three months. */
export function claimRange(period: string) {
  const drawn = shiftDate(periodRange(period).to, 25);
  const [year, month] = drawn.split("-").map(Number);
  const day = (add: number, date: number) => new Date(Date.UTC(year, month - 1 + add, date)).toISOString().slice(0, 10);
  return { drawn, from: day(1, 6), until: day(4, 5) };
}

const storageKey = (period: string) => `familytool.invoices.v1.winning.${period}`;

/** Winning numbers are public, so the browser may keep them. */
export function savedWinning(period: string): Winning | null {
  if (!isPeriod(period)) return null;
  try {
    const value: unknown = JSON.parse(localStorage.getItem(storageKey(period)) || "null");
    return isWinning(value) ? value : null;
  } catch {
    return null;
  }
}

export function saveWinning(period: string, winning: Winning) {
  try { localStorage.setItem(storageKey(period), JSON.stringify(winning)); } catch { /* Shown until the page closes. */ }
}

/** How many numbers one request looks up, so that it finishes well within the server's time limit. */
export const CLOUD_BATCH = 20;
/** Which numbers were looked up among the cloud-invoice prizes, and which of them won. */
export type CloudChecked = { numbers: string[]; wins: Record<string, Prize> };
export const noCloudChecked: CloudChecked = { numbers: [], wins: {} };
const cloudKey = (period: string) => `familytool.invoices.v1.cloud.${period}`;

export function isPrizes(value: unknown): value is Record<string, Prize> {
  return !!value && typeof value === "object" && !Array.isArray(value)
    && Object.values(value).every(prize => !!prize && typeof prize.name === "string" && typeof prize.amount === "number");
}

/** Keeps invoice numbers only, in this browser, so that a checked period is not looked up again. */
export function savedCloud(period: string): CloudChecked {
  try {
    const value = JSON.parse(localStorage.getItem(cloudKey(period)) || "null") as CloudChecked | null;
    return value && Array.isArray(value.numbers) && value.numbers.every(number => typeof number === "string") && isPrizes(value.wins) ? value : noCloudChecked;
  } catch {
    return noCloudChecked;
  }
}

export function saveCloud(period: string, checked: CloudChecked) {
  try { localStorage.setItem(cloudKey(period), JSON.stringify(checked)); } catch { /* Shown until the page closes. */ }
}
