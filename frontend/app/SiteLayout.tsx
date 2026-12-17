import Script from "next/script";
import { SITE_URL } from "./siteMetadata";
import "./globals.css";

const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

function schemaMarkup(locale: "ko" | "en") {
  const ko = locale === "ko";
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: "Hellomymouse",
        description: ko ? "대학원생을 위한 연구 도구 모음" : "Research tools for graduate students",
        inLanguage: ["ko", "en"],
      },
      {
        "@type": "Person",
        "@id": `${SITE_URL}/#author`,
        name: "Kyungri Kim",
        alternateName: "김경리",
        jobTitle: "Postdoctoral Researcher",
        knowsAbout: "Neuroscience",
        email: "kby930@gmail.com",
        url: SITE_URL,
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/tools/hypothesis-maker#app`,
        name: "Research Starter Kit",
        url: `${SITE_URL}/tools/hypothesis-maker`,
        description: ko
          ? "신입 대학원생을 위한 연구실 입문 가이드. ‘우리 연구실 사용설명서’에 논문을 이해하는 데 필요한 배경지식과 용어, 연구 방법과 분석 도구, 연구실의 연구 흐름과 프로젝트, 논문 읽기 길잡이, 참고문헌을 담습니다."
          : "A personalized Word handbook for new graduate students covering key concepts, methods and tools, lab research and projects, a paper reading guide and references.",
        applicationCategory: "ResearchApplication",
        softwareRequirements: ko ? "개인 API 키 필요. 모델에 따라 요금이 부과됩니다." : "Requires your own API key. Model charges may apply.",
        operatingSystem: "Web",
        isAccessibleForFree: true,
        inLanguage: ["ko", "en"],
        author: { "@id": `${SITE_URL}/#author` },
        isPartOf: { "@id": `${SITE_URL}/#website` },
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/tools/hypotheses#app`,
        name: "Hypothesis Maker",
        url: `${SITE_URL}/tools/hypotheses`,
        description: ko
          ? "업로드한 논문을 바탕으로 가설 7개를 제안하고 근거와 임팩트 등급을 Word 보고서로 제공합니다."
          : "Compare the evidence and potential impact of seven research hypotheses in a Word report.",
        applicationCategory: "ResearchApplication",
        softwareRequirements: ko ? "개인 API 키 필요. 모델에 따라 요금이 부과됩니다." : "Requires your own API key. Model charges may apply.",
        operatingSystem: "Web",
        isAccessibleForFree: true,
        inLanguage: ["ko", "en"],
        author: { "@id": `${SITE_URL}/#author` },
        isPartOf: { "@id": `${SITE_URL}/#website` },
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/tools/surgery-trainer#app`,
        name: "Mouse Stereotaxic Trainer",
        url: `${SITE_URL}/tools/surgery-trainer`,
        description: ko
          ? "실제 동물을 사용하지 않고 마우스 정위 수술 과정을 연습하는 교육용 시뮬레이터입니다."
          : "A mouse stereotaxic training simulator that uses no live animals.",
        applicationCategory: "EducationalApplication",
        operatingSystem: "Web",
        isAccessibleForFree: true,
        inLanguage: ["ko", "en"],
        author: { "@id": `${SITE_URL}/#author` },
        isPartOf: { "@id": `${SITE_URL}/#website` },
      },
      {
        "@type": "WebApplication",
        "@id": `${SITE_URL}/tools/figurelab/index.html#app`,
        name: "FigureLab",
        url: `${SITE_URL}/tools/figurelab/index.html`,
        description: ko ? "브라우저에서 데이터를 편집하고 그래프를 만드는 도구입니다." : "Plot local data and export charts in your browser.",
        applicationCategory: "DesignApplication",
        operatingSystem: "Web",
        isAccessibleForFree: true,
        inLanguage: "ko",
        author: { "@id": `${SITE_URL}/#author` },
        isPartOf: { "@id": `${SITE_URL}/#website` },
      },
    ],
  };
}

export default function SiteLayout({ children, locale }: { children: React.ReactNode; locale: "ko" | "en" }) {
  return (
    <html lang={locale}>
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaMarkup(locale)) }}
        />
      </head>
      <body className="min-h-screen bg-[#09090b] text-zinc-100">
        {children}
        {/* Google Analytics GA4 */}
        {GA_MEASUREMENT_ID && (
          <>
            <Script
              src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`}
              strategy="afterInteractive"
            />
            <Script src="/analytics.js" data-measurement-id={GA_MEASUREMENT_ID} strategy="afterInteractive" />
          </>
        )}
      </body>
    </html>
  );
}
