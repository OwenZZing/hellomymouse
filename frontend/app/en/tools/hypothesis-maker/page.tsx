import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";
import { pageMetadata } from "../../../siteMetadata";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata(
  "en", "/tools/hypothesis-maker", "Research Starter Kit",
  "A Personalized Research Onboarding Guide for New Graduate Students. Your Lab Handbook explains how your lab’s papers define and measure key concepts. One Word document covers methods, interpretation, projects, a paper reading guide and references.",
);

export default function Page() {
  return <HypothesisMaker locale="en" />;
}
