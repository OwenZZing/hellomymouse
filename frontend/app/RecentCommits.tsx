"use client";

import { useState } from "react";

type Update = { sha: string; subject: string; date: string };

const repo = "OwenZZing/hellomymouse";
let cache: { updates: Update[]; expires: number } | undefined;
let pending: Promise<Update[]> | undefined;

export function parseCommits(data: unknown): Update[] {
  if (!Array.isArray(data)) return [];
  return data.slice(0, 5).flatMap(item => {
    const sha = item?.sha;
    const message = item?.commit?.message;
    const timestamp = item?.commit?.author?.date;
    if (typeof sha !== "string" || !/^[a-f0-9]{40}$/i.test(sha) ||
        typeof message !== "string" || !message.trim() ||
        typeof timestamp !== "string" || !Number.isFinite(Date.parse(timestamp))) return [];
    return [{ sha, subject: message.trim().split(/\r?\n/, 1)[0], date: new Date(timestamp).toISOString().slice(0, 10) }];
  });
}

export async function recentCommits() {
  if (cache && Date.now() < cache.expires) return cache.updates;
  pending ??= fetch(`https://api.github.com/repos/${repo}/commits?per_page=5`, {
    signal: AbortSignal.timeout(8000),
    referrerPolicy: "no-referrer",
  }).then(async response => {
    const updates = response.ok ? parseCommits(await response.json()) : [];
    if (!updates.length) throw new Error("Updates unavailable");
    cache = { updates, expires: Date.now() + 600_000 };
    return updates;
  }).finally(() => { pending = undefined; });
  return pending;
}

export default function RecentCommits({ locale }: { locale: "ko" | "en" }) {
  const ko = locale === "ko";
  const [commits, setCommits] = useState<Update[] | null>(null);

  return (
    <details className="mt-5 border-t border-zinc-800 text-sm text-zinc-300"
      onToggle={event => {
        if (event.currentTarget.open) recentCommits().then(setCommits).catch(() => setCommits([]));
      }}
    >
      <summary className="cursor-pointer py-4 font-medium hover:text-violet-300">
        {ko ? "최근 업데이트" : "Recent updates"}
      </summary>
      <div className="max-h-56 overflow-auto pb-3">
        {commits?.length ? (
          <ul className="space-y-1">
            {commits.map(({ sha, subject, date }) => (
              <li key={sha}>
                <a href={`https://github.com/${repo}/commit/${sha}`} target="_blank" rel="noopener noreferrer"
                  className="flex flex-col gap-1 p-1 hover:text-violet-300 focus-visible:-outline-offset-2 sm:flex-row sm:gap-4">
                  <time className="shrink-0 font-mono text-xs leading-5 text-zinc-400" dateTime={date}>{date}</time>
                  <span className="wrap-anywhere">{subject}</span>
                </a>
              </li>
            ))}
          </ul>
        ) : (
          <p role="status" className="text-zinc-400">
            {commits === null ? (ko ? "불러오는 중…" : "Loading updates…") :
              (ko ? "업데이트를 불러올 수 없어요." : "Updates are unavailable.")}
          </p>
        )}
        <a className="mt-2 inline-block p-1 text-violet-300 underline underline-offset-4 focus-visible:-outline-offset-2"
          href={`https://github.com/${repo}/commits/master/`} target="_blank" rel="noopener noreferrer">
          {ko ? "GitHub에서 전체 내역 보기" : "See all commits on GitHub"}
        </a>
      </div>
    </details>
  );
}
