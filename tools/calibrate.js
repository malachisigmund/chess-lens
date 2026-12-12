// Calibrate the four axes (AXIS_SPEC in src/core2.js) on the masters: every player whose row is known from
// Chess.com's quiz is a labelled example. For each axis, fit the term weights (logistic regression, no intercept,
// each weight kept on the side the spec gives it or at zero, L2-shrunk) so the masters land on their rows' poles.
// usage: node calibrate.js <cache dir>   (cache from validate.js)   prints new weights + leave-one-out accuracy
require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js'); require('../src/core3.js');
const fs = require('fs'), path = require('path'); const C = globalThis.Core;
const dir = process.argv[2] || 'valcache';
const AX = ['attacking', 'emotional', 'intuitive', 'studious'];
const rowsOf = {}; for (const p of C.PERSONALITIES) p.players.forEach(k => (rowsOf[k] = rowsOf[k] || []).push(p));
const players = [];
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json'))) {
  const key = f.replace(/\.json$/, ''); const rows = rowsOf[key]; if (!rows) continue;
  const list = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).map(g => ({ meta: g.meta, evals: g.evals, recs: C.analyseGame({ moves: g.moves, clocks: g.clocks, base: g.meta.base, inc: g.meta.inc }, g.evals) }));
  const A = C.aggregate(list), M = C.metrics(A), CA = C.mistakeCauses(list), SP = C.sacrificeProfile(list);
  const ST = C.styleProfile(M, A, { CA, SP });
  // label per axis: the pole of the player's row(s); dropped when a player's two rows disagree
  const label = AX.map((_, i) => { const s = new Set(rows.map(r => Math.sign(r.ax[i]))); return s.size === 1 ? [...s][0] : 0; });
  players.push({ key, rows: rows.map(r => r.id), ind: ST.ind, label, axv: ST.axv });
}
console.log('players', players.length);
const L2 = +process.env.L2 || 0.3;
function fitAxis(terms, data) {
  const w = terms.map(t => t[1]);
  for (let it = 0; it < 3000; it++) {
    const g = w.map((x, j) => -2 * L2 * (x - 0) / data.length);
    for (const d of data) {
      const s = terms.reduce((a, t, j) => a + w[j] * (d.ind[t[0]] || 0), 0);
      const p = 1 / (1 + Math.exp(-d.y * s));
      terms.forEach((t, j) => { g[j] += (1 - p) * d.y * (d.ind[t[0]] || 0) / data.length; });
    }
    for (let j = 0; j < w.length; j++) { w[j] += 0.05 * g[j]; if (Math.sign(w[j]) !== Math.sign(terms[j][1])) w[j] = 0; }
  }
  return w;
}
const acc = (terms, w, data) => data.filter(d => Math.sign(terms.reduce((a, t, j) => a + w[j] * (d.ind[t[0]] || 0), 0)) === d.y).length;
const out = {};
for (const [i, k] of AX.entries()) {
  const terms = C.AXIS_SPEC[k].terms; const data = players.filter(p => p.label[i]).map(p => ({ key: p.key, ind: p.ind, y: p.label[i] }));
  const before = data.filter(d => Math.sign(d.y) === Math.sign(players.find(p => p.key === d.key).axv[k])).length;
  const w = fitAxis(terms, data); const inS = acc(terms, w, data);
  let loo = 0; for (const d of data) { const rest = data.filter(x => x !== d); const wl = fitAxis(terms, rest); loo += acc(terms, wl, [d]); }
  out[k] = terms.map((t, j) => [t[0], +w[j].toFixed(3)]);
  console.log('\n' + k, 'n', data.length, '| current spec right', before, '| fitted in-sample', inS, '| leave-one-out', loo);
  console.log('  ' + out[k].filter(x => x[1]).map(x => x[0] + ' ' + x[1]).join(', '));
}
fs.writeFileSync(process.env.OUT || 'calibrated.json', JSON.stringify(out, null, 1));
// which row each player lands on with the calibrated weights
let rowHits = 0;
for (const p of players) {
  const v = AX.map(k => Math.tanh(out[k].reduce((a, [key, w]) => a + w * (p.ind[key] || 0), 0)));
  const top = C.rankRows(v)[0].p.id; const ok = p.rows.includes(top); if (ok) rowHits++;
  console.log(p.key.padEnd(16), (ok ? 'OK  ' : '    ') + top.padEnd(13), 'expected', p.rows.join('/'), v.map(x => x.toFixed(2)).join(' '));
}
console.log('players on their own row:', rowHits, 'of', players.length);
