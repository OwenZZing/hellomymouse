type Locale = "ko" | "en";
type Labels = Record<string, [string, string]>;
export type AnalysisWarning = { stage: string; reason: string; paper?: number };
type ItemStatus = {
  status: "pending" | "ready" | "failed";
  error?: string;
  needs_api?: boolean;
};
export type HandbookChapter = ItemStatus & { id: "00" | "01" | "02" | "03" | "04" };
type HandbookDownload = ItemStatus & { filename: string };
export type HandbookFile = HandbookDownload & { id: "handbook" | "hypotheses" | HandbookChapter["id"] };
export type JobStatus = {
  tool?: "handbook" | "hypotheses";
  status?: "running" | "done" | "error";
  error?: string;
  stage?: string;
  message?: string;
  files?: HandbookFile[];
  chapters?: HandbookChapter[];
  zip?: HandbookDownload;
  needs_api?: boolean;
  warnings?: AnalysisWarning[];
};

const stages: Labels = {
  preflight: ["API 키와 모델 확인", "API key and model check"],
  upload: ["PDF 업로드", "PDF upload"],
  stage0: ["프로젝트 파악", "Project scan"],
  analyze_start: ["분석 시작", "Starting the analysis"],
  stage1: ["논문별 분석", "Paper analysis"],
  paper: ["논문별 분석", "Paper analysis"],
  analyze: ["논문 분석과 종합", "Paper analysis and synthesis"],
  hypotheses: ["가설과 근거 정리", "Comparing hypotheses and evidence"],
  overview: ["연구실의 연구 흐름과 프로젝트", "Lab Research and Projects"],
  concepts: ["배경지식과 용어", "Concepts and Terms"],
  foundations: ["배경지식과 용어 · 선수 개념과 결과 해석", "Concepts and Terms · Prerequisites and interpretation"],
  methods: ["연구 방법과 분석 도구", "Methods and Tools"],
  reading: ["논문 읽기 길라잡이", "Paper Reading Guide"],
  practice: ["논문 읽기 연습", "Reading practice"],
  report: ["Word 문서 제작", "Word document generation"],
  zip: ["ZIP 만들기", "Creating the ZIP"],
  retry: ["실패한 작업 다시 시도", "Retrying failed steps"],
  progress_stream: ["분석 상태 확인", "Checking progress"],
  download: ["파일 다운로드", "File download"],
  session: ["이전 작업 복원", "Restoring your session"],
};

