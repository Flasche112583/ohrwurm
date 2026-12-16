// Baut suggest.json: viele zusätzliche Songs (nur Künstler + Titel), die in der Suche als Ablenkung vorgeschlagen werden, aber nie gespielt.
// Quelle: kworb "Germany Daily Chart Totals" und "Most Streamed Songs of All Time". Keine Remixe/Versionen, keine doppelten Namen.
// Aufruf: node scripts/build-suggest.mjs   (Node 20+, nach scripts/build-songs.mjs)
import fs from "node:fs";
const MAX = 12000;
const norm = s => String(s).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\$/g, "s").replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const decode = s => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&#x27;/g, "'");
const nset = list => new Set(list.map(norm));
const EXCLUDE = nset(`Rolf Zuckowski|Die drei ???|Bibi und Tina|Simone Sommerland|Bibi Blocksberg|Lichterkinder|Pinkfong|Ingo ohne Flamingo|Die Zipfelbuben|Mykola Dmytrovych Leontovych|Band Aid|Band Aid 30|Dean Martin|Frank Sinatra|Nat King Cole|Bobby Helms|Brenda Lee|Andy Williams|Bing Crosby|Perry Como|Burl Ives|Eartha Kitt|Gene Autry|Darlene Love|Cliff Richard|The Ronettes|José Feliciano|Shakin' Stevens|Chris Rea|John Lennon|Paul McCartney|Elvis Presley|Ikke Hüftgold|Roy Bianco|Mickie Krause|DJ Ötzi|Andreas Gabalier|Vanessa Mai|Die Draufgänger|Querbeat|Kasalla|FäaschtBänkler|Münchener Freiheit|Helene Fischer|ABBA|Boney M.|Slade|The Pogues|Depeche Mop|Prince|The Beach Boys|Rod Stewart|Frankie Goes To Hollywood|Peter Schilling|Nena|Alphaville|Ricchi E Poveri|Tom Twers|Arcane|Schubi AKpella|Honk!|Mr. Polska|Glasperlenspiel|Die Prinzen|Bosse|Milky Chance|Savas`.split("|"));
const BAD_TITLE = /remix|mashup|\bmix\b|\bedit\b|sped up|slowed|nightcore|bootleg|\bflip\b|\brework|\blive\b|acoustic|instrumental|karaoke|\bcover\b|piano version|lofi|lo-fi|christmas|weihnacht|xmas|santa|jingle|navidad|\bversion\b|reprise|\bintro\b|\boutro\b|interlude|\bskit\b|\bdemo\b|remaster|radio edit|extended|\bvip\b|\bdub\b|a cappella|acapella|kinderlied|hörspiel|soundtrack|theme from|\bost\b/i;
const firstArtist = a => a.split(/, | & | feat\.? | x | \/ /i)[0].trim();
const cleanTitle = t => norm(t.replace(/\(.*?\)|\[.*?\]/g, " ").replace(/ - .*$/, "").replace(/\b(feat|ft)\.?\s.*$/i, ""));
const getText = async url => { const r = await fetch(url, { headers: { "user-agent": "Mozilla/5.0 (ohrwurm suggest builder)" } }); if (!r.ok) throw new Error(url + " " + r.status); return r.text(); };
const num = s => +s.replace(/,/g, "");
// Zusätzlich: Schlager/Kinder/Weihnachten/Version-Wörter im Titel oder Künstler
const BAD_MORE = /\b(vol\.?|pt\.?|part)\s*\d|\bfrom\s+"|\bsoundtrack\b|\bcommentary\b|\bspeech\b|\bsession\b|\bbonus\b|\bunplugged\b|\bstripped\b|\bclean\b|\bexplicit\b|\bdeluxe\b|\bsped\b|\bspeed\b|\breverb\b|\b8d\b|\bslow\b|\bfast\b|\bacoustic\b|\bversion\b|\bmix\b|\bremix\b|\bedit\b|\blive\b/i;

const existing = new Set(JSON.parse(fs.readFileSync("songs.json", "utf8")).map(r => norm(firstArtist(r[1])) + "|" + cleanTitle(r[2])));
const tracks = new Map();
function add(artistTxt, title, score) {
  if (BAD_TITLE.test(title) || BAD_MORE.test(title)) return;
  const first = firstArtist(artistTxt);
  if (EXCLUDE.has(norm(first)) || EXCLUDE.has(norm(artistTxt))) return;
  const key = norm(first) + "|" + cleanTitle(title);
  if (!cleanTitle(title) || existing.has(key)) return;
  const old = tracks.get(key);
  if (!old || old.score < score) tracks.set(key, { artist: artistTxt, title: title.replace(/\s*\[.*?\]\s*$/, "").replace(/\s*\((feat|ft|with)\.?[^)]*\)\s*$/i, "").trim(), score });
}
const deHtml = await getText("https://kworb.net/spotify/country/de_daily_totals.html");
for (const chunk of deHtml.split("</tr>")) {
  const div = chunk.match(/<div>(.*?)<\/div>/s); if (!div) continue;
  const anchors = [...div[1].matchAll(/<a href="\.\.\/(artist|track)\/[^"]+">(.*?)<\/a>/g)];
  const trackA = anchors.find(a => a[1] === "track"); if (!trackA) continue;
  const artists = anchors.filter(a => a[1] === "artist").map(a => decode(a[2])); if (!artists.length) continue;
  const tds = [...chunk.matchAll(/<td>([\d,]+)<\/td>/g)]; if (!tds.length) continue;
  add(artists.join(", "), decode(trackA[2]), num(tds[tds.length - 1][1]));
}
const gHtml = await getText("https://kworb.net/spotify/songs.html");
for (const m of gHtml.matchAll(/<td class="text"><div>(.*?)<\/div><\/td><td>([\d,]+)<\/td>/g)) {
  const txt = decode(m[1].replace(/<[^>]+>/g, "")), i = txt.indexOf(" - "); if (i < 0) continue;
  add(txt.slice(0, i), txt.slice(i + 3), num(m[2]) * 0.12);
}
const out = [...tracks.values()].sort((a, b) => b.score - a.score).slice(0, MAX).map(t => [t.artist, t.title]);
fs.writeFileSync("suggest.json", JSON.stringify(out));
console.log(out.length, "Vorschläge,", fs.statSync("suggest.json").size, "Bytes");
