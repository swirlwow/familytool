"use client";
import { useEffect, useState } from "react";
import { BellRing, Receipt, CreditCard, Gift } from "lucide-react";
import Link from "next/link";
import { WORKSPACE_ID } from "@/lib/appConfig";
import { supabase } from "@/lib/supabaseClient";
import { book } from "../cards/model";
import {
  taipeiDay,
  reminders,
  reminderSection,
  reminderSections,
  type Reminder,
} from "./model";
const icons = { 帳單: Receipt, 信用卡: CreditCard, 回饋: Gift };
const colors = {
  帳單: "bg-sky-100 text-sky-800",
  信用卡: "bg-rose-100 text-rose-800",
  回饋: "bg-violet-100 text-violet-800",
};
export default function Reminders() {
  const [filter, setFilter] = useState("全部"),
    [rows, setRows] = useState<Reminder[]>([]),
    [retry, refresh] = useState(0),
    [message, setMessage] = useState("讀取中…"),
    [day, setDay] = useState(taipeiDay);
  useEffect(() => {
    const timer = setInterval(() => setDay(taipeiDay()), 60000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    let active = true;
    setMessage("讀取中…");
    async function load() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user || !WORKSPACE_ID) throw Error();
      const [response, result] = await Promise.all([
        fetch(
          "/api/bills?" +
            new URLSearchParams({
              workspace_id: WORKSPACE_ID,
              scope: "reminders",
            }),
          { cache: "no-store" },
        ),
        supabase
          .from("card_books")
          .select("bills")
          .eq("owner", user.id)
          .maybeSingle(),
      ]);
      const data = await response.json();
      if (!response.ok || !Array.isArray(data.data) || result.error)
        throw Error();
      let custom = {},
        warning = "";
      try {
        custom =
          JSON.parse(
            localStorage.getItem(
              "familytool.rewards.v1." + user.id + ".rules",
            ) || "{}",
          ) || {};
      } catch {
        warning = "無法讀取此裝置的自訂規則。";
      }
      const next = reminders(
        day,
        data.data,
        book.parse(result.data?.bills ?? []),
        custom,
      );
      if (active) {
        setRows(next);
        setMessage(warning);
      }
    }
    load().catch(() => {
      if (active) {
        setRows([]);
        setMessage("提醒資料載入失敗，請確認登入和連線後重新整理。");
      }
    });
    return () => {
      active = false;
    };
  }, [day, retry]);
  const visible = rows.filter((r) => filter === "全部" || r.kind === filter);
  return (
    <main className="app-page">
      <div className="app-page-inner space-y-4">
        <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-100 to-rose-50 p-5">
          <div>
            <h1 className="flex items-center gap-3 text-xl font-bold text-amber-950">
              <BellRing />
              到期提醒
            </h1>
            <p className="mt-2 text-sm text-amber-950">
              台灣日期 {day} · 未繳帳單持續顯示到繳清，並列出未來 30 天到期的項目
            </p>
          </div>
          <button
            className="btn bg-white"
            onClick={() => refresh((n) => n + 1)}
          >
            重新整理
          </button>
        </header>
        <div className="flex flex-wrap gap-2">
          {["全部", "帳單", "信用卡", "回饋"].map((f) => (
            <button
              key={f}
              aria-pressed={f === filter}
              className={
                "btn rounded-full " +
                (filter === f ? "bg-teal-800 text-white" : "bg-white")
              }
              onClick={() => setFilter(f)}
            >
              {f} {rows.filter((r) => f === "全部" || r.kind === f).length}
            </button>
          ))}
        </div>
        <p className="text-sm text-slate-600">
          每張信用卡只提醒最新一期，舊期餘額已併入下期。已繳到最低應繳的卡片另列為「已繳款，尚未全額繳清」。金額只扣除實際繳款。固定帳單指定對應信用卡後，同一張卡只列一筆。回饋依工具內已登錄的規則顯示，過期 30 天後隱藏。
        </p>
        {message && (
          <p role="status" className="rounded-xl bg-amber-50 p-4">
            {message}
          </p>
        )}
        {!message && !visible.length && (
          <p className="p-6">目前沒有符合篩選的提醒。</p>
        )}
        {reminderSections.map((title) => {
          const list = visible.filter((r) => reminderSection(r) === title);
          return list.length ? (
            <section
              key={title}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white"
            >
              <h2 className="bg-slate-50 px-4 py-3 font-bold text-slate-800">
                {title} · {list.length} 筆
              </h2>
              {list.map((r, j) => {
                const Icon = icons[r.kind];
                return (
                  <Link
                    href={r.href}
                    key={j}
                    className="flex flex-wrap items-center gap-3 border-t border-slate-100 p-4 hover:bg-teal-50"
                  >
                    <span
                      className={
                        "flex items-center gap-1 rounded-lg p-2 text-sm " +
                        colors[r.kind]
                      }
                    >
                      <Icon size={16} />
                      {r.kind}
                    </span>
                    <span className="min-w-32 flex-1 break-words font-bold">
                      {r.name}
                      <small className="mt-1 block text-sm font-normal">
                        {r.date || "截止日待補"}
                      </small>
                    </span>
                    <span className="ml-auto text-right">
                      {r.amount !== undefined && (
                        <strong className="block">
                          ${r.amount.toLocaleString("en-US")}
                        </strong>
                      )}
                      {r.partial && (
                        <span className="block text-sm text-slate-600">
                          {r.minimumMet ? "已繳款，剩餘未繳" : "部分付款，剩餘應繳"}
                        </span>
                      )}
                      {r.needsDetails && (
                        <span className="block text-sm font-bold text-orange-800">
                          待補資料
                        </span>
                      )}
                      {r.days !== null && (
                        <span
                          className={
                            r.days <= 0 && !(r.minimumMet && r.days < 0) ? "text-rose-700" : "text-teal-800"
                          }
                        >
                          {r.days === 0
                            ? "今天到期"
                            : r.days > 0
                              ? "剩 " + r.days + " 天"
                              : r.kind === "回饋"
                                ? "已到期"
                                : "已過截止日 " + -r.days + " 天"}
                        </span>
                      )}
                    </span>
                  </Link>
                );
              })}
            </section>
          ) : null;
        })}
      </div>
    </main>
  );
}
