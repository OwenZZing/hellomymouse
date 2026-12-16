"use client";

import Link from "next/link";
import BrainInSquares from "./BrainInSquares";
import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

// ── Average rating ───────────────────────────────────────────

function AvgRating() {
  const [avg, setAvg] = useState<number | null>(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    fetch(`${API_URL}/api/reviews`)
      .then((r) => r.json())
      .then((d) => {
        const reviews = d.reviews ?? [];
        const withStars = reviews.filter((r: { stars: number }) => r.stars > 0);
        if (withStars.length > 0) {
          const sum = withStars.reduce((s: number, r: { stars: number }) => s + r.stars, 0);
          setAvg(Math.round((sum / withStars.length) * 10) / 10);
          setCount(withStars.length);
        }
      })
      .catch(() => {});
  }, []);

  if (avg === null) return null;

  return (
    <div className="flex items-center gap-1.5 mt-3">
      <span className="text-amber-400 text-sm">
        {"★".repeat(Math.round(avg))}{"☆".repeat(5 - Math.round(avg))}
      </span>
      <span className="text-zinc-400 text-sm font-medium">{avg}</span>
      <span className="text-zinc-500 text-xs">(두 도구 통합 평가 {count}건)</span>
    </div>
  );
}

function UsageCount() {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    fetch(`${API_URL}/api/widget`)
      .then((r) => r.json())
      .then((d) => setCount(d.usage_count ?? 0))
      .catch(() => {});
  }, []);

  if (count === null || count === 0) return null;

  return (
    <p className="text-xs text-zinc-500 mt-3 font-mono">
      두 도구 누적 보고서{" "}
      <span className="text-violet-400 font-semibold">{count.toLocaleString("ko-KR")}</span>건
    </p>
  );
}

// ── Tools ─────────────────────────────────────────────────────

const tools = [
  {
    slug: "hypothesis-maker",
    name: "Research Starter Kit",
    description:
      "신입 대학원생을 위한 연구실 입문 가이드. 논문 PDF로 ‘우리 연구실 사용설명서’를 만들어 보세요. 00에서 첫 논문을 고르고, 낯선 개념이나 분석 도구는 같은 문서의 목차에서 찾아보세요.",
    tags: ["Claude / GPT / Gemini / OpenRouter", "원문 발췌와 PDF 쪽수", "Word 문서 한 권"],
    status: "live",
  },
  {
    slug: "hypotheses",
    name: "Hypothesis Maker",
    description:
      "논문을 읽고 남은 질문을 연구 가설로 발전시켜 보세요. 관심 프로젝트를 고르면 관련 논문을 바탕으로 가설 7개를 제안합니다. 각 가설의 근거와 임팩트 등급을 Word 보고서에서 비교하세요.",
    tags: ["Claude / GPT / Gemini / OpenRouter", "가설 7개 · 임팩트 등급", "Word 보고서"],
    status: "live",
  },
  {
    slug: "surgery-trainer",
    name: "Mouse Stereotaxic Trainer",
    description:
      "실제 동물을 사용하지 않고 마우스 정위 수술 과정을 연습하는 교육용 시뮬레이터입니다. 좌표 확인, 무균 조작, 동물 상태 관찰, 회복 과정 기록을 평가합니다.",
    tags: ["모의 실습", "신경과학", "한국어 / 영어"],
    status: "beta",
  },
  {
    slug: "figurelab",
    name: "FigureLab",
    description:
      "데이터 표를 편집하고 그룹 간 차이나 시간에 따른 변화를 그래프로 그립니다. 논문용 색상 팔레트를 제공하며 그래프를 SVG 또는 PNG로 저장할 수 있습니다. 데이터는 브라우저에서만 처리하며, 베타 버전에서는 아직 통계 검정을 지원하지 않습니다.",
    tags: ["그룹 비교", "시계열 그래프", "SVG / PNG", "로컬 데이터 처리"],
    status: "beta",
  },
];

// ── Recent Commits ────────────────────────────────────────────

interface Commit {
  sha: string;
  commit: { message: string; author: { date: string } };
  files?: { filename: string }[];
}

