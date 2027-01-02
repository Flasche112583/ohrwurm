import test from "node:test";
import assert from "node:assert/strict";
import * as G from "../src/game.js";

const songs = n => Array.from({ length: n }, (_, i) => ({ id: "s" + i, title: "T" + i, artist: "A", preview: "https://a.example/" + i, link: "" }));
const tok = i => "token-000" + i;
function lobby(n) {
  const s = G.newLobby("ABCD", 0), online = new Set();
  for (let i = 1; i <= n; i++) { online.add(tok(i)); assert.deepEqual(G.join(s, { token: tok(i), name: "Mia" }, online), {}); }
  return { s, online };
}
function toGuess(s, online, now = 0) {
  for (const t of online) G.ready(s, t, s.idx, now, online);
  G.advance(s, now, online);
  assert.equal(s.phase, "countdown");
  G.advance(s, now + G.T.countdownMs, online);
  assert.equal(s.phase, "guess");
}

test("Namen werden eindeutig, erster ist Host, höchstens 8", () => {
  const { s, online } = lobby(8);
  assert.deepEqual(s.players.slice(0, 3).map(p => p.name), ["Mia", "Mia2", "Mia3"]);
  assert.equal(s.hostToken, tok(1));
  assert.equal(G.join(s, { token: tok(9), name: "x" }, online).error, "full");
});

test("Start nur durch den Host und ab 2 Spielern", () => {
  const a = lobby(1);
  assert.equal(G.start(a.s, tok(1), songs(12), 0, a.online).error, "alone");
  const b = lobby(2);
  assert.equal(G.start(b.s, tok(2), songs(12), 0, b.online).error, "no");
  assert.deepEqual(G.start(b.s, tok(1), songs(12), 0, b.online), {});
  assert.equal(b.s.total, 10);
});

test("Aufgeben verkürzt die Uhr nicht, erst die erste richtige Antwort", () => {
  const { s, online } = lobby(3);
  G.start(s, tok(1), songs(12), 0, online);
  toGuess(s, online, 0);
  const full = s.deadline;
  G.done(s, tok(1), 0, -1, 5000);
  assert.equal(s.deadline, full);
  G.done(s, tok(2), 0, 1, 9000);
  assert.equal(s.deadline, 9000 + G.T.afterFirstMs);
});

test("Zwischenstand: nur wer fertig ist, sieht die Versuche der anderen", () => {
  const { s, online } = lobby(3);
  G.start(s, tok(1), songs(12), 0, online);
  toGuess(s, online, 0);
  assert.deepEqual(G.step(s, tok(2), 0, "sx"), {});
  assert.equal(G.step(s, tok(2), 0, "so").error, "bad");
  assert.equal(G.view(s, tok(1), 0, online).players[1].marks, undefined);
  G.done(s, tok(1), 0, -1, 100);
  const marks = () => G.view(s, tok(1), 0, online).players.map(p => p.marks);
  assert.deepEqual(marks(), ["sssss", "sx", ""]);
  G.done(s, tok(2), 0, 2, 200);
  assert.deepEqual(marks(), ["sssss", "sxo", ""]);
  assert.equal(G.step(s, tok(2), 0, "ssss").error, "no");
});

test("Nur der Host entfernt Spieler, Wiederkommen geht", () => {
  const { s, online } = lobby(3);
  const ids = () => G.view(s, tok(1), 0, online).players.map(p => p.id);
  const [me, other] = ids();
  assert.equal(G.kick(s, tok(2), me).error, "no");
  assert.equal(G.kick(s, tok(1), me).error, "bad");
  assert.deepEqual(G.kick(s, tok(1), other), { kicked: tok(2) });
  assert.equal(ids().length, 2);
  assert.deepEqual(G.join(s, { token: tok(2), name: "Zurück" }, online), {});
  assert.equal(ids().length, 3);
  G.start(s, tok(1), songs(12), 0, online);
  assert.equal(G.kick(s, tok(1), ids()[1]).error, "no");
});

test("Ganze Partie: Punkte, Uhr nach dem ersten, Ende", () => {
  const { s, online } = lobby(2);
  G.start(s, tok(1), songs(12), 0, online);
  let now = 0;
  for (let i = 0; i < 10; i++) {
    toGuess(s, online, now); now += G.T.countdownMs;
    G.done(s, tok(1), i, 0, now);
    assert.equal(s.deadline, now + G.T.afterFirstMs);
    G.advance(s, now, online);
    assert.equal(s.phase, "guess");
    G.done(s, tok(2), i, i % 2 ? -1 : 2, now);
    G.advance(s, now, online);
    assert.equal(s.phase, "reveal");
    now += G.T.revealMs; G.advance(s, now, online);
  }
  assert.equal(s.phase, "end");
  assert.deepEqual(s.players.map(p => p.score), [1000, 300]);
  G.again(s, tok(1), now, online);
  assert.equal(s.phase, "lobby");
  assert.deepEqual(s.players.map(p => p.score), [0, 0]);
});

test("Zeit abgelaufen zählt als nicht erkannt, wer nicht lädt ebenfalls", () => {
  const { s, online } = lobby(3);
  G.start(s, tok(1), songs(5), 0, online);
  G.ready(s, tok(1), 0, 0, online); G.ready(s, tok(2), 0, 0, online);
  G.advance(s, 0, online); assert.equal(s.phase, "loading");
  G.advance(s, G.T.loadMs, online); assert.equal(s.phase, "countdown");
  G.advance(s, G.T.loadMs + G.T.countdownMs, online);
  G.done(s, tok(1), 0, 4, 40000); G.advance(s, 40000, online);
  G.advance(s, s.deadline, online);
  assert.equal(s.phase, "reveal");
  assert.deepEqual(s.round.map(r => [r.stage, r.pts]), [[4, 20], [-1, 0], [-2, 0]]);
});

