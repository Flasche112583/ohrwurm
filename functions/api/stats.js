// Lernt aus dem Spiel: pro Song wird nur gezählt, wie oft er gespielt und wie schnell er erkannt wurde.
// Keine Namen, keine IP-Adressen, keine Geräte-IDs.
// GET  /api/stats  -> { "<songId>": [anzahl, summeLeichtigkeit], ... }
// POST /api/stats  -> { id, stage }   stage = 0..4 (Zeitstufe, bei der erkannt wurde) oder -1 (nicht erkannt)
const EASE = [1, 0.8, 0.55, 0.3, 0.12];   // je früher erkannt, desto leichter

let known = null;   // erlaubte Song-IDs (damit niemand Fantasie-IDs eintragen kann)
async function knownIds(ctx) {
  if (!known) {
    const r = await ctx.env.ASSETS.fetch(new URL("/songs.json", ctx.request.url));
    known = new Set((await r.json()).map(s => s[0]));
  }
  return known;
}
const json = (o, status = 200, extra = {}) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", ...extra } });

export async function onRequestGet(ctx) {
  try {
    const { results } = await ctx.env.DB.prepare("SELECT song_id, n, ease FROM plays").all();
    const out = {};
    for (const r of results) out[r.song_id] = [r.n, Math.round(r.ease * 1000) / 1000];
    return json(out, 200, { "cache-control": "public, max-age=300" });
  } catch { return json({}, 503); }
}

export async function onRequestPost(ctx) {
  try {
    const { id, stage } = await ctx.request.json();
    if (!Number.isInteger(id) || !Number.isInteger(stage) || stage < -1 || stage > 4) return json({ error: "bad" }, 400);
    if (!(await knownIds(ctx)).has(id)) return json({ error: "bad" }, 400);
    const e = stage < 0 ? 0 : EASE[stage];
    await ctx.env.DB.prepare(
      "INSERT INTO plays (song_id, n, ease) VALUES (?1, 1, ?2) ON CONFLICT(song_id) DO UPDATE SET n = n + 1, ease = ease + ?2"
    ).bind(id, e).run();
    return json({ ok: true });
  } catch { return json({ ok: false }, 503); }
}
