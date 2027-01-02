// Spiellogik der Lobby. Reine Funktionen ohne Cloudflare: Sie bekommen den Zustand `s`, die Zeit `now`
// und die Menge `online` (Schlüssel aller Spieler mit offener Verbindung) und ändern den Zustand.
// So lässt sich alles ohne Browser und Server testen (worker/test/game.test.mjs).

export const POINTS = [100, 80, 60, 40, 20];   // wie im Einzelspiel: erkannt bei Hörstufe 1 bis 5
export const BONUS = [20, 10, 0];              // richtig beim 1., 2., 3. Rateversuch
export const MAX_PLAYERS = 8;
export const MIN_PLAYERS = { classic: 2, hp: 2, team: 4, ko: 3, marathon: 2 };
export const ELIM_SONGS = 20;                  // Lebenspunkte, Team, Ausscheiden: spätestens dann ist Schluss
export const MAX_LIVES = 5, START_LIVES = 3;   // Songmarathon
const MAX_QUEUE = 600;                         // so viele Songs merkt sich eine Partie höchstens
const AHEAD = 5, SPARE = 2;                    // so viele Songs soll der Host im Voraus liefern
export const T = {
  loadMs: 25000,        // so lange warten wir, bis alle den Song geladen haben
  songMs: 60000,        // so lange warten wir, bis der Host den nächsten Song liefert
  countdownMs: 3500,    // 3, 2, 1
  graceMs: 10000,       // so lange wird beim Raten auf jemanden gewartet, der kurz weg ist (neu laden)
  guessMs: 60000,       // Zeit pro Song (Standard)
  afterFirstMs: 20000,  // Restzeit, sobald einer den Song erkannt hat (Standard)
  revealMs: 10000,      // Auflösung, danach geht es von selbst weiter
  idleMs: 3600000,      // wartende Lobby: ab und zu nachsehen
  emptyMs: 120000,      // niemand verbunden: nach 2 Minuten löschen (so lange darf man neu laden oder kurz die App wechseln)
};
const LEVELS = ["leicht", "mittel", "schwer", "profi", "unmoeglich"];
// max = höchste Hörstufe (2 = 1 s, 3 = 4 s, 4 = 12 s), rest 0 = keine Restzeit
export const DEFAULTS = {
  genre: "hiphop", level: "mittel", label: "Hip-Hop", pl: false,
  mode: "classic", count: 10, time: T.guessMs / 1000, rest: T.afterFirstMs / 1000, max: 4, hp: 300, mult: true,
};
// Ältere gespeicherte Lobbys kennen nicht alle Einstellungen
const cfg = s => ({ ...DEFAULTS, ...s.settings });

export function newLobby(code, now) {
  return {
    code, created: now, phase: "lobby", hostToken: null, players: [], nextId: 1,
    settings: { ...DEFAULTS },
    songs: [], noMore: true, total: 0, idx: 0, deadline: now + T.idleMs, emptyAt: now + T.emptyMs, firstDone: false, round: [], seq: 0,
    teamHp: [DEFAULTS.hp, DEFAULTS.hp], teamRound: null,
  };
}

const find = (s, token) => s.players.find(p => p.token === token);
const isHost = (s, token) => s.hostToken === token;
const err = error => ({ error });

// Playlists liegen nur im Browser des Hosts: Mit einem neuen Host gilt eine gewählte Playlist nicht mehr.
// Läuft gerade eine Partie, bleibt die Auswahl bis zu deren Ende stehen.
function makeHost(s, token) {
  s.hostToken = token;
  if (!s.settings.pl) return;
  if (s.phase === "lobby" || s.phase === "end") dropPlaylist(s);
  else s.plLost = true;
}
function dropPlaylist(s) { s.settings = { ...s.settings, genre: "alle", label: "Alle", pl: false }; s.plLost = false; }

// Wenn der Host weg ist, wird der am längsten anwesende Spieler Host
export function fixHost(s, online) {
  if (s.hostToken && online.has(s.hostToken)) return;
  const next = s.players.find(p => online.has(p.token) && !p.left);
  if (next) makeHost(s, next.token);
}

