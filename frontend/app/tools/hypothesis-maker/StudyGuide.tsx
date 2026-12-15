import { useEffect, useRef, useState } from "react";
import type { Study } from "./FailureNotice";

type Props = {
  study: Study;
  locale: "ko" | "en";
  model: string;
  apiKey: string;
  onKeyChange: (key: string) => void;
  onAction: (reflection?: { limitations: string[]; hypothesis: string }) => void;
  onReset: () => void;
  loading: boolean;
};

const field = "mt-2 block w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2.5 leading-relaxed text-zinc-100 outline-none focus:border-violet-400";
const primary = "w-full rounded-lg bg-violet-600 px-4 py-3 font-medium text-white hover:bg-violet-500 disabled:cursor-not-allowed disabled:opacity-40";

export default function StudyGuide({ study, locale, model, apiKey, onKeyChange, onAction, onReset, loading }: Props) {
  const ko = locale === "ko";
  const [limitations, setLimitations] = useState(["", "", ""]);
  const [hypothesis, setHypothesis] = useState("");
  const [editingKey, setEditingKey] = useState(!apiKey);
  const feedbackHeading = useRef<HTMLHeadingElement>(null);
  const answers = limitations.map((item) => item.trim());
  const filled = answers.filter(Boolean).map((item) => item.replace(/\s+/g, " ").toLowerCase());
  const duplicate = new Set(filled).size !== filled.length;
  const valid = filled.length === 3 && !duplicate && Boolean(hypothesis.trim());

  useEffect(() => {
    if (study.feedback) feedbackHeading.current?.focus();
  }, [study.feedback]);

  return (
    <div className="space-y-7 break-keep text-sm leading-relaxed text-zinc-300 [overflow-wrap:anywhere]">
      <section>
        <p className="mb-2 text-xs font-medium text-violet-300">{ko ? "독립적 사고 모드" : "Independent thinking mode"}</p>
        <h2 className="mb-2 text-xl font-semibold text-zinc-100">{ko ? "연구실 소개" : "Lab overview"}</h2>
        <p className="whitespace-pre-line">{study.lab_overview}</p>
        <h2 className="mb-2 mt-5 text-lg font-semibold text-zinc-100">{ko ? "배경지식" : "Background"}</h2>
        <p className="whitespace-pre-line">{study.background}</p>
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-zinc-100">{ko ? "논문별 원문 인용" : "Excerpts from the papers"}</h2>
        <div className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900/50">
          {study.papers.map((paper, index) => (
            <details key={paper.source_id} open={index === 0} className="p-4">
              <summary className="cursor-pointer text-zinc-100 marker:text-violet-400">
                <span className="mr-2 font-mono text-xs text-violet-300">{paper.source_id}</span>
                {paper.title || paper.filename}
                <span className="mt-1 block text-xs text-zinc-400">
                  {paper.is_reference ? (ko ? "참고 논문" : "Reference paper") : (ko ? "연구실 논문" : "Lab paper")}
                  {paper.title && paper.title !== paper.filename && ` · ${paper.filename}`}
                </span>
              </summary>
              {paper.quotes.map(({ quote, page }, i) => (
                <blockquote key={i} className="mt-4 border-l-2 border-violet-400/50 pl-3">
                  <p className="whitespace-pre-line break-normal">{quote}</p>
                  <cite className="mt-1 block text-xs not-italic text-violet-300">{ko ? `PDF ${page}쪽` : `PDF p. ${page}`}</cite>
                </blockquote>
              ))}
              {!paper.quotes.length && <p className="mt-3 text-xs text-zinc-400">{ko ? "확인된 인용문이 없습니다." : "No verified excerpt available."}</p>}
            </details>
          ))}
        </div>
      </section>

      {study.feedback ? (
        <section className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-5">
          <h2 ref={feedbackHeading} tabIndex={-1} className="mb-3 scroll-mt-6 text-lg font-semibold text-violet-200 outline-none">
            {ko ? "내 가설에 대한 AI 피드백" : "AI feedback on your hypothesis"}
          </h2>
          <p className="whitespace-pre-line">{study.feedback}</p>
          {valid && (
            <details className="mt-4 border-t border-violet-500/20 pt-3">
              <summary className="cursor-pointer text-violet-200">{ko ? "내가 작성한 한계점과 가설" : "My limitations and hypothesis"}</summary>
              <ol className="ml-5 mt-2 list-decimal">{answers.map((answer, i) => <li key={i}>{answer}</li>)}</ol>
              <p className="mt-2 whitespace-pre-line">{hypothesis}</p>
            </details>
          )}
        </section>
      ) : (
        <fieldset disabled={loading} className="min-w-0 space-y-4">
          <legend className="mb-2 text-lg font-semibold text-zinc-100">{ko ? "내 가설 세우기" : "Develop your hypothesis"}</legend>
          <p className="text-zinc-400">{ko
            ? "논문을 읽고 발견한 한계점 3개를 각각 적어 보세요. 그중 하나를 해결할 수 있는 가설을 자신의 말로 써 보세요."
            : "Identify three distinct limitations in the papers. In your own words, propose a hypothesis that addresses one of them."}</p>
          {limitations.map((value, i) => (
            <label key={i} className="block">
              {ko ? `한계점 ${i + 1}` : `Limitation ${i + 1}`}
              <textarea className={field} rows={2} required maxLength={2000} value={value}
                onChange={(e) => setLimitations(limitations.map((item, j) => i === j ? e.target.value : item))} />
            </label>
          ))}
          {duplicate && <p role="alert" className="text-amber-300">{ko ? "한계점 3개는 서로 달라야 합니다." : "Each limitation must be different."}</p>}
          <label className="block">
            {ko ? "나의 가설" : "My hypothesis"}
            <textarea className={field} rows={4} required maxLength={4000} value={hypothesis} onChange={(e) => setHypothesis(e.target.value)} />
          </label>
        </fieldset>
      )}

      <div className="space-y-4">
        <div className="text-xs text-zinc-400">
          <p className="mb-2 leading-relaxed">{study.feedback
            ? (ko ? "가설을 공개하면 추가 API 요금이 발생할 수 있습니다." : "Revealing the hypotheses may incur additional API charges.")
            : (ko ? "피드백을 요청하면 작성한 답변이 선택한 AI 제공사에 전송되며 API 요금이 발생할 수 있습니다."
              : "Requesting feedback sends your answers to the selected AI provider. API charges may apply.")}</p>
          <p className="font-mono">{model}</p>
          {editingKey ? (
            <label className="mt-2 block">
              {ko ? "계속하려면 같은 제공자의 API 키를 입력하세요." : "Enter an API key from the same provider to continue."}
              <input className={field} type="password" autoComplete="off" disabled={loading} value={apiKey} onChange={(e) => onKeyChange(e.target.value)} />
            </label>
          ) : (
            <button disabled={loading} onClick={() => setEditingKey(true)} className="mt-1 text-violet-300 underline">
              {ko ? "API 키 변경" : "Change API key"}
            </button>
          )}
        </div>
        {study.feedback ? (
          <>
            <p>{ko ? "여기서 마쳐도 됩니다. 공개를 선택하면 AI 가설 7개를 생성하고 Word 보고서를 다운로드합니다."
              : "You can stop here. If you choose to reveal the seven AI hypotheses, they’ll be generated and downloaded in a Word report."}</p>
            <button className={primary} disabled={loading || !apiKey.trim()} onClick={() => onAction()}>
              {loading ? (ko ? "보고서 준비 중…" : "Preparing report…") : (ko ? "AI 가설 7개 공개하기" : "Reveal 7 AI hypotheses")}
            </button>
          </>
        ) : (
          <button className={primary} disabled={loading || !apiKey.trim() || !valid} onClick={() => onAction({ limitations: answers, hypothesis: hypothesis.trim() })}>
            {loading ? (ko ? "피드백 작성 중…" : "Preparing feedback…") : (ko ? "AI 피드백 받기" : "Get AI feedback")}
          </button>
        )}
        <button className="w-full rounded-lg border border-zinc-700 py-2.5 text-zinc-400 hover:border-zinc-500" disabled={loading} onClick={onReset}>
          {ko ? "처음부터 다시" : "Start over"}
        </button>
      </div>
    </div>
  );
}
