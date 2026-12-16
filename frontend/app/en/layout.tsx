import type { Metadata } from "next";

const title = "Hellomymouse — Research tools for graduate students";
const description = "Use Research Starter Kit to turn your lab’s papers into Your Lab Handbook. Explore tools for plotting data and practicing mouse stereotaxic surgery in a simulator.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  openGraph: { title, description, type: "website", url: "./", siteName: "Hellomymouse", locale: "en_US" },
  twitter: { card: "summary", title, description },
};

export default function EnglishLayout({ children }: { children: React.ReactNode }) {
  return <div lang="en">{children}</div>;
}
