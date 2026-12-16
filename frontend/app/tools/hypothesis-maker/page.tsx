import HypothesisMaker from "./_HypothesisMaker";

const title = "Research Starter Kit";
const description = "신입 대학원생을 위한 연구실 입문 가이드. 연구실 논문을 올려 ‘우리 연구실 사용설명서’를 만들고 프로젝트, 용어, 연구 방법, 논문 읽기와 연습을 Word 문서 한 권으로 받아 보세요.";

export const metadata = {
  title,
  description,
  openGraph: { title, description, url: "./", siteName: "Hellomymouse", locale: "ko_KR" },
  twitter: { card: "summary", title, description },
};

export default function Page() {
  return <HypothesisMaker locale="ko" />;
}
