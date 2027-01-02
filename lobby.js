// Lobby: bis zu 8 Spieler raten dieselben Songs. Der Server (worker/) hält den Spielstand und die Uhr,
// hier wird er nur angezeigt. Ton und Raten sind dieselben wie im Einzelspiel (Schnittstelle window.OW).
{
const OW = window.OW, { $, esc, store, show, STAGES, livesHtml, toast } = OW;
// Die Lobby gibt es vorerst nur in der Testversion, nicht auf der Hauptseite
const OFF = location.hostname === "ohrwurm-spiel.pages.dev";

// Adresse des Lobby-Servers (Cloudflare Worker "ohrwurm-lobby"). Beim Testen auf dem eigenen Rechner: wrangler dev.
const LOCAL = ["localhost", "127.0.0.1"].includes(location.hostname);
const SERVER = LOCAL ? "ws://127.0.0.1:8787" : "wss://ohrwurm-lobby.ohrwurm-spiel.workers.dev";
const CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";   // ohne die verwechselbaren 0/O und 1/I/L
const MODES = [["classic", "Classic"], ["hp", "Lebenspunkte"], ["team", "Team"], ["ko", "Ausscheiden"], ["marathon", "Songmarathon"]];
const TEAMS = ["Team Blau", "Team Grün"];
const COUNTS = [5, 10, 20];
const NOSTART = { alone: "Mindestens 2 Spieler.", min3: "Ausscheiden geht ab 3 Spielern.", min4: "Team geht ab 4 Spielern.", teams: "Jedes Team braucht jemanden." };
const secs = stage => String(STAGES[stage]).replace(".", ",") + " s";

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
      st = m; deadline = Date.now() + m.msLeft; sent = null; update();
      if (promoted) toast("Du bist jetzt Host");
    } else if (m.type === "error" && !m.soft) {
      if (m.error === "taken") { drop(); code = randomCode(); connect(true); }
      else { leave(m.error === "kicked" ? "" : ERRORS[m.error] || "Das hat nicht geklappt."); if (m.error === "notfound") shake(); }
      if (m.error === "kicked") { $("lCodeIn").value = ""; toast("Der Host hat dich entfernt"); }
    } else if (sent && st?.phase === "lobby") {   // "Start" ging nicht: die Songs aufheben und sagen, warum
      feed?.ready.unshift(...sent); sent = null; room(); say(NOSTART[m.error] || "Das hat nicht geklappt.");
    }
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
  st = null; code = null; retry = 0; playing = null; pending = null; starting = false; loads = new Map(); feed = null; sent = null; played = false;
  session.set("lcode", null);
  clearInterval(ticker); clearInterval(pingT); ticker = pingT = null;
  $("lAbortDlg").close(); $("lAbort").classList.add("hidden"); aborted = false;
  $("lToast").classList.remove("on"); $("lWatch").classList.add("hidden"); document.body.classList.remove("lout");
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
  clearInterval(ticker); ticker = setInterval(() => { watch(); tick(); supply(); }, 150);
  connect(create);
}

// Vor dem Beitreten nach dem Namen fragen (nur beim ersten Mal)
function withName(then) {
  if (store.get("name", "")) return then();
  const d = $("lName");
  d.onclose = () => { const n = $("lNameIn").value.trim(); if (n) { store.set("name", n.slice(0, 12)); then(); } };
  d.showModal(); $("lNameIn").focus();
}

/* ---------- Songs besorgen (macht nur der Host) ---------- */
// Der Host sucht die Songs aus und schickt sie nach und nach an den Server. Bei Playlists erlaubt Apple nur
// eine Suche alle 1,5 Sekunden, darum beginnt die Suche schon im Warteraum, dann geht "Start" sofort.
let feed = null, sent = null, pumping = false, sentFor = "", sentAt = 0, played = false;
function getFeed(skip = []) {
  const s = st.settings, marathon = s.mode === "marathon";
  const id = [code, s.genre, s.level, marathon].join("|");
  if (feed?.id !== id) feed = { id, source: OW.songSource(s.genre, s.level, marathon, skip), ready: [], done: false, chain: Promise.resolve(), show: null };
  return feed;
}
// Holt Songs, bis n bereitliegen. Hört auf, wenn keine mehr da sind oder Apple gerade Pause macht.
function fill(f, n) {
  return f.chain = f.chain.then(async () => {
    while (feed === f && !f.done && f.ready.length < n) {
      const song = await f.source.next();
      if (song === undefined) return;
      if (song === null) f.done = true;
      else { f.ready.push(song); f.show?.(f.ready.length); }
    }
  }).catch(() => {});
}
// Während der Partie sagt der Server in "need", wie viele Songs ihm fehlen
function supply() {
  const open = () => !!st && isHost() && st.phase !== "lobby" && st.phase !== "end" && ws?.readyState === 1;
  if (pumping || !open() || !st.need) return;
  const now = code + ":" + st.used.length;
  if (now === sentFor && Date.now() - sentAt < 3000) return;   // die letzte Lieferung ist noch unterwegs
  const f = getFeed(st.used);
  pumping = true;
  fill(f, st.settings.pl ? 1 : Math.min(12, st.need)).then(() => {
    pumping = false;
    if (feed !== f || !open()) return;
    sentFor = now; sentAt = Date.now();
    const songs = f.ready.splice(0, 12), end = f.done && !f.ready.length;
    if (songs.length || end) send({ type: "more", songs, end });
  });
}