// Jeder Name nur einmal: sonst eine Zahl anhängen
function freeName(s, name, me) {
  const base = String(name || "").replace(/\s+/g, " ").trim().slice(0, 12) || "Spieler";
  let n = base, i = 2;
  while (s.players.some(x => x !== me && x.name.toLowerCase() === n.toLowerCase())) n = base.slice(0, 11) + i++;
  return n;
}
// Den eigenen Namen ändern geht zwischen den Partien
export function rename(s, token, name) {
  const p = find(s, token);
  if (!p || (s.phase !== "lobby" && s.phase !== "end")) return err("no");
  p.name = freeName(s, name, p);
  return {};
}

// Neue Spieler kommen ins kleinere Team
const smallerTeam = s => s.players.filter(p => p.team === 1).length < s.players.filter(p => p.team === 0).length ? 1 : 0;

const fresh = () => ({ score: 0, hits: 0, readyIdx: -1, res: [], tries: [], marks: [], heard: [], lives: START_LIVES, hp: 0, out: false, outAt: null });

export function join(s, { token, name }, online) {
  if (typeof token !== "string" || token.length < 8 || token.length > 64) return err("bad");
  let p = find(s, token);
  if (p) { p.left = false; p.gone = false; p.goneAt = 0; fixHost(s, online); return {}; }
  if (s.phase !== "lobby" && s.phase !== "end") return err("running");
  if (s.players.filter(x => !x.left && !x.gone).length >= MAX_PLAYERS) return err("full");
  p = { token, id: "p" + s.nextId++, name: freeName(s, name), team: smallerTeam(s), left: false, ...fresh() };
  s.players.push(p);
  if (!s.hostToken) s.hostToken = token;
  fixHost(s, online);
  return {};
}

export function setSettings(s, token, v) {
  if (!isHost(s, token) || s.phase !== "lobby") return err("no");
  const genre = String(v?.genre || "").slice(0, 60), label = String(v?.label || "").slice(0, 40);
  if (!genre || !label) return err("bad");
  const old = cfg(s), pick = (x, allowed, def) => allowed.includes(x) ? x : def;
  s.settings = {
    genre, label, pl: !!v.pl,
    level: pick(v.level, LEVELS, old.level),
    mode: pick(v.mode, Object.keys(MIN_PLAYERS), old.mode),
    count: pick(v.count, [5, 10, 20], old.count),
    time: pick(v.time, [30, 60, 90], old.time),
    rest: pick(v.rest, [0, 10, 20], old.rest),
    max: pick(v.max, [2, 3, 4], old.max),
    hp: Number.isInteger(v.hp) && v.hp >= 100 && v.hp <= 1000 && v.hp % 50 === 0 ? v.hp : old.hp,
    mult: typeof v.mult === "boolean" ? v.mult : old.mult,
  };
  s.plLost = false;
  return {};
}

// Teams verteilt nur der Host
export function setTeam(s, token, id, team) {
  if (s.phase !== "lobby") return err("no");
  const p = s.players.find(p => p.id === id);
  if (!p || (team !== 0 && team !== 1)) return err("bad");
  if (!isHost(s, token)) return err("no");
  p.team = team;
  return {};
}

