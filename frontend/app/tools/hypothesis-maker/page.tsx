import HypothesisMaker from "./_HypothesisMaker";

const title = "Research Starter Kit";
const description = "신입 대학원생을 위한 연구실 입문 가이드";

export const metadata = {
  title,
  description,
  openGraph: { title, description, url: "./", siteName: "Hellomymouse", locale: "ko_KR" },
  twitter: { card: "summary", title, description },
};

export default function Page() {
  return <HypothesisMaker locale="ko" />;
}
