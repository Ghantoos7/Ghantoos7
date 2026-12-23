// mart_ghantoos7: KPIs rendered as assets/dashboard.svg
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
  return { repos, stars: repos.reduce((a, r) => a + r.stars, 0) };
}

// LeetCode: official endpoint, then the public card, then the numbers already in the last dashboard
async function leetcode(user, out) {
  const ok = v => v.length === 3 && v.every(Number.isFinite) && v.some(n => n > 0);
  if (!process.env.TEST_REPOS) {
    try {
      const r = await fetch('https://leetcode.com/graphql', { method: 'POST', signal: AbortSignal.timeout(15000),
        headers: { 'Content-Type': 'application/json', Referer: `https://leetcode.com/u/${user}/`, 'User-Agent': 'Mozilla/5.0' },
        body: JSON.stringify({ query: 'query($u:String!){matchedUser(username:$u){submitStatsGlobal{acSubmissionNum{difficulty count}}}}', variables: { u: user } }) });
      const a = (await r.json()).data.matchedUser.submitStatsGlobal.acSubmissionNum;
      const v = ['Easy', 'Medium', 'Hard'].map(d => a.find(x => x.difficulty === d)?.count);
      if (ok(v)) return { v, from: 'leetcode' };
    } catch (e) { console.warn('leetcode:', e.message); }
    try {
      const h = await (await fetch(`https://leetcard.jacoblin.cool/${user}?theme=dark`, { signal: AbortSignal.timeout(15000) })).text();
      const v = ['easy', 'medium', 'hard'].map(d => +(h.match(new RegExp(`id="${d}-solved-count"[^>]*>\\s*(\\d+)`)) || [])[1]);
      if (ok(v)) return { v, from: 'leetcard' };
    } catch (e) { console.warn('leetcard:', e.message); }
  }
  const old = fs.existsSync(out) && fs.readFileSync(out, 'utf8').match(/data-lc="(\d+),(\d+),(\d+)"/);
  return old ? { v: old.slice(1).map(Number), from: 'last run' } : { v: [99, 65, 8], from: 'seed' };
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
  const mo = {}; for (const d of dates) mo[d.slice(0, 7)] = (mo[d.slice(0, 7)] || 0) + days[d];
  const months = Object.entries(mo).sort((a, b) => b[1] - a[1]).slice(0, 5);
  return { total, active: dates.filter(d => days[d]).length, best, top, topN: days[top], wd, yr, langs, repos: src.repos.length, stars: src.stars, months, today };
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const COL = ['#ff6a3d', '#7dd3fc', '#7ee0a1', '#f6c177', '#b4a0ff', '#4a4950'];
function render(m, login) {
  const W = 1280, H = 772, LH = 146, P = 32, G = 16, font = JSON.parse(fs.readFileSync(path.join(HERE, 'font.json'), 'utf8')).font;
  const card = (x, y, w, h) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="14" fill="#141417" stroke="rgba(242,240,236,.08)"/>`;
  const T = (x, y, c, t, a = 'start', o = '') => `<text x="${x}" y="${y}" class="${c}" text-anchor="${a}" ${o}>${t}</text>`;
  let s = '';
  // row 1: KPI tiles
  const kw = (W - 2 * P - 3 * G) / 4, ky = 76, kh = 160;
  const td = new Date(m.top + 'T00:00:00Z');
  const k = [
    ['Contributions', m.total.toLocaleString('en-US'), `across ${m.active} active days`],
    ['Best day', m.topN, `${td.getUTCDate()} ${MON[td.getUTCMonth()]} ${td.getUTCFullYear()}`],
    ['Longest streak', `${m.best}<tspan class="u" dx="8">days</tspan>`, 'without a gap'],
    ['Public repos', m.repos, `${m.stars} stars`],
  ];
  k.forEach(([a, b, c], i) => { const x = P + i * (kw + G);
    s += `<g class="in" style="animation-delay:${i * 60}ms">${card(x, ky, kw, kh)}${T(x + 22, ky + 36, 'l', a)}${T(x + 22, ky + 98, i ? 'n' : 'n o', b)}${T(x + 22, ky + 134, 's', c)}</g>`; });
  // row 2
  const y = ky + kh + G, h = H - y - P - LH - G, w1 = 400, w2 = 440, w3 = W - 2 * P - 2 * G - w1 - w2, x2 = P + w1 + G, x3 = x2 + w2 + G;
  s += card(P, y, w1, h) + T(P + 22, y + 36, 'l', 'Busiest weekday');
  const mx = Math.max(...m.wd) || 1, bw = 34, st = (w1 - 44 - bw) / 6, by = y + h - 50, bh = h - 142;
  m.wd.forEach((v, i) => { const hot = v === mx, z = Math.max(3, v / mx * bh), x = P + 22 + i * st;
    s += `<rect class="bar" style="animation-delay:${i * 45}ms" x="${x.toFixed(1)}" y="${(by - z).toFixed(1)}" width="${bw}" height="${z.toFixed(1)}" rx="5" fill="${hot ? '#ff6a3d' : '#3a3a41'}"/>`
      + T((x + bw / 2).toFixed(1), by + 28, hot ? 's o' : 's', 'MTWTFSS'[i], 'middle') + (hot ? T((x + bw / 2).toFixed(1), (by - z - 12).toFixed(1), 's o', v, 'middle') : ''); });
  // languages
  s += card(x2, y, w2, h) + T(x2 + 22, y + 36, 'l', 'Language mix') + T(x2 + w2 - 22, y + 36, 's', 'by repo', 'end');
  const tops = m.langs.slice(0, 5), rest = 1 - tops.reduce((a, b) => a + b[1], 0), all = rest > .005 ? [...tops, ['Other', rest]] : tops;
  let cx = x2 + 22; const tw = w2 - 44;
  s += `<clipPath id="lb"><rect x="${x2 + 22}" y="${y + 58}" width="${tw}" height="22" rx="7"/></clipPath><g clip-path="url(#lb)"><g class="wipe">`;
  all.forEach(([, v], i) => { s += `<rect x="${cx.toFixed(1)}" y="${y + 58}" width="${(v * tw - 2).toFixed(1)}" height="22" fill="${COL[i]}"/>`; cx += v * tw; }); s += '</g></g>';
  all.forEach(([n, v], i) => { const yy = y + 118 + i * 31; s += `<circle cx="${x2 + 28}" cy="${yy - 6}" r="6" fill="${COL[i]}"/>` + T(x2 + 46, yy, 't', n === 'Jupyter Notebook' ? 'Jupyter' : n) + T(x2 + w2 - 22, yy, 't', Math.round(v * 100) + '%', 'end'); });
  // busiest months
  s += card(x3, y, w3, h) + T(x3 + 22, y + 36, 'l', 'Top months');
  m.months.forEach(([k2, v], i) => { const yy = y + 78 + i * 50, bw2 = (v / m.months[0][1]) * (w3 - 44);
    s += T(x3 + 22, yy, 't', `${MON[+k2.slice(5) - 1]} ${k2.slice(0, 4)}`) + T(x3 + w3 - 22, yy, i ? 't' : 't o', v, 'end')
      + `<rect x="${x3 + 22}" y="${yy + 11}" width="${w3 - 44}" height="8" rx="4" fill="#232327"/><rect class="wipe" style="animation-delay:${i * 50}ms" x="${x3 + 22}" y="${yy + 11}" width="${bw2.toFixed(1)}" height="8" rx="4" fill="${i ? '#5a5962' : '#ff6a3d'}"/>`; });
  // leetcode
  const ly = y + h + G, LW = W - 2 * P, lt = m.lc.reduce((a, b) => a + b, 0), LC = ['#7ee0a1', '#f6c177', '#ff5d5d'], bx = P + 330, bw3 = LW - 330 - 22;
  s += card(P, ly, LW, LH) + T(P + 22, ly + 36, 'l', 'LeetCode') + T(P + 22, ly + 98, 'n', lt) + T(P + 22, ly + 126, 's', 'problems solved')
    + `<clipPath id="lc"><rect x="${bx}" y="${ly + 42}" width="${bw3}" height="22" rx="7"/></clipPath><g clip-path="url(#lc)"><g class="wipe">`;
  let ox = bx; m.lc.forEach((v, i) => { const z = v / lt * bw3; s += `<rect x="${ox.toFixed(1)}" y="${ly + 42}" width="${Math.max(0, z - 2).toFixed(1)}" height="22" fill="${LC[i]}"/>`; ox += z; }); s += '</g></g>';
  m.lc.forEach((v, i) => { const X = bx + i * bw3 / 3; s += `<circle cx="${X + 6}" cy="${ly + 98}" r="6" fill="${LC[i]}"/>` + T(X + 24, ly + 104, 't', `${['Easy', 'Medium', 'Hard'][i]} <tspan fill="#9a98a2" dx="6">${v}</tspan>`); });
  return `<svg data-lc="${m.lc.join(',')}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="GitHub dashboard: ${m.total} contributions, best day ${m.topN}, longest streak ${m.best} days, ${m.repos} public repos, ${lt} LeetCode problems solved">
<title>GitHub dashboard</title><style>@font-face{font-family:AR;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:400 800;font-stretch:100% 125%}
text{font-family:AR,system-ui,sans-serif;font-weight:500}.l{font-size:19px;font-weight:600;fill:#9a98a2}.s{font-size:18px;fill:#9a98a2}.t{font-size:19px;fill:#f2f0ec}.t.o{fill:#ff6a3d}.n{font-size:54px;font-weight:800;font-stretch:125%;letter-spacing:-1.5px;fill:#f2f0ec}.u{font-size:22px;font-weight:500;font-stretch:100%;letter-spacing:0;fill:#9a98a2}.h{font-size:22px;font-weight:700;font-stretch:118%;fill:#f2f0ec}.o{fill:#ff6a3d}
.in{animation:i .35s ease-out backwards}@keyframes i{from{opacity:0;transform:translateY(8px)}}.bar{transform-box:fill-box;transform-origin:bottom;animation:b .4s ease-out backwards}@keyframes b{from{transform:scaleY(0)}}.wipe{transform-box:fill-box;transform-origin:left;animation:w .5s ease-out backwards}@keyframes w{from{transform:scaleX(0)}}
@media (prefers-reduced-motion:reduce){.in,.bar,.wipe{animation:none}}</style>
<rect width="${W}" height="${H}" rx="16" fill="#09090a"/>${T(P, 46, 'h', 'Analytics')}${T(W - P, 46, 's', `2022 to today · refreshed ${m.today}`, 'end')}${s}</svg>`;
}
export async function build({ days, login, startYear, out }) {
  const m = transform(days, await extract(login, startYear), startYear);
  const lc = await leetcode(process.env.LEETCODE || 'ghnatios1', out); m.lc = lc.v;
  fs.writeFileSync(out, render(m, login).replace('2022 to today', `${startYear} to today`));
  console.log('dashboard', JSON.stringify({ total: m.total, best: m.best, top: m.top, months: m.months, leetcode: lc }));
}
