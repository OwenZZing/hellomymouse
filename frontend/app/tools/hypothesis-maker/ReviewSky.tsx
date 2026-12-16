"use client";

import { useEffect, useState } from "react";
import type { ReviewTool } from "./Reviews";

const originalReviewers = ["kseo_nkook", "infp_horong", "eunsuniverse", "금붕어탐사대", "김진영", "체강삼라"];

const positions = [
  ["top-[43%] lg:top-[12%]", "lg:pl-[15%]", "text-amber-200"],
  ["top-[61%] lg:top-[17%]", "lg:pr-[22%]", "text-violet-200"],
  ["top-[31%]", "lg:pl-[26%]", "text-zinc-200"],
  ["top-[39%]", "lg:pr-[9%]", "text-amber-100"],
  ["top-[66%]", "lg:pl-[10%]", "text-violet-200"],
  ["top-[70%]", "lg:pr-[26%]", "text-zinc-200"],
  ["top-[88%]", "lg:pl-[22%]", "text-amber-100"],
  ["top-[91%]", "lg:pr-[13%]", "text-violet-200"],
  ["top-[48%]", "lg:pl-[17%]", "text-zinc-200"],
  ["top-[55%]", "lg:pr-[19%]", "text-violet-200"],
  ["top-[78%]", "lg:pl-[25%]", "text-violet-200"],
  ["top-[28%]", "lg:pr-[14%]", "text-zinc-200"],
] as const;

function publicNames(names: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names.slice().reverse()) {
    if (typeof raw !== "string") continue;
    const name = raw.normalize("NFKC").replace(/\s+/g, " ").trim().replace(/^@\s*/, "");
    const key = name.toLowerCase().replace(/\s/g, "");
    if (!key || seen.has(key) || /^(익명(사용자)?|비공개|이름없음|anonymous|anon|guest|n\/a)$/.test(key)) continue;
    if (/@|https?:|www\.|(?:\d[.()+-]*){7}/.test(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

function ReviewerNames({ names }: { names: string[] }) {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (names.length <= 2) return;
    const wide = window.matchMedia("(min-width: 64rem)");
    const timer = window.setInterval(() => {
      const count = wide.matches ? positions.length : 2;
      if (!document.hidden && names.length > count) {
        setOffset((start) => (start + count) % names.length);
      }
    }, 9000);
    return () => window.clearInterval(timer);
  }, [names.length]);

  return positions.slice(0, names.length).map(([position, inset, color], i) => (
    <div
      key={i}
      className={`absolute w-1/2 -translate-y-1/2 text-xs font-medium opacity-75 lg:w-[calc(50%-21rem)] ${color} ${position} ${
        i % 2 ? "right-0 text-right" : "left-0"
      } ${i < 2 ? "block" : "hidden lg:block"}`}
    >
      <bdi className={`block truncate px-4 ${inset}`}>{names[(offset + i) % names.length]}</bdi>
    </div>
  ));
}

export default function ReviewSky({ names, locale, tool }: { names: string[]; locale: "ko" | "en"; tool: ReviewTool }) {
  const reviewers = publicNames(tool === "hypotheses" ? [...originalReviewers, ...names] : names);
  if (!reviewers.length) return null;
  return (
    <div aria-hidden="true" lang={locale} className="pointer-events-none absolute inset-x-0 top-0 h-16 select-none lg:fixed lg:h-dvh">
      <ReviewerNames key={JSON.stringify(reviewers)} names={reviewers} />
    </div>
  );
}
