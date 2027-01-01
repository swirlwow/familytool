// src/app/bills/page.tsx
"use client";
import { FinanceSubmission } from "@/lib/finance-submission";
import "./bills-colors.css";

import { useCallback, useEffect, useMemo, useState } from "react";
import { LoadErrorNotice } from "@/components/ui/load-error-notice";
import { WORKSPACE_ID } from "@/lib/appConfig";
import { BillTemplateManager } from "@/components/bills/BillTemplateManager";
import { CorrectPaidBill } from "@/components/bills/CorrectPaidBill";
import { AppModal } from "@/components/ui/app-modal";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { MerchantPicker } from "@/components/ledger/MerchantPicker";
import { useLedgerMerchants } from "@/hooks/useLedgerMerchants";
import { toast } from "@/hooks/use-toast";
import { getErrorMessage } from "@/lib/client/feedback";
import { validateSplits } from "@/lib/ledger/splits";
import { cardHref, type CardLink, type CardStatement } from "@/lib/card-link";
import { taipeiDate } from "@/lib/investment-provenance";
import { parseBillAmount, billNeedsDetails, billNoPaymentDue, BILL_NOTE_MAX_LENGTH, BILL_FILTERS, matchesBillFilter, type BillFilter } from "@/lib/bills";
import {
  Receipt,
  Calendar,
  Plus,
  Trash2,
  CreditCard,
  Clock,
  RefreshCw,
  Wallet,
  CheckCircle2,
  FilePenLine,
  LayoutList,
  Settings2,
  ChevronDown
} from "lucide-react";

type BillInstance = {
  id: string;
  period: string;
  due_date: string | null;
  name_snapshot: string;
  amount_due: number | null;
  note?: string | null;
  paid_total: number;
  status: "awaiting_details" | "unpaid" | "partial" | "paid" | string;
  source: "manual" | "template";
  payment_mode: "ledger" | "status_only";
  paid_at?: string | null;
  billing_start?: string | null;
  billing_end?: string | null;
  created_at?: string;
  /** Same month's statement in the card book, when the recurring bill is linked to a card. */
  card?: CardStatement | null;
  /** The card named on the recurring bill, even when that month has no statement. */
  link?: CardLink | null;
};

type PayMethod = { id: string; name: string };
type Payer = { id: string; name: string };
type Category = { id: string; name: string; group_name?: string | null; sort_order?: number };

type SplitRow = { payer_id: string; amount: number };
type BillConfirmAction = { kind: "delete" | "markPaid" | "cardPayment"; bill: BillInstance };

function n(v: unknown) { const x = Number(v); return Number.isFinite(x) ? x : 0; }
function round2(v: number) { return Math.round((v + Number.EPSILON) * 100) / 100; }
function ymNow() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; }
function todayStr() { const d = new Date(); const y = d.getFullYear(); const m = String(d.getMonth() + 1).padStart(2, "0"); const day = String(d.getDate()).padStart(2, "0"); return `${y}-${m}-${day}`; }
/** A paid card bill only counts as settled in full when the whole statement was paid. */
function billStatus(b: BillInstance) {
  if (billNoPaymentDue(b)) return "no_payment_due";
  if (b.status === "paid" && b.card) return b.card.full ? "paid_full" : "paid_part";
  return b.status;
}
function statusBadge(s: string) {
  const v = String(s || "");
  if (v === "paid_part") return "badge whitespace-nowrap bg-teal-100 text-teal-700 border-none font-bold";
  if (v === "paid" || v === "paid_full" || v === "no_payment_due") return "badge whitespace-nowrap bg-emerald-100 text-emerald-600 border-none font-bold";
  if (v === "partial") return "badge whitespace-nowrap bg-amber-100 text-amber-600 border-none font-bold";
  if (v === "awaiting_details") return "badge whitespace-nowrap bg-sky-100 text-sky-700 border-none font-bold";
  return "badge whitespace-nowrap bg-slate-100 text-slate-500 border-none font-bold";
}

function statusLabel(status: string) {
  if (status === "no_payment_due") return "本期免繳";
  if (status === "paid_full") return "已全額繳清";
  if (status === "paid_part") return "已繳款";
  if (status === "paid") return "已繳";
  if (status === "partial") return "部分付款";
  if (status === "awaiting_details") return "待填資料";
  return "待付款";
}

function CardSummary({ card }: { card: CardStatement }) {
  const money = (value: number) => (value < 0 ? `−$${(-value).toLocaleString()}` : `$${value.toLocaleString()}`);
  return (
    <div className="mt-1 text-xs font-normal leading-5 text-slate-600">
      <a className="font-bold text-sky-700 underline" href={cardHref(card)}>信用卡管理</a>
      　本期應繳 {money(card.total)}　實際繳款 {money(card.paid)}
      {card.balance > 0 && <>　未繳 {money(card.balance)}{card.rolled && "（已併入下期）"}</>}
      {card.paid > card.recorded && <span className="block text-orange-700">這筆繳款尚未登記到信用卡管理。</span>}
      {card.paid > 0 && !card.minimumMet && !card.full && card.minimum !== null && <span className="block text-orange-700">未達最低應繳 {money(card.minimum)}。</span>}
    </div>
  );
}

