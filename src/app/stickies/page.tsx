// src/app/stickies/page.tsx
"use client";
import "./sticky-list-ui.css";

import { useEffect, useMemo, useRef, useState } from "react";
import { DndContext, MouseSensor, TouchSensor, KeyboardSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { SortableContext, arrayMove, rectSortingStrategy, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { SortableSticky } from "./SortableSticky";
import { applyStickyOrder, mergeStickyOrder, parseStickyOrder, stickyOrderKey } from "@/lib/sticky-order";
import { Library, StickyNote, Plus, Search, Trash2, Pencil, Save, X, Filter } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { ConfirmActionDialog } from "@/components/ui/confirm-action-dialog";
import "./stickies-pilot.css";

const WORKSPACE_ID = process.env.NEXT_PUBLIC_WORKSPACE_ID || "";

type StickyRow = {
  id: string;
  owner: string;
  title: string;
  content: string;
  updated_at: string;
};

const OWNERS = ["全部", "家庭", "雅惠", "昱元", "子逸", "英茵"] as const;

const OWNER_STYLE: Record<string, { chip: string; dot: string; ring: string }> = {
  家庭: { chip: "bg-slate-100 text-slate-700", dot: "bg-slate-400", ring: "ring-slate-200" },
  雅惠: { chip: "bg-rose-100 text-rose-700", dot: "bg-rose-500", ring: "ring-rose-200" },
  昱元: { chip: "bg-blue-100 text-blue-700", dot: "bg-blue-500", ring: "ring-blue-200" },
  子逸: { chip: "bg-emerald-100 text-emerald-700", dot: "bg-emerald-500", ring: "ring-emerald-200" },
  英茵: { chip: "bg-amber-100 text-amber-800", dot: "bg-amber-500", ring: "ring-amber-200" },
  全部: { chip: "bg-yellow-100 text-yellow-700", dot: "bg-yellow-500", ring: "ring-yellow-200" },
};

function fmtDate(s: string) {
  if (!s) return "";
  return String(s).slice(0, 10);
}

export default function StickiesPage() {
  const { toast } = useToast();

  const [q, setQ] = useState("");
  const [owner, setOwner] = useState<(typeof OWNERS)[number]>("全部");
  const [list, setList] = useState<StickyRow[]>([]);
  const [loading, setLoading] = useState(false);
  const order = useRef<string[]>([]);
  const papers = useRef(new Map<string, number>());
  const request = useRef(0);
  const sensors = useSensors(
    useSensor(MouseSensor, {activationConstraint: {distance: 6}}),
    useSensor(TouchSensor, {activationConstraint: {delay: 180, tolerance: 8}}),
    useSensor(KeyboardSensor, {coordinateGetter: sortableKeyboardCoordinates}),
  );

  // 同頁編輯狀態
  const [editingId, setEditingId] = useState<string>("");
  const [draftOwner, setDraftOwner] = useState<string>("家庭");
  const [draftTitle, setDraftTitle] = useState<string>("");
  const [draftContent, setDraftContent] = useState<string>("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<StickyRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function load() {
    if (!WORKSPACE_ID) return;

    const requestId = ++request.current;
    setLoading(true);
    try {
      const usp = new URLSearchParams();
      usp.set("workspace_id", WORKSPACE_ID);
      if (q.trim()) usp.set("q", q.trim());
      if (owner !== "全部") usp.set("owner", owner);
      usp.set("limit", "200");

      const res = await fetch(`/api/stickies?${usp.toString()}`, { cache: "no-store" });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "讀取失敗");

      const rows: StickyRow[] = Array.isArray(j.data) ? j.data : [];
      if (requestId !== request.current) return;
      try { order.current = parseStickyOrder(localStorage.getItem(stickyOrderKey(WORKSPACE_ID))); } catch { /* Keep session order if storage is blocked. */ }
      const valid = rows.filter((x) => String(x?.id || "").trim());
      valid.forEach((row, index) => { if (!papers.current.has(row.id)) papers.current.set(row.id, index % 6); });
      setList(applyStickyOrder(valid, order.current));
    } catch {
      if (requestId !== request.current) return;
      toast({ variant: "destructive", title: "便條紙暫時無法讀取", description: "請稍後重新整理。" });
      setList([]);
    } finally {
      if (requestId === request.current) setLoading(false);
    }
  }

  async function createNew() {
    try {
      if (!WORKSPACE_ID) throw new Error("未設定 WORKSPACE_ID（請檢查 .env.local）");

      const res = await fetch("/api/stickies", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace_id: WORKSPACE_ID,
          owner: owner === "全部" ? "家庭" : owner,
          title: owner === "全部" ? "新便條" : `${owner} 便條`,
          content: "",
        }),
      });

      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "新增失敗");

      const id = String(j?.data?.id || "").trim();
      if (!id) throw new Error("新增成功但缺少 id");

      await load();

      setTimeout(() => {
        const row =
          list.find((x) => x.id === id) || {
            id,
            owner: owner === "全部" ? "家庭" : owner,
            title: "新便條",
            content: "",
            updated_at: new Date().toISOString(),
          };
        beginEdit(row);
      }, 100);
    } catch {
      toast({ variant: "destructive", title: "新增便條紙失敗", description: "請稍後再試。" });
    }
  }

  function beginEdit(row: StickyRow) {
    const id = String(row?.id || "").trim();
    if (!id) return;
    setEditingId(id);
    setDraftOwner(String(row.owner || "家庭"));
    setDraftTitle(String(row.title || ""));
    setDraftContent(String(row.content || ""));
  }

  function cancelEdit() {
    setEditingId("");
    setDraftOwner("家庭");
    setDraftTitle("");
    setDraftContent("");
  }

  async function saveEdit(row: StickyRow) {
    const id = String(row?.id || "").trim();
    if (!WORKSPACE_ID || !id) {
      toast({ variant: "destructive", title: "儲存失敗", description: "缺少ID（row.id）" });
      return;
    }
    const title = String(draftTitle || "").trim();
    if (!title) {
      toast({ variant: "destructive", title: "儲存失敗", description: "標題不可空白" });
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/stickies/${encodeURIComponent(id)}?workspace_id=${WORKSPACE_ID}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspace_id: WORKSPACE_ID,
          owner: String(draftOwner || "家庭").trim() || "家庭",
          title,
          content: String(draftContent || ""),
        }),
      });

      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "儲存失敗");

      setList((prev) =>
        prev.map((x) =>
          x.id === id ? { ...x, owner: draftOwner, title, content: draftContent, updated_at: new Date().toISOString() } : x
        )
      );

      toast({ title: "已儲存" });
      cancelEdit();
    } catch {
      toast({ variant: "destructive", title: "儲存失敗", description: "請稍後再試。" });
    } finally {
      setSaving(false);
    }
  }

  async function deleteRow(row: StickyRow) {
    const id = String(row?.id || "").trim();
    if (!WORKSPACE_ID || !id) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/stickies/${encodeURIComponent(id)}?workspace_id=${WORKSPACE_ID}`, {
        method: "DELETE",
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error || "刪除失敗");

      toast({ title: "已刪除" });
      setList((prev) => prev.filter((x) => x.id !== id));
      if (editingId === id) cancelEdit();
    } catch {
      toast({ variant: "destructive", title: "刪除失敗", description: "請稍後再試。" });
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [owner]);

  const countText = useMemo(() => `共 ${list.length} 張`, [list]);

  function finishDrag({active, over}: DragEndEvent) {
    if (!over || active.id === over.id || editingId || loading || pendingDelete) return;
    const from = list.findIndex(row => row.id === active.id);
    const to = list.findIndex(row => row.id === over.id);
    if (from < 0 || to < 0) return;
    const next = arrayMove(list, from, to);
    order.current = mergeStickyOrder(order.current, list.map(row => row.id), next.map(row => row.id));
    setList(next);
    try { localStorage.setItem(stickyOrderKey(WORKSPACE_ID), JSON.stringify(order.current)); }
    catch { toast({variant: "destructive", title: "排列已調整，但無法記住", description: "瀏覽器儲存空間不可用，重新整理後可能恢復原順序。"}); }
  }

  // 產生固定的隨機旋轉角度
  function getRotation(id: string) {
    const hash = id.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const rotations = ["rotate-1", "-rotate-1", "rotate-2", "-rotate-2", "rotate-0"];
    return rotations[hash % rotations.length];
  }

  return (
    // ✅ 手機版 px-0 滿版，電腦版 md:p-6 lg:p-8
    <main className="app-page stickies-pilot">
      <div className="app-page-inner">
        
        {/* ✅ Header：手機滿版無外框，電腦版圓角外框 */}
        <div className="app-header">
          <div className="flex w-full flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="bg-amber-50 text-amber-700 p-1.5 md:p-2 rounded-lg border border-amber-100">
                <StickyNote className="w-5 h-5" />
              </div>

              <h1 className="text-lg font-black text-slate-800 md:text-xl">便條紙</h1>
            </div>

          </div>

          {!WORKSPACE_ID && (
            <div className="px-4 pb-3">
              <div className="alert alert-warning rounded-2xl py-3 text-sm bg-white border border-slate-200">
                未設定 WORKSPACE_ID（請檢查 .env.local）
              </div>
            </div>
          )}
        </div>

        {/* Controls：手機版滿版無外框 */}
        <section className="app-panel">
          <div className="p-4 md:p-5">
            <div className="sticky-list-toolbar flex flex-col gap-4">
              <div className="hidden justify-end md:flex">
                <button type="button" className="btn bg-amber-500 px-4 font-bold" onClick={createNew}>
                  <Plus className="h-4 w-4" aria-hidden="true" /> 新增便條
                </button>
              </div>
              {/* Search Bar */}
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 z-10 -translate-y-1/2 pointer-events-none" />
                  <input
                    className="input input-sm md:input-md input-bordered w-full pl-10 rounded-xl focus:border-amber-400 bg-slate-50 border-slate-200 focus:bg-white transition-all text-slate-900"
                    placeholder="搜尋標題或內容..."
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && load()}
                  />
                </div>
                <button
                  className="btn btn-outline btn-sm md:btn-md border-slate-200 text-slate-600 hover:text-amber-600 hover:border-amber-200 hover:bg-yellow-50 rounded-xl px-4 md:px-6"
                  onClick={load}
                  disabled={loading}
                >
                  搜尋
                </button>
              </div>

              {/* Owner Filters */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-50">
                <div className="flex items-center gap-2 overflow-x-auto pb-2 sm:pb-0 scrollbar-hide">
                  <div className="mr-2 flex items-center gap-2 text-xs font-bold text-slate-400">
                    <Filter className="w-3 h-3" /> 篩選
                  </div>
                  {OWNERS.map((o) => {
                    const active = owner === o;
                    const st = OWNER_STYLE[o];
                    return (
                      <button
                        key={o}
                        aria-pressed={active}
                        className={[
                          "flex items-center gap-1.5 md:gap-2 px-2.5 py-1.5 md:px-3 md:py-1.5 rounded-lg text-xs md:text-sm font-bold transition-all whitespace-nowrap border",
                          active
                            ? `${st.chip} ${st.ring} border-transparent shadow-sm`
                            : "bg-white text-slate-500 border-slate-200 hover:bg-slate-50 hover:text-slate-700",
                        ].join(" ")}
                        onClick={() => setOwner(o)}
                      >
                        <span className={`w-1.5 h-1.5 rounded-full ${active ? st.dot : "bg-slate-300"}`} />
                        {o}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] md:text-xs font-medium text-slate-400 text-right shrink-0">
                  {loading ? <span className="loading loading-spinner loading-xs text-amber-500"></span> : countText}
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Stickies Wall */}
        {!loading && list.length === 0 && (
          <div className="app-empty">
            目前沒有便條紙
          </div>
        )}

        {!loading && list.length > 0 && (
          // ✅ 手機版 px-3 避免卡片直接貼緊螢幕邊緣
          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={finishDrag}
            accessibility={{screenReaderInstructions: {draggable: "按空白鍵開始移動，使用方向鍵調整位置，再按空白鍵放下；按 Escape 取消。"}}}>
          <SortableContext items={list.map(row => row.id)} strategy={rectSortingStrategy}>
          <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {list.map((s) => {
              const isEditing = editingId === s.id;
              const rotationClass = isEditing ? "rotate-0 md:scale-105 z-20" : getRotation(s.id);

              return (
                <SortableSticky
                  key={s.id}
                  id={s.id} title={s.title} editing={isEditing} paper={papers.current.get(s.id) ?? 0}
                  disabled={!!editingId || !!pendingDelete || saving || deleting || list.length < 2}
                  className={`
                    sticky-card relative min-w-0 [overflow-wrap:anywhere] transition-all duration-300 group flex flex-col min-h-[200px] md:min-h-[220px]
                    ${rotationClass}
                    ${isEditing
                      ? "bg-white border-2 border-amber-400 shadow-xl"
                      : "bg-amber-100 border border-amber-200 shadow-sm shadow-amber-900/5 hover:shadow-md hover:shadow-amber-900/10 hover:-translate-y-1 hover:z-10"
                    }
                    rounded-sm
                  `}
                >
                  {/* Tape Effect */}
                  {!isEditing && (
                    <div className="absolute -top-3 left-1/2 -translate-x-1/2 w-20 md:w-24 h-6 md:h-8 bg-white/40 rotate-1 backdrop-blur-[1px] shadow-sm pointer-events-none z-10"></div>
                  )}

                  <div className="p-4 md:p-5 flex flex-col h-full">
                    {/* Header: Owner & Actions */}
                    <div className="flex items-center justify-between mb-3 relative z-10">
                      {!isEditing ? (
                        <span data-owner={s.owner} className="sticky-owner-badge px-2 py-0.5 rounded-sm text-[10px] font-black tracking-wide border border-black/5 bg-white/50 text-slate-600">
                          {s.owner}
                        </span>
                      ) : (
                        <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide max-w-[200px]">
                          {(["家庭", "雅惠", "昱元", "子逸", "英茵"] as const).map((o) => {
                            const active = draftOwner === o;
                            const st2 = OWNER_STYLE[o];
                            return (
                              <button
                                key={o}
                                onClick={() => setDraftOwner(o)}
                                className={`w-5 h-5 rounded-full border ${active ? "ring-2 ring-offset-1 ring-slate-400" : "opacity-40 hover:opacity-100"
                                  } ${st2.dot.replace("text-", "bg-")}`}
                                title={o}
                              />
                            );
                          })}
                        </div>
                      )}

                      <div className="flex shrink-0 gap-1">
                        {!isEditing ? (
                          <>
                            <a href={`/library?note=${encodeURIComponent(s.id)}`} className="btn btn-ghost btn-xs btn-square rounded-md" title="轉存至我的資料庫" aria-label={`轉存「${s.title}」至我的資料庫`} onClick={e=>e.stopPropagation()}><Library className="w-4 h-4 text-teal-700" /></a>
                            <button className="btn btn-ghost btn-xs btn-square rounded-md hover:bg-black/10" onClick={() => beginEdit(s)} aria-label={`編輯便條紙「${s.title || "未命名"}」`}>
                              <Pencil className="w-3.5 h-3.5 text-slate-600" />
                            </button>
                            <button
                              className="btn btn-ghost btn-xs btn-square rounded-md hover:bg-black/10"
                              onClick={() => setPendingDelete(s)}
                              aria-label={`刪除便條紙「${s.title || "未命名"}」`}
                            >
                              <Trash2 className="w-3.5 h-3.5 text-rose-600" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              className="btn btn-primary btn-xs btn-square rounded-md bg-amber-500 hover:bg-amber-600 border-none text-white shadow-sm"
                              onClick={() => saveEdit(s)}
                              aria-label="儲存便條紙"
                              disabled={saving}
                            >
                              <Save className="w-3.5 h-3.5" />
                            </button>
                            <button className="btn btn-ghost btn-xs btn-square rounded-md text-slate-400 hover:bg-black/5" onClick={cancelEdit} aria-label="取消編輯">
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>

                    {/* Title */}
                    {!isEditing ? (
                      <h3 className={`font-black text-lg md:text-xl text-slate-800 mb-2 leading-tight ${s.content ? "" : "flex-1 flex items-center"}`}>
                        {s.title?.trim() ? s.title : <span className="opacity-40 italic">（未命名）</span>}
                      </h3>
                    ) : (
                      // ✅ 確保文字為深色
                      <input
                        className="input input-sm w-full font-black text-lg md:text-xl text-slate-900 bg-transparent border-b border-amber-300 rounded-none px-0 focus:outline-none focus:border-amber-500 mb-2 placeholder:text-slate-400"
                        value={draftTitle}
                        onChange={(e) => setDraftTitle(e.target.value)}
                        placeholder="標題"
                        autoFocus
                      />
                    )}

                    {/* Content */}
                    <div className="flex-1 min-h-[80px]">
                      {!isEditing ? (
                        <div className="text-sm text-slate-700 whitespace-pre-line leading-relaxed font-medium font-mono opacity-80">
                          {String(s.content || "").trim() ? s.content : (
                            <span className="text-slate-400 italic text-xs">（點擊編輯撰寫內容…）</span>
                          )}
                        </div>
                      ) : (
                        // ✅ 確保文字為深色
                        <textarea
                          className="textarea textarea-ghost w-full p-0 text-sm leading-relaxed text-slate-900 focus:bg-transparent focus:outline-none resize-none h-full min-h-[120px] placeholder:text-slate-400"
                          value={draftContent}
                          onChange={(e) => setDraftContent(e.target.value)}
                          placeholder="輸入內容..."
                        />
                      )}
                    </div>

                    {/* Footer Date */}
                    {!isEditing && (
                      <div className="mt-4 pt-2 border-t border-black/5 text-[10px] font-bold text-slate-400/80 text-right">
                        {fmtDate(s.updated_at)}
                      </div>
                    )}
                  </div>
                </SortableSticky>
              );
            })}
          </div>
          </SortableContext>
          </DndContext>
        )}
      </div>

      {/* ✅ Mobile FAB：新增便條 */}
      <button
        type="button"
        className="md:hidden fixed right-5 bottom-[calc(16px+env(safe-area-inset-bottom)+72px)] z-40 h-14 w-14 rounded-full bg-amber-500 hover:bg-amber-600 text-white shadow-xl shadow-amber-500/40 grid place-items-center transition-transform active:scale-95"
        onClick={createNew}
        aria-label="新增便條"
      >
        <Plus className="w-6 h-6" />
      </button>

      <ConfirmActionDialog
        open={pendingDelete !== null}
        title="刪除便條紙？"
        description={pendingDelete ? `「${pendingDelete.title || "未命名"}」刪除後無法復原。` : undefined}
        confirmLabel="確認刪除"
        busy={deleting}
        destructive
        onConfirm={async () => {
          if (pendingDelete) await deleteRow(pendingDelete);
        }}
        onOpenChange={(open) => {
          if (!open) setPendingDelete(null);
        }}
      />

    </main>
  );
}
