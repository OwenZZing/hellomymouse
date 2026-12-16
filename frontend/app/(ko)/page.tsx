import Home from "../Home";
import { pageMetadata } from "../siteMetadata";

export const metadata = pageMetadata(
  "ko", "/", "Hellomymouse — 대학원생을 위한 연구 도구",
  "연구실 논문으로 입문 가이드를 만들고 연구 가설 7개를 비교해 보세요. API 키 없이 Word 예시를 열어 보거나 FigureLab과 마우스 정위 수술 시뮬레이터를 이용할 수 있습니다.",
);

export default function Page() {
  return <Home locale="ko" />;
}
