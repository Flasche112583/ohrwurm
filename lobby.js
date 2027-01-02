// Lobby: bis zu 8 Spieler raten dieselben Songs. Der Server (worker/) hält den Spielstand und die Uhr,
// hier wird er nur angezeigt. Ton und Raten sind dieselben wie im Einzelspiel (Schnittstelle window.OW).
{
const OW = window.OW, { $, esc, store, show, STAGES } = OW;
// Die Lobby gibt es vorerst nur in der Testversion, nicht auf der Hauptseite
const OFF = location.hostname === "ohrwurm-spiel.pages.dev";

// Adresse des Lobby-Servers (Cloudflare Worker "ohrwurm-lobby"). Beim Testen auf dem eigenen Rechner: wrangler dev.
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const SERVER = LOCAL ? "ws://127.0.0.1:8787" : "wss://ohrwurm-lobby.ohrwurm-spiel.workers.dev";
const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // ohne die verwechselbaren 0/O und 1/I/L
const SONGS_PER_GAME = 10, SPARE = 2;

const session = {
  get(k) { try { return sessionStorage.getItem("ohrwurm-" + k); } catch { return null; } },
  set(k, v) { try { v == null ? sessionStorage.removeItem("ohrwurm-" + k) : sessionStorage.setItem("ohrwurm-" + k, v); } catch {} },
};
// Schlüssel dieses Tabs: damit kommt man nach einem Verbindungsabbruch mit seinen Punkten zurück
let token = session.get("ltoken");
if (!token) { token = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, "0")).join(""); session.set("ltoken", token); }

let ws = null, code = null, st = null, deadline = 0, retry = 0, retryT, pingT, lastPong = 0, opened = 0, ticker;
let loads = new Map();      // "idx:songId" -> { buf } (geladene oder ladende Hörproben)
let playing = null;         // Schlüssel des Songs, der gerade geraten wird
let pending = null;         // abgegebenes Ergebnis, das der Server noch nicht bestätigt hat
let starting = false, sentSettings = false, creating = false, aborted = false;

const send = m => { if (ws?.readyState === 1) ws.send(JSON.stringify(m)); };
const me = () => st?.players.find(p => p.id === st.me);
const isHost = () => !!st && st.me === st.host;
const note = t => { $("lMsg").textContent = t; $("lMsg").classList.toggle("hidden", !t); };
// Falscher Code: die Buchstaben wackeln ("shakeX" aus Animate.css), das Feld wird kurz rot.
const shake = () => {
  const f = $("lJoinForm");
  f.classList.remove("shake"); void f.offsetWidth;   // Neustart, damit es auch beim zweiten Mal wackelt
  f.classList.add("shake");
};
const randomCode = () => [...crypto.getRandomValues(new Uint32Array(4))].map(n => CHARS[n % CHARS.length]).join("");

/* ---------- Verbinden ---------- */
const ERRORS = { notfound: "Code nicht gefunden.", full: "Die Lobby ist voll.", running: "Das Spiel läuft schon." };

function connect(create) {
  if (!SERVER) return note("Der Lobby-Server ist noch nicht eingerichtet.");
  clearTimeout(retryT);
  creating = create;
  const sock = ws = new WebSocket(`${SERVER}/lobby/${code}${create ? "?create=1" : ""}`);
  sock.onopen = () => { lastPong = Date.now(); send({ type: "hello", name: store.get("name", ""), token, away: document.hidden }); };
  opened = Date.now();
  sock.onmessage = e => {
    if (sock !== ws) return;
    lastPong = Date.now();
    if (e.data === "pong") return;
    if (e.data === "?") { sock.send("ping"); return; }   // der Server prüft, ob wir noch da sind
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (m.type === "state") {
      retry = 0; creating = false; $("status").textContent = ""; session.set("lcode", code);
      // Aus einer laufenden Partie direkt zurück in den Warteraum = abgebrochen
      aborted = m.phase === "lobby" && (aborted || (!!st && st.phase !== "lobby" && st.phase !== "end"));
      const promoted = st && st.host !== m.me && m.host === m.me;   // gerade zum Host geworden
      st = m; deadline = Date.now() + m.msLeft; update();
      if (promoted) toast("Du bist jetzt Host");
    } else if (m.type === "error" && !m.soft) {
      if (m.error === "taken") { drop(); code = randomCode(); connect(true); }
      else { leave(m.error === "kicked" ? "" : ERRORS[m.error] || "Das hat nicht geklappt."); if (m.error === "notfound") shake(); }
      if (m.error === "kicked") { $("lCodeIn").value = ""; toast("Der Host hat dich entfernt"); }
    } else if (m.error === "alone") $("lRoomMsg").textContent = "Mindestens 2 Spieler.";
  };
  sock.onclose = () => { if (sock === ws) lost(); };   // sonst absichtlich geschlossen
}

