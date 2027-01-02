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
  assert.deepEqual(G.step(s, tok(2), 0, "x", 1), {});
  assert.equal(G.step(s, tok(2), 0, "xo", 1).error, "bad");
  assert.equal(G.view(s, tok(1), 0, online).players[1].marks, undefined);
  G.done(s, tok(1), 0, -1, 100, 0);
  const seen = () => G.view(s, tok(1), 0, online).players.map(p => [p.marks, p.heard]);
  assert.deepEqual(seen(), [["", 0], ["x", 1], ["", 0]]);
  G.done(s, tok(2), 0, 2, 200, 2);
  assert.deepEqual(seen(), [["", 0], ["xo", 2], ["", 0]]);
  assert.equal(G.step(s, tok(2), 0, "xx", 3).error, "no");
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
  assert.equal(s.phase, "guess");             // kurz wird noch gewartet
  G.advance(s, 4000 + G.T.graceMs, online);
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
  const { genre, label, level, pl } = s.settings;
  assert.deepEqual({ genre, label, level, pl }, { genre: "alle", label: "Alle", level: "leicht", pl: false });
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

/* ---------- Neue Modi ---------- */
const set = (s, v) => assert.deepEqual(G.setSettings(s, tok(1), { genre: "alle", label: "Alle", level: "mittel", ...v }), {});
// Ein Song: results = [Hörstufe, Versuche] je Spieler (null = gar nicht geantwortet)
function song(s, online, results, now) {
  toGuess(s, online, now); const at = now + G.T.countdownMs;
  results.forEach((r, i) => { if (r) G.done(s, tok(i + 1), s.idx, r[0], at, r[1]); });
  G.advance(s, at, online);
  if (s.phase === "guess") G.advance(s, s.deadline, online);
  assert.equal(s.phase, "reveal");
}
function cont(s, online) { const now = s.deadline; G.advance(s, now, online); return now; }
function game(n, settings, count = 30, more = false) {
  const { s, online } = lobby(n);
  set(s, settings);
  assert.deepEqual(G.start(s, tok(1), songs(count), 0, online, more), {});
  return { s, online };
}

test("Classic: Bonus +20 beim ersten, +10 beim zweiten Versuch", () => {
  const { s, online } = game(3, {});
  song(s, online, [[0, 1], [2, 2], [4, 3]], 0);
  assert.deepEqual(s.round.map(r => r.pts), [120, 70, 20]);
});

test("Classic: Anzahl Songs 5 oder 20, Zeit und Restzeit einstellbar", () => {
  const { s, online } = game(2, { count: 5, time: 30, rest: 0 });
  assert.equal(s.total, 5);
  toGuess(s, online, 0);
  assert.equal(s.deadline, G.T.countdownMs + 30000);
  G.done(s, tok(1), 0, 0, 5000, 1);
  assert.equal(s.deadline, G.T.countdownMs + 30000);
  const b = game(2, { rest: 10 });
  toGuess(b.s, b.online, 0);
  G.done(b.s, tok(1), 0, 0, 5000, 1);
  assert.equal(b.s.deadline, 15000);
});

test("Blitz: länger als erlaubt zählt nicht", () => {
  const { s, online } = game(2, { max: 2 });
  toGuess(s, online, 0);
  assert.equal(G.done(s, tok(1), 0, 3, 5000, 1).error, "bad");
  assert.deepEqual(G.done(s, tok(1), 0, 2, 5000, 1), {});
});

test("Ungültige Einstellungen ändern nichts", () => {
  const { s } = lobby(2);
  set(s, { mode: "hp", hp: 550 });
  set(s, { mode: "quatsch", count: 7, time: 1, rest: 3, max: 0, hp: 575, mult: "ja" });
  const { mode, count, time, rest, max, hp, mult } = s.settings;
  assert.deepEqual({ mode, count, time, rest, max, hp, mult }, { mode: "hp", count: 10, time: 60, rest: 20, max: 4, hp: 550, mult: true });
});

