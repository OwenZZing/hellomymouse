"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import catalog from "./models.json";
import ReviewSky from "./ReviewSky";
import { FailureNotice, WarningList, httpError, reasonCode, type JobStatus, type AnalysisWarning } from "./FailureNotice";
import HandbookFiles, { downloadParams, retryPlan, type DownloadTarget } from "./HandbookFiles";
import PriceGuide from "./PriceGuide";

const originalReviewers = ["kseo_nkook", "infp_horong", "eunsuniverse", "금붕어탐사대", "김진영", "체강삼라"];

function readSaved<T extends { createdAt: number }>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const { studyJobId, independent, ...saved } = JSON.parse(raw);
      if (!Number.isFinite(saved.createdAt) || Date.now() - saved.createdAt >= 24 * 3600 * 1000) {
        localStorage.removeItem(key);
        return null;
      }
      const unfinished = saved.step === "study" || (studyJobId && studyJobId === saved.jobId);
      if (unfinished) {
        if (key === TOOL_CONFIG.handbook.pendingKey) {
          localStorage.removeItem(key);
          return null;
        }
        saved.step = "configure";
        saved.jobId = "";
      }
      if (unfinished || studyJobId !== undefined || independent !== undefined) {
        localStorage.setItem(key, JSON.stringify(saved));
      }
      return saved as T;
    }
  } catch {}
  return null;
}

// ── Types ─────────────────────────────────────────────────────

type Provider = "claude" | "openai" | "gemini" | "openrouter";
type Locale = "ko" | "en";
export const TOOL_CONFIG = {
  handbook: {
    title: "Research Starter Kit",
    endpoint: "/api/analyze",
    pendingKey: "hypothesis_maker_pending_job",
    flowKey: "hypothesis_maker_flow_state",
  },
  hypotheses: {
    title: "Hypothesis Maker",
    endpoint: "/api/hypotheses",
    pendingKey: "hypotheses_pending_job",
    flowKey: "hypotheses_flow_state",
  },
} as const;

type Tool = keyof typeof TOOL_CONFIG;

export function matchesTool(tool: Tool, status: JobStatus) {
  if (status.tool && status.tool !== tool) return false;
  return !status.files?.some(file => (file.id === "hypotheses") !== (tool === "hypotheses"));
}

interface Project {
  id: number;
  name: string;
  description: string;
  related_papers: string[];
}

type Step = "setup" | "upload" | "scan" | "configure" | "analyze" | "done";

interface PendingJob {
  jobId: string;
  sessionId: string;
  provider: Provider;
  model: string;
  paperCount: number;
  locale: Locale;
  createdAt: number;
}

const emptyProfile = { lab_name: "", major: "", experience: "", known_skills: "", goal: "" };

