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
// rows: candidates with intents (slow: ROWS=<file> keeps them between runs; the file is rebuilt when missing)
let rows = [];
if (process.env.ROWS && fs.existsSync(process.env.ROWS)) rows = JSON.parse(fs.readFileSync(process.env.ROWS, 'utf8'));
else {
// SHARD=i/n builds every n-th decision into ROWS.i and stops (run n at once on n cores, then merge in decision order)
const [si, sn] = (process.env.SHARD || '0/1').split('/').map(Number);
for (let ix = 0; ix < decs.length; ix++) {
  if (ix % sn !== si) continue;
  const d = decs[ix];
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
  rows.push({ ix, d, cands, playedIdx, layer, char });
}
  if (sn > 1) { fs.writeFileSync(process.env.ROWS + '.' + si, JSON.stringify(rows)); console.log('shard', si, rows.length); process.exit(0); }
  if (process.env.ROWS) fs.writeFileSync(process.env.ROWS, JSON.stringify(rows));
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
// held-out scoring: 5 folds fixed by position (no random draws, so the lesson sample below is unchanged)
const FOLDS = 5, foldOf = r => hash(r.d.fen + '|' + r.d.played) % FOLDS;
function cvHits(R) {
  let styleHit = 0, chance = 0, n = 0;
  for (let f = 0; f < FOLDS; f++) {
    const test = R.filter(r => foldOf(r) === f), train = R.filter(r => foldOf(r) !== f); if (!test.length || train.length < 50) continue;
    const h = hits(test, fit(train).w); styleHit += h.styleHit * test.length; chance += h.chance * test.length; n += test.length;
  }
  return n ? { styleHit: +(styleHit / n).toFixed(3), chance: +(chance / n).toFixed(3), n } : null;
}
// sharp / quiet variants come from every decision the row's two players gave of that kind, not only the equal sample:
// the same number from each player where both have enough, otherwise everything available (marked unbalanced)
const MODE_MIN = 80;
function modeRows(p, mode) {
  const per = p.players.map(k => (byPL[p.id + '|' + k] || []).filter(r => r.char === mode).sort((a, b) => hash(a.d.fen + a.d.played) - hash(b.d.fen + b.d.played)));
  const m = Math.min(...per.map(a => a.length));
  if (2 * m >= MODE_MIN) return { R: per.flatMap(a => a.slice(0, m)), balanced: true };
  const all = per.flat(); return { R: all, balanced: false };
}
// loss weight in the app's units: the fitted trade of win-% points for style, for weights scaled to size 1.6 (norm)
const lossWOf = f => { const L = Math.sqrt(D.reduce((a, k) => a + f.w[k] ** 2, 0)) || 1; return +(f.beta * 1.6 / L).toFixed(3); };
const norm = w => { const L = Math.sqrt(D.reduce((a, k) => a + w[k] ** 2, 0)) || 1; return Object.fromEntries(D.map(k => [k, +(w[k] / L * 1.6).toFixed(3)])); };
const fitted = {}; const pack = []; const FOLDROWS = {};
for (const p of C.PERSONALITIES) {
  const parts = p.players.map(k => ({ k, R: sample(byPL[p.id + '|' + k] || [], N) }));
  const R = parts.flatMap(x => x.R);
  if (R.length < Math.min(100, MIN)) { console.log(p.id.padEnd(13), 'skipped: only', R.length, 'decisions'); continue; }
  const all = fit(R), h = hits(R, all.w);
  const out = { n: R.length, ...h, test: cvHits(R), w: norm(all.w), beta: +all.beta.toFixed(3), lossW: lossWOf(all), players: {} };
  for (const x of parts) out.players[x.k] = { n: x.R.length, ...hits(x.R, all.w), test: cvHits(x.R) };
  for (const mode of ['sharp', 'quiet']) {
    const { R: S, balanced } = modeRows(p, mode);
    if (S.length >= MODE_MIN) { const f = fit(S); out[mode] = { n: S.length, balanced, w: norm(f.w), lossW: lossWOf(f), ...hits(S, f.w), test: cvHits(S) }; }
  }
  FOLDROWS[p.id] = R;
  fitted[p.id] = out;
  console.log(p.id.padEnd(13), 'n', R.length, 'styleHit', h.styleHit, 'heldOut', out.test.styleHit, 'chance', h.chance, '| sharp', out.sharp ? out.sharp.n + (out.sharp.balanced ? '' : '*') + ' ' + out.sharp.test.styleHit : '-', 'quiet', out.quiet ? out.quiet.n + ' ' + out.quiet.test.styleHit : '-', '| sharp', out.sharp ? out.sharp.n : '-', 'quiet', out.quiet ? out.quiet.n : '-', '|', parts.map(x => x.k + ' ' + x.R.length).join(', '));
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
// held-out score of each coach as the app runs it: the blended weights of core3's layerFor (prior + all rows' fits),
// rebuilt from fits that never saw the test fold, scored on that fold with the weights the app would use there
// TUNE="spread,prior,fittedLoss,center;..." scores each setting of core3's spread step this way (the app's own setting is stored below)
const DEFAULT_SPREAD = C.getSpread();
const settings = (process.env.TUNE || '').split(';').filter(Boolean).map(x => x.split(',').map(Number));
const foldFits = [];
for (let f = 0; f < FOLDS; f++) {
  const ff = {};
  for (const id of ids) {
    const p = C.PERSONALITIES.find(x => x.id === id), train = FOLDROWS[id].filter(r => foldOf(r) !== f);
    const fm = fit(train); ff[id] = { w: norm(fm.w), lossW: lossWOf(fm) };
    for (const mode of ['sharp', 'quiet']) if (fitted[id][mode]) { const S = modeRows(p, mode).R.filter(r => foldOf(r) !== f); if (S.length >= 50) { const fs2 = fit(S); ff[id][mode] = { w: norm(fs2.w), lossW: lossWOf(fs2) }; } }
  }
  foldFits.push(ff);
}
// scored as layerPick runs: candidates within the coach's tolerance (its mode's, in a sharp or quiet position) that do
// not turn a winning position into a losing one, style minus 0.35 x loss; a miss when the player's move is outside that.
// noModes: the main weights everywhere (to check that each mode earns its place). Per mode, hits on that mode's positions.
function runtimeScore(setting, noModes) {
  const out = {};
  for (let f = 0; f < FOLDS; f++) {
    const ff = foldFits[f], favg = Object.fromEntries(D.map(k => [k, ids.reduce((a, id) => a + ff[id].w[k], 0) / ids.length]));
    C.setFitted({ scale, avg: favg, fitted: ff }); if (setting) C.setSpread(...setting);
    for (const id of ids) {
      const L = C.layerFor(id), o = out[id] = out[id] || { hit: 0, chance: 0, n: 0, mode: {} };
      for (const r of FOLDROWS[id].filter(r => foldOf(r) === f)) {
        const md = !noModes && L.modes && L.modes[r.char], w = md ? md.w : L.w, tol = md ? md.tol : L.tol, lw = md ? md.lossW : L.lossW;
        const w1 = C.lineWP(r.d.lines[0]);
        let top = -1, ts = -1e9;
        r.cands.forEach((c, i) => { if (c.loss > tol || (w1 >= 50 && w1 - c.loss < 50)) return; const sc = D.reduce((a, k) => a + (w[k] || 0) * c.z[k], 0) - lw * c.loss; if (sc > ts) { ts = sc; top = i; } });
        const hit = top === r.playedIdx ? 1 : 0;
        // style-free baseline: the move that loses least among the same candidates
        const plain = r.cands.reduce((bi, c, i) => c.loss < r.cands[bi].loss ? i : bi, 0);
        o.hit += hit; o.chance += 1 / r.cands.length; o.plain = (o.plain || 0) + (plain === r.playedIdx ? 1 : 0); o.n++;
        const m = o.mode[r.char] = o.mode[r.char] || { hit: 0, n: 0 }; m.hit += hit; m.n++;
      }
    }
  }
  return out;
}
// a sharp or quiet mode stays only if, held out, it picks the players' moves on its positions more often than the main
// weights do there
C.setSpread(...DEFAULT_SPREAD);
{
  const withM = runtimeScore(null), without = runtimeScore(null, true);
  for (const id of ids) for (const mode of ['sharp', 'quiet']) {
    if (!fitted[id][mode]) continue;
    const a = withM[id].mode[mode], b = without[id].mode[mode]; if (!a || !b) continue;
    fitted[id][mode].heldOut = { mode: +(a.hit / a.n).toFixed(3), main: +(b.hit / b.n).toFixed(3), n: a.n };
    if (a.hit <= b.hit) { console.log(id.padEnd(13), mode, 'mode dropped: held out', fitted[id][mode].heldOut.mode, 'vs main weights', fitted[id][mode].heldOut.main, 'on', a.n); delete fitted[id][mode]; foldFits.forEach(ff => delete ff[id][mode]); }
    else console.log(id.padEnd(13), mode, 'mode kept: held out', fitted[id][mode].heldOut.mode, 'vs main weights', fitted[id][mode].heldOut.main, 'on', a.n);
  }
}
for (const st of settings) { const o = runtimeScore(st), h = ids.map(id => o[id].hit / o[id].n); console.log('tune spread', st[0], 'prior', st[1], 'fittedLoss', st[2], 'center', st[3], 'held-out mean', (h.reduce((a, b) => a + b, 0) / h.length).toFixed(4), 'min', Math.min(...h).toFixed(3)); }
C.setSpread(...DEFAULT_SPREAD);
const runtime = runtimeScore(null);
for (const id of ids) { const o = runtime[id]; fitted[id].runtimeTest = { styleHit: +(o.hit / o.n).toFixed(3), plain: +(o.plain / o.n).toFixed(3), chance: +(o.chance / o.n).toFixed(3), n: o.n }; console.log(id.padEnd(13), 'as the app runs it, held out', fitted[id].runtimeTest.styleHit, 'style-free', fitted[id].runtimeTest.plain, 'chance', fitted[id].runtimeTest.chance); }
const prev = fs.existsSync(outLayers) ? JSON.parse(fs.readFileSync(outLayers, 'utf8')) : {};
fs.writeFileSync(outLayers, JSON.stringify(Object.assign(prev, { scale, avg, fitted, perPlayer: N })));
fs.writeFileSync(outPack, JSON.stringify(pack));
console.log('layers', ids.length, 'style positions', pack.length);