const reasons: Labels = {
  api_key_required: ["남은 분석에 사용할 API 키를 입력하세요.", "Enter the API key for the remaining analysis."],
  already_running: ["이 작업은 이미 진행 중입니다. 기존 작업 상태를 확인하세요.", "This job is running. Check its current status."],
  nothing_to_retry: ["다시 시도할 항목이 없습니다. 문서 상태를 확인하세요.", "There is nothing to retry. Check the document status."],
  cache_missing: ["이전 분석 자료가 만료돼 재시도할 수 없습니다. 받을 수 있는 문서는 먼저 저장하세요.", "The saved analysis has expired. Save the available document before starting over."],
  analysis_failed: ["필요한 분석을 마치지 못했습니다. 실패한 단계만 다시 시도하세요.", "Some analysis is incomplete. Retry the failed steps."],
  render_failed: ["분석 내용을 Word 문서로 만들지 못했습니다. 모델을 다시 호출하지 않고 문서 생성을 재시도할 수 있습니다.", "Word generation failed. You can rebuild this file without another model call."],
  zip_failed: ["ZIP으로 묶지 못했습니다. 완성된 파일은 개별로 받을 수 있습니다.", "The ZIP could not be created. Download the ready files individually."],
  no_lab_papers: ["분석에 성공한 연구실 논문이 없습니다. 텍스트를 선택할 수 있는 연구실 PDF를 한 편 이상 올려 주세요.", "No lab paper could be analyzed. Upload at least one lab PDF with selectable text."],
  partial_excerpt: ["긴 PDF는 여러 쪽에서 나눠 발췌했습니다. 빠진 맥락은 원문에서 확인하세요.", "Excerpts from different pages were used for this long PDF. Consult the original for the full context."],
  partial_methods: ["응답이 도중에 끝나 원문에서 확인한 방법만 수록했어요. 일부 방법이 빠졌을 수 있습니다.", "The response ended early. Only verified methods are included, so some may be missing."],
  unreadable_pages: ["텍스트를 추출할 수 없는 쪽은 분석에서 제외했습니다.", "Pages without readable text were excluded from the analysis."],
  invalid_request: ["요청 형식이 올바르지 않습니다. 페이지를 새로 고친 뒤 설정을 확인하세요.", "The request was invalid. Refresh the page and check your settings."],
  invalid_api_key: ["제공자가 API 키를 거부했습니다. 선택한 제공자의 키가 맞는지 확인하고 다시 입력하세요.", "The provider rejected the API key. Check that the key belongs to the selected provider and enter it again."],
  quota_minute: ["분당 요청 수 또는 토큰 한도를 넘었습니다. 논문 수와 별도로 적용됩니다. 잠시 기다린 뒤 실패한 단계만 다시 시도하세요.", "The per-minute request or token limit was reached, independently of the paper count. Wait a minute before retrying failed steps."],
  quota_day: ["하루 사용량을 모두 썼습니다. 한도가 초기화된 뒤 다시 시도하거나 다른 제공자를 선택하세요.", "The daily quota is used up. Wait for it to reset or choose another provider."],
  quota_exhausted: ["API 사용 한도에 도달했습니다. 제공자 계정에서 남은 한도와 결제 설정을 확인하세요.", "The API usage limit was reached. Check your remaining quota and billing settings with the provider."],
  credit_exhausted: ["API 크레딧이 부족하거나 결제 한도에 도달했습니다. 제공자 계정에서 잔액과 결제 설정을 확인하세요.", "API credits or billing limits prevented the request. Check the balance and billing settings in your provider account."],
  rate_limit: ["짧은 시간에 요청이 몰려 처리할 수 없습니다. 잠시 기다린 뒤 다시 시도하세요.", "Too many requests arrived at once. Wait a moment before retrying."],
  model_unavailable: ["선택한 모델을 이 계정에서 사용할 수 없습니다. 접근 권한을 확인하거나 다른 모델을 선택하세요.", "The model is unavailable to this account. Check access or select another model."],
  context_length: ["입력 내용이 모델의 길이 한도를 넘었습니다. 논문 수나 추가 지시문을 줄여주세요.", "The input exceeds the model’s context limit. Use fewer papers or shorter instructions."],
  gemini_safety_block: ["제공자가 콘텐츠 정책에 따라 응답을 차단했습니다. 제출한 문서와 지시문을 확인하세요.", "The provider blocked the response under its content policy. Review the papers and instructions."],
  service_overloaded: ["AI 서비스가 일시적으로 응답하지 않습니다. 잠시 후 다시 시도하거나 다른 모델을 선택하세요.", "The AI service is temporarily unavailable. Try again later or select another model."],
  provider_timeout: ["AI 서비스의 응답 시간이 초과됐습니다. 잠시 후 다시 시도하세요.", "The AI service took too long to respond. Try again later."],
  provider_error: ["AI 제공자가 요청을 처리하지 못했습니다. 모델 사용 권한과 서비스 상태를 확인하세요.", "The AI provider could not process the request. Check model access and service availability."],
  json_parse_failure: ["AI 응답이 잘렸거나 형식이 달라 읽을 수 없습니다. 실패한 부분을 다시 시도하세요.", "The AI response was incomplete or had an unreadable format. Retry the failed step."],
  pdf_unreadable: ["PDF에서 내용을 읽을 수 없습니다. 파일 손상이나 암호 설정을 확인하고 텍스트를 선택할 수 있는 PDF를 사용하세요.", "The PDF could not be read. Check for damage or password protection and use a PDF with selectable text."],
  file_too_large: ["파일 하나가 50MB를 넘었습니다. 크기를 줄여 다시 업로드하세요.", "One PDF exceeds 50 MB. Reduce its size and upload it again."],
  total_upload_too_large: ["전체 파일이 500MB를 넘었습니다. 일부 파일을 빼고 다시 업로드하세요.", "The combined upload exceeds 500 MB. Remove some files and try again."],
  upload_limit: ["서버가 업로드 용량을 초과한 요청을 거부했습니다. 파일 크기나 개수를 줄여주세요.", "The upload exceeds the server’s size limit. Use smaller or fewer files."],
  upload_required: ["연구실 논문 PDF를 한 편 이상 선택하세요.", "Select at least one lab paper in PDF format."],
  duplicate_pdf: ["같은 PDF가 여러 번 포함되어 있습니다. 연구실 논문과 외부 논문을 통틀어 한 번만 남겨 주세요.", "A PDF was included more than once. Keep just one copy across both categories."],
  invalid_projects: ["AI가 보낸 프로젝트 목록에서 읽을 수 없는 부분을 제외했습니다. 프로젝트를 선택하지 않아도 전체 논문으로 계속할 수 있어요.", "We skipped unreadable project details from the AI. You can continue with all papers without choosing a project."],
  session_expired: ["서버에 업로드한 자료가 더 이상 남아 있지 않습니다. PDF를 다시 올려주세요.", "The uploaded files are no longer available on the server. Please upload them again."],
  download_session_expired: ["보고서 보관 기간이 지났습니다. 이전에 다운로드한 파일을 확인하세요.", "The report has expired. Check your previous downloads."],
  sheets_rate_limit: ["Google Sheets 요청 한도에 도달했습니다. 잠시 후 다시 시도하세요.", "Google Sheets reached its request limit. Try again shortly."],
  job_interrupted: ["서버에서 작업이 중단됐습니다. 받을 수 있는 문서를 저장한 뒤 실패한 항목을 다시 시도하세요.", "The server job stopped. Save the available document before retrying failed steps."],
  job_missing: ["서버에서 이전 작업을 찾을 수 없습니다. 보관 기간이 지났거나 작업 기록이 사라졌을 수 있습니다.", "The server cannot find this job. Its record may have expired or been removed."],
  report_failed: ["분석 결과를 Word 파일로 저장하지 못했습니다. 문제가 반복되면 아래에서 알려주세요.", "The results could not be saved as a Word file. Report the issue below if it happens again."],
  report_missing: ["완료 기록은 있지만 보고서 파일이 서버에 남아 있지 않습니다. 이전에 받은 파일이 있는지 먼저 확인하세요.", "The report was generated but the file is no longer on the server. Check your previous downloads first."],
  connection_lost: ["서버와 연결이 끊겨 응답을 받지 못했습니다. 인터넷 연결을 확인하고 다시 시도하세요.", "The connection dropped before a response arrived. Check your internet connection and try again."],
  still_running: ["진행 상황을 받는 연결이 끊겼지만 서버에서 분석이 계속되고 있습니다. 새 분석을 시작하지 않고 상태를 다시 확인할 수 있습니다.", "Live updates stopped, but the server is still analyzing your papers. Check the existing job without starting a new one."],
  status_unknown: ["서버에 연결할 수 없어 완료 여부를 확인하지 못했습니다. 분석은 계속될 수 있습니다. 연결이 돌아오면 기존 작업을 확인하세요.", "The server could not be reached. The analysis may still be running. Check this job again once the connection returns."],
  timeout: ["서버의 응답 시간이 초과됐습니다. 잠시 후 연결을 확인하고 다시 시도하세요.", "The server took too long to respond. Check the connection and try again shortly."],
  server_error: ["서버가 요청을 처리하지 못했습니다. 잠시 후 다시 시도하세요.", "The server could not process the request. Try again in a moment."],
  unknown: ["이 단계에서 오류가 발생했지만 구체적인 원인을 확인하지 못했습니다. 같은 문제가 반복되면 사용한 모델과 단계를 알려주세요.", "This step failed without a specific cause. If it happens again, report the model and step you used."],
};

