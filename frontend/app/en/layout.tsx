import SiteLayout from "../SiteLayout";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <SiteLayout locale="en">{children}</SiteLayout>;
}
