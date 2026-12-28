import { lookup, norm } from './wiki.js';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = n => n === 0 ? 'Free' : '$' + (+n).toFixed(2);
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('gd-' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('gd-' + k, JSON.stringify(v)); } catch { } };
const day = t => new Date(t * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const CS = 'https://www.cheapshark.com/api/1.0/';
// Inside a claude.ai artifact the browser blocks outside images, video and requests, so the page uses its bundled copy.
const BOXED = !!window.claude || /claudeusercontent|claude\.ai/.test(location.host);

const covers = {}; // bundled copy only: game id to picture
let games = [], stores = {}, built = 0, shown = 40, live = load('live', {}), mine = load('mine', {}), steam = load('steam', { id: '', apps: {}, names: {} }), extra = load('extra', []);
const FRESH = { sort: 'top', genre: '', age: '', dev: '', store: '', max: '', score: '', hide: false };
let f = { ...FRESH, ...load('filters', {}) };

// ---------- per-game facts ----------
const offers = g => [...(g.offers || [])].sort((a, b) => a.p - b.p);
const best = g => offers(g)[0];
const off = o => o && o.r > o.p ? Math.round((1 - o.p / o.r) * 100) : 0;
const endsAt = g => { const o = (g.offers || []).find(x => x.s === '1'); return g.end && g.end * 1000 > Date.now() && o && off(o) ? g.end : 0; };
function rating(g) {
  const w = g.scores || [], list = w.filter(s => s.site !== 'Metacritic'), m = g.mc || w.find(s => s.site === 'Metacritic')?.pct;
  if (m) list.unshift({ site: 'Metacritic', pct: +m, raw: m + '/100', url: g.mcUrl });
  const press = list.filter(s => !s.rec && s.site !== 'Metacritic');
  const critics = m ? +m : press.length ? press.reduce((a, s) => a + s.pct, 0) / press.length : 0;
  if (g.sp) list.unshift({ site: 'Steam players', pct: +g.sp, raw: g.sp + '% liked it', url: `https://store.steampowered.com/app/${g.id}/#app_reviews_hash` });
  const both = [critics, +g.sp || 0].filter(Boolean);
  return { list, critics: Math.round(critics), all: both.length ? Math.round(both.reduce((a, b) => a + b) / both.length) : 0 };
}
const soon = g => g.rel * 1000 > Date.now();
const ageOf = g => g.age ?? null;
const ageText = g => ageOf(g) == null ? 'Not listed' : g.age ? `${g.age}+` : 'All ages';
function status(g) { const m = mine[g.id] || {}, a = steam.apps[g.id]; return { own: m.own ?? !!a?.o, played: m.played ?? !!a?.m, want: m.want ?? !!a?.w, love: !!m.love, mins: a?.m || 0 }; }
const statusText = g => { const s = status(g); return s.played ? 'Played' + (s.mins ? ` ${Math.round(s.mins / 6) / 10} h` : '') : s.own ? 'Owned' : s.love ? 'Saved' : s.want ? 'Wishlist' : ''; };
function relevance(g, q) {
  const n = norm(q), t = norm(g.title); if (!n) return 1;
  if (t === n) return 100; if (t.startsWith(n)) return 80; if (t.includes(n)) return 60;
  if ([g.dev, g.pub].flat().some(d => norm(d).includes(n))) return 40;
  if ((g.genres || []).concat(g.tags || []).some(d => norm(d) === n)) return 30;
  const w = q.toLowerCase().split(/\s+/).filter(x => x.length > 2);
  return w.length > 1 && w.every(x => t.includes(norm(x))) ? 50 : 0;
}
function similar(g) {
  const set = new Set([...(g.tags || []), ...(g.genres || [])]);
  return games.filter(x => x !== g && !x.lite).map(x => { let n = new Set([...(x.tags || []), ...(x.genres || [])].filter(t => set.has(t))).size; if ((x.dev || []).some(d => (g.dev || []).includes(d))) n += 5; if (norm(x.title).slice(0, 6) === norm(g.title).slice(0, 6)) n += 6; return [n, x]; }).filter(x => x[0] > 1).sort((a, b) => b[0] - a[0]).slice(0, 6).map(x => x[1]);
}

// ---------- drawing ----------
const pic = (g, cls = 'cover') => { const u = BOXED ? covers[g.id] : g.img; return u ? `<img class="${cls}" src="${esc(u)}" alt="${esc(g.title)}" loading="lazy" data-t="${esc(g.title)}">` : `<span class="cover">${esc(g.title)}</span>`; };
document.addEventListener('error', e => { const i = e.target; if (i.tagName === 'IMG' && i.dataset.t != null) { const s = document.createElement('span'); s.className = i.className; s.textContent = i.dataset.t; i.replaceWith(s); } }, true);
const money = o => o ? `<b>${usd(o.p)}</b>${off(o) ? `<s>${usd(o.r)}</s><span class="off">-${off(o)}%</span>` : ''}` : '<b>No price</b>';
function item(g) {
  const o = best(g), r = rating(g).all, e = endsAt(g), st = statusText(g);
  return `<a class="item" href="#g-${esc(g.id)}"><div class="pics">${pic(g)}${st ? `<span class="tag">${esc(st)}</span>` : ''}</div><div><h3>${esc(g.title)}</h3><p>${esc([(g.dev || [])[0], g.rel ? (soon(g) ? 'out ' + day(g.rel) : new Date(g.rel * 1000).getFullYear()) : ''].filter(Boolean).join(', '))}</p><div class="money">${money(o)}${r ? `<span class="score" aria-label="Score ${r} out of 100">${r}</span>` : ''}</div><p>${o ? 'at ' + esc(stores[o.s] || 'shop') : ''}${e ? (o.s === '1' ? `, ends ${left(e)}` : `. Steam sale ends ${left(e)}`) : ''}</p></div></a>`;
}
function left(t) { const h = (t * 1000 - Date.now()) / 36e5; return h < 1 ? 'within the hour' : h < 48 ? `in ${Math.floor(h)} h` : `in ${Math.floor(h / 24)} days`; }
const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));
const SORTS = { top: 'Best deals', rel: 'Title match', new: 'Newest', off: 'Biggest discount', low: 'Lowest price', score: 'Highest score', end: 'Ending soonest', title: 'Title A to Z', genre: 'Genre', age: 'Age rating', dev: 'Developer' };
function sorted(list, q) {
  const v = { top: g => -(off(best(g)) + rating(g).all * 1.2), new: g => soon(g) ? 0 : -(g.rel || 0), off: g => -off(best(g)), low: g => best(g)?.p ?? 1e9, score: g => -rating(g).all - (rating(g).critics ? 100 : 0), end: g => endsAt(g) || 1e12, title: g => g.title.toLowerCase(), genre: g => g.genres?.[0] || '~', age: g => ageOf(g) ?? 99, dev: g => (g.dev?.[0] || '~').toLowerCase() }[f.sort];
  const cmp = (a, b) => { const x = v(a), y = v(b); return typeof x === 'string' ? x.localeCompare(y) : x - y; };
  if (f.sort === 'rel' || (q && f.sort === 'top')) return list.sort((a, b) => relevance(b, q) - relevance(a, q) || a.title.localeCompare(b.title));
  return list.sort((a, b) => cmp(a, b) || a.title.localeCompare(b.title));
}
function matches(q) {
  const list = games.filter(g => (q ? relevance(g, q) : !g.lite) && (!f.genre || g.genres?.includes(f.genre)) && (!f.age || (ageOf(g) != null && g.age <= +f.age)) && (!f.dev || g.dev?.includes(f.dev)) && (!f.store || g.offers?.some(o => o.s === f.store)) && (!f.max || (best(g)?.p ?? 1e9) <= +f.max) && (!f.score || rating(g).all >= +f.score) && (!f.hide || !status(g).own && !status(g).played));
  return sorted(list, q);
}
const active = () => ['genre', 'age', 'dev', 'store', 'max', 'score', 'hide'].filter(k => f[k]).length;
let view = 'deals', shared = null, searching = false;
function draw() {
  const q = $('#q').value.trim(), m = $('#main');
  document.querySelectorAll('#tabs a').forEach(a => a.hash === '#' + view ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  if (view === 'mine' && !q) return drawMine(m);
  if (view === 'bundles' && !q) return drawBundles(m);
  if (shared && !q) { const l = shared.map(byId).filter(Boolean); m.innerHTML = `<div class="in"><div class="panel"><h2>Games shared with you</h2><p>${l.length} ${l.length === 1 ? 'game' : 'games'} from a shared list.</p></div><div class="list">${l.map(item).join('')}</div></div>`; return; }
  const list = matches(q), genres = uniq(games.flatMap(g => g.lite ? [] : g.genres || []));
  const hot = q || active() || f.sort !== 'top' ? [] : list.filter(g => off(best(g)) >= 40).slice(0, 8);
  const x = m.querySelector('.chips')?.scrollLeft || 0;
  m.innerHTML = `${hot.length ? `<section class="hero" aria-label="Top deals"><div class="reel">${hot.map(g => { const o = best(g); return `<a href="#g-${esc(g.id)}">${pic(g)}<span class="stick">-${off(o)}%<small>${usd(o.p)}</small></span><h2>${esc(g.title)}</h2><p>${usd(o.p)} at ${esc(stores[o.s])}, was ${usd(o.r)}</p></a>`; }).join('')}</div></section>` : ''}
  <div class="in"><div class="chips" role="group" aria-label="Genre">${['', ...genres].map(g => `<button class="chip" data-genre="${esc(g)}" aria-pressed="${f.genre === g}">${esc(g || 'All games')}</button>`).join('')}</div>
  <div class="row tools"><span>${list.length} ${list.length === 1 ? 'game' : 'games'}</span><div class="row"><select id="sort" aria-label="Sort by">${Object.entries(SORTS).map(([k, t]) => `<option value="${k}" ${k === f.sort ? 'selected' : ''}>${t}</option>`).join('')}</select><button class="btn" data-do="filters">Filters${active() ? ` (${active()})` : ''}</button></div></div>
  <div class="list">${list.slice(0, shown).map(item).join('')}</div>
  ${list.length > shown ? '<button class="btn more" data-do="more">Show more games</button>' : ''}
  ${searching ? '<p class="empty">Searching every shop…</p>' : !list.length ? `<p class="empty">Nothing matches. ${active() ? '<button class="btn" data-do="reset">Clear filters</button>' : BOXED ? 'This copy only searches its saved catalogue.' : 'Try a shorter title.'}</p>` : ''}</div>`;
  const c = m.querySelector('.chips'); if (c) c.scrollLeft = x;
}
const bundleRow = (b, g) => `<a class="shop" href="${esc(b.url)}" target="_blank" rel="noopener"><span>${esc(b.name)}<small>${b.n ? `${b.n} items, ` : ''}${esc(b.at || 'Steam')}${b.end && b.end * 1000 > Date.now() ? `, ends ${left(b.end)}` : ''}</small></span>${b.r > b.p ? `<span class="off">-${Math.round((1 - b.p / b.r) * 100)}%</span>` : '<span></span>'}<b>${usd(b.p)}</b></a>`;
function drawBundles(m) {
  const by = new Map(); for (const g of games) for (const b of g.bundles || []) { if (!by.has(b.url)) by.set(b.url, { b, gs: [] }); by.get(b.url).gs.push(g); }
  const l = [...by.values()].sort((x, y) => y.gs.length - x.gs.length || (y.b.r - y.b.p) - (x.b.r - x.b.p));
  m.innerHTML = `<div class="in"><div class="panel"><h2>Bundle shops</h2><p>These shops change their game bundles every week or so.</p><div class="row"><a class="btn" href="https://www.humblebundle.com/games" target="_blank" rel="noopener">Humble Bundle</a><a class="btn" href="https://www.fanatical.com/en/bundle/games" target="_blank" rel="noopener">Fanatical</a><a class="btn" href="https://isthereanydeal.com/bundles/" target="_blank" rel="noopener">All current bundles</a></div></div>
  <h2>Steam bundles</h2><p class="note" style="margin:6px 0 12px">Packs that include games from this catalogue.</p><div class="list">${l.slice(0, shown).map(({ b, gs }) => `<div class="item" style="grid-template-columns:110px 1fr"><a href="#g-${esc(gs[0].id)}">${pic(gs[0])}</a><div>${bundleRow(b).replace('class="shop"', 'class="shop" style="border:0;min-height:0"')}</div></div>`).join('') || '<p class="empty">No Steam bundles in the saved catalogue.</p>'}</div>${l.length > shown ? '<button class="btn more" data-do="more">Show more bundles</button>' : ''}</div>`;
}
let list = load('tab', 'love');
const LISTS = { love: 'Saved', want: 'Wishlist', own: 'Owned', played: 'Played' };
function drawMine(m) {
  const l = games.filter(g => status(g)[list]), other = Object.entries(steam.apps).filter(([id, a]) => !byId(id) && a[{ own: 'o', played: 'm', want: 'w' }[list]]);
  const n = Object.keys(steam.apps).length;
  m.innerHTML = `<div class="in"><div class="seg" style="margin-top:18px">${Object.entries(LISTS).map(([k, t]) => `<button class="chip" data-list="${k}" aria-pressed="${k === list}">${t}</button>`).join('')}</div>
  <div class="row tools" style="padding-top:14px"><span>${l.length + other.length} ${l.length + other.length === 1 ? 'game' : 'games'}</span>${l.length ? '<button class="btn" data-do="sharelist">Share list</button>' : ''}</div>
  <div class="list">${l.map(item).join('')}</div>${!l.length && !other.length ? `<p class="empty">Nothing here yet. Open a game and tap ${LISTS[list]}, or add your Steam library below.</p>` : ''}
  ${other.length ? `<h2 style="margin-top:18px">Also in your Steam account</h2><p class="note">Not in this page's catalogue. Links open Steam.</p>${other.slice(0, shown).map(([id, a]) => `<a class="shop" href="https://store.steampowered.com/app/${+id}/" target="_blank" rel="noopener"><span>${esc(steam.names[id] || 'Steam app ' + id)}</span>${BOXED ? '<span></span>' : `<img src="https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/${+id}/header.jpg" alt="" loading="lazy" width="120" data-t="" style="border-radius:5px;display:block">`}<small>${a.m ? Math.round(a.m / 6) / 10 + ' h' : ''}</small></a>`).join('')}${other.length > shown ? '<button class="btn more" data-do="more">Show more</button>' : ''}` : ''}
  <section class="panel"><h2>${n ? `Steam account: ${n} games added` : 'Add your Steam library'}</h2>
  <label class="note" for="sid">Your Steam profile name or ID (optional, for links)</label><input class="field" id="sid" value="${esc(steam.id)}" autocomplete="off" autocapitalize="none">
  <div class="row" id="slinks">${steamLinks()}</div>
  <ol><li>Sign in to Steam in Safari, then open <a href="https://store.steampowered.com/dynamicstore/userdata/" target="_blank" rel="noopener">your Steam data page</a>. It lists what you own and your wishlist.</li><li>Select all, copy, and paste it here.</li></ol>
  <textarea id="paste" aria-label="Steam data" placeholder="Paste here"></textarea><div class="row"><button class="btn main" data-do="import">Add games</button>${n ? '<button class="btn" data-do="unlink">Remove Steam games</button>' : ''}</div>
  <p class="note">This data stays on this device. That page has no play times, so mark played games yourself, or paste a GetOwnedGames result from Steam's Web API, which includes them.</p></section></div>`;
}
const steamLinks = () => { if (!steam.id) return ''; const u = 'https://steamcommunity.com/' + (/^\d{17}$/.test(steam.id) ? 'profiles/' : 'id/') + encodeURIComponent(steam.id); return `<a class="btn" href="${u}/games/?tab=all" target="_blank" rel="noopener">Steam library</a><a class="btn" href="${u}/games/?tab=recent" target="_blank" rel="noopener">Recently played</a>`; };
const byId = id => games.find(g => g.id === String(id));
const X = u => `target="_blank" rel="noopener" href="${esc(u)}"`;
function drawGame(g) {
  const os = offers(g), r = rating(g), e = endsAt(g), s = status(g), t = (g.film || [])[0], q = encodeURIComponent(g.title), sim = similar(g), yt = `https://www.youtube.com/results?search_query=${q}+official+trailer`;
  const steamUrl = g.steam === false ? '' : `https://store.steampowered.com/app/${g.id}/`;
  $('#game').innerHTML = `<div class="top"><button class="btn" data-do="close">Close</button><div><button class="round ${g.busy ? 'busy' : ''}" data-do="refreshone" aria-label="Refresh this game"><svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 1 0-2.3 6.3M20 4v7h-7"/></svg></button><button class="round" data-do="share" aria-label="Share this game"><svg viewBox="0 0 24 24"><path d="M12 15V3M8 7l4-4 4 4M5 12v8h14v-8"/></svg></button></div></div>
  <div class="film">${pic(g)}${t && !BOXED ? '<button class="play" data-do="play" aria-label="Play trailer"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg></button>' : ''}</div>
  <div class="body"><section><h2 class="lead">${esc(g.title)}</h2>${g.desc ? `<p>${esc(g.desc)}</p>` : ''}<div class="row">${t && BOXED && steamUrl ? `<a class="btn main" ${X(steamUrl)}>Trailer on Steam</a>` : ''}<a class="btn" ${X(yt)}>${t ? 'More trailers' : 'Trailer on YouTube'}</a>${steamUrl ? `<a class="btn" ${X(steamUrl)}>Steam page</a>` : ''}</div>
  <div class="seg">${Object.entries({ love: 'Save', want: 'Wishlist', own: 'Owned', played: 'Played' }).map(([k, x]) => `<button class="chip" data-mark="${k}" aria-pressed="${s[k]}">${x}</button>`).join('')}</div></section>
  <section><h2>Prices</h2>${e ? `<p><strong>Steam offer ends ${left(e)}</strong>, ${new Date(e * 1000).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</p>` : ''}
  <div>${os.map((o, i) => `<a class="shop ${i ? '' : 'best'}" ${X(o.s === '1' && steamUrl ? steamUrl : `https://www.cheapshark.com/redirect?dealID=${o.id}`)}><span>${esc(stores[o.s] || 'Shop')}${off(o) ? `<small>was ${usd(o.r)}</small>` : ''}</span>${off(o) ? `<span class="off">-${off(o)}%</span>` : '<span></span>'}<b>${usd(o.p)}</b></a>`).join('') || '<p>No shop price found.</p>'}</div>
  ${g.low ? `<p>Lowest ever: <strong>${usd(g.low.p)}</strong> on ${day(g.low.d)}${os[0] && os[0].p <= g.low.p ? '. Today matches it.' : ''}</p>` : ''}
  ${steamUrl ? `<div class="row"><a class="btn" ${X(`https://gg.deals/steam/app/${g.id}/`)}>CD key prices on gg.deals</a><a class="btn" ${X(`https://isthereanydeal.com/steam/app/${g.id}/`)}>Price history</a></div>` : ''}
  <p class="note">US dollars, checked ${new Date(g.t || built).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}. Shops confirm the final price. Only Steam publishes an end time.</p></section>
  <section><h2>Scores</h2>${r.all ? `<div class="row"><span class="big">${r.all}</span><span class="note" style="flex:1">${r.critics && g.sp ? `Halfway between critics (${r.critics}) and Steam players (${g.sp})` : g.sp ? 'From Steam players only' : 'From critics only'}</span></div>` : ''}${r.list.map(x => `<div class="rate"><span>${x.url ? `<a ${X(x.url)}>${esc(x.site)}</a>` : esc(x.site)}</span><i><u style="width:${x.pct}%"></u></i><span>${esc(x.raw)}</span></div>`).join('') || '<p>No scores found yet. Try the refresh button.</p>'}
  ${g.sn ? `<p class="note">${(+g.sn).toLocaleString()} Steam reviews.${g.wiki ? ' ' : ''}${g.wiki ? `Press scores from <a ${X('https://en.wikipedia.org/wiki/' + encodeURIComponent(g.wiki))}>Wikipedia</a>.` : ''}</p>` : ''}</section>
  <section><h2>About</h2><dl class="facts"><dt>Genre</dt><dd>${esc((g.genres || []).join(', ') || 'Not listed')}</dd><dt>Age rating</dt><dd>${ageText(g)}${g.board ? ` (${esc(g.board)})` : ''}${g.warn ? `<br><span class="note">${esc(g.warn)}</span>` : ''}</dd><dt>Developer</dt><dd>${(g.dev || []).map(d => `<a href="#deals" data-dev="${esc(d)}">${esc(d)}</a>`).join(', ') || 'Not listed'}</dd><dt>Publisher</dt><dd>${esc((g.pub || []).join(', ') || 'Not listed')}</dd><dt>${soon(g) ? 'Releases' : 'Released'}</dt><dd>${g.rel ? day(g.rel) : 'Not listed'}</dd></dl></section>
  ${g.bundles?.length ? `<section><h2>Bundles and editions</h2><div>${g.bundles.map(b => bundleRow(b)).join('')}</div></section>` : ''}
  ${sim.length ? `<section><h2>Similar games</h2><div>${sim.map(item).join('')}</div></section>` : ''}</div>`;
}
function drawFilters() {
  const src = games.filter(g => !g.lite), opt = (k, any, rows) => `<select id="f-${k}" name="${k}"><option value="">${any}</option>${rows.map(([v, t]) => `<option value="${esc(v)}" ${String(f[k]) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`, same = a => a.map(x => [x, x]);
  $('#filters').innerHTML = `<form method="dialog"><h2>Filters</h2><label>Genre${opt('genre', 'Any genre', same(uniq(src.flatMap(g => g.genres || []))))}</label><label>Suitable for age${opt('age', 'Any age', [[0, 'All ages'], [6, 'Age 6'], [10, 'Age 10'], [13, 'Age 13'], [16, 'Age 16'], [17, 'Age 17']])}</label><label>Developer studio${opt('dev', 'Any studio', same(uniq(src.flatMap(g => g.dev || []))))}</label><label>Shop${opt('store', 'Any shop', uniq(src.flatMap(g => (g.offers || []).map(o => stores[o.s]))).map(n => [Object.keys(stores).find(k => stores[k] === n), n]))}</label><label>Price${opt('max', 'Any price', [5, 10, 20, 30, 50].map(n => [n, `Up to $${n}`]))}</label><label>Score${opt('score', 'Any score', [90, 80, 70, 60].map(n => [n, `${n} or higher`]))}</label><label class="check"><input type="checkbox" id="f-hide" name="hide" ${f.hide ? 'checked' : ''}>Hide games I own or played</label><div class="row"><button class="btn main" style="flex:1">Show games</button><button class="btn" type="button" data-do="reset">Clear</button></div></form>`;
}

// ---------- live data ----------
const toastBox = $('#toast'); let toastT; const toast = s => { const t = toastBox, d = document.querySelector('dialog[open]'); (d || document.body).append(t); t.textContent = s; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500); };
async function api(path) { const r = await fetch(CS + path); if (r.status === 429) throw new Error('The price service asked us to slow down. Try again in a minute.'); if (!r.ok) throw new Error('The price service is not answering. Showing saved prices.'); return r.json(); }
function setPrices(g, d) { g.offers = d.deals.map(o => ({ s: o.storeID, id: o.dealID, p: +o.price, r: +o.retailPrice })); g.low = { p: +d.cheapestPriceEver.price, d: d.cheapestPriceEver.date }; g.t = Date.now(); live[g.id] = { offers: g.offers, low: g.low, t: g.t, ...(g.liveInfo ? { info: g.liveInfo } : {}) }; }
const why = e => e instanceof TypeError ? 'No connection to the price service. Showing saved prices.' : e.message;
async function refreshAll() {
  if (BOXED) return toast('Live prices are blocked in this copy. They work once it is on GitHub Pages.');
  const b = $('#refresh'); if (b.classList.contains('busy')) return; b.classList.add('busy');
  const todo = games.filter(g => g.cs); let done = 0;
  try {
    for (let i = 0; i < todo.length; i += 25) { const part = todo.slice(i, i + 25), d = await api('games?ids=' + part.map(g => g.cs).join(',')); for (const g of part) if (d[g.cs]) { setPrices(g, d[g.cs]); done++; } $('#status').textContent = `Checking prices: ${Math.min(i + 25, todo.length)} of ${todo.length}`; }
    toast(`${done} prices updated`);
  } catch (e) { toast(why(e)); }
  save('live', live); b.classList.remove('busy'); stamp(); draw();
}
async function refreshOne(g) {
  if (BOXED) return toast('Live prices are blocked in this copy. They work once it is on GitHub Pages.');
  if (g.busy) return; g.busy = true; drawIf(g); let err = '', noScores = false;
  await Promise.all([
    (async () => { if (g.cs) setPrices(g, await api('games?id=' + g.cs)); })().catch(e => err = why(e)),
    (async () => { if (g.steam === false) return; const d = (await api('deals?steamAppID=' + g.id))[0]; if (d) { g.liveInfo = { ...g.liveInfo, mc: +d.metacriticScore || g.mc, mcUrl: d.metacriticLink ? 'https://www.metacritic.com' + d.metacriticLink : g.mcUrl, sp: g.sp || +d.steamRatingPercent, sn: g.sn || +d.steamRatingCount, rel: g.rel || +d.releaseDate || undefined }; Object.assign(g, g.liveInfo); } })().catch(() => { }),
    (async () => { const w = await lookup(g.title); if (w) { g.liveInfo = { ...g.liveInfo, ...(w.scores.length ? { scores: w.scores, wiki: w.title } : {}), ...(g.dev?.length ? {} : { dev: w.dev }), ...(g.genres?.length ? {} : { genres: w.genres }) }; Object.assign(g, g.liveInfo); } })().catch(() => { noScores = true; })
  ]);
  if (live[g.id]) { live[g.id].info = g.liveInfo; save('live', live); }
  g.busy = false; keepExtra(); drawIf(g); draw(); toast(err || (noScores ? 'Prices updated. Press scores are busy, so try those again in a minute.' : 'Prices and scores updated'));
}
const drawIf = g => { const d = $('#game'); if (d.open && current === g) { const y = d.scrollTop; if (!d.querySelector('video')) { drawGame(g); d.scrollTop = y; } else d.querySelector('[data-do=refreshone]').classList.toggle('busy', !!g.busy); } };
const keepExtra = () => { extra = games.filter(g => g.lite && (mine[g.id] || current === g)).slice(-60).map(({ busy, ...g }) => g); save('extra', extra); };
let sT, sN = 0;
function search() {
  shown = 40; const q = $('#q').value.trim(), n = ++sN; clearTimeout(sT); searching = !BOXED && q.length > 2; draw();
  if (searching) sT = setTimeout(async () => {
    try {
      const rows = await api('games?limit=30&title=' + encodeURIComponent(q)); if (n !== sN) return;
      for (const r of rows) { const id = r.steamAppID || 'c' + r.gameID; if (byId(id)) continue; games.push({ id: String(id), cs: r.gameID, title: r.external, img: r.thumb, lite: true, steam: !!r.steamAppID, offers: [{ s: '', id: r.cheapestDealID, p: +r.cheapest, r: +r.cheapest }] }); }
    } catch (e) { if (n === sN) toast(why(e)); }
    if (n === sN) { searching = false; draw(); }
  }, 450);
}

// ---------- steam, sharing ----------
function importSteam(text) {
  let d; try { d = JSON.parse(text.trim()); } catch { return toast('That text is not complete. Copy the whole Steam page and try again.'); }
  const apps = {}, nm = {};
  if (Array.isArray(d.rgOwnedApps)) { d.rgOwnedApps.forEach(i => (apps[+i] ??= {}).o = 1); (Array.isArray(d.rgWishlist) ? d.rgWishlist : Object.keys(d.rgWishlist || {})).forEach(i => (apps[+i] ??= {}).w = 1); }
  else if (Array.isArray(d.response?.games)) d.response.games.forEach(g => { apps[+g.appid] = { o: 1, m: +g.playtime_forever || 0 }; if (g.name) nm[+g.appid] = g.name; });
  else return toast('No games found in that text.');
  const n = Object.keys(apps).length; if (!n) return toast('Steam sent an empty list. Sign in to Steam first, then copy again.');
  for (const i in apps) steam.apps[i] = { ...steam.apps[i], ...apps[i] }; Object.assign(steam.names, nm);
  save('steam', steam); list = 'own'; draw(); toast(`${n} Steam games added`);
}
async function share(title, hash, fallback) {
  const url = BOXED ? fallback : location.href.split('#')[0] + hash;
  if (navigator.share && !BOXED) try { return await navigator.share({ title, text: title, url }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(`${title} ${url}`); toast('Link copied'); } catch { toast(url); }
}
async function play(g) {
  const t = g.film[0], v = document.createElement('video'); v.controls = v.playsInline = true; v.autoplay = true; if (g.img) v.poster = g.img;
  $('#game .film').replaceChildren(v);
  const fail = () => { if (v.isConnected) { v.remove(); $('#game .film').innerHTML = pic(g); toast('The trailer would not play. Use the YouTube button.'); } };
  v.addEventListener('error', fail, { once: true });
  if (!t.hls || !v.canPlayType('application/vnd.apple.mpegurl')) {
    if (t.mp4) { v.src = t.mp4; return; }
    try { const { default: Hls } = await import('https://cdn.jsdelivr.net/npm/hls.js@1.5.17/+esm'); if (Hls.isSupported()) { const h = new Hls(); h.on(Hls.Events.ERROR, (_, d) => d.fatal && fail()); h.loadSource(t.hls); h.attachMedia(v); return; } } catch { }
    return fail();
  }
  v.src = t.hls;
}

// ---------- events ----------
let current = null;
function route() {
  const h = location.hash.slice(1), d = $('#game');
  if (h.startsWith('g-')) { const g = byId(h.slice(2)); if (g) { current = g; drawGame(g); if (!d.open) d.showModal(); d.scrollTop = 0; if (g.lite && !g.t) refreshOne(g); return; } toast('That game is not in this catalogue. Search for its title.'); }
  current = null; if (d.open) { d.close(); d.innerHTML = ''; }
  const old = view; shared = h.startsWith('list-') ? h.slice(5).split('-') : null; view = ['bundles', 'mine'].includes(h) ? h : 'deals';
  if (view !== old) { shown = 40; scrollTo(0, 0); } draw();
}
const closeGame = () => { location.hash = shared ? 'list-' + shared.join('-') : view; };
const setF = o => { Object.assign(f, o); save('filters', f); shown = 40; draw(); };
document.addEventListener('click', e => {
  const b = e.target.closest('button,a[data-dev]'); if (!b) return; const D = b.dataset, g = current;
  if (D.genre != null) setF({ genre: D.genre });
  if (D.dev) { $('#q').value = ''; setF({ ...FRESH, dev: D.dev }); }
  if (D.list) { list = D.list; save('tab', list); shown = 40; draw(); }
  if (D.mark) { const v = !status(g)[D.mark]; mine[g.id] = { ...mine[g.id], [D.mark]: v }; if (D.mark === 'played' && v) mine[g.id].own = true; save('mine', mine); keepExtra(); drawIf(g); if ($('#game video')) $('#game').querySelectorAll('[data-mark]').forEach(x => x.setAttribute('aria-pressed', status(g)[x.dataset.mark])); draw(); }
  ({ more: () => { shown += 40; draw(); }, filters: () => { drawFilters(); $('#filters').showModal(); }, reset: () => { $('#filters').close(); setF({ ...FRESH }); }, close: closeGame, refreshone: () => refreshOne(g), play: () => play(g), import: () => importSteam($('#paste').value), unlink: () => { steam = { id: steam.id, apps: {}, names: {} }; save('steam', steam); draw(); }, share: () => { const o = best(g); share(`${g.title}${o ? `: ${usd(o.p)}${stores[o.s] ? ' at ' + stores[o.s] : ''}` : ''}`, '#g-' + g.id, `https://store.steampowered.com/app/${g.id}/`); }, sharelist: () => { const l = games.filter(x => status(x)[list] && !x.lite).slice(0, 60); share(`My ${LISTS[list].toLowerCase()} games: ${l.map(x => x.title).join(', ').slice(0, 300)}`, '#list-' + l.map(x => x.id).join('-'), ''); } })[D.do]?.();
});
document.addEventListener('change', e => { if (e.target.id === 'sort') setF({ sort: e.target.value }); if (e.target.id === 'sid') { steam.id = e.target.value.trim().replace(/\/+$/, '').split('/').pop(); save('steam', steam); $('#slinks').innerHTML = steamLinks(); } });
$('#filters').addEventListener('submit', e => { const x = Object.fromEntries(new FormData(e.target)); setF({ ...x, hide: !!x.hide }); });
$('#filters').addEventListener('click', e => { if (e.target.id === 'filters') e.target.close(); });
$('#game').addEventListener('cancel', e => { e.preventDefault(); closeGame(); });
$('#q').addEventListener('input', search);
$('#searchForm').addEventListener('submit', e => { e.preventDefault(); $('#q').blur(); });
$('#refresh').addEventListener('click', refreshAll);
addEventListener('hashchange', route);
const stamp = () => { const t = Math.max(built, ...games.map(g => g.t || 0)); $('#status').textContent = `Prices from ${new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}${BOXED ? ' (saved copy)' : ''}`; };

try {
  const r = await fetch('data/games.json', { cache: 'no-cache' }); if (!r.ok) throw 0; const d = await r.json();
  games = d.games; stores = d.stores; built = d.built;
  for (const x of extra) if (!byId(x.id)) games.push(x);
  for (const g of games) { const l = live[g.id]; if (l && l.t > built) Object.assign(g, l.info || {}, { offers: l.offers, low: l.low, t: l.t }); else delete live[g.id]; }
  stamp(); route();
  if (BOXED) await Promise.all([1, 2, 3, 4].map(async n => {
    const c = await fetch(`data/covers-${n}.json`).then(r => r.json()).catch(() => []);
    for (const { id, jpg } of c) covers[id] = URL.createObjectURL(new Blob([Uint8Array.from(atob(jpg), x => x.charCodeAt(0))], { type: 'image/jpeg' }));
    if (document.activeElement?.tagName !== 'SELECT') draw(); if (current) drawIf(current);
  }));
} catch { $('#main').innerHTML = '<p class="empty in">The game list did not load. Check your connection, then reload the page.</p>'; }