// Verbindung weg: Punkte sofort leeren und neu verbinden
function lost() {
  drop();
  if (!st && retry >= 2) return leave("Die Lobby ist nicht erreichbar.");
  if (navigator.onLine === false) retry = Math.min(retry, 4);   // ohne WLAN geben wir nicht auf
  if (retry >= 12) return leave("Verbindung verloren.");
  loads = new Map([...loads].filter(([, v]) => v.buf));   // Meldungen nach dem Wiederkommen erneut schicken
  retryT = setTimeout(() => connect(creating), Math.min(8000, 500 * 2 ** retry++));
  if (st) {
    $("status").textContent = "Verbindung weg, ich verbinde neu…";
    // Ohne Verbindung wissen wir auch über die anderen nichts: alle Punkte leeren und neu zeichnen
    if (st.players.some(p => p.online)) { st.players.forEach(p => { p.online = false; }); update(); }
  }
}
// Ein ausgefallenes WLAN schließt die Verbindung nicht von selbst. Der Server meldet sich sonst alle
// paar Sekunden, bleibt er 12 s still, ist die Leitung tot.
function watch() {
  if (!ws) return;
  if (ws.readyState === 1 ? Date.now() - lastPong > 12000 : Date.now() - opened > 10000) lost();
}
window.addEventListener("offline", () => { if (code && ws) lost(); });   // das Gerät merkt es selbst: sofort
window.addEventListener("online", () => { if (code) { drop(); retry = 0; connect(creating); } });
function drop() { const s = ws; ws = null; clearTimeout(retryT); try { s?.close(); } catch {} }

function leave(message) {
  const joined = !!st;   // bei falschem Code waren wir nie drin
  if (st) send({ type: "leave" });
  drop();
  st = null; code = null; retry = 0; playing = null; pending = null; starting = false; loads = new Map();
  session.set("lcode", null);
  clearInterval(ticker); clearInterval(pingT); ticker = pingT = null;
  $("lAbortDlg").close(); $("lAbort").classList.add("hidden"); aborted = false;
  $("lToast").classList.remove("on");
  $("lSet").close(); $("quitBtn").textContent = "Beenden"; $("lStrip").classList.add("hidden"); $("lBarBox").classList.add("hidden");
  if (joined) OW.exit();   // zurück zum Startbildschirm; sonst sind wir noch dort und bleiben an der Stelle
  note(message || "");
}

function enter(newCode, create) {
  code = newCode; st = null; retry = 0; note("");
  sentSettings = !create;   // nur wer die Lobby erstellt, bringt die Auswahl vom Startbildschirm mit
  clearInterval(pingT); pingT = setInterval(() => {
    if (ws?.readyState === 1) ws.send("ping");
  }, 4000);
  clearInterval(ticker); ticker = setInterval(() => { watch(); tick(); }, 150);
  connect(create);
}

// Vor dem Beitreten nach dem Namen fragen (nur beim ersten Mal)
function withName(then) {
  if (store.get("name", "")) return then();
  const d = $("lName");
  d.onclose = () => { const n = $("lNameIn").value.trim(); if (n) { store.set("name", n.slice(0, 12)); then(); } };
  d.showModal(); $("lNameIn").focus();
}

