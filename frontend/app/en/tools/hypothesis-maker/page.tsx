import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";
import { pageMetadata } from "../../../siteMetadata";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata(
  "en", "/tools/hypothesis-maker", "Research Starter Kit",
  "A Personalized Research Onboarding Guide for New Graduate Students. Create Your Lab Handbook from your lab’s papers, with concepts, methods and tools, lab projects, reading practice and references in one Word document.",
);

export default function Page() {
  return <HypothesisMaker locale="en" />;
}
