"use client";

import { useEffect, useState } from "react";
import PostDialog, { toolNames, type Editor } from "./PostDialog";
import { reviewsForTool, usePublicPosts, type PublicPost, type Review, type ReviewTool, type useReviews } from "./tools/hypothesis-maker/Reviews";

type Locale = "ko" | "en";
type Row = PublicPost & Partial<Review>;

function PostList({ posts, locale, open }: { posts: Row[]; locale: Locale; open: (editor: Editor) => void }) {
  const ko = locale === "ko";
  const [limit, setLimit] = useState(3);
  const date = new Intl.DateTimeFormat(ko ? "ko-KR" : "en-US", { year: "numeric", month: "short", day: "numeric" });
  return (
    <>
      <ol className="divide-y divide-zinc-800">
        {posts.slice(-limit).reverse().map((post, index) => {
          const stars = post.stars || 0;
          const description = [post.field, post.position, post.provider, post.model].filter(Boolean).join(" · ");
          const time = Number(post.updated || post.created) * 1000;
          return (
            <li key={post.id || `legacy-${posts.length - index}`} className="py-4 text-sm [overflow-wrap:anywhere]">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <bdi className="font-semibold text-zinc-100">{post.name || (ko ? "익명" : "Anonymous")}</bdi>
                  {stars > 0 && stars <= 5 && Number.isInteger(stars) && (
                    <span className="text-amber-300">
                      <span aria-hidden="true">{"★".repeat(stars)}<span className="text-zinc-500">{"☆".repeat(5 - stars)}</span></span>
                      <span className="sr-only">{ko ? `5점 만점에 ${stars}점` : `${stars} out of 5 stars`}</span>
                    </span>
                  )}
                </div>
                {time > 0 && time < 8.64e15 && <time className="text-xs text-zinc-400" dateTime={new Date(time).toISOString()}>
                  {post.updated ? (ko ? "수정됨 · " : "Edited · ") : ""}{date.format(time)}
                </time>}
              </div>
              {description && <p className="mt-1 text-xs leading-relaxed text-zinc-400">{description}</p>}
              {post.comment && <p dir="auto" className="mt-2 whitespace-pre-wrap leading-6 text-zinc-200">{post.comment}</p>}
              {post.id && post.editable && (
                <div className="-mb-2 mt-1 flex justify-end gap-1 text-xs text-zinc-400">
                  <button type="button" className="min-h-10 px-2 hover:text-violet-200" onClick={() => open({ action: "edit", post })}>{ko ? "수정" : "Edit"}</button>
                  <button type="button" className="min-h-10 px-2 hover:text-rose-300" onClick={() => open({ action: "delete", post })}>{ko ? "삭제" : "Delete"}</button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {posts.length > limit && <button onClick={() => setLimit(n => n + 5)} type="button"
        className="mb-4 min-h-11 w-full rounded-lg border border-zinc-700 text-sm text-zinc-300 hover:border-violet-400">
        {ko ? `더 보기 (${posts.length - limit}개 남음)` : `Show more (${posts.length - limit} left)`}
      </button>}
    </>
  );
}

type BoardProps = {
  locale: Locale;
  rows: Row[];
  status: "loading" | "ready" | "failed";
  refresh: () => void;
  apply: (id: string, saved?: Row) => void;
  reviews?: Review[];
};

function Board({ locale, rows, status, refresh, apply, reviews }: BoardProps) {
  const ko = locale === "ko";
  const [selected, setSelected] = useState<ReviewTool>();
  const [editor, setEditor] = useState<Editor>();
  const [notice, setNotice] = useState("");
  const isReview = !!reviews;
  const id = isReview ? "reviews" : "guestbook";
  const tool = reviews ? selected || (reviews.length && reviews.at(-1)?.tool !== "handbook" ? "hypotheses" : "handbook") : undefined;
  const posts = reviews && tool ? reviewsForTool(reviews, tool) : rows;
  const title = isReview ? (ko ? "도구 후기" : "Tool reviews") : (ko ? "방명록" : "Guestbook");
  const write = isReview ? (ko ? "후기 남기기" : "Write a review") : (ko ? "글 남기기" : "Sign guestbook");

  useEffect(() => {
    if (!isReview) return;
    function followLink() {
      const match = /^#reviews-(handbook|hypotheses)(-write)?$/.exec(window.location.hash);
      if (!match) return;
      setSelected(match[1] as ReviewTool);
      setNotice("");
      document.getElementById("reviews")?.scrollIntoView({ block: "start" });
      if (match[2]) {
        setEditor({ action: "create" });
        window.history.replaceState(window.history.state, "", "#reviews-" + match[1]);
      }
    }
    followLink();
    window.addEventListener("hashchange", followLink);
    return () => window.removeEventListener("hashchange", followLink);
  }, [isReview]);

  function open(edit: Editor) {
    if (tool) setSelected(tool);
    setNotice("");
    setEditor(edit);
  }

  function saved(key: string, post?: Row) {
    apply(key, post);
    setNotice(!post ? (ko ? "삭제했어요." : "Post deleted.") : editor?.action === "edit" ? (ko ? "수정했어요." : "Changes saved.") :
      isReview ? (ko ? "후기를 남겨 주셔서 고마워요!" : "Thanks for your review!") : (ko ? "방명록에 글을 남겼어요." : "Your message is in the guestbook."));
    setEditor(undefined);
  }

  return (
    <section id={id} aria-labelledby={id + "-title"} className="mt-9 scroll-mt-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 id={id + "-title"} className="text-lg font-semibold text-zinc-100">{title}</h2>
        <button type="button" onClick={() => open({ action: "create" })}
          className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-violet-300 px-3 text-sm font-semibold text-zinc-950 hover:bg-violet-200">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
            <path d="m4 15-1 6 6-1L21 8a2.2 2.2 0 0 0 0-3l-2-2a2.2 2.2 0 0 0-3 0L4 15Zm10-10 5 5"/>
          </svg>
          {write}
        </button>
      </div>
      <div className="min-w-0 rounded-2xl border border-zinc-700/80 bg-zinc-900/40 px-4 sm:px-6">
        {reviews && (
          <div className="grid grid-cols-2 border-b border-zinc-700" role="group" aria-label={ko ? "후기 볼 도구" : "Choose a tool"}>
            {(["handbook", "hypotheses"] as const).map(key => (
              <button id={`reviews-${key}`} key={key} type="button" lang="en" aria-pressed={tool === key}
                onClick={() => {
                  setSelected(key);
                  setNotice("");
                  window.history.replaceState(window.history.state, "", "#reviews-" + key);
                }}
                className={`-mb-px min-h-14 scroll-mt-24 text-balance border-b-2 px-1 py-3 text-sm font-medium ${key === tool ? "border-violet-300 text-violet-200" : "border-transparent text-zinc-400 hover:text-zinc-100"}`}>
                {toolNames[key]} {status === "ready" && <span className="text-xs tabular-nums">({reviewsForTool(reviews, key).length})</span>}
              </button>
            ))}
          </div>
        )}
        <p className="break-keep py-4 text-sm leading-relaxed text-zinc-400">
          {isReview ? (ko ? "보고서나 API 키 없이도 후기를 남길 수 있어요." : "You can leave a review without a report or an API key.")
            : (ko ? "안부도, 다음에 만나고 싶은 도구 이야기도 좋아요. 글은 모두에게 공개돼요." : "Say hello or suggest a tool you’d like to see. All messages are public.")}
        </p>
        <p role="status" className="mb-3 text-sm text-emerald-300 empty:hidden">{notice}</p>
        {status === "failed" && <div role="alert" className="mb-3 flex flex-wrap items-center gap-2 text-sm text-zinc-300">
          {ko ? "최신 글을 불러오지 못했어요." : "We couldn't load the latest posts."}
          <button type="button" className="min-h-10 text-violet-300 underline" onClick={refresh}>{ko ? "다시 시도" : "Retry"}</button>
        </div>}
        {status === "loading" && <p className="pb-4 text-sm text-zinc-400">{ko ? "글을 불러오는 중…" : "Loading posts…"}</p>}
        {!posts.length && status === "ready" && <p className="pb-5 text-sm text-zinc-300">
          {isReview ? (ko ? "이 도구의 첫 후기를 남겨 주세요." : "Be the first to review this tool.")
            : (ko ? "아직 방명록에 글이 없어요. 첫 인사를 남겨 주세요." : "No messages yet. Be the first to say hello.")}
        </p>}
        {!!posts.length && <div className="border-t border-zinc-800">
          <PostList key={tool || id} posts={posts} locale={locale} open={open} />
        </div>}
      </div>
      {editor && <PostDialog locale={locale} tool={tool} editor={editor} onClose={() => setEditor(undefined)} onSaved={saved} />}
    </section>
  );
}

export default function Community({ locale, reviews }: { locale: Locale; reviews: ReturnType<typeof useReviews> }) {
  const guestbook = usePublicPosts<PublicPost>("guestbook");
  return (
    <>
      <Board locale={locale} rows={reviews.posts} reviews={reviews.posts} status={reviews.status}
        refresh={reviews.refresh} apply={(id, saved) => reviews.apply(id, saved as Review | undefined)} />
      <Board locale={locale} rows={guestbook.posts} status={guestbook.status} refresh={guestbook.refresh} apply={guestbook.apply} />
    </>
  );
}
