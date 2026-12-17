// Baut songs.json neu: nach Spotify-Wiedergaben sortiert (kworb.net), mit Genre und iTunes-Hörprobe.
// Quelle 1: kworb "Germany Daily Chart Totals" (Gesamt-Streams in Deutschland, seit 2017)
// Quelle 2: kworb "Most Streamed Songs of All Time" (weltweit, nur für Hip-Hop-Klassiker, die nicht in Quelle 1 stehen)
// Aufruf: node scripts/build-songs.mjs   (Node 20+)
import fs from "node:fs";

const T0 = Date.now(), LOG = [];
const log = (...a) => { const s = ((Date.now() - T0) / 60000).toFixed(1) + " min: " + a.join(" "); LOG.push(s); console.log(s); };
const late = () => Date.now() - T0 > 165 * 60000;   // nach 165 Minuten mit dem Stand abschließen
const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\$/g, "s").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const decode = s => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/g, "'");
const nset = list => new Set(list.map(norm));

// ---------- Künstlerlisten ----------
const DEUTSCHRAP = nset(`Capital Bra|Apache 207|Bonez MC|Luciano|Pashanim|AYLIVA|RAF Camora|Ufo361|Samra|Dardan|Kontra K|Jazeek|RIN|Summer Cem|Bausa|Nimo|Miksu / Macloud|KC Rebell|Sido|Azet|reezy|Shirin David|Loredana|MERO|CRO|Ski Aggu|Zartmann|LACAZETTE|Gzuz|Jamule|Juju|AK AUSSERKONTROLLE|Kollegah|Shindy|01099|Montez|Olexesh|Tream|Eno|Veysel|CAPO|FiNCH|187 Strassenbande|KITSCHKRIEG|FOURTY|YAKARY|MilleniumKid|SDP|Peter Fox|Aymen|Haftbefehl|t-low|Amo|BENNETT|KALIM|Alligatoah|Miami Yacine|Bushido|Farid Bang|Zuna|Sosa La M|Bobby Vandamme|Trettmann|badmómzjay|Pajel|SIRA|CIVO|KASIMIR1441|Kurdo|Fero47|Kool Savas|$OHO BANI|Oimara|HoodBlaq|PA Sports|Yung Yury|SSIO|1986zig|Berq|Kay One|Mert|Monet192|Kianush|Milano|Aymo|Katja Krasavice|makko|THIZZY52|Joker Bra|Bozza|KUMMER|GRiNGO|GReeeN|Marteria|benno!|SXTN|KAMRAD|257ers|KAYEF|BHZ|Jaxomy|BL3SS|Öwnboss|Leon Machère|Chapo102|Fler|Jamal|Eddin|Azzi Memo|Filow|Kalazh44|LIZOT|ZAH1DE|Ramz|Souly|MoTrip|Noizy|Beginner|BLOK3|C ARMA|Lucio101|Dante YN|Culcha Candela|Seeed|Paula Hartmann|Mucco|18 Karat|FAYAN|Genetikk|Moe Phoenix|Sero El Mero|LA Vision|Contec|Yung Hurn|Celo|Samo104|Trailerpark|Casper|Majoe|Ali Bumaye|XATAR|Prinz Pi|Danger Dan|Die Fantastischen Vier|Savas|AZAD|Fard|Nura|badchieff|Hanybal|Sa4|Ali As|Sinan-G|ENNIO|Die Orsons|Mozzik|Udo Lindenberg|Gentleman|Brings`.split("|"));
const US_RAP = nset(`Eminem|Drake|Post Malone|Lil Nas X|Travis Scott|Juice WRLD|Macklemore|The Kid LAROI|Kendrick Lamar|Pop Smoke|XXXTENTACION|Pitbull|Coolio|Future|Metro Boomin|G-Eazy|DJ Khaled|SAINt JHN|Tyga|French Montana|Jack Harlow|24kGoldn|Kanye West|DaBaby|Flo Rida|Dave|6ix9ine|Central Cee|Cardi B|Internet Money|Lil Uzi Vert|Masked Wolf|Lil Peep|Gunna|NF|Roddy Ricch|mgk|Machine Gun Kelly|Nicki Minaj|Desiigner|A$AP Rocky|Lil Wayne|Logic|Arizona Zervas|Powfu|Wiz Khalifa|Don Toliver|21 Savage|A Boogie Wit da Hoodie|Doechii|JAŸ-Z|JAY-Z|Playboi Carti|Migos|50 Cent|Lil Mosey|Rae Sremmurd|Lil Dicky|Fetty Wap|Kodak Black|Mac Miller|Polo G|Lil Tjay|Dr. Dre|Big Shaq|Lil Pump|J. Cole|Young Thug|Megan Thee Stallion|Offset|Lil Baby|Meek Mill|Tory Lanez|Blxst|Yeat|Big Sean|Quavo|YG|Wale|Rich The Kid|Childish Gambino|JID|2Pac|The Notorious B.I.G.|Snoop Dogg|Ice Cube|Nelly|OutKast|Ludacris|Busta Rhymes|DMX|Wu-Tang Clan|Beastie Boys|LL COOL J|Soulja Boy|Lil Jon|House of Pain|Fugees|Waka Flocka Flame|Chief Keef|Akon|Missy Elliott|Tyler, The Creator|Ty Dolla $ign|Ice Spice|Latto|GloRilla|Aitch|Stormzy|Kid Ink|Armani White|Coi Leray|Sheck Wes|BlocBoy JB|Tion Wayne|Mustard|Rod Wave|Lil Durk|Gucci Mane|2 Chainz|Rick Ross|T.I.|Vince Staples|Cypress Hill|Naughty by Nature|A Tribe Called Quest|Public Enemy|Run-DMC|Eve|Mobb Deep|Sean Kingston|Lil Tecca|Juice Wrld|Jack Harlow|Bryson Tiller|Warren G|Nate Dogg|Method Man|Redman|Ghostface Killah|Raekwon|Nas|Big Pun|Fat Joe|Mase|Puff Daddy|Diddy|Ja Rule|Jadakiss|Lloyd Banks|G-Unit|Young Jeezy|Jeezy|Trick Daddy|Three 6 Mafia|Bone Thugs-N-Harmony|Salt-N-Pepa|MC Hammer|Vanilla Ice|Sir Mix-a-Lot|Xzibit|Cam'ron|Lil' Kim|Foxy Brown|Mystikal|Master P|Juvenile|B.o.B|Wyclef Jean|Rakim|Eric B. & Rakim|Gang Starr|De La Soul|Common|Mos Def|Talib Kweli|The Roots|Lupe Fiasco|Chamillionaire|Paul Wall|Ying Yang Twins|Bow Wow|Chingy|Obie Trice|D12|Royce da 5'9\"|Trillville|Petey Pablo|Fabolous|Joe Budden|Game|The Game|Birdman|Ace Hood|Plies|Rick Ross|Maino|Kid Cudi|Big K.R.I.T.|Schoolboy Q|Ab-Soul|Jay Rock|Isaiah Rashad|Earl Sweatshirt|Vince Staples|Denzel Curry|Joey Bada$$|Mac Miller|Russ|Lil Skies|Trippie Redd|Ski Mask The Slump God|Smokepurpp|Lil Xan|Tekashi 6ix9ine|NLE Choppa|Moneybagg Yo|42 Dugg|Pooh Shiesty|Jack Harlow|Baby Keem|Nas|Tyga|Wiz Khalifa|Kid Ink|Fetty Wap|Mike Posner|Chance the Rapper|Logic|Cordae|Lil Yachty|Gucci Mane|Migos|Quavo|Takeoff|Offset|City Girls|Saweetie|Megan Thee Stallion|Cardi B|Nicki Minaj|Doja Cat|Ice Spice|Latto|Flo Rida|Pitbull|Sean Paul|Shaggy|Eve|Missy Elliott|Lil Wayne|2 Chainz|Ty Dolla $ign|Travis Scott|Playboi Carti|Lil Uzi Vert|Future|Young Thug|Gunna|Lil Baby|DaBaby|Roddy Ricch|Polo G|Lil Durk|NBA YoungBoy|Juice WRLD|XXXTENTACION|Pop Smoke|Lil Tjay|Rod Wave|A Boogie Wit da Hoodie|Kodak Black|Lil Pump|Smokepurpp|YG|Kendrick Lamar|J. Cole|Drake|Eminem|Kanye West|Jay-Z|50 Cent|Snoop Dogg|Dr. Dre|Ice Cube|2Pac|The Notorious B.I.G.|DMX|Ludacris|Nelly|T.I.|Akon|OutKast|Busta Rhymes|LL COOL J|Coolio|Beastie Boys|Wu-Tang Clan|Cypress Hill|Run-DMC|Public Enemy|A Tribe Called Quest|House of Pain|Naughty by Nature|Fugees|Lauryn Hill|Lil Jon|Soulja Boy|Waka Flocka Flame|Chief Keef|Lil Mosey|Lil Nas X|Macklemore|Post Malone|Tyler, The Creator|Childish Gambino|Big Sean|Meek Mill|Wale|Machine Gun Kelly|Yelawolf|Eazy-E|N.W.A|Dr. Dre|Too Short|E-40|Mac Dre|Ice-T|Kurtis Blow|Grandmaster Flash|Afrika Bambaataa|Arrested Development|Digable Planets|Cypress Hill|Onyx|Mobb Deep|Dipset|Clipse|Pusha T|Ghostface|GZA|Inspectah Deck|Method Man & Redman|Ol' Dirty Bastard|Craig Mack|Biz Markie|Slick Rick|Big Daddy Kane|KRS-One|Heavy D|Kid 'n Play|Tone Loc|Young MC|Wild Orchid`.split("|"));
const ROCK = nset(`Linkin Park|Nirvana|Journey|Queen|The Police|Kings of Leon|Wir sind Helden|Wheatus|Green Day|Radiohead|AC/DC|Red Hot Chili Peppers|Rammstein|Disturbed|Evanescence|Papa Roach|Electric Callboy|Ghost|Die Ärzte|Kraftklub|Eagles|Fleetwood Mac|Bruce Springsteen|Oasis|Men At Work|Kate Bush|The Outfield|Sportfreunde Stiller|Bonnie Tyler|Depeche Mode|Guns N' Roses|The Rolling Stones|Led Zeppelin|Metallica|Bon Jovi|Foo Fighters|My Chemical Romance|Arctic Monkeys|Pearl Jam|Limp Bizkit|Survivor|Europe|Toto|Scorpions|Dire Straits|Lynyrd Skynyrd|Three Days Grace|The Strokes|Blink-182|Fall Out Boy|Panic! At The Disco|Twenty One Pilots|Måneskin|The Killers|Chuck Berry|Kansas|Foreigner|Boston|Survivor|Billy Joel|Elton John|Phil Collins|Rage Against The Machine|Slipknot|System Of A Down|Korn|Deftones|Avenged Sevenfold|Sum 41|Nickelback|Creed|Seether|Linkin park`.split("|"));
// Diese Künstler kommen nie in die Liste (Kinder, Hörspiele, Weihnachts-Klassiker, Rock/Metal, Schlager/Party, Sonstiges)
const EXCLUDE = nset(`Rolf Zuckowski|Die drei ???|Bibi und Tina|Simone Sommerland|Bibi Blocksberg|Lichterkinder|Pinkfong|Ingo ohne Flamingo|Die Zipfelbuben|Mykola Dmytrovych Leontovych|Band Aid|Band Aid 30|Dean Martin|Frank Sinatra|Nat King Cole|Bobby Helms|Brenda Lee|Andy Williams|Bing Crosby|Perry Como|Burl Ives|Eartha Kitt|Gene Autry|Darlene Love|Cliff Richard|The Ronettes|José Feliciano|Shakin' Stevens|Chris Rea|John Lennon|Paul McCartney|Elvis Presley|Ikke Hüftgold|Roy Bianco|Mickie Krause|DJ Ötzi|Andreas Gabalier|Vanessa Mai|Die Draufgänger|Querbeat|Kasalla|FäaschtBänkler|Münchener Freiheit|Helene Fischer|ABBA|Boney M.|Slade|The Pogues|Depeche Mop|Prince|The Beach Boys|Rod Stewart|Frankie Goes To Hollywood|Peter Schilling|Nena|Alphaville|Ricchi E Poveri|Tom Twers|Arcane|Schubi AKpella|Honk!|Mr. Polska|Glasperlenspiel|Die Prinzen|Bosse|Milky Chance|Savas`.split("|"));
// Songs mit diesen Wörtern im Titel fallen raus
const BAD_TITLE = /remix|mashup|\bmix\b|\bedit\b|sped up|slowed|nightcore|bootleg|\bflip\b|\brework|\blive\b|acoustic|instrumental|karaoke|\bcover\b|piano version|lofi|lo-fi|christmas|weihnacht|xmas|santa|jingle|navidad|\bversion\b|reprise|\bintro\b|\boutro\b|interlude|\bskit\b|\bdemo\b|remaster|radio edit|extended|\bvip\b|\bdub\b|a cappella|acapella|kinderlied|hörspiel|soundtrack|theme from|\bost\b/i;