/* ---------- Anzeige ---------- */
// "Runde abbrechen" steht immer dort, wo man es ohne Scrollen sieht
function placeAbort() {
  const b = $("lAbort");
  if (st.phase === "guess") { if (b.nextElementSibling !== $("quitBtn")) $("quitBtn").before(b); }
  else if (st.phase === "reveal") $("lreveal").querySelector(".links").append(b);
  else if (b.parentElement.tagName !== "MAIN") document.querySelector("main").append(b);
}
function update() {
  $("lSet").open && (st.phase !== "lobby" || !isHost()) && $("lSet").close();
  document.body.classList.add("inlobby");
  // Abbrechen kann nur der Host, und nur solange eine Partie läuft
  const running = st.phase !== "lobby" && st.phase !== "end";
  $("lAbort").classList.toggle("hidden", !(running && isHost()));
  if (!(running && isHost())) $("lAbortDlg").close();
  placeAbort();
  $("quitBtn").textContent = "Verlassen";
  const inRound = st.phase === "guess";
  $("lStrip").classList.toggle("hidden", !inRound); $("lBarBox").classList.toggle("hidden", !inRound);
  if (!inRound) { OW.waiting(false); document.body.classList.remove("lout"); $("lWatch").classList.add("hidden"); }
  // Nach einer Partie (auch nach Abbruch) wird für die nächste neu gesucht
  if (running) played = true; else if (played) { played = false; feed = null; }
  if (st.phase === "lobby") return room();
  if (st.phase === "end") return ending();

  if (st.songs.length) OW.suggest(st.songs.filter(Boolean));
  // Hörproben laden: erst den aktuellen Song, danach schon den nächsten. Zuschauer brauchen keine.
  forget(st.idx);
  if (!me()?.out && preload(st.idx) && (!st.total || st.idx + 1 < st.total)) preload(st.idx + 1);
  supply();

  if (st.phase === "loading" || st.phase === "countdown") return countdown();
  if (st.phase === "guess") return guess();
  if (st.phase === "reveal") return reveal();
}

