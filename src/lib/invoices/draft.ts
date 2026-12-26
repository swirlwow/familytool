import type { Invoice } from "./parse";

export type RecordedEntry = {
  id: string;
  entry_date: string;
  amount: number;
  merchant: string | null;
  consumption_content: string | null;
  request_key: string | null;
  note: string | null;
  category_id: string | null;
  pay_method: string | null;
  payer_id: string | null;
  bill_instance_id: string | null;
  ledger_splits: { payer_id: string; amount: number }[] | null;
};

export type Draft = {
  merchant: string;
  group: string;
  category_id: string;
  pay_method: string;
  payer_id: string;
  consumption_content: string;
  splits: { payer_id: string; amount: number }[];
};

/** Stored as the ledger request key, so the database itself refuses to record one invoice twice. */
export const importKey = (period: string, number: string) => `invoice:${period}:${number}`;

export const invoiceNote = (number: string) => `發票 ${number}`;

/** Adds the invoice number after what the note already says, once. */
export function addInvoiceNote(note: string | null, number: string) {
  if (note?.includes(number)) return note;
  return note?.trim() ? `${note}；${invoiceNote(number)}` : invoiceNote(number);
}

/** Takes the number away again, but only from the end, where addInvoiceNote puts it. */
export function removeInvoiceNote(note: string | null, number: string) {
  const mark = invoiceNote(number);
  if (!note?.endsWith(mark)) return note;
  return note.slice(0, -mark.length).replace(/；$/, "") || null;
}

const dayGap = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

export function gapLabel(invoiceDate: string, entryDate: string) {
  const days = dayGap(invoiceDate, entryDate);
  return days ? `${entryDate < invoiceDate ? "早" : "晚"} ${days} 天` : "同一天";
}

export const canImport = (invoice: Invoice) => !invoice.conflict && invoice.amount > 0 && ["TWD", "NTD"].includes(invoice.currency);

/** Card purchases are often entered a day or two late, so look three days either way. */
const PURCHASE_DAYS = 3;
/** Metered bills are paid weeks from the invoice date. Their amounts vary, so neighbouring bills rarely look alike. */
const METERED_DAYS = 45;
/** Phone, internet and other fixed fees repeat the same amount monthly, so stay well within one month. */
const FIXED_DAYS = 20;
export const MAX_MATCH_DAYS = METERED_DAYS;

const services = [
  { invoice: /石油氣|天然氣|瓦斯股份|瓦斯費|氣費/, entry: /石油氣|天然氣|瓦斯|氣費/, days: METERED_DAYS },
  { invoice: /台灣電力|臺灣電力|(?<!充)電費/, entry: /台電|台灣電力|臺灣電力|(?<!充)電費/, days: METERED_DAYS },
  { invoice: /自來水|水費/, entry: /自來水|水費/, days: METERED_DAYS },
  { invoice: /電信|台灣大哥大|臺灣大哥大|遠傳|寬頻|網路費/, entry: /電信|台灣大|臺灣大|遠傳|寬頻|網路費|手機費|電話費/, days: FIXED_DAYS },
];

/** How far apart the two dates may be. Only entries that name the same service, or bill payments to the same shop, get more than three days. */
function matchDays(invoice: Invoice, entry: RecordedEntry) {
  const printed = [invoice.seller, ...invoice.items.map(item => item.name)].join(" ");
  const written = [entry.merchant, entry.consumption_content, entry.note].filter(Boolean).join(" ");
  const service = services.find(item => item.invoice.test(printed) && item.entry.test(written));
  if (service) return service.days;
  const merchant = entry.merchant?.trim().toLocaleLowerCase();
  return entry.bill_instance_id && merchant && invoice.seller.toLocaleLowerCase().includes(merchant) ? FIXED_DAYS : PURCHASE_DAYS;
}

export function findRecorded(period: string, invoice: Invoice, entries: RecordedEntry[]) {
  const imported = entries.find(entry => entry.request_key === importKey(period, invoice.number)) ?? null;
  if (imported) return { imported, similar: [] };
  return {
    imported,
    similar: entries.filter(entry => !entry.request_key?.startsWith("invoice:") && Number(entry.amount) === invoice.amount
      && dayGap(invoice.date, entry.entry_date) <= matchDays(invoice, entry))
      .sort((a, b) => dayGap(invoice.date, a.entry_date) - dayGap(invoice.date, b.entry_date)),
  };
}

const aliases: [RegExp, string][] = [
  [/統一超商/, "7-ELEVEN"], [/富邦媒體/, "momo"], [/網路家庭/, "PChome"], [/樂購蝦皮/, "蝦皮"],
];

/** Uses the family's own shop name when the registered company name points to one. */
export function merchantFor(seller: string, known: string[]) {
  const lower = seller.toLocaleLowerCase();
  const direct = known.filter(name => lower.includes(name.toLocaleLowerCase())).sort((a, b) => b.length - a.length)[0];
  if (direct) return direct;
  const alias = aliases.find(([pattern]) => pattern.test(seller))?.[1].toLocaleLowerCase();
  return known.find(name => name.toLocaleLowerCase() === alias) ?? seller;
}

export function contentFor(invoice: Invoice) {
  const content = invoice.items.map(item => (item.quantity && item.quantity !== 1 ? `${item.name} x${item.quantity}` : item.name)).join("、");
  return content.length > 1000 ? `${content.slice(0, 999)}…` : content;
}

/** Same halving as the ledger form. */
export function evenSplit(amount: number, payerId: string, payers: { id: string }[]) {
  const other = payers.find(payer => payer.id !== payerId)?.id ?? "";
  return payerId && other ? [{ payer_id: other, amount: Math.round((amount / 2) * 100) / 100 }] : [];
}
