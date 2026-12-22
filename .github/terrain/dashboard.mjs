// mart_ghantoos7: KPIs + data tests, rendered as assets/dashboard.svg
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const HERE = path.dirname(fileURLToPath(import.meta.url));

async function gql(token, query, variables) {
  const r = await fetch('https://api.github.com/graphql', { method: 'POST',
    headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'commit-terrain' }, body: JSON.stringify({ query, variables }) });
  const j = await r.json(); if (!j.data?.user) throw new Error('graphql: ' + JSON.stringify(j.errors || j)); return j.data.user;
}
async function extract(login, startYear) {
  if (process.env.TEST_REPOS) return JSON.parse(fs.readFileSync(process.env.TEST_REPOS, 'utf8'));
  const t = process.env.GITHUB_TOKEN;
  const u = await gql(t, `query($l:String!){user(login:$l){repositories(first:100,privacy:PUBLIC,isFork:false,ownerAffiliations:OWNER){nodes{name stargazerCount languages(first:20){edges{size node{name}}}}}}}`, { l: login });
  const repos = u.repositories.nodes.map(n => ({ name: n.name, stars: n.stargazerCount, langs: Object.fromEntries(n.languages.edges.map(e => [e.node.name, e.size])) }));
  let apiTotal = 0;
  for (let y = startYear; y <= new Date().getUTCFullYear(); y++) {
    const c = await gql(t, `query($l:String!,$f:DateTime!,$t:DateTime!){user(login:$l){contributionsCollection(from:$f,to:$t){contributionCalendar{totalContributions}}}}`, { l: login, f: `${y}-01-01T00:00:00Z`, t: `${y}-12-31T23:59:59Z` });
    apiTotal += c.contributionsCollection.contributionCalendar.totalContributions;
  }
  return { repos, stars: repos.reduce((a, r) => a + r.stars, 0), apiTotal };
}