/* ---------- Anzeige ---------- */
function update() {
  $("lSet").open && (st.phase !== "lobby" || !isHost()) && $("lSet").close();
  document.body.classList.add("inlobby");
  // Abbrechen kann nur der Host, und nur solange eine Partie läuft
  const running = st.phase !== "lobby" && st.phase !== "end";
  $("lAbort").classList.toggle("hidden", !(running && isHost()));
  if (!(running && isHost())) $("lAbortDlg").close();
  $("quitBtn").textContent = "Verlassen";
  const inRound = st.phase === "guess";
  $("lStrip").classList.toggle("hidden", !inRound); $("lBarBox").classList.toggle("hidden", !inRound);
  if (st.phase !== "guess") OW.waiting(false);
  if (st.phase === "lobby") return room();
  if (st.phase === "end") return ending();
  search = null;   // Runde läuft: die nächste bekommt neue Songs

  st.songs.length && OW.suggest(st.songs.slice(0, st.total));
  // Hörproben laden: erst den aktuellen Song, danach schon den nächsten
  if (preload(st.idx) && st.idx + 1 < st.total) preload(st.idx + 1);

  if (st.phase === "loading" || st.phase === "countdown") return countdown();
  if (st.phase === "guess") return guess();
  if (st.phase === "reveal") return reveal();
}

const key = i => i + ":" + st.songs[i]?.id;
// true = geladen und gemeldet
function preload(i) {
  const x = st.songs[i]; if (!x) return false;
  const k = key(i), have = loads.get(k);
  if (have) {
    if (have.buf && !st.players.find(p => p.id === st.me)?.ready && i === st.idx) send({ type: "ready", idx: i });
    return !!have.buf;
  }
  const entry = { buf: null }; loads.set(k, entry);
  OW.load(OW.song(x)).then(buf => {
    if (!st || loads.get(k) !== entry || st.songs[i]?.id !== x.id) return;
    if (!buf) return send({ type: "cantload", idx: i });
    entry.buf = buf; send({ type: "ready", idx: i }); update();
  });
  return false;
}

const dot = p => `<i class="ldot${p.online ? "" : " off"}" role="img" aria-label="${p.online ? "verbunden" : "Verbindung weg"}"></i>`;

// Bildschirm nur wechseln, wenn er noch nicht zu sehen ist (show springt sonst nach oben)
const open_ = id => { if ($(id).classList.contains("hidden")) show(id); };

// Kurzer Hinweis oben, verschwindet von selbst
let toastT;
function toast(text) {
  const el = $("lToast");
  el.textContent = text; el.classList.add("on");
  clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), 3000);
}

function head(points) { points == null ? $("hud").classList.add("hidden") : OW.hud(points); }

// Playlist-Songs sucht der Host schon im Warteraum, dann geht "Start" sofort. Apple erlaubt nur
// eine Suche alle 1,5 Sekunden, darum dauert es sonst rund 20 Sekunden.
let search = null;
function findSongs() {
  const s = st.settings, mine = code, id = [mine, s.genre, s.level].join("|");
  if (search?.id === id) return search;
  const job = search = { id, n: 0, short: false, show: null };
  job.songs = OW.pickSongs(s.genre, s.level, SONGS_PER_GAME + SPARE,
    n => { job.n = n; job.show?.(n); },
    () => search !== job || code !== mine)
    .then(songs => { job.short = songs.length < SONGS_PER_GAME; return songs; });
  return job;
}

