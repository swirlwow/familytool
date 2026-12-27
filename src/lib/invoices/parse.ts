/** amount is the subtotal of the line, and negative for a discount. */
export type InvoiceItem = { name: string; quantity: number | null; unitPrice?: number | null; amount: number | null };
export type Invoice = {
  number: string;
  date: string;
  amount: number;
  currency: string;
  seller: string;
  sellerCategory: string;
  items: InvoiceItem[];
  /** Set when one invoice number arrived with different dates or amounts, so neither can be trusted. */
  conflict?: boolean;
  /** A donated invoice cannot be claimed. */
  donated?: boolean;
  /** won: null means that the service sent nothing we can read as a draw result. */
  prize: { won: boolean | null; amount: number | null; status: string };
};
/** notes describe parts of the reply that could not be read, by field name and draw status only. */
export type InvoicePage = { invoices: Invoice[]; totalPages: number; totalCount: number | null; notes: string[]; rowIds: string[] };

type Row = Record<string, unknown>;

/** Carries field names only. Never put field values in the message: they are purchase records. */
export class InvoiceFormatError extends Error {
  constructor(public readonly fields: string[]) {
    super("INVOICE_FORMAT");
    this.name = "InvoiceFormatError";
  }
}

const isRow = (value: unknown): value is Row => !!value && typeof value === "object" && !Array.isArray(value);
const plain = (key: string) => key.toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
const invoiceNumber = (value: unknown) =>
  typeof value === "string" && /^[A-Z]{2}[-\s]?\d{8}$/.test(value.trim()) ? value.trim().replace(/[-\s]/g, "") : "";

// The service documents which facts it returns but not the JSON keys. A real reply uses invoice_number,
// invoice_datetime, price, local_price, currency, seller, items, winning_status and winning_amount.
// The keys inside seller and items are not confirmed yet, so likely spellings stay accepted.
const names = {
  date: ["issuedat", "invoicedate", "issuedate", "invoicetime", "issuetime", "invoicedatetime", "datetime", "date", "開立時間", "開立日期"],
  amount: ["price", "amount", "totalamount", "invoiceamount", "total", "totalprice", "localprice", "金額", "總金額"],
  currency: ["currency", "currencycode", "幣別"],
  seller: ["seller", "store", "merchant", "shop", "vendor", "賣方"],
  sellerName: ["storename", "shopname", "sellername", "merchantname", "name", "店名"],
  sellerCategory: ["sellercategory", "storecategory", "category", "categoryname", "分類"],
  items: ["items", "details", "products", "lineitems", "invoiceitems", "品項"],
  itemName: ["name", "description", "itemname", "productname", "名稱"],
  itemQuantity: ["quantity", "qty", "數量"],
  itemUnitPrice: ["unitprice", "itemprice", "單價"],
  itemAmount: ["subtotal", "amount", "itemamount", "total", "totalprice", "totalamount", "小計", "金額"],
  itemPrice: ["price", "localprice"],
  pages: ["totalpages", "pagecount"],
  count: ["totalcount", "total", "count"],
};

function pick(row: Row, keys: string[]) {
  const found = new Map(Object.entries(row).map(([key, value]) => [plain(key), value]));
  for (const key of keys) {
    const value = found.get(key);
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function number(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value !== "string") return null;
  const text = value.replace(/[,\s$]|NT/g, "");
  return /^-?\d+(\.\d+)?$/.test(text) ? Number(text) : null;
}

const text = (value: unknown) => (typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "");

/** Reads the calendar day in Taiwan. A time without an offset is already Taiwan time. */
export function invoiceDate(value: unknown): string {
  let year = 0, month = 0, day = 0;
  const raw = typeof value === "number" ? String(value) : text(value);
  const taiwanDay = (instant: Date) => (Number.isNaN(instant.getTime()) ? "" :
    new Date(instant.getTime() + 8 * 3_600_000).toISOString().slice(0, 10));
  if (/^\d{10}$/.test(raw)) return taiwanDay(new Date(Number(raw) * 1000));
  if (/^\d{13}$/.test(raw)) return taiwanDay(new Date(Number(raw)));
  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/i.test(raw)) return taiwanDay(new Date(raw));
  const parts = raw.match(/^(\d{3,4})[-/.年](\d{1,2})[-/.月](\d{1,2})(?!\d)/)
    ?? raw.match(/^(\d{4})(\d{2})(\d{2})(?:\d{6})?$/) ?? raw.match(/^(\d{3})(\d{2})(\d{2})$/);
  if (!parts) return "";
  [year, month, day] = parts.slice(1).map(Number);
  if (year < 1000) year += 1911;
  const date = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const check = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(check.getTime()) && check.toISOString().slice(0, 10) === date ? date : "";
}

function prizeOf(row: Row): Invoice["prize"] {
  const related: [string, unknown][] = [];
  const isPrize = (key: string) => /prize|award|winning|iswon|^won$|^win$|lottery|中獎/.test(key);
  for (const [key, value] of Object.entries(row)) {
    if (!isPrize(plain(key))) continue;
    if (isRow(value)) for (const [inner, field] of Object.entries(value)) related.push([plain(inner), field]);
    else related.push([plain(key), value]);
  }
  let amount: number | null = null, flag: boolean | null = null, status = "";
  for (const [key, value] of related) {
    if (typeof value === "boolean") flag = value;
    else if (/amount|money|金額/.test(key)) amount = number(value);
    else if (typeof value === "string" && !status) status = text(value);
  }
  if (amount !== null && amount > 0) return { won: true, amount, status };
  if (flag !== null) return { won: flag, amount: null, status };
  const negative = /未|無|沒|待|尚|not|non|no_|^no|lose|lost|pending|wait|un/i.test(status);
  if (status && !negative && /中獎|won|win|獎/i.test(status)) return { won: true, amount: null, status };
  if (/未中|沒中|無中|not|lose|lost|^no/i.test(status)) return { won: false, amount: null, status };
  return { won: null, amount: null, status };
}

