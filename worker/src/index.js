// Ohrwurm-Lobby: ein Cloudflare Worker. Jede Lobby ist ein eigenes Durable Object ("Raum"),
// alle Spieler mit demselben Code landen darin. Die Verbindung ist ein WebSocket.
// Mit der Hibernation API schläft der Raum zwischen den Nachrichten, die Verbindungen bleiben offen,
// der Zustand liegt darum im Speicher des Objekts (ctx.storage), nicht in Variablen.
import { DurableObject } from "cloudflare:workers";
import * as G from "./game.js";

// Ein ausgefallenes WLAN meldet sich nicht ab, die Verbindung sieht dann noch offen aus.
// Darum fragt der Server alle 5 Sekunden "?", und jedes Gerät antwortet mit "ping".
const BEAT = 5000, STALE = 12000;
const CODE = /^[A-HJKMNP-Z2-9]{4}$/;
const ALLOWED = /^https:\/\/([a-z0-9-]+\.)?ohrwurm-spiel\.pages\.dev$|^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const code = url.pathname.match(/^\/lobby\/([A-Z0-9]{4})$/)?.[1];
    if (!code || !CODE.test(code)) return new Response("not found", { status: 404 });
    if (request.headers.get("Upgrade") !== "websocket") return new Response("websocket only", { status: 426 });
    if (!ALLOWED.test(request.headers.get("Origin") || "")) return new Response("forbidden", { status: 403 });
    return env.LOBBY.get(env.LOBBY.idFromName(code)).fetch(request);
  },
};

