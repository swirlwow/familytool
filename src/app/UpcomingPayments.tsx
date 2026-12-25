"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BellRing, ChevronRight } from "lucide-react";
import { LoadErrorNotice } from "@/components/ui/load-error-notice";
import { loadReminders } from "./reminders/load";
import { dueText, taipeiDay, upcomingPayments, type Reminder } from "./reminders/model";

const LIMIT = 3;

export default function UpcomingPayments() {
  const [rows, setRows] = useState<Reminder[]>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    loadReminders(taipeiDay())
      .then((result) => {
        if (!active) return;
        setRows(upcomingPayments(result.rows));
        setFailed(false);
      })
      .catch(() => { if (active) setFailed(true); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [attempt]);

  return (
    <section className="home-upcoming" aria-labelledby="home-upcoming">
      <header>
        <BellRing aria-hidden="true" />
        <h2 id="home-upcoming">最近要繳</h2>
        <Link href="/reminders">
          {rows && !failed && rows.length > LIMIT ? `查看全部 ${rows.length} 筆` : "到期提醒"}
          <ChevronRight aria-hidden="true" />
        </Link>
      </header>
      {failed ? (
        <div className="home-upcoming-message">
          <LoadErrorNotice title="繳款提醒讀取失敗" description="目前無法確認有沒有要繳的項目。" busy={busy} onRetry={() => { setBusy(true); setAttempt((n) => n + 1); }} />
        </div>
      ) : !rows ? (
        <p role="status" className="home-upcoming-message">讀取中…</p>
      ) : !rows.length ? (
        <p className="home-upcoming-message">未來 30 天沒有要繳的項目。</p>
      ) : (
        <ul>
          {rows.slice(0, LIMIT).map((r, i) => (
            <li key={i}>
              <Link href={r.href}>
                <span className="home-upcoming-name">
                  {r.name}
                  <small>{r.date || "截止日待補"}</small>
                </span>
                <span className="home-upcoming-due">
                  {r.amount !== undefined && <strong>${r.amount.toLocaleString("en-US")}</strong>}
                  <small className={r.days !== null && r.days <= 0 && !r.minimumMet ? "is-late" : undefined}>
                    {r.days === null ? "待補資料" : dueText(r)}
                  </small>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
