import costs from "./report-costs.json";
import { estimateReport, formatEstimate, type Tool } from "./reportCost";

const sources = {
  claude: "https://platform.claude.com/docs/en/about-claude/pricing",
  openai: "https://developers.openai.com/api/docs/pricing",
  gemini: "https://ai.google.dev/gemini-api/docs/pricing",
  openrouter: "https://openrouter.ai/openrouter/free",
};

export default function PriceGuide({ provider, model, locale, tool, lab = 0, refs = 0 }: {
  provider: keyof typeof sources;
  model: string;
  locale: "ko" | "en";
  tool: Tool;
  lab?: number;
  refs?: number;
}) {
  const ko = locale === "ko";
  const picked = lab > 0;
  const estimate = (count: number) => estimateReport(model, tool, count, refs);
  const selected = estimate(picked ? lab : 1);
  const free = selected?.high === 0;
  const label = ko ? "보고서 1회 예상 비용" : "Estimated cost per report";
  const papers = (n: number) => ko ? n + "편" : n + (n === 1 ? " paper" : " papers");
  return (
    <details className="group mt-2 text-xs">
      <summary className="flex w-fit cursor-pointer list-none flex-wrap items-center gap-x-1.5 gap-y-1 py-1 text-zinc-400 hover:text-violet-200 group-open:text-violet-300">
        <span aria-hidden className="grid size-4 place-items-center rounded-full border border-current text-[10px] opacity-70">?</span>
        {label}
        {(picked || free) && <strong aria-live="polite" className="text-violet-200 tabular-nums">
          {formatEstimate(selected, locale)}
        </strong>}
      </summary>
      <div className="mt-2 space-y-2 rounded-lg border border-zinc-700 bg-zinc-950/80 p-3 leading-relaxed text-zinc-300">
        <p className="break-words font-medium text-zinc-100">{tool === "handbook" ? "Research Starter Kit" : "Hypothesis Maker"} · {model}</p>
        {picked ? (
          <p>{ko ? `연구실 ${papers(lab)} + 외부 ${papers(refs)} · 총 ${papers(lab + refs)}`
            : `${lab} lab + ${refs} external · ${papers(lab + refs)} total`}</p>
        ) : !free && (
          <table className="w-full text-right tabular-nums">
            <thead className="text-zinc-400">
              <tr><th scope="col" className="text-left">{ko ? "연구실 논문" : "Lab papers"}</th>
                <th scope="col">{ko ? "예상 총액" : "Estimated total"}</th></tr>
            </thead>
            <tbody>
              {[1, 5, 10].map(n => (
                <tr key={n} className="border-t border-zinc-800">
                  <th scope="row" className="py-1 text-left font-normal">{papers(n)}</th>
                  <td className="text-violet-200">{formatEstimate(estimate(n), locale)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {free ? <p>{ko
          ? "무료 모델도 OpenRouter API 키가 필요합니다. 분당·일일 사용 한도에 도달하면 분석이 중단될 수 있어요."
          : "Free models require an OpenRouter key. Per-minute or daily limits can interrupt analysis."}</p> : <>
          <p>{ko
            ? "키 확인과 프로젝트 탐색 각 1회, 논문별 분석, " + (tool === "handbook" ? "주제·개념·도구 해설과 연습 구성" : "가설 7개와 근거 정리") + "까지 포함한 총액입니다. Word 변환은 무료입니다."
            : "Includes one key check, one project scan, analysis of each paper and " + (tool === "handbook" ? "the overview, concepts, methods and exercises." : "seven hypotheses with supporting evidence.") + " Word export is free."}</p>
          <p>{ko
            ? "영문 논문 한 편에서 약 6천~2만 4천 자를 읽는 두 예시를 계산했습니다. 실제 비용은 분량, 응답 길이, 추론과 재시도에 따라 범위를 벗어날 수 있어요."
            : "Two examples assume about 6,000–24,000 characters per English paper. Text length, output, reasoning and retries can put the actual charge outside this range."}</p>
          {provider === "gemini" && <p>{ko
            ? "유료 요금 기준입니다. 무료 등급이 적용되는 모델은 해당 한도 내에서 0원입니다."
            : "Estimates use paid rates. Eligible models can cost $0 within the free tier."}</p>}
          <p className="text-zinc-400">{ko
            ? `환산 예시 1달러 = ${costs.krwPerUsd.toLocaleString("ko-KR")}원 · 요금 확인 ${costs.asOf}`
            : `USD · Rates checked ${costs.asOf}`}</p>
        </>}
        <a href={sources[provider]} target="_blank" rel="noopener noreferrer" className="inline-block text-violet-300 underline">
          {ko ? "제공사 요금과 조건 ↗" : "Provider rates and terms ↗"}
        </a>
      </div>
    </details>
  );
}
