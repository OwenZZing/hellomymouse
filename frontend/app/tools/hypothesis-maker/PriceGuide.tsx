import catalog from "./models.json";

const sources = {
  claude: "https://platform.claude.com/docs/en/about-claude/pricing",
  openai: "https://developers.openai.com/api/docs/pricing",
  gemini: "https://ai.google.dev/gemini-api/docs/pricing",
  openrouter: "https://openrouter.ai/openrouter/free",
};

type Model = { [P in keyof typeof catalog.models]: keyof typeof catalog.models[P] }[keyof typeof catalog.models];
const prices: Record<Exclude<Model, keyof typeof catalog.models.openrouter>, [number, number]> = {
  "claude-sonnet-5-5": [2, 10],
  "claude-opus-5-5": [4, 20],
  "claude-haiku-5-5": [0.10, 0.50],
  "claude-opus-4-7": [5, 25],
  "claude-sonnet-4-6": [3, 15],
  "claude-haiku-4-5-20251001": [1, 5],
  "gpt-6.1-terra": [1, 5],
  "gpt-6-luna": [0.10, 0.50],
  "gpt-6.2-sol": [2, 10],
  "gpt-6.3-astra": [8, 40],
  "gpt-5.2": [1.75, 14],
  "gpt-4o": [2.50, 10],
  "gemini-4-hydrogen": [1.50, 7.50],
  "gemini-4-neon": [3, 15],
  "gemini-4-carbon": [4, 20],
  "gemini-3.8-flash": [0.75, 3.75],
  "gemini-3.6-flash": [0.75, 3.75],
  "gemini-3.5-flash-lite": [0.30, 2.50],
  "gemini-3.1-pro-preview": [2, 12],
};

export default function PriceGuide({ provider, model, locale }: {
  provider: keyof typeof sources;
  model: string;
  locale: "ko" | "en";
}) {
  const ko = locale === "ko";
  return (
    <details className="group mt-2 text-xs">
      <summary className="flex w-fit cursor-pointer list-none items-center gap-1.5 py-1 text-zinc-400 hover:text-violet-200 group-open:text-violet-300">
        <span aria-hidden className="grid size-4 place-items-center rounded-full border border-current text-[10px] opacity-70">?</span>
        {ko ? "API 가격표" : "API pricing"}
      </summary>
      <div className="mt-2 space-y-2 rounded-lg border border-zinc-700 bg-zinc-950/80 p-3 leading-relaxed text-zinc-300">
        <p>{ko ? "텍스트 100만 토큰당 표준 요금 (USD) · 요청당 입력 10만 토큰 이하 · 2026-12-15 기준" : "Standard USD rates per million text tokens · Up to 100k input tokens per request · Dec 15, 2026"}</p>
        <table className="w-full text-right tabular-nums">
          <thead className="text-zinc-400">
            <tr><th scope="col" className="text-left">{ko ? "모델" : "Model"}</th><th scope="col">{ko ? "입력" : "Input"}</th><th scope="col">{ko ? "출력" : "Output"}</th></tr>
          </thead>
          <tbody>
            {Object.keys(catalog.models[provider]).map(id => {
              const rate = provider === "openrouter" && (id.endsWith(":free") || id === "openrouter/free")
                ? [0, 0] : prices[id as keyof typeof prices];
              return (
                <tr key={id} className={id === model ? "bg-violet-400/10 text-violet-200" : "border-t border-zinc-800"}>
                  <th scope="row" className="break-all py-1 pr-2 text-left font-normal">{id}</th>
                  <td className="pl-1">{rate ? "$" + rate[0].toFixed(2) : "–"}</td>
                  <td className="pl-1">{rate ? "$" + rate[1].toFixed(2) : "–"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {provider === "gemini" && <p>{ko
          ? "무료 등급은 적용 가능한 모델과 한도 내에서만 이용할 수 있어요. Gemini 3.8·3.6 Flash는 2027-01-01부터 입력 $1.50, 출력 $7.50입니다."
          : "Free use depends on the model and your quota. Gemini 3.8 and 3.6 Flash change to $1.50 input and $7.50 output on Jan 1, 2027."}</p>}
        <p>{ko
          ? "논문 수와 별개로 요청 횟수와 토큰 한도가 있어요. 실제 비용은 사용량과 계정별 무료 한도에 따라 달라집니다."
          : "Request and token limits apply separately from the paper count. Your bill depends on usage and any free allowance."}</p>
        <div className="flex flex-wrap gap-3 text-violet-300 underline">
          <a href={sources[provider]} target="_blank" rel="noopener noreferrer">{ko ? "제공사 최신 요금 ↗" : "Current provider rates ↗"}</a>
          {provider === "openai" && ["gpt-5.2", "gpt-4o"].map(id => (
            <a key={id} href={"https://developers.openai.com/api/docs/models/" + id} target="_blank" rel="noopener noreferrer">{id} ↗</a>
          ))}
        </div>
      </div>
    </details>
  );
}