function room() {
  playing = null; pending = null; loads = new Map(); starting = starting && isHost();
  OW.stop(); open_("lroom"); head(null);
  if (isHost() && !sentSettings) {   // meine Auswahl vom Startbildschirm übernehmen
    sentSettings = true;
    const o = OW.opt(); send({ type: "settings", settings: settingsFor(o.genre, o.level) });
  }
  $("lCode").textContent = st.code;
  drawQr(st.code);
  $("lCount").textContent = `· ${st.players.length} von 8`;
  $("lPlayers").innerHTML = st.players.map(p =>
    `<li>${dot(p)}${esc(p.name)}${p.id === st.host ? '<span class="ltag">Host</span>' : isHost() ? `<span class="lacts">${p.online ? `<button type="button" class="chip lhost" data-host="${p.id}">Zum Host machen</button>` : ""}${p.id === st.me ? "" : `<button type="button" class="chip lhost lkick" data-kick="${p.id}">Kicken</button>`}</span>` : ""}</li>`).join("");
  const s = st.settings;
  if (isHost() && (s.pl || starting)) findSongs(); else search = null;
  $("lSummary").textContent = s.pl ? s.label : `${s.label} · ${OW.LEVELS.find(l => l[0] === s.level)[1]}`;
  $("lSetBtn").classList.toggle("hidden", !isHost());
  $("lStart").classList.toggle("hidden", !isHost());
  const ready = st.players.filter(p => !p.left).length >= 2 && !!me()?.online;
  $("lStart").disabled = !ready || starting;
  if (!starting) $("lStart").textContent = "Start";
  const msg = [aborted ? "Runde abgebrochen." : "", isHost() ? "" : "Warten auf Start"].filter(Boolean).join(" ");
  $("lRoomMsg").textContent = msg;
  $("lRoomMsg").classList.toggle("hidden", !msg);
}

const joinUrl = c => location.origin + location.pathname + "?lobby=" + c;
// Der QR-Code enthält denselben Link wie "Link kopieren", so geht auch die normale Kamera-App
function drawQr(c) {
  const el = $("lQr");
  if (el.dataset.code === c) return;
  const qr = window.qrcode(0, "M");
  qr.addData(joinUrl(c)); qr.make();
  el.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 8, scalable: true });
  el.dataset.code = c;
}

function countdown() {
  OW.stop(); open_("lcount"); head(me()?.score ?? 0);
  $("lDots").innerHTML = st.players.filter(p => !p.left).map(p =>
    `<li>${dot(p)}${esc(p.name)}</li>`).join("");
  tick();
}

function guess() {
  const k = key(st.idx), entry = loads.get(k);
  if (!entry?.buf) { open_("lcount"); $("lStrip").classList.add("hidden"); $("lBarBox").classList.add("hidden"); $("lNum").className = "lbig small"; $("lNum").textContent = "Lädt…"; $("lDots").innerHTML = ""; return; }
  if (playing !== k) {
    playing = k;
    OW.play(OW.song(st.songs[st.idx]), entry.buf, `Song ${st.idx + 1} von ${st.total}`, st.myRes != null);
  } else if ($("game").classList.contains("hidden")) show("game");
  head(me()?.score ?? 0);
  if (st.myRes == null && pending?.key === k) send({ type: "done", idx: st.idx, stage: pending.stage });
  OW.waiting(st.myRes != null || pending?.key === k);
  strip();
  live();
  tick();
}

// Leiste in der Runde: nur wer gerade mit dem Server verbunden ist, nicht wer schon fertig ist
function strip() {
  $("lStrip").innerHTML = st.players.filter(p => !p.left).map(p => {
    const mine = p.id === st.me;
    return `<span class="${mine ? "me " : ""}${p.online ? "" : "away"}">${dot(p)}${mine ? "Du" : esc(p.name)}</span>`;
  }).join("");
}

// Wenn ich fertig bin: zusehen, auf welcher Stufe die anderen sind (der Server schickt das erst dann)
let liveHtml = "";
function live() {
  const others = st.myRes == null ? [] : st.players.filter(p => !p.left && p.id !== st.me && p.marks !== undefined);
  $("lLive").classList.toggle("hidden", !others.length);
  const html = others.map(p => {
    const m = p.marks, got = m.endsWith("o");
    const cells = STAGES.map((_, i) => m[i] === "x" ? `<i class="x">${OW.MARK_X}</i>` : m[i] === "o" ? `<i class="o">${OW.MARK_O}</i>`
      : m[i] === "s" ? `<i class="s" aria-label="übersprungen"></i>` : `<i class="${i === m.length && !p.done && p.online ? "now" : ""}"></i>`).join("");
    const res = got ? String(STAGES[m.length - 1]).replace(".", ",") + " s" : p.done ? "raus" : p.online ? "rät…" : "weg";
    return `<li class="${got ? "got" : ""}"><span class="n">${dot(p)} ${esc(p.name)}</span><span class="c">${cells}</span><span class="r">${res}</span></li>`;
  }).join("");
  if (html !== liveHtml) $("lLive").innerHTML = liveHtml = html;   // sonst springt das Blinken neu an
}

