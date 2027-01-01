type Locale = "ko" | "en";

export function GettingStarted({ locale, tool }: { locale: Locale; tool: "handbook" | "hypotheses" }) {
  const ko = locale === "ko";
  const steps = ko
    ? ["개인 API 키 발급", "논문 선택과 비용 확인", "Word 문서 받기"]
    : ["Get an API key", "Pick papers and check costs", "Download Word file"];
  return (
    <div className="rt-guide mt-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <a href={`/samples/${tool}-${locale}.docx`} download
          className="inline-flex min-h-10 items-center text-balance gap-2 rounded-lg border border-violet-400/50 bg-violet-500/10 px-3 py-2 text-sm font-medium text-violet-200 hover:bg-violet-500/20">
          <svg aria-hidden="true" className="size-4" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7">
            <path d="M10 2v10m-4-4 4 4 4-4M3 12v5h14v-5" />
          </svg>
          {ko ? "무료 예시" : "Free sample"}
        </a>
        <ReviewLink locale={locale} tool={tool} />
      </div>
      <ol aria-label={ko ? "시작 가이드" : "Getting started"}
        className="mt-4 grid grid-cols-3 gap-3 text-xs leading-relaxed text-zinc-300">
        {steps.map((step, i) => (
          <li key={step} className="break-keep text-balance border-t border-zinc-700 pt-2 sm:flex sm:items-baseline sm:gap-2">
            <span aria-hidden="true" className="block font-mono text-violet-300">0{i + 1}</span>
            {step}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function ReviewLink({ locale, tool }: { locale: Locale; tool: "handbook" | "hypotheses" }) {
  const ko = locale === "ko";
  return (
    <a href={`${ko ? "/" : "/en"}#reviews-${tool}-write`} target="_blank" rel="noopener noreferrer"
      className="inline-flex min-h-10 items-center gap-1 rounded text-sm font-medium text-violet-300 hover:text-violet-200 hover:underline underline-offset-4">
      {ko ? "후기 남기기" : "Leave a review"}
      <span aria-hidden="true">↗</span>
      <span className="sr-only">{ko ? " (새 탭)" : " (opens in a new tab)"}</span>
    </a>
  );
}

export function PrivacyLink({ locale }: { locale: Locale }) {
  return (
    <a href={locale === "ko" ? "/privacy" : "/en/privacy"} target="_blank" rel="noopener noreferrer"
      className="text-violet-300 underline underline-offset-4 hover:text-violet-200">
      {locale === "ko" ? "개인정보 처리 안내 ↗" : "Privacy notice ↗"}
    </a>
  );
}

export function UploadPrivacy({ locale }: { locale: Locale }) {
  const ko = locale === "ko";
  return (
    <aside className="space-y-2 rounded-xl border border-zinc-700 p-4 text-xs leading-relaxed text-zinc-300">
      <p className="text-sm font-medium text-zinc-100">{ko ? "올리기 전에" : "Before uploading"}</p>
      <p>{ko
        ? "공개됐거나 외부 AI 분석이 허용된 논문만 올려 주세요. 서버에서 PDF를 처리한 뒤 발췌문과 입력 내용을 선택한 AI 제공사에 보냅니다."
        : "Only upload public papers or materials approved for external AI analysis. The server processes your PDFs and sends excerpts and your inputs to the AI provider you select."}</p>
      <p>{ko
        ? "마지막 사용 후 6시간이 지나면 서버에서 임시 자료를 정리합니다. 보고서 작업이 있으면 원본과 결과는 작업을 마지막으로 사용한 뒤 24시간이 지나면 정리합니다."
        : "The server clears inactive uploads after 6 hours. If you start a report, it keeps the papers and results for 24 hours after your last activity on that report."}</p>
      <p>{ko
        ? "오류 발생 시각, 제공사·모델, 논문 수, 실패 단계와 오류 유형은 Google Sheets에 자동 기록됩니다."
        : "On failure, we automatically record the time, provider, model, paper count, stage and error type in Google Sheets."}{" "}
        <PrivacyLink locale={locale} />
      </p>
    </aside>
  );
}

type Choice<T extends string> = {
  title: string;
  name: string;
  choices: readonly T[];
  selected: T;
  label: (value: T, index: number) => string;
  onChange: (value: T) => void;
  disabled: boolean;
};

function ProviderLabel({ text }: { text: string }) {
  const split = text.indexOf(" (");
  if (split < 0) return <span>{text}</span>;
  return <span>{text.slice(0, split)}<span className="rt-provider-detail">{text.slice(split)}</span></span>;
}

export function ChoiceGroup<T extends string>({ title, name, choices, selected, label, onChange, disabled }: Choice<T>) {
  const providers = name === "provider";
  return (
    <fieldset className={providers ? "rt-providers" : "rt-levels"} disabled={disabled}>
      <legend className="mb-3 text-sm text-zinc-300">{title}</legend>
      <div className={providers ? "grid grid-cols-2 gap-2 sm:grid-cols-4" : "grid gap-2 sm:grid-cols-3"}>
        {choices.map((value, i) => (
          <label key={value} className="relative">
            <input type="radio" name={name} value={value} checked={value === selected}
              onChange={() => onChange(value)} className="peer sr-only" />
            <span className={`flex h-full cursor-pointer items-center justify-center rounded-lg border border-zinc-600 px-2 py-2.5 text-center font-medium text-zinc-300 transition-colors hover:border-violet-400 peer-checked:border-violet-400 peer-checked:bg-violet-500/10 peer-checked:text-violet-200 peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-violet-300 peer-disabled:cursor-not-allowed ${providers ? "text-sm" : "text-xs"}`}>
              {providers ? <ProviderLabel text={label(value, i)} /> : <span>{label(value, i)}</span>}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function ReviewRating({ locale, title, value, onChange }: {
  locale: Locale; title: string; value: number; onChange: (score: number) => void;
}) {
  const ko = locale === "ko";
  return (
    <fieldset>
      <legend className="text-xs text-zinc-300">{title}</legend>
      <div className="mt-1 flex flex-wrap items-center gap-1">
        {[1, 2, 3, 4, 5].map(n => (
          <label key={n} className="relative">
            <input type="radio" name="review-stars" value={n} checked={n === value}
              aria-label={ko ? `5점 만점에 ${n}점` : `${n} out of 5 stars`}
              onChange={() => onChange(n)} className="peer sr-only" />
            <span aria-hidden="true" className={`grid size-9 cursor-pointer place-items-center rounded text-2xl peer-focus-visible:outline-2 peer-focus-visible:outline-violet-300 ${n <= value ? "text-amber-400" : "text-zinc-400 hover:text-amber-200"}`}>
              {n <= value ? "★" : "☆"}
            </span>
          </label>
        ))}
        {value > 0 && (
          <button type="button" onClick={() => onChange(0)} className="min-h-9 px-1 text-xs text-zinc-300 underline">
            {ko ? `${value}/5 · 선택 취소` : `${value}/5 · Clear rating`}
          </button>
        )}
      </div>
    </fieldset>
  );
}
