/** @type {import('next').NextConfig} */
// Analytics hosts are only allowed by CSP when analytics is configured.
const ga = process.env.NEXT_PUBLIC_GA_ID ? ["https://www.googletagmanager.com", "https://www.google-analytics.com", "https://*.google-analytics.com"] : [];
const ph = process.env.NEXT_PUBLIC_POSTHOG_KEY ? [process.env.NEXT_PUBLIC_POSTHOG_HOST ?? "https://eu.i.posthog.com", "https://eu-assets.i.posthog.com", "https://us-assets.i.posthog.com"] : [];
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "img-src 'self' https: data: blob:",
      `script-src 'self' 'unsafe-inline' ${[...ga, ...ph].join(" ")}`,
      "style-src 'self' 'unsafe-inline'",
      "font-src 'self' data:",
      `connect-src 'self' ${[...ga, ...ph].join(" ")}`,
      "frame-ancestors 'none'",
      "form-action 'self' https://checkout.stripe.com",
      "base-uri 'self'",
    ].join("; "),
  },
];
const nextConfig = {
  poweredByHeader: false,
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default nextConfig;
