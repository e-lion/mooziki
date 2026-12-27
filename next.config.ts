import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async redirects() {
    // Addresses from when the app had accounts.
    return ["/login", "/attendee/:path*", "/dj/:path*"].map((source) => ({
      source,
      destination: "/",
      permanent: false,
    }));
  },
  async headers() {
    return [
      {
        // The address is the DJ's key: don't leak it to other sites or search engines.
        source: "/booth/:key*",
        headers: [
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      },
    ];
  },
};

export default nextConfig;
