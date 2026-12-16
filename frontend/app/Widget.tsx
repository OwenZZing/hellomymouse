"use client";

import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const VIEW_KEY = "hmm_view_counted";

export type WidgetData = {
  stairs?: number;
  button_count?: number;
  view_count?: number;
  usage_count?: number;
  usage_counts?: { handbook: number; hypotheses: number };
};

type ViewStorage = Pick<Storage, "getItem" | "setItem">;

async function loadWidget(storage: ViewStorage | null, request: typeof fetch): Promise<WidgetData> {
  const read = async (recordView: boolean) => {
    const response = await request(`${API_URL}/api/widget${recordView ? "/view" : ""}`, {
      method: recordView ? "POST" : "GET",
      cache: "no-store",
    });
    if (!response.ok) throw new Error("Widget unavailable");
    const data = await response.json();
    if (!data || typeof data !== "object" || Array.isArray(data) || data.error || data.detail) {
      throw new Error("Invalid widget response");
    }
    return data;
  };

  try {
    if (storage && !storage.getItem(VIEW_KEY)) {
      const data = await read(true);
      try { storage.setItem(VIEW_KEY, "1"); } catch {}
      return data;
    }
  } catch {}
  return read(false);
}

let pending: Promise<WidgetData> | undefined;

export function requestWidget(storage: ViewStorage | null, request = fetch) {
  pending ??= loadWidget(storage, request).finally(() => { pending = undefined; });
  return pending;
}

export function useWidget() {
  const [widget, setWidget] = useState<WidgetData | null>(null);
  useEffect(() => {
    let active = true;
    let storage: Storage | null = null;
    try { storage = window.sessionStorage; } catch {}
    requestWidget(storage).then(data => {
      if (active) setWidget(data);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  return widget;
}

export function ReportCount({ widget, slug, locale }: {
  widget: WidgetData | null;
  slug: string;
  locale: "ko" | "en";
}) {
  const tool = slug === "hypothesis-maker" ? "handbook" : slug === "hypotheses" ? "hypotheses" : null;
  if (!tool || !widget) return null;

  const legacy = widget.usage_counts === undefined;
  const value = legacy ? widget.usage_count : widget.usage_counts?.[tool];
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) return null;
  const count = legacy && tool === "handbook" ? 0 : value;
  const ko = locale === "ko";
  const number = <span className="font-semibold text-violet-400">{count.toLocaleString(ko ? "ko-KR" : "en-US")}</span>;
  return (
    <p className="mt-3 break-keep font-mono text-xs text-zinc-400">
      {ko ? <>누적 보고서 {number}건</> : <>{number} {count === 1 ? "report" : "reports"} generated</>}
    </p>
  );
}
