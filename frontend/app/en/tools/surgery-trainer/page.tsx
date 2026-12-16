import { pageMetadata } from "../../../siteMetadata";

const title = "Mouse Stereotaxic Trainer (Beta)";

export const metadata = pageMetadata(
  "en", "/tools/surgery-trainer", title,
  "Explore the basics of mouse stereotaxic surgery in an educational simulator without live animals. Available in English and Korean.",
);

export default function SurgeryTrainerPage() {
  return (
    <main className="h-dvh overflow-hidden bg-[#fff7fb]">
      <h1 className="sr-only">{title}</h1>
      <iframe
        title={title}
        src="/surgery-trainer/index.html?lang=en"
        className="h-full w-full border-0 bg-white"
        sandbox="allow-scripts allow-same-origin"
      />
    </main>
  );
}
