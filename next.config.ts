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
