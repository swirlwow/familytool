"use client";

import { useEffect, useState } from "react";
import { WORKSPACE_ID } from "@/lib/appConfig";
import { parseBillAmount, scaleSplits } from "@/lib/bills";
import { getErrorMessage } from "@/lib/client/feedback";
import { validateSplits } from "@/lib/ledger/splits";

type Payment = { id: string; entry_date: string; merchant: string | null; amount: number; payer_id: string | null; ledger_splits: { payer_id: string; amount: number }[] };
type Props = {
  bill: { id: string; amount_due: number | null; payment_mode?: string };
  payers: { id: string; name: string }[];
  onCancel: () => void;
  onSaved: () => Promise<void>;
};

/** Corrects a paid bill, its ledger payment and the splits as one change. */
export function CorrectPaidBill({ bill, payers, onCancel, onSaved }: Props) {
  const booked = bill.payment_mode !== "status_only";
  const before = Number(bill.amount_due);
  const [payments, setPayments] = useState<Payment[] | null>(booked ? null : []);
  const [blocked, setBlocked] = useState("");
  const [amount, setAmount] = useState(String(before));
  const [splits, setSplits] = useState<{ payer_id: string; amount: string }[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!booked) return;
    let active = true;
    (async () => {
      try {
        const res = await fetch(`/api/bills?workspace_id=${WORKSPACE_ID}&payment_of=${bill.id}`, { cache: "no-store" });
        const json = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(getErrorMessage(json, "付款記帳讀取失敗"));
        if (!active) return;
        const rows = json.data as Payment[];
        if (json.settled) setBlocked("這筆分攤已有還款紀錄，請先到結清頁解除相關還款，再更正金額。");
        else if (rows.length !== 1) setBlocked("這筆帳單分多次付款，請到記帳修改各筆金額。");
        setSplits((rows[0]?.ledger_splits ?? []).map(s => ({ payer_id: s.payer_id, amount: String(s.amount) })));
        setPayments(rows);
      } catch (e) {
        if (active) setBlocked(getErrorMessage(e, "付款記帳讀取失敗，請稍後再試"));
      }
    })();
    return () => { active = false; };
  }, [bill.id, booked]);

  const payment = payments?.[0];
  const next = parseBillAmount(amount);
  const nameOf = (id: string | null) => payers.find(p => p.id === id)?.name || "未指定";

  function changeAmount(value: string) {
    setAmount(value);
    setError("");
    const to = parseBillAmount(value);
    if (to && payment) setSplits(scaleSplits(payment.ledger_splits.map(s => ({ payer_id: s.payer_id, amount: Number(s.amount) })), before, to).map(s => ({ ...s, amount: String(s.amount) })));
  }

  async function save() {
    if (!next) return setError("請填寫大於 0 的正確金額");
    const shares = splits.map(s => ({ payer_id: s.payer_id, amount: Number(s.amount) }));
    const check = validateSplits({ type: "expense", amount: next, payer_id: payment?.payer_id, splits: shares });
    if (!check.ok) return setError(check.error);
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "correct_paid", workspace_id: WORKSPACE_ID, bill_instance_id: bill.id, expected_amount: before, amount: next, splits: shares }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(getErrorMessage(json, "更正失敗"));
      await onSaved();
    } catch (e) {
      setError(getErrorMessage(e, "更正失敗，請稍後再試"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-violet-200 p-3" aria-label="更正已繳金額">
      <h4 className="text-sm font-black text-slate-800">更正已繳金額</h4>
      {blocked ? <p role="alert" className="text-sm text-orange-700">{blocked}</p> : payments === null ? <p className="text-sm text-slate-500">讀取付款記帳中…</p> : <>
        <label className="form-control">
          <span className="label-text mb-2 block text-xs font-bold text-slate-500">正確金額（原本 ${before.toLocaleString()}）</span>
          <input type="number" min="0.01" step="0.01" autoFocus disabled={busy} className="input input-bordered w-full rounded-lg font-mono text-lg font-bold" value={amount} onChange={e => changeAmount(e.target.value)} />
        </label>
        {splits.map((s, i) => (
          <label key={s.payer_id} className="form-control">
            <span className="label-text mb-2 block text-xs font-bold text-slate-500">{nameOf(s.payer_id)}分攤（原本 ${Number(payment!.ledger_splits[i].amount).toLocaleString()}）</span>
            <input type="number" min="0.01" step="0.01" disabled={busy} className="input input-bordered w-full rounded-lg font-mono" value={s.amount} onChange={e => { setError(""); setSplits(rows => rows.map((row, j) => j === i ? { ...row, amount: e.target.value } : row)); }} />
          </label>
        ))}
        <p className="text-xs text-slate-600">{payment
          ? `會一起更正 ${payment.entry_date}${payment.merchant ? `「${payment.merchant}」` : ""}的記帳（${nameOf(payment.payer_id)}付款），帳單維持已繳。`
          : "這筆帳單沒有記帳，只會更正帳單金額，並維持已繳。"}</p>
      </>}
      {error && <p role="alert" className="text-sm font-bold text-rose-600">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" className="btn btn-ghost btn-sm rounded-lg" disabled={busy} onClick={onCancel}>返回明細</button>
        {!blocked && payments !== null && <button type="button" className="btn btn-sm rounded-lg border-none bg-violet-600 px-4 text-white hover:bg-violet-700" disabled={busy || !next || next === before && splits.every((s, i) => Number(s.amount) === Number(payment!.ledger_splits[i].amount))} onClick={() => void save()}>{busy ? "更正中…" : "確認更正"}</button>}
      </div>
    </section>
  );
}
