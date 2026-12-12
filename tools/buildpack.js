// Build the master-games lesson pack: scan GM games, find instructive positions, verify deeper.
// usage: node buildpack.js <shard> <shards> <out.json>
require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js');
const fs = require('fs');
const { createEngine } = require('./nodeengine');
const C = globalThis.Core;
const shard = +process.argv[2] || 0, shards = +process.argv[3] || 1, outFile = process.argv[4] || 'pack.json';

const SOURCES = [
  ['atm_Karpov.pgn', 'Karpov', 70], ['atm_Tal.pgn', 'Tal', 45], ['atm_Kasparov.pgn', 'Kasparov', 45], ['atm_Carlsen.pgn', 'Carlsen', 55],
  ['atm_Fischer.pgn', 'Fischer', 20], ['m60mg.pgn', 'Fischer', 15], ['atm_Capablanca.pgn', 'Capablanca', 22], ['atm_Alekhine.pgn', 'Alekhine', 22],
  ['atm_Botvinnik.pgn', 'Botvinnik', 15], ['atm_Anand.pgn', 'Anand', 30], ['atm_Lasker.pgn', 'Lasker', 15]
];
function rng(seed) { let s = seed; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; }
const rand = rng(20261212);
function splitPgn(txt) { return txt.split(/\n(?=\[Event )/).map(s => s.trim()).filter(s => s.startsWith('[Event')); }
function header(g, k) { const m = new RegExp('\\[' + k + ' "([^"]*)"\\]').exec(g); return m ? m[1] : ''; }

function pickGames() {
  const all = [];
  for (const [file, star, n] of SOURCES) {
    const txt = fs.readFileSync(require('path').join(process.env.CL_PGN_DIR || 'pgn', file), 'utf8');
    let games = splitPgn(txt).filter(g => {
      const res = header(g, 'Result'); if (res === '*' || !res) return false;
      const we = +header(g, 'WhiteElo') || 0, be = +header(g, 'BlackElo') || 0;
      const ev = header(g, 'Event') + ' ' + header(g, 'Site');
      if (/blitz|rapid|bullet|simul|blind|exhib|armageddon|960|chess960|online|lichess|chess\.com|titled/i.test(ev)) return false;
      const yr = +(header(g, 'Date').slice(0, 4)) || 0;
      if (yr >= 1975 && (we && we < 2350 || be && be < 2350)) return false;
      const plies = (g.split('\n\n')[1] || '').replace(/\{[^}]*\}/g, '').match(/[a-zA-Z][^\s]*[1-8]/g);
      return plies && plies.length >= 40;
    });
    // shuffle deterministically
    for (let i = games.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [games[i], games[j]] = [games[j], games[i]]; }
    games.slice(0, n).forEach(g => all.push({ star, pgn: g }));
  }
  return all;
}

