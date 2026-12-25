import type { MutualOffset } from "@/lib/settlementAllocations";
type Line = {
  split_id: string;
  entry_date: string;
  label?: string;
  creditor_id: string;
  remaining_amount: number;
};
const money = (v: number) =>
  "$" + v.toLocaleString("en-US", { maximumFractionDigits: 2 });
export function OffsetPanel({
  rows,
  lines,
  nameOf,
}: {
  rows: MutualOffset[];
  lines: Line[];
  nameOf: (id: string) => string;
}) {
  const byId = new Map(lines.map((l) => [l.split_id, l]));
  const groups = new Map<
    string,
    { source: Line; parts: { target: Line; amount: number }[] }
  >();
  let total = 0;
  for (const row of rows) {
    const a = byId.get(row.a_id),
      b = byId.get(row.b_id);
    if (!a || !b) continue;
    const [source, target] =
      a.entry_date + a.split_id < b.entry_date + b.split_id ? [a, b] : [b, a];
    const group = groups.get(source.split_id) ?? {
      source,
      parts: [] as { target: Line; amount: number }[],
    };
    group.parts.push({ target, amount: Number(row.amount) });
    groups.set(source.split_id, group);
    total += Number(row.amount);
  }
  const label = (line: Line) =>
    [
      line.entry_date,
      nameOf(line.creditor_id) + "代墊",
      line.label || "拆帳支出",
    ].join(" · ");
  const open = lines.filter((l) => l.remaining_amount > 0);
  return (
    <section className="my-4 rounded-2xl border border-violet-200 bg-violet-50 p-4 text-slate-800">
      <div className="flex flex-wrap justify-between gap-2">
        <h2 className="font-bold text-violet-900">雙向自動抵扣</h2>
        <strong className="text-violet-800">累計互抵 {money(total)}</strong>
      </div>
      <p className="mt-1 text-sm">
        新增拆帳時先用預收餘額，再依日期抵扣雙方代墊。互抵不計入現金還款。
      </p>
      <details className="mt-3 rounded-xl bg-white p-3">
        <summary className="cursor-pointer font-bold text-violet-800 list-none">
          查看未結清明細（{open.length} 筆）
        </summary>
        {open.map((l) => (
          <div
            key={l.split_id}
            className="flex flex-wrap justify-between gap-2 border-t border-violet-100 py-2 text-sm"
          >
            <span>{label(l)}</span>
            <strong>{money(l.remaining_amount)}</strong>
          </div>
        ))}
      </details>
      {groups.size > 0 && (
        <details className="mt-2 rounded-xl bg-white p-3">
          <summary className="cursor-pointer font-bold text-violet-800 list-none">
            查看抵扣來源（{groups.size} 筆）
          </summary>
          {[...groups.values()]
            .sort((a, b) =>
              a.source.entry_date.localeCompare(b.source.entry_date),
            )
            .map(({ source, parts }) => (
              <div
                key={source.split_id}
                className="mt-3 border-t border-violet-100 pt-2 text-sm"
              >
                <div className="flex flex-wrap justify-between gap-2 font-bold">
                  <span>{label(source)}</span>
                  <span>
                    已抵 {money(parts.reduce((v, p) => v + p.amount, 0))}
                  </span>
                </div>
                {parts.map(({ target, amount }) => (
                  <div
                    key={target.split_id}
                    className="mt-1 flex flex-wrap justify-between gap-1 pl-3 text-slate-600"
                  >
                    <span>{label(target)}</span>
                    <span>{money(amount)}</span>
                  </div>
                ))}
              </div>
            ))}
        </details>
      )}
    </section>
  );
}