test("Lebenspunkte: Abstand zum Besten, ab Song 5 mit Multiplikator, Letzter gewinnt", () => {
  const { s, online } = game(2, { mode: "hp", hp: 300 });
  let now = 0;
  for (let i = 0; i < 4; i++) { song(s, online, [[0, 1], [2, 2]], now); now = cont(s, online); }
  assert.deepEqual(s.players.map(p => p.hp), [300, 100]);     // 4 x (120 - 70)
  song(s, online, [[0, 1], [2, 2]], now);
  assert.equal(s.round[1].dmg, 75);                            // 50 x 1,5
  assert.equal(s.players[1].hp, 25);
  now = cont(s, online);
  song(s, online, [[0, 1], [2, 2]], now);
  assert.equal(s.players[1].out, true);
  assert.equal(G.view(s, tok(1), s.deadline, online).last, true);
  cont(s, online);
  assert.equal(s.phase, "end");
});

test("Lebenspunkte ohne Multiplikator: nach 20 Songs ist Schluss", () => {
  const { s, online } = game(2, { mode: "hp", hp: 1000, mult: false });
  let now = 0;
  for (let i = 0; i < 20; i++) { song(s, online, [[0, 1], [0, 2]], now); now = cont(s, online); }
  assert.equal(s.phase, "end");
  assert.deepEqual(s.players.map(p => p.hp), [1000, 800]);
});

test("Lebenspunkte: wer nicht laden konnte, verliert nichts; wer weg ist, schon", () => {
  const { s, online } = game(3, { mode: "hp" });
  G.ready(s, tok(1), 0, 0, online); G.ready(s, tok(2), 0, 0, online);
  G.advance(s, G.T.loadMs, online);                            // Spieler 3 hat nicht geladen
  G.advance(s, G.T.loadMs + G.T.countdownMs, online);
  G.done(s, tok(1), 0, 0, 30000, 1); G.done(s, tok(2), 0, 0, 30000, 1); G.advance(s, 30000, online);
  assert.equal(s.players[2].hp, 300);
  online.delete(tok(3));
  let now = cont(s, online);
  G.ready(s, tok(1), 1, now, online); G.ready(s, tok(2), 1, now, online); G.advance(s, now, online);
  G.advance(s, now + G.T.countdownMs, online);
  G.done(s, tok(1), 1, 0, now + 5000, 1); G.done(s, tok(2), 1, 0, now + 5000, 1); G.advance(s, now + 5000, online);
  assert.equal(s.players[2].hp, 180);
});

test("Team: ab 4, jedes Team braucht jemanden, nur das beste Ergebnis zählt", () => {
  const a = lobby(3);
  set(a.s, { mode: "team" });
  assert.equal(G.start(a.s, tok(1), songs(12), 0, a.online).error, "min4");
  const { s, online } = lobby(4);
  set(s, { mode: "team", hp: 100 });
  assert.deepEqual(s.players.map(p => p.team), [0, 1, 0, 1]);
  const [p1, p2, p3, p4] = s.players;
  assert.equal(G.setTeam(s, tok(2), p1.id, 1).error, "no");
  assert.equal(G.setTeam(s, tok(2), p2.id, 0).error, "no");    // auch sich selbst nicht
  assert.deepEqual(G.setTeam(s, tok(1), p2.id, 0), {});
  assert.deepEqual(G.setTeam(s, tok(1), p4.id, 0), {});       // der Host darf andere verschieben
  assert.equal(G.start(s, tok(1), songs(12), 0, online).error, "teams");
  assert.deepEqual(G.shuffle(s, tok(1), () => 0.3), {});
  assert.deepEqual([...s.players.map(p => p.team)].sort(), [0, 0, 1, 1]);
  p1.team = p3.team = 0; p2.team = p4.team = 1;
  assert.deepEqual(G.start(s, tok(1), songs(12), 0, online), {});
  song(s, online, [[0, 1], [2, 2], [-1, 3], [4, 3]], 0);      // Blau 120, Grün 70
  assert.deepEqual(s.teamHp, [100, 50]);
  assert.deepEqual(s.teamRound, { best: [120, 70], loser: 1, dmg: 50 });
  let now = cont(s, online);
  song(s, online, [[-1, 3], [0, 1], [0, 2], [-1, 3]], now);   // Blau 110, Grün 120
  assert.deepEqual(s.teamHp, [90, 50]);
  now = cont(s, online);
  song(s, online, [[0, 1], [-1, 3], [-1, 3], [-1, 3]], now);
  assert.deepEqual(s.teamHp, [90, 0]);
  cont(s, online);
  assert.equal(s.phase, "end");
});

