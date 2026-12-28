import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    return [
      // The old name. Printed codes and private links still have it. Its /api keeps answering,
      // for pages left open and for NovaPay.
      {
        source: "/:path((?!api/|_next/).*)",
        has: [{ type: "host" as const, value: "mooziki.novaworks.pro" }],
        destination: "https://muziki.novaworks.pro/:path",
        permanent: false,
      },
      // Addresses from when the app had accounts.
      ...["/login", "/attendee/:path*", "/dj/:path+"].map((source) => ({
        source,
        destination: "/",
        permanent: false,
      })),
    ];
  },
  async headers() {
    // The address is the DJ's or owner's key: don't leak it to other sites or search engines.
    return ["/booth/:key*", "/payouts/:key*"].map((source) => ({
      source,
      headers: [
        { key: "Referrer-Policy", value: "no-referrer" },
        { key: "X-Robots-Tag", value: "noindex, nofollow" },
        { key: "Cache-Control", value: "private, no-store" },
      ],
    }));
  },
};

export default nextConfig;
