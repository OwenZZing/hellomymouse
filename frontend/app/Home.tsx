"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import Community from "./Community";
import RecentCommits from "./RecentCommits";
import { AverageRating, useReviews, type Review } from "./tools/hypothesis-maker/Reviews";
import { starterKitIntro } from "./tools/hypothesis-maker/starterKitIntro";
import { ReportCount, useWidget, type WidgetData } from "./Widget";

type Locale = "ko" | "en";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const contactEmail = "kby930@gmail.com";

function researchTools(ko: boolean) {
  return [
    {
      slug: "hypothesis-maker",
      name: "Research Starter Kit",
      description: ko ? starterKitIntro.ko : starterKitIntro.en,
      tags: ko ? ["원문 발췌와 PDF 쪽수", "Word 문서 한 권"] : ["Excerpts and PDF pages", "One Word document"],
      sample: "handbook",
    },
    {
      slug: "hypotheses",
      name: "Hypothesis Maker",
      description: ko
        ? "논문을 읽고 남은 질문을 연구 가설로 발전시켜 보세요. 관심 프로젝트를 고르면 관련 논문을 바탕으로 가설 7개를 제안합니다. 각 가설의 근거와 임팩트 등급을 Word 보고서에서 비교하세요."
        : "Turn open questions from your reading into seven research hypotheses. Choose a project to focus on and compare the evidence and potential impact of each idea in a Word report.",
      tags: ko ? ["가설 7개 · 임팩트 등급", "Word 보고서"] : ["7 hypotheses · Impact ratings", "Word report"],
      sample: "hypotheses",
    },
  ];
}

