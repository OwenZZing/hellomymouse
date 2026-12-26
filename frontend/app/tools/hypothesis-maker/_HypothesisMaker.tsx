"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import catalog from "./models.json";
import ReviewSky from "./ReviewSky";
import { reviewsForTool, useReviews } from "./Reviews";
import { FailureNotice, WarningList, httpError, reasonCode, type JobStatus, type AnalysisWarning } from "./FailureNotice";
import HandbookFiles, { downloadParams, hasLegacyIntro, hasMissingPapers, retryPlan, type DownloadTarget } from "./HandbookFiles";
import { readProjectScan, uniquePdfs, type Project } from "./paperSelection";
import PriceGuide from "./PriceGuide";
import { starterKitIntro } from "./starterKitIntro";
import { ChoiceGroup, GettingStarted, PrivacyLink, ReviewRating, UploadPrivacy } from "./ToolGuide";
import { deleteSession, readRecovery, recoveryEnabled, removeRecovery, saveRecovery, setRecoveryEnabled } from "./toolSession";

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

export function usesNumberedReferences(tool: Tool, { chapters }: JobStatus) {
  return tool === "handbook" && !!chapters?.length && !hasLegacyIntro(chapters);
}

export function navigationGuard(remember: boolean, hasWork: boolean, locale: Locale) {
  if (remember || !hasWork) return;
  let confirmed = false;
  return {
    onNavigate(event: { preventDefault: () => void }) {
      confirmed = window.confirm(locale === "ko"
        ? "복구 정보 저장이 꺼져 있어요. 이 페이지를 떠나면 선택한 파일이나 진행 중인 작업을 이어갈 수 없습니다. 이동할까요?"
        : "Recovery is off. If you leave this page, you’ll lose access to your selected files or current work. Leave anyway?");
      if (!confirmed) event.preventDefault();
    },
    beforeUnload(event: BeforeUnloadEvent) {
      if (confirmed) {
        confirmed = false;
        return;
      }
      event.preventDefault();
      event.returnValue = true;
    },
  };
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

export function supportedModel(provider: Provider, model: string): string {
  const migrated = REPLACEMENTS[provider]?.[model] ?? model;
  return MODELS[provider].includes(migrated) ? migrated : MODELS[provider][0];
}

const FLASH_LITE = "gemini-3.5-flash-lite";

export function canSwitchToLite(provider: Provider, model: string, result: JobStatus) {
  return provider === "gemini" && model !== FLASH_LITE && !!retryPlan(result)?.needsKey && (
    result.error === "quota_day" || !!result.chapters?.some(chapter => chapter.error === "quota_day")
    || !!result.files?.some(file => file.error === "quota_day")
    || !!result.warnings?.some(warning => warning.reason === "quota_day")
  );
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
    ko: "Google AI Studio에서 API 키를 발급받으세요. 무료 등급에는 Flash Lite를 권장합니다. 사용 가능 모델과 한도는 프로젝트별로 다릅니다.",
    en: "Create a key in Google AI Studio. We recommend Flash Lite for the free tier. Available models and quotas vary by project.",
  },
  openrouter: {
    url: "https://openrouter.ai/settings/keys",
    ko: "OpenRouter에서 키를 발급받으세요. openrouter/free는 현재 사용 가능한 무료 모델을 자동 선택합니다.",
    en: "Create an OpenRouter key. The openrouter/free option automatically selects an available free model.",
  },
};

const API_URL = process.env.NEXT_PUBLIC_API_URL || "";