export function reasonCode(value: unknown): string {
  if (typeof value === "string" && Object.hasOwn(reasons, value)) return value;
  if (typeof value !== "string") return "unknown";
  if (/분당 할당량|per minute/i.test(value)) return "quota_minute";
  if (/일일 할당량|per day/i.test(value)) return "quota_day";
  if (/quota exceeded|resource_exhausted|할당량/i.test(value)) return "quota_exhausted";
  if (/rate limit|429|요청이 너무 많/i.test(value)) return "rate_limit";
  if (/json|truncated/i.test(value)) return "json_parse_failure";
  if (/API 키가 올바르지|invalid api key/i.test(value)) return "invalid_api_key";
  if (/503|overloaded|과부하/i.test(value)) return "service_overloaded";
  if (/500MB/i.test(value)) return "total_upload_too_large";
  if (/50MB/i.test(value)) return "file_too_large";
  return "unknown";
}

export async function httpError(response: Response, missing = "session_expired") {
  const data = await response.json().catch(() => null);
  const code = reasonCode(data?.detail);
  if (code !== "unknown") return new Error(code);
  const statuses: Record<number, string> = {
    401: "invalid_api_key", 404: missing, 408: "timeout", 413: "upload_limit",
    429: "rate_limit", 502: "server_error", 503: "server_error", 504: "timeout",
  };
  return new Error(statuses[response.status] ?? (response.status >= 500 ? "server_error" : "unknown"));
}

