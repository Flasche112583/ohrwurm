// Spiellogik der Lobby. Reine Funktionen ohne Cloudflare: Sie bekommen den Zustand `s`, die Zeit `now`
// und die Menge `online` (Schlüssel aller Spieler mit offener Verbindung) und ändern den Zustand.
// So lässt sich alles ohne Browser und Server testen (worker/test/game.test.mjs).

export const POINTS = [100, 80, 60, 40, 20];   // wie im Einzelspiel: erkannt bei Stufe 1 bis 5
export const MAX_PLAYERS = 8;
export const N_SONGS = 10;
export const T = {
  loadMs: 25000,        // so lange warten wir, bis alle den Song geladen haben
  countdownMs: 3500,    // 3, 2, 1
  guessMs: 60000,       // Zeit pro Song
  afterFirstMs: 20000,  // sobald einer den Song erkannt hat, haben die anderen höchstens noch so lange
  revealMs: 10000,      // Auflösung, danach geht es von selbst weiter
  idleMs: 3600000,      // wartende Lobby: ab und zu nachsehen
  emptyMs: 120000,      // niemand verbunden: nach 2 Minuten löschen (so lange darf man neu laden oder kurz die App wechseln)
};
const LEVELS = ["leicht", "mittel", "schwer", "profi", "unmoeglich"];

export function newLobby(code, now) {
  return {
    code, created: now, phase: "lobby", hostToken: null, players: [], nextId: 1,
    settings: { genre: "hiphop", level: "mittel", label: "Hip-Hop", pl: false },
    songs: [], spare: 0, total: 0, idx: 0, deadline: now + T.idleMs, emptyAt: now + T.emptyMs, firstDone: false, round: [], seq: 0,
  };
}

const find = (s, token) => s.players.find(p => p.token === token);
const isHost = (s, token) => s.hostToken === token;
const err = error => ({ error });

// Playlists liegen nur im Browser des Hosts: Mit einem neuen Host gilt eine gewählte Playlist nicht mehr
function makeHost(s, token) {
  s.hostToken = token;
  if (s.settings.pl) s.settings = { genre: "alle", label: "Alle", level: s.settings.level, pl: false };
}

// Wenn der Host weg ist, wird der am längsten anwesende Spieler Host
export function fixHost(s, online) {
  if (s.hostToken && online.has(s.hostToken)) return;
  const next = s.players.find(p => online.has(p.token) && !p.left);
  if (next) makeHost(s, next.token);
}

export function join(s, { token, name }, online) {
  if (typeof token !== "string" || token.length < 8 || token.length > 64) return err("bad");
  let p = find(s, token);
  if (p) { p.left = false; fixHost(s, online); return {}; }
  if (s.phase !== "lobby" && s.phase !== "end") return err("running");
  if (s.players.filter(x => !x.left).length >= MAX_PLAYERS) return err("full");
  let base = String(name || "").replace(/\s+/g, " ").trim().slice(0, 12) || "Spieler", n = base, i = 2;
  while (s.players.some(x => x.name.toLowerCase() === n.toLowerCase())) n = base.slice(0, 11) + i++;
  p = { token, id: "p" + s.nextId++, name: n, score: 0, hits: 0, readyIdx: -1, res: [], marks: [], left: false };
  s.players.push(p);
  if (!s.hostToken) s.hostToken = token;
  fixHost(s, online);
  return {};
}

export function setSettings(s, token, v) {
  if (!isHost(s, token) || s.phase !== "lobby") return err("no");
  const genre = String(v?.genre || "").slice(0, 60), label = String(v?.label || "").slice(0, 40);
  if (!genre || !label) return err("bad");
  s.settings = { genre, label, level: LEVELS.includes(v.level) ? v.level : s.settings.level, pl: !!v.pl };
  return {};
}

// Der Host gibt sein Amt im Warteraum an einen anderen Spieler ab
export function passHost(s, token, id, online) {
  if (!isHost(s, token) || s.phase !== "lobby") return err("no");
  const p = s.players.find(p => p.id === id);
  if (!p || p.token === token || p.left || !online.has(p.token)) return err("bad");
  makeHost(s, p.token);
  return {};
}

