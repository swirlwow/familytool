import { validQuoteDate } from "./investment-provenance";
import { calculateInvestmentSnapshot, transactionPayload, type InvestmentAccount, type InvestmentSecurity, type InvestmentSnapshot, type InvestmentTransaction } from "./investments";

/** A problem in the uploaded file; the message is safe to show. */
export class InvestmentImportError extends Error {}

function parseCsv(text: string) {
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i]; const next = text[i + 1];
    if (char === '"' && quoted && next === '"') { cell += '"'; i += 1; }
    else if (char === '"') quoted = !quoted;
    else if (char === "," && !quoted) { row.push(cell.trim()); cell = ""; }
    else if ((char === "\n" || char === "\r") && !quoted) { if (char === "\r" && next === "\n") i += 1; row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ""; }
    else cell += char;
  }
  row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); return rows;
}

const aliases: Record<string, string> = { 日期: "date", date: "date", 類型: "type", type: "type", 券商帳戶: "account", account: "account", 市場: "market", market: "market", 股票代號: "symbol", symbol: "symbol", 股票名稱: "name", name: "name", 股數: "quantity", quantity: "quantity", 成交價: "price", price: "price", 手續費: "fee", fee: "fee", 交易稅: "tax", tax: "tax", 股利金額: "cash", cash_amount: "cash", 實付實收金額: "settlement", settlement_amount: "settlement", 委託單號: "order_number", order_number: "order_number", 幣別: "currency", currency: "currency", 資料來源: "source", source: "source", 備註: "note", note: "note" };
const typeMap: Record<string, string> = { 買進: "buy", 買入: "buy", buy: "buy", 賣出: "sell", sell: "sell", 股利: "dividend", dividend: "dividend" };

type Existing = Pick<InvestmentSnapshot, "accounts" | "securities" | "transactions" | "dividends" | "corporate_actions">;

/** Validates the whole file against existing records without writing anything. */
export function planInvestmentImport(workspaceId: string, csvText: string, existing: Existing) {
  const csv = csvText.replace(/^\ufeff/, "");
  if (!csv.trim()) throw new InvestmentImportError("請選擇 CSV 檔案");
  const rows = parseCsv(csv);
  if (rows.length < 2) throw new InvestmentImportError("CSV 沒有可匯入的交易資料");
  const keys = rows[0].map((header) => aliases[header.trim().toLowerCase()] ?? aliases[header.trim()] ?? "");
  for (const required of ["date", "type", "account", "market", "symbol", "name"]) {
    if (!keys.includes(required)) throw new InvestmentImportError(`CSV 缺少必要欄位：${required}`);
  }

  const now = new Date().toISOString();
  const accounts: InvestmentAccount[] = [];
  const securities: InvestmentSecurity[] = [];
  const payloads = rows.slice(1).map((row, index) => {
    const line = index + 2;
    const values = Object.fromEntries(keys.map((key, i) => [key, row[i] ?? ""]));
    const accountName = values.account.trim();
    const symbol = values.symbol.trim().toUpperCase();
    const name = values.name.trim();
    const market = (values.market.trim() || "TWSE").toUpperCase();
    if (!accountName || !symbol || !name) throw new InvestmentImportError(`第 ${line} 列缺少帳戶或股票資料`);
    if (!validQuoteDate(values.date)) throw new InvestmentImportError(`第 ${line} 列交易日期格式不正確，請使用 YYYY-MM-DD`);

    let account = [...existing.accounts, ...accounts].find((item) => item.name === accountName);
    if (!account) {
      account = { id: crypto.randomUUID(), workspace_id: workspaceId, name: accountName, broker: null, currency: "TWD", sort_order: 0, is_active: true, note: null, created_at: now, updated_at: now };
      accounts.push(account);
    }
    let security = [...existing.securities, ...securities].find((item) => item.symbol === symbol && item.market === market);
    if (!security) {
      security = { id: crypto.randomUUID(), workspace_id: workspaceId, symbol, name, market, currency: "TWD", current_price: null, current_price_date: null, sort_order: 0, is_active: true, note: null, created_at: now, updated_at: now };
      securities.push(security);
    }
    try {
      return transactionPayload(workspaceId, {
        account_id: account.id, security_id: security.id,
        transaction_type: typeMap[values.type.trim().toLowerCase()] ?? "",
        trade_date: values.date, quantity: values.quantity, price: values.price, fee: values.fee, tax: values.tax,
        cash_amount: values.cash, settlement_amount: values.settlement, order_number: values.order_number,
        currency: values.currency || "TWD", source: values.source === "excel" ? "excel" : "csv", note: values.note,
      });
    } catch (error) {
      throw new InvestmentImportError(`第 ${line} 列：${error instanceof Error ? error.message : "資料不正確"}`);
    }
  });

  // Same-day trades are replayed in insertion order. Our own export lists the newest first.
  if (payloads[0].trade_date > payloads[payloads.length - 1].trade_date) payloads.reverse();
  const start = Date.now();
  const candidates = payloads.map((payload, index) => {
    const created = new Date(start + index).toISOString();
    return { ...payload, id: `candidate-${index}`, created_at: created, updated_at: created } as InvestmentTransaction;
  });
  try {
    calculateInvestmentSnapshot([...existing.accounts, ...accounts], [...existing.securities, ...securities], [...existing.transactions, ...candidates], existing.dividends, existing.corporate_actions);
  } catch (error) {
    throw new InvestmentImportError(error instanceof Error ? error.message : "交易資料無法計算");
  }
  return { accounts, securities, transactions: payloads };
}