function parseInvoice(row: Row): Invoice {
  const id = invoiceNumber(row.invoice_number) || (Object.values(row).map(invoiceNumber).find(Boolean) ?? "");
  const date = invoiceDate(pick(row, names.date));
  const amount = number(pick(row, names.amount));
  if (!id || !date || amount === null) {
    const missing = [!id && "發票號碼", !date && "日期", amount === null && "金額"].filter(Boolean);
    throw new InvoiceFormatError([`讀不到${missing.join("、")}`, ...Object.keys(row)]);
  }
  const sellerValue = pick(row, names.seller);
  const seller = isRow(sellerValue) ? sellerValue : null;
  const items = pick(row, names.items);
  return {
    number: id, date, amount,
    currency: (text(pick(row, names.currency)) || "TWD").toUpperCase(),
    seller: text(seller ? pick(seller, names.sellerName) : pick(row, names.sellerName) ?? sellerValue),
    sellerCategory: text(pick(seller ?? row, names.sellerCategory)),
    items: readItems((Array.isArray(items) ? items : []).filter(isRow), amount),
    ...(row.is_donated === true ? { donated: true } : {}),
    prize: prizeOf(row),
  };
}

/** A bare "price" may be the unit price or the subtotal. Read it the way that adds up to the invoice total. */
function readItems(rows: Row[], total: number): InvoiceItem[] {
  const items = rows.map(row => ({
    name: text(pick(row, names.itemName)), quantity: number(pick(row, names.itemQuantity)),
    unitPrice: number(pick(row, names.itemUnitPrice)), amount: number(pick(row, names.itemAmount)), price: number(pick(row, names.itemPrice)),
  })).filter(item => item.name);
  const read = (priceIsUnit: boolean) => items.map(({ price, ...item }): InvoiceItem => {
    const unitPrice = item.unitPrice ?? (priceIsUnit || item.amount !== null ? price : null);
    const amount = item.amount ?? (priceIsUnit || price === null ? (unitPrice === null ? null : cents(unitPrice * (item.quantity ?? 1))) : price);
    return { ...item, unitPrice, amount };
  });
  const asSubtotal = read(false);
  return itemsTotal(asSubtotal) === total ? asSubtotal : itemsTotal(read(true)) === total ? read(true) : asSubtotal;
}
const cents = (value: number) => Math.round(value * 100) / 100;

/** Null when any line has no readable amount. */
export function itemsTotal(items: InvoiceItem[]) {
  return items.length && items.every(item => item.amount !== null) ? cents(items.reduce((sum, item) => sum + item.amount!, 0)) : null;
}

/** Reports readable gaps without including any purchase data. */
function gaps(row: Row, invoice: Invoice): string[] {
  const notes: string[] = [];
  const seller = pick(row, names.seller), items = pick(row, names.items);
  if (!invoice.seller) notes.push(isRow(seller) ? `店家欄位：${Object.keys(seller).join("、")}` : "店家沒有資料");
  if (Array.isArray(items) && items.length && !invoice.items.length) notes.push(isRow(items[0]) ? `品項欄位：${Object.keys(items[0]).join("、")}` : "品項格式不同");
  if (Array.isArray(items) && isRow(items[0]) && invoice.items.some(item => item.amount === null)) notes.push(`品項金額欄位：${Object.keys(items[0]).join("、")}`);
  const price = number(row.price), local = number(row.local_price);
  if (canCompare(invoice.currency) && price !== null && local !== null && price !== local) notes.push("price 與 local_price 的金額不同，目前採用 price");
  const status = pick(row, ["winningstatus"]);
  if (invoice.prize.won === null && ["string", "number"].includes(typeof status) && !/未|待|^unchecked$/i.test(String(status))) notes.push(`中獎狀態代碼：${String(status).slice(0, 30)}`);
  return notes;
}
const canCompare = (currency: string) => currency === "TWD" || currency === "NTD";

/** Finds the invoice list wherever the service nests it. */
function findList(value: unknown, depth = 0): Row[] | null {
  if (depth > 5) return null;
  if (Array.isArray(value)) {
    const rows = value.filter(isRow);
    return rows.length && rows.some(row => Object.values(row).some(invoiceNumber)) ? rows : null;
  }
  if (!isRow(value)) return null;
  for (const child of Object.values(value)) {
    const found = findList(child, depth + 1);
    if (found) return found;
  }
  return null;
}

function findPaging(value: unknown, depth = 0): { pages: number; count: number | null } | null {
  if (!isRow(value) || depth > 5) return null;
  const pages = number(pick(value, names.pages));
  if (pages !== null) return { pages, count: number(pick(value, names.count)) };
  for (const child of Object.values(value)) {
    const found = findPaging(child, depth + 1);
    if (found) return found;
  }
  return null;
}

export function parseInvoicePage(payload: unknown): InvoicePage {
  const paging = findPaging(payload);
  const rows = findList(payload);
  // No recognisable list is only "no invoices" when the service itself says that the count is zero.
  if (!paging || (!rows && paging.count !== 0)) throw new InvoiceFormatError(isRow(payload) ? Object.keys(payload) : []);
  const invoices = (rows ?? []).map(parseInvoice);
  const notes = [...new Set(invoices.flatMap((invoice, index) => gaps(rows![index], invoice)))];
  return { invoices, totalPages: Math.max(1, paging.pages), totalCount: paging.count, notes,
    rowIds: invoices.map((invoice, index) => String(rows![index].id ?? invoice.number)) };
}
