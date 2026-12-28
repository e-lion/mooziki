import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: "https://muziki.novaworks.pro", changeFrequency: "monthly", priority: 1 },
    { url: "https://muziki.novaworks.pro/dj", changeFrequency: "monthly", priority: 0.5 },
  ];
}