// ---------- Hilfen ----------
const firstArtist = a => a.split(/, | & | feat\.? | x | \/ /i)[0].trim();
const cleanTitle = t => norm(t.replace(/\(.*?\)|\[.*?\]/g, " ").replace(/ - .*$/, "").replace(/\b(feat|ft)\.?\s.*$/i, ""));
async function getText(url) { const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (ohrwurm songlist builder)" } }); if (!r.ok) throw new Error(url + " " + r.status); return r.text(); }
const num = s => +s.replace(/,/g, "");

// ---------- Quelle 1: Deutschland ----------
const deHtml = await getText("https://kworb.net/spotify/country/de_daily_totals.html");
const artistIds = new Map(), artistSum = new Map();   // normierter Name -> kworb-Künstler-ID bzw. Summe der DE-Streams
const tracks = new Map();   // key -> {artists[], artist, title, score, src}
for (const chunk of deHtml.split("</tr>")) {
  const div = chunk.match(/<div>(.*?)<\/div>/s); if (!div) continue;
  const anchors = [...div[1].matchAll(/<a href="\.\.\/(artist|track)\/[^"]+">(.*?)<\/a>/g)];
  const trackA = anchors.find(a => a[1] === "track"); if (!trackA) continue;
  const artists = anchors.filter(a => a[1] === "artist").map(a => decode(a[2]));
  const title = decode(trackA[2]);
  const tds = [...chunk.matchAll(/<td>([\d,]+)<\/td>/g)]; const total = num(tds[tds.length - 1][1]);
  if (!artists.length) continue;
  const aid = anchors.find(a => a[1] === "artist")[0].match(/artist\/([^"]+)\.html/)[1];
  artistIds.set(norm(artists[0]), aid); artistSum.set(norm(artists[0]), (artistSum.get(norm(artists[0])) || 0) + total);
  const key = norm(artists[0]) + "|" + cleanTitle(title);
  const old = tracks.get(key);
  if (!old || old.score < total) tracks.set(key, { artists, artist: artists.join(", "), title, score: total, src: "de" });
}
// ---------- Quelle 2: weltweit (nur Hip-Hop-Künstler, Streams grob auf Deutschland umgerechnet) ----------
const gHtml = await getText("https://kworb.net/spotify/songs.html");
for (const m of gHtml.matchAll(/<td class="text"><div>(.*?)<\/div><\/td><td>([\d,]+)<\/td>/g)) {
  const txt = decode(m[1]), i = txt.indexOf(" - "); if (i < 0) continue;
  const artistTxt = txt.slice(0, i), title = txt.slice(i + 3);
  const artists = artistTxt.split(/, | & /);
  if (!US_RAP.has(norm(artists[0])) && !US_RAP.has(norm(artistTxt)) && !ROCK.has(norm(artists[0]))) continue;
  const key = norm(artists[0]) + "|" + cleanTitle(title);
  if (!tracks.has(key)) tracks.set(key, { artists: [artistTxt], artist: artistTxt, title, score: num(m[2]) * 0.12, src: "global" });
}

// ---------- Quelle 3: komplette Songlisten der Künstler (weltweite Gesamt-Streams, auf Deutschland umgerechnet) ----------
// Score = größerer Wert aus Deutschland-Streams und 12 % der weltweiten Streams, damit ältere Songs nicht benachteiligt sind.
const wantArtists = new Set([...DEUTSCHRAP, ...US_RAP, ...ROCK]);
[...artistSum].filter(([n]) => !wantArtists.has(n) && !EXCLUDE.has(n)).sort((a, b) => b[1] - a[1]).slice(0, 300).forEach(([n]) => wantArtists.add(n));
const lh = await getText("https://kworb.net/spotify/listeners.html");
const lname = [...lh.matchAll(/<a href="artist\/([^"_]+)_songs\.html">(.*?)<\/a>/g)].map(m => [norm(decode(m[2])), m[1]]);
const displayName = new Map([...lh.matchAll(/<a href="artist\/[^"]+">(.*?)<\/a>/g)].map(m => [norm(decode(m[1])), decode(m[1])]));
lname.forEach(([n, id]) => { if (!artistIds.has(n)) artistIds.set(n, id); });
lname.slice(0, 700).forEach(([n]) => { if (!wantArtists.has(n) && !EXCLUDE.has(n)) wantArtists.add(n); });
let fetched = 0;
for (const n of wantArtists) {
  const aid = artistIds.get(n); if (!aid) continue;
  if (late()) break;
  let html; try { await sleep(700); html = await getText(`https://kworb.net/spotify/artist/${aid}_songs.html`); } catch (e) { continue; }
  const name = [...tracks.values()].find(x => norm(x.artists[0]) === n)?.artists[0] || displayName.get(n) || n;
  for (const m of html.matchAll(/<td class="text"><div><a href="https:\/\/open\.spotify\.com\/track\/[^"]+"[^>]*>(.*?)<\/a><\/div><\/td><td>([\d,]+)<\/td>/g)) {
    const title = decode(m[1]), score = num(m[2]) * 0.12, key = n + "|" + cleanTitle(title);
    const old = tracks.get(key);
    if (old) { if (old.score < score) old.score = score; }
    else if (score >= 3e6) tracks.set(key, { artists: [name], artist: name, title, score, src: "de" });
  }
  fetched++;
}
console.log("Künstlerseiten geladen:", fetched, "Songs gesamt:", tracks.size);
console.log("Songs aus kworb:", tracks.size);

// ---------- Genre vergeben ----------
const dropped = [], unclassified = new Map(), pools = { deutschrap: [], usrap: [], rock: [], pop: [] };
for (const t of tracks.values()) {
  if (BAD_TITLE.test(t.title)) { if (t.score > 4e7) dropped.push(`Titel: ${t.artist} - ${t.title}`); continue; }
  const names = t.artists.map(norm), first = names[0];
  const isDE = names.some(n => DEUTSCHRAP.has(n)), isUS = US_RAP.has(first);
  if (EXCLUDE.has(first)) { if (t.score > 4e7) dropped.push(`Künstler: ${t.artist} - ${t.title}`); continue; }
  if (isDE) pools.deutschrap.push(t);
  else if (isUS) pools.usrap.push(t);
  else if (ROCK.has(first)) pools.rock.push(t);
  else if (t.src === "de") { pools.pop.push(t); if (t.score > 4e7) unclassified.set(t.artists[0], (unclassified.get(t.artists[0]) || 0) + 1); }
}
for (const k in pools) pools[k].sort((a, b) => b.score - a.score);
pools.deutschrap = pools.deutschrap.slice(0, 1500); pools.usrap = pools.usrap.slice(0, 2200); pools.rock = pools.rock.slice(0, 700); pools.pop = pools.pop.slice(0, 1800);
console.log("Kandidaten:", Object.fromEntries(Object.entries(pools).map(([k, v]) => [k, v.length])));

// ---------- iTunes ----------
async function itunes(url) {
  for (let i = 0; i < 5; i++) {
    try {
      const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0" } });
      if (r.ok) return (await r.json()).results || [];
      log("iTunes", r.status, "- warte", 15 * (i + 1), "s");
      await sleep(15000 * (i + 1));
    } catch (e) { await sleep(5000); }
  }
  return null;
}
const cache = new Map();
async function artistSongs(name) {
  const k = norm(name); if (cache.has(k)) return cache.get(k);
  if (late()) return [];
  await sleep(1500);
  const res = await itunes(`https://itunes.apple.com/de/search?entity=song&attribute=artistTerm&limit=200&country=de&term=${encodeURIComponent(name)}`);
  cache.set(k, res || []); return res || [];
}
const BAD_IT = /remix|live|acoustic|instrumental|karaoke|remaster|version|\bedit\b|sped|cover|piano|slowed|mix\b|christmas|weihnacht/i;
function pick(results, t) {
  const want = cleanTitle(t.title), fa = norm(firstArtist(t.artist));
  const ok = results.filter(r => r.kind === "song" && r.trackName && cleanTitle(r.trackName) === want && (norm(r.artistName).includes(fa) || fa.includes(norm(r.artistName))));
  const good = ok.filter(r => !BAD_IT.test(r.trackName) && !BAD_IT.test(r.collectionName || ""));
  const years = (good.length ? good : ok).map(r => +String(r.releaseDate).slice(0, 4)).filter(Boolean);
  const withPrev = good.filter(r => r.previewUrl).sort((a, b) => String(a.releaseDate).localeCompare(String(b.releaseDate)));
  return { r: withPrev[0], year: years.length ? Math.min(...years) : 0 };
}
const matched = [], missing = [];
for (const [pool, list] of Object.entries(pools)) {
  let n = 0;
  for (const t of list) {
    let { r, year } = pick(await artistSongs(firstArtist(t.artist)), t);
    if (!r && !late()) {   // Zweite Chance: gezielte Suche
      await sleep(1500);
      const res = await itunes(`https://itunes.apple.com/de/search?entity=song&limit=15&country=de&term=${encodeURIComponent(firstArtist(t.artist) + " " + t.title.replace(/\(.*?\)/g, ""))}`);
      ({ r, year } = pick(res || [], t));
    }
    if (!r) { missing.push(`${t.artist} - ${t.title}`); continue; }
    matched.push({ t, pool, year, r }); if (++n % 50 === 0) log(pool, n, "Songs gefunden");
  }
}

// ---------- Auswahl pro Genre ----------
const CAP = { hiphop: 600, rap: 800, deutschrap: 800, rock: 450, pop: 1100 }, PER_ARTIST = { hiphop: 12, rap: 12, deutschrap: 14, rock: 10, pop: 12 };
const byGenre = { hiphop: [], rap: [], deutschrap: [], rock: [], pop: [] }, seen = new Set();
for (const m of matched.sort((a, b) => b.t.score - a.t.score)) {
  const genre = m.pool === "usrap" ? (m.year && m.year < 2010 ? "hiphop" : "rap") : m.pool;
  const id = m.r.trackId; if (seen.has(id)) continue;
  const list = byGenre[genre], a = norm(firstArtist(m.t.artist));
  if (list.length >= CAP[genre] || list.filter(x => x.a === a).length >= PER_ARTIST[genre]) continue;
  seen.add(id); list.push({ ...m, genre, a });
}
// Startwert: 0 = jeder kennt es, 1 = kaum jemand (je zur Hälfte Rang im Genre und in der ganzen Liste)
const all = Object.values(byGenre).flat().sort((a, b) => b.t.score - a.t.score);
all.forEach((s, i) => (s.gp = i / (all.length - 1)));
for (const l of Object.values(byGenre)) l.forEach((s, i) => (s.pp = i / (l.length - 1 || 1)));
const rows = Object.values(byGenre).flatMap(l => l.map(s => [
  s.r.trackId, s.r.artistName, s.r.trackName.replace(/\s*\[.*?\]\s*$/, ""), s.genre, s.r.previewUrl,
  (s.r.collectionViewUrl || s.r.trackViewUrl).split("?")[0], +(0.5 * s.gp + 0.5 * s.pp).toFixed(3)]));
// Aufräumen: Fremdschrift raus, "(feat. ...)" aus dem Titel, "featuring" im Künstler zu "&", keine Doppelten
const CJK = /[\u0400-\u04ff\u0600-\u06ff\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/, seenRows = new Set();
const clean = rows.map(r => { r = [...r]; r[1] = r[1].replace(/\s+(featuring|feat\.?|ft\.?)\s+/gi, " & "); r[2] = r[2].replace(/\s*\((bonus track|eurovision[^)]*|laxed - siren beat)\)\s*$/gi, "").replace(/\s*[(\[]\s*(feat|ft|with|featuring)\.?[^)\]]*[)\]]/gi, "").trim(); return r; })
  .filter(r => { if (/bonus beat|\bdemo\b/i.test(r[2])) return false; if (CJK.test(r[1] + r[2])) return false; const k = norm(r[1]) + "|" + norm(r[2]); if (seenRows.has(k)) return false; seenRows.add(k); return true; });
rows.length = 0; rows.push(...clean);
fs.writeFileSync("songs.json", JSON.stringify(rows));

const count = g => byGenre[g].length;
const rep = [
  `# Bericht Songliste (${new Date().toISOString().slice(0, 10)})`,
  `Songs: ${rows.length} (Hip-Hop ${count("hiphop")}, Rap ${count("rap")}, Deutschrap ${count("deutschrap")}, Rock ${count("rock")}, Pop ${count("pop")})`,
  `\n## Pop: Künstler mit Songs über 40 Mio. Streams (Anzahl). Gehören die alle zu Pop?`, [...unclassified].sort((a, b) => b[1] - a[1]).map(([a, n]) => `${a} (${n})`).join(", "),
  `\n## Beliebte Songs, die ausgefiltert wurden`, [...new Set(dropped)].slice(0, 150).join("\n"),
  `\n## Ohne iTunes-Hörprobe gefunden (nicht aufgenommen), Auszug`, missing.slice(0, 150).join("\n"),
  `\n## Ablauf\n` + LOG.join("\n"),
  ...Object.keys(byGenre).map(g => `\n## ${g}: erste 40\n` + byGenre[g].slice(0, 40).map(s => `${s.r.artistName} - ${s.r.trackName} (${Math.round(s.t.score / 1e6)} Mio, ${s.year})`).join("\n")),
];
fs.writeFileSync("scripts/songs-report.md", rep.join("\n"));
console.log(rep.slice(0, 2).join("\n"));
