import HypothesisMaker from "../hypothesis-maker/_HypothesisMaker";

const title = "Hypothesis Maker";
const description = "연구실 논문과 외부 참고 논문에서 연구 질문을 찾고, 가설 7개의 근거와 임팩트 등급을 Word 보고서로 비교해 보세요.";

export const metadata = {
  title,
  description,
  alternates: { canonical: "/tools/hypotheses", languages: { ko: "/tools/hypotheses", en: "/en/tools/hypotheses" } },
  openGraph: { title, description, url: "./", siteName: "Hellomymouse", locale: "ko_KR" },
  twitter: { card: "summary", title, description },
};

export default function Page() {
  return <HypothesisMaker locale="ko" tool="hypotheses" />;
}
