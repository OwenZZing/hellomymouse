"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
export const reviewTools = ["handbook", "hypotheses", "surgery-trainer", "confocal-lab"] as const;
export type ReviewTool = typeof reviewTools[number];

export function isGameReview(tool?: ReviewTool) {
  return tool === "surgery-trainer" || tool === "confocal-lab";
}

export function reviewLink(hash: string) {
  for (const tool of reviewTools) {
    const anchor = "#reviews-" + tool;
    if (hash === anchor || hash === anchor + "-write") return { tool, anchor, write: hash !== anchor };
  }
}

export type PublicPost = {
  id?: string;
  name: string;
  comment: string;
  editable?: boolean;
  created?: number;
  updated?: number;
};

export type Review = PublicPost & {
  tool?: string | null;
  field: string;
  position: string;
  stars: number;
  provider: string;
  model: string;
};

type Rating = Pick<Review, "tool" | "stars">;

export function reviewsForTool<T extends Rating>(reviews: T[], tool: ReviewTool) {
  return reviews.filter(review => (review.tool || "hypotheses") === tool);
}

export function usePublicPosts<T extends PublicPost>(board: "guestbook" | "reviews") {
  const [posts, setPosts] = useState<T[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++request.current;
    try {
      const res = await fetch(`${API_URL}/api/${board}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      const rows = board === "reviews" ? data.reviews : data.entries;
      if (!Array.isArray(rows)) throw new Error();
      if (seq !== request.current) return;
      setPosts(rows);
      setStatus("ready");
    } catch {
      if (seq === request.current) setStatus("failed");
    }
  }, [board]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const apply = (id: string, saved?: T) => {
    request.current++;
    setPosts(current => {
      if (!saved) return current.filter(row => row.id !== id);
      if (!current.some(row => row.id === id)) return [...current, saved];
      return current.map(row => row.id === id ? saved : row);
    });
    if (status !== "ready") void refresh();
  };
  return { posts, status, refresh, apply };
}

export function useReviews() {
  const list = usePublicPosts<Review>("reviews");
  return { ...list, reviews: list.posts };
}

export function AverageRating({ reviews, slug, locale }: {
  reviews: Rating[];
  slug: string;
  locale: "ko" | "en";
}) {
  const tool = slug === "hypothesis-maker" ? "handbook" : reviewTools.find(key => key === slug);
  if (!tool) return null;
  const rated = reviewsForTool(reviews, tool).filter(r => Number.isInteger(r.stars) && r.stars > 0 && r.stars <= 5);
  const count = rated.length;
  if (!count) return null;
  const average = Math.round(rated.reduce((sum, row) => sum + row.stars, 0) / count * 10) / 10;
  return (
    <div className="flex items-center gap-1.5 mt-3">
      <span aria-hidden className="text-amber-400 text-sm">
        {"★".repeat(Math.round(average))}{"☆".repeat(5 - Math.round(average))}
      </span>
      <span className="text-zinc-400 text-sm font-medium">{average}</span>
      <span className="text-zinc-400 text-xs">
        {locale === "ko" ? `(평가 ${count}건)` : `(${count} ${count === 1 ? "rating" : "ratings"})`}
      </span>
    </div>
  );
}