function cleanSong(x) {
  if (!x || typeof x !== "object") return null;
  const id = String(x.id ?? "").slice(0, 60), title = String(x.title ?? "").slice(0, 200), artist = String(x.artist ?? "").slice(0, 200);
  const preview = String(x.preview ?? ""), link = String(x.link ?? "");
  if (!id || !title || !artist || !/^https:\/\//.test(preview) || preview.length > 500) return null;
  return { id, title, artist, preview, link: /^https:\/\//.test(link) ? link.slice(0, 500) : "" };
}

export function start(s, token, songs, now, online) {
  if (!isHost(s, token) || s.phase !== "lobby") return err("no");
  if (online.size < 2) return err("alone");
  const list = (Array.isArray(songs) ? songs : []).slice(0, N_SONGS + 4).map(cleanSong).filter(Boolean);
  if (list.length < 3) return err("bad");
  s.songs = list; s.total = Math.min(N_SONGS, list.length); s.spare = s.total; s.idx = 0;
  for (const p of s.players) { p.score = 0; p.hits = 0; p.readyIdx = -1; p.res = []; p.marks = []; }
  s.players = s.players.filter(p => !p.left && online.has(p.token));   // wer nicht da ist, spielt nicht mit
  s.round = []; s.firstDone = false;
  s.phase = "loading"; s.deadline = now + T.loadMs;
  return {};
}

export function ready(s, token, idx, now, online) {
  const p = find(s, token);
  if (!p || !Number.isInteger(idx) || idx < 0 || idx >= s.total) return err("bad");
  p.readyIdx = Math.max(p.readyIdx, idx);   // wer einen Song verpasst hat, kann beim nächsten wieder einsteigen
  return {};
}

// Hörprobe lädt bei jemandem nicht: Song für alle durch einen Ersatz tauschen (oder weglassen)
export function cantLoad(s, token, idx, now) {
  const p = find(s, token);
  if (!p || !Number.isInteger(idx) || idx < 0 || idx >= s.total) return err("bad");
  if (s.phase !== "loading" && s.phase !== "countdown" && s.phase !== "guess" && s.phase !== "reveal") return err("no");
  if (idx <= s.idx && s.phase !== "loading") {   // läuft schon: nur dieser Spieler fällt für den Song aus
    if (idx === s.idx && p.res[idx] === undefined) p.res[idx] = -2;
    return {};
  }
  if (idx < s.idx) return {};
  if (s.spare < s.songs.length) s.songs[idx] = s.songs[s.spare++];
  else { s.songs.splice(idx, 1); s.total--; s.spare = Math.min(s.spare, s.songs.length); }
  for (const q of s.players) q.readyIdx = Math.min(q.readyIdx, idx - 1);
  if (s.total <= 0) { backToLobby(s); }
  return {};
}

// Zwischenstand für die anderen: ein Zeichen pro Versuch, s = übersprungen, x = falsch, o = erkannt.
// Titel werden nie mitgeschickt, sonst wüssten die Ratenden die Antwort.
export function step(s, token, idx, marks) {
  const p = find(s, token);
  if (!p || s.phase !== "guess" || idx !== s.idx || p.res[idx] !== undefined) return err("no");
  if (typeof marks !== "string" || !/^[sx]{1,5}$/.test(marks)) return err("bad");
  p.marks ||= [];
  if (marks.length > (p.marks[idx]?.length || 0)) p.marks[idx] = marks;
  return {};
}

export function done(s, token, idx, stage, now) {
  const p = find(s, token);
  if (!p || s.phase !== "guess" || idx !== s.idx || p.res[idx] !== undefined) return err("no");
  if (!Number.isInteger(stage) || stage < -1 || stage > 4) return err("bad");
  p.res[idx] = stage;
  // Der Zwischenstand passt am Ende immer zum Ergebnis
  p.marks ||= [];
  const seen = p.marks[idx] || "";
  p.marks[idx] = stage >= 0 ? seen.slice(0, stage).padEnd(stage, "s") + "o" : seen.padEnd(5, "s");
  // Nur wer den Song erkannt hat, macht den anderen Zeitdruck. Aufgeben (-1) lässt die Uhr laufen.
  if (stage >= 0 && !s.firstDone) { s.firstDone = true; s.deadline = Math.min(s.deadline, now + T.afterFirstMs); }
  return {};
}

export function next(s, token, now) {
  if (!isHost(s, token) || s.phase !== "reveal") return err("no");
  s.deadline = now;
  return {};
}

function backToLobby(s) {
  s.phase = "lobby"; s.songs = []; s.total = 0; s.idx = 0; s.round = [];
  for (const p of s.players) { p.score = 0; p.hits = 0; p.readyIdx = -1; p.res = []; p.marks = []; }
}
// Der Host bricht die laufende Partie ab: alle zurück in den Warteraum
export function abort(s, token, now, online) {
  if (!isHost(s, token) || s.phase === "lobby" || s.phase === "end") return err("no");
  s.players = s.players.filter(p => !p.left && online.has(p.token));
  backToLobby(s); s.deadline = now + T.idleMs;
  return {};
}

export function again(s, token, now, online) {
  if (!isHost(s, token) || s.phase !== "end") return err("no");
  s.players = s.players.filter(p => !p.left && online.has(p.token));
  backToLobby(s); s.deadline = now + T.idleMs;
  return {};
}

// Host entfernt jemanden aus dem Warteraum. Mit dem Code darf man wiederkommen.
export function kick(s, token, id) {
  const p = s.players.find(x => x.id === id);
  if (!isHost(s, token) || s.phase !== "lobby") return err("no");
  if (!p || p.token === token) return err("bad");
  s.players = s.players.filter(x => x !== p);
  return { kicked: p.token };
}

export function leave(s, token, online) {
  const p = find(s, token);
  if (!p) return {};
  if (s.phase === "lobby" || s.phase === "end") s.players = s.players.filter(x => x !== p);
  else p.left = true;
  fixHost(s, new Set([...online].filter(t => t !== token)));
  return {};
}

const onlinePlayers = (s, online) => s.players.filter(p => online.has(p.token) && !p.left);

function toCountdown(s, now) {
  // Wer bis jetzt nicht geladen hat, fällt für diesen Song aus (0 Punkte)
  for (const p of s.players) if (p.readyIdx < s.idx && p.res[s.idx] === undefined) p.res[s.idx] = -2;
  s.phase = "countdown"; s.deadline = now + T.countdownMs;
}
function toReveal(s, now) {
  s.round = s.players.map(p => {
    const r = p.res[s.idx] ?? -1, pts = r >= 0 ? POINTS[r] : 0;
    p.score += pts; if (r >= 0) p.hits++;
    return { id: p.id, stage: r, pts };
  });
  s.phase = "reveal"; s.deadline = now + T.revealMs;
}
function toNextSong(s, now) {
  if (s.idx + 1 >= s.total) { s.phase = "end"; s.deadline = now + T.idleMs; return; }
  s.idx++; s.firstDone = false; s.phase = "loading"; s.deadline = now + T.loadMs;
}

// Prüft nach jeder Änderung und bei jedem Alarm, ob es in die nächste Phase weitergeht
export function advance(s, now, online) {
  fixHost(s, online);
  s.emptyAt = online.size ? 0 : s.emptyAt || now + T.emptyMs;
  for (let guard = 0; guard < 6; guard++) {
    const act = onlinePlayers(s, online);
    if (s.phase === "loading") {
      if (now >= s.deadline || (act.length && act.every(p => p.readyIdx >= s.idx))) { toCountdown(s, now); continue; }
    } else if (s.phase === "countdown") {
      if (now >= s.deadline) { s.phase = "guess"; s.deadline = now + T.guessMs; s.firstDone = false; continue; }
    } else if (s.phase === "guess") {
      const missing = act.filter(p => p.res[s.idx] === undefined);
      if (now >= s.deadline || (act.length && !missing.length)) { toReveal(s, now); continue; }
    } else if (s.phase === "reveal") {
      if (now >= s.deadline) { toNextSong(s, now); continue; }
    }
    break;
  }
  s.seq++;
}

// Wann soll der Server das nächste Mal von selbst aufwachen?
export const nextAlarm = s => s.emptyAt ? Math.min(s.deadline, s.emptyAt) : s.deadline;

// Haben alle auf "Verlassen" getippt? Dann gibt es die Lobby sofort nicht mehr
export const abandoned = (s, online) => online.size === 0 && s.players.every(p => p.left);
// Sonst (Verbindung weg) erst nach der Wartezeit
export const shouldDestroy = (s, now, online) => online.size === 0 && !!s.emptyAt && now >= s.emptyAt;

// Was ein Spieler sieht. Fremde Antworten bleiben bis zur Auflösung geheim.
export function view(s, token, now, online) {
  const me = find(s, token);
  const inGame = s.phase !== "lobby";
  // Wer selbst noch rät, sieht von den anderen nichts
  const watching = !!me && s.phase === "guess" && me.res[s.idx] !== undefined;
  return {
    type: "state", seq: s.seq, code: s.code, phase: s.phase, me: me?.id || null,
    host: s.players.find(p => p.token === s.hostToken)?.id || null,
    settings: s.settings, idx: s.idx, total: s.total, msLeft: Math.max(0, s.deadline - now),
    players: s.players.filter(p => !p.left || inGame).map(p => ({
      id: p.id, name: p.name, score: p.score, hits: p.hits, online: online.has(p.token) && !p.left, left: p.left,
      done: p.res[s.idx] !== undefined && s.phase === "guess", ready: p.readyIdx >= s.idx,
      ...(watching ? { marks: p.marks?.[s.idx] || "" } : {}),
    })),
    round: s.phase === "reveal" ? s.round : [],
    songs: inGame ? s.songs : [],
    myRes: me && s.phase === "guess" ? me.res[s.idx] ?? null : null,
  };
}
