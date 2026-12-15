// Liest die Songliste (Titel + Künstler) einer öffentlichen Spotify-Playlist.
// Dafür braucht es kein Login: Spotify zeigt die Liste auch auf der Einbett-Seite der Playlist.
// GET /api/playlist?id=<22 Zeichen>  -> { name, tracks: [[titel, künstler], ...] }  (Spotify liefert dort höchstens 100 Songs)
const json = (o, status = 200, extra = {}) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...extra } });

// Sucht im Spotify-Datenblock die Liste, in der Einträge "title" und "subtitle" haben
function findTracks(node, depth = 0) {
  if (!node || typeof node !== "object" || depth > 12) return null;
  if (Array.isArray(node)) {
    if (node.length && node.every(t => t && typeof t.title === "string" && typeof t.subtitle === "string")) return node;
    for (const x of node) { const r = findTracks(x, depth + 1); if (r) return r; }
    return null;
  }
  for (const k of Object.keys(node)) { const r = findTracks(node[k], depth + 1); if (r) return r; }
  return null;
}

export async function onRequestGet(ctx) {
  const id = new URL(ctx.request.url).searchParams.get("id") || "";
  if (!/^[A-Za-z0-9]{22}$/.test(id)) return json({ error: "id" }, 400);
  try {
    const r = await fetch("https://open.spotify.com/embed/playlist/" + id, { headers: { "user-agent": "Mozilla/5.0 (compatible; Ohrwurm)", "accept-language": "de" } });
    if (!r.ok) return json({ error: "nicht gefunden" }, 404);
    const html = await r.text();
    const m = html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
    if (!m) return json({ error: "nicht lesbar" }, 502);
    const data = JSON.parse(m[1]);
    const list = findTracks(data);
    if (!list) return json({ error: "leer" }, 404);
    const entity = data?.props?.pageProps?.state?.data?.entity;
    const tracks = list.map(t => [t.title, t.subtitle]).filter(t => t[0]);
    return json({ name: String(entity?.name || entity?.title || ""), tracks }, 200, { "cache-control": "public, max-age=300" });
  } catch { return json({ error: "fehler" }, 502); }
}