export function reasonText(reason: unknown, locale: Locale) {
  return reasons[reasonCode(reason)][locale === "ko" ? 0 : 1];
}

export function FailureNotice({ stage, reason, locale, model }: {
  stage: string; reason: string; locale: Locale; model: string;
}) {
  const ko = locale === "ko";
  const i = ko ? 0 : 1;
  const title = stages[stage]?.[i] ?? (ko ? "분석" : "Analysis");
  const waiting = reason === "still_running" || reason === "status_unknown";
  const download = stage === "download";
  return (
    <section role="alert" className={`mb-6 rounded-xl border p-4 text-sm break-keep ${waiting ? "border-amber-400/25 bg-amber-400/5 text-amber-200" : "border-rose-400/25 bg-rose-400/5 text-rose-200"}`}>
      <h2 className="font-semibold">{title}</h2>
      <p className="mt-1 leading-relaxed text-zinc-200">{reasonText(stage === "stage1" && reason === "pdf_unreadable" ? "no_lab_papers" : reason, locale)}</p>
      {download && !["report_missing", "download_session_expired", "session_expired"].includes(reason) && <p className="mt-2">{ko ? "아래 다운로드 버튼으로 파일만 다시 받으세요." : "Use the download button below to retry just the download."}</p>}
      {stage !== "upload" && stage !== "session" && <p className="mt-2 break-all font-mono text-xs text-zinc-400">{model}</p>}
    </section>
  );
}

export function WarningList({ warnings, locale, numberedReferences }: {
  warnings: AnalysisWarning[]; locale: Locale; numberedReferences?: boolean;
}) {
  const ko = locale === "ko";
  const i = ko ? 0 : 1;
  if (!warnings.length) return null;
  const groups = new Map<string, { stage: string; reason: string; papers: number[] }>();
  for (const { stage, reason, paper } of warnings) {
    const key = stage + "/" + reason;
    const entry = groups.get(key) ?? { stage, reason, papers: [] as number[] };
    if (paper) entry.papers.push(paper);
    groups.set(key, entry);
  }
  return (
    <section role="status" className="mb-6 rounded-xl border border-amber-300/25 bg-amber-300/5 p-4 text-sm break-keep">
      <h2 className="font-semibold text-amber-200">{ko ? "분석 범위와 주의사항" : "Analysis coverage and limitations"}</h2>
      <ul className="mt-2 space-y-2 text-zinc-300">
        {Array.from(groups, ([key, { stage, reason, papers }]) => (
          <li key={key}>
            <span className="font-medium text-amber-100">
              {stages[stage]?.[i] ?? (ko ? "논문 분석" : "Paper analysis")}
              {papers.length > 0 && " · " + papers.map(n => numberedReferences ? `[${n}]` : "P" + String(n).padStart(2, "0")).join(", ")}
            </span>
            <p className="mt-0.5 text-xs leading-relaxed">{reasons[reasonCode(reason)][i]}</p>
            {stage === "stage0" && reason === "json_parse_failure" && (
              <p className="mt-1 text-xs">{ko ? "논문을 하나의 프로젝트로 묶었습니다. 이대로 분석을 계속할 수 있습니다." : "The papers were grouped into one project. You can continue with this group."}</p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
