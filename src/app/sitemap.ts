import type { MetadataRoute } from "next";

export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: "https://ngoma-noma.vercel.app", changeFrequency: "monthly", priority: 1 }];
}
