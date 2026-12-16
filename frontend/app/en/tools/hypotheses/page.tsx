import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";

const title = "Hypothesis Maker";
const description = "Explore open questions in your lab’s papers and external reading. Compare the evidence and estimated impact of seven research hypotheses in a Word report.";

export const metadata = {
  title,
  description,
  alternates: { canonical: "/en/tools/hypotheses", languages: { ko: "/tools/hypotheses", en: "/en/tools/hypotheses" } },
  openGraph: { title, description, url: "./", siteName: "Hellomymouse", locale: "en_US" },
  twitter: { card: "summary", title, description },
};

export default function Page() {
  return <HypothesisMaker locale="en" tool="hypotheses" />;
}
