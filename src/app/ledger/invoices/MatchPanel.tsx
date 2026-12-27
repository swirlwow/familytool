"use client";

import { useState } from "react";
import { amountGap, contentFor, gapLabel, invoiceNote, namesInvoice, type RecordedEntry } from "@/lib/invoices/draft";
import type { Invoice } from "@/lib/invoices/parse";
import { InvoiceItems } from "./InvoiceItems";

const money = (value: number) => `$${Number(value).toLocaleString()}`;

/** Puts the invoice next to the entries that may already cover it, so nobody has to open the ledger to compare. */
export function MatchPanel({ invoice, entries, categoryName, payerName, busy, onSame, onDifferent }: {
  invoice: Invoice;
  entries: RecordedEntry[];
  categoryName: (id: string | null) => string;
  payerName: (id: string | null) => string;
  busy: boolean;
  /** content is set only when the entry's content should change: the invoice's items, possibly edited here. */
  onSame: (entry: RecordedEntry, content?: string) => void;
  onDifferent: () => void;
}) {
  const content = contentFor(invoice);
  const [choices, setChoices] = useState<Record<string, boolean>>({});
  const [edits, setEdits] = useState<Record<string, string>>({});
  // An empty field is filled by default. Text that is already there stays unless it is chosen.
  const editing = (entry: RecordedEntry) => !!content && content !== entry.consumption_content && (choices[entry.id] ?? !entry.consumption_content);
  const written = (entry: RecordedEntry) => edits[entry.id] ?? content;
  // Clearing the field, or typing the old text again, leaves the entry's content alone.
  const next = (entry: RecordedEntry) => {
    const text = editing(entry) ? written(entry).trim() : "";
    return text && text !== entry.consumption_content ? text : undefined;
  };

  return <div className="invoice-compare" role="group" aria-label={`核對 ${invoice.seller || invoice.number}`}>
    <div className="invoice-cards">
      <section>
        <h3>這張發票</h3>
        <dl>
          <dt>日期</dt><dd>{invoice.date}</dd>
          <dt>金額</dt><dd>{money(invoice.amount)}</dd>
          <dt>店家</dt><dd>{invoice.seller || "未提供"}</dd>
          <dt>內容</dt><dd>{invoice.items.length ? <InvoiceItems invoice={invoice} /> : "未提供"}</dd>
        </dl>
      </section>
      {entries.map((entry, index) => <section key={entry.id} className="recorded">
        <h3>已記的帳{entries.length > 1 ? ` ${index + 1}` : ""}</h3>
        <dl>
          <dt>日期</dt><dd>{entry.entry_date}（{gapLabel(invoice.date, entry.entry_date)}）</dd>
          <dt>金額</dt><dd>{money(entry.amount)}{amountGap(invoice, entry) && <mark>{amountGap(invoice, entry)}</mark>}</dd>
          <dt>店家</dt><dd>{entry.merchant || "未填"}</dd>
          <dt>內容</dt><dd>{editing(entry) ? <>
            {entry.consumption_content && (next(entry) ? <del>{entry.consumption_content}</del> : entry.consumption_content)}
            <textarea rows={3} maxLength={1000} disabled={busy} aria-label="要更新的消費內容，可以修改" value={written(entry)}
              onChange={event => setEdits(current => ({ ...current, [entry.id]: event.target.value.replace(/\n+/g, " ") }))} />
          </> : entry.consumption_content || "未填"}</dd>
          <dt>備註</dt><dd>{entry.note}{namesInvoice(entry.note, invoice.number) ? <mark>號碼相同</mark> : <ins>{invoiceNote(invoice.number)}</ins>}</dd>
          <dt>分類</dt><dd>{categoryName(entry.category_id) || "未分類"}</dd>
          <dt>付款</dt><dd>{[entry.pay_method, payerName(entry.payer_id)].filter(Boolean).join("・") || "未填"}</dd>
          {!!entry.ledger_splits?.length && <><dt>拆帳</dt><dd>{entry.ledger_splits.map(split => `${payerName(split.payer_id)} ${money(split.amount)}`).join("、")}</dd></>}
        </dl>
        {!!content && content !== entry.consumption_content && <label className="invoice-check">
          <input type="checkbox" checked={editing(entry)} disabled={busy} onChange={event => setChoices(current => ({ ...current, [entry.id]: event.target.checked }))} />
          {entry.consumption_content ? "改用發票的內容" : "帶入發票的內容"}
        </label>}
        {amountGap(invoice, entry) && <p className="invoice-hint">金額和拆帳會維持原本的記帳，要修改請到記帳頁。</p>}
        <button type="button" className="same" disabled={busy} onClick={() => onSame(entry, next(entry))}>
          {next(entry) ? "是同一筆，更新內容" : "是同一筆，不匯入"}
        </button>
      </section>)}
    </div>
    <button type="button" disabled={busy} onClick={onDifferent}>{entries.length > 1 ? "都不是，勾選匯入" : "不是同一筆，勾選匯入"}</button>
  </div>;
}
