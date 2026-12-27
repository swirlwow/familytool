"use client";

import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { ChevronDown, Download, KeyRound, Trophy } from "lucide-react";
import LedgerTabs from "@/components/LedgerTabs";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import { LoadErrorNotice } from "@/components/ui/load-error-notice";
import { clearLedgerMonthCache } from "@/hooks/useLedgerMonth";
import { useLedgerMerchants } from "@/hooks/useLedgerMerchants";
import { useMasterData } from "@/hooks/useMasterData";
import { toast } from "@/hooks/use-toast";
import { WORKSPACE_ID } from "@/lib/appConfig";
import { getErrorMessage } from "@/lib/client/feedback";
import { amountGap, canImport, contentFor, evenSplit, findRecorded, importKey, invoiceNote, merchantFor, namesInvoice, paidWithPoints, type Draft, type RecordedEntry } from "@/lib/invoices/draft";
import type { Invoice } from "@/lib/invoices/parse";
import { isDrawn, periodLabel, recentPeriods, taiwanToday } from "@/lib/invoices/period";
import { claimRange, CLOUD_BATCH, isPrizes, isWinning, noCloudChecked, officialPage, prizeOn, saveCloud, savedCloud, saveWinning, savedWinning, type CloudChecked, type Winning } from "@/lib/invoices/prize";
import { validateSplits } from "@/lib/ledger/splits";
import { DraftFields, PaymentFields, type Options } from "./DraftFields";
import { InvoiceItems } from "./InvoiceItems";
import { MatchPanel } from "./MatchPanel";
import "./invoices.css";

type Summary = { notes: string[]; expected: number | null; received: number; repeated: number };
type Failure = { message: string; code?: string; fields?: string[] };
const noSubscription = () => () => {};
const money = (value: number) => `$${value.toLocaleString()}`;
const slashed = (date: string) => date.split("-").map(Number).join("/");
const without = <T,>(record: Record<string, T>, key: string) => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
const query = (period: string) => new URLSearchParams({ workspace_id: WORKSPACE_ID ?? "", period });

class LoadFailure extends Error {
  constructor(public readonly detail: Failure) { super(detail.message); }
}

async function load<T>(url: string, fallback: string): Promise<{ data: T } & Partial<Summary>> {
  const response = await fetch(url, { cache: "no-store" });
  const json = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(json.data)) {
    throw new LoadFailure({ message: getErrorMessage(json, fallback), code: json.code, fields: json.fields });
  }
  return json;
}
const loadRecorded = async (period: string) => (await load<RecordedEntry[]>(`/api/invoices/recorded?${query(period)}`, "記帳資料讀取失敗，請重試")).data;