interface SavedFlowState {
  step: Step;
  sessionId: string;
  jobId: string;
  provider: Provider;
  model: string;
  labFileCount: number;
  refFileCount: number;
  projects: Project[];
  scanWarnings?: AnalysisWarning[];
  profile?: typeof emptyProfile;
  language?: Locale;
  assignedProject: string;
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
const REPLACEMENTS: Partial<Record<Provider, Record<string, string>>> = catalog.replacements;

function supportedModel(provider: Provider, model: string): string {
  const migrated = REPLACEMENTS[provider]?.[model] ?? model;
  return MODELS[provider].includes(migrated) ? migrated : MODELS[provider][0];
}

const PROVIDER_LABELS: Record<Locale, Record<Provider, string>> = {
  ko: {
    claude: "Claude (Anthropic)",
    openai: "GPT (OpenAI)",
    gemini: "Gemini (Google)",
    openrouter: "OpenRouter (무료)",
  },
  en: {
    claude: "Claude (Anthropic)",
    openai: "GPT (OpenAI)",
    gemini: "Gemini (Google)",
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
    introLines: ["선배에게 물어보기엔 너무 애매하고,", "혼자하기엔 너무 막막한 것들을 위하여"],
    kitIntro: "논문 PDF를 올리면 ‘우리 연구실 사용설명서’를 Word 문서 한 권으로 만들어요. 00에서 첫 논문을 고르세요. 논문을 읽거나 랩미팅을 준비하다 막히면 목차에서 낯선 용어와 방법을 찾아보고, 원문으로 돌아가 내 말로 설명해 보세요.",
    steps: ["API 설정", "PDF 업로드", "프로젝트 파악", "분석 설정", "분석 중", "완료"],
    geminiWarning: "논문마다 API를 호출합니다. 여러 편을 분석할 때는 Google AI Studio에서 분당·일일 요청 한도를 먼저 확인하세요.",
    apiKeyLabel: "API 키",
    apiKeyNote: "API 키는 서버에 저장되지 않습니다.",
    modelLabel: "모델",
    providerLabel: "AI 제공자",
    nextBtn: "다음 →",
    labFilesLabel: "연구실 논문 PDF (필수, 1~20편)",
    refFilesLabel: "외부 추천 논문 PDF (선택, 최대 20편) · 교수님이 추천한 외부 논문은 연구실 장비와 기술 집계에서 제외합니다.",
    dropHint: "PDF 파일을 여기로 끌어오거나 클릭해서 선택하세요.",
    dropMulti: "여러 파일을 한 번에 선택할 수 있습니다.",
    dropAdd: "+ 클릭하거나 파일을 끌어와서 추가하세요.",
    prevBtn: "← 이전",
    uploadBtn: (n: number) => `파일 ${n}개 업로드 →`,
    uploadingBtn: "업로드 중...",
    uploadDoneLabel: "업로드 완료",
    uploadSummary: (lab: number, ref: number) =>
      `연구실 논문 ${lab}편` + (ref > 0 ? ` · 참고 논문 ${ref}편` : ""),
    scanStageLabel: "연구실 프로젝트 살펴보기",
    scanStageDesc: "논문을 바탕으로 연구실의 주요 프로젝트를 파악합니다. 선택한 모델과 사용량에 따라 API 요금이 발생할 수 있습니다.",
    scanBtn: "프로젝트 파악 시작 →",
    scanningBtn: "스캔 중...",
    projectsLabel: "배정받은 프로젝트 (선택)",
    noProjectOption: "전체 프로젝트",
    noProjectDesc: "연구 주제별로 살펴봅니다. 프로젝트를 고르면 해당 주제를 먼저 소개한 뒤 전체 연구 흐름을 보여 줍니다.",
    ownProject: "배정된 프로젝트 직접 입력 (선택)",
    bgLevelLabel: "어떤 설명부터 보고 싶으세요?",
    bgLevelOptions: ["입문자 · 쉬운 설명과 선수 개념", "기초 전공자 · 논문과 데이터 해석", "연구 경험자 · 분야의 특징과 방법 차이"],
    language: "문서 언어",
    profileTitle: "내 배경과 목표로 맞춤 설정 (선택)",
    profileNote: "비워 둬도 설명서를 만들 수 있어요. 연구실 이름은 직접 입력한 경우에만 넣습니다. 개인 정보나 비공개 내용은 적지 마세요.",
    profileLabels: { lab_name: "연구실 이름", major: "전공", experience: "연구 경험", known_skills: "이미 아는 기술", goal: "학습 목표" },
    instrLabel: "지도교수 지시사항",
    instrPlaceholder: "먼저 읽을 논문이나 중점적으로 볼 개념이 있다면 적어 주세요.",
    costTitle: "API 비용 안내",
    costDesc: "논문마다 한 번씩 분석한 뒤 주제, 용어, 도구 등을 정리할 때 모델을 추가로 호출해요. 내용과 재시도 횟수에 따라 기존 방식보다 비용이 늘 수 있어요. 분석 결과를 Word 문서로 만드는 데는 모델을 호출하지 않습니다.",
    analyzeBtn: "사용설명서 만들기 →",
    analyzingTitle: "우리 연구실 사용설명서 제작 중",
    analyzeWait: "00부터 04까지 한 권에 담아요. Word 문서가 준비되면 여기서 받을 수 있어요.",
    resumeWait: "이전 분석의 진행 상황을 확인하고 있습니다.",
    downloadBtn: "이전 Word 문서 받기",
    restartBtn: "처음부터 다시",
    disclaimer: "업로드한 논문을 이해하기 위한 AI 참고 자료입니다. 중요한 내용은 원문에서 확인하세요.",
    langSwitch: "English",
    langSwitchHref: "/en/tools/hypothesis-maker",
    reviewLabel: "리뷰 남기기 (선택)",
    reviewDesc: "리뷰는 공개됩니다. 이름이나 별명을 적으면 화면 배경에도 표시됩니다. 익명으로 남기려면 이름을 비워 두세요.",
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
    reviewsTitle: "Research Starter Kit · Hypothesis Maker 공통 리뷰",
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
    subtitle: "A Personalized Research Onboarding Guide for New Graduate Students",
    introLines: ["For the questions you hesitate to ask a labmate", "and the things that feel too daunting to tackle alone."],
    kitIntro: "Upload your papers to create Your Lab Handbook as one Word document. Pick a paper in Chapter 00. As you read or prepare for a lab meeting, use the contents to find unfamiliar terms and methods, revisit the source and explain it in your own words.",
    steps: ["API Setup", "Upload PDFs", "Scan Projects", "Configure", "Analyzing", "Done"],
    geminiWarning: "Analysis makes a separate API call for each paper. Check your per-minute and daily request limits in Google AI Studio before starting a large batch.",
    apiKeyLabel: "API Key",
    apiKeyNote: "Your API key is never stored on the server.",
    modelLabel: "Model",
    providerLabel: "AI Provider",
    nextBtn: "Next →",
    labFilesLabel: "Lab papers (required, 1–20 PDFs)",
    refFilesLabel: "External reading (optional, up to 20 PDFs) · Outside papers recommended by your advisor are excluded from the lab’s equipment and technique counts.",
    dropHint: "Drag & drop PDF files here or click to select",
    dropMulti: "Multiple files supported",
    dropAdd: "+ Click or drag to add more files",
    prevBtn: "← Back",
    uploadBtn: (n: number) => `Upload ${n} file${n === 1 ? "" : "s"} →`,
    uploadingBtn: "Uploading...",
    uploadDoneLabel: "Upload complete",
    uploadSummary: (lab: number, ref: number) =>
      `${lab} lab paper${lab === 1 ? "" : "s"}` + (ref > 0 ? ` · ${ref} reference paper${ref === 1 ? "" : "s"}` : ""),
    scanStageLabel: "Explore your lab’s projects",
    scanStageDesc: "AI scans the papers to identify your lab’s main projects. API charges may apply depending on the model and usage.",
    scanBtn: "Identify Projects →",
    scanningBtn: "Scanning...",
    projectsLabel: "Detected projects — select your assigned project (optional)",
    noProjectOption: "All projects",
    noProjectDesc: "Explore the lab by topic. Choose a project to see it first, followed by the wider research context.",
    ownProject: "Enter your assigned project (optional)",
    bgLevelLabel: "What would you like to see first?",
    bgLevelOptions: ["Beginner · Plain language and prerequisites", "Coursework · Interpreting papers and data", "Research experience · Field and method differences"],
    language: "Document language",
    profileTitle: "Personalize with your background and goals (optional)",
    profileNote: "You can leave these fields blank. A lab name appears only if you enter it. Leave out personal and confidential information.",
    profileLabels: { lab_name: "Lab name", major: "Major", experience: "Research experience", known_skills: "Familiar techniques", goal: "Learning goals" },
    instrLabel: "Advisor’s instructions",
    instrPlaceholder: "Mention any papers or topics your advisor asked you to focus on.",
    costTitle: "API charges",
    costDesc: "Each paper is analyzed once. Organizing topics, terms and tools takes additional calls. Depending on the content and retries, this may cost more than the previous version. Assembling the Word document takes no model calls.",
    analyzeBtn: "Create my handbook →",
    analyzingTitle: "Preparing Your Lab Handbook",
    analyzeWait: "Chapters 00 through 04 go into one Word document. Download it here when it’s ready.",
    resumeWait: "Checking the status of your previous analysis.",
    downloadBtn: "Download previous Word file",
    restartBtn: "Start over",
    disclaimer: "This AI-generated reading aid is based on the uploaded papers. Check important points against the source.",
    langSwitch: "한국어",
    langSwitchHref: "/tools/hypothesis-maker",
    reviewLabel: "Leave a review — optional",
    reviewDesc: "Reviews are public. Your name or nickname will also appear in the background. Leave it blank to stay anonymous.",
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
    reviewsTitle: "Reviews for Research Starter Kit and Hypothesis Maker",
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

const HYPOTHESIS_COPY = {
  ko: {
    subtitle: "논문에서 찾은 질문으로 연구 가설 7개 비교하기",
    kitIntro: "연구실 논문 PDF를 올리면 논문에서 확인된 내용과 아직 풀리지 않은 질문을 바탕으로 가설 7개를 제안해요. Word 보고서에서 가설별 근거와 임팩트 등급을 비교하고, 랩미팅에서 논의할 아이디어를 골라 보세요.",
    langSwitchHref: "/en/tools/hypotheses",
    refFilesLabel: "외부 참고 논문 PDF (선택, 최대 20편) · 연구실 논문과 구분해 가설의 근거를 살펴봅니다.",
    projectsLabel: "집중할 프로젝트 (선택)",
    noProjectDesc: "연구실 논문을 함께 검토합니다. 프로젝트를 고르면 그 주제에 초점을 맞춰 가설을 제안합니다.",
    ownProject: "관심 프로젝트 직접 입력 (선택)",
    bgLevelLabel: "어떤 수준으로 설명할까요?",
    bgLevelOptions: ["입문자 · 쉬운 설명", "기초 전공자 · 근거 해석", "연구 경험자 · 분야별 쟁점"],
    profileNote: "비워 둬도 가설 보고서를 만들 수 있어요. 개인 정보나 비공개 내용은 적지 마세요.",
    profileLabels: { lab_name: "연구실 이름", major: "전공", experience: "연구 경험", known_skills: "이미 아는 기술", goal: "연구 목표" },
    instrPlaceholder: "예를 들어 논문마다 다른 결과가 나온 이유에 초점을 맞춰 주세요.",
    costDesc: "논문을 분석하고 가설과 근거를 정리할 때 모델을 호출합니다. 비용은 모델과 논문 분량, 재시도 횟수에 따라 달라져요. 저장된 결과로 Word 문서만 다시 만들 때는 API 비용이 들지 않습니다.",
    analyzeBtn: "가설 보고서 만들기 →",
    analyzingTitle: "가설 보고서 제작 중",
    analyzeWait: "가설별 근거와 임팩트 등급은 완성된 Word 보고서에서 확인할 수 있어요.",
    downloadBtn: "가설 보고서 받기",
    disclaimer: "AI가 제안한 가설과 임팩트 등급은 토론을 위한 초안입니다. 근거와 한계는 논문 원문에서 확인하세요.",
    reviewCommentPlaceholder: "논문 간 차이를 살펴보며 랩미팅에서 논의할 주제를 고르는 데 도움이 됐어요.",
  },
  en: {
    subtitle: "Compare seven research hypotheses grounded in your papers",
    kitIntro: "Upload your lab’s PDFs to explore seven hypotheses based on published findings and open questions. Compare the evidence and impact rating for each idea in a Word report, then pick a topic for your lab meeting.",
    langSwitchHref: "/tools/hypotheses",
    refFilesLabel: "External reading (optional, up to 20 PDFs) · Evidence from outside papers is kept separate from your lab’s work.",
    projectsLabel: "Project focus (optional)",
    noProjectDesc: "Consider all lab papers together or select a project to focus the hypotheses on that topic.",
    ownProject: "Enter a project of interest (optional)",
    bgLevelLabel: "How much background should the report assume?",
    bgLevelOptions: ["Beginner · Plain language", "Coursework · Interpret the evidence", "Research experience · Field-specific questions"],
    profileNote: "Leave these fields blank for a general report. Omit personal and confidential information.",
    profileLabels: { lab_name: "Lab name", major: "Major", experience: "Research experience", known_skills: "Familiar techniques", goal: "Research goals" },
    instrPlaceholder: "For example, focus on why different papers reached different conclusions.",
    costDesc: "Analyzing the papers and proposing hypotheses uses model calls. Costs depend on the model, paper length and retries. Rebuilding the Word report from saved results requires no API calls.",
    analyzeBtn: "Create hypothesis report →",
    analyzingTitle: "Preparing the hypothesis report",
    analyzeWait: "The completed Word report includes the evidence and impact rating for each hypothesis.",
    downloadBtn: "Download hypothesis report",
    disclaimer: "These AI-generated hypotheses and impact ratings are discussion starters. Check the evidence and limitations in the original papers.",
    reviewCommentPlaceholder: "Comparing findings helped me pick a topic for our lab meeting.",
  },
};

// ── Step indicator ─────────────────────────────────────────────

function StepBar({ current, locale }: { current: Step; locale: Locale }) {
  const STEP_KEYS: Step[] = ["setup", "upload", "scan", "configure", "analyze", "done"];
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
              {labels[i]}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Drop zone ─────────────────────────────────────────────────

function DropZone({
  label, files, otherFiles, onChange, locale,
}: {
  label: string; files: File[]; otherFiles: File[]; onChange: (f: File[]) => void; locale: Locale;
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
        alert(locale === "ko" ? `분류별로 최대 ${MAX_FILE_COUNT}편까지 올릴 수 있습니다.` : `You can upload up to ${MAX_FILE_COUNT} papers per category.`);
        return;
      }
      const totalSize = [...combined, ...otherFiles].reduce((s, f) => s + f.size, 0);
      if (totalSize > MAX_TOTAL_SIZE) {
        alert(locale === "ko" ? "전체 파일 크기가 500MB를 초과합니다." : "The combined file size exceeds 500 MB.");
        return;
      }
      onChange(combined);
    },
    [files, otherFiles, onChange, locale]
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
        tabIndex={0}
        role="button"
        aria-label={label}
        onKeyDown={e => {
          if (e.currentTarget === e.target && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            inputRef.current?.click();
          }
        }}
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
                  aria-label={(locale === "ko" ? "제거 " : "Remove ") + f.name}
                  className="text-zinc-400 hover:text-red-400 ml-2 transition-colors"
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

export default function HypothesisMaker({ locale = "ko", tool = "handbook" }: { locale?: Locale; tool?: Tool }) {
  const config = TOOL_CONFIG[tool];
  const { pendingKey: PENDING_JOB_KEY, flowKey: FLOW_STATE_KEY } = config;
  const c = tool === "hypotheses" ? { ...COPY[locale], ...HYPOTHESIS_COPY[locale] } : COPY[locale];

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
  const [profile, setProfile] = useState(emptyProfile);
  const [language, setLanguage] = useState(locale);
  const [assignedProject, setAssignedProject] = useState("");
  const [bgLevel, setBgLevel] = useState("beginner");
  const [profInstructions, setProfInstructions] = useState("");
  const [jobId, setJobId] = useState("");
  const [result, setResult] = useState<JobStatus>({});
  const [downloadError, setDownloadError] = useState("");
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
  const [scanWarnings, setScanWarnings] = useState<AnalysisWarning[]>([]);
  const [returnStep, setReturnStep] = useState<"scan" | "configure" | null>(null);
  const [failureComment, setFailureComment] = useState("");
  const [failureContact, setFailureContact] = useState("");
  const [failureSubmitted, setFailureSubmitted] = useState(false);
  const stopWatching = useRef<(() => void) | null>(null);
  const waiting = error === "still_running" || error === "status_unknown";
  const plan = retryPlan(result);
  const needsKey = plan?.needsKey;
  const partialFailure = plan?.issue;
  const canRetry = !!plan && !loading && !waiting && !["cache_missing", "job_missing", "session_expired"].includes(error);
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
    if (error || downloadError) document.querySelector('main section[role="alert"]')?.scrollIntoView({ block: "center" });
  }, [error, downloadError]);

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
    setScanWarnings([]);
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
      setAssignedProject("");
      saveFlowState({
        step: "scan",
        sessionId: data.session_id,
        jobId: "",
        labFileCount: labFiles.length,
        refFileCount: refFiles.length,
        projects: [],
        scanWarnings: [],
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
        language: locale,
      });
      setScanWarnings(data.warnings || []);
      setProjects(data.projects || []);
      setStep("configure");
      saveFlowState({
        step: "configure",
        projects: data.projects || [],
        scanWarnings: data.warnings || [],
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
    try { localStorage.setItem(PENDING_JOB_KEY, JSON.stringify(job)); } catch {}
  };

  const clearPendingJob = () => {
    try { localStorage.removeItem(PENDING_JOB_KEY); } catch {}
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
      scanWarnings,
      profile,
      language,
      assignedProject,
      profInstructions,
      bgLevel,
      locale,
      createdAt: Date.now(),
      ...next,
    };
    try { localStorage.setItem(FLOW_STATE_KEY, JSON.stringify(flow)); } catch {}
  };

  const clearFlowState = () => {
    try { localStorage.removeItem(FLOW_STATE_KEY); } catch {}
  };

  const expireSavedSession = () => {
    clearPendingJob();
    clearFlowState();
    setStep(apiKey ? "upload" : "setup");
    setReturnStep(null);
    setWarnings([]);
    setScanWarnings([]);
    setSessionId("");
    setJobId("");
    setProjects([]);
    setResult({});
    setDownloadError("");
    setAssignedProject("");
    setLabFileCount(0);
    setRefFileCount(0);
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

  const handleDownload = async (file?: DownloadTarget) => {
    setDownloadError("");
    try {
      const qs = downloadParams(sessionId, file);
      const res = await fetch(`${API_URL}/api/download/${encodeURIComponent(jobId)}?${qs}`, { cache: "no-store" });
      if (!res.ok) throw await httpError(res, "report_missing");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = file?.filename || (tool === "hypotheses"
        ? (language === "ko" ? "가설 보고서.docx" : "Hypothesis Report.docx")
        : "Research_Starter_Kit.docx");
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      const reason = formatFetchError(e);
      setDownloadError(reason);
      void reportFailure("download", reason);
    }
  };

  const fetchJobStatus = async (id: string, ownerSession: string): Promise<JobStatus> => {
    const qs = new URLSearchParams({ session: ownerSession });
    const res = await fetch(`${API_URL}/api/job/${id}/status?${qs}`, {
      cache: "no-store", signal: AbortSignal.timeout?.(15000),
    });
    if (!res.ok) throw await httpError(res, "job_missing");
    return res.json();
  };

  const watchJob = (job: PendingJob, resume = false) => {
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

    const update = (status: JobStatus) => {
      setResult(status);
      if (status.warnings) setWarnings(status.warnings);
      if (status.message) setProgressMsg(status.message);
    };

    const finish = (status: JobStatus) => {
      stopWatching.current?.();
      update(status);
      setLoading(false);
      const pending = readSaved<PendingJob>(PENDING_JOB_KEY)?.jobId === id;
      if (pending) clearPendingJob();
      if (status.status === "error") {
        const reason = reasonCode(status.error);
        const stage = status.stage || "analyze";
        setFailureStage(stage);
        setError(reason);
        setStep("analyze");
        if (!resume || pending) {
          void reportFailure(stage, reason, id, job);
        }
        return;
      }
      setStep("done");
      setProgressMsg("");
      setError("");
      const issue = retryPlan(status)?.issue;
      if (issue && (!resume || pending)) void reportFailure(issue.stage, issue.reason, id, job);
      const saved = readSaved<SavedFlowState>(FLOW_STATE_KEY);
      saveFlowState({
        ...(saved?.jobId === id ? saved : {}), step: "done", jobId: id, sessionId: owner,
        provider: job.provider, model: job.model, labFileCount: job.paperCount, createdAt: Date.now(),
      });
    };

    const poll = async () => {
      if (!active) return;
      try {
        const status = await fetchJobStatus(id, owner);
        if (!active) return;
        if (!matchesTool(tool, status)) {
          finish({ status: "error", error: "job_missing", stage: "session" });
          return;
        }
        if (status.status === "done" || status.status === "error") {
          finish(status);
          return;
        }
        if (status.status === "running") {
          update(status);
          if (attempts < 3 && typeof EventSource !== "undefined") {
            timer = window.setTimeout(connect, attempts * 1500);
          } else {
            timer = window.setTimeout(poll, 5000);
          }
          return;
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
      setError("status_unknown");
      void reportFailure("progress_stream", "connection_lost", id, job);
    };

    const reconnect = () => {
      if (!active) return;
      stream?.close();
      window.clearTimeout(timer);
      attempts++;
      setProgressMsg(locale === "ko" ? "실시간 연결이 끊겨 서버에서 작업 상태를 확인하고 있습니다." : "Live updates stopped. Checking the job on the server.");
      void poll();
    };

    const connect = () => {
      if (!active) return;
      if (typeof EventSource === "undefined") { void poll(); return; }
      stream = new EventSource(`${API_URL}/api/progress/${encodeURIComponent(id)}?session=${encodeURIComponent(owner)}`);
      timer = window.setTimeout(reconnect, 45000);
      stream.onmessage = (event) => {
        if (!active) return;
        window.clearTimeout(timer);
        let d;
        try { d = JSON.parse(event.data); } catch { reconnect(); return; }
        if (!matchesTool(tool, d)) {
          finish({ status: "error", error: "job_missing", stage: "session" });
          return;
        }
        if (d.done) {
          finish({ ...d, status: d.error ? "error" : "done" });
          return;
        }
        if (d.message || d.files || d.chapters || d.warnings) {
          attempts = 0;
          update({ ...d, status: "running" });
        }
        timer = window.setTimeout(reconnect, 45000);
      };
      stream.onerror = reconnect;
    };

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
    const job = pending || (saved?.jobId && (saved.step === "analyze" || saved.step === "done")
      ? { ...saved, paperCount: saved.labFileCount } : null);
    if (saved && (!job || saved.sessionId === job.sessionId)) {
      setSessionId(saved.sessionId);
      setProvider(saved.provider);
      setModel(supportedModel(saved.provider, saved.model));
      setLabFileCount(saved.labFileCount);
      setRefFileCount(saved.refFileCount);
      setProjects(saved.projects || []);
      setScanWarnings(saved.scanWarnings || []);
      setProfile({ ...emptyProfile, ...saved.profile });
      setLanguage(saved.language || locale);
      setAssignedProject(saved.assignedProject || "");
      setProfInstructions(saved.profInstructions || "");
      setBgLevel(saved.bgLevel || "beginner");
    }
    if (job) {
      setJobId(job.jobId);
      setSessionId(job.sessionId);
      setProvider(job.provider);
      setModel(supportedModel(job.provider, job.model));
      setLabFileCount(job.paperCount);
      watchJob(job, true);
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

  useEffect(() => {
    if (step === "configure" && sessionId) saveFlowState();
  }, [step, sessionId, profile, language, assignedProject, profInstructions, bgLevel]);

  const handleAnalyze = async () => {
    setError("");
    setDownloadError("");
    setResult({});
    setLoading(true);
    setFailureSubmitted(false);
    try {
      const data = await post(config.endpoint, {
        session_id: sessionId,
        api_provider: provider,
        api_key: apiKey,
        model,
        lab_name: profile.lab_name.trim(),
        major: profile.major.trim(),
        experience: profile.experience.trim(),
        known_skills: profile.known_skills.trim(),
        goal: profile.goal.trim(),
        assigned_project: assignedProject.trim(),
        professor_instructions: profInstructions.trim(),
        student_level: bgLevel,
        language,
      });
      setJobId(data.job_id);
      const job = {
        jobId: data.job_id,
        sessionId,
        provider,
        model,
        paperCount,
        locale,
        createdAt: Date.now(),
      };
      savePendingJob(job);
      saveFlowState({ step: "analyze", jobId: data.job_id, sessionId });
      watchJob(job);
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

  const retry = async () => {
    if (!canRetry || (needsKey && !apiKey.trim())) return;
    setLoading(true);
    setError("");
    setDownloadError("");
    setFailureSubmitted(false);
    const job = { jobId, sessionId, provider, model, paperCount, locale, createdAt: Date.now() };
    try {
      await post(`/api/job/${encodeURIComponent(jobId)}/retry`, {
        session_id: sessionId,
        ...(needsKey ? { api_key: apiKey } : {}),
      });
      savePendingJob(job);
      saveFlowState({ step: "analyze" });
      watchJob(job);
    } catch (e) {
      const reason = formatFetchError(e);
      if (["already_running", "nothing_to_retry", "connection_lost"].includes(reason)) {
        watchJob(job, true);
        return;
      }
      if (reason === "api_key_required") setResult(prev => ({ ...prev, needs_api: true }));
      setLoading(false);
      setFailureStage("retry");
      setError(reason);
      void reportFailure("retry", reason);
    }
  };

  const returnToSettings = () => {
    stopWatching.current?.();
    clearPendingJob();
    setError("");
    setWarnings([]);
    setResult({});
    setDownloadError("");
    setJobId("");
    setFailureSubmitted(false);
    const next = step === "scan" ? "scan" : "configure";
    saveFlowState({ step: next, jobId: "" });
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
          stage: error ? failureStage : partialFailure?.stage || "download",
          error: error || partialFailure?.reason || downloadError,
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
    setWarnings([]);
    setScanWarnings([]);
    setReturnStep(null);
    setReviewError(false);
    setLoading(false);
    clearFlowState();
    setStep("setup");
    setLabFiles([]); setRefFiles([]); setSessionId(""); setProjects([]);
    setLabFileCount(0); setRefFileCount(0);
    setAssignedProject(""); setBgLevel("beginner"); setProfInstructions(""); setJobId("");
    setProfile(emptyProfile); setLanguage(locale);
    setResult({}); setDownloadError(""); setProgressMsg(""); setError("");
    setFailureStage("analyze");
    setReviewName(""); setReviewField(""); setReviewPosition(""); setReviewStars(0); setReviewComment(""); setReviewSubmitted(false);
    setFailureComment(""); setFailureContact(""); setFailureSubmitted(false);
  };

  return (
    <>
      <ReviewSky names={[...originalReviewers, ...existingReviews.map((r) => r.name)]} locale={locale} />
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

        <h1 className="text-3xl font-bold text-zinc-100 mb-2">{config.title}</h1>
        <div className="mb-8">
          <p className="text-sm font-medium text-violet-300">{c.subtitle}</p>
          {step === "setup" && (
            <>
              {tool === "handbook" && <p className="mt-4 break-keep text-base font-medium leading-relaxed text-zinc-200">{c.introLines[0]}<br />{c.introLines[1]}</p>}
              <p className="mt-3 break-keep text-sm leading-relaxed text-zinc-400">{c.kitIntro}</p>
            </>
          )}
        </div>

        <StepBar current={step} locale={locale} />

        {error && (
          <FailureNotice stage={failureStage} reason={error} locale={locale} model={model} />
        )}
        {downloadError && <FailureNotice stage="download" reason={downloadError} locale={locale} model={model} />}
        {step === "analyze" && !error && <div role="status" className="mb-6 p-5 rounded-xl bg-zinc-900 border border-zinc-800">
          <div className="mb-2 flex items-center gap-2">
            <span aria-hidden className="size-3 rounded-full border-2 border-violet-400 border-t-transparent motion-safe:animate-spin" />
            <p className="text-sm font-medium text-zinc-200">{c.analyzingTitle}</p>
          </div>
          <p className="text-sm text-violet-200">{progressMsg}</p>
          <p className="mt-3 text-xs text-zinc-400">{c.analyzeWait}</p>
        </div>}
        {(step === "done" || step === "analyze") && !!result.files?.length && (
          <HandbookFiles files={result.files} chapters={result.chapters} zip={result.zip}
            updating={step === "analyze" && loading} locale={locale} onDownload={handleDownload} />
        )}
        {step === "done" && !result.files && (
          <button onClick={() => handleDownload()} className="mb-6 w-full rounded-xl bg-violet-600 py-4 font-semibold text-white hover:bg-violet-500">
            {c.downloadBtn}
          </button>
        )}
        {canRetry && (
          <div className="mb-6 space-y-3 rounded-xl border border-amber-400/25 bg-amber-400/5 p-4">
            <p className="text-sm leading-relaxed text-amber-100">
              {needsKey
                ? (locale === "ko" ? "완성된 결과를 유지하고 실패한 분석만 다시 요청합니다. 추가 API 비용이 들 수 있어요." : "Keep completed results and retry only the failed analysis. Additional API charges may apply.")
                : (locale === "ko" ? "저장된 분석으로 다시 만들어요. API 호출이나 추가 비용은 없습니다." : "Rebuild from saved analysis without API calls or additional charges.")}
            </p>
            {needsKey && <label className="block break-all text-xs text-zinc-300">
              {c.apiKeyLabel} · {model}
              <input type="password" value={apiKey} autoComplete="off" disabled={loading}
                onChange={e => setApiKey(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100" />
            </label>}
            <button onClick={retry} disabled={loading || (!!needsKey && !apiKey.trim())}
              className="w-full rounded-lg bg-violet-600 py-3 text-sm font-medium text-white hover:bg-violet-500 disabled:opacity-40">
              {locale === "ko" ? "실패한 항목만 다시 시도" : "Retry failed steps only"}
            </button>
          </div>
        )}
        {["configure", "analyze", "done"].includes(step) && <WarningList warnings={[...scanWarnings, ...warnings]} locale={locale} />}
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
              <label htmlFor="api-key" className="block text-sm text-zinc-400 mb-2">{c.apiKeyLabel}</label>
              <input
                id="api-key"
                type="password"
                autoComplete="off"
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
              <label htmlFor="model" className="block text-sm text-zinc-400 mb-2">{c.modelLabel}</label>
              <select id="model"
                disabled={loading}
                value={model}
                onChange={(e) => setModel(e.target.value)}
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-sm text-zinc-100 focus:outline-none focus:border-violet-500 transition-colors"
              >
                {MODELS[provider].map(m => <option key={m} value={m}>{m}</option>)}
              </select>
              <PriceGuide provider={provider} model={model} locale={locale} />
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
            <DropZone label={c.labFilesLabel} files={labFiles} otherFiles={refFiles} onChange={setLabFiles} locale={locale} />
            <DropZone label={c.refFilesLabel} files={refFiles} otherFiles={labFiles} onChange={setRefFiles} locale={locale} />
            <p className="text-xs text-zinc-400">{locale === "ko" ? "파일당 50MB, 전체 500MB까지 올릴 수 있어요." : "Up to 50 MB per PDF and 500 MB total."}</p>
            <div className="flex gap-3">
              <button
                onClick={() => { setError(""); setStep("setup"); }}
                disabled={loading}
                className="py-3 px-5 rounded-lg border border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-300 text-sm transition-all"
              >
                {c.prevBtn}
              </button>
              <button
                disabled={labFiles.length === 0 || loading}
                onClick={handleUpload}
                className="flex-1 py-3 rounded-lg bg-violet-600 hover:bg-violet-500 disabled:opacity-30 disabled:cursor-not-allowed text-white font-medium transition-colors"
              >
                {loading ? c.uploadingBtn : c.uploadBtn(labFiles.length + refFiles.length)}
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
              <p className="text-zinc-400 text-sm">{c.scanStageDesc}</p>
              <PriceGuide provider={provider} model={model} locale={locale} />
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => { setError(""); setWarnings([]); setStep("upload"); }}
                disabled={loading}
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
            <label className="block text-sm text-zinc-300">
              {c.language}
              <select value={language} disabled={loading} onChange={e => setLanguage(e.target.value as Locale)}
                className="mt-2 block w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-zinc-100">
                <option value="ko">한국어</option>
                <option value="en">English</option>
              </select>
            </label>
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
                      disabled={loading}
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
                        disabled={loading}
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
            <label className="block text-sm text-zinc-300">
              {c.ownProject}
              <input type="text" value={assignedProject} maxLength={200} disabled={loading}
                onChange={e => setAssignedProject(e.target.value)}
                className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" />
            </label>
            <div>
              <label className="block text-sm text-zinc-400 mb-2">{c.bgLevelLabel}</label>
              <div className="grid gap-2 sm:grid-cols-3">
                {(["beginner", "intermediate", "advanced"] as const).map((lvl, i) => (
                  <button
                    key={lvl}
                    onClick={() => setBgLevel(lvl)}
                    aria-pressed={bgLevel === lvl}
                    disabled={loading}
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
            <details className="rounded-xl border border-zinc-700 p-4">
              <summary className="cursor-pointer text-sm font-medium text-zinc-200">{c.profileTitle}</summary>
              <p className="my-3 text-xs leading-relaxed text-zinc-400">{c.profileNote}</p>
              {(Object.keys(emptyProfile) as (keyof typeof emptyProfile)[]).map(field => (
                <label key={field} className="mb-3 block text-sm text-zinc-300">
                  {c.profileLabels[field]}
                  <input type="text" value={profile[field]} maxLength={200} disabled={loading}
                    onChange={e => setProfile({ ...profile, [field]: e.target.value })}
                    className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" />
                </label>
              ))}
              <label className="block text-sm text-zinc-300">
                {c.instrLabel}
                <textarea
                  value={profInstructions}
                  onChange={e => setProfInstructions(e.target.value)}
                  placeholder={c.instrPlaceholder}
                  disabled={loading}
                  maxLength={500}
                  rows={3}
                  className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder-zinc-500 focus:border-violet-500 focus:outline-none"
                />
              </label>
            </details>
            <div className="p-4 rounded-lg bg-amber-500/5 border border-amber-500/20">
              <p className="text-xs text-amber-300 font-medium mb-1">{c.costTitle}</p>
              <p className="text-xs leading-relaxed text-zinc-300">{c.costDesc}</p>
              <PriceGuide provider={provider} model={model} locale={locale} />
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

        {step === "analyze" && error && (
          <div className="mb-6 space-y-4">
            {waiting ? (
              <button
                onClick={() => watchJob({ jobId, sessionId, provider, model, paperCount, locale, createdAt: Date.now() }, true)}
                className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm"
              >
                {locale === "ko" ? "기존 작업 상태 확인" : "Check this job again"}
              </button>
            ) : !["job_missing", "report_missing", "session_expired", "cache_missing", "pdf_unreadable"].includes(error) && (
              <button onClick={returnToSettings} className="w-full py-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm">
                {locale === "ko" ? "API와 분석 설정 다시 확인" : "Review API and analysis settings"}
              </button>
            )}
            <button onClick={handleReset} className="w-full rounded-lg border border-zinc-700 py-2.5 text-sm text-zinc-300 hover:border-zinc-400">
              {c.restartBtn}
            </button>
          </div>
        )}

        {((step === "analyze" && error) || partialFailure || downloadError) && (
          <details open={step === "analyze"} className="mb-6 space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <summary className="cursor-pointer text-sm font-medium text-amber-300">{c.failureTitle}</summary>
            <p className="text-xs leading-relaxed text-zinc-400">{c.failureDesc}</p>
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
          </details>
        )}

        {/* ── Step: done ── */}
        {step === "done" && (
          <div className="space-y-6">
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
              onClick={handleReset}
              disabled={loading}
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
