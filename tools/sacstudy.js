// How sound were each master's sacrifices, and how often did opponents crack afterwards?
// usage: node sacstudy.js <shard> <shards> <out.json>
require('../src/chess.global.js'); require('../src/core.js');
const fs = require('fs'); const { createEngine } = require('./nodeengine'); const C = globalThis.Core;
const shard = +process.argv[2] || 0, shards = +process.argv[3] || 1, outFile = process.argv[4];
const GMS = [['atm_Tal.pgn', 'Tal', 420], ['atm_Kasparov.pgn', 'Kasparov', 260], ['atm_Alekhine.pgn', 'Alekhine', 260], ['atm_Fischer.pgn', 'Fischer', 260], ['atm_Karpov.pgn', 'Karpov', 260], ['atm_Carlsen.pgn', 'Carlsen', 260]];
function header(g, k) { const m = new RegExp('\\[' + k + ' "([^"]*)"\\]').exec(g); return m ? m[1] : ''; }
const wpOf = l => C.lineWP(l);
(async () => {
  const e = createEngine(); await e.init();
  const out = []; const t0 = Date.now();
  for (const [file, star, N] of GMS) {
    let seed = 1234; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let games = fs.readFileSync(require('path').join(process.env.CL_PGN_DIR || 'pgn', file), 'utf8').split(/\n(?=\[Event )/).filter(g => {
      const ev = header(g, 'Event') + ' ' + header(g, 'Site');
      if (/blitz|rapid|bullet|simul|blind|exhib|armageddon|960|online|titled|odds/i.test(ev)) return false;
      const r = header(g, 'Result'); return r && r !== '*';
    });
    for (let i = games.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [games[i], games[j]] = [games[j], games[i]]; }
    games = games.slice(0, N).filter((_, i) => i % shards === shard);
    let nGames = 0, nMoves = 0;
    for (const g of games) {
      const ch = new Chess(); try { ch.loadPgn(g); } catch (err) { continue; }
      const W = header(g, 'White'), B = header(g, 'Black');
      const me = W.includes(star) ? 'w' : B.includes(star) ? 'b' : null; if (!me) continue;
      nGames++;
      const hist = ch.history({ verbose: true }); const rp = new Chess(); const fens = [rp.fen()];
      for (const m of hist) { rp.move(m); fens.push(rp.fen()); }
      const bal = fens.map(f => C.balance(C.load(f), me));
      const res = header(g, 'Result'); const score = res === '1/2-1/2' ? 0.5 : (res === '1-0') === (me === 'w') ? 1 : 0;
      for (let i = 0; i + 3 < hist.length; i++) {
        if (hist[i].color !== me) continue;
        nMoves++;
        const b0 = bal[i], b2 = bal[i + 2], b3 = bal[i + 3];
        if (!(b2 <= b0 - 2 && b3 <= b0 - 2)) continue;
        if (hist[i].piece === 'k') continue;
        // was material loss forced anyway? (the engine's best line also loses it)
        const r0 = await e.analyse(fens[i], { depth: 16, multipv: 2 });
        const best = r0.lines[0]; if (!best) continue;
        const cb = C.load(fens[i]); for (const u of best.pv.slice(0, 4)) if (!C.tryMove(cb, u)) break;
        if (C.balance(cb, me) <= b0 - 2 && best.pv[0] !== hist[i].from + hist[i].to + (hist[i].promotion || '')) continue;
        const played = hist[i].from + hist[i].to + (hist[i].promotion || '');
        const r1 = await e.analyse(fens[i + 1], { depth: 16 });
        const wBest = wpOf(best), wAfter = 100 - wpOf(r1.lines[0]);
        const loss = played === best.pv[0] ? 0 : Math.max(0, wBest - wAfter);
        // opponent's next three moves: did they go wrong?
        let crack = 0, oppWorst = 0, prevW = 100 - wAfter; // opponent POV before their move
        for (let k = 1; k <= 5 && i + k + 1 < fens.length; k += 2) {
          const rA = k === 1 ? r1 : await e.analyse(fens[i + k], { depth: 14 });
          const rB = await e.analyse(fens[i + k + 1], { depth: 14 });
          const wBefore = wpOf(rA.lines[0]); const wAfterOpp = 100 - wpOf(rB.lines[0]);
          const l = Math.max(0, wBefore - wAfterOpp); oppWorst = Math.max(oppWorst, l);
          if (l >= 10) { crack = 1; break; }
        }
        out.push({ star, gm: me === 'w' ? W : B, opp: me === 'w' ? B : W, year: header(g, 'Date').slice(0, 4), move: Math.floor(i / 2) + 1, san: hist[i].san, given: b0 - Math.min(b2, b3), wBest: +wBest.toFixed(1), wAfter: +wAfter.toFixed(1), loss: +loss.toFixed(1), top: played === best.pv[0], crack, oppWorst: +oppWorst.toFixed(1), score, fen: fens[i] });
      }
    }
    out.push({ star, meta: true, games: nGames, moves: nMoves });
    fs.writeFileSync(outFile, JSON.stringify(out));
    console.log('shard', shard, star, 'games', nGames, 'sacs', out.filter(x => x.star === star && !x.meta).length, 'sec', Math.round((Date.now() - t0) / 1000));
  }
  console.log('DONE'); process.exit(0);
})();
