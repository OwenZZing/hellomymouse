import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";

const title = "Research Starter Kit";
const description = "A Personalized Research Onboarding Guide for New Graduate Students. Create Your Lab Handbook from your lab’s papers, with projects, concepts, methods and reading practice in one Word document.";

export const metadata = {
  title,
  description,
  openGraph: { title, description, url: "./", siteName: "Hellomymouse", locale: "en_US" },
  twitter: { card: "summary", title, description },
};

export default function Page() {
  return <HypothesisMaker locale="en" />;
}
