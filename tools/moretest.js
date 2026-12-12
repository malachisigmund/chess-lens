require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js'); require('../src/core3.js');
const C = globalThis.Core; const fs = require('fs'); const { createEngine } = require('./nodeengine');
const D = C.DIMS; C.setFitted(JSON.parse(fs.readFileSync('layers.json')));
const have = JSON.parse(fs.readFileSync('testset.json'));
const decs = [].concat(JSON.parse(fs.readFileSync('dec0.json')), JSON.parse(fs.readFileSync('dec1.json')));
const used = new Set(have.map(t => t.gm + t.opp + t.year)); const per = {}; have.forEach(t => per[t.star] = (per[t.star] || 0) + 1);
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pool = decs.filter(d => { const fm = +d.fen.split(' ')[5]; if (fm < 11 || fm > 32) return false; const w1 = C.lineWP(d.lines[0]); if (w1 < 36 || w1 > 66) return false; if (d.lines.filter(l => w1 - C.lineWP(l) <= 2).length < 4) return false; const ch = C.load(d.fen); if (C.phaseOf(ch, fm) !== 'middlegame') return false; return C.pieceList(ch).filter(p => p.type !== 'p' && p.type !== 'k').length >= 9; });
for (let i = pool.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
console.log('pool', pool.length);
(async () => {
  const e = createEngine(); await e.init(); const out = have.slice(); let tried = 0;
  for (const d of pool) {
    if (out.length >= 32) break;
    const key = d.gm + d.opp + d.year; if (used.has(key) || (per[d.star] || 0) >= 4) continue;
    tried++;
    const r = await e.analyse(d.fen, { depth: 16, multipv: 5 }); const w1 = C.lineWP(r.lines[0]);
    const near = r.lines.filter(l => w1 - C.lineWP(l) <= 2.5);
    if (near.length < 3 || w1 < 33 || w1 > 70) continue;
    const F0 = C.features(d.fen);
    const cands = near.slice(0, 4).map(l => { const it = C.intents(d.fen, l.pv[0], F0); const z = C.zIntent(it.x); return { u: l.pv[0], san: C.sanOf(d.fen, l.pv[0]), cp: l.cp, mate: l.mate, loss: +(w1 - C.lineWP(l)).toFixed(2), pv: l.pv.slice(0, 6), dom: D.slice().sort((a, b) => z[b] - z[a]).slice(0, 2), z }; });
    const doms = new Set(cands.map(c => c.dom[0])); if (doms.size < 2) continue;
    cands.forEach(c => delete c.z);
    used.add(key); per[d.star] = (per[d.star] || 0) + 1;
    out.push({ id: 't' + out.length + 'b', fen: d.fen, gm: d.gm, opp: d.opp, year: d.year, move: d.move, played: d.played, star: d.star, cands, depth: 16 });
  }
  fs.writeFileSync('testset.json', JSON.stringify(out));
  console.log('tried', tried, 'total now', out.length, JSON.stringify(per)); process.exit(0);
})();
