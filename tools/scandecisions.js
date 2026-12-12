// Scan GM games for "decision" positions: the GM to move, several engine moves nearly equal.
// usage: node scandecisions.js <shard> <shards> <out.json>
require('../src/chess.global.js'); require('../src/core.js');
const fs = require('fs');
const { createEngine } = require('./nodeengine');
const C = globalThis.Core;
const shard = +process.argv[2] || 0, shards = +process.argv[3] || 1, outFile = process.argv[4];
// Each entry: [pgn file, label, name to match in White/Black (default = label), online?]
// Online files (Chess.com downloads) carry an [Exemplar "username"] header; the label must be that username.
const GMS = process.env.GMS_JSON ? JSON.parse(process.env.GMS_JSON) : [['atm_Tal.pgn', 'Tal'], ['atm_Karpov.pgn', 'Karpov'], ['atm_Fischer.pgn', 'Fischer'], ['atm_Carlsen.pgn', 'Carlsen'], ['atm_Alekhine.pgn', 'Alekhine'], ['atm_Botvinnik.pgn', 'Botvinnik'], ['atm_Kasparov.pgn', 'Kasparov'], ['atm_Capablanca.pgn', 'Capablanca'], ['atm_Lasker.pgn', 'Lasker'], ['atm_Anand.pgn', 'Anand']];
const PER = +process.env.PER || 28;
function header(g, k) { const m = new RegExp('\\[' + k + ' "([^"]*)"\\]').exec(g); return m ? m[1] : ''; }
let seed = 99 + shard; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
(async () => {
  const e = createEngine(); await e.init();
  const out = []; const t0 = Date.now(); let n = 0;
  for (const [file, star, matchName, online] of GMS) {
    const match = (matchName || star).toLowerCase();
    let games = fs.readFileSync(require('path').join(process.env.CL_PGN_DIR || 'pgn', file), 'utf8').split(online ? /\n(?=\[Exemplar )/ : /\n(?=\[Event )/).filter(g => {
      const r = header(g, 'Result'); if (!r || r === '*') return false;
      if (online) return header(g, 'Exemplar').toLowerCase() === match;
      const ev = header(g, 'Event') + ' ' + header(g, 'Site');
      if (/blitz|rapid|bullet|simul|blind|exhib|armageddon|960|online|titled|odds/i.test(ev)) return false;
      return !/SetUp|FEN/.test(header(g, 'SetUp') + header(g, 'FEN'));
    });
    // deterministic shuffle, then take this shard's share
    for (let i = games.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [games[i], games[j]] = [games[j], games[i]]; }
    seed = 99 + shard;
    games = games.slice(0, PER * shards).filter((_, i) => i % shards === shard);
    for (const g of games) {
      const ch = new Chess(); try { ch.loadPgn(g); } catch (err) { continue; }
      const W = header(g, 'White'), B = header(g, 'Black');
      const gmColor = W.toLowerCase().includes(match) ? 'w' : B.toLowerCase().includes(match) ? 'b' : null; if (!gmColor) continue;
      const hist = ch.history({ verbose: true }); const rp = new Chess();
      for (let i = 0; i < hist.length && i < 80; i++) {
        const mv = hist[i]; const fen = rp.fen();
        if (i >= 14 && mv.color === gmColor && rp.moves().length >= 8) {
          const r = await e.analyse(fen, { nodes: 45000, multipv: 5 }); n++;
          const ls = r.lines.filter(l => l.pv && l.pv[0]);
          if (ls.length >= 2) {
            const w1 = C.lineWP(ls[0]);
            const near = ls.filter(l => w1 - C.lineWP(l) <= 3);
            if (near.length >= 2 && w1 >= 22 && w1 <= 85) {
              out.push({ fen, star, gm: gmColor === 'w' ? W : B, opp: gmColor === 'w' ? B : W, year: header(g, 'Date').slice(0, 4), event: header(g, 'Event'), move: Math.floor(i / 2) + 1, played: mv.from + mv.to + (mv.promotion || ''), lines: ls.map(l => ({ u: l.pv[0], cp: l.cp, mate: l.mate, pv: l.pv.slice(0, 6) })) });
            }
          }
        }
        rp.move(mv);
      }
      if (out.length % 20 < 3) fs.writeFileSync(outFile, JSON.stringify(out));
    }
    console.log('shard', shard, star, 'decisions', out.length, 'analysed', n, 'sec', Math.round((Date.now() - t0) / 1000));
  }
  fs.writeFileSync(outFile, JSON.stringify(out));
  console.log('DONE', out.length); process.exit(0);
})();