function timeAgo(dateStr: string) {
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return "방금 전";
  if (diff < 3600) return `${Math.floor(diff / 60)}분 전`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}시간 전`;
  return `${Math.floor(diff / 86400)}일 전`;
}

function commitToolName(commit: Commit) {
  const paths = commit.files?.map((file) => file.filename).join(" ") ?? "";
  const message = commit.commit.message.toLowerCase();
  const source = `${paths} ${message}`;
  if (source.includes("figurelab")) return "FigureLab";
  if (source.includes("surgery-trainer") || source.includes("stereotaxic") || source.includes("surgery trainer")) {
    return "Mouse Stereotaxic Trainer";
  }
  if (source.includes("hypotheses") || source.includes("hypothesis maker")) return "Hypothesis Maker";
  if (source.includes("hypothesis-maker") || source.includes("research starter kit")) {
    return "Research Starter Kit";
  }
  return "Hellomymouse";
}

function RecentCommits() {
  const [commits, setCommits] = useState<Commit[]>([]);

  useEffect(() => {
    fetch("https://api.github.com/repos/OwenZZing/hellomymouse/commits?per_page=5")
      .then((r) => r.json())
      .then((items: Commit[]) =>
        Promise.all(
          items.map((item) =>
            fetch(`https://api.github.com/repos/OwenZZing/hellomymouse/commits/${item.sha}`)
              .then((r) => r.json())
              .catch(() => item)
          )
        )
      )
      .then(setCommits)
      .catch(() => {});
  }, []);

  if (!commits.length) return null;

  return (
    <div className="mb-4">
      <p className="text-xs font-mono text-zinc-500 uppercase tracking-widest mb-2">
        최근 커밋
      </p>
      <div className="space-y-2">
        {commits.map((c) => (
          <div key={c.sha} className="flex items-baseline gap-3 font-mono text-xs">
            <span className="text-zinc-600 w-16 shrink-0">
              {timeAgo(c.commit.author.date)}
            </span>
            <span className="text-violet-500">{commitToolName(c)}</span>
            <span className="text-zinc-500 truncate">
              {c.commit.message.split("\n")[0]}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

// ── Stair Widget ──────────────────────────────────────────────

function StairWidget() {
  const [stairs, setStairs] = useState<number | null>(null);
  const [buttonCount, setButtonCount] = useState(0);
  const [views, setViews] = useState<number | null>(null);
  const [pressed, setPressed] = useState(false);

  useEffect(() => {
    const key = "hmm_view_counted";
    const alreadyCounted = sessionStorage.getItem(key);

    type WidgetData = {
      stairs?: number;
      button_count?: number;
      view_count?: number;
    };

    const apply = (d: WidgetData) => {
      setStairs(d.stairs ?? 0);
      setButtonCount(d.button_count ?? 0);
      setViews(d.view_count ?? 0);
    };

    if (alreadyCounted) {
      fetch(`${API_URL}/api/widget`)
        .then((r) => r.json())
        .then(apply)
        .catch(() => {});
    } else {
      // First visit this session: POST increments view_count and returns
      // the full widget state in one call.
      fetch(`${API_URL}/api/widget/view`, { method: "POST" })
        .then((r) => r.json())
        .then((d) => {
          sessionStorage.setItem(key, "1");
          apply(d);
        })
        .catch(() => {
          // Fallback: at least show the current state without counting.
          fetch(`${API_URL}/api/widget`)
            .then((r) => r.json())
            .then(apply)
            .catch(() => {});
        });
    }
  }, []);

  const handlePress = async () => {
    if (pressed) return;
    setPressed(true);
    setButtonCount((n) => n + 1);
    await fetch(`${API_URL}/api/widget/button`, { method: "POST" }).catch(() => {});
  };

  return (
    <div className="mb-10 px-4 py-2.5 rounded-xl border border-zinc-800 bg-zinc-900/40 flex items-center justify-between gap-3 flex-wrap">
      <p className="text-sm text-zinc-400 font-mono">
        🐭 오늘 오른 계단{" "}
        <span className="text-zinc-100 font-bold">
          {stairs === null ? "-" : stairs === 0 ? "아직 0층 🥲" : `${stairs}층`}
        </span>
        {views !== null && views > 0 && (
          <span className="text-zinc-600">
            {"  ·  "}
            <span className="text-zinc-400">👀 조회 {views.toLocaleString("ko-KR")}회</span>
          </span>
        )}
      </p>
      <div className="flex items-center gap-2">
        <button
          onClick={handlePress}
          disabled={pressed}
          className={`px-3 py-1 rounded-lg text-xs font-medium transition-all ${
            pressed
              ? "text-violet-400 cursor-default"
              : "text-zinc-500 hover:text-violet-400 border border-zinc-700 hover:border-violet-500/40"
          }`}
        >
          {pressed ? "✓ 응원했어요" : "박사님, 운동하세요! 🔔"}
        </button>
        <span className="text-xs text-zinc-600 font-mono">응원 {buttonCount}회</span>
      </div>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────

export default function Home() {
  return (
    <main className="max-w-4xl mx-auto px-6 py-6">
      {/* Hero */}
      <section className="mb-4">
        <div className="flex items-center justify-between">
          <p className="text-violet-400 font-mono text-sm mb-1 tracking-widest uppercase">
            hellomymouse.com
          </p>
          <Link
            href="/en"
            className="text-xs font-mono text-zinc-600 hover:text-violet-400 transition-colors border border-zinc-800 hover:border-violet-500/40 px-2 py-1 rounded"
          >
            English
          </Link>
        </div>
        <h1 className="text-[min(11vw,3rem)] leading-none font-bold text-zinc-100 mb-1 tracking-tight">
          Hellomymouse
        </h1>
        <p className="text-xl text-zinc-400 mb-2">Kyungri Kim · Ph.D. in Neuroscience</p>
        <p className="text-zinc-500 max-w-xl leading-relaxed break-keep">
          연구하면서 직접 만든 도구들을 공유합니다. 대학원 생활에 도움이 되면 좋겠어요.
        </p>
        <p className="text-amber-400 font-mono text-sm mt-1 italic">
          Ruptis Claustris, Scientia Omnibus
          <span className="text-amber-500 not-italic ml-2 break-keep">— 장벽을 허물고, 지식을 모두에게</span>
        </p>
        <div className="mt-2 flex flex-col gap-1 min-[360px]:flex-row min-[360px]:gap-4">
          <a
            href="mailto:kby930@gmail.com"
            className="text-sm text-zinc-500 hover:text-violet-400 transition-colors font-mono"
          >
            kby930@gmail.com
          </a>
          <span className="hidden text-zinc-700 min-[360px]:inline">·</span>
          <a
            href="https://www.threads.com/@hellomymouse"
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-zinc-500 hover:text-violet-400 transition-colors font-mono"
          >
            @hellomymouse
          </a>
        </div>
      </section>

      {/* Divider */}
      <div className="h-px bg-zinc-800 mb-4" />

      {/* Stair Widget */}
      <StairWidget />

      {/* Recent Commits */}
      <RecentCommits />

      {/* Divider */}
      <div className="h-px bg-zinc-800 mb-4" />

      {/* Tools */}
      <section>
        <h2 className="text-xs font-mono text-zinc-500 uppercase tracking-widest mb-3">
          연구 도구
        </h2>
        <div className="grid gap-4">
          {tools.map((tool, i) =>
            tool.slug ? (
              <Link
                key={i}
                href={tool.slug === "figurelab" ? "/tools/figurelab/index.html" : `/tools/${tool.slug}`}
                target={tool.slug === "figurelab" ? "_blank" : undefined}
                rel={tool.slug === "figurelab" ? "noopener noreferrer" : undefined}
                prefetch={tool.slug === "figurelab" ? false : undefined}
                className={`group block p-6 rounded-xl border transition-all duration-200 ${
                  tool.status === "live"
                    ? "border-zinc-800 bg-zinc-900/50 hover:border-violet-500/50 hover:bg-zinc-900"
                    : "border-zinc-800/70 bg-zinc-900/25 hover:border-amber-500/40 hover:bg-zinc-900/40"
                }`}
              >
                <div className="flex items-start justify-between mb-3">
                  <h3 className="text-lg font-semibold text-zinc-100 group-hover:text-violet-300 transition-colors">
                    {tool.name}
                  </h3>
                  <span
                    className={`shrink-0 text-xs font-mono px-2 py-1 rounded-full border ${
                      tool.status === "live"
                        ? "bg-violet-500/10 text-violet-400 border-violet-500/20"
                        : "bg-amber-500/10 text-amber-400 border-amber-500/20"
                    }`}
                  >
                    {tool.status === "live" ? "사용 가능" : tool.status === "beta" ? "베타" : "준비 중"}
                  </span>
                </div>
                <p className="text-zinc-400 text-sm leading-relaxed break-keep mb-4">
                  {tool.description}
                </p>
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex gap-2 flex-wrap">
                    {tool.tags.map((tag) => (
                      <span
                        key={tag}
                        className="text-xs px-2 py-1 rounded-md bg-zinc-800 text-zinc-500"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  {tool.slug === "hypothesis-maker" && <AvgRating />}
                </div>
                {tool.slug === "hypothesis-maker" && <UsageCount />}
              </Link>
            ) : (
              <div
                key={i}
                className="p-6 rounded-xl border border-zinc-800/50 bg-zinc-900/20 opacity-40"
              >
                <div className="flex items-start justify-between mb-3">
                  <h3 className="text-lg font-semibold text-zinc-500">{tool.name}</h3>
                  <span className="text-xs font-mono px-2 py-1 rounded-full bg-zinc-800 text-zinc-600 border border-zinc-700">
                    출시 예정
                  </span>
                </div>
                <p className="text-zinc-600 text-sm">{tool.description}</p>
              </div>
            )
          )}
        </div>
      </section>

      <BrainInSquares locale="ko" />

      {/* Footer */}
      <footer className="mt-6 pt-4 border-t border-zinc-800">
        <p className="text-zinc-600 text-sm font-mono">
          © {new Date().getFullYear()} Hellomymouse
        </p>
      </footer>
    </main>
  );
}