export async function submitIssue(report: {
  job_id: string; provider: Provider; model: string; paper_count: number;
  stage: string; error: string; user_comment: string; contact: string;
}) {
  try {
    const response = await fetch(`${API_URL}/api/failure-feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(report),
      signal: AbortSignal.timeout?.(15000),
    });
    if (response.ok && (await response.json()).ok === true) return "sent";
  } catch {}
  return "failed";
}

const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB per file
const MAX_TOTAL_SIZE = 500 * 1024 * 1024; // 500 MB total
const MAX_FILE_COUNT = 20;

// ── Copy (i18n) ───────────────────────────────────────────────

const COPY = {
  ko: {
    backHome: "← 홈으로",
    subtitle: "신입 대학원생을 위한 연구실 입문 가이드",
    introLines: ["선배에게 물어보기엔 너무 애매하고,", "혼자하기엔 너무 막막한 것들을 위하여"],
    kitIntro: starterKitIntro.ko,
    steps: ["API 설정", "PDF 업로드", "프로젝트 파악", "분석 설정", "분석 중", "완료"],
    geminiWarning: "논문 분석과 보고서 작성 모두 한도에 포함돼요. 분당 한도에 도달하면 잠시 기다렸다가 자동으로 이어갑니다. 일일 한도는 Google AI Studio에서 확인하세요.",
    apiKeyLabel: "API 키",
    apiKeyNote: "확인과 분석을 위해 서버가 선택한 AI 제공사에 키를 전달합니다. 키는 저장하지 않으며 실패 시 모델·단계·오류 유형 등을 자동 기록합니다.",
    modelLabel: "모델",
    providerLabel: "AI 제공자",
    nextBtn: "API 키 확인 후 계속 →",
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
    costDesc: "설명서 전체를 한 번 만드는 비용입니다. 개념과 도구가 많으면 비용이 늘 수 있어요. Word만 다시 만들 때는 무료입니다.",
    analyzeBtn: "사용설명서 만들기 →",
    analyzingTitle: "우리 연구실 사용설명서 제작 중",
    analyzeWait: "논문을 읽는 데 필요한 배경지식과 분석 도구, 데이터 해석 예시를 정리하고 있어요. 완성된 Word 문서는 여기서 받을 수 있어요.",
    resumeWait: "이전 분석의 진행 상황을 확인하고 있습니다.",
    downloadBtn: "이전 Word 문서 받기",
    restartBtn: "처음부터 다시",
    restartNote: "다시 시작하면 이 작업을 다시 열 수 없습니다. 서버 자료도 바로 지우려면 아래의 ‘내 자료와 API 키 지우기’를 먼저 선택하세요.",
    disclaimer: "업로드한 논문을 이해하기 위한 AI 참고 자료입니다. 중요한 내용은 원문에서 확인하세요.",
    langSwitch: "English",
    langSwitchHref: "/en/tools/hypothesis-maker",
    reviewLabel: "리뷰 남기기 (선택)",
    reviewDesc: "남긴 내용과 평점, 사용한 AI 제공사와 모델은 공개됩니다. 이름을 적으면 이 페이지 배경에도 표시돼요. 익명으로 남기려면 이름을 비우고 본인을 알아볼 수 있는 정보는 적지 마세요.",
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
    failureDesc: "API 키와 논문 내용은 적지 마세요. 선택 입력한 답변용 연락처는 30일 후 삭제합니다.",
    failureCommentLabel: "무슨 일이 있었나요?",
    failureCommentPlaceholder: "Claude Opus로 논문 12편을 분석했는데 두 번 연속 JSON 오류가 났어요.",
    failureContactLabel: "답변을 받을 연락처 (선택)",
    failureContactPlaceholder: "이메일 주소 또는 Threads 아이디",
    failureSubmitBtn: "문제 보고하기",
    failureSending: "보내는 중…",
    failureRetry: "신고 다시 보내기",
    failureError: "신고 접수를 확인하지 못했습니다. 입력한 내용은 그대로 있으니 연결을 확인한 뒤 다시 보내세요.",
    failureSubmitted: "감사합니다! 접수되었습니다.",
  },
  en: {
    backHome: "← Back to Home",
    subtitle: "A Personalized Research Onboarding Guide for New Graduate Students",
    introLines: ["For the questions you hesitate to ask a labmate", "and the things that feel too daunting to tackle alone."],
    kitIntro: starterKitIntro.en,
    steps: ["API Setup", "Upload PDFs", "Scan Projects", "Configure", "Analyzing", "Done"],
    geminiWarning: "Both paper analysis and writing count toward your limits. Reports pause and resume automatically for temporary per-minute limits. Check your daily quota in Google AI Studio.",
    apiKeyLabel: "API Key",
    apiKeyNote: "Our server forwards your key to your AI provider for verification and analysis. We don’t save your key. We log failures automatically, including the model, step and error type.",
    modelLabel: "Model",
    providerLabel: "AI Provider",
    nextBtn: "Verify API key and continue →",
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
    costDesc: "This covers one complete handbook. More concepts and methods can increase the cost. Rebuilding the Word file alone is free.",
    analyzeBtn: "Create my handbook →",
    analyzingTitle: "Preparing Your Lab Handbook",
    analyzeWait: "We’re explaining the concepts and tools used in your papers, with examples of how to interpret the data. You can download the Word document here when it’s ready.",
    resumeWait: "Checking the status of your previous analysis.",
    downloadBtn: "Download previous Word file",
    restartBtn: "Start over",
    restartNote: "Starting over removes access to this session. To delete the server files right away, choose “Delete my data and clear API key” below first.",
    disclaimer: "This AI-generated reading aid is based on the uploaded papers. Check important points against the source.",
    langSwitch: "한국어",
    langSwitchHref: "/tools/hypothesis-maker",
    reviewLabel: "Leave a review — optional",
    reviewDesc: "Your review, rating, provider and model will be public. Names also appear in this page’s background. For anonymity, leave the name blank and omit identifying details.",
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
    failureDesc: "Omit API keys and paper content. Optional contact details for a reply are deleted after 30 days.",
    failureCommentLabel: "What happened?",
    failureCommentPlaceholder: "I analyzed 12 papers with Claude Opus and got a JSON error twice in a row.",
    failureContactLabel: "Contact (optional) — in case I need to follow up",
    failureContactPlaceholder: "Email or Threads handle (leave blank if you prefer)",
    failureSubmitBtn: "Report issue",
    failureSending: "Sending…",
    failureRetry: "Resend report",
    failureError: "We couldn’t confirm receipt. Your message is still here. Check your connection and try again.",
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
    costDesc: "가설 7개를 담은 보고서 한 권 기준입니다. Word만 다시 만들 때는 무료입니다.",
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
    costDesc: "This covers one report with all seven hypotheses. Rebuilding the Word file alone is free.",
    analyzeBtn: "Create hypothesis report →",
    analyzingTitle: "Preparing the hypothesis report",
    analyzeWait: "The completed Word report includes the evidence and impact rating for each hypothesis.",
    downloadBtn: "Download hypothesis report",
    disclaimer: "These AI-generated hypotheses and impact ratings are discussion starters. Check the evidence and limitations in the original papers.",
    reviewCommentPlaceholder: "Comparing findings helped me pick a topic for our lab meeting.",
  },
};

// ── Step indicator ─────────────────────────────────────────────

function StepBar({ current, locale, partial }: { current: Step; locale: Locale; partial: boolean }) {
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
                ? "bg-violet-700 text-white"
                : "bg-zinc-800 text-zinc-400"
            }`}
          >
            <span
              className={`w-4 h-4 rounded-full flex items-center justify-center text-[10px] ${
                i < idx ? "bg-violet-300 text-zinc-950" : i === idx ? "bg-white/20" : "bg-zinc-700"
              }`}
            >
              {i < idx ? "✓" : i + 1}
            </span>
            <span className={i === idx ? "" : "sr-only sm:not-sr-only"}>
              {partial && key === "done" ? (locale === "ko" ? "부분 완료" : "Partial") : labels[i]}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

// ── Drop zone ─────────────────────────────────────────────────

function DropZone({
  label, files, onAdd, onRemove, locale,
}: {
  label: string; files: File[]; onAdd: (files: File[]) => void; onRemove: (index: number) => void; locale: Locale;
}) {
  const c = COPY[locale];
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  return (
    <div>
      <p className="text-sm text-zinc-400 mb-2">{label}</p>
      <div
        className={`border-2 border-dashed rounded-xl relative p-6 text-center focus-within:border-violet-400 transition-all ${
          dragging ? "border-violet-400 bg-violet-500/5" : "border-zinc-700 hover:border-zinc-500"
        }`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); onAdd(Array.from(e.dataTransfer.files)); }}
      >
        <button type="button" aria-label={label} onClick={() => inputRef.current?.click()}
          className="absolute inset-0 cursor-pointer rounded-xl focus-visible:outline-2 focus-visible:outline-violet-300" />
        <input
          ref={inputRef}
          type="file"
          accept=".pdf"
          multiple
          className="hidden"
          onChange={(e) => {
            const selected = Array.from(e.target.files || []);
            onAdd(selected);
            e.target.value = "";
          }}
        />
        {files.length === 0 ? (
          <div>
            <p className="text-zinc-400 text-sm">{c.dropHint}</p>
            <p className="text-zinc-400 text-xs mt-1">{c.dropMulti}</p>
          </div>
        ) : (
          <div className="text-left space-y-1">
            {files.map((f, i) => (
              <div key={i} className="flex items-center justify-between text-sm">
                <span className="min-w-0 truncate text-zinc-300">{f.name}</span>
                <button
                  aria-label={(locale === "ko" ? "제거 " : "Remove ") + f.name}
                  className="relative ml-2 size-8 shrink-0 rounded text-zinc-300 transition-colors hover:text-red-400"
                  onClick={() => onRemove(i)}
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
  const [checkingFiles, setCheckingFiles] = useState(false);
  const [fileNotice, setFileNotice] = useState("");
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
  const { reviews, addReview } = useReviews();
  const existingReviews = reviewsForTool(reviews, tool);
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [reviewSaving, setReviewSaving] = useState(false);
  const [reviewError, setReviewError] = useState(false);
  const [warnings, setWarnings] = useState<AnalysisWarning[]>([]);
  const [scanWarnings, setScanWarnings] = useState<AnalysisWarning[]>([]);
  const [returnStep, setReturnStep] = useState<"scan" | "configure" | null>(null);
  const [failureComment, setFailureComment] = useState("");
  const [failureContact, setFailureContact] = useState("");
  const [feedback, setFeedback] = useState<"idle" | "sending" | "failed" | "sent">("idle");
  const sendingFeedback = feedback === "sending";
  const stopWatching = useRef<(() => void) | null>(null);
  const [remember, setRemember] = useState(true);
  const [storageWarning, setStorageWarning] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deletion, setDeletion] = useState<"deleted" | "local" | "busy" | "failed" | null>(null);
  const waiting = error === "still_running" || error === "status_unknown";
  const plan = retryPlan(result);
  const needsKey = plan?.needsKey;
  const partialFailure = plan?.issue;
  const canRetry = !!plan && !loading && !waiting && !["cache_missing", "job_missing", "session_expired"].includes(error);
  const paperCount = labFileCount || labFiles.length;
  const referenceCount = refFileCount || refFiles.length;
  const hasWork = Boolean(sessionId || labFiles.length || refFiles.length);
  const guard = useMemo(() => navigationGuard(remember, hasWork, locale), [remember, hasWork, locale]);

  useEffect(() => {
    if (!guard) return;
    window.addEventListener("beforeunload", guard.beforeUnload);
    return () => window.removeEventListener("beforeunload", guard.beforeUnload);
  }, [guard]);

  useEffect(() => {
    if (error || downloadError) document.querySelector('main section[role="alert"]')?.scrollIntoView({ block: "center" });
  }, [error, downloadError]);

  const formatFetchError = (e: unknown) =>
    e instanceof TypeError ? "connection_lost" : reasonCode(e instanceof Error ? e.message : e);

  const reportFailure = (stage: string, errorText: string, id = jobId, job?: PendingJob) => {
    setFailureStage(stage);
    return submitIssue({
      job_id: id,
      provider: job?.provider ?? provider,
      model: job?.model ?? model,
      paper_count: job?.paperCount ?? paperCount,
      stage, error: errorText, user_comment: "[auto]", contact: "",
    });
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

  const addFiles = async (lab: boolean, incoming: File[]) => {
    if (checkingFiles || loading || deleting) return;
    const ko = locale === "ko";
    const pdfs = incoming.filter(file => file.name.toLowerCase().endsWith(".pdf"));
    const tooLarge = pdfs.find(file => file.size > MAX_FILE_SIZE);
    if (tooLarge) {
      setFileNotice(ko ? `${tooLarge.name} 파일이 50MB를 초과합니다.` : `${tooLarge.name} exceeds the 50 MB limit.`);
      return;
    }
    const limit = ko ? `분류별로 최대 ${MAX_FILE_COUNT}편까지 올릴 수 있습니다.` : `You can upload up to ${MAX_FILE_COUNT} papers per category.`;
    if (pdfs.length > MAX_FILE_COUNT) { setFileNotice(limit); return; }
    setCheckingFiles(true);
    setError("");
    setFileNotice("");
    try {
      const selected = [...labFiles, ...refFiles];
      const { accepted, skipped } = await uniquePdfs(selected, pdfs);
      const combined = [...(lab ? labFiles : refFiles), ...accepted];
      if (combined.length > MAX_FILE_COUNT) { setFileNotice(limit); return; }
      if ([...selected, ...accepted].reduce((sum, file) => sum + file.size, 0) > MAX_TOTAL_SIZE) {
        setFileNotice(ko ? "전체 파일 크기가 500MB를 초과합니다." : "The combined file size exceeds 500 MB.");
        return;
      }
      if (lab) setLabFiles(combined);
      else setRefFiles(combined);
      if (skipped.length) {
        setFileNotice((ko
          ? "이미 선택한 PDF는 처음 분류에 한 번만 남겼어요. 중복 제외 · "
          : "Each PDF is kept in its original category only once. Duplicates skipped · ") + skipped.join(", "));
      }
    } catch {
      setFileNotice(ko ? "파일을 읽지 못했습니다. PDF를 다시 선택해 주세요." : "Could not read the files. Select the PDFs again.");
    } finally {
      setCheckingFiles(false);
    }
  };

  const removeFile = (lab: boolean, index: number) => {
    setFileNotice("");
    setError("");
    const update = lab ? setLabFiles : setRefFiles;
    update(files => files.filter((_, i) => i !== index));
  };

  const handleUpload = async () => {
    if (labFiles.length === 0) { setFailureStage("upload"); setError("upload_required"); return; }
    setError("");
    setFileNotice("");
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
      if (msg === "duplicate_pdf") setFailureStage("upload");
      else reportFailure("upload", msg);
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
      const scan = readProjectScan(data?.projects, data?.warnings);
      setScanWarnings(scan.scanWarnings);
      setProjects(scan.projects);
      setStep("configure");
      saveFlowState({ step: "configure", ...scan });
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
    if (remember && !saveRecovery(PENDING_JOB_KEY, job, FLOW_STATE_KEY)) setStorageWarning(true);
  };

  const clearPendingJob = () => removeRecovery(PENDING_JOB_KEY, sessionId);

  const saveFlowState = (next: Partial<SavedFlowState> = {}, enabled = remember) => {
    if (!enabled) return;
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
    if (!saveRecovery(FLOW_STATE_KEY, flow)) setStorageWarning(true);
  };

  const clearFlowState = () => removeRecovery(FLOW_STATE_KEY, sessionId);

  const changeRemember = (checked: boolean) => {
    setRemember(checked);
    setStorageWarning(!setRecoveryEnabled(FLOW_STATE_KEY, PENDING_JOB_KEY, checked));
    if (checked && returnStep) saveFlowState({ step: returnStep }, true);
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

  const restoreSession = async (id: string): Promise<{exists: boolean; projects?: Project[]; warnings?: AnalysisWarning[]}> => {
    return post("/api/session/restore", { session_id: id });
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
      setWarnings(status.warnings ?? []);
      if (status.message) setProgressMsg(status.message);
    };

    const finish = (status: JobStatus) => {
      stopWatching.current?.();
      update(status);
      setLoading(false);
      const pending = remember && readRecovery<PendingJob>(PENDING_JOB_KEY, true)?.jobId === id;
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
      const saved = readRecovery<SavedFlowState>(FLOW_STATE_KEY);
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
    try {
      if (!recoveryEnabled(FLOW_STATE_KEY)) {
        setRemember(false);
        return;
      }
    } catch {
      setStorageWarning(true);
    }
    const pending = readRecovery<PendingJob>(PENDING_JOB_KEY, true);
    const saved = readRecovery<SavedFlowState>(FLOW_STATE_KEY);
    const job = pending || (saved?.jobId && (saved.step === "analyze" || saved.step === "done")
      ? { ...saved, paperCount: saved.labFileCount } : null);
    if (saved && (!job || saved.sessionId === job.sessionId)) {
      setSessionId(saved.sessionId);
      setProvider(saved.provider);
      setModel(supportedModel(saved.provider, saved.model));
      setLabFileCount(saved.labFileCount);
      setRefFileCount(saved.refFileCount);
      const scan = readProjectScan(saved.projects ?? [], saved.scanWarnings);
      setProjects(scan.projects);
      setScanWarnings(scan.scanWarnings);
      setProfile({ ...emptyProfile, ...saved.profile });
      setLanguage(saved.language || locale);
      setAssignedProject(typeof saved.assignedProject === "string" ? saved.assignedProject : "");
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
      void restoreSession(saved.sessionId).then((restored) => {
        if (!active) return;
        if (!restored.exists) expireSavedSession();
        else {
          const scan = readProjectScan(restored.projects ?? saved.projects ?? [], restored.warnings ?? saved.scanWarnings);
          setProjects(scan.projects);
          setScanWarnings(scan.scanWarnings);
          setReturnStep(saved.step === "scan" ? "scan" : "configure");
        }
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
    setFeedback("idle");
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
      await addReview(data.review);
      setReviewSubmitted(true);
    } catch {
      setReviewError(true);
    } finally {
      setReviewSaving(false);
    }
  };

  const retry = async (useLite = false) => {
    if (!canRetry || (needsKey && !apiKey.trim())) return;
    if (useLite && !canSwitchToLite(provider, model, result)) return;
    setLoading(true);
    setError("");
    setDownloadError("");
    setFeedback("idle");
    const job = { jobId, sessionId, provider, model: useLite ? FLASH_LITE : model, paperCount, locale, createdAt: Date.now() };
    try {
      await post(`/api/job/${encodeURIComponent(jobId)}/retry`, {
        session_id: sessionId,
        ...(needsKey ? { api_key: apiKey } : {}),
        ...(useLite ? { use_flash_lite: true } : {}),
      });
      setModel(job.model);
      savePendingJob(job);
      saveFlowState({ step: "analyze", model: job.model });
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
    setFeedback("idle");
    const next = step === "scan" ? "scan" : "configure";
    saveFlowState({ step: next, jobId: "" });
    setReturnStep(next);
    setStep("setup");
  };

  const handleSubmitFailure = async () => {
    if (!failureComment.trim() || sendingFeedback) return;
    setFeedback("sending");
    setFeedback(await submitIssue({
      job_id: jobId, provider, model, paper_count: paperCount,
      stage: error ? failureStage : partialFailure?.stage || "download",
      error: error || partialFailure?.reason || downloadError,
      user_comment: failureComment, contact: failureContact,
    }));
  };

  const handleReset = () => {
    stopWatching.current?.();
    setApiKey("");
    setDeletion(null);
    const pendingCleared = clearPendingJob();
    const flowCleared = clearFlowState();
    setStorageWarning(!pendingCleared || !flowCleared);
    setWarnings([]);
    setScanWarnings([]);
    setReturnStep(null);
    setReviewError(false);
    setLoading(false);
    setStep("setup");
    setLabFiles([]); setRefFiles([]); setFileNotice(""); setSessionId(""); setProjects([]);
    setLabFileCount(0); setRefFileCount(0);
    setAssignedProject(""); setBgLevel("beginner"); setProfInstructions(""); setJobId("");
    setProfile(emptyProfile); setLanguage(locale);
    setResult({}); setDownloadError(""); setProgressMsg(""); setError("");
    setFailureStage("analyze");
    setReviewName(""); setReviewField(""); setReviewPosition(""); setReviewStars(0); setReviewComment(""); setReviewSubmitted(false);
    setFailureComment(""); setFailureContact(""); setFeedback("idle");
  };

  const hasData = Boolean(apiKey || hasWork);
  const restart = (
    <div className="space-y-2">
      {sessionId && <p id="restart-note" className="text-xs leading-relaxed text-zinc-400">{c.restartNote}</p>}
      <button onClick={handleReset} disabled={loading || reviewSaving || sendingFeedback}
        aria-describedby={sessionId ? "restart-note" : undefined}
        className="w-full rounded-xl border border-zinc-700 py-3 text-sm text-zinc-300 hover:border-zinc-400">
        {c.restartBtn}
      </button>
    </div>
  );
  const erase = async (localOnly = false) => {
    const ko = locale === "ko";
    const prompt = localOnly
      ? (ko ? "서버 자료는 남고 이 기기에서 작업을 복구할 수 없게 됩니다. 기기에서만 지울까요?"
        : "The server copy will remain, and you won’t be able to resume this work. Clear this device only?")
      : (ko ? `${config.title}의 현재 작업을 지울까요? 서버의 PDF·분석 결과, 이 기기의 복구 기록과 현재 탭의 API 키를 지웁니다. 다운로드한 파일, 제출한 리뷰·신고, 제공사에서 발급한 키는 그대로 남습니다.`
        : `Delete this ${config.title} session? This removes PDFs and results from our server, recovery data on this device and the API key from this tab. Downloads, submitted reviews and issue reports remain. Your provider key won’t be revoked.`);
    if (!window.confirm(prompt)) return;
    setDeleting(true);
    const outcome = localOnly ? "local" : await deleteSession(API_URL, sessionId);
    if (outcome === "local" || outcome === "deleted") handleReset();
    setDeletion(outcome);
    setDeleting(false);
  };

  return (
    <>
      <ReviewSky names={existingReviews.map(r => r.name)} locale={locale} tool={tool} />
      <main className="max-w-2xl mx-auto px-6 py-16 relative" inert={deleting}>
        {/* Top nav */}
        <div className="flex items-center justify-between mb-10">
          <Link
            href={locale === "ko" ? "/" : "/en"}
            onNavigate={guard?.onNavigate}
            className="inline-flex items-center gap-2 text-zinc-400 hover:text-zinc-300 text-sm transition-colors"
          >
            {c.backHome}
          </Link>
          <Link
            href={c.langSwitchHref}
            onNavigate={guard?.onNavigate}
            className="text-xs font-mono text-zinc-400 hover:text-violet-400 transition-colors border border-zinc-800 hover:border-violet-500/40 px-2 py-1 rounded"
          >
            {c.langSwitch}
          </Link>
        </div>

        <h1 className="text-3xl font-bold text-zinc-100 mb-2">{config.title}</h1>
        <div className="mb-8">
          <p className={`text-sm font-medium text-violet-300 ${locale === "en" && tool === "handbook" ? "text-balance" : ""}`}>{c.subtitle}</p>
          {step === "setup" && (
            <>
              {tool === "handbook" && (
                <p className={`mt-4 text-base font-medium leading-relaxed text-zinc-200 ${locale === "en" ? "text-balance" : "break-keep"}`}>
                  {c.introLines[0]}{locale === "ko" ? <br /> : " "}{c.introLines[1]}
                </p>
              )}
              <p className="mt-3 break-keep text-sm leading-relaxed text-zinc-400">{c.kitIntro}</p>
              <GettingStarted locale={locale} tool={tool} />
            </>
          )}
        </div>

        {step !== "setup" && <StepBar current={step} locale={locale}
          partial={step === "done" && (!!partialFailure || hasMissingPapers(result.warnings))} />}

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
            warnings={result.warnings} canRetry={canRetry} totalPapers={paperCount + referenceCount}
            paperNames={[...labFiles, ...refFiles].map(file => file.name)}
            updating={step === "analyze" && loading} locale={locale} onDownload={handleDownload} />
        )}
        {step === "done" && !result.files && (
          <button onClick={() => handleDownload()} className="mb-6 w-full rounded-xl bg-violet-700 py-4 font-semibold text-white hover:bg-violet-600">
            {c.downloadBtn}
          </button>
        )}
        {canRetry && (
          <div className="mb-6 space-y-3 rounded-xl border border-amber-400/25 bg-amber-400/5 p-4">
            <p className="text-sm leading-relaxed text-amber-100">
              {needsKey
                ? (locale === "ko" ? "이미 분석한 논문은 다시 읽지 않습니다. 실패한 분석과 그 결과에 따라 달라지는 내용을 다시 만들 때 추가 API 비용이 들 수 있어요." : "Completed paper analyses are reused. Retrying failed steps and updating related sections may incur additional API charges.")
                : (locale === "ko" ? "저장된 분석으로 다시 만들어요. API 호출이나 추가 비용은 없습니다." : "Rebuild from saved analysis without API calls or additional charges.")}
            </p>
            {needsKey && <label className="block break-all text-xs text-zinc-300">
              {c.apiKeyLabel} · {model}
              <input type="password" value={apiKey} autoComplete="off" disabled={loading}
                onChange={e => setApiKey(e.target.value)}
                className="mt-1 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-100" />
            </label>}
            {canSwitchToLite(provider, model, result) && (
              <div className="space-y-2">
                <p className="text-sm text-amber-100">{locale === "ko"
                  ? "오늘 한도가 남아 있다면 같은 키로 Flash Lite를 선택해 남은 작업을 이어갈 수 있어요. 유료 프로젝트는 요금이 발생할 수 있습니다."
                  : "If Flash Lite has quota left, you can finish with the same key. Billed projects may incur charges."}</p>
                <button onClick={() => retry(true)} disabled={loading || !apiKey.trim()}
                  className="w-full rounded-lg border border-violet-400 px-4 py-3 text-sm text-violet-100 disabled:opacity-40">
                  {locale === "ko" ? "Flash Lite로 이어서 만들기" : "Continue with Flash Lite"}
                </button>
              </div>
            )}
            <button onClick={() => retry()} disabled={loading || (!!needsKey && !apiKey.trim())}
              className="w-full rounded-lg bg-violet-700 py-3 text-sm font-medium text-white hover:bg-violet-600 disabled:opacity-40">
              {locale === "ko" ? "실패한 항목 다시 시도" : "Retry failed steps"}
            </button>
          </div>
        )}
        {["configure", "analyze", "done"].includes(step) && (
          <WarningList warnings={[...scanWarnings, ...warnings]} locale={locale}
            numberedReferences={usesNumberedReferences(tool, result)} />
        )}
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
            <ChoiceGroup title={c.providerLabel} name="provider" disabled={loading}
              choices={["claude", "openai", "gemini", "openrouter"] as const}
              label={p => PROVIDER_LABELS[locale][p]} selected={provider}
              onChange={p => {
                setApiKey("");
                setError("");
                setProvider(p);
                setModel(MODELS[p][0]);
              }} />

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
                aria-describedby="api-key-note"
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
                className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-4 py-3 text-sm text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-violet-500 transition-colors font-mono"
              />
              <p id="api-key-note" className="mt-2 text-xs leading-relaxed text-zinc-400">{c.apiKeyNote}{" "}
                <PrivacyLink locale={locale} />
              </p>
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
              <PriceGuide provider={provider} model={model} locale={locale} tool={tool} lab={returnStep ? paperCount : labFiles.length} refs={returnStep ? referenceCount : refFiles.length} />
            </div>

            <label className="flex items-start gap-2 text-sm text-zinc-200">
              <input type="checkbox" checked={remember} disabled={loading}
                onChange={e => changeRemember(e.target.checked)}
                className="mt-0.5 size-4 shrink-0 accent-violet-400" />
              <span>
                {locale === "ko" ? "이 기기에 복구 정보 저장" : "Save recovery information on this device"}
                <span className="mt-1 block text-xs leading-relaxed text-zinc-400">
                  {locale === "ko"
                    ? "기기에 세션 ID와 진행 정보를 최대 24시간 저장하고, 입력 초안은 이 탭에만 둡니다. 서버는 마지막 사용 후 분석 전 자료는 6시간, 보고서 작업과 결과는 24시간 동안 보관합니다. 공용 PC에서는 해제하세요. 해제하면 복구 기록이 지워집니다."
                    : "This device saves session IDs and progress for up to 24 hours. Drafts stay in this tab. Server sessions expire after 6 hours of inactivity before analysis, or 24 hours for report jobs and results. Turn this off on shared computers to clear recovery data."}
                </span>
              </span>
            </label>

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
              className="w-full py-3 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 disabled:cursor-not-allowed text-white font-medium transition-colors"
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
                        <span role="img" aria-label={locale === "ko" ? `5점 만점에 ${r.stars}점` : `${r.stars} out of 5 stars`}
                          className={`text-sm ${r.stars >= 4 ? "text-amber-400" : "text-zinc-400"}`}>
                          {"★".repeat(Math.min(5, r.stars))}{"☆".repeat(Math.max(0, 5 - r.stars))}
                        </span>
                      )}
                      {r.name && (
                        <span className={`text-xs font-medium break-all ${
                          r.position === "박사" || r.position === "Ph.D." ? "text-amber-400"
                          : r.position === "박사과정" || r.position === "Ph.D. student" ? "text-zinc-200"
                          : r.position === "석사과정" || r.position === "Master's" ? "text-gray-300"
                          : "text-zinc-400"
                        }`}>
                          @{String(r.name).replace(/^@/, "")}
                        </span>
                      )}
                      {(r.position || r.field) && (
                        <span className="text-xs text-zinc-400">
                          {[r.position, r.field].filter(Boolean).join("  ·  ")}
                        </span>
                      )}
                    </div>
                    {r.comment && <p className="text-sm text-zinc-300 break-words">{r.comment}</p>}
                    {(r.provider || r.model) && (
                      <p className="text-xs text-zinc-400 mt-1">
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
            <UploadPrivacy locale={locale} />
            <fieldset disabled={checkingFiles || loading || deleting} className="min-w-0 space-y-6">
              <DropZone label={c.labFilesLabel} files={labFiles} locale={locale}
                onAdd={files => addFiles(true, files)} onRemove={index => removeFile(true, index)} />
              <DropZone label={c.refFilesLabel} files={refFiles} locale={locale}
                onAdd={files => addFiles(false, files)} onRemove={index => removeFile(false, index)} />
            </fieldset>
            {(checkingFiles || fileNotice) && <p role="status" className="text-sm text-amber-200 break-words">
              {checkingFiles ? (locale === "ko" ? "중복 PDF 확인 중…" : "Checking for duplicates…") : fileNotice}
            </p>}
            {labFiles.length > 0 && <PriceGuide provider={provider} model={model} locale={locale} tool={tool} lab={labFiles.length} refs={refFiles.length} />}
            <p className="text-xs text-zinc-400">{locale === "ko" ? "파일당 50MB, 전체 500MB까지 올릴 수 있어요." : "Up to 50 MB per PDF and 500 MB total."}</p>
            <div className="flex gap-3">
              <button
                onClick={() => { setError(""); setStep("setup"); }}
                disabled={loading || checkingFiles}
                className="py-3 px-5 rounded-lg border border-zinc-700 text-zinc-400 hover:border-zinc-500 hover:text-zinc-300 text-sm transition-all"
              >
                {c.prevBtn}
              </button>
              <button
                disabled={labFiles.length === 0 || loading || checkingFiles || deleting}
                onClick={handleUpload}
                className="flex-1 py-3 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 disabled:cursor-not-allowed text-white font-medium transition-colors"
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
              <PriceGuide provider={provider} model={model} locale={locale} tool={tool} lab={paperCount} refs={referenceCount} />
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
                className="flex-1 py-3 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-30 text-white font-medium transition-colors"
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
              <fieldset>
                <legend className="block text-sm text-zinc-300 mb-3">{c.projectsLabel}</legend>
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
                      <p className="text-xs text-zinc-400">{c.noProjectDesc}</p>
                    </div>
                  </label>
                  {projects.map((p) => (
                    <label
                      key={p.name}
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
                        <p className="text-xs text-zinc-400 mt-0.5">{p.description}</p>
                      </div>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <label className="block text-sm text-zinc-300">
              {c.ownProject}
              <input type="text" value={assignedProject} maxLength={200} disabled={loading}
                onChange={e => setAssignedProject(e.target.value)}
                className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 focus:border-violet-500 focus:outline-none" />
            </label>
            <ChoiceGroup title={c.bgLevelLabel} name="level" disabled={loading}
              choices={["beginner", "intermediate", "advanced"] as const}
              label={(_, i) => c.bgLevelOptions[i]} selected={bgLevel} onChange={setBgLevel} />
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
                  className="mt-2 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-3 text-sm text-zinc-100 placeholder-zinc-400 focus:border-violet-500 focus:outline-none"
                />
              </label>
            </details>
            <div className="p-4 rounded-lg bg-amber-500/5 border border-amber-500/20">
              <p className="text-xs text-amber-300 font-medium mb-1">{c.costTitle}</p>
              <p className="text-xs leading-relaxed text-zinc-300">{c.costDesc}</p>
              <PriceGuide provider={provider} model={model} locale={locale} tool={tool} lab={paperCount} refs={referenceCount} />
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
                className="flex-1 py-3 rounded-lg bg-violet-700 hover:bg-violet-600 disabled:opacity-40 text-white font-medium transition-colors"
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
                className="w-full py-3 rounded-lg bg-violet-700 hover:bg-violet-700 text-white text-sm"
              >
                {locale === "ko" ? "기존 작업 상태 확인" : "Check this job again"}
              </button>
            ) : !["job_missing", "report_missing", "session_expired", "cache_missing", "pdf_unreadable"].includes(error) && (
              <button onClick={returnToSettings} className="w-full py-3 rounded-lg bg-violet-700 hover:bg-violet-700 text-white text-sm">
                {locale === "ko" ? "API와 분석 설정 다시 확인" : "Review API and analysis settings"}
              </button>
            )}
            {restart}
          </div>
        )}

        {((step === "analyze" && error) || partialFailure || downloadError) && (
          <details open={step === "analyze"} className="mb-6 space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4">
            <summary className="cursor-pointer text-sm font-medium text-amber-300">{c.failureTitle}</summary>
            <p className="text-xs leading-relaxed text-zinc-400">{c.failureDesc}</p>
            {feedback === "sent" ? (
              <p role="status" className="text-sm text-emerald-400 text-center py-2">{c.failureSubmitted}</p>
            ) : (
              <>
                <div>
                  <label htmlFor="failure-comment" className="block text-xs text-zinc-400 mb-1">{c.failureCommentLabel}</label>
                  <textarea
                    id="failure-comment" maxLength={2000} disabled={sendingFeedback}
                    value={failureComment}
                    onChange={(e) => setFailureComment(e.target.value)}
                    placeholder={c.failureCommentPlaceholder}
                    rows={2}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-amber-500 transition-colors resize-none"
                  />
                </div>
                <div>
                  <label htmlFor="failure-contact" className="block text-xs text-zinc-400 mb-1">{c.failureContactLabel}</label>
                  <input
                    id="failure-contact" maxLength={200} disabled={sendingFeedback}
                    type="text"
                    value={failureContact}
                    onChange={(e) => setFailureContact(e.target.value)}
                    placeholder={c.failureContactPlaceholder}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-amber-500 transition-colors"
                  />
                </div>
                {feedback === "failed" && <p role="alert" className="text-sm text-rose-300">{c.failureError}</p>}
                <button
                  onClick={handleSubmitFailure}
                  disabled={sendingFeedback || !failureComment.trim()}
                  className="w-full py-2 rounded-lg bg-amber-800 hover:bg-amber-700 disabled:opacity-30 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors"
                >
                  {sendingFeedback ? c.failureSending : feedback === "failed" ? c.failureRetry : c.failureSubmitBtn}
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
                  <label htmlFor="review-name" className="block text-xs text-zinc-400 mb-1">{c.reviewNameLabel}</label>
                  <input
                    id="review-name"
                    type="text"
                    maxLength={60}
                    value={reviewName}
                    onChange={(e) => setReviewName(e.target.value)}
                    placeholder={c.reviewNamePlaceholder}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
                <div>
                  <label htmlFor="review-field" className="block text-xs text-zinc-400 mb-1">{c.reviewFieldLabel}</label>
                  <input
                    id="review-field" maxLength={200}
                    type="text"
                    value={reviewField}
                    onChange={(e) => setReviewField(e.target.value)}
                    placeholder={c.reviewFieldPlaceholder}
                    className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-violet-500 transition-colors"
                  />
                </div>
              </div>
              <fieldset>
                <legend className="block text-xs text-zinc-300 mb-2">{c.reviewPositionLabel}</legend>
                <div className="flex flex-wrap gap-2">
                  {c.reviewPositionOptions.map((opt) => (
                    <button
                      key={opt}
                      aria-pressed={reviewPosition === opt}
                      onClick={() => setReviewPosition(reviewPosition === opt ? "" : opt)}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all ${
                        reviewPosition === opt
                          ? "border-violet-400 bg-violet-500/10 text-violet-200"
                          : "border-zinc-600 text-zinc-300 hover:border-zinc-400"
                      }`}
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </fieldset>
              <ReviewRating locale={locale} title={c.reviewStarsLabel} value={reviewStars} onChange={setReviewStars} />
              <div>
                <label htmlFor="review-comment" className="block text-xs text-zinc-400 mb-1">{c.reviewCommentLabel}</label>
                <textarea
                  id="review-comment" maxLength={2000}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder={c.reviewCommentPlaceholder}
                  rows={2}
                  className="w-full bg-zinc-800 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-zinc-100 placeholder-zinc-400 focus:outline-none focus:border-violet-500 transition-colors resize-none"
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

            {restart}
            <p className="text-xs text-zinc-400 text-center">{c.disclaimer}</p>
          </div>
        )}
        <div className="mt-7 space-y-2 border-t border-zinc-800 pt-4 text-xs leading-relaxed">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PrivacyLink locale={locale} />
            {hasData && (
              <button type="button" disabled={loading || checkingFiles || reviewSaving || sendingFeedback || deleting}
                onClick={() => erase()} className="min-h-9 rounded px-1 text-zinc-300 underline underline-offset-4 hover:text-rose-300 disabled:text-zinc-400">
                {deleting
                  ? (locale === "ko" ? "지우는 중…" : "Deleting…")
                  : (locale === "ko" ? "내 자료와 API 키 지우기" : "Delete my data and clear API key")}
              </button>
            )}
          </div>
          {hasData && loading && <p className="text-zinc-400">
            {locale === "ko" ? "진행 중인 요청이 끝나면 현재 작업을 지울 수 있습니다." : "You can delete this session when the current request finishes."}
          </p>}
          {hasData && (deletion === "busy" || deletion === "failed") && (
            <div role="alert" className="text-amber-200">
              <p>{deletion === "busy"
                ? (locale === "ko" ? "서버에서 분석 중입니다. 끝난 뒤 삭제를 다시 시도하세요." : "Analysis is still running. Try deleting again once it finishes.")
                : (locale === "ko" ? "서버 삭제를 확인하지 못했어요. 연결을 확인하고 다시 시도하세요." : "Could not confirm server deletion. Check your connection and retry.")}</p>
              <button type="button" onClick={() => erase(true)} className="mt-1 min-h-9 underline">
                {locale === "ko" ? "이 기기에서만 지우기" : "Clear this device only"}
              </button>
            </div>
          )}
          {storageWarning ? (
            <p role="alert" className="text-amber-200">
              {locale === "ko" ? "브라우저 저장소를 확인할 수 없어요. 공용 기기에서는 브라우저 설정에서 이 사이트 데이터를 지워 주세요."
                : "Could not verify browser storage. On a shared device, clear this site’s data in your browser settings."}
            </p>
          ) : !hasData && (deletion === "local" || deletion === "deleted") && (
            <p role="status" className="text-emerald-300">
              {deletion === "local"
                ? (locale === "ko" ? "현재 탭의 API 키와 복구 기록만 지웠어요. 서버 자료는 자동 정리 대상입니다." : "Cleared this tab’s API key and recovery data only. Server files follow the retention period.")
                : (locale === "ko" ? "현재 작업과 이 탭의 API 키를 지웠어요." : "This session and the API key in this tab have been cleared.")}
            </p>
          )}
        </div>
      </main>
    </>
  );
}
