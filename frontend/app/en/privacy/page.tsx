import Privacy from "../../Privacy";
import { pageMetadata } from "../../siteMetadata";

export const metadata = pageMetadata("en", "/privacy", "Privacy and data use", "How Hellomymouse handles PDFs, API keys, public reviews, guestbook posts and error reports, and how to delete your work.");

export default function PrivacyPage() {
  return <Privacy locale="en" />;
}
