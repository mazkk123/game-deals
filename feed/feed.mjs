// Builds data/games.json from CheapShark, Steam and Wikipedia. Run: node feed/feed.mjs  (Node 20+)
import { readFile, writeFile } from 'node:fs/promises';
import { lookupMany } from '../wiki.js';
const SIZE = 240, UA = { headers: { 'User-Agent': 'GameDealsPage/1.0 (static price page)' } };
const wait = ms => new Promise(r => setTimeout(r, ms));
async function get(url, tries = 4) {
  for (let i = 1; ; i++) {
    const r = await fetch(url, UA).catch(e => ({ ok: false, status: e.message }));
    if (r.ok) return r.json();
    if (i === tries) throw new Error(`${r.status} from ${new URL(url).host}`);
    await wait(4000 * i);
  }
}
const CS = 'https://www.cheapshark.com/api/1.0/';
const out = new URL('../data/games.json', import.meta.url);
const old = await readFile(out, 'utf8').then(JSON.parse).catch(() => ({ games: [] }));

const stores = Object.fromEntries((await get(CS + 'stores')).filter(s => s.isActive).map(s => [s.storeID, s.storeName]));
// Take from several rankings in turn, so the catalogue mixes famous, new and heavily discounted games.
const lists = [];
for (const q of ['sortBy=Reviews&pageNumber=0', 'sortBy=Reviews&pageNumber=1', 'sortBy=Reviews&pageNumber=2', 'sortBy=Metacritic&pageNumber=0', 'sortBy=Metacritic&pageNumber=1', 'sortBy=DealRating&metacritic=75&pageNumber=0', 'sortBy=DealRating&metacritic=75&pageNumber=1', 'sortBy=Release&steamRating=75&pageNumber=0', 'sortBy=Release&steamRating=75&pageNumber=1']) {
  lists.push(await get(`${CS}deals?pageSize=60&onSale=1&${q}`)); await wait(400);
}
const deals = new Map();
for (let i = 0; i < 60; i++) for (const l of lists) { const d = l[i]; if (d?.steamAppID && (+d.steamRatingCount > 400 || +d.metacriticScore) && !deals.has(d.steamAppID) && deals.size < SIZE + 30) deals.set(d.steamAppID, d); }
const ids = [...deals.keys()];

const prices = {};
for (let i = 0; i < ids.length; i += 25) { Object.assign(prices, await get(`${CS}games?ids=${ids.slice(i, i + 25).map(id => deals.get(id).gameID)}`)); await wait(500); }

const tagName = Object.fromEntries((await get('https://store.steampowered.com/tagdata/populartags/english')).map(t => [t.tagid, t.name]));
const GENRES = new Set(['Action', 'Adventure', 'RPG', 'Action RPG', 'JRPG', 'Strategy', 'Simulation', 'Racing', 'Sports', 'Puzzle', 'Platformer', 'Shooter', 'FPS', 'Horror', 'Survival', 'Roguelike', 'Roguelite', 'Fighting', 'Stealth', 'City Builder', 'Visual Novel', 'Metroidvania', 'Souls-like', 'Open World', 'Hack and Slash', 'Tower Defense', 'Point & Click', 'Rhythm', 'Party Game', 'MMORPG', 'Card Game', 'Sandbox', 'Immersive Sim', 'Turn-Based Strategy', 'RTS']);
const ESRB = { ec: 0, e: 0, e10: 10, t: 13, m: 17, ao: 18 };
const steam = {}, german = {};
const items = async (part, country_code, data_request) => (await get('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?input_json=' + encodeURIComponent(JSON.stringify({ ids: part.map(appid => ({ appid: +appid })), context: { language: 'english', country_code }, data_request })))).response.store_items;
for (let i = 0; i < ids.length; i += 50) {
  const part = ids.slice(i, i + 50);
  for (const s of await items(part, 'US', { include_assets: true, include_release: true, include_ratings: true, include_trailers: true, include_basic_info: true, include_all_purchase_options: true, include_reviews: true, include_tag_count: 12 })) if (s.success === 1 && s.visible) steam[s.appid] = s;
  // Few games carry a US rating, so take Germany's (USK, or Steam's own German rating) as the fallback.
  for (const s of await items(part, 'DE', { include_ratings: true })) if (/^\d+$/.test(s.game_rating?.rating)) german[s.appid] = s.game_rating;
}

