import { totals, type Bill } from "../cards/model";
import { cards, dueRules, type Card } from "../cards/rewardRules";
type Invoice = {
  name_snapshot: string;
  due_date: string;
  status: string;
  amount_due: number | null;
  paid_total: number;
  payment_mode: string;
};
export type Reminder = {
  date: string;
  kind: "帳單" | "信用卡" | "回饋";
  name: string;
  amount?: number;
  href: string;
  days: number;
};
export const taipeiDay = () =>
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Taipei" }).format(
    new Date(),
  );
export function reminders(
  today: string,
  invoices: Invoice[],
  bills: Bill[],
  custom: Record<string, { to: string; disabled?: boolean }> = {},
) {
  const rows: Reminder[] = [];
  function push(
    date: string,
    kind: Reminder["kind"],
    name: string,
    href: string,
    amount?: number,
  ) {
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)))
      return;
    const days = (Date.parse(date) - Date.parse(today)) / 86400000;
    if (days > 30 || days < -30) return;
    rows.push({ date, kind, name, href, amount, days });
  }
  for (const b of invoices) {
    if (b.status === "paid") continue;
    const amount =
      b.amount_due == null || b.payment_mode === "status_only"
        ? undefined
        : Number(b.amount_due) - Number(b.paid_total);
    if (amount !== undefined && amount <= 0) continue;
    push(b.due_date, "帳單", b.name_snapshot, "/bills", amount);
  }
  const holders = { me: "我", husband: "先生" };
  for (const b of bills) {
    const balance = totals([b]).balance;
    if (balance > 0)
      push(
        b.due,
        "信用卡",
        holders[b.holder] + " · " + b.name,
        "/cards",
        balance,
      );
  }
  const grouped = new Map<string, string[]>();
  for (const who of ["me", "husband"] as const)
    for (const rule of dueRules(who, today)) {
      const k = rule.end + "|" + rule.label;
      grouped.set(k, [...(grouped.get(k) ?? []), holders[who]]);
    }
  for (const [key, names] of grouped) {
    const [date, label] = key.split("|");
    push(date, "回饋", names.join("、") + " · " + label, "/cards#rewards");
  }
  for (const [key, rule] of Object.entries(custom)) {
    const [who, id, ...shop] = key.split("/");
    if (
      !rule?.to ||
      rule.disabled ||
      !(who === "me" || who === "husband") ||
      !Object.hasOwn(cards, id)
    )
      continue;
    push(
      rule.to,
      "回饋",
      holders[who] +
        " · " +
        cards[id as Card][0] +
        " · " +
        shop.join("/") +
        "（自訂）",
      "/cards#rewards",
    );
  }
  return rows.sort((a, b) => a.days - b.days);
}
