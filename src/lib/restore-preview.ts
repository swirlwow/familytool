import {
  BACKUP_TABLES,
  canonical,
  verifyBackup,
  type Backup,
} from "./backup-format";
const labels: Record<string, string> = {
  ledger_entries: "記帳",
  ledger_splits: "拆帳",
  settlements: "還款",
  settlement_items: "還款分配",
  settlement_offsets: "雙向抵扣",
  bill_instances: "帳單",
  bill_templates: "帳單範本",
  library_entries: "我的資料庫",
  card_books: "信用卡帳本",
  notes: "記事",
  stickies: "便條紙",
  sticky_items: "便條清單",
  calendar_events: "行事曆",
  investment_transactions: "投資交易",
  workspaces: "工作區",
  user_workspaces: "工作區成員",
  members: "成員",
  accounts: "帳戶",
  account_records: "帳戶紀錄",
  categories: "分類",
  category_groups: "分類群組",
  ledger_categories: "記帳分類",
  ledger_merchants: "商家",
  payers: "付款人",
  payment_methods: "付款方式",
  payments: "付款",
  settlement_split_links: "結清連結",
  shopping_items: "購物清單",
  shopping_item_sources: "購物來源",
  shopping_purchases: "採購紀錄",
  investment_accounts: "投資帳戶",
  investment_securities: "投資標的",
  investment_dividends: "股利",
  investment_corporate_actions: "公司行動",
};
export async function readBackup(file: Blob, scope: string) {
  if (!scope) throw Error("工作區未設定");
  if (file.size > 32 * 1024 * 1024) throw Error("檔案超過 32 MiB 上限");
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw Error("請選擇有效的 JSON 備份檔");
  }
  const backup = await verifyBackup(data, "family", scope);
  if (backup.workspace_id && backup.workspace_id !== scope)
    throw Error("備份工作區不同");
  return backup;
}
export function previewRows(saved: Backup, live: Backup) {
  if (saved.scope_id !== live.scope_id) throw Error("備份工作區不同");
  return BACKUP_TABLES.family.map((table) => {
    const rows = saved.tables[table],
      current = live.tables[table];
    const key = (r: Record<string, unknown>) =>
      String(table === "card_books" ? r.owner : (r.id ?? r.user_id));
    const index = new Map(current.map((r) => [key(r), r]));
    let added = 0,
      changed = 0;
    for (const row of rows ?? []) {
      const original = index.get(key(row));
      if (!original) added++;
      else if (canonical(row) !== canonical(original)) changed++;
      index.delete(key(row));
    }
    return {
      table,
      title: labels[table],
      count: rows?.length ?? null,
      added,
      changed,
      onlyLive: rows ? index.size : 0,
    };
  });
}