function ResearchTools({ locale, widget, reviews }: { locale: Locale; widget: WidgetData | null; reviews: Review[] }) {
  const ko = locale === "ko";
  return (
    <section aria-labelledby="research-tools">
      <h2 id="research-tools" className="mb-3 text-lg font-semibold text-zinc-100">{ko ? "연구 도구" : "Research tools"}</h2>
      <div className="grid gap-4">
        {researchTools(ko).map(({ slug, name, description, tags, sample }) => {
          return (
            <article key={slug} className="flex min-w-0 flex-col rounded-2xl border transition-colors border-violet-400/25 bg-violet-400/5 hover:border-violet-400/60">
              <a
                href={`${ko ? "" : "/en"}/tools/${slug}`}
                aria-labelledby={`${slug}-title ${slug}-action`}
                className="group flex flex-1 flex-col rounded-2xl p-4 sm:p-6"
              >
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 id={`${slug}-title`} lang="en" className="text-lg font-semibold leading-tight text-zinc-50 sm:text-xl">{name}</h3>
                  <span id={`${slug}-action`} className="inline-flex items-center gap-2 rounded-lg bg-violet-300 px-3 py-2 text-sm font-semibold text-zinc-950 group-hover:bg-violet-200">
                    {ko ? "시작하기" : "Get started"} <span aria-hidden="true">→</span>
                  </span>
                </div>
                <p className="mb-4 break-keep text-pretty text-sm leading-relaxed text-zinc-300">{description}</p>
                <div className="formats mt-auto flex flex-wrap gap-2">
                  {[...tags, "Claude / GPT / Gemini / OpenRouter"].map(tag => (
                    <span key={tag} className="rounded-md bg-zinc-800 px-2 py-1 text-xs leading-5 text-zinc-300">{tag}</span>
                  ))}
                </div>
                <div className="mt-3 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 [&>*]:mt-0">
                  <ReportCount widget={widget} slug={slug} locale={locale} />
                  <AverageRating reviews={reviews} slug={slug} locale={locale} />
                </div>
              </a>
              {sample && (
                <div className="samples mx-4 flex flex-wrap items-center gap-x-5 gap-y-1 border-t border-violet-300/20 py-3 sm:mx-6">
                  <p className="mr-auto break-keep text-sm leading-relaxed text-zinc-300">
                    {ko ? "개인 API 키 필요 · 무료 모델 선택 가능" : "Your own API key is required · Free models available"}
                  </p>
                  <a
                    href={`/samples/${sample}-${locale}.docx`}
                    download
                    className="inline-flex min-h-11 items-center gap-2 rounded-lg text-sm font-medium text-violet-200 underline decoration-violet-300/50 underline-offset-4 hover:text-white"
                  >
                    <svg aria-hidden="true" width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M10 2v10m-4-4 4 4 4-4M3 13v4h14v-4" />
                    </svg>
                    {ko ? "무료 예시" : "Free sample"}
                    <span className="sr-only"> ({name})</span>
                  </a>
                  <a href={`#reviews-${sample}`} className="inline-flex min-h-11 items-center rounded-lg text-sm font-medium text-violet-200 underline decoration-violet-300/50 underline-offset-4 hover:text-white">
                    {ko ? "후기 보기" : "Reviews"}<span className="sr-only"> ({name})</span>
                  </a>
                </div>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function StairWidget({ widget, locale }: { widget: WidgetData | null; locale: Locale }) {
  const ko = locale === "ko";
  const [status, setStatus] = useState<"idle" | "pending" | "sent" | "failed">("idle");
  const [cheers, setCheers] = useState<number>();
  const stairs = widget?.stairs;
  const views = widget?.view_count;
  const count = cheers ?? widget?.button_count;

  const cheer = async () => {
    setStatus("pending");
    try {
      const response = await fetch(`${API_URL}/api/widget/button`, { method: "POST" });
      const result = response.ok && await response.json();
      if (!Number.isSafeInteger(result?.button_count)) throw new Error("Invalid cheer count");
      setCheers(result.button_count);
      setStatus("sent");
    } catch {
      setStatus("failed");
    }
  };

  return (
    <div className="mt-9 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/40 px-4 py-3">
      <p className="flex flex-wrap items-center gap-2 text-sm text-zinc-300">
        <span>🐭 {ko ? "오늘 오른 계단" : "Floors climbed today"}{" "}
          <strong className="text-zinc-100">{stairs == null ? "–" : stairs === 0 ? (ko ? "아직 0층 🥲" : "still 0 🥲") : (ko ? `${stairs}층` : stairs)}</strong>
        </span>
        {views != null && views > 0 && (
          <span className="text-zinc-400">👀 {ko ? `조회 ${views.toLocaleString("ko-KR")}회` : `${views.toLocaleString("en-US")} ${views === 1 ? "view" : "views"}`}</span>
        )}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={cheer} disabled={status === "pending" || status === "sent"}
          className="min-h-10 rounded-lg border border-zinc-600 px-3 text-sm font-medium text-zinc-200 enabled:hover:border-violet-400 enabled:hover:text-violet-300 disabled:text-violet-300"
        >
          {status === "sent" ? (ko ? "✓ 응원했어요" : "✓ Cheer sent!") :
            (ko ? "박사님, 운동하세요! 🔔" : "Keep climbing, Doc! 🔔")}
        </button>
        <span role="status" className="text-sm text-zinc-400">
          {status === "failed" ? (ko ? "다시 시도해 주세요." : "Please try again.") :
            count != null && (ko ? `응원 ${count}회` : `${count} ${count === 1 ? "cheer" : "cheers"}`)}
        </span>
      </div>
    </div>
  );
}

export default function Home({ locale }: { locale: Locale }) {
  const ko = locale === "ko";
  const labHref = ko ? "/tools/surgery-trainer" : "/en/tools/surgery-trainer";
  const confocalHref = ko ? "/tools/confocal-lab" : "/en/tools/confocal-lab";
  const shopHref = ko ? "https://hellomymouse.rollingoctopus3.chatgpt.site/index-ko" : "https://hellomymouse.rollingoctopus3.chatgpt.site/";
  const widget = useWidget();
  const reviews = useReviews();
  const [previousLook, setPreviousLook] = useState(false);
  useEffect(() => {
    setPreviousLook(new URLSearchParams(window.location.search).get("look") === "before");
  }, []);
  return (
    <main className={`mx-auto max-w-4xl px-4 py-5 sm:px-6 sm:py-8${previousLook ? "" : " mouseHome"}`}>
      <header className="mb-5 border-b border-zinc-800 pb-5">
        <div className="flex flex-wrap items-center justify-between gap-x-3">
          <p className="hidden font-mono text-xs uppercase tracking-wide text-violet-300 min-[380px]:block sm:text-sm sm:tracking-widest">hellomymouse.com</p>
          <nav aria-label={ko ? "바로가기" : "Quick links"} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-zinc-300 sm:ml-auto sm:w-auto sm:gap-x-4 sm:text-sm">
            <a href="#lab-simulator" lang="en" className="py-3 font-medium text-teal-200 hover:text-teal-100">Lab Simulator</a>
            <a href="#reviews" className="py-3 hover:text-violet-200">{ko ? "도구 후기" : "Reviews"}</a>
            <a href="#guestbook" className="py-3 hover:text-violet-200">{ko ? "방명록" : "Guestbook"}</a>
            <a href={shopHref} className="py-3 hover:text-violet-200">{ko ? "굿즈" : "Shop"}</a>
            <Link href={ko ? "/en" : "/"} hrefLang={ko ? "en" : "ko"} lang={ko ? "en" : "ko"}
              className="ml-auto rounded-lg border border-zinc-600 px-2 py-2 font-medium text-zinc-200 hover:border-violet-400 hover:text-violet-300 sm:px-3">
              {ko ? "English" : "한국어"}
            </Link>
          </nav>
        </div>
        <div className="study">
        <h1 className="mt-1 text-[min(11vw,3rem)] font-bold leading-tight tracking-tight text-zinc-100">Hellomymouse</h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-5">
          <p className="text-base text-zinc-300 sm:text-lg" lang="en">Kyungri Kim · Ph.D. in Neuroscience</p>
          <a
            href={`mailto:${contactEmail}`}
            className="group inline-flex min-h-11 max-w-full flex-wrap items-center gap-x-2 rounded-md py-2 text-sm text-violet-200 hover:text-white focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-violet-300"
          >
            <span className="inline-flex items-center gap-1.5 font-medium">
              <svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round">
                <rect x="2" y="4.5" width="20" height="15" rx="3" />
                <path d="m3 6 9 7 9-7" />
              </svg>
            </span>
            <span className="select-text underline decoration-violet-300/50 underline-offset-4 group-hover:decoration-current">{contactEmail}</span>
          </a>
        </div>
        <p className="mt-3 break-keep text-pretty leading-relaxed text-zinc-300">
          {ko ? "연구하면서 직접 만든 도구들을 공유합니다. 대학원 생활에 도움이 되면 좋겠어요."
            : "I share tools I’ve built for my own research. I hope they help you in grad school."}
        </p>
        <p className="mt-2 flex flex-wrap gap-x-3 text-sm text-amber-300">
          <i lang="la">Ruptis Claustris, Scientia Omnibus</i>
          <span className="break-keep">{ko ? "장벽을 허물고, 지식을 모두에게" : "Breaking down barriers. Knowledge for all."}</span>
        </p>
        </div>
      </header>
      <div className="directory">
      <ResearchTools locale={locale} widget={widget} reviews={reviews.posts} />
      <div className="labs">
      <section id="lab-simulator" aria-labelledby="lab-heading" className="mt-8 scroll-mt-5">
        <h2 id="lab-heading" lang="en" className="mb-3 text-lg font-semibold text-zinc-100">Lab Simulator</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex min-w-0 flex-col rounded-2xl border border-teal-300/30 bg-teal-300/5">
            <a href={labHref}
              className="group flex flex-1 items-center gap-3 rounded-t-2xl py-3 pl-3 pr-4 font-semibold text-teal-100 transition-colors hover:bg-teal-300/10 focus-visible:outline-teal-200">
              <svg aria-hidden="true" width="64" height="64" viewBox="0 0 64 64" shapeRendering="crispEdges" className="w-12 shrink-0 md:w-16">
                <path fill="#fcd34d" d="M8 14h2v4h4v2h-4v4H8v-4H4v-2h4zM52 6h2v4h4v2h-4v4h-2v-4h-4v-2h4z"/>
                <path fill="#439997" d="M8 52h48v4H8zM12 56h40v2H12z"/>
                <path fill="#b2e8e1" d="M12 14h14v2h12v-2h14v16h-6v12H18V30h-6z"/>
                <path fill="#fff7ed" d="M10 16h14v2h4v10H10zM36 18h4v-2h14v12H36zM16 28h32v12h-4v4h-6v4H26v-4h-6v-4h-4z"/>
                <path fill="#fda4af" d="M14 20h8v2h2v4H14zM40 22h2v-2h8v6H40zM28 40h8v4h-8z"/>
                <path fill="#29213d" d="M22 32h4v6h-4zM38 32h4v6h-4z"/>
                <path fill="#78d9cb" d="M4 32h12v4H4zM48 32h12v4H48zM6 28h4v24H6zM54 28h4v24h-4z"/>
                <path fill="#338f95" d="M24 20h16v2H24zM30 14h4v14h-4z"/>
              </svg>
              <span>
                <span lang="en">Stereotaxic Lab</span>
                <span className="mt-0.5 block text-xs font-normal leading-5 text-zinc-300">{ko ? "동물 수술 장면 포함" : "Contains animal surgery"}</span>
              </span>
              <span aria-hidden="true" className="ml-auto text-teal-300 group-hover:text-white">→</span>
            </a>
            <a href="#reviews-surgery-trainer"
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 rounded-b-2xl border-t border-teal-300/15 px-4 py-2 text-sm font-medium text-teal-200 hover:bg-teal-300/10 hover:text-white focus-visible:outline-teal-200 [&>div]:mt-0">
              <AverageRating reviews={reviews.posts} slug="surgery-trainer" locale={locale} />
              <span className="ml-auto underline decoration-teal-300/50 underline-offset-4">{ko ? "게임 후기 보기" : "Game reviews"}</span>
            </a>
          </div>
          <div className="flex min-w-0 flex-col rounded-2xl border border-blue-300/30 bg-blue-300/5">
            <a href={confocalHref}
              className="group flex flex-1 items-center gap-3 rounded-t-2xl py-3 pl-3 pr-4 font-semibold text-blue-100 transition-colors hover:bg-blue-300/10 focus-visible:outline-blue-200">
              <svg aria-hidden="true" width="64" height="64" viewBox="0 0 64 64" shapeRendering="crispEdges" className="w-12 shrink-0 md:w-16">
              <path fill="#fcd34d" d="M8 14h2v4h4v2h-4v4H8v-4H4v-2h4zM50 4h2v4h4v2h-4v4h-2v-4h-4V8h4z"/>
              <path fill="#78d9cb" d="M32 18h12v2h6v4h4v6h2v12h-2v6h-4v4h-8v4H28v-8h12v-2h4v-4h2V30h-2v-2h-4v-2h-8z"/>
              <path fill="#338f95" d="M54 30h2v12h-2v6h-4v4h-8v4h-8v-4h6v-2h8v-4h4v-6h2z"/>
              <path fill="#c4b5fd" d="M14 42h26v4H14zM18 54h32v2h4v4H14v-4h4z"/>
              <path fill="#4b437c" d="M14 46h26v2H14zm0 14h40v2H14z"/>
              <path fill="#effefa" d="M20 12h16v20H20zM18 10h20v4H18z"/>
              <path fill="#b2e8e1" d="M30 14h6v18h-6zM22 32h12v4H22z"/>
              <path fill="#87eed5" d="M24 6h8v4h-8zM22 4h12v4H22zM18 30h20v4H18z"/>
              <path fill="#f9ce79" d="M26 36h4v4h-4zM40 20h8v2h2v8h-2v2h-8v-2h-2v-8h2z"/>
              <path fill="#453862" d="M42 24h4v4h-4z"/>
              </svg>
              <span>
                <span className="flex flex-wrap items-center gap-2">
                  <span lang="en">Confocal Lab</span>
                  <span className="rounded-full border border-blue-300/30 bg-blue-300/10 px-2 py-0.5 text-xs font-medium text-blue-200">{ko ? "베타" : "Beta"}</span>
                </span>
                <span className="mt-0.5 block text-xs font-normal leading-5 text-zinc-300">{ko ? "ZEN Blue · LAS X 공초점 실습" : "ZEN Blue · LAS X · Korean tutorial"}</span>
                <span lang="en" className="block text-xs font-normal leading-5 text-blue-200">Z-Stack · Tile Scan</span>
              </span>
              <span aria-hidden="true" className="ml-auto text-blue-300 group-hover:text-white">→</span>
            </a>
            <a href="#reviews-confocal-lab"
              className="flex min-h-11 flex-wrap items-center justify-between gap-x-2 rounded-b-2xl border-t border-blue-300/15 px-4 py-2 text-sm font-medium text-blue-200 hover:bg-blue-300/10 hover:text-white focus-visible:outline-blue-200 [&>div]:mt-0">
              <AverageRating reviews={reviews.posts} slug="confocal-lab" locale={locale} />
              <span className="ml-auto underline decoration-blue-300/50 underline-offset-4">{ko ? "게임 후기 보기" : "Game reviews"}<span className="sr-only"> (Confocal Lab)</span></span>
            </a>
          </div>
        </div>
      </section>
      <div className="gift mx-auto mt-4 grid max-w-sm">
        <a
          href={shopHref}
          className="group inline-flex items-center gap-3 rounded-2xl border border-violet-400/30 bg-violet-400/5 py-2 pl-3 pr-5 font-semibold text-violet-100 transition-colors hover:border-violet-300 hover:bg-violet-400/10 focus-visible:outline-violet-300"
        >
          <svg aria-hidden="true" width="64" height="64" viewBox="0 0 64 64" shapeRendering="crispEdges">
            <path fill="#fcd34d" d="M6 20h2v4h4v2H8v4H6v-4H2v-2h4zM54 4h2v2h2v2h-2v2h-2V8h-2V6h2z" />
            <path fill="#a78bfa" d="M14 26h36l4 8H10z" />
            <path fill="#ede9fe" d="M14 10h4V8h8v2h2v6h8v-6h2V8h8v2h4v12h-4v4h-2v10H20V26h-2v-4h-4z" />
            <path fill="#fda4af" d="M18 12h6v6h-4v2h-2zM40 12h6v8h-2v-2h-4z" />
            <path fill="#faf5ff" d="M24 16h16v4h4v4h2v12H18V24h2v-4h4z" />
            <path fill="#271933" d="M24 22h4v6h-4zM36 22h4v6h-4zM30 28h4v2h-4z" />
            <path fill="#fda4af" d="M20 28h6v2h-6zM38 28h6v2h-6z" />
            <path fill="#c4b5fd" d="M12 32h40v14h2v10h-2v2H12v-2h-2V46h2z" />
            <path fill="#a78bfa" d="M48 32h4v14h2v10h-2v2H12v-2h36z" />
            <path fill="#fff7ed" d="M20 32h8v4h-2v2h-4v-2h-2zM36 32h8v4h-2v2h-4v-2h-2z" />
            <path fill="#6d28d9" d="M20 40h4v6h2v2h12v-2h2v-6h4v8h-2v2h-4v2H26v-2h-4v-2h-2z" />
          </svg>
          {ko ? "굿즈샵" : "Gift Shop"}
          <span aria-hidden="true" className="ml-auto text-violet-300 group-hover:text-white">↗</span>
        </a>
      </div>
      </div>
      </div>
      <Community locale={locale} reviews={reviews} />
      <StairWidget widget={widget} locale={locale} />
      <RecentCommits locale={locale} />
      <footer className="flex flex-wrap items-center justify-between gap-x-6 border-t border-zinc-800 py-4 text-sm text-zinc-400">
        <p>© {new Date().getUTCFullYear()} Hellomymouse</p>
        <div className="flex flex-wrap gap-x-5 text-zinc-300 [&>a]:py-3 [&>a]:underline-offset-4 [&>a:hover]:text-violet-300 [&>a:hover]:underline">
          <a href={`mailto:${contactEmail}`}>{contactEmail}</a>
          <a href="https://www.threads.com/@hellomymouse.official" target="_blank" rel="noopener noreferrer" className="inline-flex flex-wrap items-center gap-x-2">
            <span className="text-violet-300">{ko ? "공식 Threads" : "Official Threads"}</span>
            <span>@hellomymouse.official</span>
          </a>
          <a href="https://www.threads.com/@hellomymouse" target="_blank" rel="noopener noreferrer">@hellomymouse</a>
          <Link href={ko ? "/privacy" : "/en/privacy"}>{ko ? "개인정보 처리방침" : "Privacy"}</Link>
        </div>
      </footer>
    </main>
  );
}