function reveal() {
  OW.stop(); playing = null; pending = null;
  if (st.idx > 0) OW.drop(st.songs[st.idx - 1]?.id);
  open_("lreveal"); head(me()?.score ?? 0);
  const x = st.songs[st.idx], mine = st.round.find(r => r.id === st.me);
  const won = mine?.stage >= 0;
  $("lResTitle").textContent = won ? ["Sofort erkannt!", "Stark!", "Gut gehört!", "Knapp!", "Gerade noch!"][mine.stage] : "Nicht erkannt";
  $("lResTitle").classList.toggle("miss", !won);
  $("lResSong").textContent = x.title; $("lResArtist").textContent = x.artist;
  const link = x.link || loads.get(key(st.idx))?.link || "https://music.apple.com/de/search?term=" + encodeURIComponent(x.artist + " " + x.title);
  $("lResCredit").innerHTML = `Hörprobe bereitgestellt von iTunes. <a href="${esc(link)}" target="_blank" rel="noopener">Bei Apple Music anhören</a>`;
  $("lRows").innerHTML = [...st.round].sort((a, b) => b.pts - a.pts).map(r => {
    const p = st.players.find(p => p.id === r.id); if (!p) return "";
    return `<tr class="${r.id === st.me ? "me" : ""}"><td>${dot(p)} ${r.id === st.me ? "Du" : esc(p.name)}</td><td>${r.stage >= 0 ? String(STAGES[r.stage]).replace(".", ",") + " s" : "–"}</td><td>+${r.pts}</td><td>${p.score}</td></tr>`;
  }).join("");
  $("lNext").classList.toggle("hidden", !isHost());
  $("lNext").textContent = st.idx + 1 >= st.total ? "Ergebnis ansehen" : "Nächster Song";
  tick();
}

function ending() {
  OW.stop(); playing = null; pending = null; loads = new Map(); starting = false;
  open_("lend"); head(null);
  const rank = [...st.players].sort((a, b) => b.score - a.score || b.hits - a.hits);
  const tie = rank[1] && rank[1].score === rank[0].score && rank[1].hits === rank[0].hits;
  $("lWin").textContent = tie ? "Unentschieden" : rank[0].id === st.me ? "Du gewinnst" : `${rank[0].name} gewinnt`;
  $("lRank").innerHTML = rank.map((p, i) => `<li><span>${i + 1}</span>${dot(p)} ${p.id === st.me ? "Du" : esc(p.name)}<b>${p.score}</b></li>`).join("");
  $("lAgain").classList.toggle("hidden", !isHost());
}

// Countdown-Zahl und Zeitbalken laufen zwischen den Nachrichten weiter
function tick() {
  if (!st) return;
  const left = Math.max(0, deadline - Date.now());
  if (st.phase === "countdown") { $("lNum").className = "lbig"; $("lNum").textContent = Math.min(3, Math.max(1, Math.ceil(left / 1000))); }
  else if (st.phase === "loading") { $("lNum").className = "lbig small"; $("lNum").textContent = "Lädt…"; }
  else if (st.phase === "guess") $("lBar").style.width = Math.min(100, left / 600) + "%";
  else if (st.phase === "reveal") $("lRevBar").style.width = Math.min(100, left / 100) + "%";
}

