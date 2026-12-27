import { itemsTotal, type Invoice } from "@/lib/invoices/parse";

/** Every line of the invoice as printed: unit price, quantity and subtotal, with discounts as negative amounts. */
export function InvoiceItems({ invoice }: { invoice: Invoice }) {
  const local = invoice.currency === "TWD" || invoice.currency === "NTD";
  const money = (value: number) => `${value < 0 ? "-" : ""}${local ? "$" : `${invoice.currency} `}${Math.abs(value).toLocaleString()}`;
  const total = itemsTotal(invoice.items);
  const gap = total === null ? 0 : Math.round((invoice.amount - total) * 100) / 100;

  return <div className="invoice-items">
    <ul aria-label="品項金額">
      {invoice.items.map((item, index) => <li key={index}>
        <span>{item.name}</span>
        {(!!item.unitPrice || (item.quantity !== null && item.quantity !== 1)) && <small>{item.unitPrice ? `${money(item.unitPrice)} ` : ""}x{item.quantity ?? 1}</small>}
        {item.amount === null ? <small>金額未提供</small> : <data value={item.amount} className={item.amount < 0 ? "minus" : undefined}>{money(item.amount)}</data>}
      </li>)}
    </ul>
    {gap !== 0 && <p>品項合計 {money(total!)}，和發票總金額差 {money(Math.abs(gap))}。</p>}
  </div>;
}
