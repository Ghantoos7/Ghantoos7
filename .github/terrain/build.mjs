// Commit terrain: a tiny nightly pipeline.
// extract: daily contribution counts (GitHub GraphQL, HTML fallback)
// transform: weeks x weekdays height map, smoothed, contoured
// load: assets/terrain.svg
import { contours } from 'd3-contour';
import { geoPath, geoIdentity } from 'd3-geo';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LOGIN = process.env.LOGIN || 'Ghantoos7';
const OUT = process.env.OUT || path.join(HERE, '..', '..', 'assets', 'terrain.svg');
const START_YEAR = +(process.env.START_YEAR || 2022);

/* ---------- extract ---------- */
async function viaGraphQL(token) {
  const q = `query($l:String!,$f:DateTime!,$t:DateTime!){user(login:$l){contributionsCollection(from:$f,to:$t){contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}`;
  const days = {};
  const now = new Date();
  for (let y = START_YEAR; y <= now.getUTCFullYear(); y++) {
    const r = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `bearer ${token}`, 'Content-Type': 'application/json', 'User-Agent': 'commit-terrain' },
      body: JSON.stringify({ query: q, variables: { l: LOGIN, f: `${y}-01-01T00:00:00Z`, t: `${y}-12-31T23:59:59Z` } }),
    });
    const j = await r.json();
    if (!j.data || !j.data.user) throw new Error('graphql: ' + JSON.stringify(j.errors || j));
    for (const w of j.data.user.contributionsCollection.contributionCalendar.weeks)
      for (const d of w.contributionDays) days[d.date] = d.contributionCount;
  }
  return days;
}
async function viaHTML() {
  const days = {};
  const now = new Date();
  for (let y = START_YEAR; y <= now.getUTCFullYear(); y++) {
    const h = await (await fetch(`https://github.com/users/${LOGIN}/contributions?from=${y}-01-01&to=${y}-12-31`, { headers: { 'User-Agent': 'commit-terrain' } })).text();
    const ids = {};
    for (const m of h.matchAll(/data-date="(\d{4}-\d\d-\d\d)"[^>]*?id="([^"]+)"|id="([^"]+)"[^>]*?data-date="(\d{4}-\d\d-\d\d)"/g)) ids[m[2] || m[3]] = m[1] || m[4];
    for (const m of h.matchAll(/<tool-tip[^>]*for="([^"]+)"[^>]*>\s*(\d+|No) contribution/g)) if (ids[m[1]]) days[ids[m[1]]] = m[2] === 'No' ? 0 : +m[2];
  }
  if (!Object.keys(days).length) throw new Error('html: no days parsed');
  return days;
}
async function extract() {
  if (process.env.TEST_DATA) return JSON.parse(fs.readFileSync(process.env.TEST_DATA, 'utf8'));
  if (process.env.GITHUB_TOKEN) { try { return await viaGraphQL(process.env.GITHUB_TOKEN); } catch (e) { console.warn(e.message); } }
  return viaHTML();
}

