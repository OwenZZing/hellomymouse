"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import catalog from "./models.json";
import ReviewSky from "./ReviewSky";
import StudyGuide from "./StudyGuide";
import { FailureNotice, WarningList, httpError, reasonCode, type JobStatus, type AnalysisWarning, type Study } from "./FailureNotice";

const originalStars = ["@kseo_nkook", "@infp_horong", "@eunsuniverse", "@금붕어탐사대", "@김진영", "@체강삼라"];

function readSaved<T extends { createdAt: number }>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const saved = JSON.parse(raw) as T;
      if (Date.now() - saved.createdAt < 24 * 3600 * 1000) return saved;
      localStorage.removeItem(key);
    }
  } catch {}
  return null;
}

// ── Types ─────────────────────────────────────────────────────

type Provider = "claude" | "openai" | "gemini" | "openrouter";
type Locale = "ko" | "en";
const PENDING_JOB_KEY = "hypothesis_maker_pending_job";
const FLOW_STATE_KEY = "hypothesis_maker_flow_state";

interface Project {
  id: number;
  name: string;
  description: string;
  related_papers: string[];
}

type Step = "setup" | "upload" | "scan" | "configure" | "analyze" | "study" | "done";

interface PendingJob {
  jobId: string;
  studyJobId?: string;
  sessionId: string;
  provider: Provider;
  model: string;
  paperCount: number;
  locale: Locale;
  createdAt: number;
}

interface SavedFlowState {
  step: Step;
  sessionId: string;
  jobId: string;
  studyJobId?: string;
  independent?: boolean;
  provider: Provider;
  model: string;
  labFileCount: number;
  refFileCount: number;
  projects: Project[];
  labName: string;
  assignedProject: string;
  profName: string;
  profInstructions: string;
  bgLevel: string;
  locale: Locale;
  createdAt: number;
}

const MODELS = {
  claude: Object.keys(catalog.models.claude),
  openai: Object.keys(catalog.models.openai),
  gemini: Object.keys(catalog.models.gemini),
  openrouter: Object.keys(catalog.models.openrouter),
};
const MODEL_OUTPUT_CAP: Record<string, number> = Object.assign({}, ...Object.values(catalog.models));
const REPLACEMENTS: Partial<Record<Provider, Record<string, string>>> = catalog.replacements;

function supportedModel(provider: Provider, model: string): string {
  const migrated = REPLACEMENTS[provider]?.[model] ?? model;
  return MODELS[provider].includes(migrated) ? migrated : MODELS[provider][0];
}

// Empirical: Stage 2A output costs ~2000 tokens per paper + ~4000 fixed
// (hypotheses, intro, capabilities, costs). Returns a safety level so we can
// warn before the user commits to a long-running analyze job.
function estimateCapacity(paperCount: number, model: string) {
  const cap = MODEL_OUTPUT_CAP[model] ?? 8192;
  const estimated = paperCount * 2000 + 4000;
  const ratio = estimated / cap;
  // Max safe paper count for this model (leaves ~15% margin)
  const maxSafe = Math.max(1, Math.floor((cap * 0.85 - 4000) / 2000));
  return { cap, estimated, ratio, maxSafe };
}

const PROVIDER_LABELS: Record<Locale, Record<Provider, string>> = {
  ko: {
    claude: "Claude (Anthropic)",
    openai: "GPT (OpenAI)",
    gemini: "Gemini (무료 티어)",
    openrouter: "OpenRouter (무료)",
  },
  en: {
    claude: "Claude (Anthropic)",
    openai: "GPT (OpenAI)",
    gemini: "Gemini (Free tier)",
    openrouter: "OpenRouter (Free)",
  },
};