test("Verbindung weg: nicht abwarten, Host wandert weiter, Wiederkommen behält Punkte", () => {
  const { s, online } = lobby(3);
  G.start(s, tok(1), songs(5), 0, online);
  toGuess(s, online);
  online.delete(tok(1));
  G.advance(s, 4000, online);
  assert.equal(s.hostToken, tok(2));
  G.done(s, tok(2), 0, 1, 5000); G.done(s, tok(3), 0, 1, 5000); G.advance(s, 5000, online);
  assert.equal(s.phase, "reveal");
  online.add(tok(1));
  assert.deepEqual(G.join(s, { token: tok(1), name: "egal" }, online), {});
  assert.equal(s.players.length, 3);
  assert.equal(G.join(s, { token: tok(7), name: "neu" }, online).error, "running");
});

test("Alle kurz offline: Song läuft weiter bis zur Zeit", () => {
  const { s, online } = lobby(2);
  G.start(s, tok(1), songs(5), 0, online);
  toGuess(s, online);
  G.advance(s, 5000, new Set());
  assert.equal(s.phase, "guess");
});

test("Song lädt nicht: Ersatz für alle, ohne Ersatz wird er weggelassen", () => {
  const { s, online } = lobby(2);
  G.start(s, tok(1), songs(12), 0, online);
  G.ready(s, tok(1), 0, 0, online);
  G.cantLoad(s, tok(2), 0, 0);
  assert.equal(s.songs[0].id, "s10");
  assert.equal(s.players[0].readyIdx, -1);
  G.cantLoad(s, tok(2), 0, 0); G.cantLoad(s, tok(2), 0, 0);
  assert.equal(s.total, 9);
});

test("Fremde Antworten bleiben beim Raten geheim", () => {
  const { s, online } = lobby(2);
  G.start(s, tok(1), songs(5), 0, online);
  toGuess(s, online);
  G.done(s, tok(1), 0, 2, 4000);
  const v = G.view(s, tok(2), 4000, online);
  assert.equal(v.players[0].done, true);
  assert.deepEqual(v.round, []);
  assert.equal(v.myRes, null);
  assert.ok(!JSON.stringify(v).includes("token-"));
});

test("Alle haben verlassen: Lobby ist sofort weg", () => {
  const { s, online } = lobby(2);
  G.leave(s, tok(1), online); online.delete(tok(1));
  assert.equal(G.abandoned(s, online), false);
  G.leave(s, tok(2), online); online.delete(tok(2));
  assert.equal(G.abandoned(s, online), true);
});

test("Verbindung aller weg: Löschen erst nach 2 Minuten, Wiederkommen rettet die Lobby", () => {
  const { s, online } = lobby(1);
  G.advance(s, 1000, online);
  assert.equal(s.emptyAt, 0);
  G.advance(s, 2000, new Set());
  assert.equal(G.nextAlarm(s), 2000 + G.T.emptyMs);
  assert.equal(G.shouldDestroy(s, 3000, new Set()), false);
  G.advance(s, 4000, online);
  assert.equal(s.emptyAt, 0);
  G.advance(s, 5000, new Set());
  assert.equal(G.shouldDestroy(s, 5000 + G.T.emptyMs, new Set()), true);
});

test("Host weitergeben: nur der Host, nur im Warteraum, Playlist-Wahl fällt weg", () => {
  const { s, online } = lobby(3);
  const [a, b, c] = s.players;
  G.setSettings(s, a.token, { genre: "pl:x", label: "Mein Mix", level: "leicht", pl: true });
  assert.equal(G.passHost(s, b.token, c.id, online).error, "no");
  assert.equal(G.passHost(s, a.token, a.id, online).error, "bad");
  assert.equal(G.passHost(s, a.token, "p99", online).error, "bad");
  assert.deepEqual(G.passHost(s, a.token, b.id, online), {});
  assert.equal(s.hostToken, b.token);
  assert.deepEqual(s.settings, { genre: "alle", label: "Alle", level: "leicht", pl: false });
  assert.equal(G.passHost(s, a.token, c.id, online).error, "no");
  online.delete(c.token);
  assert.equal(G.passHost(s, b.token, c.id, online).error, "bad");
  s.phase = "guess";
  assert.equal(G.passHost(s, b.token, a.id, online).error, "no");
});

test("Runde abbrechen: nur der Host, alle landen im Warteraum, Punkte auf 0", () => {
  const { s, online } = lobby(3);
  assert.equal(G.abort(s, tok(1), 0, online).error, "no");
  G.start(s, tok(1), songs(5), 0, online);
  toGuess(s, online);
  G.done(s, tok(2), 0, 0, 4000);
  assert.equal(G.abort(s, tok(2), 4500, online).error, "no");
  online.delete(tok(3));
  assert.deepEqual(G.abort(s, tok(1), 5000, online), {});
  G.advance(s, 5000, online);
  assert.equal(s.phase, "lobby");
  assert.equal(s.players.length, 2);
  assert.deepEqual(s.players.map(p => p.score), [0, 0]);
  assert.deepEqual(s.songs, []);
  assert.deepEqual(G.start(s, tok(1), songs(5), 6000, online), {});
});
