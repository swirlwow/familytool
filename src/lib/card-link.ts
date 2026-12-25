import { rolledOver, totals, type Bill } from "@/app/cards/model";

export type CardLink = { holder: Bill["holder"]; name: string };
export type CardStatement = CardLink & {
  month: string;
  /** Statement date from the card book; blank when it has not been entered there. */
  due: string;
  total: number;
  minimum: number | null;
  /** Payments entered in the card book. */
  recorded: number;
  /** Same, or the amount already marked paid in bills when the card book has none yet. */
  paid: number;
  balance: number;
  full: boolean;
  minimumMet: boolean;
  /** A later statement exists, so the balance has moved there. */
  rolled: boolean;
};
type LinkableBill = {
  period: string;
  due_date: string | null;
  amount_due: number | null;
  paid_total: number;
  status: string;
  payment_mode: string;
  paid_at?: string | null;
};
type TemplateLink = { card_holder: string | null; card_name: string | null } | null | undefined;
export type LinkedBill<T> = T & {
  link: CardLink | null;
  card: CardStatement | null;
  /** The linked card already has a statement for a later month. */
  card_later: boolean;
};

export function templateLink(template: TemplateLink): CardLink | null {
  if (!template?.card_name || (template.card_holder !== "me" && template.card_holder !== "husband")) return null;
  return { holder: template.card_holder, name: template.card_name };
}

export const cardHref = (card: { holder: string; month: string }) =>
  "/cards?" + new URLSearchParams({ holder: card.holder, month: card.month });

/** Enough was paid to keep the card in good standing. Unknown when the minimum was not entered. */
export const minimumMet = (paid: number, minimum: number | null) =>
  minimum !== null && paid > 0 && paid >= minimum;

/**
 * Bills keep the amount the person plans to pay; the card book supplies the due date and what was
 * really paid. Nothing is written back, so removing the link restores the stored bill.
 */
export function linkBill<T extends LinkableBill>(bill: T, template: TemplateLink, book: Bill[]): LinkedBill<T> {
  const link = bill.payment_mode === "status_only" ? templateLink(template) : null;
  const same = link ? book.filter(b => b.holder === link.holder && b.name === link.name) : [];
  const statement = same.find(b => b.month === bill.period);
  const card_later = same.some(b => b.month > bill.period);
  if (!link || !statement) return { ...bill, link, card: null, card_later };

  const stored = Number(bill.paid_total) || 0;
  const recorded = totals([statement]).paid;
  const paid = recorded || stored;
  const card: CardStatement = {
    ...link,
    month: statement.month,
    due: statement.due,
    total: statement.total,
    minimum: statement.minimum,
    recorded,
    paid,
    balance: Math.max(0, statement.total - paid),
    full: statement.total > 0 && paid >= statement.total,
    minimumMet: minimumMet(paid, statement.minimum),
    rolled: rolledOver(statement, book),
  };
  const linked = { ...bill, link, card, card_later, due_date: statement.due || bill.due_date };
  if (bill.status === "paid") return linked;
  if (statement.total <= 0) return { ...linked, amount_due: 0, paid_total: 0, status: "unpaid" };

  // A blank (or stale zero) amount falls back to what was settled, else to the whole statement.
  const amount = Number(bill.amount_due) || (card.minimumMet ? paid : statement.total);
  const paid_total = Math.min(paid, amount);
  const underMinimum = statement.minimum !== null && paid < statement.minimum;
  const status = card.full || (paid_total >= amount && !underMinimum) ? "paid" : paid > 0 ? "partial" : "unpaid";
  const last = statement.payments.filter(p => p.kind === "paid" && p.date).map(p => p.date).sort().pop();
  return { ...linked, amount_due: amount, paid_total, status, paid_at: status === "paid" && last ? `${last}T00:00:00+08:00` : null };
}

/** Adds an actual payment to one statement, turning a matching planned payment into it. */
export function addCardPayment(book: Bill[], link: CardLink, month: string, date: string, amount: number): Bill[] {
  return book.map(b => {
    if (b.holder !== link.holder || b.name !== link.name || b.month !== month) return b;
    const plan = b.payments.findIndex(p => p.kind === "plan" && p.amount === amount);
    const payment = { kind: "paid" as const, date, amount, note: plan < 0 ? "" : b.payments[plan].note };
    return { ...b, payments: plan < 0 ? [...b.payments, payment] : b.payments.map((p, i) => (i === plan ? payment : p)) };
  });
}
