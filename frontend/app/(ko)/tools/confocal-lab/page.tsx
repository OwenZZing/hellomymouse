import { pageMetadata } from "../../../siteMetadata";

const title = "Confocal Lab · ZEN Blue · LAS X 연습실 (베타)";

export const metadata = pageMetadata(
  "ko", "/tools/confocal-lab", title,
  "김경리 교수와 컨포칼 현미경의 원리를 배우고, 합성 이미지로 초점 조절과 Z-Stack, Tile Scan을 연습해 보세요.",
);

export default function ConfocalLabPage() {
  return (
    <main className="h-dvh overflow-hidden bg-[#121924]">
      <h1 className="sr-only">{title}</h1>
      <iframe
        title={title}
        src="/confocal-lab/index.html?lang=ko"
        className="h-full w-full border-0 bg-[#121924]"
        allowFullScreen
        sandbox="allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
      />
    </main>
  );
}