export default function BillsPage() {
  const [writes] = useState(() => new FinanceSubmission());
  const [posting,setPosting] = useState(false);
  const merchants = useLedgerMerchants(WORKSPACE_ID || "");
  const [view, setView] = useState<"bills" | "templates">("bills");

  const [ym, setYm] = useState(ymNow());
  const [loading, setLoading] = useState(Boolean(WORKSPACE_ID));
  const [billsFailed, setBillsFailed] = useState(false);
  const [lookupsFailed, setLookupsFailed] = useState(false);

  const [rows, setRows] = useState<BillInstance[]>([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<BillFilter>("all");
  const [detailing, setDetailing] = useState<BillInstance | null>(null);
  const [detailForm, setDetailForm] = useState({ amount_due: "", due_date: "", note: "" });
  const [correcting, setCorrecting] = useState(false);
  const [markingPaidId, setMarkingPaidId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<BillConfirmAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [paidDate, setPaidDate] = useState("");
  const [paidAmount, setPaidAmount] = useState("");

  const [payMethods, setPayMethods] = useState<PayMethod[]>([]);
  const [payers, setPayers] = useState<Payer[]>([]);
  const [catsExpense, setCatsExpense] = useState<Category[]>([]);

  const catGroups = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of catsExpense) {
      const g = (c.group_name || "").trim();
      if (!g) continue;
      const so = n(c.sort_order);
      if (!map.has(g)) map.set(g, so);
      else map.set(g, Math.min(map.get(g)!, so));
    }
    return Array.from(map.entries()).sort((a, b) => a[1] - b[1]).map(([g]) => g);
  }, [catsExpense]);

  const [newBill, setNewBill] = useState({
    name_snapshot: "",
    due_date: todayStr(),
    amount_due: "",
    note: "",
    billing_start: "",
    billing_end: "",
  });

  const [paying, setPaying] = useState<BillInstance | null>(null);
  const [payForm, setPayForm] = useState({
    entry_date: todayStr(),
    pay_amount: 0,
    payer_id: "",
    pay_method: "",
    merchant: "",
    note: "",
    category_group: "",
    category_id: "",
    useSplit: false,
    splits: [] as SplitRow[],
  });

  const loadBills = useCallback(async () => {
    if (!WORKSPACE_ID) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/bills?workspace_id=${WORKSPACE_ID}&ym=${ym}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j?.error || "讀取失敗");
      setRows(Array.isArray(j?.data) ? j.data : []);
      setBillsFailed(false);
    } catch {
      setBillsFailed(true);
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [ym]);

  const loadLookups = useCallback(async () => {
    if (!WORKSPACE_ID) return;
    try {
      const urls = [
        `/api/payment-methods?workspace_id=${WORKSPACE_ID}`,
        `/api/payers?workspace_id=${WORKSPACE_ID}`,
        `/api/categories?workspace_id=${WORKSPACE_ID}&type=expense`,
      ];
      const responses = await Promise.all(urls.map((url) => fetch(url, { cache: "no-store" })));
      const payloads = await Promise.all(responses.map((response) => response.json().catch(() => ({}))));
      const failedIndex = responses.findIndex((response) => !response.ok);
      if (failedIndex >= 0) throw new Error(getErrorMessage(payloads[failedIndex], "選單資料讀取失敗"));
      setPayMethods(Array.isArray(payloads[0]?.data) ? payloads[0].data : []);
      setPayers(Array.isArray(payloads[1]?.data) ? payloads[1].data : []);
      setCatsExpense(Array.isArray(payloads[2]?.data) ? payloads[2].data : []);
      setLookupsFailed(false);
    } catch {
      setLookupsFailed(true);
    }
  }, []);

  useEffect(() => { void loadBills(); }, [loadBills]);
  useEffect(() => { void loadLookups(); }, [loadLookups]);

  useEffect(() => {
    if (!payForm.useSplit) return;
    if (!payForm.payer_id) return;
    const other = payers.find((p) => p.id !== payForm.payer_id)?.id || "";
    if (!other) return;
    setPayForm((prev) => {
      if (!prev.splits || prev.splits.length === 0) return { ...prev, splits: [{ payer_id: other, amount: 0 }] };
      return { ...prev, splits: prev.splits.map((s) => ({ ...s, payer_id: s.payer_id === prev.payer_id ? other : s.payer_id })) };
    });
  }, [payForm.payer_id, payForm.useSplit, payers]);

  const paySubcats = useMemo(() => {
    const g = (payForm.category_group || "").trim();
    if (!g) return [];
    return catsExpense.filter((c) => (c.group_name || "").trim() === g).slice().sort((a, b) => n(a.sort_order) - n(b.sort_order) || a.name.localeCompare(b.name, "zh-Hant"));
  }, [catsExpense, payForm.category_group]);

  async function createBill() {
    if (!WORKSPACE_ID) {
      toast({ variant: "destructive", title: "無法新增", description: "尚未設定工作區" });
      return;
    }
    if (!newBill.name_snapshot.trim()) {
      toast({ variant: "destructive", title: "請輸入帳單名稱" });
      return;
    }
    const amt = parseBillAmount(newBill.amount_due);
    if (amt === null) {
      toast({ variant: "destructive", title: "請填寫 0 或正數的金額" });
      return;
    }
    if (!newBill.due_date) {
      toast({ variant: "destructive", title: "請選擇到期日" });
      return;
    }

    const res = await fetch("/api/bills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        workspace_id: WORKSPACE_ID,
        period: ym,
        name_snapshot: newBill.name_snapshot.trim(),
        due_date: newBill.due_date,
        amount_due: amt,
        note: newBill.note,
        billing_start: newBill.billing_start || null,
        billing_end: newBill.billing_end || null,
      }),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast({ variant: "destructive", title: "帳單新增失敗", description: getErrorMessage(j, "請稍後再試") });
      return;
    }
    const createdName = newBill.name_snapshot.trim();
    setNewBill({ name_snapshot: "", due_date: todayStr(), amount_due: "", note: "", billing_start: "", billing_end: "" });
    await loadBills();
    toast({ title: "帳單已新增", description: createdName });
  }

  async function deleteBill(b: BillInstance) {
    if (!WORKSPACE_ID) return;
    const res = await fetch("/api/bills", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspace_id: WORKSPACE_ID, id: b.id }) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(getErrorMessage(j, "刪除失敗"));
    await loadBills();
    toast({ title: "帳單已刪除", description: b.name_snapshot });
  }

  function openDetails(b: BillInstance) {
    setDetailing(b);
    setCorrecting(false);
    setDetailForm({
      amount_due: b.amount_due == null ? "" : String(b.amount_due),
      due_date: b.due_date || "",
      note: b.note || "",
    });
  }

  async function saveDetails() {
    if (!WORKSPACE_ID || !detailing) return;
    const amount = parseBillAmount(detailForm.amount_due);
    if (amount === null && detailing.status !== "paid") {
      toast({ variant: "destructive", title: "請填寫 0 或正數的金額" });
      return;
    }
    if (!detailForm.due_date && detailing.status !== "paid") {
      toast({ variant: "destructive", title: "請選擇到期日" });
      return;
    }

    const response = await fetch("/api/bills", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        workspace_id: WORKSPACE_ID,
        id: detailing.id,
        ...(detailing.status === "paid" ? {} : { amount_due: amount, due_date: detailForm.due_date }),
        note: detailForm.note,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      toast({ variant: "destructive", title: "帳單更新失敗", description: getErrorMessage(payload, "請稍後再試") });
      return;
    }
    setDetailing(null);
    await loadBills();
    toast({ title: "帳單資料已更新" });
  }

  async function markPaid(b: BillInstance) {
    if (!WORKSPACE_ID) return;
    if (billNeedsDetails(b)) return openDetails(b);
    if (billNoPaymentDue(b)) return;

    setMarkingPaidId(b.id);
    try {
      const response = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "mark_paid",
          workspace_id: WORKSPACE_ID,
          bill_instance_id: b.id,
          paid_at: paidDate,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(getErrorMessage(payload, "標記已繳失敗"));
      await loadBills();
      toast({ title: "帳單已標記為已繳", description: b.name_snapshot });
    } finally {
      setMarkingPaidId(null);
    }
  }

  async function recordCardPayment(b: BillInstance) {
    if (!WORKSPACE_ID || !b.card) return;
    const response = await fetch("/api/bills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "record_card_payment",
        workspace_id: WORKSPACE_ID,
        bill_instance_id: b.id,
        paid_at: paidDate,
        amount: Number(paidAmount),
        recorded: b.card.recorded,
      }),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(getErrorMessage(payload, "登記繳款失敗"));
    await loadBills();
    toast({ title: "繳款已登記到信用卡管理", description: b.name_snapshot });
  }

  async function confirmBillAction() {
    if (!pendingAction) return;
    const target = pendingAction;
    setConfirmBusy(true);
    try {
      if (target.kind === "delete") await deleteBill(target.bill);
      else if (target.kind === "cardPayment") await recordCardPayment(target.bill);
      else await markPaid(target.bill);
      setPendingAction(null);
    } catch (caught: unknown) {
      toast({
        variant: "destructive",
        title: target.kind === "delete" ? "帳單刪除失敗" : target.kind === "cardPayment" ? "登記繳款失敗" : "標記已繳失敗",
        description: getErrorMessage(caught, "請稍後再試"),
      });
    } finally {
      setConfirmBusy(false);
    }
  }

  function openPay(b: BillInstance) {
    setPaying(b);
    const remain = round2(n(b.amount_due) - n(b.paid_total));
    setPayForm({
      entry_date: todayStr(),
      pay_amount: remain > 0 ? remain : 0,
      payer_id: "",
      pay_method: "",
      merchant: "",
      note: "",
      category_group: catGroups[0] || "",
      category_id: "",
      useSplit: false,
      splits: [],
    });
  }

  async function payToLedger() {
    if (!WORKSPACE_ID || !paying) return;
    if (!payForm.entry_date) {
      toast({ variant: "destructive", title: "請選擇付款日期" });
      return;
    }
    const amt = round2(n(payForm.pay_amount));
    if (!amt || amt <= 0) {
      toast({ variant: "destructive", title: "付款金額需大於 0" });
      return;
    }
    if (!payForm.payer_id) {
      toast({ variant: "destructive", title: "請選擇付款人" });
      return;
    }

    if (payForm.useSplit) {
      const check = validateSplits({
        type: "expense",
        amount: amt,
        payer_id: payForm.payer_id,
        splits: payForm.splits,
      });
      if (!check.ok) {
        toast({ variant: "destructive", title: "分帳資料不完整", description: check.error });
        return;
      }
    }

    const attempt=writes.start(); if(!attempt)return;
    setPosting(true);
    try {
      const res = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: attempt.body({
          action: "pay_to_ledger",
          workspace_id: WORKSPACE_ID,
          bill_instance_id: paying.id,
          entry_date: payForm.entry_date,
          pay_amount: amt,
          payer_id: payForm.payer_id,
          pay_method: payForm.pay_method || null,
          merchant: payForm.merchant || null,
          note: payForm.note || null,
          category_id: payForm.category_id || null,
          splits: payForm.useSplit ? payForm.splits : [],

        }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ variant: "destructive", title: "付款寫入記帳失敗", description: getErrorMessage(j, "請稍後再試") });
        return;
      }
      attempt.committed();
      setPaying(null);
      await loadBills();
      toast({ title: "付款已寫入記帳", description: "帳單已付金額與狀態已同步更新" });
    } catch (error) {
      toast({variant:"destructive", title:"付款結果未確認",description:getErrorMessage(error,"請先重新查詢帳單")});
    } finally {
      attempt.finish();
      setPosting(false);
    }
  }

  const summary = useMemo(() => {
    const due = rows.reduce((a, r) => a + n(r.amount_due), 0);
    const paid = rows.reduce((a, r) => a + n(r.paid_total), 0);
    const remain = round2(due - paid);
    const awaiting = rows.filter(billNeedsDetails).length;
    return { due, paid, remain, awaiting };
  }, [rows]);

  const displayRows = useMemo(
    () => rows.filter(b => matchesBillFilter(b, search, statusFilter, todayStr())).sort((a, b) => Number(a.status === "paid") - Number(b.status === "paid")),
    [rows, search, statusFilter],
  );

  function billActions(b: BillInstance) {
    const due = round2(n(b.amount_due));
    const paid = round2(n(b.paid_total));
    const remain = round2(due - paid);
    const needsDetails = billNeedsDetails(b);
    const noPaymentDue = billNoPaymentDue(b);

    return (
      <div className="flex flex-wrap items-center justify-end gap-1.5">
        {needsDetails ? (
          <button className="btn btn-sm h-8 min-h-8 rounded-full border border-violet-200 bg-violet-50 px-3 text-xs font-bold text-violet-700 shadow-none hover:border-violet-300 hover:bg-violet-100" onClick={() => openDetails(b)}>
            <FilePenLine className="h-4 w-4" />
            填寫資料
          </button>
        ) : noPaymentDue ? (
          <span className="text-xs font-bold text-emerald-700">無需付款</span>
        ) : b.card && b.status !== "paid" ? (
          <button
            className="btn btn-sm h-8 min-h-8 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 shadow-none hover:border-emerald-300 hover:bg-emerald-100"
            onClick={() => { setPaidDate(taipeiDate()); setPaidAmount(remain > 0 ? String(Math.round(remain)) : ""); setPendingAction({ kind: "cardPayment", bill: b }); }}
          >
            <CheckCircle2 className="h-4 w-4" />
            登記繳款
          </button>
        ) : b.payment_mode === "status_only" ? (
          <>
            <button
              className="btn btn-sm h-8 min-h-8 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-xs font-bold text-emerald-700 shadow-none hover:border-emerald-300 hover:bg-emerald-100"
              onClick={() => { setPaidDate(taipeiDate()); setPendingAction({ kind: "markPaid", bill: b }); }}
              disabled={b.status === "paid" || markingPaidId === b.id}
            >
              <CheckCircle2 className="h-4 w-4" />
              {b.status === "paid" ? "已繳" : "標記已繳"}
            </button>
          </>
        ) : (
          <button className="btn btn-sm h-8 min-h-8 rounded-full border border-rose-200 bg-rose-50 px-3 text-xs font-bold text-rose-600 shadow-none hover:border-rose-300 hover:bg-rose-100" onClick={() => openPay(b)} disabled={remain <= 0}>
            <CreditCard className="h-4 w-4" />
            付款
          </button>
        )}
        {!needsDetails && (
          <button className="btn btn-sm h-8 min-h-8 rounded-full border border-violet-200 bg-violet-50 px-3 text-xs font-bold text-violet-700 shadow-none hover:border-violet-300 hover:bg-violet-100" onClick={() => openDetails(b)}>
            <FilePenLine className="h-4 w-4" />{b.status === "paid" ? "查看明細" : "修改資料"}
          </button>
        )}
        <button className="btn btn-ghost btn-sm btn-square bill-delete rounded-full text-slate-500 hover:bg-rose-50 hover:text-rose-500" onClick={() => setPendingAction({ kind: "delete", bill: b })} title="刪除" aria-label={`刪除帳單「${b.name_snapshot}」`}>
          <Trash2 className="h-5 w-5 shrink-0" />
        </button>
      </div>
    );
  }

  return (
    <main data-theme="light" className="app-page finance-pilot">
      <div className="app-page-inner">

        <div className="bills-page-header sticky top-0 z-40 rounded-lg border border-slate-200 bg-white/95 shadow-sm backdrop-blur-md">
          <div className="flex min-h-14 flex-row items-center justify-between gap-3 px-3 py-2 sm:px-4">
            <div className="flex items-center gap-3">
              <div className="rounded-lg border border-rose-100 bg-rose-50 p-2 text-rose-500">
                <Receipt className="w-5 h-5" />
              </div>
              <h1 className="text-base font-black text-slate-800 sm:text-lg">帳單管理</h1>
            </div>

          </div>
          {!WORKSPACE_ID && (
            <div className="px-4 pb-3">
              <div className="alert alert-warning rounded-lg py-3 text-sm"><span>未設定 WORKSPACE_ID（請檢查 .env.local）</span></div>
            </div>
          )}
        </div>

        <div className="app-view-switch" role="group" aria-label="帳單瀏覽方式">
          <button
            type="button"
            aria-pressed={view === "bills"}
            onClick={() => setView("bills")}
          >
            <LayoutList className="h-4 w-4" />
            帳單
          </button>
          <button
            type="button"
            aria-pressed={view === "templates"}
            onClick={() => setView("templates")}
          >
            <Settings2 className="h-4 w-4" />
            固定帳單
          </button>
        </div>

        {view === "bills" ? (
          <>
        {(billsFailed || lookupsFailed) && <LoadErrorNotice
          title={billsFailed ? "帳單讀取失敗" : "付款選單讀取失敗"}
          description={billsFailed ? "目前無法確認這個月有沒有要繳的帳單。請檢查連線後重試。" : "付款人、付款方式與分類可能不完整。請重試後再登記付款。"}
          busy={loading}
          onRetry={() => { void loadBills(); if (lookupsFailed) void loadLookups(); }}
        />}
        <div className="bills-color-summary grid grid-cols-1 gap-3 lg:grid-cols-[280px_minmax(0,1fr)]">
          <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 flex items-center gap-2">
                <Calendar className="w-4 h-4 text-rose-500" />
                <span className="text-xs font-bold text-slate-500">查看月份</span>
              </div>
              <input type="month" className="input input-bordered h-10 min-h-0 w-full rounded-lg border-slate-200 bg-slate-50 font-bold focus:border-rose-500" value={ym} onChange={(e) => setYm(e.target.value)} />
              <div className="mt-2 flex justify-end">
                <button className="btn btn-ghost btn-xs h-7 min-h-0 rounded-lg px-2 font-bold text-rose-500 hover:bg-rose-50 hover:text-rose-600" onClick={loadBills} disabled={loading} title="重新載入">
                  <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> <span className="sr-only">重新載入</span>
                </button>
              </div>
          </section>

          <section className="rounded-lg border border-slate-200 bg-white shadow-sm">
              <div className="summary-grid grid h-full grid-cols-2 sm:grid-cols-4">
                <div className="flex min-h-20 flex-col justify-center px-4 py-3">
                  <div className="mb-1 text-xs font-bold text-slate-400"><Receipt className="bill-summary-icon" aria-hidden="true" />應繳</div>
                  <div className="text-xl font-black tabular-nums text-slate-800">{billsFailed ? "—" : `$${summary.due.toLocaleString()}`}</div>
                </div>
                <div className="flex min-h-20 flex-col justify-center border-l border-slate-100 px-4 py-3">
                  <div className="mb-1 text-xs font-bold text-emerald-600"><CheckCircle2 className="bill-summary-icon" aria-hidden="true" />已付</div>
                  <div className="text-xl font-black tabular-nums text-emerald-600">{billsFailed ? "—" : `$${summary.paid.toLocaleString()}`}</div>
                </div>
                <div className="flex min-h-20 flex-col justify-center border-t border-slate-100 px-4 py-3 sm:border-l sm:border-t-0">
                  <div className="mb-1 text-xs font-bold text-rose-500"><Clock className="bill-summary-icon" aria-hidden="true" />待付</div>
                  <div className="text-xl font-black tabular-nums text-rose-500">{billsFailed ? "—" : `$${summary.remain.toLocaleString()}`}</div>
                </div>
                <div className="flex min-h-20 flex-col justify-center border-l border-t border-slate-100 px-4 py-3 sm:border-t-0">
                  <div className="mb-1 text-xs font-bold text-sky-600"><FilePenLine className="bill-summary-icon" aria-hidden="true" />待補資料</div>
                  <div className="text-xl font-black tabular-nums text-sky-700">{billsFailed ? "—" : summary.awaiting}</div>
                </div>
              </div>
          </section>
        </div>

        <details className="bills-color-entry group overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <summary className="flex cursor-pointer list-none items-center justify-between bg-slate-50/70 px-4 py-3 sm:px-5">
            <h2 className="flex items-center gap-2 text-sm font-black text-slate-800 sm:text-base">
              <Plus className="h-4 w-4 text-rose-500" />
              手動新增帳單
            </h2>
            <ChevronDown className="h-4 w-4 text-slate-400 transition-transform group-open:rotate-180" />
          </summary>

          <div className="space-y-3 border-t border-slate-200 p-4 sm:p-5">
            <div className="grid gap-3 md:grid-cols-[minmax(220px,2fr)_minmax(150px,1fr)_minmax(130px,1fr)_112px]">
              <div>
                <label className="label py-1"><span className="label-text text-xs font-bold text-slate-500">帳單名稱</span></label>
                <input className="input input-bordered h-10 min-h-0 w-full rounded-lg focus:border-rose-500" placeholder="例如：房貸、保費" value={newBill.name_snapshot} onChange={(e) => setNewBill((p) => ({ ...p, name_snapshot: e.target.value }))} />
              </div>
              <div>
                <label className="label py-1"><span className="label-text text-xs font-bold text-slate-500">到期日</span></label>
                <input type="date" className="input input-bordered h-10 min-h-0 w-full rounded-lg font-medium focus:border-rose-500" value={newBill.due_date} onChange={(e) => setNewBill((p) => ({ ...p, due_date: e.target.value }))} />
              </div>
              <div>
                <label className="label py-1"><span className="label-text text-xs font-bold text-slate-500">金額</span></label>
                <input type="number" min="0" step="0.01" aria-label="新增帳單應繳金額" className="input input-bordered h-10 min-h-0 w-full rounded-lg font-bold focus:border-rose-500" value={newBill.amount_due} onChange={(e) => setNewBill((p) => ({ ...p, amount_due: e.target.value }))} />
              </div>
              <div className="flex items-end">
                <button className="btn h-10 min-h-0 w-full rounded-lg border-none bg-rose-500 font-black text-white hover:bg-rose-600" onClick={createBill} disabled={loading}>
                  <Plus className="h-4 w-4" />新增
                </button>
              </div>
            </div>

            <label className="form-control">
              <span className="label-text mb-1 text-xs font-bold text-slate-500">帳單備註（選填）</span>
              <textarea className="textarea textarea-bordered w-full rounded-lg" rows={2} maxLength={BILL_NOTE_MAX_LENGTH} value={newBill.note} onChange={(event) => setNewBill(current => ({ ...current, note: event.target.value }))} placeholder="例如：上期溢繳，本期免繳；應繳、未繳等資訊" />
            </label>
            <details className="collapse collapse-arrow rounded-lg border border-slate-100 bg-slate-50">
              <summary className="collapse-title min-h-10 py-3 text-xs font-bold text-slate-500">帳期區間（選填）</summary>
              <div className="collapse-content">
                <div className="grid md:grid-cols-2 gap-3 pt-2">
                  <div>
                    <label className="label py-1"><span className="label-text text-xs text-slate-400">帳期開始</span></label>
                    <input type="date" className="input input-bordered w-full input-sm rounded-lg focus:border-rose-500" value={newBill.billing_start || ""} onChange={(e) => setNewBill((p) => ({ ...p, billing_start: e.target.value }))} />
                  </div>
                  <div>
                    <label className="label py-1"><span className="label-text text-xs text-slate-400">帳期結束</span></label>
                    <input type="date" className="input input-bordered w-full input-sm rounded-lg focus:border-rose-500" value={newBill.billing_end || ""} onChange={(e) => setNewBill((p) => ({ ...p, billing_end: e.target.value }))} />
                  </div>
                </div>
              </div>
            </details>
          </div>
        </details>

        <section className="bills-color-list overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 sm:px-5">
            <div className="flex items-center gap-2">
              <LayoutList className="h-4 w-4 text-slate-400" />
              <h2 className="text-base font-black text-slate-800">帳單明細</h2>
            </div>
            <span className="text-xs font-bold text-slate-500" role="status">{billsFailed ? "未載入" : `顯示 ${displayRows.length}／${rows.length} 筆`}</span>
          </div>

          <div className="flex flex-wrap items-end gap-3 border-b border-slate-100 bg-white px-4 py-3">
            <label className="min-w-40 flex-1 text-xs font-bold text-slate-600">搜尋帳單
              <input type="search" className="input input-bordered mt-1 h-10 min-h-0 w-full rounded-lg text-sm" placeholder="搜尋帳單名稱或備註" value={search} onChange={e => setSearch(e.target.value)} />
            </label>
            <label className="text-xs font-bold text-slate-600">狀態篩選
              <select className="select select-bordered mt-1 h-10 min-h-0 w-full rounded-lg text-sm" value={statusFilter} onChange={e => setStatusFilter(e.target.value as BillFilter)}>
                {BILL_FILTERS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            <button type="button" className="btn btn-ghost h-10 min-h-0 text-sm" disabled={!search && statusFilter === "all"} onClick={() => { setSearch(""); setStatusFilter("all"); }}>清除條件</button>
            <p className="w-full text-xs text-slate-500">搜尋與篩選僅影響下方清單，上方金額仍為整個月份合計。待繳包含部分付款；逾期未繳不含待補資料與免繳帳單。</p>
          </div>
          {displayRows.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm font-bold text-slate-500">{billsFailed ? "帳單讀取失敗，請按上方的「重試」。" : rows.length === 0 ? (loading ? "讀取中…" : "這個月份沒有帳單") : "沒有符合搜尋與篩選條件的帳單"}</div>
          ) : (
            <>
              <div className="divide-y divide-slate-100 md:hidden">
                {displayRows.map((b) => {
                  const due = round2(n(b.amount_due));
                  const paid = round2(n(b.paid_total));
                  const remain = round2(due - paid);
                  return (
                    <article key={b.id} className="space-y-2.5 px-4 py-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <h3 className="truncate font-bold text-slate-800"><button type="button" className="text-left hover:underline focus-visible:underline" onClick={() => openDetails(b)} aria-label={`查看帳單「${b.name_snapshot}」明細`}>{b.name_snapshot}</button></h3>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-slate-400">
                            <Clock className="h-3.5 w-3.5" />
                            {b.due_date || "待填到期日"}
                          </div>
                        </div>
                        <span className={statusBadge(billStatus(b))}>{statusLabel(billStatus(b))}</span>
                      </div>
                      <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-lg bg-slate-50 py-2">
                        <div>
                          <div className="px-3 text-[11px] font-bold text-slate-400">應繳</div>
                          <div className="mt-1 px-3 font-mono text-sm font-black text-slate-800">{b.amount_due == null ? "待填" : `$${due.toLocaleString()}`}</div>
                        </div>
                        <div>
                          <div className="px-3 text-[11px] font-bold text-slate-400">已付</div>
                          <div className="mt-1 px-3 font-mono text-sm font-bold text-emerald-600">${paid.toLocaleString()}</div>
                        </div>
                        <div>
                          <div className="px-3 text-[11px] font-bold text-slate-400">待付</div>
                          <div className="mt-1 px-3 font-mono text-sm font-black text-rose-500">${remain.toLocaleString()}</div>
                        </div>
                      </div>
                      {b.card && <CardSummary card={b.card} />}
                      {b.note && <p className="whitespace-pre-wrap break-words text-sm text-slate-600">備註：{b.note}</p>}
                      {billActions(b)}
                    </article>
                  );
                })}
              </div>

              <div className="hidden overflow-x-auto md:block">
                <table className="table w-full">
                <thead>
                  <tr className="border-b border-slate-100 bg-white text-xs font-bold text-slate-400">
                    <th className="py-3 pl-5">到期日</th>
                    <th>帳單名稱</th>
                    <th className="text-right">應繳金額</th>
                    <th className="text-right">已付金額</th>
                    <th className="text-right">待付金額</th>
                    <th>狀態</th>
                    <th className="pr-5 text-right">操作</th>
                  </tr>
                </thead>
                <tbody>
                  {displayRows.map((b) => {
                    const due = round2(n(b.amount_due));
                    const paid = round2(n(b.paid_total));
                    const remain = round2(due - paid);
                    return (
                      <tr key={b.id} className="group border-b border-slate-50 last:border-0 hover:bg-slate-50/80 transition-colors">
                        <td className="whitespace-nowrap py-2.5 pl-5 font-mono text-sm font-medium text-slate-600">
                          <div className="flex items-center gap-2"><Clock className="w-3.5 h-3.5 text-slate-300" />{b.due_date || "待填"}</div>
                        </td>
                        <td className="py-2.5 font-bold text-slate-700 text-base">
                          <button type="button" className="text-left hover:underline focus-visible:underline" onClick={() => openDetails(b)} aria-label={`查看帳單「${b.name_snapshot}」明細`}>{b.name_snapshot}</button>
                          {b.card && <CardSummary card={b.card} />}
                          {b.note && <div className="mt-1 max-w-sm whitespace-pre-wrap break-words text-sm font-normal text-slate-600">備註：{b.note}</div>}
                          {(b.billing_start || b.billing_end) && <div className="text-[10px] text-slate-400 font-normal mt-0.5">{b.billing_start || "—"} ~ {b.billing_end || "—"}</div>}
                        </td>
                        <td className="py-2.5 text-right font-black font-mono text-slate-800 text-base">{b.amount_due == null ? "待填" : `$${due.toLocaleString()}`}</td>
                        <td className="py-2.5 text-right font-mono font-medium text-emerald-600">${paid.toLocaleString()}</td>
                        <td className={`py-2.5 text-right font-mono font-black ${remain > 0 ? "text-rose-500" : "text-slate-300"}`}>${remain.toLocaleString()}</td>
                        <td className="py-2.5"><span className={statusBadge(billStatus(b))}>{statusLabel(billStatus(b))}</span></td>
                        <td className="py-2.5 pr-5 text-right">
                          {billActions(b)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                </table>
              </div>
            </>
          )}
        </section>

          </>
        ) : (
          <BillTemplateManager workspaceId={WORKSPACE_ID} />
        )}

        {/* Pay Modal */}
        {paying && (
          <AppModal title="付款並記帳" onClose={() => setPaying(null)} value={payForm} busy={posting}>
            <div className="modal-box max-w-2xl rounded-lg border border-white/20 p-0 shadow-2xl">
              <div className="border-b border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-rose-100 text-rose-600 rounded-lg"><Wallet className="w-5 h-5" /></div>
                  <div>
                    <h3 className="text-lg font-black text-slate-800">付款並記帳</h3>
                    <div className="mt-0.5 text-sm font-medium text-slate-500">{paying.name_snapshot}</div>
                  </div>
                </div>
              </div>

              <div className="max-h-[70vh] space-y-4 overflow-y-auto bg-white p-5 sm:p-6">
                <div className="grid gap-4 md:grid-cols-2">
                  <div><label className="label py-1"><span className="label-text font-bold text-slate-400 text-xs uppercase">付款日期</span></label><input type="date" className="input input-bordered w-full rounded-xl focus:border-rose-500" value={payForm.entry_date} onChange={(e) => setPayForm((p) => ({ ...p, entry_date: e.target.value }))} /></div>
                  <div><label className="label py-1"><span className="label-text font-bold text-slate-400 text-xs uppercase">付款金額</span></label><input type="number" className="input input-bordered w-full font-black text-lg rounded-xl focus:border-rose-500" value={payForm.pay_amount || ""} onChange={(e) => setPayForm((p) => ({ ...p, pay_amount: Number(e.target.value) }))} /></div>
                  <div><label className="label py-1"><span className="label-text font-bold text-slate-400 text-xs uppercase">誰先付錢</span></label><select className="select select-bordered w-full rounded-xl font-bold focus:border-rose-500" value={payForm.payer_id} onChange={(e) => setPayForm((p) => ({ ...p, payer_id: e.target.value }))}><option value="">（選擇）</option>{payers.map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}</select></div>
                  <div><label className="label py-1"><span className="label-text font-bold text-slate-400 text-xs uppercase">付款方式</span></label><select className="select select-bordered w-full rounded-xl focus:border-rose-500" value={payForm.pay_method} onChange={(e) => setPayForm((p) => ({ ...p, pay_method: e.target.value }))}><option value="">（不選）</option>{payMethods.map((m) => (<option key={m.id} value={m.name}>{m.name}</option>))}</select></div>
                  <div><label className="label py-1"><span className="label-text font-bold text-slate-400 text-xs uppercase">分類大項</span></label><select className="select select-bordered w-full rounded-xl focus:border-rose-500" value={payForm.category_group} onChange={(e) => setPayForm((p) => ({ ...p, category_group: e.target.value, category_id: "" }))}><option value="">（不選）</option>{catGroups.map((g) => (<option key={g} value={g}>{g}</option>))}</select></div>
                  <div><label className="label py-1"><span className="label-text font-bold text-slate-400 text-xs uppercase">分類小項</span></label><select className="select select-bordered w-full rounded-xl focus:border-rose-500" value={payForm.category_id} onChange={(e) => setPayForm((p) => ({ ...p, category_id: e.target.value }))} disabled={!payForm.category_group}><option value="">（不選）</option>{paySubcats.map((c) => (<option key={c.id} value={c.id}>{c.name}</option>))}</select></div>
                  <div className="md:col-span-2">
                    <MerchantPicker
                      label="公司／店家"
                      value={payForm.merchant}
                      onChange={(merchant) => setPayForm((p) => ({ ...p, merchant }))}
                      source={merchants}
                    />
                  </div>
                  <div className="md:col-span-2"><label className="label py-1"><span className="label-text font-bold text-slate-400 text-xs uppercase">備註</span></label><input className="input input-bordered w-full rounded-xl focus:border-rose-500" value={payForm.note} onChange={(e) => setPayForm((p) => ({ ...p, note: e.target.value }))} /></div>
                </div>

                <div className={`mt-4 rounded-lg border p-4 transition-colors ${payForm.useSplit ? 'bg-rose-50 border-rose-100' : 'bg-slate-50 border-slate-100'}`}>
                  <label className="flex items-center gap-3 cursor-pointer">
                    <input type="checkbox" className="toggle toggle-error" checked={payForm.useSplit} onChange={(e) => { const on = e.target.checked; if (!on) return setPayForm((p) => ({ ...p, useSplit: false, splits: [] })); const other = payForm.payer_id ? payers.find((x) => x.id !== payForm.payer_id)?.id || "" : ""; setPayForm((p) => ({ ...p, useSplit: true, splits: [{ payer_id: other, amount: 0 }] })); }} />
                    <span className={`font-bold ${payForm.useSplit ? 'text-rose-700' : 'text-slate-500'}`}>啟用分帳功能</span>
                  </label>
                  {payForm.useSplit && (
                    <div className="mt-4 space-y-3">
                      {payForm.splits.map((s, idx) => (
                        <div key={idx} className="flex gap-2 items-center">
                          <select className="select select-bordered select-sm w-full rounded-lg font-bold focus:border-rose-500" value={s.payer_id} onChange={(e) => setPayForm((p) => ({ ...p, splits: p.splits.map((r, i) => (i === idx ? { ...r, payer_id: e.target.value } : r)) }))}><option value="">（選擇應付者）</option>{payers.filter((p) => p.id !== payForm.payer_id).map((p) => (<option key={p.id} value={p.id}>{p.name}</option>))}</select>
                          <input type="number" className="input input-bordered input-sm w-32 font-bold rounded-lg focus:border-rose-500" value={s.amount} onChange={(e) => setPayForm((p) => ({ ...p, splits: p.splits.map((r, i) => (i === idx ? { ...r, amount: Number(e.target.value) } : r)) }))} />
                          <button className="btn btn-ghost btn-sm text-rose-500 rounded-lg hover:bg-rose-50" onClick={() => setPayForm((p) => ({ ...p, splits: p.splits.filter((_, i) => i !== idx) }))}><Trash2 className="w-4 h-4" /></button>
                        </div>
                      ))}
                      <button className="btn btn-ghost btn-xs text-rose-600 font-bold hover:bg-rose-100" onClick={() => { const other = payForm.payer_id ? payers.find((x) => x.id !== payForm.payer_id)?.id || "" : ""; setPayForm((p) => ({ ...p, splits: [...p.splits, { payer_id: other, amount: 0 }] })); }}>＋ 新增分攤者</button>
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4 sm:px-6">
                <button className="btn btn-ghost font-bold text-slate-400" onClick={() => setPaying(null)}>取消</button>
                <button className="btn rounded-lg border-none bg-rose-500 px-6 font-black text-white hover:bg-rose-600" disabled={posting} onClick={payToLedger}>確認付款</button>
              </div>
            </div>
          </AppModal>
        )}

        {detailing ? (
          <AppModal title="帳單資料" onClose={() => setDetailing(null)} wide={false} value={correcting ? undefined : detailForm}>
            <div className="modal-box max-w-md rounded-lg p-0">
              <div className="border-b border-slate-200 px-5 py-4">
                <h3 className="font-black text-slate-800">
                  {detailing.status === "paid" ? "已繳帳單明細" : detailing.status === "awaiting_details" ? "填寫帳單資料" : "修改帳單資料"}
                </h3>
                <p className="mt-1 text-sm font-medium text-slate-500">{detailing.name_snapshot}</p>
              </div>
              <div className="space-y-4 p-5">
                {detailing.status === "paid" && <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
                  <div><dt className="text-xs text-slate-500">帳單月份</dt><dd className="mt-1 font-bold">{detailing.period}</dd></div>
                  <div><dt className="text-xs text-slate-500">狀態</dt><dd className="mt-1 font-bold">{statusLabel(billStatus(detailing))}</dd></div>
                  <div><dt className="text-xs text-slate-500">已繳金額</dt><dd className="mt-1 font-bold">${n(detailing.paid_total).toLocaleString()}</dd></div>
                  <div><dt className="text-xs text-slate-500">待繳金額</dt><dd className="mt-1 font-bold">{detailing.amount_due == null ? "待填" : `$${round2(n(detailing.amount_due) - n(detailing.paid_total)).toLocaleString()}`}</dd></div>
                  <div><dt className="text-xs text-slate-500">應繳金額</dt><dd className="mt-1 font-bold">{detailing.amount_due == null ? "未記錄" : `$${n(detailing.amount_due).toLocaleString()}`}</dd></div>
                  <div><dt className="text-xs text-slate-500">到期日</dt><dd className="mt-1">{detailing.due_date || "未記錄"}</dd></div>
                  <div className="col-span-2"><dt className="text-xs text-slate-500">帳期區間</dt><dd className="mt-1">{detailing.billing_start || "未記錄"} ～ {detailing.billing_end || "未記錄"}</dd></div>
                  <div className="col-span-2"><dt className="text-xs text-slate-500">繳費日期</dt><dd className="mt-1">{detailing.paid_at && Number.isFinite(Date.parse(detailing.paid_at)) ? new Date(detailing.paid_at).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" }) : "未記錄"}</dd></div>
                  <div className="col-span-2"><dt className="text-xs text-slate-500">繳款方式</dt><dd className="mt-1">{detailing.payment_mode === "status_only" ? "僅標記已繳（不重複記帳）" : "付款並記帳"}</dd></div>
                </dl>}
                {detailing.status !== "paid" && <label className="form-control">
                  <span className="label-text mb-1 text-xs font-bold text-slate-500">應繳金額</span>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    disabled={detailing.status === "paid"}
                    className="input input-bordered w-full rounded-lg font-mono text-lg font-bold"
                    value={detailForm.amount_due}
                    onChange={(event) => setDetailForm((current) => ({ ...current, amount_due: event.target.value }))}
                  />
                </label>}
                {detailing.status === "paid" && !detailing.link && (correcting
                  ? <CorrectPaidBill bill={detailing} payers={payers} onCancel={() => setCorrecting(false)} onSaved={async () => { setDetailing(null); await loadBills(); toast({ title: "金額已更正", description: detailing.name_snapshot }); }} />
                  : <button type="button" className="btn btn-sm rounded-lg border border-violet-200 bg-violet-50 text-violet-700 shadow-none hover:border-violet-300 hover:bg-violet-100" onClick={() => setCorrecting(true)}><FilePenLine className="h-4 w-4" />金額登錯，更正金額</button>)}
                {!correcting && <p className="text-xs text-slate-500">{detailing.status === "paid" ? "已繳帳單的到期日僅供查看，下方備註可以修改。" : "本期不需繳款可填 0；不會建立付款或記帳紀錄。"}</p>}
                {detailing.status !== "paid" && <label className="form-control">
                  <span className="label-text mb-1 text-xs font-bold text-slate-500">到期日</span>
                  <input
                    type="date"
                    disabled={detailing.status === "paid" || !!detailing.card?.due}
                    className="input input-bordered w-full rounded-lg"
                    value={detailForm.due_date}
                    onChange={(event) => setDetailForm((current) => ({ ...current, due_date: event.target.value }))}
                  />
                </label>}
                {detailing.card && <div className="rounded-lg bg-sky-50 p-3">
                  <CardSummary card={detailing.card} />
                  {detailing.status !== "paid" && <p className="mt-1 text-xs text-slate-600">應繳金額可填這次打算繳的金額。{detailing.card.due && "截止日取自信用卡管理，請到那裡修改。"}</p>}
                </div>}
                {!correcting && <label className="form-control">
                  <span className="label-text mb-1 text-xs font-bold text-slate-500">帳單備註（選填）</span>
                  <textarea className="textarea textarea-bordered w-full rounded-lg" rows={3} maxLength={BILL_NOTE_MAX_LENGTH} value={detailForm.note} onChange={(event) => setDetailForm(current => ({ ...current, note: event.target.value }))} placeholder="例如：上期溢繳，本期免繳；應繳、未繳等資訊" />
                </label>}
              </div>
              {!correcting && <div className="flex justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-4">
                <button type="button" className="btn btn-ghost rounded-lg" onClick={() => setDetailing(null)}>{detailing.status === "paid" ? "關閉" : "取消"}</button>
                <button type="button" className="btn rounded-lg border-none bg-sky-600 px-6 text-white hover:bg-sky-700" onClick={() => void saveDetails()}>
                  {detailing.status === "paid" ? "儲存備註" : "儲存"}
                </button>
              </div>}
            </div>
          </AppModal>
        ) : null}

        <ConfirmActionDialog
          open={pendingAction !== null}
          title={pendingAction?.kind === "delete" ? "刪除這筆帳單？" : pendingAction?.kind === "cardPayment" ? "登記信用卡繳款" : "標記為已繳？"}
          description={
            pendingAction
              ? pendingAction.kind === "delete"
                ? `${pendingAction.bill.name_snapshot}\n${pendingAction.bill.due_date || "尚未填日期"}　金額 ${pendingAction.bill.amount_due ?? "尚未填寫"}\n刪除後無法復原。`
                : pendingAction.kind === "cardPayment"
                ? `「${pendingAction.bill.name_snapshot}」的繳款會寫入信用卡管理，兩邊狀態一起更新。\n此操作不會新增記帳紀錄。`
                : `「${pendingAction.bill.name_snapshot}」將標記為已繳。\n此操作不會新增記帳紀錄。`
              : undefined
          }
          confirmLabel={pendingAction?.kind === "delete" ? "刪除" : pendingAction?.kind === "cardPayment" ? "登記繳款" : "標記已繳"}
          destructive={pendingAction?.kind === "delete"}
          busy={confirmBusy}
          onConfirm={confirmBillAction}
          onOpenChange={(open) => !open && setPendingAction(null)}
        >
          {pendingAction?.kind === "cardPayment" && (
            <label className="mb-3 block text-sm font-bold text-slate-700">
              實際繳款金額
              <input type="number" min="1" step="1" className="input input-bordered mt-1 w-full rounded-xl" value={paidAmount} disabled={confirmBusy} onChange={(e) => setPaidAmount(e.target.value)} />
            </label>
          )}
          {(pendingAction?.kind === "markPaid" || pendingAction?.kind === "cardPayment") && (
            <label className="block text-sm font-bold text-slate-700">
              實際繳款日
              <input type="date" className="input input-bordered mt-1 w-full rounded-xl" value={paidDate} max={taipeiDate()} disabled={confirmBusy} onChange={(e) => setPaidDate(e.target.value)} />
            </label>
          )}
        </ConfirmActionDialog>

      </div>
    </main>
  );
}