/* ---------- Einstellungsfenster ---------- */
function settingsFor(genre, level) {
  const pl = genre.startsWith("pl:");
  const label = genre === OW.ALL_PL ? "Alle Playlists"
    : pl ? OW.playlists().find(p => "pl:" + p.id === genre)?.name
    : OW.BASE_GENRES.find(g => g[0] === genre)?.[1];
  return { genre: label ? genre : "alle", label: label || "Alle", level, pl: pl && !!label };
}
function chips(el, list, on, pick) {
  el.innerHTML = list.map(([id, name]) => `<button type="button" data-id="${esc(id)}" aria-pressed="${id === on}">${esc(name)}</button>`).join("");
  el.onclick = e => { const b = e.target.closest("button"); if (b) pick(b.dataset.id); };
}
let draft = null;
function drawSettings() {
  const pick = (k, v) => { draft[k] = v; send({ type: "settings", settings: settingsFor(draft.genre, draft.level) }); drawSettings(); };
  const pls = OW.playlists();
  $("lLevelRow").classList.toggle("hidden", draft.genre.startsWith("pl:"));
  chips($("lLevels"), OW.LEVELS, draft.level, v => pick("level", v));
  chips($("lGenres"), OW.BASE_GENRES, draft.genre, v => pick("genre", v));
  $("lPlRow").classList.toggle("hidden", !pls.length);
  chips($("lPls"), [...pls.map(p => ["pl:" + p.id, p.name]), ...(pls.length > 1 ? [[OW.ALL_PL, "Alle Playlists"]] : [])], draft.genre, v => pick("genre", v));
}

/* ---------- Knöpfe ---------- */
$("lCreate").onclick = () => withName(() => enter(randomCode(), true));
$("lJoinForm").onsubmit = e => {
  e.preventDefault();
  const c = $("lCodeIn").value.trim().toUpperCase();
  if (!/^[A-HJKMNP-Z2-9]{4}$/.test(c)) return note("Der Code hat 4 Zeichen."), shake();
  withName(() => enter(c, false));
};
$("lSetBtn").onclick = () => { draft = { genre: st.settings.genre, level: st.settings.level }; drawSettings(); $("lSet").showModal(); $("lSet").focus(); };
$("lSetOk").onclick = () => $("lSet").close();
$("lPlayers").onclick = e => {
  const b = e.target.closest("[data-host]");
  if (b && !starting) send({ type: "host", id: b.dataset.host });
  const k = e.target.closest("[data-kick]");
  if (k && !starting) send({ type: "kick", id: k.dataset.kick });
};
$("lCopy").onclick = async () => {
  const url = joinUrl(st.code);
  try { await navigator.clipboard.writeText(url); $("lCopy").textContent = "Kopiert"; }
  catch { $("lCopy").textContent = url; }
  setTimeout(() => { $("lCopy").textContent = "Link kopieren"; }, 2000);
};
$("lStart").onclick = async () => {
  if (starting) return;
  starting = true;
  const mine = code, here = () => code === mine && st?.phase === "lobby" && isHost();
  const label = n => { $("lStart").textContent = n ? `Suche Songs… ${n}` : "Suche Songs…"; };
  $("lStart").disabled = true; label(0);
  if (search?.short) search = null;   // beim letzten Mal zu wenig gefunden: nochmal suchen
  let job, songs;
  do {   // ändert der Host währenddessen die Einstellungen, gilt die neue Suche
    job = findSongs(); job.show = label; if (job.n) label(job.n);
    songs = await job.songs;
  } while (job !== search && here());
  starting = false;
  if (code !== mine || st?.phase !== "lobby") return;
  if (songs.length < 3) { room(); $("lRoomMsg").textContent = "Zu wenige Songs gefunden."; $("lRoomMsg").classList.remove("hidden"); return; }
  send({ type: "start", songs });
  room();
};
$("lAbort").onclick = () => { $("lAbortDlg").showModal(); $("lAbortDlg").focus(); };
$("lAbortYes").onclick = () => { send({ type: "abort" }); $("lAbortDlg").close(); };
$("lNext").onclick = () => send({ type: "next" });
$("lAgain").onclick = () => send({ type: "again" });
document.querySelectorAll("[data-leave]").forEach(b => { b.onclick = () => leave(); });
OW.onQuit = () => leave();
OW.onStep = marks => { if (st?.phase === "guess") send({ type: "step", idx: st.idx, marks }); };
OW.onFinish = stage => {
  if (!st || st.phase !== "guess") return;
  pending = { key: key(st.idx), stage };
  send({ type: "done", idx: st.idx, stage });
  guess();
};
// Im Hintergrund (anderer Tab, andere App) gilt man als nicht da. Sonst springt der Punkt bei den anderen,
// weil Browser versteckte Seiten nur ab und zu arbeiten lassen.
document.addEventListener("visibilitychange", () => {
  send({ type: "away", away: document.hidden });
  if (!document.hidden && code && (!ws || ws.readyState > 1)) { drop(); retry = 0; connect(creating); }
});

