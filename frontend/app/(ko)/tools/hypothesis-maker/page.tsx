import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";
import { pageMetadata } from "../../../siteMetadata";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata(
  "ko", "/tools/hypothesis-maker", "Research Starter Kit",
  "신입 대학원생을 위한 연구실 입문 가이드. 연구실 논문을 올리면 배경지식과 용어, 연구 방법과 분석 도구, 연구실의 연구 흐름과 프로젝트, 논문 읽기 길잡이, 참고문헌을 담은 ‘우리 연구실 사용설명서’를 Word 문서 한 권으로 받을 수 있어요.",
);

export default function Page() {
  return <HypothesisMaker locale="ko" />;
}
