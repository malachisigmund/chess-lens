// Fit each grandmaster's layer weights from their real choices among near-equal moves,
// and pick personality-test positions. usage: node fitlayers.js dec0.json dec1.json
require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js'); require('../src/core3.js');
const fs = require('fs'); const C = globalThis.Core; const D = C.DIMS;
const decs = [].concat(...process.argv.slice(2).map(f => JSON.parse(fs.readFileSync(f, 'utf8'))));
console.log('decisions', decs.length);
const rows = []; let t0 = Date.now();
for (const d of decs) {
  const w1 = C.lineWP(d.lines[0]);
  const near = d.lines.filter(l => w1 - C.lineWP(l) <= 3);
  const F0 = C.features(d.fen);
  const cands = [];
  for (const l of near) { const it = C.intents(d.fen, l.u, F0); if (it) cands.push({ u: l.u, x: it.x, loss: w1 - C.lineWP(l), cp: l.cp, mate: l.mate, pv: l.pv }); }
  if (cands.length < 2) continue;
  rows.push({ d, cands, playedIdx: cands.findIndex(c => c.u === d.played), F0 });
}
console.log('rows', rows.length, 'intent secs', Math.round((Date.now() - t0) / 1000));
// scale
const scale = {};
for (const k of D) { const v = rows.flatMap(r => r.cands.map(c => c.x[k])); const m = v.reduce((a, b) => a + b, 0) / v.length; const s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1; scale[k] = [+m.toFixed(4), +s.toFixed(4)]; }
const z = x => Object.fromEntries(D.map(k => [k, (x[k] - scale[k][0]) / scale[k][1]]));
for (const r of rows) for (const c of r.cands) c.z = z(c.x);
// fit per GM: conditional logit with L2
const fitted = {};
const stars = [...new Set(rows.map(r => r.d.star))];
for (const star of stars) {
  const R = rows.filter(r => r.d.star === star && r.playedIdx >= 0);
  const w = Object.fromEntries(D.map(k => [k, 0])); let beta = 0.3;
  const alpha = 0.02, lr = 0.08;
  for (let it = 0; it < 500; it++) {
    const g = Object.fromEntries(D.map(k => [k, -2 * alpha * w[k]])); let gb = 0;
    for (const r of R) {
      const s = r.cands.map(c => D.reduce((a, k) => a + w[k] * c.z[k], 0) - beta * c.loss);
      const mx = Math.max(...s); const e = s.map(v => Math.exp(v - mx)); const Z = e.reduce((a, b) => a + b, 0); const p = e.map(v => v / Z);
      for (const k of D) { let ex = 0; r.cands.forEach((c, i) => ex += p[i] * c.z[k]); g[k] += (r.cands[r.playedIdx].z[k] - ex) / R.length; }
      let exl = 0; r.cands.forEach((c, i) => exl += p[i] * c.loss); gb += (-(r.cands[r.playedIdx].loss) + exl) / R.length;
    }
    for (const k of D) w[k] += lr * g[k]; beta = Math.max(0, beta + lr * gb);
  }
  let hit = 0, best = 0, chance = 0, styleHit = 0, devN = 0, devHit = 0;
  for (const r of R) {
    const st = r.cands.map(c => D.reduce((a, k) => a + w[k] * c.z[k], 0));
    if (st.indexOf(Math.max(...st)) === r.playedIdx) styleHit++;
    if (r.playedIdx !== 0) { devN++; const s2 = st.slice(1); if (s2.indexOf(Math.max(...s2)) + 1 === r.playedIdx) devHit++; }
    const s = r.cands.map(c => D.reduce((a, k) => a + w[k] * c.z[k], 0) - beta * c.loss);
    if (s.indexOf(Math.max(...s)) === r.playedIdx) hit++;
    if (r.playedIdx === 0) best++;
    chance += 1 / r.cands.length;
  }
  // rescale fitted weights to the size of the prior vectors so the two can be blended
  const norm = Math.sqrt(D.reduce((a, k) => a + w[k] ** 2, 0)) || 1;
  const wn = Object.fromEntries(D.map(k => [k, +(w[k] / norm * 1.6).toFixed(3)]));
  fitted[star] = { styleHit: +(styleHit / R.length).toFixed(3), devHit: devN ? +(devHit / devN).toFixed(3) : null, devN, w: wn, raw: Object.fromEntries(D.map(k => [k, +w[k].toFixed(3)])), beta: +beta.toFixed(3), n: R.length, hit: +(hit / R.length).toFixed(3), best: +(best / R.length).toFixed(3), chance: +(chance / R.length).toFixed(3) };
  console.log(star.padEnd(11), 'styleOnly', fitted[star].styleHit, 'whenNotTop', fitted[star].devHit, '/', devN, 'n', R.length, 'hit', fitted[star].hit, 'engineTop', fitted[star].best, 'chance', fitted[star].chance, JSON.stringify(fitted[star].raw));
}
// master average = plain mean of the fitted weights; keep any other keys already in layers.json (e.g. sacRef from sacsum.js)
const avg = Object.fromEntries(D.map(k => [k, +(Object.values(fitted).reduce((a, f) => a + f.w[k], 0) / Object.keys(fitted).length).toFixed(3)]));
const prevLayers = fs.existsSync('layers.json') ? JSON.parse(fs.readFileSync('layers.json', 'utf8')) : {};
fs.writeFileSync('layers.json', JSON.stringify(Object.assign(prevLayers, { scale, fitted, avg })));
// personality-test positions
C.setFitted({ scale, fitted });
const pool = rows.filter(r => {
  const fm = +r.d.fen.split(' ')[5];
  if (fm < 11 || fm > 32) return false;
  const near = r.cands.filter(c => c.loss <= 2.5);
  if (near.length < 3) return false;
  const w1 = C.lineWP(r.d.lines[0]); if (w1 < 35 || w1 > 68) return false;
  const ch = C.load(r.d.fen); if (C.phaseOf(ch, fm) !== 'middlegame') return false;
  const pieces = C.pieceList(ch).filter(p => p.type !== 'p' && p.type !== 'k').length; if (pieces < 9) return false;
  return true;
}).map(r => {
  const near = r.cands.filter(c => c.loss <= 2.5).slice(0, 4);
  const dom = new Set(near.map(c => D.slice().sort((a, b) => c.z[b] - c.z[a])[0]));
  let spread = 0; for (const k of D) { const v = near.map(c => c.z[k]); spread += Math.max(...v) - Math.min(...v); }
  return { r, near, div: dom.size * 2 + spread };
}).sort((a, b) => b.div - a.div);
const chosen = []; const perStar = {}; const games = new Set();
for (const p of pool) {
  const key = p.r.d.gm + p.r.d.opp + p.r.d.year;
  if (games.has(key) || (perStar[p.r.d.star] || 0) >= 3) continue;
  games.add(key); perStar[p.r.d.star] = (perStar[p.r.d.star] || 0) + 1;
  chosen.push(p); if (chosen.length >= 24) break;
}
const test = chosen.map((p, i) => ({ id: 't' + i, fen: p.r.d.fen, gm: p.r.d.gm, opp: p.r.d.opp, year: p.r.d.year, move: p.r.d.move, played: p.r.d.played, star: p.r.d.star,
  cands: p.near.map(c => ({ u: c.u, san: C.sanOf(p.r.d.fen, c.u), cp: c.cp, mate: c.mate, loss: +c.loss.toFixed(2), pv: c.pv, dom: D.slice().sort((a, b) => c.z[b] - c.z[a]).slice(0, 2) })) }));
fs.writeFileSync('testset.json', JSON.stringify(test));
console.log('test positions', test.length, JSON.stringify(perStar));
test.slice(0, 5).forEach(t => console.log(t.star, t.fen, t.cands.map(c => c.san + '[' + c.dom.join('/') + ']').join(' ')));
