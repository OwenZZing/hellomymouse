"use client";

import { useEffect, useSyncExternalStore } from "react";
import { createPostStore, type PublicPost } from "./publicPosts";

export type { PublicPost } from "./publicPosts";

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

const boards = {
  guestbook: createPostStore("guestbook"),
  reviews: createPostStore("reviews"),
};

export function usePublicPosts<T extends PublicPost>(board: keyof typeof boards) {
  const store = boards[board];
  const { posts, status } = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getServerSnapshot);
  useEffect(() => {
    const check = () => { void store.load(); };
    check();
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [store]);

  return { posts: posts as T[], status, refresh: store.refresh, apply: store.apply };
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
