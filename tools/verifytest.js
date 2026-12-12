require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js'); require('../src/core3.js');
const C = globalThis.Core; const fs = require('fs'); const { createEngine } = require('./nodeengine');
const D = C.DIMS; C.setFitted(JSON.parse(fs.readFileSync('layers.json')));
(async () => {
  const e = createEngine(); await e.init();
  const T = JSON.parse(fs.readFileSync('testset.json')); const out = [];
  for (const t of T) {
    const r = await e.analyse(t.fen, { depth: 16, multipv: 5 });
    const w1 = C.lineWP(r.lines[0]);
    const near = r.lines.filter(l => w1 - C.lineWP(l) <= 2.5);
    const F0 = C.features(t.fen);
    if (near.length < 3 || w1 < 33 || w1 > 70) { console.log('drop', t.id, 'near', near.length, 'wp', w1.toFixed(0)); continue; }
    t.cands = near.slice(0, 4).map(l => { const it = C.intents(t.fen, l.pv[0], F0); const z = C.zIntent(it.x); return { u: l.pv[0], san: C.sanOf(t.fen, l.pv[0]), cp: l.cp, mate: l.mate, loss: +(w1 - C.lineWP(l)).toFixed(2), pv: l.pv.slice(0, 6), dom: D.slice().sort((a, b) => z[b] - z[a]).slice(0, 2) }; });
    t.depth = 16; out.push(t);
  }
  fs.writeFileSync('testset.json', JSON.stringify(out));
  console.log('kept', out.length, 'of', T.length); process.exit(0);
})();