test("Team: ein Team ist gegangen, dann ist Schluss", () => {
  const { s, online } = game(4, { mode: "team" });
  toGuess(s, online, 0);
  G.leave(s, tok(2), online); online.delete(tok(2));
  G.leave(s, tok(4), online); online.delete(tok(4));
  G.advance(s, 5000, online); G.advance(s, s.deadline, online);
  assert.equal(s.phase, "reveal");
  cont(s, online);
  assert.equal(s.phase, "end");
});

test("Ausscheiden: ab 3, der Schlechteste fliegt, bei Gleichstand niemand", () => {
  const a = lobby(2);
  set(a.s, { mode: "ko" });
  assert.equal(G.start(a.s, tok(1), songs(12), 0, a.online).error, "min3");
  const { s, online } = game(3, { mode: "ko" });
  song(s, online, [[0, 1], [-1, 3], [-1, 3]], 0);
  assert.deepEqual(s.players.map(p => p.out), [false, false, false]);
  let now = cont(s, online);
  song(s, online, [[0, 1], [2, 2], [-1, 3]], now);
  assert.deepEqual(s.players.map(p => p.out), [false, false, true]);
  now = cont(s, online);
  // Ausgeschiedene raten nicht mehr und halten niemanden auf
  toGuess(s, online, now);
  assert.equal(G.done(s, tok(3), s.idx, 0, now, 1).error, "no");
  assert.equal(G.view(s, tok(3), now, online).players[0].marks, "");
  G.done(s, tok(1), s.idx, 4, now + 5000, 1); G.done(s, tok(2), s.idx, 0, now + 5000, 1);
  G.advance(s, now + 5000, online);
  assert.equal(s.phase, "reveal");
  assert.equal(s.players[0].out, true);
  cont(s, online);
  assert.equal(s.phase, "end");
});

test("Songmarathon: Leben wie im Einzelspiel, höchstens 5", () => {
  const { s, online } = game(3, { mode: "marathon" }, 30);
  assert.equal(s.total, 30);
  let now = 0;
  for (let i = 0; i < 3; i++) { song(s, online, [[0, 1], [1, 2], [4, 1]], now); now = cont(s, online); }
  assert.deepEqual(s.players.map(p => p.lives), [5, 3, 0]);
  assert.deepEqual(s.players.map(p => p.out), [false, false, true]);
  assert.equal(s.round[0].d, 0);                              // schon voll
  for (let i = 0; i < 3; i++) { song(s, online, [[3, 2], [-1, 3], null], now); now = cont(s, online); }
  assert.equal(s.phase, "end");
  assert.deepEqual(s.players.map(p => p.lives), [5, 0, 0]);
});

test("Songs werden nachgeliefert, der Host sieht, wie viele fehlen", () => {
  const { s, online } = game(2, { mode: "marathon" }, 2, true);
  assert.equal(s.total, 0);
  const v = G.view(s, tok(1), 0, online);
  assert.equal(v.need, 6);                                    // 1 + 5 im Voraus + 2 Reserve - 2 vorhandene
  assert.deepEqual(v.used, ["s0", "s1"]);
  assert.equal(G.view(s, tok(2), 0, online).need, undefined);
  assert.equal(G.moreSongs(s, tok(2), songs(5), false, 0).error, "no");
  G.moreSongs(s, tok(1), songs(8), false, 0);                 // s0 und s1 sind schon da
  assert.equal(s.songs.length, 8);
  assert.equal(G.view(s, tok(1), 0, online).need, 0);
});

