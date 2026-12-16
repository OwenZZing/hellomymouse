"use client";

import Link from "next/link";
import BrainInSquares from "../BrainInSquares";
import { useEffect, useState } from "react";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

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
      <span className="text-zinc-500 text-xs">({count} {count === 1 ? "rating" : "ratings"} across both tools)</span>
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
      <span className="text-violet-400 font-semibold">{count.toLocaleString("en-US")}</span>{" "}
      {count === 1 ? "report" : "reports"} generated across both tools
    </p>
  );
}

const tools = [
  {
    slug: "hypothesis-maker",
    name: "Research Starter Kit",
    description:
      "A Personalized Research Onboarding Guide for New Graduate Students. Turn your lab’s papers into Your Lab Handbook. Pick your first paper in Chapter 00, then use the contents to find concepts, methods and tools as you read.",
    tags: ["Claude / GPT / Gemini / OpenRouter", "Excerpts and PDF pages", "One Word document"],
    status: "live",
  },
  {
    slug: "hypotheses",
    name: "Hypothesis Maker",
    description:
      "Turn open questions from your reading into seven research hypotheses. Choose a project to focus on and compare the evidence and potential impact of each idea in a Word report.",
    tags: ["Claude / GPT / Gemini / OpenRouter", "7 hypotheses · Impact ratings", "Word report"],
    status: "live",
  },
  {
    slug: "surgery-trainer",
    name: "Mouse Stereotaxic Trainer",
    description:
      "Practice mouse stereotaxic surgery in a simulator without using live animals. Get feedback on coordinate checks, aseptic technique, animal welfare monitoring, and recovery records.",
    tags: ["Simulation", "Neuroscience", "Korean / English"],
    status: "beta",
  },
  {
    slug: "figurelab",
    name: "FigureLab",
    description:
      "Edit data tables and plot group differences or changes over time. Choose a color palette and export your figures as SVG or PNG files. Your data stays in your browser. This beta is in Korean and does not yet support statistical tests.",
    tags: ["Group comparisons", "Time series", "SVG / PNG", "Local processing"],
    status: "beta",
  },
];

interface Commit {
  sha: string;
  commit: { message: string; author: { date: string } };
  files?: { filename: string }[];
}

function timeAgo(dateStr: string) {
  const diff = (Date.now() - new Date(dateStr).getTime()) / 1000;
  if (diff < 60) return `${Math.floor(diff)}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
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
        Recent commits
      </p>
      <div className="space-y-2">
        {commits.map((c) => (
          <div key={c.sha} className="flex items-baseline gap-3 font-mono text-xs">
            <span className="text-zinc-600 w-16 shrink-0">{timeAgo(c.commit.author.date)}</span>
            <span className="text-violet-500">{commitToolName(c)}</span>
            <span className="text-zinc-500 truncate">{c.commit.message.split("\n")[0]}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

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
      fetch(`${API_URL}/api/widget/view`, { method: "POST" })
        .then((r) => r.json())
        .then((d) => {
          sessionStorage.setItem(key, "1");
          apply(d);
        })
        .catch(() => {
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
        🐭 Floors climbed today{" "}
        <span className="text-zinc-100 font-bold">
          {stairs === null ? "-" : stairs === 0 ? "still 0 🥲" : stairs}
        </span>
        {views !== null && views > 0 && (
          <span className="text-zinc-600">
            {"  ·  "}
            <span className="text-zinc-400">👀 {views.toLocaleString("en-US")} {views === 1 ? "view" : "views"}</span>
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
          {pressed ? "✓ Cheer sent!" : "Keep climbing, Doc! 🔔"}
        </button>
        <span className="text-xs text-zinc-600 font-mono">{buttonCount} {buttonCount === 1 ? "cheer" : "cheers"}</span>
      </div>
    </div>
  );
}

export default function HomeEN() {
  return (
    <main className="max-w-4xl mx-auto px-6 py-6">
      {/* Hero */}
      <section className="mb-4">
        <div className="flex items-center justify-between">
          <p className="text-violet-400 font-mono text-sm mb-1 tracking-widest uppercase">
            hellomymouse.com
          </p>
          <Link
            href="/"
            className="text-xs font-mono text-zinc-600 hover:text-violet-400 transition-colors border border-zinc-800 hover:border-violet-500/40 px-2 py-1 rounded"
          >
            한국어
          </Link>
        </div>
        <h1 className="text-[min(11vw,3rem)] leading-none font-bold text-zinc-100 mb-1 tracking-tight">Hellomymouse</h1>
        <p className="text-xl text-zinc-400 mb-2">Kyungri Kim · Ph.D. in Neuroscience</p>
        <p className="text-zinc-500 max-w-xl leading-relaxed">
          I share tools I’ve built for my own research. I hope they help you in grad school.
        </p>
        <p className="text-amber-400 font-mono text-sm mt-1 italic">
          Ruptis Claustris, Scientia Omnibus
          <span className="text-amber-500 not-italic ml-2">— Breaking down barriers. Knowledge for all.</span>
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

      <div className="h-px bg-zinc-800 mb-4" />

      <StairWidget />
      <RecentCommits />

      <div className="h-px bg-zinc-800 mb-4" />

      {/* Tools */}
      <section>
        <h2 className="text-xs font-mono text-zinc-500 uppercase tracking-widest mb-3">Research tools</h2>
        <div className="grid gap-4">
          {tools.map((tool, i) =>
            tool.slug ? (
              <Link
                key={i}
                href={tool.slug === "figurelab" ? "/tools/figurelab/index.html" : `/en/tools/${tool.slug}`}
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
                    {tool.status === "live" ? "live" : tool.status === "beta" ? "beta" : "under construction"}
                  </span>
                </div>
                <p className="text-zinc-400 text-sm leading-relaxed mb-4">{tool.description}</p>
                <div className="flex items-center gap-3 flex-wrap">
                  <div className="flex gap-2 flex-wrap">
                    {tool.tags.map((tag) => (
                      <span key={tag} className="text-xs px-2 py-1 rounded-md bg-zinc-800 text-zinc-500">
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
                    soon
                  </span>
                </div>
                <p className="text-zinc-600 text-sm">{tool.description}</p>
              </div>
            )
          )}
        </div>
      </section>

      <BrainInSquares locale="en" />

      <footer className="mt-6 pt-4 border-t border-zinc-800">
        <p className="text-zinc-600 text-sm font-mono">
          © {new Date().getFullYear()} Hellomymouse
        </p>
      </footer>
    </main>
  );
}
