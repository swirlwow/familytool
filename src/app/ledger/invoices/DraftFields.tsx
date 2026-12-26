"use client";

import { useMemo } from "react";
import { evenSplit, type Draft } from "@/lib/invoices/draft";

export type Category = { id: string; name: string; group_name: string | null };
export type Named = { id: string; name: string };
export type Options = { categories: Category[]; payMethods: Named[]; payers: Named[]; merchants: string[] };

/** Payer, payment method and an even split, used both for one invoice and for the shared settings. */
export function PaymentFields({ value, amount, options, onChange, disabled }: {
  value: Pick<Draft, "pay_method" | "payer_id" | "splits">;
  /** Omitted for the shared settings, where each invoice is halved by its own amount. */
  amount?: number;
  options: Options;
  onChange: (value: Pick<Draft, "pay_method" | "payer_id" | "splits">) => void;
  disabled?: boolean;
}) {
  const { pay_method, payer_id, splits } = value;
  const split = splits[0];
  const update = (fields: Partial<typeof value>) => onChange({ pay_method, payer_id, splits, ...fields });

  return <>
    <label>付款方式
      <select className="select select-bordered" disabled={disabled} value={pay_method} onChange={event => update({ pay_method: event.target.value })}>
        <option value="">未指定</option>
        {options.payMethods.map(method => <option key={method.id} value={method.name}>{method.name}</option>)}
      </select>
    </label>
    <label>付款人
      <select className="select select-bordered" disabled={disabled} value={payer_id} onChange={event => {
        const payer = event.target.value;
        const other = options.payers.find(item => item.id !== payer)?.id ?? "";
        update({ payer_id: payer, splits: payer ? splits.map(item => ({ ...item, payer_id: item.payer_id === payer ? other : item.payer_id })) : [] });
      }}>
        <option value="">未指定</option>
        {options.payers.map(payer => <option key={payer.id} value={payer.id}>{payer.name}</option>)}
      </select>
    </label>
    <div className="invoice-split">
      <label className="invoice-check">
        <input type="checkbox" checked={!!split} disabled={disabled || !payer_id || options.payers.length < 2}
          onChange={event => update({ splits: event.target.checked ? evenSplit(amount ?? 0, payer_id, options.payers) : [] })} />
        {amount === undefined ? "平分拆帳" : "拆帳"}
      </label>
      {!payer_id && <span className="invoice-hint">先選付款人才能拆帳</span>}
      {split && <>
        <select className="select select-bordered" aria-label="應付者" disabled={disabled} value={split.payer_id}
          onChange={event => update({ splits: [{ ...split, payer_id: event.target.value }] })}>
          {options.payers.filter(payer => payer.id !== payer_id).map(payer => <option key={payer.id} value={payer.id}>{payer.name}</option>)}
        </select>
        {amount !== undefined && <input type="number" inputMode="decimal" min="0" className="input input-bordered" aria-label="應付金額" disabled={disabled}
          value={split.amount || ""} onChange={event => update({ splits: [{ ...split, amount: Number(event.target.value) }] })} />}
      </>}
    </div>
  </>;
}

export function DraftFields({ draft, amount, options, onChange, disabled }: {
  draft: Draft; amount: number; options: Options; onChange: (draft: Draft) => void; disabled: boolean;
}) {
  const groups = useMemo(() => [...new Set(options.categories.map(item => item.group_name?.trim()).filter(Boolean))] as string[], [options.categories]);
  return <div className="invoice-fields">
    <label>大分類
      <select className="select select-bordered" disabled={disabled} value={draft.group}
        onChange={event => onChange({ ...draft, group: event.target.value, category_id: "" })}>
        <option value="">未分類</option>
        {groups.map(group => <option key={group} value={group}>{group}</option>)}
      </select>
    </label>
    <label>小分類
      <select className="select select-bordered" disabled={disabled || !draft.group} value={draft.category_id}
        onChange={event => onChange({ ...draft, category_id: event.target.value })}>
        <option value="">{draft.group ? "請選擇" : "先選大分類"}</option>
        {options.categories.filter(item => item.group_name?.trim() === draft.group).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <PaymentFields value={draft} amount={amount} options={options} disabled={disabled} onChange={value => onChange({ ...draft, ...value })} />
    <label className="invoice-shop">店家
      <input className="input input-bordered" list="invoice-merchants" disabled={disabled} value={draft.merchant}
        onChange={event => onChange({ ...draft, merchant: event.target.value })} />
    </label>
    <label className="invoice-wide">消費內容
      <input className="input input-bordered" maxLength={1000} disabled={disabled} value={draft.consumption_content}
        onChange={event => onChange({ ...draft, consumption_content: event.target.value })} />
    </label>
  </div>;
}
