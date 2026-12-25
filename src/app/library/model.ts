export type Entry = {
  id: string;
  folder: number;
  title: string;
  category: string;
  body: string;
  tags: string;
  url: string | null;
  source_note: string | null;
  fav: boolean;
  pin: boolean;
  filename: string | null;
  cover: string | null;
  updated_at: string;
  revision: number;
};
export type Note = {
  id: string;
  title: string;
  content: string;
  owner: string;
};
export const blank: Entry = {
  id: "",
  folder: 0,
  title: "",
  category: "",
  body: "",
  tags: "",
  url: null,
  source_note: null,
  fav: false,
  pin: false,
  filename: null,
  cover: null,
  updated_at: "",
  revision: 0,
};
/** True once the form differs from what was opened, so closing it would lose input. */
export function changed(draft: Entry, opened: Entry) {
  return (
    ["folder", "title", "category", "body", "tags", "url", "filename", "cover"] as const
  ).some((k) => (draft[k] ?? "") !== (opened[k] ?? ""));
}
export function fromNote(n: Note): Entry {
  return {
    ...blank,
    source_note: n.id,
    title: n.title || "未命名便條",
    body: n.content,
    category: "便條紙",
    tags: n.owner,
  };
}
export function website(value: string) {
  const s = value.trim();
  if (!s || s.length > 2000 || /^[a-z][a-z\d+.-]*:(?!\/\/)/i.test(s))
    return null;
  try {
    const u = new URL(s.includes("://") ? s : "https://" + s);
    return ["http:", "https:"].includes(u.protocol) &&
      u.hostname.includes(".") &&
      !u.username &&
      !u.password &&
      u.href.length <= 2000
      ? u.href
      : null;
  } catch {
    return null;
  }
}
export const folders = ["家庭記事", "工作筆記", "AI 提示詞庫", "網站收藏"];
export function filterRows(
  rows: Entry[],
  folder: number,
  category: string,
  q: string,
  mode: number,
) {
  return rows
    .filter(
      (r) =>
        (folder < 0 || folder === r.folder) &&
        (!category || category === r.category) &&
        (mode !== 1 || r.fav) &&
        (mode !== 2 || r.pin) &&
        [
          folders[r.folder],
          r.title,
          r.body,
          r.tags,
          r.category,
          r.url,
          r.filename,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        (mode === 3 ? 0 : Number(b.pin) - Number(a.pin)) ||
        Date.parse(b.updated_at) - Date.parse(a.updated_at),
    );
}
