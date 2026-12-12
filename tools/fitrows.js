// Fit every personality layer the same way, from its two players' real choices among near-equal moves.
// Each layer = one row of Chess.com's quiz; its players = the current Chess.com exemplar and the 2015 player
// of the same row (see PERSONALITIES in src/core3.js). Every player contributes the same number of decisions.
// A player used by two layers (e.g. Kasparov: Assassin now, Magician's row in 2015) has their games split between them.
// usage: node fitrows.js out-layers.json out-stylepack.json dec*.json
require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js'); require('../src/core3.js');
const fs = require('fs'); const C = globalThis.Core; const D = C.DIMS;
const [outLayers, outPack, ...files] = process.argv.slice(2);
const decs = [].concat(...files.map(f => JSON.parse(fs.readFileSync(f, 'utf8')))).filter((_, i) => i % (+process.env.EVERY || 1) === 0);
const CAP = +process.env.CAP || 600, MIN = +process.env.MIN || 250;
const hash = s => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619); return h >>> 0; };
// which layers use each player, in table order
const uses = {};
for (const p of C.PERSONALITIES) p.players.forEach(k => (uses[k] = uses[k] || []).push(p.id));
// rows: candidates with intents
const rows = [];
for (const d of decs) {
  const w1 = C.lineWP(d.lines[0]);
  const near = d.lines.filter(l => w1 - C.lineWP(l) <= 3);
  const F0 = C.features(d.fen); if (!F0) continue;
  const cands = [];
  for (const l of near) { if (cands.some(c => c.u === l.u)) continue; const it = C.intents(d.fen, l.u, F0); if (it) cands.push({ u: l.u, x: it.x, loss: w1 - C.lineWP(l) }); }
  if (cands.length < 2) continue;
  const playedIdx = cands.findIndex(c => c.u === d.played); if (playedIdx < 0) continue;
  const gameKey = [d.gm, d.opp, d.year, d.event].join('|');
  const list = uses[d.star] || []; if (!list.length) continue;
  const layer = list[hash(gameKey) % list.length];
  const char = C.positionCharacter(d.fen, d.lines.map(l => ({ cp: l.cp, mate: l.mate, pv: l.pv })));
  rows.push({ d, cands, playedIdx, layer, char });
}
console.log('decisions', decs.length, 'usable', rows.length);
const scale = {};
for (const k of D) { const v = rows.flatMap(r => r.cands.map(c => c.x[k])); const m = v.reduce((a, b) => a + b, 0) / v.length; const s = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1; scale[k] = [+m.toFixed(4), +s.toFixed(4)]; }
for (const r of rows) for (const c of r.cands) c.z = Object.fromEntries(D.map(k => [k, (c.x[k] - scale[k][0]) / scale[k][1]]));
// equal samples: the same number of decisions from every player in every layer
const byPL = {};
for (const r of rows) { const key = r.layer + '|' + r.d.star; (byPL[key] = byPL[key] || []).push(r); }
const avail = C.PERSONALITIES.flatMap(p => p.players.map(k => (byPL[p.id + '|' + k] || []).length)).filter(n => n > 0);
const N = Math.max(MIN, Math.min(CAP, Math.min(...avail)));
console.log('per player', N, 'available min', Math.min(...avail), 'max', Math.max(...avail));
let seed = 7; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const sample = (a, n) => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b.slice(0, n); };
function fit(R) {
  const w = Object.fromEntries(D.map(k => [k, 0])); let beta = 0.3; const alpha = 0.02, lr = 0.08;
  for (let it = 0; it < 400; it++) {
    const g = Object.fromEntries(D.map(k => [k, -2 * alpha * w[k]])); let gb = 0;
    for (const r of R) {
      const s = r.cands.map(c => D.reduce((a, k) => a + w[k] * c.z[k], 0) - beta * c.loss);
      const mx = Math.max(...s); const e = s.map(v => Math.exp(v - mx)); const Z = e.reduce((a, b) => a + b, 0); const p = e.map(v => v / Z);
      for (const k of D) { let ex = 0; r.cands.forEach((c, i) => ex += p[i] * c.z[k]); g[k] += (r.cands[r.playedIdx].z[k] - ex) / R.length; }
      let exl = 0; r.cands.forEach((c, i) => exl += p[i] * c.loss); gb += (-(r.cands[r.playedIdx].loss) + exl) / R.length;
    }
    for (const k of D) w[k] += lr * g[k]; beta = Math.max(0, beta + lr * gb);
  }
  return { w, beta };
}
function hits(R, w) {
  let styleHit = 0, chance = 0;
  for (const r of R) { const st = r.cands.map(c => D.reduce((a, k) => a + w[k] * c.z[k], 0)); if (st.indexOf(Math.max(...st)) === r.playedIdx) styleHit++; chance += 1 / r.cands.length; }
  return { styleHit: R.length ? +(styleHit / R.length).toFixed(3) : null, chance: R.length ? +(chance / R.length).toFixed(3) : null };
}
const norm = w => { const L = Math.sqrt(D.reduce((a, k) => a + w[k] ** 2, 0)) || 1; return Object.fromEntries(D.map(k => [k, +(w[k] / L * 1.6).toFixed(3)])); };
const fitted = {}; const pack = [];
for (const p of C.PERSONALITIES) {
  const parts = p.players.map(k => ({ k, R: sample(byPL[p.id + '|' + k] || [], N) }));
  const R = parts.flatMap(x => x.R);
  if (R.length < Math.min(100, MIN)) { console.log(p.id.padEnd(13), 'skipped: only', R.length, 'decisions'); continue; }
  const all = fit(R), h = hits(R, all.w);
  const out = { n: R.length, ...h, w: norm(all.w), beta: +all.beta.toFixed(3), players: {} };
  for (const x of parts) out.players[x.k] = { n: x.R.length, ...hits(x.R, all.w) };
  for (const mode of ['sharp', 'quiet']) {
    const S = R.filter(r => r.char === mode);
    if (S.length >= 80) { const f = fit(S); out[mode] = { n: S.length, w: norm(f.w), ...hits(S, f.w) }; }
  }
  fitted[p.id] = out;
  console.log(p.id.padEnd(13), 'n', R.length, 'styleHit', h.styleHit, 'chance', h.chance, '| sharp', out.sharp ? out.sharp.n : '-', 'quiet', out.quiet ? out.quiet.n : '-', '|', parts.map(x => x.k + ' ' + x.R.length).join(', '));
  // lesson positions: each player's choices among near-equal moves (mostly where they did not pick the engine's top move)
  for (const x of parts) {
    const pick = sample(x.R.filter(r => r.playedIdx > 0), 10).concat(sample(x.R.filter(r => r.playedIdx === 0), 4));
    pick.forEach((r, i) => {
      const d = r.d, side = d.fen.split(' ')[1], l0 = d.lines[0];
      const chs = new Chess(d.fen); let san = null; try { san = chs.move({ from: d.played.slice(0, 2), to: d.played.slice(2, 4), promotion: d.played[4] }).san; } catch (e) { }
      pack.push({ id: 's_' + p.id + '_' + x.k + '_' + i, fen: d.fen, kind: 'style', themes: ['Style'], details: [], phase: C.phaseOf(C.load(d.fen), +d.fen.split(' ')[5]), eg: null, best: l0.u, pv: l0.pv, cp: l0.cp, mate: l0.mate,
        alts: d.lines.slice(1).filter((l, j, a) => l.u !== l0.u && a.findIndex(y => y.u === l.u) === j && C.lineWP(l0) - C.lineWP(l) <= 3).map(l => ({ u: l.u, cp: l.cp, mate: l.mate })), played: d.played, playedSan: san, gm: C.playerName(x.k),
        white: side === 'w' ? C.playerName(x.k) : d.opp, black: side === 'b' ? C.playerName(x.k) : d.opp, event: d.event, year: d.year, move: d.move, star: x.k, layer: p.id });
    });
  }
}
const ids = Object.keys(fitted);
const avg = Object.fromEntries(D.map(k => [k, +(ids.reduce((a, id) => a + fitted[id].w[k], 0) / ids.length).toFixed(3)]));
const prev = fs.existsSync(outLayers) ? JSON.parse(fs.readFileSync(outLayers, 'utf8')) : {};
fs.writeFileSync(outLayers, JSON.stringify(Object.assign(prev, { scale, avg, fitted, perPlayer: N })));
fs.writeFileSync(outPack, JSON.stringify(pack));
console.log('layers', ids.length, 'style positions', pack.length);
