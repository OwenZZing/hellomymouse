import { reasonCode, reasonText, type AnalysisWarning, type HandbookChapter, type HandbookFile, type JobStatus } from "./FailureNotice";

const titles = {
  ko: {
    "00": "참고 문헌",
    "01": "연구실의 연구 흐름과 프로젝트",
    "02": "배경지식과 용어",
    "03": "연구 방법과 분석 도구",
    "04": "논문 읽기 길라잡이",
  },
  en: {
    "00": "References",
    "01": "Lab Research and Projects",
    "02": "Concepts and Terms",
    "03": "Methods and Tools",
    "04": "Paper Reading Guide",
  },
};

export type DownloadTarget = { id: HandbookFile["id"] | "zip"; filename: string };

export function hasLegacyIntro(chapters?: HandbookChapter[]) {
  return chapters?.[0]?.id === "00";
}

function isMissingPaper(warning: AnalysisWarning): warning is AnalysisWarning & { paper: number } {
  return warning.stage === "paper" && Number.isInteger(warning.paper) && (warning.paper ?? 0) > 0
    && warning.reason !== "partial_excerpt" && warning.reason !== "unreadable_pages";
}

export function hasMissingPapers(warnings: AnalysisWarning[] = []) {
  return warnings.some(isMissingPaper);
}

export function downloadParams(session: string, target?: DownloadTarget) {
  const params = new URLSearchParams({ session });
  if (target) params.set("file", target.id);
  return params;
}

export function retryPlan(result: JobStatus) {
  const legacyZip = result.files?.some(file => file.id === "handbook" || file.id === "hypotheses") ? undefined : result.zip;
  const needsKey = !!(result.needs_api || result.files?.some(file => file.needs_api)
    || result.chapters?.some(chapter => chapter.needs_api) || legacyZip?.needs_api);
  if (result.status === "error" && result.needs_api !== undefined && result.error !== "pdf_unreadable") {
    return { needsKey };
  }
  if (result.status !== "done") return;
  const failed = result.files?.find(file => file.status === "failed");
  if (failed) return { needsKey, issue: { stage: "report", reason: reasonCode(failed.error) } };
  const missing = result.chapters?.find(chapter => chapter.status === "failed");
  if (missing) return { needsKey, issue: { stage: "chapter_" + missing.id, reason: reasonCode(missing.error || "analysis_failed") } };
  if (legacyZip?.status === "failed") {
    return { needsKey, issue: { stage: "zip", reason: reasonCode(legacyZip.error || "zip_failed") } };
  }
  if (needsKey) {
    const warning = result.warnings?.find(item => !["partial_excerpt", "unreadable_pages", "pdf_unreadable", "partial_methods"].includes(item.reason));
    return { needsKey, issue: { stage: warning?.stage || "paper", reason: reasonCode(warning?.reason) } };
  }
}

type Props = {
  files: HandbookFile[];
  chapters?: HandbookChapter[];
  warnings?: AnalysisWarning[];
  totalPapers?: number;
  paperNames?: string[];
  canRetry?: boolean;
  zip?: JobStatus["zip"];
  updating?: boolean;
  locale: "ko" | "en";
  onDownload: (target: DownloadTarget) => void;
};

function PaperNotice({ warnings = [], totalPapers, paperNames, canRetry, locale, files, chapters }: Props) {
  const ko = locale === "ko";
  const gaps = warnings.filter(isMissingPaper);
  const numbers = [...new Set(gaps.map(item => item.paper))].sort((a, b) => a - b);
  const unreadable = new Set(gaps.filter(item => item.reason === "pdf_unreadable").map(item => item.paper));
  const numbered = files.some(file => file.id === "handbook") && chapters?.length && !hasLegacyIntro(chapters);
  const total = totalPapers && totalPapers >= numbers[numbers.length - 1] ? totalPapers : undefined;
  return (
    <div role="status" className="space-y-2 rounded-lg border border-amber-300/30 bg-amber-300/5 p-3 text-sm leading-relaxed text-amber-100">
      <p className="font-semibold">
        {ko
          ? `논문 ${total ? total + "편 중 " : ""}${numbers.length}편을 분석하지 못했습니다.`
          : `We couldn’t analyze ${numbers.length}${total ? " of " + total : ""} ${(total ?? numbers.length) === 1 ? "paper" : "papers"}.`}
      </p>
      <p className="break-words">
        {ko ? "업로드 순서" : "Upload order"} · {numbers.map(n => {
          const label = numbered ? `[${n}]` : "P" + String(n).padStart(2, "0");
          const name = paperNames?.[n - 1];
          return [label, name, unreadable.has(n) && (ko ? "(읽기 불가)" : "(unreadable)")].filter(Boolean).join(" ");
        }).join(", ")}
      </p>
      {unreadable.size > 0 && (
        <p>{ko ? "읽을 수 없는 PDF는 텍스트 선택이 가능한 파일로 교체해 새로 분석하세요."
          : "For unreadable PDFs, start a new analysis with files that have selectable text."}</p>
      )}
      {canRetry && numbers.length > unreadable.size && (
        <p>{ko ? "아래에서 실패한 분석을 다시 시도할 수 있습니다."
          : "You can retry failed analyses below."}</p>
      )}
    </div>
  );
}