// "Mischen": zufällig in zwei gleich große Teams (bei ungerader Zahl eins mehr)
export function shuffle(s, token, random = Math.random) {
  if (!isHost(s, token) || s.phase !== "lobby") return err("no");
  const list = [...s.players];
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  list.forEach((p, i) => { p.team = i % 2; });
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
// Neue Songs hinten anstellen, keiner kommt zweimal vor
function enqueue(s, songs, most) {
  const ids = new Set(s.songs.map(x => x.id));
  for (const raw of (Array.isArray(songs) ? songs : []).slice(0, most)) {
    const x = cleanSong(raw);
    if (x && !ids.has(x.id) && s.songs.length < MAX_QUEUE) { ids.add(x.id); s.songs.push(x); }
  }
}

// Wie viele Songs die Partie höchstens hat
const limit = c => c.mode === "classic" ? c.count : c.mode === "marathon" ? Infinity : ELIM_SONGS;
// Für die Anzeige "Song 3 von 10". 0 = offen (Songmarathon)
function songTotal(s) {
  const n = limit(cfg(s));
  if (s.noMore) return Math.min(n, s.songs.length);
  return n === Infinity ? 0 : n;
}
// So viele Songs fehlen noch, der Host liefert sie nach
export function need(s) {
  if (s.noMore || s.phase === "lobby" || s.phase === "end") return 0;
  return Math.max(0, Math.min(limit(cfg(s)), s.idx + 1 + AHEAD) + SPARE - s.songs.length);
}

// mehr = der Host liefert später noch Songs nach (ältere Seiten schicken alles auf einmal)
export function start(s, token, songs, now, online, more = false) {
  if (!isHost(s, token) || s.phase !== "lobby") return err("no");
  if (online.size < 2) return err("alone");
  const c = cfg(s), present = s.players.filter(p => !p.left && online.has(p.token));
  if (present.length < MIN_PLAYERS[c.mode]) return err("min" + MIN_PLAYERS[c.mode]);
  if (c.mode === "team" && ![0, 1].every(t => present.some(p => p.team === t))) return err("teams");
  const queue = { songs: [] };
  enqueue(queue, songs, 40);
  if (queue.songs.length < (more ? 1 : 3)) return err("bad");
  s.songs = queue.songs; s.noMore = !more; s.idx = 0; s.total = songTotal(s);
  s.players = present;   // wer nicht da ist, spielt nicht mit
  for (const p of s.players) Object.assign(p, fresh(), { hp: c.hp });
  s.teamHp = [c.hp, c.hp]; s.teamRound = null;
  s.round = []; s.firstDone = false;
  s.phase = "loading"; s.deadline = now + T.loadMs;
  return {};
}

// Nachschub vom Host. ende = es gibt keine weiteren Songs
export function moreSongs(s, token, songs, end, now) {
  if (!isHost(s, token) || s.phase === "lobby" || s.phase === "end") return err("no");
  const had = !!s.songs[s.idx];
  enqueue(s, songs, 30);
  if (end) s.noMore = true;
  s.total = songTotal(s);
  if (s.phase === "loading" && !had && s.songs[s.idx]) s.deadline = now + T.loadMs;   // ab jetzt wird geladen
  return {};
}

const has = (s, idx) => Number.isInteger(idx) && idx >= 0 && idx < s.songs.length && (!s.total || idx < s.total);

export function ready(s, token, idx, now, online) {
  const p = find(s, token);
  if (!p || !has(s, idx)) return err("bad");
  p.readyIdx = Math.max(p.readyIdx, idx);   // wer einen Song verpasst hat, kann beim nächsten wieder einsteigen
  return {};
}

// Hörprobe lädt bei jemandem nicht: Song für alle durch einen Ersatz tauschen (oder weglassen)
export function cantLoad(s, token, idx, now) {
  const p = find(s, token);
  if (!p || !has(s, idx)) return err("bad");
  if (s.phase !== "loading" && s.phase !== "countdown" && s.phase !== "guess" && s.phase !== "reveal") return err("no");
  if (idx <= s.idx && s.phase !== "loading") {   // läuft schon: nur dieser Spieler fällt für den Song aus
    if (idx === s.idx && p.res[idx] === undefined && !p.out) p.res[idx] = -2;
    return {};
  }
  if (idx < s.idx) return {};
  const end = s.total || Infinity;
  if (s.songs.length > end) s.songs[idx] = s.songs.splice(end, 1)[0];   // es gibt Reserve
  else {
    s.songs.splice(idx, 1);
    if (s.noMore) s.total = Math.min(s.total || s.songs.length, s.songs.length);
  }
  for (const q of s.players) q.readyIdx = Math.min(q.readyIdx, idx - 1);
  if (s.noMore && !s.songs.length) backToLobby(s);
  return {};
}

// Zwischenstand für die anderen: ein Zeichen pro falschem Rateversuch und wie weit jemand schon gehört hat.
// Titel werden nie mitgeschickt, sonst wüssten die Ratenden die Antwort.
export function step(s, token, idx, marks, heard) {
  const p = find(s, token);
  if (!p || p.out || s.phase !== "guess" || idx !== s.idx || p.res[idx] !== undefined) return err("no");
  if (typeof marks !== "string" || !/^[sx]{0,5}$/.test(marks)) return err("bad");
  p.marks ||= []; p.heard ||= [];
  if (marks.length >= (p.marks[idx]?.length || 0)) p.marks[idx] = marks;
  if (Number.isInteger(heard) && heard >= 0 && heard <= 4) p.heard[idx] = Math.max(heard, p.heard[idx] || 0);
  return {};
}

// stage = Hörstufe beim Erkennen (-1 = nicht erkannt), tries = gebrauchte Rateversuche
export function done(s, token, idx, stage, now, tries) {
  const p = find(s, token);
  if (!p || p.out || s.phase !== "guess" || idx !== s.idx || p.res[idx] !== undefined) return err("no");
  const c = cfg(s);
  if (!Number.isInteger(stage) || stage < -1 || stage > c.max) return err("bad");
  const n = Number.isInteger(tries) && tries >= 0 && tries <= 3 ? tries : 0;
  p.res[idx] = stage;
  p.tries ||= []; p.tries[idx] = n;
  // Der Zwischenstand passt am Ende immer zum Ergebnis
  p.marks ||= []; p.heard ||= [];
  const seen = p.marks[idx] || "";
  if (stage >= 0) {
    p.marks[idx] = seen.slice(0, Math.max(0, n - 1)).padEnd(n - 1, "x") + "o";
    p.heard[idx] = stage;
  } else p.marks[idx] = seen;
  // Nur wer den Song erkannt hat, macht den anderen Zeitdruck. Aufgeben (-1) lässt die Uhr laufen.
  if (stage >= 0 && !s.firstDone) { s.firstDone = true; s.firstBy = p.id; if (c.rest) s.deadline = Math.min(s.deadline, now + c.rest * 1000); }
  return {};
}

export function next(s, token, now) {
  if (!isHost(s, token) || s.phase !== "reveal") return err("no");
  s.deadline = now;
  return {};
}

function backToLobby(s) {
  s.phase = "lobby"; s.songs = []; s.total = 0; s.idx = 0; s.round = []; s.teamRound = null; s.noMore = true;
  for (const p of s.players) Object.assign(p, fresh());
  if (s.plLost) dropPlaylist(s);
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
  if (s.phase === "lobby") s.players = s.players.filter(x => x !== p);
  else if (s.phase === "end") p.gone = true;   // bleibt in der Rangliste, sonst gewinnt plötzlich jemand anderes
  else p.left = true;
  fixHost(s, new Set([...online].filter(t => t !== token)));
  return {};
}

// Wer in dieser Partie noch mitspielt (nicht ausgeschieden, nicht gegangen)
const alive = s => s.players.filter(p => !p.left && !p.out);

// Steht der Sieger schon fest?
function decided(s) {
  const mode = cfg(s).mode;
  if (mode === "classic") return false;
  if (mode === "team") return s.teamHp.some(h => h <= 0) || [0, 1].some(t => !s.players.some(p => p.team === t && !p.left));
  return alive(s).length <= 1;
}
// War das der letzte Song?
const isLast = s => decided(s) || s.idx + 1 >= limit(cfg(s)) || (s.noMore && s.idx + 1 >= s.songs.length);

function toCountdown(s, now) {
  // Wer bis jetzt nicht geladen hat, fällt für diesen Song aus (0 Punkte)
  for (const p of s.players) if (!p.out && p.readyIdx < s.idx && p.res[s.idx] === undefined) p.res[s.idx] = -2;
  s.phase = "countdown"; s.deadline = now + T.countdownMs;
}

const pointsFor = (stage, tries) => stage >= 0 ? POINTS[stage] + (BONUS[tries - 1] ?? 0) : 0;
// Songmarathon: +1 für 0,1 oder 0,3 s im ersten Versuch, -1 bei 12 s oder nicht erkannt
const lifeDelta = (stage, tries) => stage < 0 || stage === 4 ? -1 : stage <= 1 && tries === 1 ? 1 : 0;
// Ab Song 5 wird der Verlust mit 1,5 multipliziert, bei Song 6 mit 2, dann 2,5 ...
export const factor = (c, idx) => c.mult && idx >= 4 ? 1 + (idx - 3) * 0.5 : 1;

// Auswerten: Punkte, danach je nach Modus Leben oder Ausscheiden
function toReveal(s, now, online) {
  const c = cfg(s), i = s.idx;
  const players = c.mode === "classic" ? s.players : alive(s);
  const rows = players.map(p => {
    let r = p.res[i] ?? -1;
    // -2 = Hörprobe lud nicht, das kostet nichts. Wer gar nicht verbunden ist, zählt als nicht erkannt.
    if (r === -2 && !online.has(p.token)) r = -1;
    const tries = p.tries?.[i] || 0;
    return { p, r, tries, pts: pointsFor(r, tries) };
  });
  for (const x of rows) { x.p.score += x.pts; if (x.r >= 0) x.p.hits++; }
  const valid = rows.filter(x => x.r !== -2), out = x => { x.p.out = true; x.p.outAt = i; x.out = true; };
  s.teamRound = null;

  if (c.mode === "hp") {
    const best = Math.max(0, ...valid.map(x => x.pts));
    for (const x of valid) {
      x.dmg = Math.min(x.p.hp, Math.round((best - x.pts) * factor(c, i)));   // mehr als da ist, geht nicht weg
      x.p.hp -= x.dmg;
      if (!x.p.hp) out(x);
    }
  } else if (c.mode === "team") {
    const of = t => valid.filter(x => x.p.team === t);
    const best = [0, 1].map(t => Math.max(0, ...of(t).map(x => x.pts)));
    const loser = best[0] < best[1] ? 0 : 1;
    const dmg = of(loser).length ? Math.min(s.teamHp[loser], Math.round(Math.abs(best[0] - best[1]) * factor(c, i))) : 0;
    s.teamHp[loser] -= dmg;
    s.teamRound = { best, loser: dmg ? loser : null, dmg };
  } else if (c.mode === "ko" && valid.length > 1) {
    const low = Math.min(...valid.map(x => x.pts)), last = valid.filter(x => x.pts === low);
    if (last.length === 1) out(last[0]);
  } else if (c.mode === "marathon") {
    for (const x of valid) {
      const before = x.p.lives;
      x.p.lives = Math.max(0, Math.min(MAX_LIVES, before + lifeDelta(x.r, x.tries)));
      x.d = x.p.lives - before;
      if (!x.p.lives) out(x);
    }
  }

  s.round = rows.map(({ p, r, tries, pts, dmg, d, out }) => ({ id: p.id, stage: r, pts, tries, dmg, d, out }));
  s.phase = "reveal"; s.deadline = now + T.revealMs;
}

function finish(s, now) { s.phase = "end"; s.deadline = now + T.idleMs; }

function toNextSong(s, now) {
  if (isLast(s)) return finish(s, now);
  s.idx++; s.firstDone = false; s.phase = "loading"; s.deadline = now + (s.songs[s.idx] ? T.loadMs : T.songMs);
}

// Prüft nach jeder Änderung und bei jedem Alarm, ob es in die nächste Phase weitergeht
export function advance(s, now, online) {
  fixHost(s, online);
  s.emptyAt = online.size ? 0 : s.emptyAt || now + T.emptyMs;
  // Seit wann ist jemand weg? Beim Neuladen ist man kurz nicht verbunden.
  for (const p of s.players) p.goneAt = online.has(p.token) ? 0 : p.goneAt || now;
  s.graceAt = 0;
  for (let guard = 0; guard < 6; guard++) {
    const act = alive(s).filter(p => online.has(p.token));
    if (s.phase === "loading") {
      if (decided(s)) { finish(s, now); continue; }   // z. B. alle anderen sind gegangen
      if (!s.songs[s.idx]) {                          // der Host hat noch nicht nachgeliefert
        if (s.noMore || now >= s.deadline) { finish(s, now); continue; }
      } else if (now >= s.deadline || (act.length && act.every(p => p.readyIdx >= s.idx))) { toCountdown(s, now); continue; }
    } else if (s.phase === "countdown") {
      if (now >= s.deadline) { s.phase = "guess"; s.deadline = now + cfg(s).time * 1000; s.firstDone = false; continue; }
    } else if (s.phase === "guess") {
      const missing = act.filter(p => p.res[s.idx] === undefined);
      // Auf kurz Getrennte, die noch nicht abgegeben haben, wird einen Moment gewartet
      const back = alive(s).filter(p => !online.has(p.token) && p.res[s.idx] === undefined && now - p.goneAt < T.graceMs);
      if (now >= s.deadline || (act.length && !missing.length && !back.length)) { toReveal(s, now, online); continue; }
      if (back.length && !missing.length) s.graceAt = Math.max(...back.map(p => p.goneAt)) + T.graceMs;
    } else if (s.phase === "reveal") {
      if (now >= s.deadline) { toNextSong(s, now); continue; }
    }
    break;
  }
  s.seq++;
}

// Wann soll der Server das nächste Mal von selbst aufwachen?
export const nextAlarm = s => Math.min(s.deadline, s.emptyAt || Infinity, s.graceAt || Infinity);

// Haben alle auf "Verlassen" getippt? Dann gibt es die Lobby sofort nicht mehr
export const abandoned = (s, online) => online.size === 0 && s.players.every(p => p.left || p.gone);
// Sonst (Verbindung weg) erst nach der Wartezeit
export const shouldDestroy = (s, now, online) => online.size === 0 && !!s.emptyAt && now >= s.emptyAt;

// Was ein Spieler sieht. Fremde Antworten bleiben bis zur Auflösung geheim.
export function view(s, token, now, online) {
  const me = find(s, token);
  const inGame = s.phase !== "lobby";
  // Wer selbst noch rät, sieht von den anderen nichts. Ausgeschiedene schauen zu.
  const watching = !!me && s.phase === "guess" && (me.out || me.res[s.idx] !== undefined);
  // Lange Partien: nur die Songs rund um den aktuellen verschicken
  const songs = !inGame ? [] : s.songs.length <= 24 ? s.songs : s.songs.map((x, i) => i >= s.idx - 1 && i <= s.idx + 2 ? x : null);
  return {
    type: "state", seq: s.seq, code: s.code, phase: s.phase, me: me?.id || null,
    host: s.players.find(p => p.token === s.hostToken)?.id || null,
    settings: cfg(s), idx: s.idx, total: s.total, msLeft: Math.max(0, s.deadline - now),
    players: s.players.filter(p => !p.left || inGame).map(p => ({
      id: p.id, name: p.name, score: p.score, hits: p.hits, online: online.has(p.token) && !p.left, left: p.left,
      done: p.res[s.idx] !== undefined && s.phase === "guess", ready: p.readyIdx >= s.idx,
      team: p.team || 0, lives: p.lives, hp: p.hp, out: !!p.out, outAt: p.outAt,
      ...(watching ? { marks: p.marks?.[s.idx] || "", heard: p.heard?.[s.idx] || 0 } : {}),
    })),
    round: s.phase === "reveal" ? s.round : [],
    last: s.phase === "reveal" && isLast(s),
    teamHp: s.teamHp, teamRound: s.phase === "reveal" ? s.teamRound : null,
    songs,
    // Wer den Song zuerst erkannt hat (ab da läuft die Uhr kürzer)
    first: s.phase === "guess" && s.firstDone ? s.firstBy : null,
    myRes: me && s.phase === "guess" ? me.res[s.idx] ?? null : null,
    // Nach Neuladen der Seite: wie oft ich in diesem Song schon falsch lag und wie weit ich gehört habe
    mine: me && s.phase === "guess" ? { wrong: (me.marks?.[s.idx] || "").replace(/o/g, "").length, heard: me.heard?.[s.idx] || 0 } : null,
    // Nur der Host liefert Songs nach; er darf keinen doppelt schicken
    ...(me && isHost(s, token) && inGame ? { need: need(s), used: s.songs.map(x => x.id) } : {}),
  };
}
