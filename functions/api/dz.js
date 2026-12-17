// Löst einen kurzen Deezer-Teilen-Link (link.deezer.com/s/…) in die Playlist-ID auf.
// GET /api/dz?u=<kurzer Link>  -> { id: "123456" } oder { error: "…" }
// Erlaubt sind nur Deezer-Adressen, sonst könnte jeder beliebige Seiten über uns abrufen.
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json" } });

export async function onRequestGet(ctx) {
  let url;
  try { url = new URL(new URL(ctx.request.url).searchParams.get("u") || ""); } catch { return json({ error: "Link" }, 400); }
  if (url.protocol !== "https:" || !["link.deezer.com", "deezer.page.link"].includes(url.hostname)) return json({ error: "Link" }, 400);
  try {
    // Der Weg führt über ein, zwei Weiterleitungen: wir folgen ihnen von Hand und lesen nur die Adressen
    for (let i = 0; i < 5; i++) {
      const r = await fetch(url, { redirect: "manual", headers: { "user-agent": "Mozilla/5.0" } });
      const loc = r.headers.get("location");
      if (!loc) break;
      url = new URL(loc, url);
      const m = url.href.match(/deezer\.com\/(?:[a-z]{2}\/)?playlist\/(\d+)/);
      if (m) return json({ id: m[1] });
    }
  } catch { return json({ error: "Netz" }, 502); }
  return json({ error: "Keine Playlist" }, 404);
}
