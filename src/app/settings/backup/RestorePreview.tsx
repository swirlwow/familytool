"use client";
import { useState } from "react";
import { FileSearch } from "lucide-react";
import { WORKSPACE_ID } from "@/lib/appConfig";
import { readBackup, previewRows } from "@/lib/restore-preview";
import { fetchBackupFile } from "@/lib/client/backup-download";
export default function RestorePreview() {
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [preview, setPreview] = useState<{
      date: string;
      version: number;
      rows: ReturnType<typeof previewRows>;
    }>();
  async function select(file: File) {
    setBusy(true);
    setError("");
    setPreview(undefined);
    try {
      const scope = WORKSPACE_ID || "";
      const saved = await readBackup(file, scope);
      const current = await readBackup(
        await fetchBackupFile(
          "/api/export?workspace_id=" + encodeURIComponent(scope),
        ),
        scope,
      );
      setPreview({
        date: new Date(saved.exported_at).toLocaleString("zh-TW", {
          timeZone: "Asia/Taipei",
        }),
        version: saved.version,
        rows: previewRows(saved, current),
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "無法比對備份");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="mt-4 rounded-xl border border-teal-200 bg-white p-5">
      <h2 className="flex items-center gap-2 text-lg font-bold text-teal-900">
        <FileSearch size={22} />
        還原前預覽
      </h2>
      <p className="my-3 text-sm leading-6">
        選擇完整備份檔，在這台裝置上核對工作區、筆數與校驗碼，再比對目前資料。檔案不會上傳，也不會寫入或刪除資料。
      </p>
      <input
        disabled={busy}
        aria-label="選擇備份檔"
        className="file-input w-full max-w-md"
        type="file"
        accept=".json,application/json"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void select(f);
        }}
      />
      {busy && <p role="status">比對中…</p>}
      {error && (
        <p role="alert" className="mt-2 text-rose-800">
          {error}
        </p>
      )}
      {preview && (
        <div className="mt-4">
          <p role="status" className="rounded-lg bg-teal-50 p-3 text-teal-900">
            驗證通過 · {preview.date} · v{preview.version}
          </p>
          <p className="my-3 text-sm">
            「僅現有」是備份中找不到的資料，直接覆蓋可能遺失。舊版未收錄的項目不列入差異。
          </p>
          <div className="max-h-96 overflow-auto">
            <table className="w-full min-w-[340px] text-right text-sm">
              <thead className="sticky top-0 bg-slate-100">
                <tr>
                  {["資料", "備份", "僅備份", "不同", "僅現有"].map((x) => (
                    <th className="p-2" key={x}>
                      {x}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.table} className="border-b border-slate-100">
                    <th className="py-2 text-left">{r.title}</th>
                    {r.count === null ? (
                      <td colSpan={4}>未收錄</td>
                    ) : (
                      <>
                        <td>{r.count}</td>
                        <td>{r.added}</td>
                        <td>{r.changed}</td>
                        <td
                          className={
                            r.onlyLive ? "font-bold text-rose-700" : ""
                          }
                        >
                          {r.onlyLive}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button
            className="btn btn-sm mt-3"
            onClick={() => setPreview(undefined)}
          >
            清除預覽
          </button>
        </div>
      )}
    </section>
  );
}
