import type { Song } from "@/lib/types";

interface AppleSong {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  artworkUrl100?: string;
}

export async function GET(request: Request) {
  const term = new URL(request.url).searchParams.get("term")?.trim().toLowerCase().slice(0, 100);
  if (!term) return Response.json([]);

  try {
    const query = new URLSearchParams({ term, media: "music", entity: "song", limit: "20", country: "KE" });
    const response = await fetch(`https://itunes.apple.com/search?${query}`, {
      next: { revalidate: 86400 },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error(`Song search answered ${response.status}`);

    const { results = [] } = (await response.json()) as { results?: AppleSong[] };
    // The same recording is often listed once per album; show it once.
    const seen = new Set<string>();
    const songs: Song[] = [];
    for (const r of results) {
      if (!r.trackId || !r.trackName || !r.artistName) continue;
      const name = `${r.trackName}|${r.artistName}`.toLowerCase();
      if (seen.has(name)) continue;
      seen.add(name);
      songs.push({
        trackId: r.trackId,
        title: r.trackName,
        artist: r.artistName,
        artUrl: r.artworkUrl100?.replace("100x100", "200x200") ?? null,
      });
    }
    return Response.json(songs, { headers: { "Cache-Control": "public, s-maxage=86400" } });
  } catch (error) {
    console.error("Song search failed:", error);
    return Response.json({ error: "Song search failed" }, { status: 502 });
  }
}
