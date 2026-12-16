import HypothesisMaker from "../../../tools/hypothesis-maker/_HypothesisMaker";
import { pageMetadata } from "../../../siteMetadata";

export const dynamic = "force-dynamic";

export const metadata = pageMetadata(
  "en", "/tools/hypotheses", "Hypothesis Maker",
  "Explore open questions in your lab’s papers and external reading. Compare the evidence and estimated impact of seven research hypotheses in a Word report.",
);

export default function Page() {
  return <HypothesisMaker locale="en" tool="hypotheses" />;
}