// Provider API key signup guides. Links to the exact page where the student
// can create a key, with a one-line note on pricing/friction.
const PROVIDER_GUIDES: Record<Provider, { url: string; ko: string; en: string }> = {
  claude: {
    url: "https://platform.claude.com/settings/keys",
    ko: "Claude Console에서 API 키를 발급받으세요. Claude 구독과 API 요금은 별도입니다.",
    en: "Create an API key in the Claude Console. API usage is billed separately from a Claude subscription.",
  },
  openai: {
    url: "https://platform.openai.com/api-keys",
    ko: "OpenAI Platform에서 API 키를 발급받고 잔액과 요청 한도를 확인하세요. ChatGPT 구독과 API 요금은 별도입니다.",
    en: "Create a key on the OpenAI Platform and check your balance and rate limits. API usage is billed separately from ChatGPT.",
  },
  gemini: {
    url: "https://aistudio.google.com/apikey",
    ko: "Google AI Studio에서 API 키를 발급받으세요. Gemini 4 Hydrogen은 무료 한도 내에서 사용할 수 있습니다. Neon과 Carbon은 유료입니다.",
    en: "Create a key in Google AI Studio. Gemini 4 Hydrogen has a free tier. Neon and Carbon require billing.",
  },
  openrouter: {
    url: "https://openrouter.ai/settings/keys",
    ko: "OpenRouter에서 키를 발급받으세요. openrouter/free는 현재 사용 가능한 무료 모델을 자동 선택합니다.",
    en: "Create an OpenRouter key. The openrouter/free option automatically selects an available free model.",
  },
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB per file
const MAX_TOTAL_SIZE = 500 * 1024 * 1024; // 500 MB total
const MAX_FILE_COUNT = 20;

// ── Copy (i18n) ───────────────────────────────────────────────

const COPY = {
  ko: {
    backHome: "← 홈으로",
    subtitle: "신입 대학원생을 위한 연구실 입문 가이드",
    steps: ["API 설정", "PDF 업로드", "프로젝트 파악", "분석 설정", "분석 중", "완료"],
    geminiWarning: "논문마다 API를 호출합니다. 여러 편을 분석할 때는 Google AI Studio에서 분당·일일 요청 한도를 먼저 확인하세요.",
    apiKeyLabel: "API 키",
    apiKeyNote: "API 키는 서버에 저장되지 않습니다.",
    modelLabel: "모델",
    providerLabel: "AI 제공자",
    nextBtn: "다음 →",
    labFilesLabel: "연구실 논문 PDF (필수) — 최근 5년간 발표한 논문을 최대 20편까지 올려 주세요.",
    refFilesLabel: "참고 논문 PDF (선택) — 교수님 추천 논문은 연구실 장비와 기술 집계에서 제외합니다.",
    dropHint: "PDF 파일을 여기로 끌어오거나 클릭해서 선택하세요.",
    dropMulti: "여러 파일을 한 번에 선택할 수 있습니다.",
    dropAdd: "+ 클릭하거나 파일을 끌어와서 추가하세요.",
    prevBtn: "← 이전",
    uploadBtn: (n: number) => `파일 ${n}개 업로드 →`,
    uploadingBtn: "업로드 중...",
    uploadDoneLabel: "업로드 완료",
    uploadSummary: (lab: number, ref: number) =>
      `연구실 논문 ${lab}편` + (ref > 0 ? ` · 참고 논문 ${ref}편` : ""),
    scanStageLabel: "Stage 0 — 빠른 스캔",
    scanStageDesc: "논문을 바탕으로 연구실의 주요 프로젝트를 파악합니다. 선택한 모델과 사용량에 따라 API 요금이 발생할 수 있습니다.",
    scanBtn: "프로젝트 파악 시작 →",
    scanningBtn: "스캔 중...",
    projectsLabel: "배정받은 프로젝트 (선택)",
    noProjectOption: "전체 프로젝트",
    noProjectDesc: "특정 프로젝트에 한정하지 않고 분석합니다.",
    labNameLabel: "추정 연구실 이름",
    profNameLabel: "교수님 이름 (선택)",
    profNamePlaceholder: "예: 김철수",
    bgLevelLabel: "본인의 배경지식 수준",
    bgLevelOptions: ["학부 졸업 (이 분야 처음)", "학부 + 관련 수업 수강", "석사 이상 / 연구 경험 있음"],
    instrLabel: "추가 요청 사항 (선택)",
    instrPlaceholder: "소프트 로봇 그리퍼를 맡았습니다. 에너지 효율에 관한 가설을 중심으로 제안해 주세요.",
    modeLabel: "분석 방식",
    generalMode: "일반 모드",
    generalDesc: "논문 분석과 AI 가설이 담긴 Word 보고서를 바로 만듭니다.",
    independentMode: "독립적 사고 모드",
    independentDesc: "연구실 소개와 배경지식을 읽고 한계점 3개와 가설을 직접 작성하세요. AI 피드백을 받은 뒤 원할 때만 AI 가설 7개를 공개할 수 있습니다.",
    studyWait: "연구실 소개와 배경지식, 논문별 인용문을 준비하고 있습니다. 이 단계에서는 AI 가설을 만들지 않습니다.",
    costTitle: "비용 안내",
    costDesc: "비용은 모델과 입력·출력 토큰 수에 따라 달라집니다. Gemini와 OpenRouter의 무료 한도는 모델 및 계정에 따라 다릅니다.",
    capacityWarnTitle: (n: number, model: string) => `⚠ 논문 ${n}편 × ${model}`,
    capacityWarnBody: (maxSafe: number) =>
      `선택한 모델의 출력 한도에 가까워 결과가 잘릴 수 있습니다. 논문을 ${maxSafe}편 이하로 줄이거나 출력 한도가 더 큰 모델을 선택하세요.`,
    capacityDangerTitle: (n: number, model: string) => `🚫 논문 ${n}편 × ${model} — 실패 가능성 높음`,
    capacityDangerBody: (maxSafe: number) =>
      `결과가 잘릴 가능성이 높습니다. 출력 한도가 더 큰 모델을 선택하거나 논문을 ${maxSafe}편 이하로 줄여주세요.`,
    analyzeBtn: "분석 시작 →",
    analyzingTitle: "분석 진행 중...",
    analyzeWait: "가설을 생성하는 데 10~15분이 걸릴 수 있습니다. 분석이 끝나면 보고서가 자동으로 다운로드됩니다.",
    resumeWait: "이전 분석의 진행 상황을 확인하고 있습니다.",
    doneTitle: "보고서가 완성됐습니다!",
    doneDesc: "아래에서 Word 문서를 다운로드할 수 있습니다.",
    downloadBtn: "Research_Starter_Kit.docx 다운로드",
    restartBtn: "처음부터 다시",
    disclaimer: "⚠ AI 생성 초안입니다. 반드시 교수님 및 선배 연구원의 검토를 받으세요.",
    langSwitch: "English",
    langSwitchHref: "/en/tools/hypothesis-maker",
    reviewLabel: "리뷰 남기기 (선택)",
    reviewDesc: "리뷰는 공개됩니다. 이름이나 별명을 적으면 배경의 별 옆에 표시됩니다. 익명으로 남기려면 이름을 비워 두세요.",
    reviewNameLabel: "공개 이름 또는 별명 (선택)",
    reviewNamePlaceholder: "예: 김철수",
    reviewFieldLabel: "연구 분야",
    reviewFieldPlaceholder: "예: 신경과학, 로봇공학",
    reviewPositionLabel: "학업 단계",
    reviewPositionOptions: ["학부생", "석사과정", "박사과정", "박사"],
    reviewStarsLabel: "별점",
    reviewCommentLabel: "한 줄 평",
    reviewCommentPlaceholder: "연구실에 처음 배정됐을 때 막막했는데 큰 도움이 됐어요!",
    reviewSubmitBtn: "리뷰 남기기",
    reviewSubmitted: "리뷰가 등록되었습니다!",
    reviewsTitle: "사용자 리뷰",
    reviewNoReviews: "아직 리뷰가 없습니다.",
    reviewModelLabel: "분석 모델",
    failureTitle: "문제 보고하기",
    failureDesc: "어떤 상황에서 멈췄는지 알려 주세요. API 키나 논문 내용은 적지 마세요.",
    failureCommentLabel: "무슨 일이 있었나요?",
    failureCommentPlaceholder: "Claude Opus로 논문 12편을 분석했는데 두 번 연속 JSON 오류가 났어요.",
    failureContactLabel: "답변을 받을 연락처 (선택)",
    failureContactPlaceholder: "이메일 주소 또는 Threads 아이디",
    failureSubmitBtn: "문제 보고하기",
    failureSubmitted: "감사합니다! 접수되었습니다.",
  },
  en: {
    backHome: "← Back to Home",
    subtitle: "A lab orientation guide for new graduate students",
    steps: ["API Setup", "Upload PDFs", "Scan Projects", "Configure", "Analyzing", "Done"],
    geminiWarning: "Analysis makes a separate API call for each paper. Check your per-minute and daily request limits in Google AI Studio before starting a large batch.",
    apiKeyLabel: "API Key",
    apiKeyNote: "Your API key is never stored on the server.",
    modelLabel: "Model",
    providerLabel: "AI Provider",
    nextBtn: "Next →",
    labFilesLabel: "Lab papers (required) — upload up to 20 PDFs from the past five years.",
    refFilesLabel: "Reference papers (optional) — papers your supervisor recommends are excluded from the lab’s equipment and technique counts.",
    dropHint: "Drag & drop PDF files here or click to select",
    dropMulti: "Multiple files supported",
    dropAdd: "+ Click or drag to add more files",
    prevBtn: "← Back",
    uploadBtn: (n: number) => `Upload ${n} file${n === 1 ? "" : "s"} →`,
    uploadingBtn: "Uploading...",
    uploadDoneLabel: "Upload complete",
    uploadSummary: (lab: number, ref: number) =>
      `${lab} lab paper${lab === 1 ? "" : "s"}` + (ref > 0 ? ` · ${ref} reference paper${ref === 1 ? "" : "s"}` : ""),
    scanStageLabel: "Stage 0 — Quick Scan",
    scanStageDesc: "AI scans the papers to identify your lab’s main projects. API charges may apply depending on the model and usage.",
    scanBtn: "Identify Projects →",
    scanningBtn: "Scanning...",
    projectsLabel: "Detected projects — select your assigned project (optional)",
    noProjectOption: "All projects",
    noProjectDesc: "Analyze the papers without focusing on a particular project.",
    labNameLabel: "Estimated lab name",
    profNameLabel: "Professor’s name (optional)",
    profNamePlaceholder: "e.g. John Smith",
    bgLevelLabel: "Your experience in this field",
    bgLevelOptions: ["Undergrad (new to this field)", "Undergrad + relevant coursework", "Master's+ / research experience"],
    instrLabel: "Additional instructions (optional)",
    instrPlaceholder: "e.g. 'My PI told me to focus on soft robotic grippers' or 'Emphasize energy-efficiency hypotheses'",
    modeLabel: "Analysis mode",
    generalMode: "Standard mode",
    generalDesc: "Generate a Word report with paper analyses and AI hypotheses right away.",
    independentMode: "Independent thinking mode",
    independentDesc: "Read about the lab and its research, then write three limitations and your own hypothesis. Get feedback before deciding whether to reveal seven AI hypotheses.",
    studyWait: "Preparing your lab overview, background and paper excerpts. No AI hypotheses are generated at this stage.",
    costTitle: "Estimated cost",
    costDesc: "Cost depends on the model and the number of input and output tokens. Free limits on Gemini and OpenRouter vary by model and account.",
    capacityWarnTitle: (n: number, model: string) => `⚠ ${n} papers × ${model}`,
    capacityWarnBody: (maxSafe: number) =>
      `The response may be cut off. Reduce the batch to ${maxSafe} papers or choose a model with a higher output limit.`,
    capacityDangerTitle: (n: number, model: string) => `🚫 ${n} papers × ${model} — very likely to fail`,
    capacityDangerBody: (maxSafe: number) =>
      `The response is very likely to be cut off. Choose a model with a higher output limit or reduce the batch to ${maxSafe} papers or fewer.`,
    analyzeBtn: "Start Analysis →",
    analyzingTitle: "Analysis in progress...",
    analyzeWait: "Stage 2 (hypothesis generation) may take 10-15 minutes. The report downloads automatically when ready.",
    resumeWait: "Checking the status of your previous analysis.",
    doneTitle: "Report ready!",
    doneDesc: "Your Research Starter Kit has been generated.",
    downloadBtn: "Download Research_Starter_Kit.docx",
    restartBtn: "Start over",
    disclaimer: "⚠ This is an AI-generated draft. Always review with your PI and senior lab members.",
    langSwitch: "한국어",
    langSwitchHref: "/tools/hypothesis-maker",
    reviewLabel: "Leave a review — optional",
    reviewDesc: "Reviews are public. Your name or nickname will appear as a star in the background. Leave it blank to stay anonymous.",
    reviewNameLabel: "Public name or nickname (optional)",
    reviewNamePlaceholder: "e.g. Jane Smith",
    reviewFieldLabel: "Research field",
    reviewFieldPlaceholder: "e.g. Neuroscience, Robotics",
    reviewPositionLabel: "Academic stage",
    reviewPositionOptions: ["Undergrad", "Master's", "Ph.D. student", "Ph.D."],
    reviewStarsLabel: "Rating",
    reviewCommentLabel: "One-line review",
    reviewCommentPlaceholder: "e.g. Saved me so much time getting oriented in the lab!",
    reviewSubmitBtn: "Submit review",
    reviewSubmitted: "Review submitted!",
    reviewsTitle: "User reviews",
    reviewNoReviews: "No reviews yet.",
    reviewModelLabel: "Model used",
    failureTitle: "Report a problem",
    failureDesc: "Tell us what happened. Please leave out API keys and paper contents.",
    failureCommentLabel: "What happened?",
    failureCommentPlaceholder: "I analyzed 12 papers with Claude Opus and got a JSON error twice in a row.",
    failureContactLabel: "Contact (optional) — in case I need to follow up",
    failureContactPlaceholder: "Email or Threads handle (leave blank if you prefer)",
    failureSubmitBtn: "Report issue",
    failureSubmitted: "Thanks! Report received.",
  },
};

// ── Step indicator ─────────────────────────────────────────────

function StepBar({ current, locale }: { current: Step; locale: Locale }) {
  const STEP_KEYS: Step[] = ["setup", "upload", "scan", "configure", current === "study" ? "study" : "analyze", "done"];
  const labels = COPY[locale].steps;
  const idx = STEP_KEYS.indexOf(current);
  return (
    <div className="flex items-center justify-between gap-1 mb-10">
      {STEP_KEYS.map((key, i) => (
        <div key={key} className="flex items-center" aria-current={i === idx ? "step" : undefined}>
          <div
            className={`flex items-center gap-1 whitespace-nowrap px-1 py-1.5 sm:px-1.5 rounded-full text-xs transition-all ${
              i < idx
                ? "bg-violet-500/20 text-violet-300"
                : i === idx
                ? "bg-violet-500 text-white"
                : "bg-zinc-800 text-zinc-500"
            }`}
          >
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                i < idx ? "bg-violet-400 text-white" : i === idx ? "bg-white/20" : "bg-zinc-700"
              }`}
            >
              {i < idx ? "✓" : i + 1}
            </span>
            <span className={i === idx ? "" : "sr-only sm:not-sr-only"}>
              {key === "study" ? (locale === "ko" ? "직접 생각하기" : "Reflect") : labels[i]}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Drop zone ─────────────────────────────────────────────────

function DropZone({
  label, files, onChange, locale,
}: {
  label: string; files: File[]; onChange: (f: File[]) => void; locale: Locale;
}) {
  const c = COPY[locale];
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const validateAndAdd = useCallback(
    (newFiles: File[]) => {
      const pdfs = newFiles.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
      const tooLarge = pdfs.find((f) => f.size > MAX_FILE_SIZE);
      if (tooLarge) {
        alert(locale === "ko" ? `${tooLarge.name} 파일이 50MB를 초과합니다.` : `${tooLarge.name} exceeds the 50 MB limit.`);
        return;
      }
      const combined = [...files, ...pdfs];
      if (combined.length > MAX_FILE_COUNT) {
        alert(locale === "ko" ? `논문은 최대 ${MAX_FILE_COUNT}편까지 올릴 수 있습니다.` : `You can upload up to ${MAX_FILE_COUNT} papers.`);
        return;
      }
      const totalSize = combined.reduce((s, f) => s + f.size, 0);
      if (totalSize > MAX_TOTAL_SIZE) {
        alert(locale === "ko" ? "전체 파일 크기가 500MB를 초과합니다." : "The combined file size exceeds 500 MB.");
        return;
      }
      onChange(combined);
    },
    [files, onChange, locale]
  );

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setDragging(false);
      validateAndAdd(Array.from(e.dataTransfer.files));
    },
    [validateAndAdd]
  );

  return (
    <div>
      <p className="text-sm text-zinc-400 mb-2">{label}</p>
      <div
        className={`border-2 border-dashed rounded-xl p-8 text-center cursor-pointer transition-all ${
          dragging ? "border-violet-400 bg-violet-500/5" : "border-zinc-700 hover:border-zinc-500"
        }`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={handleDrop}
        onClick={() => inputRef.current?.click()}
      >
        <input
          ref={inputRef}
          type="file"
          accept=".pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            const selected = Array.from(e.target.files || []);
            validateAndAdd(selected);
            e.target.value = "";
          }}
        />
        {files.length === 0 ? (
          <div>
            <p className="text-zinc-500 text-sm">{c.dropHint}</p>
            <p className="text-zinc-600 text-xs mt-1">{c.dropMulti}</p>
          </div>
        ) : (
          <div className="text-left space-y-1">
            {files.map((f, i) => (
              <div key={i} className="flex items-center justify-between text-sm">
                <span className="text-zinc-300 truncate max-w-xs">{f.name}</span>
                <button
                  className="text-zinc-600 hover:text-red-400 ml-2 transition-colors"
                  onClick={(e) => { e.stopPropagation(); onChange(files.filter((_, j) => j !== i)); }}
                >
                  ✕
                </button>
              </div>
            ))}
            <p className="text-violet-400 text-xs mt-2 pt-2 border-t border-zinc-700">{c.dropAdd}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────

export default function HypothesisMaker({ locale = "ko" }: { locale?: Locale }) {
  const c = COPY[locale];

  const [step, setStep] = useState<Step>("setup");
  const [provider, setProvider] = useState<Provider>("claude");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState(MODELS.claude[0]);
  const [labFiles, setLabFiles] = useState<File[]>([]);
  const [refFiles, setRefFiles] = useState<File[]>([]);
  const [labFileCount, setLabFileCount] = useState(0);
  const [refFileCount, setRefFileCount] = useState(0);
  const [sessionId, setSessionId] = useState("");
  const [projects, setProjects] = useState<Project[]>([]);
  const [labName, setLabName] = useState("");
  const [assignedProject, setAssignedProject] = useState("");
  const [profName, setProfName] = useState("");
  const [bgLevel, setBgLevel] = useState("beginner");
  const [profInstructions, setProfInstructions] = useState("");
  const [independent, setIndependent] = useState(false);
  const [studyJobId, setStudyJobId] = useState("");
  const [study, setStudy] = useState<Study | null>(null);
  const [jobId, setJobId] = useState("");
  const [progress, setProgress] = useState(0);
  const [progressMsg, setProgressMsg] = useState("");
  const [error, setError] = useState("");
  const [failureStage, setFailureStage] = useState("analyze");
  const [loading, setLoading] = useState(false);
  const [reviewName, setReviewName] = useState("");
  const [reviewField, setReviewField] = useState("");
  const [reviewStars, setReviewStars] = useState(0);
  const [reviewPosition, setReviewPosition] = useState("");
  const [reviewComment, setReviewComment] = useState("");
  const [existingReviews, setExistingReviews] = useState<
    { name: string; field: string; position: string; stars: number; comment: string; provider: string; model: string }[]
  >([]);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState(false);
  const reviewRequest = useRef(0);
  const [warnings, setWarnings] = useState<AnalysisWarning[]>([]);
  const [returnStep, setReturnStep] = useState<"scan" | "configure" | null>(null);
  const [failureComment, setFailureComment] = useState("");
  const [failureContact, setFailureContact] = useState("");
  const [failureSubmitted, setFailureSubmitted] = useState(false);
  const stopWatching = useRef<(() => void) | null>(null);
  const waiting = error === "still_running" || error === "status_unknown";
  const paperCount = labFileCount || labFiles.length;
  const referenceCount = refFileCount || refFiles.length;

  const fetchReviews = useCallback(async () => {
    const seq = ++reviewRequest.current;
    try {
      const res = await fetch(`${API_URL}/api/reviews`, { cache: "no-store" });
      if (!res.ok) return;
      const data = await res.json();
      if (seq === reviewRequest.current && Array.isArray(data.reviews)) setExistingReviews(data.reviews);
    } catch {}
  }, []);

  useEffect(() => {
    void fetchReviews();
    window.addEventListener("focus", fetchReviews);
    return () => window.removeEventListener("focus", fetchReviews);
  }, [fetchReviews]);

  useEffect(() => {
    if (error) document.querySelector('main section[role="alert"]')?.scrollIntoView({ block: "center" });
  }, [error]);

  const formatFetchError = (e: unknown) =>
    e instanceof TypeError ? "connection_lost" : reasonCode(e instanceof Error ? e.message : e);

  const reportFailure = async (stage: string, errorText: string, id = jobId, job?: PendingJob) => {
    setFailureStage(stage);
    try {
      await fetch(`${API_URL}/api/failure-feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          job_id: id,
          provider: job?.provider ?? provider,
          model: job?.model ?? model,
          paper_count: job?.paperCount ?? paperCount,
          stage,
          error: errorText,
          user_comment: "[auto]",
          contact: "",
        }),
      });
    } catch {}
  };

  const post = async (path: string, body: unknown) => {
    const res = await fetch(`${API_URL}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await httpError(res);
    return res.json();
  };

  const handleUpload = async () => {
    if (labFiles.length === 0) { setFailureStage("upload"); setError("upload_required"); return; }
    setError("");
    setWarnings([]);
    setLoading(true);
    try {
      const form = new FormData();
      labFiles.forEach((f) => form.append("files", f));
      refFiles.forEach((f) => form.append("ref_files", f));
      const res = await fetch(`${API_URL}/api/upload`, { method: "POST", body: form });
      if (!res.ok) throw await httpError(res);
      const data = await res.json();
      setSessionId(data.session_id);
      setLabFileCount(labFiles.length);
      setRefFileCount(refFiles.length);
      setStep("scan");
      saveFlowState({
        step: "scan",
        sessionId: data.session_id,
        jobId: "",
        labFileCount: labFiles.length,
        refFileCount: refFiles.length,
        projects: [],
        labName: "",
        assignedProject: "",
      });
    } catch (e) {
      const msg = formatFetchError(e);
      setError(msg);
      reportFailure("upload", msg);
    } finally {
      setLoading(false);
    }
  };

  const handleScan = async () => {
    setError("");
    setWarnings([]);
    setLoading(true);
    try {
      const data = await post("/api/stage0", {
        session_id: sessionId,
        api_provider: provider,
        api_key: apiKey,
        model,
      });
      setWarnings(data.warnings || []);
      setProjects(data.projects || []);
      setLabName(data.lab_name_guess || "");
      setStep("configure");
      saveFlowState({
        step: "configure",
        projects: data.projects || [],
        labName: data.lab_name_guess || "",
      });
    } catch (e) {
      const msg = formatFetchError(e);
      if (msg === "session_expired") {
        expireSavedSession();
        return;
      }
      setError(msg);
      reportFailure("stage0", msg);
    } finally {
      setLoading(false);
    }
  };

  const savePendingJob = (job: PendingJob) => {
    localStorage.setItem(PENDING_JOB_KEY, JSON.stringify(job));
  };

  const clearPendingJob = () => {
    localStorage.removeItem(PENDING_JOB_KEY);
  };

  const saveFlowState = (next: Partial<SavedFlowState> = {}) => {
    const flow: SavedFlowState = {
      step,
      sessionId,
      jobId,
      provider,
      model,
      labFileCount: paperCount,
      refFileCount: referenceCount,
      projects,
      labName,
      assignedProject,
      profName,
      profInstructions,
      bgLevel,
      independent,
      studyJobId,
      locale,
      createdAt: Date.now(),
      ...next,
    };
    localStorage.setItem(FLOW_STATE_KEY, JSON.stringify(flow));
  };

  const clearFlowState = () => {
    localStorage.removeItem(FLOW_STATE_KEY);
  };

  const expireSavedSession = () => {
    clearPendingJob();
    clearFlowState();
    setStudy(null);
    setStudyJobId("");
    setStep(apiKey ? "upload" : "setup");
    setReturnStep(null);
    setWarnings([]);
    setSessionId("");
    setJobId("");
    setProjects([]);
    setLabName("");
    setAssignedProject("");
    setLabFileCount(0);
    setRefFileCount(0);
    setProgress(0);
    setProgressMsg("");
    setLoading(false);
    setFailureStage("session");
    setError("session_expired");
  };

  const checkSessionAlive = async (id: string) => {
    const res = await fetch(`${API_URL}/api/session/${encodeURIComponent(id)}/status`);
    if (!res.ok) throw new Error(`${res.status}`);
    const data = await res.json();
    return Boolean(data.exists);
  };

  const downloadFile = async (id: string, ownerSession = sessionId) => {
    const qs = ownerSession ? `?session=${encodeURIComponent(ownerSession)}` : "";
    const res = await fetch(`${API_URL}/api/download/${id}${qs}`);
    if (!res.ok) throw await httpError(res, "report_missing");
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "Research_Starter_Kit.docx";
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const autoDownload = async (id: string, ownerSession: string) => {
    try {
      await downloadFile(id, ownerSession);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg !== "report_missing") throw e;
      const status = await fetchJobStatus(id, ownerSession).catch(() => null);
      if (status?.status !== "done") throw e;
      await new Promise((resolve) => window.setTimeout(resolve, 1200));
      await downloadFile(id, ownerSession);
    }
  };

  const fetchJobStatus = async (id: string, ownerSession: string): Promise<JobStatus> => {
    const qs = new URLSearchParams({ session: ownerSession });
    const res = await fetch(`${API_URL}/api/job/${id}/status?${qs}`, {
      cache: "no-store", signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw await httpError(res, "job_missing");
    return res.json();
  };

  const watchJob = (job: PendingJob, resume = false, alreadyDone = false) => {
    stopWatching.current?.();
    const { jobId: id, sessionId: owner } = job;
    let active = true;
    let stream: EventSource | undefined;
    let timer: number | undefined;
    let attempts = 0;
    stopWatching.current = () => {
      active = false;
      stream?.close();
      window.clearTimeout(timer);
    };

    const finish = (status: JobStatus) => {
      stream?.close();
      setLoading(false);
      setWarnings(status.warnings ?? []);
      const pending = readSaved<PendingJob>(PENDING_JOB_KEY)?.jobId === id;
      if (pending) clearPendingJob();
      const missingStudy = status.status === "done" && id === job.studyJobId && !status.study;
      if (status.status === "error" || missingStudy) {
        const reason = missingStudy ? "study_missing" : reasonCode(status.error);
        const stage = missingStudy ? "study" : status.stage || "analyze";
        setFailureStage(stage);
        setError(reason);
        setStep("analyze");
        if (!resume || pending) {
          void reportFailure(stage, reason, id, job);
        }
        return;
      }
      const completedStep = status.study ? "study" : "done";
      setStep(completedStep);
      setStudy(status.study ?? null);
      setProgress(100);
      setProgressMsg("");
      setError("");
      const saved = readSaved<SavedFlowState>(FLOW_STATE_KEY);
      saveFlowState({
        ...(saved?.jobId === id ? saved : {}), step: completedStep, jobId: id, sessionId: owner,
        studyJobId: job.studyJobId, independent: Boolean(job.studyJobId),
        provider: job.provider, model: job.model, labFileCount: job.paperCount, createdAt: Date.now(),
      });
      if (!status.study && !alreadyDone) void autoDownload(id, owner).catch((err) => {
        if (!active) return;
        const reason = formatFetchError(err);
        setError(reason);
        void reportFailure("auto_download", reason, id, job);
      });
    };

    const poll = async () => {
      if (!active) return;
      let reason = "status_unknown";
      try {
        const status = await fetchJobStatus(id, owner);
        if (!active) return;
        if (status.percent) setProgress(status.percent);
        if (status.status === "done" || status.status === "error") {
          finish(status);
          return;
        }
        if (status.status === "running") {
          reason = "still_running";
          if (attempts < 3) {
            setProgressMsg(locale === "ko" ? "서버에서 분석 중입니다. 진행 상황을 다시 연결합니다." : "The analysis is running. Reconnecting to live updates.");
            timer = window.setTimeout(connect, attempts * 1500);
            return;
          }
        }
      } catch (err) {
        if (!active) return;
        if (formatFetchError(err) === "job_missing") {
          finish({ status: "error", error: "job_missing", stage: "progress_stream" });
          return;
        }
        if (attempts < 3) {
          attempts++;
          timer = window.setTimeout(poll, attempts * 1500);
          return;
        }
      }
      setLoading(false);
      setFailureStage("progress_stream");
      setError(reason);
      void reportFailure("progress_stream", "connection_lost", id, job);
    };

    const reconnect = () => {
      stream?.close();
      window.clearTimeout(timer);
      attempts++;
      setProgressMsg(locale === "ko" ? "실시간 연결이 끊겨 서버에서 작업 상태를 확인하고 있습니다." : "Live updates stopped. Checking the job on the server.");
      void poll();
    };

    const connect = () => {
      if (!active) return;
      stream = new EventSource(`${API_URL}/api/progress/${id}?session=${encodeURIComponent(owner)}`);
      timer = window.setTimeout(reconnect, 45000);
      stream.onmessage = (event) => {
        if (!active) return;
        window.clearTimeout(timer);
        let d;
        try { d = JSON.parse(event.data); } catch { reconnect(); return; }
        if (d.percent > 0) setProgress(d.percent);
        if (d.done) {
          finish({ ...d, status: d.error ? "error" : "done" });
          return;
        }
        if (d.percent >= 0) {
          attempts = 0;
          setProgressMsg(d.message);
        }
        timer = window.setTimeout(reconnect, 45000);
      };
      stream.onerror = reconnect;
    };

    setStudyJobId(job.studyJobId ?? "");
    setIndependent(Boolean(job.studyJobId));
    setStep("analyze");
    setError("");
    setLoading(true);
    setProgressMsg(resume ? c.resumeWait : (locale === "ko" ? "분석을 시작합니다." : "Starting analysis…"));
    if (resume) void poll();
    else connect();
  };

  useEffect(() => {
    let active = true;
    const pending = readSaved<PendingJob>(PENDING_JOB_KEY);
    const saved = readSaved<SavedFlowState>(FLOW_STATE_KEY);
    const job = pending || (saved?.jobId && (saved.step === "analyze" || saved.step === "study" || saved.step === "done")
      ? { ...saved, paperCount: saved.labFileCount } : null);
    if (saved && (!job || saved.sessionId === job.sessionId)) {
      setSessionId(saved.sessionId);
      setProvider(saved.provider);
      setModel(supportedModel(saved.provider, saved.model));
      setLabFileCount(saved.labFileCount);
      setRefFileCount(saved.refFileCount);
      setProjects(saved.projects || []);
      setLabName(saved.labName || "");
      setAssignedProject(saved.assignedProject || "");
      setProfName(saved.profName || "");
      setProfInstructions(saved.profInstructions || "");
      setBgLevel(saved.bgLevel || "beginner");
      setIndependent(Boolean(saved.independent));
    }
    if (job) {
      setJobId(job.jobId);
      setSessionId(job.sessionId);
      setProvider(job.provider);
      setModel(supportedModel(job.provider, job.model));
      setLabFileCount(job.paperCount);
      watchJob(job, true, !pending && saved?.step === "done");
    } else if (saved?.sessionId) {
      setLoading(true);
      void checkSessionAlive(saved.sessionId).then((alive) => {
        if (!active) return;
        if (!alive) expireSavedSession();
        else setReturnStep(saved.step === "scan" ? "scan" : "configure");
      }).catch(() => {
        if (!active) return;
        setFailureStage("session");
        setError("connection_lost");
        setReturnStep(saved.step === "scan" ? "scan" : "configure");
      }).finally(() => { if (active) setLoading(false); });
    }
    return () => { active = false; stopWatching.current?.(); };
  }, []);

  const startJob = (id: string, parentStudyId = "") => {
    setJobId(id);
    const job: PendingJob = {
      jobId: id, studyJobId: parentStudyId, sessionId, provider, model, paperCount, locale, createdAt: Date.now(),
    };
    savePendingJob(job);
    saveFlowState({ step: "analyze", jobId: id, sessionId, studyJobId: parentStudyId });
    watchJob(job);
  };

  const handleAnalyze = async () => {
    setError("");
    setWarnings([]);
    setLoading(true);
    setProgress(0);
    setFailureSubmitted(false);
    try {
      const data = await post("/api/analyze", {
        session_id: sessionId,
        api_provider: provider,
        api_key: apiKey,
        model,
        assigned_project: assignedProject,
        professor_name: profName,
        professor_instructions: profInstructions,
        student_level: bgLevel,
        language: locale,
        independent_mode: independent,
      });
      startJob(data.job_id, independent ? data.job_id : "");
    } catch (e) {
      const msg = formatFetchError(e);
      if (msg === "session_expired") {
        expireSavedSession();
        return;
      }
      setError(msg);
      reportFailure("analyze_start", msg);
      setLoading(false);
    }
  };

  const handleStudyAction = async (reflection?: { limitations: string[]; hypothesis: string }) => {
    if (loading || !study || !studyJobId || !apiKey.trim() || (!reflection && !study.feedback)) return;
    const action = reflection ? "feedback" : "reveal";
    setError("");
    setLoading(true);
    setFailureSubmitted(false);
    try {
      const data = await post(`/api/job/${encodeURIComponent(studyJobId)}/${action}`, {
        session_id: sessionId, api_key: apiKey, ...reflection,
      });
      if (reflection) {
        if (typeof data.feedback !== "string" || !data.feedback.trim()) throw new Error("json_parse_failure");
        setStudy({ ...study, feedback: data.feedback });
        setLoading(false);
      } else {
        if (!data.job_id) throw new Error("job_missing");
        setProgress(0);
        startJob(data.job_id, studyJobId);
      }
    } catch (e) {
      const reason = formatFetchError(e);
      setError(reason);
      setLoading(false);
      void reportFailure(action, reason, studyJobId);
    }
  };

  const returnToStudy = () => {
    clearPendingJob();
    setJobId(studyJobId);
    setProgress(0);
    saveFlowState({ step: "study", jobId: studyJobId });
    watchJob({ jobId: studyJobId, studyJobId, sessionId, provider, model, paperCount, locale, createdAt: Date.now() }, true, true);
  };

  const handleSubmitReview = async () => {
    if (!jobId || reviewSaving || reviewSubmitted) return;
    setReviewSaving(true);
    setReviewError(false);
    try {
      const qs = sessionId ? `?session=${encodeURIComponent(sessionId)}` : "";
      const data = await post(`/api/review/${jobId}${qs}`, {
        review_name: reviewName.trim(),
        review_field: reviewField.trim(),
        review_position: reviewPosition,
        review_stars: reviewStars,
        review_comment: reviewComment.trim(),
      });
      if (!data.ok) throw new Error();
      if (data.review) {
        reviewRequest.current++;
        setExistingReviews((reviews) => [...reviews, data.review]);
      } else {
        await fetchReviews();
      }
      setReviewSubmitted(true);
    } catch {
      setReviewError(true);
    } finally {
      setReviewSaving(false);
    }
  };

  const handleDownload = async () => {
    setError("");
    try {
      await downloadFile(jobId);
      clearPendingJob();
    } catch (e) {
      const reason = formatFetchError(e);
      setError(reason);
      void reportFailure("download", reason);
    }
  };

  const returnToSettings = () => {
    stopWatching.current?.();
    clearPendingJob();
    setError("");
    setWarnings([]);
    setProgress(0);
    setJobId("");
    setFailureSubmitted(false);
    const next = step === "scan" ? "scan" : "configure";
    setStudyJobId("");
    setStudy(null);
    saveFlowState({ step: next, jobId: "", studyJobId: "" });
    setReturnStep(next);
    setStep("setup");
  };

  const handleSubmitFailure = async () => {
    try {
      const response = await fetch(`${API_URL}/api/failure-feedback`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          job_id: jobId,
          provider,
          model,
          paper_count: paperCount,
          stage: failureStage,
          error,
          user_comment: failureComment,
          contact: failureContact,
        }),
      });
      setFailureSubmitted(response.ok);
    } catch {
      // Silent fail — feedback is best-effort. User can retry if needed.
    }
  };

  const handleReset = () => {
    stopWatching.current?.();
    clearPendingJob();
    setStudyJobId("");
    setStudy(null);
    setIndependent(false);
    setWarnings([]);
    setReturnStep(null);
    setReviewError(false);
    setLoading(false);
    clearFlowState();
    setStep("setup");
    setLabFiles([]); setRefFiles([]); setSessionId(""); setProjects([]);
    setLabFileCount(0); setRefFileCount(0);
    setAssignedProject(""); setBgLevel("beginner"); setProfInstructions(""); setJobId("");
    setProgress(0); setProgressMsg(""); setError("");
    setFailureStage("analyze");
    setReviewName(""); setReviewField(""); setReviewPosition(""); setReviewStars(0); setReviewComment(""); setReviewSubmitted(false);
    setFailureComment(""); setFailureContact(""); setFailureSubmitted(false);
  };

  return (
    <>
      <ReviewSky names={[...originalStars, ...existingReviews.map((r) => r.name)]} locale={locale} />
      <main className="max-w-2xl mx-auto px-6 py-16 relative">
        {/* Top nav */}
        <div className="flex items-center justify-between mb-10">
          <Link
            href={locale === "ko" ? "/" : "/en"}
            className="inline-flex items-center gap-2 text-zinc-500 hover:text-zinc-300 text-sm transition-colors"
          >
            {c.backHome}
          </Link>
          <Link
            href={c.langSwitchHref}
            className="text-xs font-mono text-zinc-600 hover:text-violet-400 transition-colors border border-zinc-800 hover:border-violet-500/40 px-2 py-1 rounded"
          >
            {c.langSwitch}
          </Link>
        </div>

        <h1 className="text-3xl font-bold text-zinc-100 mb-2">Research Starter Kit</h1>
        <p className="text-zinc-500 text-sm mb-10">{c.subtitle}</p>

        <StepBar current={step} locale={locale} />

        {error && (
          <FailureNotice stage={failureStage} reason={error} locale={locale} model={model} progress={progress} />
        )}
        {warnings.length > 0 && <WarningList warnings={warnings} locale={locale} />}
        {step === "setup" && returnStep && (
          <p className="mb-5 rounded-lg border border-violet-400/25 bg-violet-400/5 p-4 text-sm leading-relaxed text-violet-200">
            {locale === "ko" ? "업로드와 설정을 이어서 사용합니다. API 키를 확인한 뒤 계속하세요." : "Resume with your existing files and settings. Verify your API key to continue."}
          </p>
        )}
        {error && (step === "scan" || step === "configure") && (
          <button onClick={returnToSettings} className="mb-6 text-sm text-violet-300 underline">
            {locale === "ko" ? "API 키 또는 모델 변경" : "Change API key or model"}
          </button>
        )}

        {/* ── Step: setup ── */}
        {step === "setup" && (
          <div className="space-y-6">
            <div>
              <label className="block text-sm text-zinc-400 mb-3">{c.providerLabel}</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(["claude", "openai", "gemini", "openrouter"] as Provider[]).map((p) => (
                  <button
                    key={p}
                    disabled={loading}
                    onClick={() => {
                      if (provider === p) return;
                      setApiKey("");
                      setError("");
                      setProvider(p);
                      setModel(MODELS[p][0]);
                    }}
                    className={`py-2.5 px-3 rounded-lg border text-sm font-medium transition-all ${
                      provider === p
                        ? "border-violet-500 bg-violet-500/10 text-violet-300"
                        : "border-zinc-700 text-zinc-500 hover:border-zinc-500"
                    }`}
                  >
                    {PROVIDER_LABELS[locale][p]}
                  </button>
                ))}
              </div>
            </div>

            {provider === "gemini" && (
              <div className="p-3 rounded-lg bg-amber-500/5 border border-amber-500/20">
                <p className="text-xs text-amber-400">{c.geminiWarning}</p>
              </div>
            )}

            {/* API key signup guide — one box per selected provider */}
            <div className="p-3 rounded-lg bg-violet-500/5 border border-violet-500/20">
              <p className="text-xs text-zinc-400 leading-relaxed">
                {PROVIDER_GUIDES[provider][locale]}
              </p>
              <a
                href={PROVIDER_GUIDES[provider].url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-violet-400 hover:text-violet-300 underline mt-1.5 inline-block"
              >
                {locale === "en" ? "Open signup page ↗" : "API 키 발급 페이지 열기 ↗"}
              </a>
            </div>

            <div>
              <label className="block text-sm text-zinc-400 mb-2">{c.apiKeyLabel}</label>
              <input
                type="password"
                disabled={loading}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
                placeholder={
                  provider === "claude" ? "sk-ant-..."
                  : provider === "openai" ? "sk-..."
                  : provider === "openrouter" ? "sk-or-v1-..."
                  : "AIza..."
                }
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors font-mono"
              />
              <p className="text-xs text-zinc-600 mt-1">{c.apiKeyNote}</p>
            </div>

            <div>
              <label className="block text-sm text-zinc-400 mb-2">{c.modelLabel}</label>
              <select
                disabled={loading}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-sm text-zinc-100 focus:outline-none focus:border-violet-500 transition-colors"
              >
                {MODELS[provider].map((m) => {
                  const cap = MODEL_OUTPUT_CAP[m] ?? 8192;
                  const maxPapers = Math.min(MAX_FILE_COUNT, Math.max(1, Math.floor((cap * 0.85 - 4000) / 2000)));
                  return (
                    <option key={m} value={m}>
                      {m} ({locale === "en" ? `≤${maxPapers} papers` : `≤${maxPapers}편 권장`})
                    </option>
                  );
                })}
              </select>
            </div>

            <button
              disabled={!apiKey.trim() || loading}
              onClick={async () => {
                setError("");
                setLoading(true);
                try {
                  await post("/api/preflight", { api_provider: provider, api_key: apiKey, model });
                  setStep(returnStep ?? "upload");
                  setReturnStep(null);
                } catch (e) {
                  const msg = formatFetchError(e);
                  setError(msg);
                  void reportFailure("preflight", msg, "");
                } finally {
                  setLoading(false);
                }
              }}
              className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-30 disabled:cursor-not-allowed text-white font-medium transition-colors"
            >
              {loading ? (locale === "ko" ? "API 키 점검 중..." : "Checking API key...") : c.nextBtn}
            </button>

            {/* ── User reviews ── */}
            {existingReviews.length > 0 && (
              <div className="space-y-3 pt-4 border-t border-zinc-800">
                <h3 className="text-sm font-medium text-zinc-400">{c.reviewsTitle}</h3>
                {existingReviews.slice().reverse().map((r, i) => (
                  <div key={i} className="p-3 rounded-lg border border-zinc-800 bg-zinc-900/50">
                    <div className="flex items-center gap-2 mb-1">
                      {r.stars > 0 && (
                        <span className={`text-sm ${r.stars >= 4 ? "text-amber-400" : "text-zinc-500"}`}>
                          {"★".repeat(Math.min(5, r.stars))}{"☆".repeat(Math.max(0, 5 - r.stars))}
                        </span>
                      )}
                      {r.name && (
                        <span className={`text-xs font-medium break-all ${
                          r.position === "박사" || r.position === "Ph.D." ? "text-amber-400"
                          : r.position === "박사과정" || r.position === "Ph.D. student" ? "text-zinc-300"
                          : r.position === "석사과정" || r.position === "Master's" ? "text-gray-400"
                          : "text-gray-600"
                        }`}>
                          @{String(r.name).replace(/^@/, "")}
                        </span>
                      )}
                      {(r.position || r.field) && (
                        <span className="text-xs text-zinc-500">
                          {[r.position, r.field].filter(Boolean).join("  ·  ")}
                        </span>
                      )}
                    </div>
                    {r.comment && <p className="text-sm text-zinc-300 break-words">{r.comment}</p>}
                    {(r.provider || r.model) && (
                      <p className="text-xs text-zinc-600 mt-1">
                        {c.reviewModelLabel}: {[r.provider, r.model].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ── Step: upload ── */}
        {step === "upload" && (
          <div className="space-y-6">
            <DropZone label={c.labFilesLabel} files={labFiles} onChange={setLabFiles} locale={locale} />
            <DropZone label={c.refFilesLabel} files={refFiles} onChange={setRefFiles} locale={locale} />
            <div className="flex gap-3">
              <button
                onClick={() => { setError(""); setStep("setup"); }}
                className="py-3 px-5 rounded-lg border border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-300 text-sm transition-all"
              >
                {c.prevBtn}
              </button>
              <button
                disabled={labFiles.length === 0 || loading}
                onClick={handleUpload}
                className="flex-1 py-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-30 disabled:cursor-not-allowed text-white font-medium transition-colors"
              >
                {loading ? c.uploadingBtn : c.uploadBtn(labFiles.length)}
              </button>
            </div>
          </div>
        )}

        {/* ── Step: scan ── */}
        {step === "scan" && (
          <div className="space-y-6">
            <div className="p-5 rounded-xl bg-zinc-900 border border-zinc-800">
              <p className="text-sm text-zinc-400 mb-1">{c.uploadDoneLabel}</p>
              <p className="text-zinc-100 font-medium">{c.uploadSummary(paperCount, referenceCount)}</p>
            </div>
            <div className="p-5 rounded-xl bg-violet-500/5 border border-violet-500/20">
              <p className="text-sm text-violet-300 font-medium mb-1">{c.scanStageLabel}</p>
              <p className="text-zinc-500 text-sm">{c.scanStageDesc}</p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => { setError(""); setWarnings([]); setStep("upload"); }}
                className="py-3 px-5 rounded-lg border border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-300 text-sm transition-all"
              >
                {c.prevBtn}
              </button>
              <button
                disabled={loading}
                onClick={handleScan}
                className="flex-1 py-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-30 text-white font-medium transition-colors"
              >
                {loading ? c.scanningBtn : c.scanBtn}
              </button>
            </div>
          </div>
        )}

        {/* ── Step: configure ── */}
        {step === "configure" && (
          <div className="space-y-6">
            <fieldset disabled={loading} className="space-y-2">
              <legend className="mb-2 text-sm text-zinc-400">{c.modeLabel}</legend>
              {[false, true].map((isIndependent) => (
                <label key={String(isIndependent)} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-4 transition-colors ${independent === isIndependent ? "border-violet-500/60 bg-violet-500/5" : "border-zinc-700 hover:border-zinc-500"}`}>
                  <input type="radio" name="analysis-mode" className="mt-1 accent-violet-500"
                    checked={independent === isIndependent} onChange={() => setIndependent(isIndependent)} />
                  <span>
                    <span className="block text-sm font-medium text-zinc-100">{isIndependent ? c.independentMode : c.generalMode}</span>
                    <span className="mt-1 block break-keep text-xs leading-relaxed text-zinc-400">{isIndependent ? c.independentDesc : c.generalDesc}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            {labName && (
              <div className="p-4 rounded-lg bg-zinc-900 border border-zinc-800">
                <p className="text-xs text-zinc-500 mb-1">{c.labNameLabel}</p>
                <p className="text-zinc-200 font-medium">{labName}</p>
              </div>
            )}
            {projects.length > 0 && (
              <div>
                <label className="block text-sm text-zinc-400 mb-3">{c.projectsLabel}</label>
                <div className="space-y-2">
                  <label className="flex items-start gap-3 p-3 rounded-lg border border-zinc-700 cursor-pointer hover:border-zinc-500 transition-colors">
                    <input
                      type="radio"
                      name="project"
                      value=""
                      checked={assignedProject === ""}
                      onChange={() => setAssignedProject("")}
                      className="mt-1 accent-violet-500"
                    />
                    <div>
                      <p className="text-sm text-zinc-300 font-medium">{c.noProjectOption}</p>
                      <p className="text-xs text-zinc-600">{c.noProjectDesc}</p>
                    </div>
                  </label>
                  {projects.map((p) => (
                    <label
                      key={p.id}
                      className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                        assignedProject === p.name
                          ? "border-violet-500/50 bg-violet-500/5"
                          : "border-zinc-700 hover:border-zinc-500"
                      }`}
                    >
                      <input
                        type="radio"
                        name="project"
                        value={p.name}
                        checked={assignedProject === p.name}
                        onChange={() => setAssignedProject(p.name)}
                        className="mt-1 accent-violet-500"
                      />
                      <div>
                        <p className="text-sm text-zinc-200 font-medium">{p.name}</p>
                        <p className="text-xs text-zinc-500 mt-0.5">{p.description}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </div>
            )}
            <div>
              <label className="block text-sm text-zinc-400 mb-2">{c.profNameLabel}</label>
              <input
                type="text"
                value={profName}
                onChange={(e) => setProfName(e.target.value)}
                placeholder={c.profNamePlaceholder}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-sm text-zinc-400 mb-2">{c.bgLevelLabel}</label>
              <div className="grid grid-cols-3 gap-2">
                {(["beginner", "intermediate", "advanced"] as const).map((lvl, i) => (
                  <button
                    key={lvl}
                    onClick={() => setBgLevel(lvl)}
                    className={`py-2.5 px-2 rounded-lg border text-xs font-medium transition-all ${
                      bgLevel === lvl
                        ? "border-violet-500 bg-violet-500/10 text-violet-300"
                        : "border-zinc-700 text-zinc-500 hover:border-zinc-500"
                    }`}
                  >
                    {c.bgLevelOptions[i]}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm text-zinc-400 mb-2">{c.instrLabel}</label>
              <textarea
                value={profInstructions}
                onChange={(e) => setProfInstructions(e.target.value)}
                placeholder={c.instrPlaceholder}
                rows={3}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors resize-none"
              />
            </div>
            {/* Capacity warning: raise this before the user commits to a
                multi-minute analyze job with a too-small model. */}
            {(() => {
              const cap = estimateCapacity(paperCount, model);
              if (cap.ratio >= 1.0) {
                return (
                  <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/40">
                    <p className="text-sm text-red-400 font-semibold mb-1">
                      {c.capacityDangerTitle(paperCount, model)}
                    </p>
                    <p className="text-xs text-red-300/80 leading-relaxed">
                      {c.capacityDangerBody(cap.maxSafe)}
                    </p>
                  </div>
                );
              }
              if (cap.ratio >= 0.75) {
                return (
                  <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/40">
                    <p className="text-sm text-amber-400 font-semibold mb-1">
                      {c.capacityWarnTitle(paperCount, model)}
                    </p>
                    <p className="text-xs text-amber-300/80 leading-relaxed">
                      {c.capacityWarnBody(cap.maxSafe)}
                    </p>
                  </div>
                );
              }
              return null;
            })()}
            <div className="p-4 rounded-lg bg-amber-500/5 border border-amber-500/20">
              <p className="text-xs text-amber-400 font-medium mb-1">{c.costTitle}</p>
              <p className="text-xs text-zinc-500">{c.costDesc}</p>
            </div>

            <div className="flex gap-3">
              <button
                disabled={loading}
                onClick={() => { setError(""); setWarnings([]); setStep("scan"); }}
                className="py-3 px-5 rounded-lg border border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-300 text-sm transition-all"
              >
                {c.prevBtn}
              </button>
              <button
                disabled={loading}
                onClick={handleAnalyze}
                className="flex-1 py-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-40 text-white font-medium transition-colors"
              >
                {c.analyzeBtn}
              </button>
            </div>
          </div>
        )}

        {step === "study" && study && (
          <StudyGuide study={study} locale={locale} model={model} apiKey={apiKey} onKeyChange={setApiKey}
            onAction={handleStudyAction} onReset={handleReset} loading={loading} />
        )}

        {/* ── Step: analyze ── */}
        {step === "analyze" && (
          <div className="space-y-6">
            {!error && <div className="p-6 rounded-xl bg-zinc-900 border border-zinc-800">
              <div className="flex items-center justify-between mb-4">
                <p className="text-sm font-medium text-zinc-300">{c.analyzingTitle}</p>
                <p className="text-sm font-mono text-violet-400">{progress}%</p>
              </div>
              <div className="h-2 bg-zinc-800 rounded-full overflow-hidden mb-4">
                <div
                  className="h-full bg-violet-500 rounded-full transition-all duration-500"
                  style={{ width: `${progress}%` }}
                />
              </div>
              <p className="text-sm text-zinc-500 min-h-[1.25rem]">{progressMsg}</p>
            </div>}
            {!error && <div className="p-4 rounded-lg bg-zinc-900/50 border border-zinc-800">
              <p className="text-xs text-zinc-400">{studyJobId && studyJobId === jobId ? c.studyWait : c.analyzeWait}</p>
            </div>}
            {error && (
              <>
                {waiting ? (
                  <button
                    onClick={() => watchJob({ jobId, studyJobId, sessionId, provider, model, paperCount, locale, createdAt: Date.now() }, true)}
                    className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm"
                  >
                    {locale === "ko" ? "기존 작업 상태 확인" : "Check this job again"}
                  </button>
                ) : studyJobId && studyJobId !== jobId ? (
                  <button onClick={returnToStudy} className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm">
                    {locale === "ko" ? "내 피드백으로 돌아가기" : "Return to my feedback"}
                  </button>
                ) : error !== "job_missing" && error !== "report_missing" && (
                  <button onClick={returnToSettings} className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm">
                    {locale === "ko" ? "API와 분석 설정 다시 확인" : "Review API and analysis settings"}
                  </button>
                )}
                <button onClick={handleReset} className="w-full rounded-lg border border-zinc-700 py-2.5 text-sm text-zinc-300 hover:border-zinc-400">
                  {c.restartBtn}
                </button>

                {/* ── Failure feedback form ── */}
                <div className="p-4 rounded-xl border border-amber-500/30 bg-amber-500/5 space-y-3">
                  <div>
                    <p className="text-sm text-amber-300 font-medium mb-1">{c.failureTitle}</p>
                    <p className="text-xs text-zinc-500 leading-relaxed">{c.failureDesc}</p>
                  </div>
                  {failureSubmitted ? (
                    <p className="text-sm text-emerald-400 text-center py-2">{c.failureSubmitted}</p>
                  ) : (
                    <>
                      <div>
                        <label className="block text-xs text-zinc-500 mb-1">{c.failureCommentLabel}</label>
                        <textarea
                          value={failureComment}
                          onChange={(e) => setFailureComment(e.target.value)}
                          placeholder={c.failureCommentPlaceholder}
                          rows={2}
                          className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-500 transition-colors resize-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-zinc-500 mb-1">{c.failureContactLabel}</label>
                        <input
                          type="text"
                          value={failureContact}
                          onChange={(e) => setFailureContact(e.target.value)}
                          placeholder={c.failureContactPlaceholder}
                          className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-amber-500 transition-colors"
                        />
                      </div>
                      <button
                        onClick={handleSubmitFailure}
                        disabled={!failureComment.trim()}
                        className="w-full py-2 rounded-lg bg-amber-600/80 hover:bg-amber-500 disabled:opacity-30 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors"
                      >
                        {c.failureSubmitBtn}
                      </button>
                    </>
                  )}
                </div>
              </>
            )}
          </div>
        )}

        {/* ── Step: done ── */}
        {step === "done" && (
          <div className="space-y-6">
            <div className="py-8 text-center">
              <div className="w-16 h-16 rounded-full bg-violet-500/10 border border-violet-500/30 flex items-center justify-center mx-auto mb-6">
                <span className="text-3xl">✓</span>
              </div>
              <h2 className="text-2xl font-bold text-zinc-100 mb-2">
                {warnings.length ? (locale === "ko" ? "일부 항목을 제외하고 보고서를 만들었습니다" : "Report ready with some omissions") : c.doneTitle}
              </h2>
              <p className="text-zinc-400 text-sm">{c.doneDesc}</p>
            </div>

            {/* ── Review ── */}
            <div className="p-4 rounded-xl border border-zinc-800 bg-zinc-900/50 space-y-4">
              <div>
                <p className="text-sm text-zinc-300 font-medium mb-1">{c.reviewLabel}</p>
                <p className="text-xs leading-relaxed text-zinc-400">{c.reviewDesc}</p>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">{c.reviewNameLabel}</label>
                  <input
                    type="text"
                    maxLength={60}
                    value={reviewName}
                    onChange={(e) => setReviewName(e.target.value)}
                    placeholder={c.reviewNamePlaceholder}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
                <div>
                  <label className="block text-xs text-zinc-500 mb-1">{c.reviewFieldLabel}</label>
                  <input
                    type="text"
                    value={reviewField}
                    onChange={(e) => setReviewField(e.target.value)}
                    placeholder={c.reviewFieldPlaceholder}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-2">{c.reviewPositionLabel}</label>
                <div className="flex flex-wrap gap-2">
                  {c.reviewPositionOptions.map((opt) => (
                    <button
                      key={opt}
                      onClick={() => setReviewPosition(reviewPosition === opt ? "" : opt)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                        reviewPosition === opt
                          ? "border-violet-500 bg-violet-500/10 text-violet-300"
                          : "border-zinc-700 text-zinc-500 hover:border-zinc-500"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-2">{c.reviewStarsLabel}</label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      onClick={() => setReviewStars(reviewStars === n ? 0 : n)}
                      className={`text-2xl transition-colors ${n <= reviewStars ? "text-amber-400" : "text-zinc-700 hover:text-zinc-500"}`}
                    >
                      ★
                    </button>
                  ))}
                  {reviewStars > 0 && (
                    <span className="text-xs text-zinc-600 self-center ml-1">{reviewStars}/5</span>
                  )}
                </div>
              </div>
              <div>
                <label className="block text-xs text-zinc-500 mb-1">{c.reviewCommentLabel}</label>
                <textarea
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder={c.reviewCommentPlaceholder}
                  rows={2}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-600 focus:outline-none focus:border-violet-500 transition-colors resize-none"
                />
              </div>
              {reviewError && (
                <p role="alert" className="text-sm text-rose-300">
                  {locale === "ko" ? "리뷰 등록을 확인하지 못했습니다. 입력한 내용을 확인하고 다시 시도하세요." : "The review could not be confirmed. Check your entry and try again."}
                </p>
              )}
              {reviewSubmitted ? (
                <p role="status" className="text-sm text-emerald-400 text-center">{c.reviewSubmitted}</p>
              ) : (
                <button
                  onClick={handleSubmitReview}
                  disabled={reviewSaving || (!reviewName.trim() && !reviewField.trim() && !reviewStars && !reviewComment.trim())}
                  className="w-full py-2 rounded-lg bg-zinc-700 hover:bg-zinc-600 disabled:opacity-30 disabled:cursor-not-allowed text-zinc-200 text-sm transition-colors"
                >
                  {reviewSaving ? (locale === "ko" ? "등록 중…" : "Saving…") : c.reviewSubmitBtn}
                </button>
              )}
            </div>

            <button
              onClick={handleDownload}
              className="w-full py-4 rounded-xl bg-violet-600 hover:bg-violet-500 text-white font-semibold text-lg transition-colors"
            >
              {c.downloadBtn}
            </button>

            <button
              onClick={handleReset}
              className="w-full py-3 rounded-xl border border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-300 text-sm transition-all"
            >
              {c.restartBtn}
            </button>
            <p className="text-xs text-zinc-600 text-center">{c.disclaimer}</p>
          </div>
        )}
      </main>
    </>
  );
}
