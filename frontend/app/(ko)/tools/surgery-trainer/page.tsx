import { pageMetadata } from "../../../siteMetadata";

const title = "Mouse Stereotaxic Trainer (베타)";

export const metadata = pageMetadata(
  "ko", "/tools/surgery-trainer", title,
  "실제 동물을 사용하지 않고 마우스 정위 수술의 기본 개념을 살펴보는 교육용 시뮬레이터입니다. 한국어와 영어를 지원합니다.",
);

export default function SurgeryTrainerPage() {
  return (
    <main className="h-dvh overflow-hidden bg-[#fff7fb]">
      <h1 className="sr-only">{title}</h1>
      <iframe
        title={title}
        src="/surgery-trainer/index.html?lang=ko"
        className="h-full w-full border-0 bg-white"
        sandbox="allow-scripts allow-same-origin"
      />
    </main>
  );
}