export default function InvoiceImportPage() {
  // The page is prerendered, so today must come from the device: the build day would go stale.
  const today = useSyncExternalStore(noSubscription, () => taiwanToday(), () => "");
  const periods = useMemo(() => (today ? recentPeriods(today) : []), [today]);
  const [picked, setPeriod] = useState("");
  const period = picked || periods[0] || "";
  const [result, setResult] = useState<{ period: string; invoices: Invoice[] } & Summary | null>(null);
  const [recorded, setRecorded] = useState<RecordedEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [shared, setShared] = useState<Pick<Draft, "pay_method" | "payer_id" | "splits">>({ pay_method: "", payer_id: "", splits: [] });
  const [hideDone, setHideDone] = useState(true);
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [showItems, setShowItems] = useState(true);
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [different, setDifferent] = useState<Record<string, boolean>>({});
  /** What a match replaced, so that undoing it on this page can put the text back. */
  const [replaced, setReplaced] = useState<Record<string, { before: string | null; after: string }>>({});
  /** Entries whose note already had the number before the match, so undoing must leave it there. */
  const [ownNumber, setOwnNumber] = useState<Record<string, boolean>>({});
  /** Set once this period has been checked here. Later visits reuse the saved numbers instead of asking again. */
  const [winning, setWinning] = useState<Winning | null>(null);
  const [cloud, setCloud] = useState<CloudChecked>(noCloudChecked);
  const [checking, setChecking] = useState(false);
  const [matching, setMatching] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const request = useRef(0);

  const master = useMasterData();
  const merchants = useLedgerMerchants(WORKSPACE_ID ?? "");
  const options: Options = useMemo(() => ({
    categories: master.catsExpense, payMethods: master.payMethods, payers: master.payers,
    merchants: merchants.items.filter(item => item.is_active).map(item => item.name),
  }), [master.catsExpense, master.payMethods, master.payers, merchants.items]);

  const rows = useMemo(() => (result?.invoices ?? []).map(invoice => {
    const match = findRecorded(result!.period, invoice, recorded);
    return { invoice, prize: prizeOn(invoice, winning, cloud.wins[invoice.number]), ...match, similar: different[invoice.number] || !canImport(invoice) ? [] : match.similar };
  }), [result, recorded, different, winning, cloud]);
  const undecided = rows.filter(row => row.similar.length).length;
  // Once the last one is decided, fall back to the full list instead of showing an empty one.
  const matchesOnly = onlyMatches && undecided > 0;
  const visible = rows.filter(row => (!hideDone || !row.imported) && (!matchesOnly || row.similar.length));
  const importedCount = rows.filter(row => row.imported).length;
  const chosen = rows.filter(row => drafts[row.invoice.number] && !row.imported);
  const total = chosen.reduce((sum, row) => sum + row.invoice.amount, 0);
  const wins = rows.filter(row => row.prize);
  const cloudLeft = rows.filter(row => !cloud.numbers.includes(row.invoice.number)).length;
  const drawn = !!result && isDrawn(result.period, today);
  const claim = result && claimRange(result.period);
  const short = result?.expected ? result.expected - result.received : 0;

  async function read(period: string) {
    const id = ++request.current;
    setLoading(true); setFailure(null); setResult(null); setDrafts({}); setErrors({}); setOpened({}); setDifferent({}); setOnlyMatches(false);
    try {
      // Both are needed: without the ledger there is no way to warn about purchases already recorded.
      const [reply, entries] = await Promise.all([
        load<Invoice[]>(`/api/invoices?${query(period)}`, "發票讀取失敗，請重試"), loadRecorded(period),
      ]);
      if (id !== request.current) return;
      setRecorded(entries);
      setWinning(savedWinning(period));
      setCloud(savedCloud(period));
      setResult({ period, invoices: reply.data, notes: reply.notes ?? [], expected: reply.expected ?? null, received: reply.received ?? reply.data.length, repeated: reply.repeated ?? 0 });
    } catch (error) {
      if (id === request.current) setFailure(error instanceof LoadFailure ? error.detail : { message: "發票讀取失敗，請檢查連線" });
    } finally {
      if (id === request.current) setLoading(false);
    }
  }

  async function checkPrizes(period: string, invoices: Invoice[]) {
    if (checking) return;
    const id = request.current;
    setChecking(true);
    try {
      if (!winning) {
        const response = await fetch(`/api/invoices/winning?${query(period)}`, { cache: "no-store" });
        const json = await response.json().catch(() => ({}));
        if (!response.ok || !isWinning(json.data)) throw new Error(getErrorMessage(json, "中獎號碼讀取失敗，請重試"));
        saveWinning(period, json.data);
        if (id === request.current) setWinning(json.data);
      }
      // Batches keep each request short, and what is done stays done if a later one fails.
      let done = cloud;
      const left = invoices.map(invoice => invoice.number).filter(number => !done.numbers.includes(number));
      for (let start = 0; start < left.length && id === request.current; start += CLOUD_BATCH) {
        const numbers = left.slice(start, start + CLOUD_BATCH);
        const response = await fetch("/api/invoices/cloud-prizes", {
          method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ workspace_id: WORKSPACE_ID, period, numbers }),
        });
        const json = await response.json().catch(() => ({}));
        if (!response.ok || !isPrizes(json.data)) throw new Error(getErrorMessage(json, "雲端發票專屬獎沒有對完，請再按一次"));
        done = { numbers: [...done.numbers, ...numbers], wins: { ...done.wins, ...json.data } };
        saveCloud(period, done);
        if (id === request.current) setCloud(done);
      }
    } catch (error) {
      toast({ variant: "destructive", title: "沒有完成對獎", description: getErrorMessage(error, "請稍後再試") });
    } finally {
      setChecking(false);
    }
  }

  // The current period is what people open this page for, so load it without a click. Older ones wait for the button.
  const current = periods[0];
  const started = useRef(false);
  const readCurrent = useEffectEvent(() => {
    if (!current || started.current) return;
    started.current = true;
    void read(current);
  });
  useEffect(() => { readCurrent(); }, [current]);

  function withShared(draft: Draft, amount: number): Draft {
    const split = shared.splits[0];
    return { ...draft, pay_method: shared.pay_method, payer_id: shared.payer_id,
      splits: split ? evenSplit(amount, shared.payer_id, options.payers).map(item => ({ ...item, payer_id: split.payer_id })) : [] };
  }

  function toggle(invoice: Invoice, checked: boolean) {
    setErrors(current => without(current, invoice.number));
    setDrafts(current => {
      const rest = without(current, invoice.number);
      return checked ? { ...rest, [invoice.number]: withShared({
        merchant: merchantFor(invoice.seller, options.merchants), group: "", category_id: "",
        consumption_content: contentFor(invoice), pay_method: "", payer_id: "", splits: [],
      }, invoice.amount) } : rest;
    });
  }

  async function match(invoice: Invoice, entry: RecordedEntry, matched: boolean, content?: string) {
    if (!result || matching) return;
    const undo = !matched && replaced[entry.id]?.after === entry.consumption_content ? replaced[entry.id] : null;
    const next = matched ? content : undo ? undo.before : undefined;
    setMatching(true);
    try {
      const response = await fetch("/api/invoices/recorded", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspace_id: WORKSPACE_ID, period: result.period, number: invoice.number, entry_id: entry.id, matched,
          ...(!matched && ownNumber[entry.id] ? { keep_note: true } : {}),
          ...(next === undefined ? {} : { content: next, seen_content: entry.consumption_content }) }),
      });
      const json = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(getErrorMessage(json, "核對結果沒有儲存，請重試"));
      setRecorded(current => current.map(item => item.id === entry.id
        ? { ...item, request_key: matched ? importKey(result.period, invoice.number) : null, note: json.note ?? null,
          consumption_content: next === undefined ? item.consumption_content : next } : item));
      setReplaced(current => (matched && content !== undefined ? { ...current, [entry.id]: { before: entry.consumption_content, after: content } } : without(current, entry.id)));
      if (matched) setOwnNumber(current => ({ ...current, [entry.id]: namesInvoice(entry.note, invoice.number) }));
      clearLedgerMonthCache();
      if (matched) { setDrafts(current => without(current, invoice.number)); setErrors(current => without(current, invoice.number)); }
      toast({ title: matched ? "已標示為同一筆" : "已取消對應", description: matched
        ? `備註已有發票號碼${next === undefined ? "" : "，消費內容也已更新"}。其他欄位沒有更動。`
        : `${ownNumber[entry.id] ? "備註維持原樣" : "已移除備註裡的發票號碼"}${next === undefined ? "" : "，消費內容也已改回原本的樣子"}。` });
    } catch (error) {
      toast({ variant: "destructive", title: "無法儲存核對結果", description: getErrorMessage(error, "請稍後再試") });
    } finally {
      setMatching(false);
    }
  }

  const categoryName = (id: string | null) => {
    const found = master.historicalCatsExpense.find(item => item.id === id);
    return found ? [found.group_name?.trim(), found.name].filter(Boolean).join(" / ") : "";
  };
  const payerName = (id: string | null) => options.payers.find(item => item.id === id)?.name ?? (id ? "未知付款人" : "");

  function review() {
    const found: Record<string, string> = {};
    for (const { invoice } of chosen) {
      const draft = drafts[invoice.number];
      const check = validateSplits({ type: "expense", amount: invoice.amount, payer_id: draft.payer_id || null, splits: draft.splits });
      if (!check.ok) found[invoice.number] = check.error;
    }
    setErrors(found);
    if (Object.keys(found).length) toast({ variant: "destructive", title: "拆帳資料不完整", description: "請先修正標示的發票。" });
    else setConfirming(true);
  }

  async function save() {
    if (!result || saving) return;
    setSaving(true);
    const failed: Record<string, string> = {};
    for (const { invoice } of chosen) {
      const draft = drafts[invoice.number];
      try {
        const response = await fetch("/api/ledger", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            workspace_id: WORKSPACE_ID, entry_date: invoice.date, type: "expense", amount: invoice.amount,
            category_id: draft.category_id || null, pay_method: draft.pay_method || null, merchant: draft.merchant.trim() || null,
            consumption_content: draft.consumption_content || null, note: invoiceNote(invoice.number),
            payer_id: draft.payer_id || null, splits: draft.splits, request_key: importKey(result.period, invoice.number),
          }),
        });
        const json = await response.json().catch(() => ({}));
        if (!response.ok) failed[invoice.number] = getErrorMessage(json, "新增失敗，請重試");
      } catch {
        failed[invoice.number] = "連線中斷，請重試";
      }
    }
    clearLedgerMonthCache();
    try {
      // Ask the ledger what was really saved: a lost reply does not mean that the entry is missing.
      const entries = await loadRecorded(result.period);
      const keys = new Set(entries.map(entry => entry.request_key));
      const saved = chosen.filter(({ invoice }) => keys.has(importKey(result.period, invoice.number)));
      const missing = chosen.length - saved.length;
      setRecorded(entries);
      setDrafts(current => Object.fromEntries(Object.entries(current).filter(([number]) => !saved.some(row => row.invoice.number === number))));
      setErrors(Object.fromEntries(chosen.filter(row => !saved.includes(row)).map(({ invoice }) => [invoice.number, failed[invoice.number] ?? "沒有寫入，請重試"])));
      toast(missing ? { variant: "destructive", title: `已新增 ${saved.length} 筆，${missing} 筆未完成`, description: "未完成的發票仍保留勾選，可直接重試。" }
        : { title: `已新增 ${saved.length} 筆記帳` });
    } catch {
      setResult(null); setDrafts({}); setErrors({});
      setFailure({ message: "無法確認寫入結果。請重新讀取，已寫入的發票會標示為已記過，不會重複記帳。" });
    } finally {
      setSaving(false); setConfirming(false);
    }
  }

  const uncategorized = chosen.filter(row => !drafts[row.invoice.number].category_id).length;
  const similar = chosen.filter(row => row.similar.length).length;

  return (
    <main className="app-page everyday-pilot ledger-pilot invoice-import">
      <div className="app-page-inner max-w-6xl">
        <LedgerTabs active="invoices" />

        <section className="invoice-toolbar" aria-label="讀取發票">
          <label>發票期別
            <select className="select select-bordered" value={period} disabled={saving} onChange={event => {
              request.current += 1; // Ignore a reply that is still on its way for the period being left.
              setLoading(false);
              setPeriod(event.target.value); setResult(null); setFailure(null); setDrafts({}); setErrors({});
              if (event.target.value === current) void read(current);
            }}>
              {periods.map((item, index) => <option key={item} value={item}>{periodLabel(item)}{index === 0 ? "（本期）" : ""}</option>)}
            </select>
          </label>
          <button type="button" className="btn bg-sky-600 text-white" disabled={!period || loading || saving} onClick={() => void read(period)}>
            <Download className={`h-4 w-4 ${loading ? "animate-pulse" : ""}`} aria-hidden="true" />{loading ? "讀取中…" : result ? "重新讀取" : "讀取發票"}
          </button>
          <p>本期會自動讀取，其他期別請按「讀取發票」。勾選並確認後才會記帳。</p>
        </section>

        {master.error && <LoadErrorNotice title="分類與付款人讀取失敗" description={master.error} onRetry={() => void master.refresh()} />}

        {failure?.code === "NOT_CONFIGURED" ? (
          <section className="invoice-setup" role="alert">
            <h2><KeyRound className="h-5 w-5" aria-hidden="true" />還沒有設定發票存摺金鑰</h2>
            <ol>
              <li>在發票存摺 App 開啟「個人設定 › 隱私與通知 › 我的金鑰」，建立一把金鑰。</li>
              <li>在 Vercel 的 familytool 專案，新增環境變數 <code>INVOS_MCP_TOKEN</code>，把金鑰貼在那裡。</li>
              <li>重新部署後，回到這頁讀取發票。</li>
            </ol>
            <p>金鑰能讀取你的消費紀錄，請不要貼到聊天或便條。最長 180 天會到期，到期後要換新的。</p>
          </section>
        ) : failure && <>
          <LoadErrorNotice title="無法讀取發票" description={failure.message} busy={loading} onRetry={() => void read(period)} />
          {!!failure.fields?.length && <p className="invoice-hint">收到的欄位名稱（不含消費資料）：{failure.fields.join("、")}</p>}
        </>}

        {result && <>
          {wins.length > 0 && <section className="invoice-wins" aria-label="中獎發票">
            <Trophy className="h-5 w-5" aria-hidden="true" />
            <div><strong>這一期有 {wins.length} 張中獎</strong>
              {wins.map(({ invoice, prize }) => <span key={invoice.number}>{invoice.date.slice(5).replace("-", "/")} {invoice.seller || "未提供店家"}・{invoice.number}・{prize!.name}{prize!.amount ? ` ${money(prize!.amount)}` : ""}{invoice.donated && "（已捐贈，不能領）"}</span>)}
              {claim && <span>{today > claim.until ? `領獎期限 ${slashed(claim.until)} 已過。` : `${slashed(claim.from)} 起可領，期限到 ${slashed(claim.until)}。`}</span>}
            </div>
          </section>}

          <section className="invoice-shared" aria-label="共同設定">
            <h2>共同設定</h2>
            <div className="invoice-fields">
              <PaymentFields value={shared} options={options} onChange={setShared} disabled={saving} />
              <button type="button" className="invoice-apply" disabled={!chosen.length || saving} onClick={() => setDrafts(current =>
                Object.fromEntries(chosen.map(({ invoice }) => [invoice.number, withShared(current[invoice.number], invoice.amount)])))}>
                套用到已勾選的 {chosen.length} 筆
              </button>
            </div>
            <p className="invoice-hint">之後勾選的發票會自動帶入這些設定，每一筆仍可個別修改。</p>
          </section>

          <section className="invoice-list" aria-label="發票清單">
            <header>
              <h2>{periodLabel(result.period)}發票，共 {rows.length} 張</h2>
              <div className="invoice-filters">
                {rows.length > 0 && <label className="invoice-check"><input type="checkbox" checked={showItems} onChange={event => setShowItems(event.target.checked)} />顯示品項金額</label>}
                {undecided > 0 && <label className="invoice-check"><input type="checkbox" checked={matchesOnly} onChange={event => setOnlyMatches(event.target.checked)} />只看可能已記過的 {undecided} 張</label>}
                {importedCount > 0 && <label className="invoice-check"><input type="checkbox" checked={hideDone} onChange={event => setHideDone(event.target.checked)} />隱藏已處理的 {importedCount} 張</label>}
              </div>
            </header>
            {short > 0 && <p role="alert" className="invoice-short">發票存摺顯示這一期有 {result.expected} 張，實際只收到 {result.received} 張，少了 {short} 張。下面的發票可以正常匯入，缺少的請對照 App 確認。</p>}
            {result.repeated > 0 && <p className="invoice-hint invoice-pad">有 {result.repeated} 筆和其他發票號碼相同，已合併顯示。</p>}
            {rows.length > 0 && <div className="invoice-prize">
              {!drawn ? <p>這一期還沒開獎，預計 {slashed(claim!.drawn)} 開獎。</p>
                : winning && !cloudLeft ? <p><strong>{wins.length ? `已對獎，中了 ${wins.length} 張。` : `已對獎，${rows.length} 張都沒中。`}</strong>包含雲端發票專屬獎。中獎號碼以<a href={officialPage(result.period)} target="_blank" rel="noreferrer">財政部公告</a>和<a href="https://invoice.etax.nat.gov.tw/cloudNowNumber.html" target="_blank" rel="noreferrer">雲端發票清冊</a>為準。</p>
                : <>
                  <button type="button" className="invoice-apply" disabled={checking} onClick={() => void checkPrizes(result.period, result.invoices)}>{checking ? "對獎中…" : winning ? "對雲端發票專屬獎" : "對獎"}</button>
                  <p role="status">{winning ? <><strong>一般獎已對完{wins.length ? `，目前中了 ${wins.length} 張` : ""}。</strong>雲端發票專屬獎還有 {cloudLeft} 張沒對。</>
                    : `用財政部公布的號碼對這 ${rows.length} 張，包含雲端發票專屬獎。`}{checking && "清冊很大，可能要一兩分鐘，請不要離開這頁。"}{today > claim!.until ? `領獎期限 ${slashed(claim!.until)} 已過。` : `領獎期限到 ${slashed(claim!.until)}。`}</p>
                </>}
            </div>}
            {result.notes.length > 0 && <p className="invoice-hint invoice-pad">部分內容還無法辨識（不含消費資料）：{result.notes.join("；")}</p>}
            {!visible.length && <p className="invoice-empty">{rows.length ? "這一期的發票都處理完了。" : "這一期沒有發票。剛消費的發票可能要過幾天才會出現。"}</p>}
            {visible.map(({ invoice, prize, imported, similar: matches }) => {
              const draft = drafts[invoice.number];
              const open = opened[invoice.number] ?? (matchesOnly || !!draft);
              const usable = canImport(invoice);
              return <article key={invoice.number} className={draft ? "selected" : ""}>
                <label className="invoice-row">
                  <input type="checkbox" checked={!!draft || !!imported} disabled={!!imported || !usable || saving || matching}
                    onChange={event => toggle(invoice, event.target.checked)} />
                  <span className="invoice-main">
                    <strong>{invoice.seller || "未提供店家"}</strong>
                    <small>{invoice.date.slice(5).replace("-", "/")}・{invoice.number}{!showItems && invoice.items.length > 0 && `・${contentFor(invoice)}`}</small>
                    <span className="invoice-badges">
                      {imported && <em className="done">{`已記過：${imported.entry_date.slice(5).replace("-", "/")} ${imported.merchant || imported.consumption_content || "未填店家"}`}</em>}
                      {prize && <em className="won">{prize.name === "中獎" ? "中獎" : `中${prize.name}`}{prize.amount ? ` ${money(prize.amount)}` : ""}</em>}
                      {!usable && <em>{invoice.conflict ? "同一號碼有不同日期或金額，請核對後手動記帳" : invoice.amount > 0 ? "外幣發票，請手動記帳" : "金額為 0，不需記帳"}</em>}
                    </span>
                  </span>
                  <b>{invoice.currency === "TWD" || invoice.currency === "NTD" ? money(invoice.amount) : `${invoice.currency} ${invoice.amount.toLocaleString()}`}</b>
                </label>
                {showItems && invoice.items.length > 0 && !(open && matches.length > 0) && <InvoiceItems invoice={invoice} />}
                {imported?.request_key === importKey(result.period, invoice.number) && <button type="button" className="invoice-match" disabled={matching || saving} onClick={() => void match(invoice, imported, false)}>取消對應</button>}
                {matches.length > 0 && <>
                  <button type="button" className="invoice-match similar" aria-expanded={open} onClick={() => setOpened(current => ({ ...current, [invoice.number]: !open }))}>
                    <span>{namesInvoice(matches[0].note, invoice.number) ? "備註有這張發票的號碼" : "可能已記過"}{amountGap(invoice, matches[0]) && (paidWithPoints(invoice, matches[0]) ? "，差額是點數折抵" : "，但金額不同")}：{matches.slice(0, 2).map(entry =>
                      `${entry.entry_date.slice(5).replace("-", "/")} ${entry.merchant || entry.consumption_content || "未填店家"}`).join("、")}{matches.length > 2 ? ` 等 ${matches.length} 筆` : ""}</span>
                    {open ? "收合" : "核對"}<ChevronDown className="h-4 w-4" aria-hidden="true" />
                  </button>
                  {open && <MatchPanel invoice={invoice} entries={matches} categoryName={categoryName} payerName={payerName} busy={matching || saving}
                    onSame={(entry, content) => void match(invoice, entry, true, content)}
                    onDifferent={() => { setDifferent(current => ({ ...current, [invoice.number]: true })); if (!draft) toggle(invoice, true); }} />}
                  {draft && <p className="invoice-duplicate">匯入會另外新增一筆，不會更新原本的帳目。</p>}
                </>}
                {draft && !imported && <DraftFields draft={draft} amount={invoice.amount} options={options} disabled={saving}
                  onChange={next => setDrafts(current => ({ ...current, [invoice.number]: next }))} />}
                {errors[invoice.number] && <p role="alert" className="invoice-error">{errors[invoice.number]}</p>}
              </article>;
            })}
          </section>

          {chosen.length > 0 && <div className="invoice-submit">
            <span>已選 <strong>{chosen.length}</strong> 筆，共 <strong>{money(total)}</strong></span>
            <button type="button" className="btn bg-sky-600 text-white" disabled={saving} onClick={review}>確認記帳</button>
          </div>}
          {importedCount > 0 && !chosen.length && <p className="invoice-hint">已匯入的帳目可在<Link href="/ledger">記帳</Link>頁修改。在那裡刪除後，發票可以重新匯入。</p>}
        </>}

        <datalist id="invoice-merchants">{options.merchants.map(name => <option key={name} value={name} />)}</datalist>
        <ConfirmActionDialog open={confirming} onOpenChange={setConfirming} busy={saving} confirmLabel="寫入記帳" onConfirm={save}
          title={`新增 ${chosen.length} 筆記帳，共 ${money(total)}？`}
          description={[
            `拆帳 ${chosen.filter(row => drafts[row.invoice.number].splits.length).length} 筆。`,
            uncategorized && `有 ${uncategorized} 筆還沒選小分類。`,
            similar && `有 ${similar} 筆可能已經記過。匯入會另外新增，不會更新原本的帳目。`,
          ].filter(Boolean).join("\n")} />
      </div>
    </main>
  );
}
