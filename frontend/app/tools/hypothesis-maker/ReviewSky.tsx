"use client";

import { useEffect, useState } from "react";

const stars = [
  ["top-[43%] lg:top-[12%]", "lg:pl-[15%]", "text-amber-200", 17],
  ["top-[61%] lg:top-[17%]", "lg:pr-[22%]", "text-violet-200", 15],
  ["top-[31%]", "lg:pl-[26%]", "text-zinc-200", 12],
  ["top-[39%]", "lg:pr-[9%]", "text-amber-100", 13],
  ["top-[66%]", "lg:pl-[10%]", "text-violet-200", 15],
  ["top-[70%]", "lg:pr-[26%]", "text-zinc-200", 11],
  ["top-[88%]", "lg:pl-[22%]", "text-amber-100", 12],
  ["top-[91%]", "lg:pr-[13%]", "text-violet-200", 14],
  ["top-[48%]", "lg:pl-[17%]", "text-zinc-200", 11],
  ["top-[55%]", "lg:pr-[19%]", "text-violet-200", 12],
  ["top-[78%]", "lg:pl-[25%]", "text-violet-200", 11],
  ["top-[28%]", "lg:pr-[14%]", "text-zinc-200", 12],
] as const;

function publicNames(names: string[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of names.slice().reverse()) {
    if (typeof raw !== "string") continue;
    const name = raw.normalize("NFKC").replace(/\s+/g, " ").trim();
    const key = name.toLowerCase().replace(/^@/, "").replace(/\s/g, "");
    if (!key || seen.has(key) || /^(익명(사용자)?|비공개|이름없음|anonymous|anon|guest|n\/a)$/.test(key)) continue;
    if (/@|https?:|www\.|(?:\d[.()+-]*){7}/.test(key)) continue;
    seen.add(key);
    result.push(name);
  }
  return result;
}

function StarField({ names }: { names: string[] }) {
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (names.length <= 2) return;
    const wide = window.matchMedia("(min-width: 64rem)");
    const timer = window.setInterval(() => {
      const count = wide.matches ? stars.length : 2;
      if (!document.hidden && names.length > count) {
        setOffset((start) => (start + count) % names.length);
      }
    }, 9000);
    return () => window.clearInterval(timer);
  }, [names.length]);

  return stars.map(([position, inset, color, size], i) => {
    const name = i < names.length ? names[(offset + i) % names.length] : "";
    return (
      <div
        key={i}
        className={`absolute w-1/2 -translate-y-1/2 lg:w-[calc(50%-21rem)] ${color} ${
          i % 2 ? "right-0" : "left-0"
        } ${i < 2 ? "block" : "hidden lg:block"} ${position}`}
      >
        <div className={`flex items-center gap-1.5 px-4 ${i % 2 ? "flex-row-reverse" : ""} ${inset}`}>
          <svg
            viewBox="0 0 20 20"
            width={size}
            height={size}
            className="shrink-0 motion-safe:animate-pulse"
            style={{ filter: "drop-shadow(0 0 5px currentColor)", animationDuration: `${4 + i % 3}s`, animationDelay: `-${i * 0.7}s` }}
          >
            <path fill="currentColor" d="M10 0C11 8 12 9 20 10C12 11 11 12 10 20C9 12 8 11 0 10C8 9 9 8 10 0Z" />
            <circle cx="10" cy="10" r="1.5" fill="white" />
          </svg>
          {name && <bdi className="truncate text-xs font-medium opacity-75">{name}</bdi>}
        </div>
      </div>
    );
  });
}

export default function ReviewSky({ names, locale }: { names: string[]; locale: "ko" | "en" }) {
  const reviewers = publicNames(names);
  return (
    <div aria-hidden="true" lang={locale} className="pointer-events-none absolute inset-x-0 top-0 h-16 select-none lg:fixed lg:h-dvh">
      {[0, 1].map((side) => (
        <div
          key={side}
          className={`absolute inset-y-0 w-1/2 lg:w-[calc(50%-21rem)] ${side ? "right-0" : "left-0"}`}
          style={{
            backgroundImage: "radial-gradient(circle at 10% 20%, #ddd6fe70 0.7px, transparent 1px), radial-gradient(circle at 78% 67%, #fef3c755 1px, transparent 1.4px), radial-gradient(circle at 32% 81%, #fff4 0.6px, transparent 1px)",
            backgroundSize: "137px 163px, 211px 189px, 111px 97px",
            backgroundPosition: side ? "45px 17px" : "0 0",
          }}
        />
      ))}
      <StarField key={JSON.stringify(reviewers)} names={reviewers} />
    </div>
  );
}
