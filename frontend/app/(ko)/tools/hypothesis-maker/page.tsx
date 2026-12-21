import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";
import { pageMetadata } from "../../../siteMetadata";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata(
  "ko", "/tools/hypothesis-maker", "Research Starter Kit",
  "신입 대학원생을 위한 연구실 입문 가이드. ‘우리 연구실 사용설명서’는 연구실 논문에서 핵심 개념을 어떻게 정의하고 측정했는지 설명합니다. 연구 방법과 결과 해석, 프로젝트, 논문 읽기 길라잡이와 참고 문헌을 Word 한 권에 담습니다.",
);

export default function Page() {
  return <HypothesisMaker locale="ko" />;
}
