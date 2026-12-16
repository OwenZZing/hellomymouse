import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";
import { pageMetadata } from "../../../siteMetadata";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata(
  "ko", "/tools/hypotheses", "Hypothesis Maker",
  "연구실 논문과 외부 참고 논문에서 연구 질문을 찾고, 가설 7개의 근거와 임팩트 등급을 Word 보고서로 비교해 보세요.",
);

export default function Page() {
  return <HypothesisMaker locale="ko" tool="hypotheses" />;
}
