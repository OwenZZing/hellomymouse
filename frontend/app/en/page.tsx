import Home from "../Home";
import { pageMetadata } from "../siteMetadata";

export const metadata = pageMetadata(
  "en", "/", "Hellomymouse — Research tools for graduate students",
  "Turn lab papers into a handbook or seven research hypotheses. Download free sample reports in Word, plot data or explore a virtual lab.",
);

export default function Page() {
  return <Home locale="en" />;
}
