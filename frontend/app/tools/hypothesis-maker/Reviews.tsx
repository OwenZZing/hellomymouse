"use client";

import { useCallback, useEffect, useRef, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
export type ReviewTool = "handbook" | "hypotheses";

type Review = {
  tool?: string | null;
  name: string;
  field: string;
  position: string;
  stars: number;
  comment: string;
  provider: string;
  model: string;
};

type Rating = Pick<Review, "tool" | "stars">;

export function reviewsForTool<T extends Rating>(reviews: T[], tool: ReviewTool) {
  return reviews.filter(review => (review.tool || "hypotheses") === tool);
}

export function useReviews(summary: true): { reviews: Rating[] };
export function useReviews(): { reviews: Review[]; addReview: (review?: Review) => void };
export function useReviews(summary = false) {
  const [reviews, setReviews] = useState<Review[]>([]);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const seq = ++request.current;
    try {
      const res = await fetch(`${API_URL}/api/reviews${summary ? "?summary=true" : ""}`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (seq === request.current && Array.isArray(data.reviews)) setReviews(data.reviews);
    } catch {}
  }, [summary]);

  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  const addReview = (review?: Review) => {
    if (!review) return refresh();
    request.current++;
    setReviews(current => [...current, review]);
  };
  return { reviews, addReview };
}

export function AverageRating({ reviews, slug, locale }: {
  reviews: Rating[];
  slug: string;
  locale: "ko" | "en";
}) {
  const tool = slug === "hypothesis-maker" ? "handbook" : slug === "hypotheses" ? "hypotheses" : null;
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