/* ---------- transform ---------- */
const hash = (a, b) => { let h = Math.imul(a * 374761393 + b * 668265263, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
function noise(seed) { const h = (x, y) => hash(x * 7 + seed, y * 13 + seed * 3); const sm = t => t * t * (3 - 2 * t);
  return (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = sm(x - xi), yf = sm(y - yi); const a = h(xi, yi), b = h(xi + 1, yi), c = h(xi, yi + 1), d = h(xi + 1, yi + 1); return a + (b - a) * xf + (c - a) * yf + (a - b - c + d) * xf * yf; }; }
const n1 = noise(5), n2 = noise(9);
const fbm = (x, y) => n1(x, y) * .65 + n2(x * 2.3, y * 2.3) * .35;

function heightMap(days) {
  const dates = Object.keys(days).sort();
  const first = new Date(`${START_YEAR}-01-01T00:00:00Z`);
  first.setUTCDate(first.getUTCDate() - first.getUTCDay());
  const last = new Date(dates.at(-1) + 'T00:00:00Z');
  const nW = Math.ceil((last - first) / 6048e5) + 1;
  const wk = new Float64Array(nW);
  let total = 0;
  for (const [d, c] of Object.entries(days)) {
    const t = new Date(d + 'T00:00:00Z'); if (t < first) continue;
    wk[Math.floor((t - first) / 6048e5)] += c; total += c;
  }
  const lg = Array.from(wk, v => Math.log1p(v));
  const sw = 3.4, r = Math.ceil(sw * 3), sm = new Float64Array(nW);
  for (let w = 0; w < nW; w++) { let s = 0, k = 0; for (let i = -r; i <= r; i++) { const j = w + i; if (j < 0 || j >= nW) continue; const f = Math.exp(-(i * i) / (2 * sw * sw)); s += lg[j] * f; k += f; } sm[w] = s / k; }
  let mx = 0, peak = 0; sm.forEach((v, w) => { if (v > mx) { mx = v; peak = w; } });
  return { sm, mx: mx || 1, nW, first, last, total, peak };
}

/* ---------- load ---------- */
const r1 = v => Math.round(v * 10) / 10;
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function render(H0) {
  const W = 1280, H = 360, top = 54, bot = 44, ph = H - top - bot, st = 4;
  const { sm, mx, nW, first, last, total, peak } = H0;
  const cw = Math.ceil(W / st) + 1, ch = Math.ceil(ph / st) + 1, v = new Float64Array(cw * ch);
  const A = x => { const wf = x * (nW - 1), w0 = Math.floor(wf), w1 = Math.min(nW - 1, w0 + 1), a = wf - w0; return (sm[w0] * (1 - a) + sm[w1] * a) / mx; };
  const yc = x => .52 + .12 * Math.sin(x * 9.5) + .08 * (fbm(x * 6, 3.3) - .5);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) { const x = i * st / W, y = j * st / ph, a = A(x), sg = .13 + .22 * a, dy = y - yc(x);
    v[j * cw + i] = .95 * a * Math.exp(-(dy * dy) / (2 * sg * sg)) + .14 * fbm(x * 11, y * 3.2) + .04 * fbm(x * 40, y * 12); }
  const th = []; for (let t = .06; t < 1.12; t += .045) th.push(+t.toFixed(3));
  const cs = contours().size([cw, ch]).thresholds(th)(v);
  const gp = geoPath(geoIdentity().scale(st)).digits(1);
  let bands = '';
  cs.forEach((c, k) => { const d = gp(c); if (!d) return; const g = Math.round(10 + k * 2.6), b = Math.round(12 + k * 2.9);
    bands += `<path d="${d}" fill="rgb(${g},${g},${b})" stroke="rgba(242,240,236,${k % 4 ? .07 : .14})" stroke-width="${k % 4 ? .8 : 1}"/>`; });
  // one orange iso-line around the busiest stretches
  const hotK = th.findIndex(t => t >= .6), inner = p => p[0] > .5 && p[1] > .5 && p[0] < cw - 1.5 && p[1] < ch - 1.5;
  const segs = []; cs[hotK].coordinates.forEach(poly => poly.forEach(ring => { let cur = []; ring.forEach(p => { if (inner(p)) cur.push(p); else { if (cur.length > 6) segs.push(cur); cur = []; } }); if (cur.length > 6) segs.push(cur); }));
  const iso = segs.map(s => `M${s.map(p => `${r1(p[0] * st)} ${r1(p[1] * st)}`).join('L')}`).join('');
  // peak marker
  const px = peak / (nW - 1) * W, py = (.52 + .12 * Math.sin(peak / (nW - 1) * 9.5) + .08 * (fbm(peak / (nW - 1) * 6, 3.3) - .5)) * ph;
  const pd = new Date(first.getTime() + peak * 6048e5), plabel = `peak · ${MONTH[pd.getUTCMonth()]} ${pd.getUTCFullYear()}`;
  const lx = px > W - 220 ? px - 16 : px + 16, anchor = px > W - 220 ? 'end' : 'start';
  // year ticks
  let ticks = '';
  for (let y = first.getUTCFullYear() + 1; y <= last.getUTCFullYear(); y++) { const x = ((Date.UTC(y, 0, 1) - first) / 6048e5) / (nW - 1) * W;
    if (x < 30 || x > W - 30) continue; ticks += `<line x1="${r1(x)}" y1="${top + ph}" x2="${r1(x)}" y2="${top + ph + 8}" stroke="rgba(242,240,236,.35)"/><text x="${r1(x)}" y="${top + ph + 26}" text-anchor="middle" class="m">${y}</text>`; }
  const updated = new Date().toISOString().slice(0, 10);
  const font = JSON.parse(fs.readFileSync(path.join(HERE, 'font.json'), 'utf8')).mono;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="Commit history since ${START_YEAR} drawn as a contour map, ${total} contributions">
<title>Commit terrain</title>
<style>@font-face{font-family:GM;src:url(data:font/woff2;base64,${font}) format('woff2')}
.m{font:500 13px GM,ui-monospace,monospace;fill:#8a8892;letter-spacing:.6px}.h{font:500 13px GM,ui-monospace,monospace;fill:#f2f0ec;letter-spacing:1.6px}.p{font:500 13px GM,ui-monospace,monospace;fill:#ff6a3d}
.iso{fill:none;stroke:#ff6a3d;stroke-width:2;stroke-linejoin:round;stroke-linecap:round;stroke-dasharray:10 12;animation:f 1.8s linear infinite}
@keyframes f{to{stroke-dashoffset:-44}}.ring{fill:none;stroke:#ff6a3d;stroke-width:1.6;transform-box:fill-box;transform-origin:center;animation:p 2.4s ease-out infinite}
@keyframes p{0%{opacity:.8;transform:scale(1)}100%{opacity:0;transform:scale(2.8)}}@media (prefers-reduced-motion:reduce){.iso,.ring{animation:none}}</style>
<defs><clipPath id="c"><rect width="${W}" height="${H}" rx="16"/></clipPath><clipPath id="pl"><rect y="0" width="${W}" height="${ph}"/></clipPath></defs>
<g clip-path="url(#c)"><rect width="${W}" height="${H}" fill="#09090a"/>
<g transform="translate(0 ${top})"><g clip-path="url(#pl)">${bands}<path d="${iso}" fill="none" stroke="rgba(255,106,61,.3)" stroke-width="2"/><path d="${iso}" class="iso"/></g>
<circle class="ring" cx="${r1(px)}" cy="${r1(py)}" r="7"/><circle cx="${r1(px)}" cy="${r1(py)}" r="6" fill="#09090a" stroke="#ff6a3d" stroke-width="2"/>
<text x="${r1(lx)}" y="${r1(Math.max(14, py - 12))}" text-anchor="${anchor}" class="p" paint-order="stroke" stroke="#09090a" stroke-width="4">${plabel}</text></g>
<text x="32" y="33" class="h">COMMIT TERRAIN</text><text x="${W - 32}" y="33" text-anchor="end" class="m">${total.toLocaleString('en-US')} contributions since ${START_YEAR} · rebuilt ${updated}</text>
${ticks}</g></svg>`;
}

const days = await extract();
const svg = render(heightMap(days));
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, svg);
console.log('wrote', OUT, svg.length, 'bytes');
