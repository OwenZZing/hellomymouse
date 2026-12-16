import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";

const title = "Research Starter Kit";
const description = "A lab orientation guide for new graduate students. Turn your lab’s papers into a Word guide to its projects, methods, key concepts and your first three months.";

export const metadata = {
  title,
  description,
  openGraph: { title, description, url: "./", siteName: "Hellomymouse", locale: "en_US" },
  twitter: { card: "summary", title, description },
};

export default function Page() {
  return <HypothesisMaker locale="en" />;
}
