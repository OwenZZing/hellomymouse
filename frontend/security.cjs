function contentSecurityPolicy(nonce = "", standalone = false) {
  const sources = ["'self'"];
  const api = process.env.NEXT_PUBLIC_API_URL;
  if (api && /^https?:\/\//.test(api)) sources.push(new URL(api).origin);
  const analytics = "https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com";
  const scripts = ["'self'"];
  if (!standalone) {
    scripts.push(nonce ? `'nonce-${nonce}'` : "'unsafe-inline'", "https://www.googletagmanager.com");
    sources.push("https://api.github.com", analytics);
    if (process.env.NODE_ENV === "development") {
      scripts.push("'unsafe-eval'");
      sources.push("ws:", "wss:");
    }
  }
  return [
    "default-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "frame-ancestors 'self'",
    "frame-src 'self'",
    "form-action 'self'",
    "script-src " + scripts.join(" "),
    "script-src-attr 'none'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
    "img-src 'self' data: blob:" + (standalone ? "" : " " + analytics),
    "connect-src " + sources.join(" "),
  ].join("; ");
}

module.exports = { contentSecurityPolicy };
