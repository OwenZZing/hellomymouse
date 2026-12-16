import { reasonCode, reasonText, type HandbookFile, type JobStatus } from "./FailureNotice";

const summaries = {
  ko: {
    "00": "첫 논문과 먼저 볼 개념을 고르고, 막힐 때 펼칠 파일을 찾아보세요.",
    "01": "연구 질문이 어떻게 이어지는지, 내 프로젝트는 어디에 속하는지 살펴보세요.",
    "02": "낯선 개념이나 약어를 찾아 논문에서 어떻게 쓰였는지 확인하세요.",
    "03": "연구 방법과 도구가 어떤 결과를 내고 해석할 때 무엇을 주의할지 알아보세요.",
    "04": "읽을 순서를 고르고, 원문과 대조하며 그림과 주장을 내 말로 설명해 보세요.",
  },
  en: {
    "00": "Choose your first paper and concepts, then find the right file for each question.",
    "01": "Trace the lab’s research questions and see where your project fits.",
    "02": "Look up unfamiliar terms and abbreviations in the context of the papers.",
    "03": "Find the purpose, output and limits of each method or tool.",
    "04": "Pick a reading order, check the source and explain a figure or claim in your own words.",
  },
};

export type DownloadTarget = { id: HandbookFile["id"] | "zip"; filename: string };

export function retryPlan(result: JobStatus) {
  const needsKey = !!(result.needs_api || result.files?.some(file => file.needs_api) || result.zip?.needs_api);
  if (result.status === "error" && result.needs_api !== undefined && result.error !== "pdf_unreadable") {
    return { needsKey };
  }
  if (result.status !== "done") return;
  const failed = result.files?.find(file => file.status === "failed");
  if (failed) return { needsKey, issue: { stage: "report", reason: reasonCode(failed.error) } };
  if (result.zip?.status === "failed") {
    return { needsKey, issue: { stage: "zip", reason: reasonCode(result.zip.error || "zip_failed") } };
  }
  if (needsKey) {
    const warning = result.warnings?.find(item => !["partial_excerpt", "unreadable_pages", "pdf_unreadable"].includes(item.reason));
    return { needsKey, issue: { stage: warning?.stage || "paper", reason: reasonCode(warning?.reason) } };
  }
}

export default function HandbookFiles({ files, zip, locale, onDownload }: {
  files: HandbookFile[];
  zip: JobStatus["zip"];
  locale: "ko" | "en";
  onDownload: (target: DownloadTarget) => void;
}) {
  const ko = locale === "ko";
  const status = ko
    ? { ready: "완성", failed: "실패", pending: "준비 중" }
    : { ready: "Ready", failed: "Failed", pending: "Pending" };
  const ready = files.filter(file => file.status === "ready").length;
  const missing = files.filter(file => file.status === "failed").map(file => file.id);
  const first = files.find(file => file.id === "00");
  return (
    <section className="mb-6 space-y-3" aria-label={ko ? "사용설명서 파일" : "Handbook files"}>
      <h2 className="text-xl font-semibold text-zinc-100">{ko ? "우리 연구실 사용설명서" : "Your Lab Handbook"}</h2>
      {first?.status === "ready" && <p className="text-sm text-violet-200">
        {ko ? "처음엔 00만 읽어도 충분해요. 나머지는 필요할 때 펼쳐보세요." : "Start with 00. Open the other files only when you need them."}
      </p>}
      {files.slice().sort((a, b) => a.id.localeCompare(b.id)).map(file => {
        const start = file.id === "00";
        return (
          <div key={file.id} className={start
            ? "rounded-xl border border-violet-500/50 bg-violet-500/10 p-4"
            : "rounded-xl border border-zinc-800 bg-zinc-900/70 p-4"}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="min-w-0">
                <h3 className="break-all text-sm font-medium text-zinc-100">{file.filename}</h3>
                <span className={file.status === "ready" ? "text-xs text-emerald-300" : file.status === "failed" ? "text-xs text-amber-300" : "text-xs text-zinc-400"}>{status[file.status]}</span>
              </div>
              {file.status === "ready" && (
                <button onClick={() => onDownload(file)}
                  aria-label={start ? undefined : (ko ? "다운로드 " : "Download ") + file.filename}
                  className={start
                    ? "rounded-lg bg-violet-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-violet-500"
                    : "rounded-lg border border-zinc-600 px-3 py-2 text-sm text-violet-200 hover:border-violet-400"}>
                  {start ? (ko ? "00 여기부터 읽기" : "00 Start Here") : (ko ? "다운로드" : "Download")}
                </button>
              )}
            </div>
            <p className="mt-2 break-keep text-xs leading-relaxed text-zinc-300">{summaries[locale][file.id]}</p>
            {file.status === "failed" && <p className="mt-2 text-xs leading-relaxed text-amber-200">{reasonText(file.error, locale)}</p>}
          </div>
        );
      })}
      {missing.length > 0 && <p role="status" className="text-sm text-amber-200">
        {ko ? `${missing.join(", ")} 파일을 만들지 못했어요. ZIP에는 완성된 파일만 들어갑니다.` : `Couldn’t create ${missing.join(", ")}. The ZIP includes only ready files.`}
      </p>}
      {zip?.status === "ready" && <button onClick={() => onDownload({ id: "zip", filename: zip.filename })}
        className="w-full rounded-xl border border-violet-500/50 py-3 text-sm font-medium text-violet-200 hover:bg-violet-500/10">
        {ready === 5
          ? (ko ? "전체 ZIP 받기" : "Download all as ZIP")
          : (ko ? `완성된 ${ready}개 ZIP 받기` : `Download ZIP (${ready} ready)`)}
      </button>}
      {zip?.status === "pending" && <p className="text-xs text-zinc-400">ZIP · {status.pending}</p>}
      {zip?.status === "failed" && <p className="break-words text-sm leading-relaxed text-amber-200">
        {zip.filename} · {status.failed} · {reasonText(zip.error || "zip_failed", locale)}
      </p>}
    </section>
  );
}