test("Nachschub fehlt: es wird gewartet, ohne Nachschub endet die Partie", () => {
  const { s, online } = game(2, { mode: "marathon" }, 1, true);
  song(s, online, [[0, 1], [0, 1]], 0);
  let now = cont(s, online);
  assert.equal(s.phase, "loading");
  assert.equal(s.deadline, now + G.T.songMs);
  G.advance(s, now + 1000, online);
  assert.equal(s.phase, "loading");
  G.moreSongs(s, tok(1), songs(2), false, now + 2000);
  assert.equal(s.deadline, now + 2000 + G.T.loadMs);
  song(s, online, [[0, 1], [0, 1]], now + 3000);
  now = cont(s, online);
  G.moreSongs(s, tok(1), [], true, now);
  assert.equal(s.total, 2);
  G.advance(s, now, online);
  assert.equal(s.phase, "end");
});

test("Lange Partie: nur die Songs rund um den aktuellen werden verschickt", () => {
  const { s, online } = game(2, { mode: "marathon" }, 30);
  song(s, online, [[0, 1], [0, 1]], 0); cont(s, online);
  const v = G.view(s, tok(2), 0, online);
  assert.equal(v.songs.length, 30);
  assert.deepEqual(v.songs.flatMap((x, i) => x ? [i] : []), [0, 1, 2, 3]);
});

test("Ältere gespeicherte Lobby ohne neue Einstellungen spielt als Classic weiter", () => {
  const { s, online } = lobby(2);
  s.settings = { genre: "hiphop", level: "mittel", label: "Hip-Hop", pl: false };
  for (const p of s.players) { delete p.team; delete p.lives; delete p.tries; delete p.heard; delete p.out; }
  delete s.teamHp;
  assert.deepEqual(G.start(s, tok(1), songs(12), 0, online), {});
  song(s, online, [[0], [2]], 0);
  assert.deepEqual(s.round.map(r => r.pts), [100, 60]);
  assert.equal(G.view(s, tok(1), 0, online).settings.mode, "classic");
});

test("Nach Neuladen mitten im Song kennt der Server Versuche und Hörzeit", () => {
  const { s, online } = lobby(2);
  G.start(s, tok(1), songs(12), 0, online);
  toGuess(s, online, 0);
  G.step(s, tok(2), 0, "x", 2);
  assert.deepEqual(G.view(s, tok(2), 0, online).mine, { wrong: 1, heard: 2 });
  assert.deepEqual(G.view(s, tok(1), 0, online).mine, { wrong: 0, heard: 0 });
});

test("Kurz getrennt (neu laden): die Runde wartet bis zu 10 Sekunden", () => {
  const { s, online } = lobby(2);
  G.start(s, tok(1), songs(12), 0, online);
  toGuess(s, online, 0);
  G.done(s, tok(1), 0, -1, 10);
  const weg = new Set([tok(1)]);
  G.advance(s, 5000, weg);
  assert.equal(s.phase, "guess");
  assert.equal(G.nextAlarm(s), 15000);
  G.advance(s, 9000, online);                 // wieder da
  assert.equal(s.phase, "guess");
  G.advance(s, 12000, weg);
  G.advance(s, 22000, weg);                   // bleibt weg
  assert.equal(s.phase, "reveal");
});

test("Wer den Endbildschirm verlässt, bleibt in der Rangliste", () => {
  const { s, online } = lobby(2);
  s.phase = "end";
  G.leave(s, tok(1), online);
  assert.equal(G.view(s, tok(2), 0, new Set([tok(2)])).players.length, 2);
  G.leave(s, tok(2), new Set([tok(2)]));
  assert.ok(G.abandoned(s, new Set()));
});

test("Name ändern im Warteraum, doppelte bekommen eine Zahl; erster Erkenner wird gemeldet", () => {
  const { s, online } = lobby(2);
  assert.deepEqual(G.rename(s, tok(2), s.players[0].name), {});
  assert.equal(s.players[1].name, s.players[0].name + "2");
  G.start(s, tok(1), songs(12), 0, online);
  assert.equal(G.rename(s, tok(2), "Neu").error, "no");
  toGuess(s, online, 0);
  G.done(s, tok(2), 0, 1, 100, 1);
  assert.equal(G.view(s, tok(1), 100, online).first, s.players[1].id);
});