(async () => {
  const games = pickGames().filter((_, i) => i % shards === shard).slice(0, +process.env.LIMIT || 1e9);
  const e = createEngine(); await e.init();
  const out = []; let gi = 0; const t0 = Date.now();
  for (const g of games) {
    gi++;
    const ch = new Chess();
    try { ch.loadPgn(g.pgn); } catch (err) { continue; }
    const hist = ch.history({ verbose: true });
    const W = header(g.pgn, 'White'), B = header(g.pgn, 'Black'), ev = header(g.pgn, 'Event'), yr = header(g.pgn, 'Date').slice(0, 4);
    const replay = new Chess();
    const cands = [];
    let prev = null;
    for (let i = 0; i < hist.length; i++) {
      const fen = replay.fen();
      const mv = hist[i];
      if (i >= 20 && i < hist.length - 1) {
        const r = await e.analyse(fen, { nodes: 60000, multipv: 2 });
        const l1 = r.lines[0], l2 = r.lines[1];
        if (l1 && l1.pv && l1.pv.length) {
          const w1 = C.lineWP(l1), w2 = l2 ? C.lineWP(l2) : null;
          const gap = w2 == null ? 0 : w1 - w2;
          const playedUci = mv.from + mv.to + (mv.promotion || '');
          const recapture = prev && prev.captured && prev.to === l1.pv[0].slice(2, 4);
          const phase = C.phaseOf(replay, +fen.split(' ')[5]);
          let kind = null;
          if (w2 != null && gap >= 15 && w1 >= 62 && !recapture && replay.moves().length > 2) kind = 'tactic';
          else if (w2 != null && gap >= 15 && w1 >= 28 && w1 < 62 && !recapture) kind = 'defense';
          else if (phase === 'endgame' && w1 >= 70 && w1 < 97 && playedUci === l1.pv[0] && w2 != null && gap >= 4) kind = 'technique';
          else if (phase !== 'endgame' && l1.cp != null && l1.cp >= 35 && l1.cp <= 220 && w2 != null && gap < 6 && !mv.captured && !mv.san.includes('+') && playedUci === l1.pv[0] && (g.star === 'Karpov' || g.star === 'Capablanca' || g.star === 'Carlsen' || g.star === 'Botvinnik') && (mv.color === (W.includes(g.star) ? 'w' : 'b'))) kind = 'squeeze';
          if (kind) cands.push({ i, fen, kind, playedUci, playedSan: mv.san, gm: mv.color === 'w' ? W : B, score: kind === 'tactic' ? gap : kind === 'defense' ? gap : 5 + gap, prev: prev && { to: prev.to, captured: prev.captured } });
        }
      }
      replay.move(mv); prev = mv;
    }
    // keep up to 3 per game, prefer variety and distance
    cands.sort((a, b) => b.score - a.score);
    const keep = [];
    for (const cd of cands) { if (keep.length >= 3) break; if (keep.some(k => Math.abs(k.i - cd.i) < 8)) continue; if (cd.kind === 'squeeze' && keep.filter(k => k.kind === 'squeeze').length >= 1) continue; keep.push(cd); }
    for (const cd of keep) {
      const r = await e.analyse(cd.fen, { depth: 18, multipv: 3 });
      const l1 = r.lines[0], l2 = r.lines[1]; if (!l1 || !l1.pv) continue;
      const w1 = C.lineWP(l1), w2 = l2 ? C.lineWP(l2) : null;
      // re-validate kind at depth
      if (cd.kind === 'tactic' && !(w2 != null && w1 - w2 >= 12 && w1 >= 60)) continue;
      if (cd.kind === 'defense' && !(w2 != null && w1 - w2 >= 12 && w1 < 64)) continue;
      const tags = C.detectMotifs(cd.fen, l1.pv[0], l1.pv.slice(1), { mate: l1.mate, wpBest: w1, wpSecond: w2, prevMove: cd.prev });
      const ch2 = C.load(cd.fen);
      const phase = C.phaseOf(ch2, +cd.fen.split(' ')[5]);
      let themes = tags.map(t => t.tag);
      if (cd.kind === 'defense' && !themes.includes('Defense')) themes.unshift('Defense');
      if (cd.kind === 'squeeze') themes = ['Squeeze'];
      if (cd.kind === 'technique') themes = ['Endgame technique'].concat(themes.filter(t => t !== 'Quiet Move'));
      out.push({
        id: 'm' + shard + '_' + out.length, fen: cd.fen, kind: cd.kind, themes, details: tags.map(t => t.detail).slice(0, 3), phase,
        eg: phase === 'endgame' ? C.endgameType(ch2) : null, best: l1.pv[0], pv: l1.pv.slice(0, 12), cp: l1.cp, mate: l1.mate,
        alts: r.lines.slice(1).map(l => ({ u: l.pv[0], cp: l.cp, mate: l.mate })), played: cd.playedUci, playedSan: cd.playedSan,
        gm: cd.gm, white: header(g.pgn, 'White'), black: header(g.pgn, 'Black'), event: header(g.pgn, 'Event'), year: header(g.pgn, 'Date').slice(0, 4), move: Math.floor(cd.i / 2) + 1, star: g.star
      });
    }
    if (gi % 5 === 0) { fs.writeFileSync(outFile, JSON.stringify(out)); console.log('shard', shard, 'games', gi, '/', games.length, 'positions', out.length, 'sec', Math.round((Date.now() - t0) / 1000)); }
  }
  fs.writeFileSync(outFile, JSON.stringify(out));
  console.log('DONE shard', shard, out.length);
  process.exit(0);
})();
