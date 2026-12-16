import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

const SITE_URL = "https://hellomymouse.com";
const GA_MEASUREMENT_ID = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID;

export const metadata: Metadata = {
  title: {
    default: "Hellomymouse — 대학원생을 위한 연구 도구",
    template: "%s | Hellomymouse",
  },
  description:
    "연구실 논문으로 Research Starter Kit에서 입문 가이드를 만들고 Hypothesis Maker에서 가설 7개를 비교해 보세요. FigureLab과 마우스 정위 수술 시뮬레이터도 이용할 수 있습니다.",
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: "./" },
  openGraph: {
    type: "website",
    url: "./",
    siteName: "Hellomymouse",
    title: "Hellomymouse — 대학원생을 위한 연구 도구",
    description:
      "신경과학 박사가 만든 연구실 입문 가이드, 논문 기반 가설 생성 도구, 그래프 편집기, 마우스 정위 수술 시뮬레이터를 소개합니다.",
    locale: "ko_KR",
  },
  twitter: {
    card: "summary",
    title: "Hellomymouse — 대학원생을 위한 연구 도구",
    description: "대학원생을 위한 연구실 입문 가이드, 논문 기반 가설 생성 도구, 그래프 편집기, 마우스 정위 수술 시뮬레이터를 소개합니다.",
  },
  icons: { icon: "/favicon.ico" },
};

const schemaMarkup = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: "Hellomymouse",
      description: "대학원생을 위한 연구 도구 모음",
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
      description:
        "신입 대학원생을 위한 연구실 입문 가이드. 연구실 논문으로 ‘우리 연구실 사용설명서’를 만듭니다. 첫 논문 고르기, 프로젝트, 개념과 용어, 연구 방법과 도구, 논문 읽기와 연습을 Word 문서 한 권에 담습니다.",
      applicationCategory: "ResearchApplication",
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
      description: "업로드한 논문을 바탕으로 가설 7개를 제안하고 근거와 임팩트 등급을 Word 보고서로 제공합니다.",
      applicationCategory: "ResearchApplication",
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
      description:
        "실제 동물을 사용하지 않고 마우스 정위 수술 과정을 연습하는 교육용 시뮬레이터입니다.",
      applicationCategory: "EducationalApplication",
      operatingSystem: "Web",
      isAccessibleForFree: true,
      inLanguage: ["ko", "en"],
      author: { "@id": `${SITE_URL}/#author` },
      isPartOf: { "@id": `${SITE_URL}/#website` },
    },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <head>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(schemaMarkup) }}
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
            <Script id="ga4-init" strategy="afterInteractive">
              {`
                window.dataLayer = window.dataLayer || [];
                function gtag(){dataLayer.push(arguments);}
                gtag('js', new Date());
                gtag('config', '${GA_MEASUREMENT_ID}');
              `}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}