function PreviousDownloads({ files, zip, locale, onDownload }: Props) {
  const ko = locale === "ko";
  const previous: (DownloadTarget & Pick<HandbookFile, "status" | "error">)[] = [...files];
  if (zip) previous.push({ ...zip, id: "zip" });
  return (
    <section className="mb-6 space-y-3 rounded-xl border border-zinc-700 p-4">
      <h2 className="font-semibold text-zinc-100">{ko ? "이전 버전의 사용설명서" : "Previous handbook edition"}</h2>
      {previous.map(item => item.status === "ready" ? (
        <button key={item.id} onClick={() => onDownload(item)} className="block break-all text-left text-sm text-violet-200 underline">
          {ko ? "다운로드 " : "Download "}{item.filename}
        </button>
      ) : (
        <p key={item.id} className="break-words text-sm text-amber-200">
          {item.filename} · {item.status === "failed" ? reasonText(item.error, locale) : (ko ? "준비 중" : "Pending")}
        </p>
      ))}
      {previous.some(item => item.status === "failed") && (
        <p className="text-sm text-zinc-300">{ko ? "다시 만들면 한 권의 Word 문서로 받게 됩니다." : "Retrying will create a single Word document."}</p>
      )}
    </section>
  );
}

export default function HandbookFiles(props: Props) {
  const { files, locale, onDownload, updating } = props;
  const report = files.find(file => file.id === "handbook" || file.id === "hypotheses");
  if (!report) return <PreviousDownloads {...props} />;

  const ko = locale === "ko";
  const hypotheses = report.id === "hypotheses";
  const chapters = hypotheses ? [] : props.chapters ?? [];
  const ready = report.status === "ready";
  const papersMissing = hasMissingPapers(props.warnings);
  const legacy = hasLegacyIntro(chapters);
  const chapterLabel = (id: HandbookChapter["id"]) => {
    if (legacy) {
      if (id === "00") return ko ? "먼저 읽을 논문과 핵심 개념" : "First Papers and Key Concepts";
      if (id === "01") return ko ? "연구실과 프로젝트" : "Lab and Projects";
      if (id === "04") return ko ? "논문 읽기와 연습" : "Reading and Practice";
    }
    return titles[locale][id];
  };
  const missing = chapters.filter(item => item.status === "failed").map(item => chapterLabel(item.id));
  const conceptsReady = !legacy && chapters.some(item => item.id === "02" && item.status === "ready");
  const backgroundMissing = conceptsReady && props.warnings?.some(item => item.stage === "foundations");
  const methodsMissing = props.warnings?.some(item => item.reason === "partial_methods");
  const referencesReady = chapters.some(item => item.id === "00" && item.status === "ready");
  return (
    <section className="mb-6 space-y-4 rounded-xl border border-violet-500/40 bg-violet-500/5 p-5">
      <h2 className="text-xl font-semibold text-zinc-100">
        {hypotheses ? (ko ? "가설 보고서" : "Hypothesis Report") : (ko ? "우리 연구실 사용설명서" : "Your Lab Handbook")}
      </h2>
      {ready && !updating && papersMissing && <PaperNotice {...props} />}
      {hypotheses && ready && !updating && !papersMissing && (
        <p className="text-sm leading-relaxed text-violet-200">
          {ko
            ? "Word 보고서에서 가설 H1~H7의 근거와 임팩트 등급을 비교해 보세요. 별점은 각 아이디어의 잠재적인 연구 영향을 나타냅니다."
            : "Compare the evidence and impact ratings for H1–H7 in the Word report. Stars indicate each idea’s potential research impact."}
        </p>
      )}
      {ready && !updating && backgroundMissing && (
        <p role="status" className="text-sm leading-relaxed text-amber-200">
          {ko ? "배경지식 장에 선수 개념이나 결과 해석이 일부 빠졌어요. 실패한 항목을 다시 시도하면 보완할 수 있습니다."
            : "Some prerequisites or explanations of results are missing. Retry the failed steps to complete the chapter."}
        </p>
      )}
      {ready && !updating && !papersMissing && conceptsReady && !backgroundMissing && (
        <p className="text-sm text-violet-200">
          {ko ? "서론에서는 연구실의 핵심 질문과 그 질문이 중요한 이유를 소개합니다. ‘배경지식과 용어’에서는 연구진이 각 개념을 어떻게 정의하거나 측정했는지 먼저 짚고, 그 의미를 예와 함께 풀이합니다."
            : "The introduction explains what the lab studies and why it matters. The Concepts and Terms chapter shows how researchers define or measure each concept, then illustrates its meaning with examples."}
          {referencesReady && (ko ? " 본문의 [1] 같은 번호는 맨 뒤 ‘참고 문헌’과 연결됩니다."
            : " Numbers such as [1] point to the references at the end.")}
        </p>
      )}
      {ready && updating && (
        <p role="status" className="text-sm leading-relaxed text-violet-200">
          {ko ? "지금은 기존 문서를 받을 수 있어요. 작업이 끝나면 최신 문서를 다시 받으세요."
            : "The previous version is available. Download the updated document when the job finishes."}
        </p>
      )}
      {ready && !updating && missing.length > 0 && (
        <p role="status" className="text-sm leading-relaxed text-amber-200">
          {ko
            ? `누락된 장 · ${missing.join(", ")}. 지금 문서를 받거나, 실패한 항목을 다시 시도한 뒤 보완된 문서를 받으세요.`
            : `Missing chapters · ${missing.join(", ")}. Download the available document now or retry and download the updated version.`}
        </p>
      )}
      {ready ? (
        <button onClick={() => onDownload(report)}
          className="w-full rounded-lg bg-violet-600 px-4 py-3 text-sm font-semibold text-white hover:bg-violet-500">
          {ko ? "Word 문서 다운로드" : "Download Word document"}
          {(papersMissing || missing.length > 0 || backgroundMissing || methodsMissing) && (ko ? " (부분 결과)" : " (partial report)")}
          <span className="mt-1 block break-all text-xs font-normal text-violet-100">{report.filename}</span>
        </button>
      ) : (
        <p role="status" className={report.status === "failed" ? "text-sm text-amber-200" : "text-sm text-zinc-400"}>
          {report.status === "failed" ? reasonText(report.error || "render_failed", locale)
            : (ko ? "Word 문서를 준비하고 있습니다." : "Preparing the Word document.")}
        </p>
      )}
      {chapters.length > 0 && (
        <ol aria-label={ko ? "분석 항목별 상태" : "Analysis status by topic"} className="divide-y divide-zinc-700/60 text-sm">
          {chapters.map(chapter => (
            <li key={chapter.id} className="py-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className={chapter === chapters[0] ? "font-medium text-violet-200" : "text-zinc-200"}>
                  {chapterLabel(chapter.id)}
                </span>
                {chapter.status === "failed" ? (
                  <span className="text-xs text-amber-200">{ko ? "누락" : "Missing"}</span>
                ) : (backgroundMissing && chapter.id === "02") || (methodsMissing && chapter.id === "03") ? (
                  <span className="text-xs text-amber-200">{ko ? "보완 필요" : "Incomplete"}</span>
                ) : (
                  <span className="text-xs text-zinc-400">
                    {chapter.status !== "ready" ? (ko ? "준비 중" : "Pending")
                      : papersMissing ? (ko ? "수록" : "Included") : (ko ? "완성" : "Ready")}
                  </span>
                )}
              </div>
              {chapter.status === "failed" && (
                <p className="mt-1 text-xs leading-relaxed text-amber-200">
                  {chapter.error === "render_failed"
                    ? (ko ? "이 장을 Word 문서에 넣지 못했습니다. 저장된 분석 결과로 다시 만들 수 있어요." : "This chapter could not be added to the Word document. Rebuild it from the saved analysis.")
                    : reasonText(chapter.error || "analysis_failed", locale)}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