const key = i => i + ":" + st.songs[i]?.id;
// Alte Hörproben freigeben: jede belegt rund 10 MB, sonst läuft bei langen Partien (iPad) der Speicher voll
function forget(before) {
  for (const k of loads.keys()) {
    const [i, ...id] = k.split(":");
    if (+i < before) { loads.delete(k); OW.drop(id.join(":")); }
  }
}
// true = geladen und gemeldet
function preload(i) {
  const x = st.songs[i]; if (!x) return false;
  const k = key(i), have = loads.get(k);
  if (have) {
    if (have.buf && !me()?.ready && i === st.idx) send({ type: "ready", idx: i });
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
// Im Team hat der Verbindungspunkt die Farbe des Teams
const tclass = p => st.settings.mode === "team" ? "t" + p.team : "";

// Bildschirm nur wechseln, wenn er noch nicht zu sehen ist (show springt sonst nach oben)
const open_ = id => { if ($(id).classList.contains("hidden")) show(id); };

// Oben rechts: der eigene Stand, je nach Modus
function head() {
  const p = me(), mode = st.settings.mode;
  if (!p || st.phase === "lobby" || st.phase === "end") return $("hud").classList.add("hidden");
  OW.hud(mode === "hp" ? `${p.hp} Leben`
    : mode === "team" ? `<b class="t0">${st.teamHp[0]}</b> : <b class="t1">${st.teamHp[1]}</b><small>Leben</small>`
    : mode === "marathon" ? livesHtml(p.lives)
    : `${p.score} Punkte`);
}

// Ab Song 5 zählt der Verlust mehr (wie im Server)
function roundInfo() {
  const s = st.settings, n = st.idx + 1;
  if (s.mode === "classic") return `Song ${n} von ${st.total}`;
  const f = (s.mode === "hp" || s.mode === "team") && s.mult && st.idx >= 4 ? 1 + (st.idx - 3) * 0.5 : 1;
  return f > 1 ? `Song ${n}, Verlust ×${String(f).replace(".", ",")}` : `Song ${n}`;
}

const inviteBtns = p => `${p.online && p.id !== st.me ? `<button type="button" class="chip lhost" data-host="${p.id}">Zum Host machen</button>` : ""}${p.id === st.me ? "" : `<button type="button" class="chip lhost lkick" data-kick="${p.id}">Kicken</button>`}`;
// Im Team sind die Spalten schmal: die Host-Knöpfe stecken hinter "⋯" und klappen unter dem Namen auf
let menu = null;   // wessen Menü offen ist
const PEN = '<button type="button" class="lpen" data-rename aria-label="Namen ändern">✎</button>';
// Den eigenen Namen ändern
function rename() {
  const d = $("lName"), old = me()?.name || "";
  $("lNameIn").value = old;
  d.onclose = () => { const n = $("lNameIn").value.trim().slice(0, 12); if (n && n !== old) { store.set("name", n); send({ type: "name", name: n }); } };
  d.showModal(); $("lNameIn").select();
}
const ARROWS = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h15M15 4l4 4-4 4M20 16H5M9 12l-4 4 4 4"/></svg>';
function teamRow(p) {
  const mine = p.id === st.me, open = menu === p.id;
  const move = isHost()
    ? `<button type="button" class="lmove" data-team="${p.id}" aria-label="${esc(p.name)} zu Team ${p.team ? "Blau" : "Grün"}">${ARROWS}</button>` : "";
  const more = isHost() && !mine
    ? `<button type="button" class="lopt" data-menu="${p.id}" aria-expanded="${open}" aria-label="Aktionen für ${esc(p.name)}">⋯</button>` : "";
  const acts = more && open ? `<span class="lmenu">${inviteBtns(p)}</span>` : "";
  return `<li>${dot(p)}<span class="wer">${esc(p.name)}${mine ? PEN : ""}${p.id === st.host ? "<small>Host</small>" : ""}</span>${move}${more}${acts}</li>`;
}
function teams() {
  for (const t of [0, 1]) {
    const list = st.players.filter(p => p.team === t), had = document.activeElement?.dataset.menu;
    $("lTeam" + t).innerHTML = list.map(teamRow).join("");
    if (had) $("lTeam" + t).querySelector(`[data-menu="${had}"]`)?.focus();
    $("lN" + t).textContent = list.length;
  }
}
function row(p) {
  const host = isHost();
  const tag = p.id === st.host ? '<span class="ltag">Host</span>' : "";
  const acts = host && p.id !== st.me ? inviteBtns(p) : "";
  return `<li>${dot(p)}<span class="wer">${esc(p.name)}${p.id === st.me ? PEN : ""}</span>${tag}${acts ? `<span class="lacts">${acts}</span>` : ""}</li>`;
}

// Warum "Start" gerade nicht geht ("" = es geht)
function blocked() {
  const s = st.settings, here = st.players.filter(p => !p.left);
  if (s.mode === "team" && here.length < 4) return NOSTART.min4;
  if (s.mode === "ko" && here.length < 3) return NOSTART.min3;
  if (here.length < 2) return " ";   // allein: der Knopf ist einfach grau
  if (s.mode === "team" && ![0, 1].every(t => here.some(p => p.team === t))) return NOSTART.teams;
  if (s.pl && isHost() && OW.poolSize(s.genre) < (s.mode === "classic" ? OW.MIN_SONGS : 3))
    return s.mode === "classic" ? "Classic geht ab 5 Songs in der Playlist." : "Die Playlist braucht mindestens 3 Songs.";
  return "";
}

function room() {
  playing = null; pending = null; forget(Infinity); starting = starting && isHost();
  revealSig = "";
  OW.stop(); open_("lroom"); head();
  if (isHost() && !sentSettings) {   // meine Auswahl vom Startbildschirm übernehmen
    sentSettings = true;
    const o = OW.opt(); send({ type: "settings", settings: settingsFor({ ...st.settings, genre: o.genre, level: o.level, mode: o.mode }) });
  }
  const s = st.settings, team = s.mode === "team";
  $("lCode").textContent = st.code;
  drawQr(st.code);
  $("lCount").textContent = `${st.players.length} von 8`;
  $("lPlayers").classList.toggle("hidden", team); $("lTeams").classList.toggle("hidden", !team);
  if (team) teams();
  else $("lPlayers").innerHTML = st.players.map(row).join("");
  $("lShuffle").classList.toggle("hidden", !isHost());

  const level = s.pl ? "" : OW.LEVELS.find(l => l[0] === s.level)[1];
  $("lSummary").textContent = MODES.find(m => m[0] === s.mode)[1];
  $("lSub").textContent = [s.label, level,
    s.mode === "classic" ? `${s.count} Songs` : team || s.mode === "hp" ? `${s.hp} Leben` : "",
    s.max < 4 ? `bis ${secs(s.max)}` : ""].filter(Boolean).join(", ");

  if (isHost() && s.pl) fill(getFeed(), OW.MIN_SONGS);   // Playlist: schon mal suchen

  const why = blocked();
  $("lSetBtn").classList.toggle("hidden", !isHost());
  $("lStart").classList.toggle("hidden", !isHost());
  $("lStart").disabled = !!why || !me()?.online || starting;
  if (!starting) $("lStart").textContent = "Start";
  const msg = [aborted ? "Runde abgebrochen." : "", isHost() ? why.trim() : "Warten auf Start"].filter(Boolean).join(" ");
  say(msg);
}
function say(text) { $("lRoomMsg").textContent = text; $("lRoomMsg").classList.toggle("hidden", !text); }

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
  OW.stop(); open_("lcount"); head();
  $("lDots").innerHTML = st.players.filter(p => !p.left && !p.out).map(p =>
    `<li>${dot(p)}${esc(p.name)}</li>`).join("");
  tick();
}

function guess() {
  if (me()?.out) return spectate();
  document.body.classList.remove("lout");
  const k = key(st.idx), entry = loads.get(k);
  if (!entry?.buf) { open_("lcount"); $("lStrip").classList.add("hidden"); $("lBarBox").classList.add("hidden"); $("lNum").className = "lbig small"; $("lNum").textContent = "Lädt…"; $("lDots").innerHTML = ""; return; }
  if (playing !== k) {
    playing = k;
    OW.play(OW.song(st.songs[st.idx]), entry.buf, roundInfo(), st.myRes != null, { mode: st.settings.mode, max: st.settings.max, ...st.mine });
  } else if ($("game").classList.contains("hidden")) show("game");
  head();
  if (st.myRes == null && pending?.key === k) send({ type: "done", idx: st.idx, stage: pending.stage, tries: pending.tries });
  OW.waiting(st.myRes != null || pending?.key === k);
  feedback(k);
  hurry();
  strip();
  live();
  tick();
}
// Rückmeldung in der Runde: mein Ergebnis, und wer den Song als Erstes erkannt hat
let told = "";
function feedback(k) {
  const res = st.myRes ?? (pending?.key === k ? pending.stage : null), el = $("lWatch");
  el.classList.toggle("hidden", res == null);
  el.classList.toggle("hit", res >= 0 && res != null);
  if (res != null) el.textContent = res >= 0 ? "Richtig!" : "Nicht erkannt";
  const first = st.first && st.first !== st.me && st.players.find(p => p.id === st.first);
  if (first && told !== k) { told = k; toast(`${first.name} hat’s!`); }
}
// Jemand hat den Song erkannt: der Zeitbalken schrumpft sichtbar und wird rot
let hurried = "", shrinkT = 0;
function hurry() {
  const bar = $("lBarBox"), fast = !!st.first && st.settings.rest > 0, round = st.code + "|" + st.idx;
  bar.classList.toggle("knapp", fast);
  if (!fast || hurried === round) return;
  hurried = round; bar.classList.add("schrumpf"); clearTimeout(shrinkT);
  shrinkT = setTimeout(() => bar.classList.remove("schrumpf"), 900);
}
// Ausgeschieden: zusehen, wie die anderen raten
function spectate() {
  const k = "zu:" + st.idx;
  if (playing !== k) { playing = k; OW.watch(roundInfo(), { mode: st.settings.mode, max: st.settings.max }); }
  else if ($("game").classList.contains("hidden")) show("game");
  hurry();
  document.body.classList.add("lout"); $("lWatch").classList.remove("hidden", "hit"); $("lWatch").textContent = "Du schaust zu";
  OW.waiting(true);
  head(); strip(); live(); tick();
}

// Leiste in der Runde: wer dabei und verbunden ist, und wie viele Leben jemand noch hat
function strip() {
  const mode = st.settings.mode;
  $("lStrip").innerHTML = st.players.filter(p => !p.left).map(p => {
    const mine = p.id === st.me;
    const cls = [mine && "me", !p.online && "away", p.out && "out", tclass(p)].filter(Boolean).join(" ");
    const stand = mode === "hp" ? `<em>${p.hp}</em>` : mode === "marathon" ? `<em>${p.lives}<u aria-label="Leben"></u></em>` : "";
    return `<span class="${cls}">${dot(p)}${mine ? "Du" : esc(p.name)}${stand}</span>`;
  }).join("");
}

// Wenn ich fertig bin: die Konferenz. Pro Mitspieler eine Karte mit Hörstufe und Versuchen
// (der Server schickt das erst dann). Karten bleiben stehen, damit nur das Neue animiert wird.
const cards = new Map();   // id -> { el, html, tries, heard }
let cardsFor = "";
function live() {
  const round = st.code + "|" + st.idx;
  if (cardsFor !== round) { cardsFor = round; cards.clear(); $("lCards").innerHTML = ""; }
  const others = st.players.filter(p => !p.left && !p.out && p.id !== st.me && p.marks !== undefined);
  $("lLive").classList.toggle("hidden", !others.length);
  $("lBarBox").classList.toggle("gross", !!others.length);
  let open = 0;
  for (const p of others) {
    const old = cards.get(p.id), m = p.marks, got = m.endsWith("o"), busy = !p.done && p.online;
    if (busy) open++;
    const state = got ? "got" : p.done ? "miss" : p.online ? "busy" : "gone";
    const pts = st.settings.mode !== "marathon" && got ? ` +${OW.POINTS[p.heard] + (OW.BONUS[m.length - 1] ?? 0)}` : "";
    const res = { got: "Erkannt!" + pts, miss: "Nicht erkannt", busy: "hört " + secs(p.heard), gone: "Verbindung weg" }[state];
    const stand = st.settings.mode === "hp" ? `<small>${p.hp}</small>` : st.settings.mode === "marathon" ? `<small>${p.lives}<u aria-label="Leben"></u></small>` : "";
    const tries = [0, 1, 2].map(i => {
      const neu = old && i >= old.tries && i < m.length ? " neu" : "";
      return m[i] === "x" ? `<i class="x${neu}">${OW.MARK_X}</i>` : m[i] === "o" ? `<i class="o${neu}">${OW.MARK_O}</i>`
        : `<i class="${i === m.length && busy ? "now" : ""}"></i>`;
    }).join("");
    const steps = STAGES.map((_, i) => {
      const cls = [i <= p.heard && "on", i === p.heard && "hier", old && i > old.heard && i <= p.heard && "neu", i > st.settings.max && "zu"].filter(Boolean).join(" ");
      return `<li class="${cls}">${secs(i)}</li>`;
    }).join("");
    const html = `<div class="karte"><div class="kopf"><span class="n">${dot(p)}<b>${esc(p.name)}</b>${stand}</span><span class="c">${tries}</span></div><ol class="stufen" aria-hidden="true">${steps}</ol><p class="r">${res}</p></div>`;
    const card = old || { el: $("lCards").appendChild(document.createElement("li")) };
    if (card.html !== html) {
      card.el.innerHTML = card.html = html;
      card.el.className = `${state} ${tclass(p)}${old && old.state !== state && state === "got" ? " treffer" : ""}`;
    }
    card.el.style.order = busy ? 0 : 1;   // wer noch rät, steht oben
    cards.set(p.id, Object.assign(card, { state, tries: m.length, heard: p.heard }));
  }
  for (const [id, card] of cards) if (!others.some(p => p.id === id)) { card.el.remove(); cards.delete(id); }
  $("lOpen").textContent = open === 1 ? "Noch 1 rät" : open ? `Noch ${open} raten` : "Alle fertig";
  fit();
}
// Die Karten füllen immer den Rest des Bildschirms: Spalten so wählen, dass jede Karte möglichst groß wird
function fit() {
  const ul = $("lCards"), n = ul.children.length;
  if (!n || !ul.offsetParent) return;
  const gap = 10, W = ul.clientWidth, abort = $("lAbort");
  const layout = H => {
    let best;
    for (let cols = 1; cols <= n; cols++) {
      const rows = Math.ceil(n / cols), w = (W - gap * (cols - 1)) / cols, h = (H - gap * (rows - 1)) / rows;
      if (cols > 1 && w < 136) break;      // schmaler wird eine Karte nicht
      const size = Math.min(w / 1.7, h);   // eine Karte ist am besten etwas breiter als hoch
      if (!best || size > best.size) best = { cols, h, size };
    }
    // Flex statt Raster: bleibt in der letzten Reihe Platz, werden die Karten dort breiter
    ul.style.setProperty("--cols", best.cols);   // Breite in Prozent, damit ein Scrollbalken nichts umbricht
    ul.style.setProperty("--h", Math.max(104, Math.floor(best.h)) + "px");   // lieber scrollen als unlesbar
  };
  const below = parseFloat(getComputedStyle(document.body).paddingBottom) + (abort.classList.contains("hidden") || abort.parentElement.tagName !== "MAIN" ? 0 : abort.offsetHeight + 18);
  const H = innerHeight - (ul.getBoundingClientRect().top + scrollY) - below;
  layout(H);
  const over = document.documentElement.scrollHeight - innerHeight;   // Abstände, die oben nicht mitgerechnet sind
  if (over > 0 && over <= 48) layout(H - over);
}
addEventListener("resize", () => requestAnimationFrame(() => { if (st?.phase === "guess") fit(); }));
document.fonts?.ready.then(() => { if (st?.phase === "guess") fit(); });   // erst mit der Schrift stimmen die Höhen

// Messstreifen: wie viele der Start-Leben noch da sind (von "before" auf "now")
function meter(now, before) {
  const pc = v => Math.round(Math.min(v, st.settings.hp) / st.settings.hp * 1000) / 10;
  return `<div class="meter" style="--from:${pc(before)}%;--to:${pc(now)}%;--tick:${pc(50)}%"><s></s><i></i></div>`;
}
// Ein neuer Punktestand: die Änderung ("−60") verschmilzt mit der alten Zahl (data-alt), die dann mitzählt
const zahl = (now, delta) => !delta ? `${now}` :
  `<span class="lstand"><em class="melt${delta > 0 ? " plus" : ""}">${delta > 0 ? "+" : "−"}${Math.abs(delta)}</em><span class="lzahl" data-alt="${now - delta}">${now}</span></span>`;
function countDown(el, after) {
  const to = +el.textContent, from = +el.dataset.alt, dur = 600;
  el.textContent = from;
  flights.push(setTimeout(() => {
    const start = performance.now();
    const step = now => {
      const k = Math.min(1, (now - start) / dur);
      el.textContent = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, after));
}
function duel(id, round) {
  const el = $(id);
  el.classList.toggle("hidden", st.settings.mode !== "team");
  if (st.settings.mode !== "team") return;
  el.innerHTML = [0, 1].map(t => {
    const now = st.teamHp[t], dmg = round?.loser === t ? round.dmg : 0;
    return `<div class="t${t}"><span>${TEAMS[t]}</span><b>${zahl(now, -dmg)}</b>${meter(now, now + dmg)}</div>`;
  }).join("");
}

// Beim ersten Zeigen einer Auflösung zählen die geänderten Stände mit (die Zeiten passen zu "schmelzen" in index.html)
let flown = "", flights = [];
function count() {
  flights.forEach(clearTimeout); flights = [];
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rows = [...$("lRows").children];
  // Wie bei Kahoot: erst die alte Reihenfolge zeigen, Punkte zählen, dann rutscht jede Zeile auf ihren neuen Platz
  const first = () => rows[0]?.classList.add("first");
  if (still) return first();
  for (const el of $("lreveal").querySelectorAll(".lzahl")) countDown(el, 1400);
  const gap = parseFloat(getComputedStyle($("lRows")).rowGap) || 0, alt = [...rows].sort((a, b) => a.dataset.old - b.dataset.old);
  let y = rows[0]?.offsetTop || 0;
  for (const li of alt) {
    const dy = y - li.offsetTop, i = rows.indexOf(li), platz = li.querySelector(".pl");
    y += li.offsetHeight + gap;
    platz.textContent = +li.dataset.old + 1;
    flights.push(setTimeout(() => { platz.textContent = i + 1; }, MOVE_AT + 300));
    if (!dy) continue;
    const up = dy > 0, mitte = `translateY(${dy / 2}px) scale(${up ? 1.05 : .97})`;
    li.style.zIndex = up ? 2 : 1;   // wer aufsteigt, zieht vorne vorbei
    li.animate([{ transform: `translateY(${dy}px)` }, { transform: `translateY(${dy}px)`, offset: MOVE_AT / (MOVE_AT + 800), easing: "cubic-bezier(.6,0,.3,1.2)" },
      { transform: mitte, offset: (MOVE_AT + 400) / (MOVE_AT + 800) }, { transform: "none" }], { duration: MOVE_AT + 800, fill: "backwards" });
  }
  flights.push(setTimeout(first, MOVE_AT + 750));
}
const MOVE_AT = 2200;   // nach Verschmelzen und Zählen

// Eine Zeile je Spieler (im Team-Modus je Team): neuer Stand, Stand davor und alter Platz
function board() {
  const mode = st.settings.mode;
  if (mode === "team") {
    const mein = st.players.find(p => p.id === st.me)?.team;
    const teams = [0, 1].map(t => {
      const now = st.teamHp[t], dmg = st.teamRound?.loser === t ? st.teamRound.dmg : 0;
      return { t, now, vorher: now + dmg, me: t === mein, cls: "t" + t, name: TEAMS[t], stand: zahl(now, -dmg), bar: meter(now, now + dmg),
        sub: `<small>${st.players.filter(p => p.team === t && !p.left).map(p => p.id === st.me ? "Du" : esc(p.name)).join(", ")}</small>` };
    });
    const alt = [...teams].sort((a, b) => b.vorher - a.vorher || a.t - b.t);
    return teams.sort((a, b) => b.now - a.now || a.t - b.t).map(x => ({ ...x, old: alt.indexOf(x) }));
  }
  const rows = st.round.map(r => ({ r, p: st.players.find(p => p.id === r.id) })).filter(x => x.p);
  // Der Stand vor diesem Song, für die alte Reihenfolge
  const vorher = ({ r, p }) => ({ ...p, score: p.score - r.pts, hits: p.hits - (r.stage >= 0), hp: p.hp + (r.dmg || 0), lives: p.lives - (r.d || 0),
    out: r.out ? false : p.out, outAt: r.out ? null : p.outAt });
  const alt = [...rows].sort((a, b) => cmp(vorher(a), vorher(b)) || st.players.indexOf(a.p) - st.players.indexOf(b.p));
  return [...rows].sort((a, b) => cmp(a.p, b.p) || b.r.pts - a.r.pts).map(x => {
    const { r, p } = x;
    return { id: p.id, old: alt.indexOf(x), me: p.id === st.me, cls: "",
      name: `${dot(p)}${p.id === st.me ? "Du" : esc(p.name)}${r.out ? '<span class="lraus">raus</span>' : ""}`,
      stand: mode === "marathon" ? livesHtml(p.lives, r.d || 0) : mode === "hp" ? zahl(p.hp, -(r.dmg || 0)) : zahl(p.score, r.pts),
      bar: mode === "hp" ? meter(p.hp, p.hp + (r.dmg || 0)) : "", sub: "" };
  });
}

let revealSig = "";
function reveal() {
  OW.stop(); playing = null; pending = null;
  open_("lreveal"); head();
  const mode = st.settings.mode, x = st.songs[st.idx], mine = st.round.find(r => r.id === st.me);
  const won = mine?.stage >= 0;
  $("lResTitle").textContent = !mine ? "Aufgelöst" : won ? ["Sofort erkannt!", "Stark!", "Gut gehört!", "Knapp!", "Gerade noch!"][mine.stage] : "Nicht erkannt";
  $("lResTitle").classList.toggle("miss", !!mine && !won);
  $("lResSong").textContent = x.title; $("lResArtist").textContent = x.artist;
  const link = x.link || "https://music.apple.com/de/search?term=" + encodeURIComponent(x.artist + " " + x.title);
  $("lResCredit").innerHTML = `Hörprobe bereitgestellt von iTunes. <a href="${esc(link)}" target="_blank" rel="noopener">Bei Apple Music anhören</a>`;

  const html = board().map((z, i) =>
    `<li style="--i:${z.old}" data-old="${z.old}" data-id="${z.id || ""}" class="${z.me ? "me " : ""}${z.cls}"><span class="pl">${i + 1}</span>` +
    `<div class="wer"><span>${z.name}</span>${z.sub}${z.bar}</div><b>${z.stand}</b></li>`).join("");
  // Nur bei Änderungen neu zeichnen, sonst läuft die Animation bei jeder Meldung von vorn
  // Der Verbindungspunkt zählt nicht: wackelt bei jemandem das Netz, soll die Animation nicht abbrechen
  const sig = st.idx + "|" + html.replace(/<i class="ldot[^>]*><\/i>/g, "") + "|" + st.teamHp;
  if (sig !== revealSig) {
    revealSig = sig;
    const round = st.code + "|" + st.idx, fresh = flown !== round;
    $("lreveal").classList.toggle("lauf", fresh);
    $("lRows").innerHTML = html;
    // Ab fünf Zeilen wird alles so bemessen, dass die ganze Rangliste auf den Bildschirm passt
    const n = $("lRows").children.length;
    $("lRows").style.setProperty("--n", n);
    $("lreveal").classList.toggle("viele", n > 4);
    if (fresh) { flown = round; $("lToast").classList.remove("on"); count(); }   // der Hinweis von eben würde nur verdecken
    else $("lRows").firstElementChild?.classList.add("first");
  }
  for (const li of $("lRows").children) {
    const p = st.players.find(p => p.id === li.dataset.id), el = li.querySelector(".ldot");
    if (p && el) el.outerHTML = dot(p);
  }
  $("lNext").classList.toggle("hidden", !isHost());
  $("lNext").textContent = st.last ? "Ergebnis ansehen" : "Nächster Song";
  tick();
}

// Die Rangfolge: Platz 1 zuerst. Wonach sortiert wird, hängt vom Modus ab; größer ist besser, Stelle für Stelle
function cmp(a, b) {
  const mode = st.settings.mode, by = p => {
    const dabei = +!(p.out || p.left);
    return mode === "hp" ? [dabei, p.out ? 0 : p.hp, p.outAt ?? -1, p.score]
      : mode === "ko" ? [dabei, p.outAt ?? -1, p.score, p.hits]
      : mode === "marathon" ? [dabei, p.out ? 0 : p.lives, p.outAt ?? -1, p.hits]
      : [p.score, p.hits];
  };
  const x = by(a), y = by(b), i = x.findIndex((v, i) => v !== y[i]);
  return i < 0 ? 0 : y[i] - x[i];
}

function ending() {
  OW.stop(); playing = null; pending = null; forget(Infinity); starting = false; revealSig = "";
  open_("lend"); head();
  const mode = st.settings.mode, team = mode === "team";
  duel("lDuelE", null);
  let rank, win;
  if (team) {
    const there = t => st.players.some(p => p.team === t && !p.left), [a, b] = st.teamHp;
    const winner = !there(0) ? 1 : !there(1) ? 0 : a === b ? null : a > b ? 0 : 1;
    rank = [...st.players].sort((a, b) => (winner === null ? a.team - b.team : (a.team !== winner) - (b.team !== winner)) || b.score - a.score);
    win = winner === null ? "Unentschieden" : `${TEAMS[winner]} gewinnt`;
  } else {
    rank = [...st.players].sort(cmp);
    const tie = rank[1] && !cmp(rank[0], rank[1]);
    win = tie ? "Unentschieden" : rank[0].id === st.me ? "Du gewinnst" : `${rank[0].name} gewinnt`;
  }
  $("lWin").textContent = win;
  $("lRank").innerHTML = rank.map((p, i) => {
    const value = mode === "hp" ? `${p.hp}<em>Leben</em>` : mode === "marathon" ? `${p.hits}<em>erkannt</em>` : p.score;
    const sub = p.out && p.outAt != null ? `<small>raus bei Song ${p.outAt + 1}</small>` : "";
    return `<li class="${p.out ? "out " : ""}${tclass(p)}"><span>${i + 1}</span>${dot(p)}<span class="wer">${p.id === st.me ? "Du" : esc(p.name)}${sub}</span><b>${value}</b></li>`;
  }).join("");
  $("lAgain").classList.toggle("hidden", !isHost());
}

// Countdown-Zahl und Zeitbalken laufen zwischen den Nachrichten weiter
function tick() {
  if (!st) return;
  const left = Math.max(0, deadline - Date.now());
  if (st.phase === "countdown") { $("lNum").className = "lbig"; $("lNum").textContent = Math.min(3, Math.max(1, Math.ceil(left / 1000))); }
  else if (st.phase === "loading") { $("lNum").className = "lbig small"; $("lNum").textContent = "Lädt…"; }
  else if (st.phase === "guess") {
    $("lBar").style.transform = `scaleX(${Math.min(1, left / (st.settings.time * 1000))})`;
    $("lLeft").textContent = Math.ceil(left / 1000) + " s";
  }
  else if (st.phase === "reveal") $("lRevBar").style.transform = `scaleX(${Math.min(1, left / 10000)})`;
}

/* ---------- Einstellungsfenster ---------- */
function settingsFor(v) {
  const pl = v.genre.startsWith("pl:");
  const label = v.genre === OW.ALL_PL ? "Alle Playlists"
    : pl ? OW.playlists().find(p => "pl:" + p.id === v.genre)?.name
    : OW.BASE_GENRES.find(g => g[0] === v.genre)?.[1];
  const s = { ...v, genre: label ? v.genre : "alle", label: label || "Alle", pl: pl && !!label };
  // Classic: nicht mehr Songs, als die Playlist hat
  if (s.pl && s.mode === "classic") {
    const size = OW.poolSize(s.genre);
    if (size < s.count) s.count = [...COUNTS].reverse().find(n => n <= size) || COUNTS[0];
  }
  return s;
}
// list: [Wert, Beschriftung, gesperrt]
function chips(id, list, on, pick) {
  const el = $(id), sig = JSON.stringify(list.map(x => [x[0], x[1]]));
  // Knöpfe nur neu bauen, wenn sich die Auswahlmöglichkeiten ändern, sonst zeichnen sich alle Kringel neu
  if (el.dataset.sig !== sig) {
    el.dataset.sig = sig;
    el.innerHTML = list.map(([v, name]) => `<button type="button" data-id="${esc(String(v))}">${esc(name)}</button>`).join("");
  }
  [...el.children].forEach((b, i) => { b.setAttribute("aria-pressed", list[i][0] === on); b.disabled = !!list[i][2]; });
  el.onclick = e => {
    const b = e.target.closest("button"); if (!b) return;
    const v = list.find(x => String(x[0]) === b.dataset.id)[0];
    pick(v);
  };
}
let draft = null;
function change(key, value) {
  draft = settingsFor({ ...draft, [key]: value });
  send({ type: "settings", settings: draft });
  drawSettings();
}
function drawSettings() {
  const d = draft, pl = d.genre.startsWith("pl:"), hp = d.mode === "hp" || d.mode === "team";
  const pls = OW.playlists(), size = pl ? OW.poolSize(d.genre) : Infinity;
  const set = key => v => change(key, v);
  chips("lModes", MODES, d.mode, set("mode"));
  chips("lGenres", OW.BASE_GENRES, d.genre, set("genre"));
  $("lPlRow").classList.toggle("hidden", !pls.length);
  chips("lPls", [...pls.map(p => ["pl:" + p.id, p.name]), ...(pls.length > 1 ? [[OW.ALL_PL, "Alle Playlists"]] : [])], d.genre, set("genre"));
  $("lLevelRow").classList.toggle("hidden", pl);
  chips("lLevels", OW.LEVELS.map(l => [l[0], l[1]]), d.level, set("level"));
  $("lCountRow").classList.toggle("hidden", d.mode !== "classic");
  chips("lCounts", COUNTS.map(n => [n, String(n), n > size]), d.count, set("count"));
  $("lHpRow").classList.toggle("hidden", !hp); $("lMultRow").classList.toggle("hidden", !hp);
  if (!hpHeld) setHp(d.hp, !$("lSet").open);   // beim Ziehen nicht dazwischenfunken
  chips("lMults", [[true, "An"], [false, "Aus"]], d.mult, set("mult"));
  chips("lTimes", [30, 60, 90].map(n => [n, n + " s"]), d.time, set("time"));
  chips("lRests", [[10, "10 s"], [20, "20 s"], [0, "Aus"]], d.rest, set("rest"));
  chips("lMaxs", [2, 3, 4].map(n => [n, secs(n)]), d.max, set("max"));
}
// Start-Leben: der Griff folgt frei dem Finger und rastet erst beim Loslassen auf 50er-Schritte ein.
// Die Zahl läuft dem Wert weich hinterher
let hpHeld = false, hpShown = 300, hpGoal = 300, hpTick = 0, hpSnap = 0;
const hpStep = v => Math.min(1000, Math.max(100, Math.round(v / 50) * 50));
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const hpFill = () => $("lHp").style.setProperty("--p", ($("lHp").value - 100) / 900);
function hpNumber(goal, instant) {
  hpGoal = goal;
  if (instant || still()) { cancelAnimationFrame(hpTick); hpTick = 0; $("lHpOut").textContent = hpShown = goal; return; }
  let last = performance.now();
  const step = now => {
    hpShown += (hpGoal - hpShown) * (1 - Math.exp(-(now - last) / 55)); last = now;
    if (Math.abs(hpGoal - hpShown) < 1) hpShown = hpGoal;
    $("lHpOut").textContent = Math.round(hpShown);
    hpTick = hpShown === hpGoal ? 0 : requestAnimationFrame(step);
  };
  if (!hpTick) hpTick = requestAnimationFrame(step);
}
function setHp(v, instant) {
  cancelAnimationFrame(hpSnap);
  $("lHp").value = v; hpFill(); hpNumber(v, instant);
}
// Vom losgelassenen Punkt sanft in die Raste gleiten
function hpRelease() {
  const from = +$("lHp").value, to = hpStep(from), start = performance.now();
  cancelAnimationFrame(hpSnap);
  hpHeld = true; hpNumber(to); change("hp", to);
  const glide = now => {
    const k = still() ? 1 : Math.min(1, (now - start) / 160);
    $("lHp").value = from + (to - from) * (1 - (1 - k) ** 3); hpFill();
    if (k < 1) hpSnap = requestAnimationFrame(glide); else hpHeld = false;
  };
  glide(start);
}
$("lHp").oninput = () => { cancelAnimationFrame(hpSnap); hpHeld = true; hpFill(); hpNumber(hpStep($("lHp").value)); };
$("lHp").onchange = hpRelease;
$("lHp").onpointercancel = () => { hpHeld && hpRelease(); };
$("lHp").onkeydown = e => {   // Pfeiltasten gehen weiter in 50er-Schritten
  const d = { ArrowLeft: -50, ArrowDown: -50, ArrowRight: 50, ArrowUp: 50, PageDown: -100, PageUp: 100, Home: -900, End: 900 }[e.key];
  if (!d) return;
  e.preventDefault(); const v = hpStep(hpGoal + d); setHp(v); change("hp", v);
};

/* ---------- Knöpfe ---------- */
$("lCreate").onclick = () => withName(() => enter(randomCode(), true));
$("lJoinForm").onsubmit = e => {
  e.preventDefault();
  const c = $("lCodeIn").value.trim().toUpperCase();
  if (!/^[A-HJKMNP-Z2-9]{4}$/.test(c)) return note("Der Code hat 4 Zeichen."), shake();
  withName(() => enter(c, false));
};
$("lSetBtn").onclick = () => { draft = { ...st.settings }; drawSettings(); $("lSet").querySelector("details").open = false; $("lSet").showModal(); $("lSet").focus(); };
$("lSetOk").onclick = () => $("lSet").close();
const onRow = e => {
  if (e.target.closest("[data-rename]")) return rename();
  const m = e.target.closest("[data-menu]");
  if (m) { menu = menu === m.dataset.menu ? null : m.dataset.menu; return teams(); }
  const h = e.target.closest("[data-host]"), k = e.target.closest("[data-kick]"), t = e.target.closest("[data-team]");
  if (h && !starting) send({ type: "host", id: h.dataset.host });
  if (k && !starting) send({ type: "kick", id: k.dataset.kick });
  if (t) { menu = null; send({ type: "team", id: t.dataset.team, team: 1 - st.players.find(p => p.id === t.dataset.team).team }); }
};
$("lPlayers").onclick = $("lTeams").onclick = onRow;
$("lShuffle").onclick = () => send({ type: "shuffle" });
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
  let f;
  do {   // ändert der Host währenddessen die Einstellungen, gilt die neue Suche
    f = getFeed(); f.show = label; if (f.ready.length) label(f.ready.length);
    await fill(f, OW.MIN_SONGS);
    // Apple macht Pause: kurz warten und weitersuchen
    if (!f.done && f.ready.length < OW.MIN_SONGS && feed === f) await new Promise(r => setTimeout(r, 3000));
  } while (here() && (f !== getFeed() || (!f.done && f.ready.length < OW.MIN_SONGS)));
  starting = false; f.show = null;
  if (!here()) return code === mine && st?.phase === "lobby" && room();
  const classic = st.settings.mode === "classic";
  if (f.ready.length < (classic ? OW.MIN_SONGS : 3)) {
    feed = null; room(); return say(classic && st.settings.pl ? "Classic geht ab 5 Songs in der Playlist." : "Zu wenige Songs gefunden.");
  }
  sent = f.ready.splice(0, 24);
  send({ type: "start", songs: sent, more: !f.done || f.ready.length > 0 });
  room();
};
$("lAbort").onclick = () => { $("lAbortDlg").showModal(); $("lAbortDlg").focus(); };
$("lAbortYes").onclick = () => { send({ type: "abort" }); $("lAbortDlg").close(); };
$("lNext").onclick = () => send({ type: "next" });
$("lAgain").onclick = () => send({ type: "again" });
document.querySelectorAll("[data-leave]").forEach(b => { b.onclick = () => leave(); });
OW.onQuit = () => leave();
OW.onStep = (marks, heard) => { if (st?.phase === "guess") send({ type: "step", idx: st.idx, marks, heard }); };
OW.onFinish = (stage, tries) => {
  if (!st || st.phase !== "guess") return;
  pending = { key: key(st.idx), stage, tries };
  send({ type: "done", idx: st.idx, stage, tries });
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
  if (link || last) OW.setWho("zusammen");            // wer über einen Link kommt, sieht gleich die Lobby-Seite
  if (last) enter(last, false);                       // Seite neu geladen: zurück in die Lobby
  else if (link && /^[A-HJKMNP-Z2-9]{4}$/.test(link)) { $("lCodeIn").value = link; withName(() => enter(link, false)); }
}
if (!OFF) {
  document.querySelector(".lbox").classList.remove("hidden");
  $("who").classList.remove("hidden"); OW.setWho();
  if ($("startBtn").disabled) OW.ready = ready; else ready();
}
}
