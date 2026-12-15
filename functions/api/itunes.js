// Sucht bei iTunes nach einem Song (für die eigenen Playlists). Der Browser darf die iTunes-Suche nicht
// immer selbst abfragen, deshalb fragt dieser Server stattdessen.
// GET /api/itunes?term=<Künstler Titel>  -> { results: [{ trackId, trackName, artistName, previewUrl, trackViewUrl }] }
const json = (o, status = 200, extra = {}) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...extra } });

export async function onRequestGet(ctx) {
  const term = (new URL(ctx.request.url).searchParams.get("term") || "").slice(0, 200).trim();
  if (!term) return json({ error: "term" }, 400);
  try {
    const r = await fetch("https://itunes.apple.com/search?country=de&media=music&entity=song&limit=10&term=" + encodeURIComponent(term));
    if (!r.ok) return json({ error: "itunes" }, 502);
    const j = await r.json();
    const results = (j.results || []).map(x => ({ trackId: x.trackId, trackName: x.trackName, artistName: x.artistName, previewUrl: x.previewUrl, trackViewUrl: x.trackViewUrl }));
    return json({ results }, 200, { "cache-control": "public, max-age=86400" });
  } catch { return json({ error: "fehler" }, 502); }
}
