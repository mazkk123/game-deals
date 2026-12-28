// Reads review scores and basic facts from a game's Wikipedia article. Used by the page and by feed/feed.mjs.
const SITES = { MC: 'Metacritic', OC: 'OpenCritic', IGN: 'IGN', GSpot: 'GameSpot', EuroG: 'Eurogamer', PCGUS: 'PC Gamer (US)', PCGUK: 'PC Gamer (UK)', PCG: 'PC Gamer', GI: 'Game Informer', GRadar: 'GamesRadar+', Destruct: 'Destructoid', NLife: 'Nintendo Life', PSQ: 'Push Square', Edge: 'Edge', Fam: 'Famitsu', GameRev: 'GameRevolution', VG247: 'VG247', VG: 'VideoGamer', Hard: 'Hardcore Gamer', Giant: 'Giant Bomb', HCG: 'Hardcore Gamer', SN: 'Shacknews', Shack: 'Shacknews', Guard: 'The Guardian', TIME: 'Time', PCW: 'PC World', JXV: 'Jeuxvideo.com', RPS: 'Rock Paper Shotgun', GB: 'Giant Bomb', GT: 'GameTrailers', X360: 'Official Xbox Magazine' };
export const norm = s => (s || '').normalize('NFKD').replace(/\(.*?\)|[™®©]/g, '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '');
// Take the text of one {{template}}, matching nested braces.
function template(t, re) {
  const m = re.exec(t); if (!m) return '';
  let d = 0;
  for (let i = m.index; i < t.length - 1; i++) {
    const p = t.slice(i, i + 2);
    if (p === '{{') { d++; i++; } else if (p === '}}') { d--; i++; if (!d) return t.slice(m.index + 2, i - 1); }
  }
  return '';
}
function fields(body) {
  const out = {}, parts = []; let d = 0, cur = '';
  for (let i = 0; i < body.length; i++) {
    const p = body.slice(i, i + 2);
    if (p === '{{' || p === '[[') { d++; cur += p; i++; } else if (p === '}}' || p === ']]') { d--; cur += p; i++; }
    else if (body[i] === '|' && !d) { parts.push(cur); cur = ''; } else cur += body[i];
  }
  parts.push(cur);
  for (const p of parts.slice(1)) { const k = p.indexOf('='); if (k > 0) out[p.slice(0, k).trim()] = p.slice(k + 1).trim(); }
  return out;
}
const strip = s => s.replace(/<ref[^>]*\/>|<ref[\s\S]*?<\/ref>|<!--[\s\S]*?-->/g, '');
const plain = s => strip(s).replace(/\{\{(?:efn|refn|sfn)[\s\S]*?\}\}/gi, '').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1');
const names = s => plain(s || '').replace(/\{\{\w[\w ]*\|/g, '').replace(/[{}]/g, '').split(/<br\s*\/?>|\||\n\*|,/).map(x => x.replace(/<[^>]+>|'''?|\*/g, '').trim()).filter(x => x && x.length < 40 && !/=/.test(x));
function score(raw) {
  const lines = plain(raw).split(/<br\s*\/?>|\n/).filter(x => /\d|\{\{/.test(x));
  const l = lines.find(x => /\bPC\b/.test(x)) || lines[0]; if (!l) return null;
  let m = /\{\{\s*(?:video game )?rating\s*\|\s*([\d.]+)\s*(?:\|\s*(\d+))?/i.exec(l);
  if (m) { const of = +(m[2] || 5); return { raw: `${m[1]}/${of}`, pct: Math.round(m[1] / of * 100) }; }
  m = /([\d.]+)\s*\/\s*(\d+)/.exec(l); if (m && +m[2]) return { raw: `${m[1]}/${m[2]}`, pct: Math.round(m[1] / m[2] * 100) };
  m = /([\d.]+)\s*%/.exec(l); if (m) return { raw: `${m[1]}%`, pct: Math.round(+m[1]) };
  return null;
}
export function parseArticle(title, text) {
  const info = fields(template(text, /\{\{\s*Infobox video game/i));
  const rev = fields(template(text, /\{\{\s*Video game reviews/i));
  const scores = [];
  for (const [k, name] of Object.entries(SITES)) if (rev[k]) {
    const s = score(rev[k]);
    if (s && s.pct <= 100 && !scores.some(x => x.site === name)) scores.push({ site: name, ...s, ...(k === 'OC' ? { rec: 1, raw: s.pct + '% recommend' } : {}) });
  }
  return { title, scores, dev: names(info.developer).slice(0, 3), genres: names(info.genre).slice(0, 5) };
}
const isGame = t => /\{\{\s*Infobox video game\s*[|\n<]/i.test(t);
const base = t => t.replace(/[™®©]/g, '').replace(/[’]/g, "'").replace(/\s*[-–—:]?\s*(game of the year|goty|definitive|complete|deluxe|ultimate|standard|enhanced|special|gold|premium|legendary|director's cut|remastered)\b.*$/i, '').trim() || t;
const guesses = g => { const b = base(g).replace(/\s[-–—]\s/, ': '), y = /\d$/.test(b) ? [] : [`${b} (video game)`]; return [...new Set([...y, b, g.replace(/[™®©]/g, '').trim()])].filter(t => !/[#<>[\]{}|]/.test(t)); };
// Looks up many games in one request. Returns { title: article or null }.
export async function lookupMany(names, opt = {}) {
  const want = [...new Set(names.flatMap(guesses))].slice(0, 50), pages = {}, moved = {};
  let more = {};
  do {
    const u = 'https://en.wikipedia.org/w/api.php?' + new URLSearchParams({ action: 'query', format: 'json', formatversion: 2, origin: '*', redirects: 1, titles: want.join('|'), prop: 'revisions', rvprop: 'content', rvslots: 'main', ...more });
    const r = await fetch(u, opt); if (!r.ok) throw Object.assign(new Error('Wikipedia answered ' + r.status), { after: +r.headers.get('retry-after') || 0 });
    const d = await r.json(), q = d.query || {};
    for (const m of [...(q.normalized || []), ...(q.redirects || [])]) moved[m.from] = m.to;
    for (const p of q.pages || []) { const t = p.revisions?.[0]?.slots?.main?.content; if (t && isGame(t)) pages[p.title] = t; }
    more = d.continue;
  } while (more);
  const at = t => { for (let i = 0; i < 4 && moved[t]; i++) t = moved[t]; return t; };
  return Object.fromEntries(names.map(n => { const t = guesses(n).map(at).find(t => pages[t]); return [n, t ? parseArticle(t, pages[t]) : null]; }));
}
export const lookup = async name => (await lookupMany([name]))[name];
