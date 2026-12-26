import { inflateSync } from "node:zlib";
import type { Prize } from "./prize";

/**
 * Cloud-invoice prizes are published only as PDFs of winning numbers, up to about 135 MB for the NT$500 tier.
 * The sorted PDFs are written page by page in number order, so a number is found by reading small byte ranges, as in a binary search.
 * The lists hold only invoices that qualified for the draw (carrier or donation code, not printed), so an exact match is enough.
 */
const SITE = "https://invoice.etax.nat.gov.tw/";
/** The latest draw, the one before it, and earlier ones. */
const PAGES = ["cloudNowNumber.html", "cloudLastNumber.html", "cloudListNumber.html"];
const TIERS: [RegExp, number][] = [[/百萬元/, 1_000_000], [/[兩二]千元/, 2_000], [/八百元/, 800], [/五百元/, 500]];
const WHOLE_FILE = 5_000_000;
/** Pages take 0.7 KB on average and 3.1 KB at most in the published files, so a probe this long always holds a whole one. */
const PROBE = 8_192;
const WINDOW = 131_072;

export type CloudTier = { url: string; amount: number };
type Anchor = { offset: number; first: string };
type SortedFile = { size: number; anchors: Anchor[]; /** From here on there are no more number pages. */ end: number };

export class CloudListError extends Error {}

/** 11508 covers July and August 2026, which the file names write as 20260708. */
export function filePrefix(period: string) {
  const month = Number(period.slice(3));
  return `${Number(period.slice(0, 3)) + 1911}${String(month - 1).padStart(2, "0")}${String(month).padStart(2, "0")}`;
}

/** Null when the page does not list the period. Throws when it does but a tier is missing, so that no tier is skipped silently. */
export function parseTiers(html: string, period: string): CloudTier[] | null {
  const links = [...html.matchAll(/href="(pdf\/(\d{8})_\d+_sorted_\w+\.pdf)"\s+title="([^"]*)"/g)].filter(match => match[2] === filePrefix(period));
  if (!links.length) return null;
  const tiers = links.map(([, path, , title]) => ({ url: SITE + path, amount: TIERS.find(([pattern]) => pattern.test(title))?.[1] ?? 0 }));
  if (tiers.some(tier => !tier.amount) || new Set(tiers.map(tier => tier.amount)).size !== TIERS.length) throw new CloudListError("TIERS");
  return tiers;
}

/** The number pages that lie completely inside this part of a file, in order. */
export function readPages(bytes: Buffer, start = 0): { offset: number; numbers: string[] }[] {
  const text = bytes.toString("latin1");
  const header = /\d+ 0 obj\s*<<([^>]*)>>\s*stream\r?\n/g;
  const pages: { offset: number; numbers: string[] }[] = [];
  for (let match = header.exec(text); match; match = header.exec(text)) {
    const length = Number(/\/Length (\d+)/.exec(match[1])?.[1]);
    const from = match.index + match[0].length, to = from + length;
    if (!length || to > bytes.length) continue;
    header.lastIndex = to;
    if (!match[1].includes("/FlateDecode")) continue;
    let content: string;
    try { content = inflateSync(bytes.subarray(from, to)).toString("latin1"); } catch { throw new CloudListError("PAGE"); }
    const numbers = [...content.matchAll(/\(([A-Z]{2}\d{8})\)\s*Tj/g)].map(found => found[1]);
    if (numbers.length) pages.push({ offset: start + match.index, numbers });
  }
  return pages;
}

const rank = (number: string) => ((number.charCodeAt(0) - 65) * 26 + number.charCodeAt(1) - 65) * 1e8 + Number(number.slice(2));

/** The server drops idle connections, which fails the next request on them, so try again before giving up. */
async function request(url: string, signal: AbortSignal, range?: [number, number]) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await fetch(url, { cache: "no-store", signal, headers: range ? { Range: `bytes=${range[0]}-${range[1] - 1}` } : {} });
      if (response.status !== (range ? 206 : 200)) throw new CloudListError(`HTTP_${response.status}`);
      return { bytes: Buffer.from(await response.arrayBuffer()), size: Number(/\/(\d+)$/.exec(response.headers.get("content-range") ?? "")?.[1]) };
    } catch (error) {
      if (error instanceof CloudListError || signal.aborted || attempt === 4) throw error;
    }
  }
}

