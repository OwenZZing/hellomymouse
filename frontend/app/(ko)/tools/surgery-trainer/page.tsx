import { pageMetadata } from "../../../siteMetadata";

const title = "Lab Simulator · Mouse Stereotaxic Trainer (베타)";

export const metadata = pageMetadata(
  "ko", "/tools/surgery-trainer", title,
  "가상 마우스를 이용한 정위 수술 시뮬레이터입니다. 동물 수술 장면이 포함되어 있으며, 시작 전에 안내문을 확인할 수 있습니다.",
);

export default function SurgeryTrainerPage() {
  return (
    <main className="h-dvh overflow-hidden bg-[#08191e]">
      <h1 className="sr-only">{title}</h1>
      <iframe
        title={title}
        src="/surgery-trainer/index.html?lang=ko"
        className="h-full w-full border-0 bg-[#08191e]"
        allowFullScreen
        sandbox="allow-scripts allow-same-origin allow-top-navigation-by-user-activation allow-downloads"
      />
    </main>
  );
}
