import HypothesisMaker from "./_HypothesisMaker";

const title = "Research Starter Kit";
const description = "신입 대학원생을 위한 연구실 입문 가이드입니다. 연구실 논문을 바탕으로 주요 프로젝트, 연구 방법, 핵심 개념과 첫 3개월 계획을 Word 문서로 정리합니다.";

export const metadata = {
  title,
  description,
  openGraph: { title, description, url: "./", siteName: "Hellomymouse", locale: "ko_KR" },
  twitter: { card: "summary", title, description },
};

export default function Page() {
  return <HypothesisMaker locale="ko" />;
}
