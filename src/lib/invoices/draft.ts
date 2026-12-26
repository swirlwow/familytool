import { shiftDate } from "./period";
import type { Invoice } from "./parse";

export type RecordedEntry = {
  id: string;
  entry_date: string;
  amount: number;
  merchant: string | null;
  consumption_content: string | null;
  request_key: string | null;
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

export const canImport = (invoice: Invoice) => !invoice.conflict && invoice.amount > 0 && ["TWD", "NTD"].includes(invoice.currency);

/** Card purchases are often entered a day or two late, so look three days either way. */
export function findRecorded(period: string, invoice: Invoice, entries: RecordedEntry[]) {
  const imported = entries.find(entry => entry.request_key === importKey(period, invoice.number)) ?? null;
  if (imported) return { imported, similar: [] };
  const from = shiftDate(invoice.date, -3), to = shiftDate(invoice.date, 3);
  return {
    imported,
    similar: entries.filter(entry => !entry.request_key?.startsWith("invoice:") && Number(entry.amount) === invoice.amount
      && entry.entry_date >= from && entry.entry_date <= to),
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
