"use client";
import { useState } from "react";
import { Wallet, Plus } from "lucide-react";
import type { CreditRow } from "@/lib/prepaid";
import { round2 } from "@/lib/settlementCalc";
const money = (n: number) =>
  "$" + n.toLocaleString("zh-TW", { maximumFractionDigits: 2 });
type Pair = { debtor_id: string; creditor_id: string; amount: number };
export function CreditPanel({
  rows,
  payers,
  suggestions,
  open,
  busy,
}: {
  rows: CreditRow[];
  payers: { id: string; name: string }[];
  suggestions: Pair[];
  open: (p: Pair) => void;
  busy: boolean;
}) {
  const [from, setFrom] = useState(""),
    [to, setTo] = useState("");
  const [expanded, setExpanded] = useState(false);
  const payer = from || suggestions[0]?.debtor_id || "";
  const receiver = from ? to : to || suggestions[0]?.creditor_id || "";
  const name = (id: string) =>
    payers.find((p) => p.id === id)?.name || "原付款人";
  const due =
    suggestions.find((s) => s.debtor_id === payer && s.creditor_id === receiver)
      ?.amount || 0;
  const total = round2(rows.reduce((sum, r) => sum + r.balance, 0));
  return (
    <section className="credit-panel">
      <div className="credit-head">
        <Wallet size={23} />
        <h2>預收還款餘額</h2>
        <strong>{money(total)}</strong>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? "收合明細" : "抵扣明細"}（{rows.length}）
        </button>
      </div>
      <p>
        僅抵扣同一付款人給同一收款人的拆帳。餘額跨月保留，待結清金額已扣除用掉的款項。
      </p>
      <div className="credit-controls">
        <label>
          付款人
          <select
            value={payer}
            onChange={(e) => {
              setFrom(e.target.value);
              if (receiver === e.target.value) setTo("");
              else setTo(receiver);
            }}
          >
            <option value="">選擇付款人</option>
            {payers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          收款人
          <select
            value={receiver}
            onChange={(e) => {
              setFrom(payer);
              setTo(e.target.value);
            }}
          >
            <option value="">選擇收款人</option>
            {payers
              .filter((p) => p.id !== payer)
              .map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
          </select>
        </label>
        <button
          className="credit-new"
          disabled={!payer || !receiver || payer === receiver || busy}
          onClick={() =>
            open({ debtor_id: payer, creditor_id: receiver, amount: due })
          }
        >
          <Plus size={16} />
          登記收款
        </button>
      </div>
      {rows
        .filter((r) => r.balance > 0)
        .map((r) => (
          <div key={r.id} className="credit-balance">
            {r.date}　{name(r.debtor)} 付給 {name(r.creditor)}　可用{" "}
            {money(r.balance)}
          </div>
        ))}
      {expanded && (
        <div className="credit-history">
          {!rows.length && <p>目前沒有預收還款紀錄。</p>}
          {[...rows].reverse().map((r) => (
            <details key={r.id}>
              <summary>
                {r.date}　{name(r.debtor)} 付給 {name(r.creditor)}　實收{" "}
                {money(r.received)}　已分配 {money(r.allocated)}　餘額{" "}
                {money(r.balance)}
              </summary>
              {r.allocated >
                round2(r.links.reduce((s, l) => s + l.amount, 0)) && (
                <p>
                  原已分配{" "}
                  {money(
                    r.allocated - r.links.reduce((s, l) => s + l.amount, 0),
                  )}
                </p>
              )}
              {r.links.map((l, i) => (
                <div className="credit-link" key={l.split + i}>
                  <span>
                    {l.date}　{l.label}
                  </span>
                  <b>{money(l.amount)}</b>
                </div>
              ))}
              {!r.links.length && <p>待新增拆帳時自動抵扣。</p>}
            </details>
          ))}
        </div>
      )}
    </section>
  );
}
