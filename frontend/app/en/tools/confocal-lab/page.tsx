import { pageMetadata } from "../../../siteMetadata";

const title = "Confocal Lab · ZEN Blue · LAS X Simulator (Beta)";

export const metadata = pageMetadata(
  "en", "/tools/confocal-lab", title,
  "Explore confocal microscopy in a virtual lab. Practice focusing, Z-Stacks and tile scans with synthetic images. The tutorial is in Korean.",
);

export default function ConfocalLabPage() {
  return (
    <main className="h-dvh overflow-hidden bg-[#121924]">
      <h1 className="sr-only">{title}</h1>
      <iframe
        title={title}
        src="/confocal-lab/index.html?lang=en"
        className="h-full w-full border-0 bg-[#121924]"
        allowFullScreen
        sandbox="allow-scripts allow-same-origin allow-downloads allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation"
      />
    </main>
  );
}