export class Lobby extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    // "ping" wird beantwortet, ohne den Raum zu wecken
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }

  async fetch(request) {
    const url = new URL(request.url);
    const code = url.pathname.slice(-4);
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    let s = await this.ctx.storage.get("s");
    if (url.searchParams.get("create") === "1") {
      if (s) this.refuse(server, "taken");
      else await this.save(G.newLobby(code, Date.now()));
    } else if (!s) this.refuse(server, "notfound");
    return new Response(null, { status: 101, webSocket: client });
  }

  refuse(ws, error) {
    ws.serializeAttachment({ refused: true });   // später eintreffende Nachrichten dieser Verbindung ignorieren
    ws.send(JSON.stringify({ type: "error", error }));
    ws.close(4000, error);
  }

  online(without) {
    const set = new Set();
    for (const ws of this.ctx.getWebSockets()) {
      const token = ws !== without && ws.readyState === 1 && ws.deserializeAttachment()?.token;
      if (token) set.add(token);
    }
    return set;
  }

  // Für den Verbindungspunkt: nur wer sich in den letzten Sekunden gemeldet hat.
  // Für die Spielregeln zählt weiter die offene Verbindung (online), ein kurzer Aussetzer wirft niemanden raus.
  fresh(without) {
    const set = new Set(), min = Date.now() - STALE;
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws !== without && ws.readyState === 1 && ws.deserializeAttachment();
      // away = die Seite liegt im Hintergrund (anderer Tab, andere App, Bildschirm aus)
      if (a?.token && !a.away && Math.max(a.at || 0, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() || 0) >= min) set.add(a.token);
    }
    return set;
  }

  async wake(s) {
    const beat = this.online().size ? Date.now() + BEAT : Infinity;
    const at = Math.max(Date.now() + 50, Math.min(G.nextAlarm(s), beat)), set = await this.ctx.storage.getAlarm();
    // Einen früheren Wecker stehen lassen: sonst schiebt jede Nachricht die Frage "?" wieder nach hinten
    if (set === null || set > at || set < Date.now()) await this.ctx.storage.setAlarm(at);
  }

  async save(s) {
    s.shown = [...this.fresh()].sort().join();
    await this.ctx.storage.put("s", s);
    await this.wake(s);
  }

  broadcast(s) {
    const now = Date.now(), online = this.fresh();
    for (const ws of this.ctx.getWebSockets()) {
      const token = ws.deserializeAttachment()?.token;
      if (!token || ws.readyState !== 1) continue;
      try { ws.send(JSON.stringify(G.view(s, token, now, online))); } catch {}
    }
  }

  async webSocketMessage(ws, raw) {
    if (typeof raw !== "string" || raw.length > 60000 || ws.deserializeAttachment()?.refused) return;
    let m; try { m = JSON.parse(raw); } catch { return; }
    const s = await this.ctx.storage.get("s");
    if (!s) return this.refuse(ws, "notfound");
    const now = Date.now();
    let token = ws.deserializeAttachment()?.token, r;

    if (m.type === "hello") {
      const online = this.online(ws);
      if (typeof m.token === "string") online.add(m.token);
      r = G.join(s, m, online);
      if (r.error) return this.refuse(ws, r.error);
      // Alte Verbindung desselben Geräts schließen (z. B. nach WLAN-Wechsel)
      for (const old of this.ctx.getWebSockets())
        if (old !== ws && old.deserializeAttachment()?.token === m.token) { old.serializeAttachment(null); old.close(4001, "replaced"); }
      ws.serializeAttachment({ token: m.token, at: now, away: !!m.away });
      token = m.token;
    } else {
      if (!token) return;
      // jede Nachricht ist ein Lebenszeichen, ändert aber nicht, ob die Seite im Hintergrund liegt
      ws.serializeAttachment({ token, at: now, away: m.type === "away" ? !!m.away : ws.deserializeAttachment().away });
      const online = this.online();
      switch (m.type) {
        case "away":     r = {}; break;
        case "name":     r = G.rename(s, token, m.name); break;
        case "settings": r = G.setSettings(s, token, m.settings); break;
        case "host":     r = G.passHost(s, token, m.id, online); break;
        case "kick":     r = G.kick(s, token, m.id); break;
        case "team":     r = G.setTeam(s, token, m.id, m.team); break;
        case "shuffle":  r = G.shuffle(s, token); break;
        case "start":    r = G.start(s, token, m.songs, now, online, !!m.more); break;
        case "more":     r = G.moreSongs(s, token, m.songs, !!m.end, now); break;
        case "ready":    r = G.ready(s, token, m.idx, now, online); break;
        case "cantload": r = G.cantLoad(s, token, m.idx, now); break;
        case "step":     r = G.step(s, token, m.idx, m.marks, m.heard); break;
        case "done":     r = G.done(s, token, m.idx, m.stage, now, m.tries); break;
        case "next":     r = G.next(s, token, now); break;
        case "abort":    r = G.abort(s, token, now, online); break;
        case "again":    r = G.again(s, token, now, online); break;
        case "leave":    r = G.leave(s, token, online); ws.serializeAttachment(null); ws.close(1000, "left"); break;
        default: return;
      }
    }
    if (r?.error) { try { ws.send(JSON.stringify({ type: "error", error: r.error, soft: true })); } catch {} return; }
    if (r?.kicked) for (const old of this.ctx.getWebSockets())
      if (old.deserializeAttachment()?.token === r.kicked) { old.serializeAttachment(null); old.send(JSON.stringify({ type: "error", error: "kicked" })); old.close(4002, "kicked"); }
    const online = this.online();
    if (m.type === "leave" && G.abandoned(s, online)) return this.destroy();
    G.advance(s, now, online);
    await this.save(s);
    this.broadcast(s);
  }

  async webSocketClose(ws) { await this.gone(ws); }
  async webSocketError(ws) { await this.gone(ws); }

  async gone(ws) {
    if (!ws.deserializeAttachment()?.token) return;
    ws.serializeAttachment(null);
    const s = await this.ctx.storage.get("s");
    if (!s) return;
    const online = this.online(ws);
    G.advance(s, Date.now(), online);
    await this.save(s);
    this.broadcast(s);
  }

  async destroy() {
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }

  async alarm() {
    const s = await this.ctx.storage.get("s");
    if (!s) return;
    const now = Date.now(), online = this.online();
    if (G.shouldDestroy(s, now, online)) return this.destroy();
    for (const ws of this.ctx.getWebSockets())
      if (ws.deserializeAttachment()?.token && ws.readyState === 1) try { ws.send("?"); } catch {}
    const due = now >= s.deadline || (!!s.graceAt && now >= s.graceAt), waiting = s.phase === "lobby" || s.phase === "end";
    // Nichts fällig und die Punkte unverändert: nur den nächsten Wecker stellen
    if (!due && [...this.fresh()].sort().join() === s.shown) return this.wake(s);
    // Lobby/Ende mit Spielern: in einer Stunde nochmal nachsehen
    if (due && waiting) s.deadline = now + G.T.idleMs;
    else if (due) G.advance(s, now, online);
    await this.save(s);
    this.broadcast(s);
  }
}