/* ---------- QR-Code scannen ---------- */
// Aus dem gescannten Text wird nur der Lobby-Code genommen, die Adresse wird nie geöffnet
function codeFrom(text) {
  let c = text.trim();
  try { c = new URL(c).searchParams.get("lobby") || ""; } catch {}
  c = c.toUpperCase();
  return /^[A-HJKMNP-Z2-9]{4}$/.test(c) ? c : null;
}
let scan = null;   // läuft gerade eine Suche mit der Kamera?
function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement("script");
    s.src = src; s.onload = ok; s.onerror = () => { s.remove(); fail(); };
    document.head.append(s);
  });
}
// Liefert eine Funktion, die im Kamerabild nach einem QR-Code sucht
async function reader() {
  if (window.BarcodeDetector && (await BarcodeDetector.getSupportedFormats()).includes("qr_code")) {
    const d = new BarcodeDetector({ formats: ["qr_code"] });
    return async v => (await d.detect(v))[0]?.rawValue;
  }
  if (!window.jsQR) await loadScript("vendor/jsQR.js");   // Safari kann QR-Codes nicht selbst lesen
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { willReadFrequently: true });
  return v => {
    const f = Math.min(1, 640 / Math.max(v.videoWidth, v.videoHeight));
    canvas.width = v.videoWidth * f; canvas.height = v.videoHeight * f;
    g.drawImage(v, 0, 0, canvas.width, canvas.height);
    return window.jsQR(g.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)?.data;
  };
}
function stopScan() {
  scan?.stream?.getTracks().forEach(t => t.stop());
  scan = null; $("lVideo").srcObject = null;
}
async function startScan() {
  const run = scan = {}, say = t => { $("lScanMsg").textContent = t; };
  say("Halte den QR-Code vor die Kamera.");
  $("lScan").showModal(); $("lScan").focus();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false }); }
  catch (e) { if (scan === run) say(e.name === "NotAllowedError" ? "Kamera nicht erlaubt." : "Keine Kamera gefunden."); return; }
  if (scan !== run) return stream.getTracks().forEach(t => t.stop());   // inzwischen abgebrochen
  run.stream = stream;
  const v = $("lVideo"); v.srcObject = stream;
  let read;
  try { await v.play(); read = await reader(); } catch { if (scan === run) say("Scannen geht hier nicht. Gib den Code ein."); return; }
  const look = async () => {
    if (scan !== run) return;
    let text;
    if (v.videoWidth) try { text = await read(v); } catch {}
    if (scan !== run) return;
    const c = text && codeFrom(text);
    if (c) { $("lScan").close(); stopScan(); $("lCodeIn").value = c; $("lJoinForm").requestSubmit(); return; }
    if (text) say("Das ist kein Lobby-Code.");
    setTimeout(look, 200);
  };
  look();
}
if (navigator.mediaDevices?.getUserMedia) $("lScanBtn").classList.remove("hidden");
$("lScanBtn").onclick = startScan;
// Kamera immer ausschalten, wenn das Fenster zugeht (Abbrechen, Esc)
$("lScan").onclose = () => { if (!$("lScan").open) stopScan(); };
document.addEventListener("visibilitychange", () => { if (document.hidden && scan) $("lScan").close(); });

// Erst wenn die Songliste geladen ist, darf man in eine Lobby
function ready() {
  $("lCreate").disabled = $("lJoin").disabled = $("lScanBtn").disabled = false;
  const link = new URLSearchParams(OW.query).get("lobby")?.toUpperCase(), last = session.get("lcode");
  if (last) enter(last, false);                       // Seite neu geladen: zurück in die Lobby
  else if (link && /^[A-HJKMNP-Z2-9]{4}$/.test(link)) { $("lCodeIn").value = link; withName(() => enter(link, false)); }
}
if (!OFF) {
  document.querySelector(".lbox").classList.remove("hidden");
  if ($("startBtn").disabled) OW.ready = ready; else ready();
}
}
