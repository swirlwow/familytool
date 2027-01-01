"use client";
import { useState, useEffect, useRef, type FormEvent } from "react";
import {
  Library,
  House,
  BriefcaseBusiness,
  Sparkles,
  Globe,
  Search,
  StickyNote,
  Plus,
  Star,
  Pin,
  Clock3,
  LayoutGrid,
  List,
  Paperclip,
  Copy,
  Pencil,
  X,
  Trash2,
} from "lucide-react";
import { supabase } from "@/lib/supabaseClient";
import { useModalGuard } from "@/hooks/useModalGuard";
import {
  blank,
  changed,
  folders,
  fromNote,
  filterRows,
  website,
  type Entry,
  type Note,
} from "./model";
import "./library.css";
const icons = [House, BriefcaseBusiness, Sparkles, Globe];
const fields =
  "id,folder,title,body,category,tags,url,source_note,updated_at,fav,pin,filename,cover,revision";
const workspace = process.env.NEXT_PUBLIC_WORKSPACE_ID;
const table = () => supabase.from("library_entries");
async function loadNotes(id?: string) {
  if (!workspace) throw Error();
  const all: Note[] = [];
  for (;;) {
    let query = supabase
      .from("stickies")
      .select("id,title,content,owner")
      .eq("workspace_id", workspace)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .order("id");
    if (id) query = query.eq("id", id);
    const { data, error } = await query.range(all.length, all.length + 199);
    if (error) throw error;
    all.push(...data);
    if (data.length < 200) return all;
  }
}
function fileData(file: File) {
  return new Promise<string>((ok, no) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result));
    reader.onerror = no;
    reader.readAsDataURL(file);
  });
}
async function thumbnail(file: File) {
  const image = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  const scale = Math.min(1, 640 / image.width, 420 / image.height);
  canvas.width = Math.max(1, image.width * scale);
  canvas.height = Math.max(1, image.height * scale);
  canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
  image.close();
  const result = canvas.toDataURL("image/webp", 0.72);
  return result.startsWith("data:image/webp;") && result.length < 160000
    ? result
    : null;
}
function Site({ r }: { r: Entry }) {
  const url = website(r.url || "");
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer">
      <Globe />
      開啟網站
    </a>
  ) : null;
}
export default function Page() {
  const [rows, setRows] = useState<Entry[]>([]),
    [owner, setOwner] = useState(""),
    [notes, setNotes] = useState<Note[]>([]);
  const [group, setGroup] = useState(-1),
    [mode, setMode] = useState(0),
    [q, setQ] = useState(""),
    [cat, setCat] = useState(""),
    [list, setList] = useState(false);
  const [screen, setScreen] = useState(""),
    [draft, setDraft] = useState<Entry>(blank),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [message, setMessage] = useState("");
  const [lookup, setLookup] = useState(""),
    [attachment, setAttachment] = useState<string | null | undefined>();
  const dialog = useRef<HTMLDialogElement>(null),
    serial = useRef(0),
    auto = useRef({ title: "", body: "" }),
    opened = useRef<Entry>(blank);
  function open(view: string, r = blank) {
    serial.current++;
    auto.current = { title: "", body: "" };
    setError("");
    setLookup("");
    setAttachment(undefined);
    opened.current = r;
    setDraft(r);
    setScreen(view);
  }
  function close() {
    requestClose();
  }
  const requestClose = useModalGuard({
    open: !!screen,
    isDirty: () =>
      screen === "edit" &&
      (attachment !== undefined || changed(draft, opened.current)),
    onClose: () => open(""),
    busy,
  });
  useEffect(() => {
    if (screen) {
      dialog.current?.showModal();
      dialog.current?.scrollTo(0, 0);
    } else dialog.current?.close();
  }, [screen]);
  useEffect(() => {
    if (!message) return;
    const id = setTimeout(() => setMessage(""), 3000);
    return () => clearTimeout(id);
  }, [message]);
  useEffect(() => {
    let alive = true;
    async function start() {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (!user) throw Error();
      const items: Entry[] = [];
      for (;;) {
        const { data, error } = await table()
          .select(fields)
          .eq("owner", user.id)
          .order("id")
          .range(items.length, items.length + 49);
        if (error) throw error;
        items.push(...data);
        if (data.length < 50) break;
      }
      if (!alive) return;
      setRows(items);
      setOwner(user.id);
      const id = new URLSearchParams(location.search).get("note");
      if (id) {
        const existing = items.find((x) => x.source_note === id);
        const note = existing ? null : (await loadNotes(id))[0];
        if (!alive) return;
        if (existing) open("detail", existing);
        else if (note) open("edit", fromNote(note));
        else setError("找不到這張便條紙。");
        history.replaceState(history.state, "", location.pathname);
      }
    }
    start().catch(() => {
      if (alive) setError("讀取失敗，請確認登入狀態並重新整理。");
    });
    return () => {
      alive = false;
    };
  }, []);
  function reset(folder = -1) {
    setGroup(folder);
    setMode(0);
    setCat("");
    setQ("");
  }
  async function run(action: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch (e) {
      setError(
        (e as { code?: string })?.code === "23505"
          ? "這個網址或便條已經收藏。"
          : "操作失敗，請確認網路或重新整理後再試。",
      );
    } finally {
      setBusy(false);
    }
  }
  async function write(
    r: Entry,
    changes: Partial<Entry> & { attachment?: string | null },
    remove = false,
  ) {
    const payload = {
      ...changes,
      revision: r.revision + 1,
      updated_at: new Date().toISOString(),
    };
    const request = r.id
      ? (remove ? table().delete() : table().update(payload))
          .eq("owner", owner)
          .eq("id", r.id)
          .eq("revision", r.revision)
      : table().insert({ ...payload, owner });
    const { data, error } = await request.select(fields).single();
    if (error) throw error;
    setRows((prev) => [
      ...(remove ? [] : [data]),
      ...prev.filter((x) => x.id !== data.id),
    ]);
  }
  async function fetchCover(raw: string, force = false) {
    const url = website(raw);
    if (!url || (!force && url === draft.url && draft.cover)) return;
    const seq = ++serial.current;
    setLookup("正在讀取網站封面…");
    const old = auto.current;
    try {
      const res = await fetch("/api/library/cover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) throw Error();
      const meta = await res.json();
      if (seq !== serial.current) return;
      const title = meta.title || new URL(url).hostname,
        body = meta.description || "";
      auto.current = { title, body };
      setDraft((d) => ({
        ...d,
        title: !d.title || d.title === old.title ? title : d.title,
        body: !d.body || d.body === old.body ? body : d.body,
        cover: d.filename ? d.cover : meta.cover || d.cover,
      }));
      setLookup(
        meta.cover
          ? "已擷取分享圖片，手動上傳的圖片優先。"
          : "網站未提供可用圖片，可自行上傳或直接儲存。",
      );
    } catch {
      if (seq === serial.current) {
        setLookup("無法擷取，可直接儲存。");
        setDraft((d) => ({ ...d, title: d.title || new URL(url).hostname }));
      }
    }
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    const url = website(draft.url || "");
    if (!draft.url?.trim() && draft.folder!==3 && rows.find(r=>r.id===draft.id)?.url && !confirm("確定移除原有網址及網站封面？")) return;
    if ((draft.folder === 3 || draft.url?.trim()) && !url) return setError("請填寫有效的網站網址。");
    if (!draft.title.trim() || (draft.folder === 2 && !draft.body.trim()))
      return setError("請確認標題及提示詞內容。");
    await run(async () => {
      const {
        title,
        category,
        body,
        tags,
        folder,
        source_note,
        filename,
        cover,
      } = draft;
      await write(draft, {
        title: title.trim(),
        category: category.trim() || "未分類",
        body,
        tags,
        folder,
        url,
        source_note,
        filename,
        cover,
        ...(attachment !== undefined ? { attachment } : {}),
      });
      open("");
      reset(folder);
      setMode(3);
      setMessage("已儲存到" + folders[folder]);
    });
  }
  async function copy(r: Entry) {
    try {
      await navigator.clipboard.writeText(r.body);
      setMessage("已複製提示詞");
      if (screen) open("");
    } catch {
      prompt("請手動複製", r.body);
    }
  }
  const visible = filterRows(rows, group, cat, q, mode);
  const categories = (i: number) =>
    Array.from(
      new Set(
        rows.filter((x) => i < 0 || x.folder === i).map((x) => x.category),
      ),
    ).map((x) => <option key={x}>{x}</option>);
  const link = (r: Entry) =>
    <> {r.folder === 2 && (
      <button onClick={() => copy(r)}>
        <Copy />
        複製提示詞
      </button>
     )} <Site r={r} /></>;
  const alertBox = error ? (
    <p role="alert" className="notice">
      {error}
    </p>
  ) : null;
  return (
    <div className="ft-lib">
      <main>
        <section>
          <header>
            <div>
              <h1>
                <Library />
                我的資料庫
              </h1>
              <p>家庭、工作與靈感收藏，隨時翻找。</p>
            </div>
          </header>
          <div className="libtabs">
            {folders.map((name, i) => {
              const Icon = icons[i];
              return (
                <button
                  key={name}
                  className={"t" + i + (group === i ? " active" : "")}
                  onClick={() => reset(i)}
                >
                  <Icon />
                  {name}
                  <small>{rows.filter((r) => r.folder === i).length}</small>
                </button>
              );
            })}
          </div>
          <div className="tools">
            <div className="search">
              <Search />
              <input
                type="search"
                aria-label="搜尋資料"
                placeholder="搜尋標題、內文、網址或標籤"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </div>
            <select
              aria-label="篩選分類"
              value={cat}
              onChange={(e) => setCat(e.target.value)}
            >
              <option value="">全部分類</option>
              {categories(group)}
            </select>
            <button
              disabled={!owner || busy}
              onClick={() =>
                run(async () => {
                  setNotes(await loadNotes());
                  open("notes");
                })
              }
            >
              <StickyNote />
              便條轉存
            </button>
            <button
              disabled={!owner || busy}
              className="primary"
              onClick={() =>
                open("edit", { ...blank, folder: Math.max(group, 0) })
              }
            >
              <Plus />
              新增資料
            </button>
          </div>
          <nav>
            {["全部", "最愛", "置頂", "最近編輯"].map((name, i) => {
              const Icon = [null, Star, Pin, Clock3][i];
              return (
                <button
                  key={i}
                  className={mode === i ? "active" : ""}
                  onClick={() => (i ? setMode(i) : reset())}
                >
                  {Icon && <Icon />}
                  {name}
                </button>
              );
            })}
            <span className="sp" />
            <span className="muted">共 {visible.length} 筆</span>
            <button
              aria-label="卡片檢視"
              className={!list ? "pick" : ""}
              onClick={() => setList(false)}
            >
              <LayoutGrid />
            </button>
            <button
              aria-label="清單檢視"
              className={list ? "pick" : ""}
              onClick={() => setList(true)}
            >
              <List />
            </button>
          </nav>
          {!screen && alertBox}
          <div className={"libgrid" + (list ? " liblist" : "")}>
            {visible.map((r) => {
              const Icon = icons[r.folder];
              return (
                <article
                  key={r.id}
                  className={"t" + r.folder}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.target === e.currentTarget && e.key === "Enter")
                      open("detail", r);
                  }}
                  onClick={(e) => {
                    if (!(e.target as Element).closest("button,a"))
                      open("detail", r);
                  }}
                >
                  <div className="librow libtop">
                    <Icon />
                    <span>{r.category}</span>
                    <span className="sp" />
                    {(["pin", "fav"] as const).map((k) => (
                      <button
                        key={k}
                        disabled={busy}
                        aria-pressed={r[k]}
                        aria-label={k === "pin" ? "置頂" : "最愛"}
                        className={
                          "plain " +
                          (r[k] ? (k === "pin" ? "pinned" : "gold") : "")
                        }
                        onClick={() => run(() => write(r, { [k]: !r[k] }))}
                      >
                        {k === "pin" ? <Pin /> : <Star />}
                      </button>
                    ))}
                  </div>
                  {r.cover ? (
                    <img
                      className="cover"
                      alt=""
                      loading="lazy"
                      src={r.cover}
                    />
                  ) : r.folder === 3 ? (
                    <div
                      className="logo"
                      style={{ backgroundColor: "#2ba48c" }}
                    >
                      {r.title.slice(0, 18)}
                    </div>
                  ) : null}
                  <div className="libbody">
                    <h3>
                      {r.title} {r.filename && <Paperclip />}
                    </h3>
                    <p className="excerpt">{r.body || r.url}</p>
                    <div className="librow tags">
                      {r.tags
                        .split(/[ ,，、]+/)
                        .filter(Boolean)
                        .map((t, i) => (
                          <button key={i} onClick={() => setQ(t)}>
                            #{t}
                          </button>
                        ))}
                    </div>
                  </div>
                  <footer>
                    <small>
                      {new Date(r.updated_at).toLocaleDateString("zh-TW")}
                    </small>
                    <span className="sp" />
                    {link(r)}
                    <button aria-label="編輯" onClick={() => open("edit", r)}>
                      <Pencil />
                    </button>
                  </footer>
                </article>
              );
            })}
            {!visible.length && !error && (
              <div className="empty">
                {!owner
                  ? "讀取中…"
                  : !rows.length
                    ? "還沒有資料，試試新增資料或轉存便條紙。"
                    : "沒有相符的資料。"}
              </div>
            )}
          </div>
          {message && (
            <div id="toast" role="status">
              {message}
            </div>
          )}

          <dialog
            ref={dialog}
            onCancel={(e) => {
              e.preventDefault();
              close();
            }}
            onClose={() => {
              // Browsers may force a repeated Esc through; reopen so the draft is not lost.
              if (!screen || dialog.current?.open) return;
              dialog.current?.showModal();
            }}
          >
            <div className="librow">
              <h2>
                {screen === "notes"
                  ? "便條紙轉存"
                  : screen === "detail"
                    ? draft.title
                    : draft.id
                      ? "編輯資料"
                      : "新增資料"}
              </h2>
              <span className="sp" />
              <button
                className="plain"
                disabled={busy}
                aria-label="關閉"
                onClick={close}
              >
                <X />
              </button>
            </div>
            {screen && alertBox}
            {screen === "notes" && (
              <>
                <small>複製標題、文字及歸屬。原便條與附件會留在便條紙。</small>
                {!notes.length && <p>目前沒有便條紙。</p>}
                {notes.map((n) => {
                  const found = rows.find((x) => x.source_note === n.id);
                  return (
                    <div key={n.id} className="note">
                      <strong>{n.title}</strong>
                      <p className="excerpt">{n.content}</p>
                      <button
                        onClick={() =>
                          found
                            ? open("detail", found)
                            : open("edit", fromNote(n))
                        }
                      >
                        {found ? "查看已轉存資料" : "轉存"}
                      </button>
                    </div>
                  );
                })}
              </>
            )}
            {screen === "detail" && (
              <>
                <small>
                  {folders[draft.folder]} · {draft.category} · {draft.tags}
                </small>
                {draft.cover && (
                  <img className="fileview" alt="" src={draft.cover} />
                )}
                <p>{draft.body}</p>
                <p>{draft.url}</p>
                {draft.filename && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const { data, error } = await table()
                          .select("attachment")
                          .eq("id", draft.id)
                          .eq("revision", draft.revision)
                          .single();
                        if (error || !data.attachment) throw Error();
                        const a = document.createElement("a");
                        a.href = data.attachment;
                        a.download = draft.filename!;
                        a.click();
                      })
                    }
                  >
                    <Paperclip />
                    下載 {draft.filename}
                  </button>
                )}
                <div className="librow">
                  {link(draft)}
                  <span className="sp" />
                  <button
                    className="primary"
                    onClick={() => open("edit", draft)}
                  >
                    <Pencil />
                    編輯
                  </button>
                </div>
              </>
            )}
            {screen === "edit" && (
              <form onSubmit={save}>
                {draft.source_note && !draft.id && (
                  <small>儲存後原便條仍會保留，附件不會一併轉存。</small>
                )}
                <label>
                  資料夾
                  <select
                    disabled={busy}
                    value={draft.folder}
                    onChange={(e) => {
                      serial.current++;
                      setLookup("");
                      setDraft({ ...draft, folder: Number(e.target.value) });
                    }}
                  >
                    {folders.map((x, i) => (
                      <option key={i} value={i}>
                        {x}
                      </option>
                    ))}
                  </select>
                </label>
                {(draft.folder === 3 || draft.url != null) && (
                  <>
                    <label>
                      網站網址
                      <input
                        required={draft.folder===3}
                        placeholder="https://"
                        value={draft.url || ""}
                        onChange={(e) => {
                          serial.current++;
                          setLookup("");
                          setDraft({
                            ...draft,
                            url: e.target.value,
                            cover: draft.filename ? draft.cover : null,
                          });
                        }}
                        onBlur={(e) => fetchCover(e.target.value)}
                      />
                    </label>
                    <small>
                      離開網址欄後會讀取公開網站的分享圖片，請勿貼入私人連結。
                    </small>
                    <button
                      type="button"
                      disabled={
                        busy ||
                        !website(draft.url || "") ||
                        lookup.startsWith("正在")
                      }
                      onClick={() => fetchCover(draft.url || "", true)}
                    >
                      重新擷取封面
                    </button>
                    <small role="status">{lookup}</small>
                  </>
                )}
                {draft.cover && (
                  <img className="fileview" src={draft.cover} alt="封面預覽" />
                )}
                <label>
                  標題
                  <input
                    required
                    maxLength={500}
                    value={draft.title}
                    onChange={(e) =>
                      setDraft({ ...draft, title: e.target.value })
                    }
                  />
                </label>
                <label>
                  分類（可直接輸入新分類）
                  <input
                    list="library-cats"
                    placeholder="未分類"
                    value={draft.category}
                    onChange={(e) =>
                      setDraft({ ...draft, category: e.target.value })
                    }
                  />
                </label>
                <datalist id="library-cats">
                  {categories(draft.folder)}
                </datalist>
                <label>
                  {
                    [
                      "記事內容",
                      "筆記內容",
                      "提示詞內容",
                      "功能介紹與收藏原因",
                    ][draft.folder]
                  }
                  <textarea
                    required={draft.folder === 2}
                    value={draft.body}
                    onChange={(e) =>
                      setDraft({ ...draft, body: e.target.value })
                    }
                  />
                </label>
                <label>
                  標籤
                  <input
                    placeholder="用空格或逗號分隔"
                    value={draft.tags}
                    onChange={(e) =>
                      setDraft({ ...draft, tags: e.target.value })
                    }
                  />
                </label>
                <label>
                  圖片或 PDF（單檔 1 MB 內）
                  <input
                    type="file"
                    disabled={busy}
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      e.target.value = "";
                      if (!f) return;
                      if (
                        ![
                          "image/jpeg",
                          "image/png",
                          "image/webp",
                          "application/pdf",
                        ].includes(f.type) ||
                        f.size > 1048576
                      )
                        return setError(
                          "請選擇 1 MB 以內的 PNG、JPEG、WebP 或 PDF。",
                        );
                      run(async () => {
                        const data = await fileData(f);
                        const cover = f.type.startsWith("image/")
                          ? await thumbnail(f)
                          : null;
                        setDraft((d) => ({
                          ...d,
                          filename: f.name,
                          cover: cover || (d.folder === 3 ? d.cover : null),
                        }));
                        setAttachment(data);
                      });
                    }}
                  />
                </label>
                {draft.filename && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      setAttachment(null);
                      setDraft({ ...draft, filename: null, cover: null });
                    }}
                  >
                    移除 {draft.filename}
                  </button>
                )}
                <div className="librow">
                  {draft.id && (
                    <button
                      type="button"
                      className="danger"
                      disabled={busy}
                      onClick={() => {
                        if (confirm("確定刪除此筆資料與附件？"))
                          run(async () => {
                            await write(draft, {}, true);
                            open("");
                            setMessage("已刪除");
                          });
                      }}
                    >
                      <Trash2 />
                      刪除
                    </button>
                  )}
                  <span className="sp" />
                  <button
                    type="button"
                    disabled={busy}
                    onClick={close}
                  >
                    取消
                  </button>
                  <button
                    className="primary"
                    disabled={busy || lookup.startsWith("正在")}
                  >
                    儲存
                  </button>
                </div>
              </form>
            )}
          </dialog>
        </section>
      </main>
    </div>
  );
}
