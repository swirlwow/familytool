import { billNeedsDetails, billNoPaymentDue } from "@/lib/bills";
import { cardHref, minimumMet, type CardLink, type CardStatement } from "@/lib/card-link";
import { rolledOver, totals, type Bill } from "../cards/model";
import { cards, dueRules, type Card } from "../cards/rewardRules";
type Invoice = {
  template_id: string | null;
  period: string;
  name_snapshot: string;
  due_date: string | null;
  status: string;
  amount_due: number | null;
  paid_total: number;
  payment_mode: string;
  link?: CardLink | null;
  card?: CardStatement | null;
  card_later?: boolean;
};
export type Reminder = {
  date: string;
  kind: "帳單" | "信用卡" | "回饋";
  name: string;
  amount?: number;
  href: string;
  /** null when the due date has not been entered yet. */
  days: number | null;
  needsDetails?: boolean;
  partial?: boolean;
  /** At least the minimum was paid, but not the whole statement. */
  minimumMet?: boolean;
};
export const reminderSections = [
  "今天到期",
  "已逾期未繳",
  "待補資料",
  "已繳款，尚未全額繳清",
  "未來 30 天",
  "過去 30 天到期的回饋",
] as const;
export function reminderSection(r: Reminder): (typeof reminderSections)[number] {
  if (r.days === 0) return "今天到期";
  if (r.days !== null && r.days > 0) return "未來 30 天";
  if (r.kind === "回饋") return "過去 30 天到期的回饋";
  if (r.needsDetails) return "待補資料";
  return r.minimumMet ? "已繳款，尚未全額繳清" : "已逾期未繳";
}
/** Same rule as the card book, but a blank auto-generated month does not count as the next statement. */
function invoiceRolledOver(b: Invoice, invoices: Invoice[]) {
  return (
    b.payment_mode === "status_only" &&
    b.name_snapshot.includes("信用卡") &&
    invoices.some(
      (next) =>
        next.payment_mode === "status_only" &&
        (b.template_id
          ? next.template_id === b.template_id
          : next.name_snapshot === b.name_snapshot) &&
        next.period > b.period &&
        !billNeedsDetails(next),
    )
  );
}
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
    date: string | null,
    kind: Reminder["kind"],
    name: string,
    href: string,
    extra: Pick<Reminder, "amount" | "needsDetails" | "partial" | "minimumMet"> = {},
  ) {
    const valid =
      !!date &&
      /^\d{4}-\d\d-\d\d$/.test(date) &&
      Number.isFinite(Date.parse(date));
    if (!valid) {
      if (kind !== "回饋")
        rows.push({ date: "", kind, name, href, days: null, ...extra, needsDetails: true });
      return;
    }
    const days = (Date.parse(date) - Date.parse(today)) / 86400000;
    // Unpaid items stay until they are settled. Only expired rewards age out.
    if (days > 30 || (kind === "回饋" && days < -30)) return;
    rows.push({ date, kind, name, href, days, ...extra });
  }
  for (const b of invoices) {
    if (b.status === "paid" || billNoPaymentDue(b)) continue;
    // A linked card is listed once, from its statement in the card book.
    if (b.card || b.card_later || invoiceRolledOver(b, invoices)) continue;
    const amount =
      b.amount_due == null || b.payment_mode === "status_only"
        ? undefined
        : Number(b.amount_due) - Number(b.paid_total);
    const needsDetails = billNeedsDetails(b);
    if (!needsDetails && amount !== undefined && amount <= 0) continue;
    push(b.due_date, "帳單", b.name_snapshot, "/bills", {
      amount,
      needsDetails,
      partial: amount !== undefined && Number(b.paid_total) > 0,
    });
  }
  const holders = { me: "我", husband: "先生" };
  for (const b of bills) {
    const linked = invoices.filter(
      (i) => i.link?.holder === b.holder && i.link.name === b.name,
    );
    const own = linked.find((i) => i.period === b.month);
    const { balance, paid } = own?.card ?? totals([b]);
    if (balance <= 0 || rolledOver(b, bills)) continue;
    // The next month may be filled in under bills before its statement reaches the card book.
    if (linked.some((i) => i.period > b.month && !billNeedsDetails(i))) continue;
    push(
      b.due || own?.due_date || null,
      "信用卡",
      holders[b.holder] + " · " + b.name,
      cardHref(b),
      { amount: balance, partial: paid > 0, minimumMet: minimumMet(paid, b.minimum) },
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
  return rows.sort((a, b) => (a.days ?? 9999) - (b.days ?? 9999));
}
/** Bills and cards still to pay, most urgent first. Cards already paid to the minimum come after them. */
export function upcomingPayments(rows: Reminder[]) {
  return rows
    .filter((r) => r.kind !== "回饋")
    .sort(
      (a, b) =>
        Number(!!a.minimumMet) - Number(!!b.minimumMet) ||
        (a.days ?? 9999) - (b.days ?? 9999),
    );
}
export function dueText(r: Reminder) {
  if (r.days === null) return "";
  if (r.days === 0) return "今天到期";
  if (r.days > 0) return "剩 " + r.days + " 天";
  return r.kind === "回饋" ? "已到期" : "已過截止日 " + -r.days + " 天";
}
