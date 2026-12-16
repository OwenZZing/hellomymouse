const { contentSecurityPolicy } = require("./security.cjs");

/** @type {import('next').NextConfig} */
const nextConfig = {
  turbopack: { root: __dirname },
  async redirects() {
    return [
      {
        source: "/tools/figurelab",
        destination: "/tools/figurelab/index.html",
        permanent: false,
      },
      {
        source: "/en/tools/figurelab",
        destination: "/tools/figurelab/index.html",
        permanent: false,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000"}/api/:path*`,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "Content-Security-Policy", value: contentSecurityPolicy() },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "geolocation=(), microphone=(), camera=()" },
        ],
      },
      {
        source: "/(surgery-trainer|tools/figurelab)/:path*",
        headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy("", true) }],
      },
    ];
  },
};

module.exports = nextConfig;