function transform(days, src, startYear) {
  const today = new Date().toISOString().slice(0, 10);
  const dates = Object.keys(days).filter(d => d >= `${startYear}-01-01` && d <= today).sort();
  const total = dates.reduce((a, d) => a + days[d], 0);
  let best = 0, cur = 0, top = dates[0]; const wd = Array(7).fill(0), yr = {};
  for (const d of dates) { const c = days[d]; cur = c ? cur + 1 : 0; best = Math.max(best, cur); if (c > days[top]) top = d;
    wd[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7] += c; yr[d.slice(0, 4)] = (yr[d.slice(0, 4)] || 0) + c; }
  // every repo counts once, so one big generated file cannot win
  const L = {}; const coded = src.repos.filter(r => Object.keys(r.langs).length);
  for (const r of coded) { const s = Object.values(r.langs).reduce((a, b) => a + b, 0) || 1; for (const [k, v] of Object.entries(r.langs)) L[k] = (L[k] || 0) + v / s / coded.length; }
  const langs = Object.entries(L).sort((a, b) => b[1] - a[1]);
  const span = Math.round((Date.parse(dates.at(-1)) - Date.parse(`${startYear}-01-01`)) / 864e5) + 1;
  const tests = [
    ['one_row_per_day', dates.length === span],
    ['no_negative_counts', dates.every(d => Number.isInteger(days[d]) && days[d] >= 0)],
    ['total_matches_api', total === src.apiTotal],
    ['fresh_within_48h', Date.now() - Date.parse(dates.at(-1)) < 1728e5],
  ];
  return { total, active: dates.filter(d => days[d]).length, best, top, topN: days[top], wd, yr, langs, repos: src.repos.length, stars: src.stars, tests, today };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COL = ['#ff6a3d', '#7dd3fc', '#7ee0a1', '#f6c177', '#b4a0ff', '#4a4950'];
function render(m, login) {
  const W = 1280, H = 610, P = 32, G = 16, font = JSON.parse(fs.readFileSync(path.join(HERE, 'font.json'), 'utf8')).mono;
  const card = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#141417" stroke="rgba(242,240,236,.08)"/>`;
  const T = (x, y, c, t, a = 'start', o = '') => `<text x="${x}" y="${y}" class="${c}" text-anchor="${a}" ${o}>${t}</text>`;
  let s = '';
  // row 1: KPI tiles
  const kw = (W - 2 * P - 3 * G) / 4, ky = 76, kh = 160;
  const td = new Date(m.top + 'T00:00:00Z');
  const k = [
    ['CONTRIBUTIONS', m.total.toLocaleString('en-US'), `across ${m.active} active days`],
    ['BEST DAY', m.topN, `${td.getUTCDate()} ${MON[td.getUTCMonth()]} ${td.getUTCFullYear()}`],
    ['LONGEST STREAK', `${m.best}<tspan class="u" dx="8">days</tspan>`, 'without a gap'],
    ['PUBLIC REPOS', m.repos, `${m.stars} stars`],
  ];
  k.forEach(([a, b, c], i) => { const x = P + i * (kw + G);
    s += `<g class="in" style="animation-delay:${i * 60}ms">${card(x, ky, kw, kh)}${T(x + 22, ky + 36, 'l', a)}${T(x + 22, ky + 98, i ? 'n' : 'n o', b)}${T(x + 22, ky + 134, 's', c)}</g>`; });
  // row 2
  const y = ky + kh + G, h = H - y - P, w1 = 400, w2 = 440, w3 = W - 2 * P - 2 * G - w1 - w2, x2 = P + w1 + G, x3 = x2 + w2 + G;
  s += card(P, y, w1, h) + T(P + 22, y + 36, 'l', 'BUSIEST WEEKDAY');
  const mx = Math.max(...m.wd) || 1, bw = 34, st = (w1 - 44 - bw) / 6, by = y + h - 50, bh = h - 142;
  m.wd.forEach((v, i) => { const hot = v === mx, z = Math.max(3, v / mx * bh), x = P + 22 + i * st;
    s += `<rect class="bar" style="animation-delay:${i * 45}ms" x="${x.toFixed(1)}" y="${(by - z).toFixed(1)}" width="${bw}" height="${z.toFixed(1)}" rx="5" fill="${hot ? '#ff6a3d' : '#3a3a41'}"/>`
      + T((x + bw / 2).toFixed(1), by + 28, hot ? 's o' : 's', 'MTWTFSS'[i], 'middle') + (hot ? T((x + bw / 2).toFixed(1), (by - z - 12).toFixed(1), 's o', v, 'middle') : ''); });
  // languages
  s += card(x2, y, w2, h) + T(x2 + 22, y + 36, 'l', 'LANGUAGE MIX') + T(x2 + w2 - 22, y + 36, 's', 'by repo', 'end');
  const tops = m.langs.slice(0, 5), rest = 1 - tops.reduce((a, b) => a + b[1], 0), all = rest > .005 ? [...tops, ['Other', rest]] : tops;
  let cx = x2 + 22; const tw = w2 - 44;
  s += `<clipPath id="lb"><rect x="${x2 + 22}" y="${y + 58}" width="${tw}" height="22" rx="7"/></clipPath><g clip-path="url(#lb)"><g class="wipe">`;
  all.forEach(([, v], i) => { s += `<rect x="${cx.toFixed(1)}" y="${y + 58}" width="${(v * tw - 2).toFixed(1)}" height="22" fill="${COL[i]}"/>`; cx += v * tw; }); s += '</g></g>';
  all.forEach(([n, v], i) => { const yy = y + 118 + i * 31; s += `<circle cx="${x2 + 28}" cy="${yy - 6}" r="6" fill="${COL[i]}"/>` + T(x2 + 46, yy, 't', n === 'Jupyter Notebook' ? 'Jupyter' : n) + T(x2 + w2 - 22, yy, 't', Math.round(v * 100) + '%', 'end'); });
  // data tests, really executed on this run
  const ok = m.tests.filter(t => t[1]).length, good = ok === m.tests.length;
  s += card(x3, y, w3, h) + T(x3 + 22, y + 36, 'l', 'DATA TESTS') + T(x3 + w3 - 22, y + 36, good ? 's g' : 's r', `${ok}/${m.tests.length} passed`, 'end');
  m.tests.forEach(([n, p], i) => { const yy = y + 86 + i * 44, X = x3 + 24;
    s += `<g class="in" style="animation-delay:${250 + i * 90}ms"><path d="${p ? `M${X} ${yy - 6}l5 6 10 -12` : `M${X} ${yy - 12}l12 12m0 -12l-12 12`}" fill="none" stroke="${p ? '#7ee0a1' : '#ff5d5d'}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>${T(X + 30, yy, 't', n)}</g>`; });
  s += T(x3 + 22, y + h - 26, 's', 'run on every rebuild');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="GitHub dashboard: ${m.total} contributions, best day ${m.topN}, longest streak ${m.best} days, ${m.repos} public repos, ${ok} of ${m.tests.length} data tests passed">
<title>GitHub dashboard</title><style>@font-face{font-family:GM;src:url(data:font/woff2;base64,${font}) format('woff2')}
text{font-family:GM,ui-monospace,monospace;font-weight:500}.l{font-size:17px;letter-spacing:1.4px;fill:#9a98a2}.s{font-size:18px;fill:#9a98a2}.t{font-size:19px;fill:#f2f0ec}.n{font-size:54px;letter-spacing:-2px;fill:#f2f0ec}.u{font-size:22px;letter-spacing:0;fill:#9a98a2}.h{font-size:19px;letter-spacing:1px;fill:#f2f0ec}.o{fill:#ff6a3d}.g{fill:#7ee0a1}.r{fill:#ff5d5d}
.in{animation:i .35s ease-out backwards}@keyframes i{from{opacity:0;transform:translateY(8px)}}.bar{transform-box:fill-box;transform-origin:bottom;animation:b .4s ease-out backwards}@keyframes b{from{transform:scaleY(0)}}.wipe{transform-box:fill-box;transform-origin:left;animation:w .5s ease-out backwards}@keyframes w{from{transform:scaleX(0)}}
@media (prefers-reduced-motion:reduce){.in,.bar,.wipe{animation:none}}</style>
<rect width="${W}" height="${H}" rx="16" fill="#09090a"/>${T(P, 46, 'h', `mart_${login.toLowerCase()}`)}${T(W - P, 46, 's', `2022 to today · refreshed ${m.today}`, 'end')}${s}</svg>`;
}
export async function build({ days, login, startYear, out }) {
  const m = transform(days, await extract(login, startYear), startYear);
  fs.writeFileSync(out, render(m, login).replace('2022 to today', `${startYear} to today`));
  console.log('dashboard', JSON.stringify({ total: m.total, best: m.best, top: m.top, tests: m.tests }));
}
