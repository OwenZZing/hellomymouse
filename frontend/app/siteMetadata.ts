import type { Metadata } from "next";

export const SITE_URL = "https://hellomymouse.com";

export function pageMetadata(locale: "ko" | "en", path: string, title: string, description: string): Metadata {
  const ko = locale === "ko";
  const enPath = path === "/" ? "/en" : `/en${path}`;
  const canonical = ko ? path : enPath;
  const name = path === "/" ? title : `${title} | Hellomymouse`;
  const image = { url: "/site-card.png", width: 1200, height: 630, alt: "Hellomymouse · Research tools for graduate students" };
  return {
    metadataBase: new URL(SITE_URL),
    title: { absolute: name },
    description,
    alternates: { canonical, languages: { ko: path, en: enPath, "x-default": path } },
    openGraph: {
      title: name, description, type: "website", url: canonical, siteName: "Hellomymouse",
      locale: ko ? "ko_KR" : "en_US", alternateLocale: ko ? "en_US" : "ko_KR", images: [image],
    },
    twitter: { card: "summary_large_image", title: name, description, images: [image] },
    icons: { icon: "/favicon.svg" },
  };
}