async function readRange(url: string, from: number, to: number, size: number, signal: AbortSignal) {
  const { bytes } = await request(url, signal, [from, Math.min(to, size)]);
  if (bytes.length !== Math.min(to, size) - from) throw new CloudListError("SHORT");
  return readPages(bytes, from);
}

// Published files never change, so a warm server keeps what it has learned about them.
const wholeFiles = new Map<string, Set<string>>();
const sortedFiles = new Map<string, SortedFile>();

async function openSorted(url: string, signal: AbortSignal): Promise<SortedFile | Set<string>> {
  const known = sortedFiles.get(url) ?? wholeFiles.get(url);
  if (known) return known;
  const { bytes: start, size } = await request(url, signal, [0, PROBE]);
  const pages = readPages(start);
  if (!size || !pages.length) throw new CloudListError("FORMAT");
  if (size > WHOLE_FILE) {
    const file = { size, end: size, anchors: [{ offset: pages[0].offset, first: pages[0].numbers[0] }] };
    sortedFiles.set(url, file);
    return file;
  }
  const { bytes } = await request(url, signal);
  if (bytes.length !== size) throw new CloudListError("SHORT");
  const numbers = new Set(readPages(bytes).flatMap(page => page.numbers));
  wholeFiles.set(url, numbers);
  return numbers;
}

async function searchSorted(url: string, file: SortedFile, target: string, signal: AbortSignal): Promise<boolean> {
  for (let step = 0; step < 60; step += 1) {
    let low: Anchor | null = null, high: Anchor | null = null;
    for (const anchor of file.anchors) {
      if (anchor.first <= target) { if (!low || anchor.offset > low.offset) low = anchor; }
      else if (!high || anchor.offset < high.offset) high = anchor;
    }
    if (!low) return false; // Before the first number of the list.
    const until = high?.offset ?? file.end;
    if (until - low.offset <= WINDOW) {
      const pages = await readRange(url, low.offset, until + PROBE, file.size, signal);
      const page = pages.findLast(item => item.numbers[0] <= target);
      if (!page || pages[0].offset !== low.offset) throw new CloudListError("ORDER");
      return page.numbers.includes(target);
    }
    // Guess from the numbers first, and halve every other time so that uneven stretches cannot stall the search.
    const share = high && step % 2 === 0 ? (rank(target) - rank(low.first)) / (rank(high.first) - rank(low.first)) : 0.5;
    const span = until - low.offset - PROBE;
    const at = low.offset + PROBE + Math.floor(Math.min(0.98, Math.max(0.02, share)) * (span - PROBE));
    const [page] = await readRange(url, at, at + PROBE, file.size, signal);
    if (page) file.anchors.push({ offset: page.offset, first: page.numbers[0] });
    else file.end = Math.min(file.end, at);
  }
  throw new CloudListError("SEARCH");
}

export async function findTiers(period: string, signal: AbortSignal): Promise<CloudTier[] | null> {
  for (const page of PAGES) {
    const tiers = parseTiers((await request(SITE + page, signal)).bytes.toString("utf8"), period);
    if (tiers) return tiers;
  }
  return null;
}

/** The highest cloud prize of each number. Throws unless every number was checked against every tier. */
export async function findCloudPrizes(tiers: CloudTier[], numbers: string[], signal: AbortSignal): Promise<Record<string, Prize>> {
  const wins: Record<string, Prize> = {};
  const jobs: (() => Promise<void>)[] = [];
  for (const { url, amount } of tiers) {
    const file = await openSorted(url, signal);
    for (const number of numbers) {
      const record = (won: boolean) => { if (won && amount > (wins[number]?.amount ?? 0)) wins[number] = { name: "雲端發票專屬獎", amount }; };
      if (file instanceof Set) record(file.has(number));
      else jobs.push(async () => record(await searchSorted(url, file, number, signal)));
    }
  }
  // A few at a time, to stay light on the ministry's server.
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  }));
  return wins;
}
