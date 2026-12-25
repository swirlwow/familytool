"use client";

import { CircleAlert, RefreshCw } from "lucide-react";

/** Shown in place of figures that could not be loaded, so a failure never looks like an empty result. */
export function LoadErrorNotice({ title, description, busy = false, onRetry }: {
  title: string;
  description: string;
  busy?: boolean;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
      <div className="flex min-w-0 flex-1 basis-56 items-start gap-2">
        <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-700" aria-hidden="true" />
        <div className="min-w-0">
          <strong className="block">{title}</strong>
          <span className="text-sm">{description}</span>
        </div>
      </div>
      <button type="button" className="flex min-h-11 items-center gap-2 rounded-lg border border-amber-400 bg-white px-4 text-sm font-bold text-amber-950 disabled:opacity-60" disabled={busy} onClick={onRetry}>
        <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
        {busy ? "讀取中…" : "重試"}
      </button>
    </div>
  );
}
