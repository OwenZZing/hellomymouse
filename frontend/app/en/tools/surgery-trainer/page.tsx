import { pageMetadata } from "../../../siteMetadata";

const title = "Lab Simulator · Mouse Stereotaxic Trainer (Beta)";

export const metadata = pageMetadata(
  "en", "/tools/surgery-trainer", title,
  "An educational mouse stereotaxic surgery simulator. Contains illustrated animal surgery. Read the content notice before starting.",
);

export default function SurgeryTrainerPage() {
  return (
    <main className="h-dvh overflow-hidden bg-[#08191e]">
      <h1 className="sr-only">{title}</h1>
      <iframe
        title={title}
        src="/surgery-trainer/index.html?lang=en"
        className="h-full w-full border-0 bg-[#08191e]"
        allowFullScreen
        sandbox="allow-scripts allow-same-origin allow-top-navigation-by-user-activation allow-downloads"
      />
    </main>
  );
}