const cents = x => +x / 100, cdn = 'https://shared.akamai.steamstatic.com/store_item_assets/';
const ends = o => { const e = (o?.active_discounts || []).map(d => d.discount_end_date).filter(Boolean); return e.length ? Math.min(...e) : undefined; };
const games = [];
for (const id of ids) {
  const s = steam[id], d = deals.get(id), p = prices[d.gameID]; if (!s || s.type !== 0 || !p || games.length >= SIZE) continue;
  const tags = (s.tags || []).map(t => tagName[t.tagid]).filter(Boolean), r = s.game_rating, info = s.basic_info || {};
  if ([3, 4].some(x => s.content_descriptorids?.includes(x))) continue; // adults-only sexual content
  const letter = r?.agency === 1 ? r.rating?.toLowerCase() : null, us = letter in ESRB, de = german[id], age = us ? ESRB[letter] : de ? +de.rating : undefined;
  const t = [...(s.trailers?.highlights || [])].sort((a, b) => /launch|release|official/i.test(b.trailer_name) - /launch|release|official/i.test(a.trailer_name))[0];
  const hls = t?.adaptive_trailers?.find(a => a.encoding === 'hls_h264')?.cdn_path;
  const opts = s.purchase_options || [], base = s.best_purchase_option;
  games.push({
    id, cs: d.gameID, title: s.name.replace(/[™®©]/g, ''), desc: info.short_description,
    img: cdn + s.assets.asset_url_format.replace('${FILENAME}', s.assets.header),
    rel: s.release?.steam_release_date || +d.releaseDate || undefined,
    genres: [tags.filter(x => GENRES.has(x)).slice(0, 4), tags.filter(x => /^(Casual|Indie)$/.test(x))].find(x => x.length) || [], tags, dev: (info.developers || []).map(x => x.name), pub: (info.publishers || []).map(x => x.name),
    age, board: us ? 'ESRB ' + letter.toUpperCase() : de ? (de.agency === 4 ? 'USK' : 'Steam Germany') : undefined, warn: r?.descriptors?.join(', ') || undefined,
    film: hls ? [{ name: t.trailer_name, hls: 'https://video.akamai.steamstatic.com/store_trailers/' + hls }] : [],
    mc: +d.metacriticScore || undefined, mcUrl: d.metacriticLink ? 'https://www.metacritic.com' + d.metacriticLink : undefined,
    sp: s.reviews?.summary_filtered?.percent_positive ?? +d.steamRatingPercent, sn: s.reviews?.summary_filtered?.review_count ?? +d.steamRatingCount,
    offers: p.deals.filter(o => stores[o.storeID]).map(o => ({ s: o.storeID, id: o.dealID, p: +o.price, r: +o.retailPrice })),
    low: { p: +p.cheapestPriceEver.price, d: p.cheapestPriceEver.date }, end: ends(base),
    bundles: opts.filter(o => (o.bundleid || o.packageid !== base?.packageid) && o.final_price_in_cents && o.purchase_option_name !== s.name).slice(0, 8).map(o => ({
      name: o.purchase_option_name, url: `https://store.steampowered.com/${o.bundleid ? 'bundle/' + o.bundleid : 'sub/' + o.packageid}/`, p: cents(o.final_price_in_cents), r: cents(o.price_before_bundle_discount || o.original_price_in_cents || o.final_price_in_cents), n: o.included_game_count > 1 ? o.included_game_count : undefined, end: ends(o) }))
  });
}

// Press scores change slowly, so reuse them for two weeks. Ask about 16 games per request.
const past = new Map(old.games.map(g => [g.id, g])), fresh = Date.now() - 14 * 864e5, ask = [];
for (const g of games) { const o = past.get(g.id); if (o?.wt > fresh) Object.assign(g, { wt: o.wt, wiki: o.wiki, scores: o.scores }); else ask.push(g); }
if (games.length < 50) throw new Error(`Only ${games.length} games came back, so the old catalogue was kept.`);
const write = () => writeFile(out, '{"built":' + Date.now() + ',"stores":' + JSON.stringify(stores) + ',"games":[\n' + games.map(g => JSON.stringify(g)).join(',\n') + '\n]}\n');
await write();
let slow = 0; // After nine refusals, stop: the next run asks for the rest.
for (let i = 0; i < ask.length && slow < 9;) {
  const part = ask.slice(i, i + 16);
  try {
    const w = await lookupMany(part.map(g => g.title), UA);
    for (const g of part) { g.wt = Date.now(); if (w[g.title]?.scores.length) { g.scores = w[g.title].scores; g.wiki = w[g.title].title; } }
    i += 16; await wait(2500);
  } catch (e) { slow++; console.log(e.message, 'retry after', e.after); await wait(Math.min(60, e.after || 15) * 1000); }
}
await write();
console.log(`${games.length} games, ${games.filter(g => g.film.length).length} trailers, ${games.filter(g => g.age != null).length} age ratings, ${games.filter(g => g.end).length} end times, ${games.filter(g => g.scores).length} with press scores, ${games.reduce((a, g) => a + g.bundles.length, 0)} bundles`);
