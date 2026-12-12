// Check the four axes on the masters themselves: analyse each player's games exactly as the app does
// (Stockfish MultiPV 2 on every position), build their style profile against their opponents, and see which
// personality row they land on. A player is expected on the row(s) they tune (see PERSONALITIES players).
// usage: node validate.js <shard> <shards> <out.json>   env: GAMES (per player, default 24), DEPTH (default 10)
// env PLAYERS_JSON: [[file, key, nameToMatch, online?], ...]; CL_PGN_DIR: folder with the PGN files
require('../src/chess.global.js'); require('../src/core.js'); require('../src/core2.js'); require('../src/core3.js');
const fs = require('fs'), path = require('path');
const { createEngine } = require('./nodeengine');
const C = globalThis.Core;
const shard = +process.argv[2] || 0, shards = +process.argv[3] || 1, outFile = process.argv[4];
const GAMES = +process.env.GAMES || 24, DEPTH = +process.env.DEPTH || 10;
const PLAYERS = JSON.parse(process.env.PLAYERS_JSON).filter((_, i) => i % shards === shard);
const header = (g, k) => { const m = new RegExp('\\[' + k + ' "([^"]*)"\\]').exec(g); return m ? m[1] : ''; };
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const uses = {}; for (const p of C.PERSONALITIES) p.players.forEach(k => (uses[k] = uses[k] || []).push(p.id));
let seed = 11 + shard; const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function parseGame(g, match, online) {
  const ch = new Chess(); try { ch.loadPgn(g); } catch (e) { return null; }
  if (header(g, 'SetUp') === '1' || header(g, 'FEN')) return null;
  const W = header(g, 'White').toLowerCase(), B = header(g, 'Black').toLowerCase();
  const color = W.includes(match) ? 'w' : B.includes(match) ? 'b' : null; if (!color) return null;
  const hist = ch.history({ verbose: true }); if (hist.length < 30) return null;
  const res = header(g, 'Result'); if (!/1-0|0-1|1\/2-1\/2/.test(res)) return null;
  const result = res === '1/2-1/2' ? 'draw' : (res === '1-0') === (color === 'w') ? 'win' : 'loss';
  const tc = header(g, 'TimeControl'); const [base, inc] = tc && /^\d+/.test(tc) ? tc.split('+').map(Number) : [null, 0];
  let clocks = null;
  if (online) { const c = [...g.matchAll(/\[%clk (\d+):(\d+):([\d.]+)\]/g)].map(m => +m[1] * 3600 + +m[2] * 60 + +m[3]); if (c.length >= hist.length) clocks = c.slice(0, hist.length); }
  const date = (header(g, 'UTCDate') || header(g, 'Date')).replace(/\?\?/g, '01'), time = header(g, 'UTCTime') || '12:00:00';
  const endTime = Math.floor(new Date(date.replace(/\./g, '-') + 'T' + time + 'Z').getTime() / 1000) || 0;
  const el = k => +header(g, k) || null;
  return { moves: hist.map(m => m.from + m.to + (m.promotion || '')), clocks, meta: { userColor: color, result, termination: header(g, 'Termination'), base, inc: inc || 0, timeClass: online ? (base >= 600 ? 'rapid' : 'blitz') : 'classical', userRating: el(color === 'w' ? 'WhiteElo' : 'BlackElo'), oppRating: el(color === 'w' ? 'BlackElo' : 'WhiteElo'), endTime, eco: header(g, 'ECO'), ecoUrl: header(g, 'ECOUrl'), opening: header(g, 'Opening') } };
}
(async () => {
  const e = createEngine(); await e.init();
  const out = [];
  for (const [file, key, matchName, online, dir] of PLAYERS) {
    const match = (matchName || key).toLowerCase(), t0 = Date.now();
    let texts = fs.readFileSync(path.join(dir || process.env.CL_PGN_DIR || 'pgn', file), 'utf8').split(online ? /\n(?=\[Exemplar )/ : /\n(?=\[Event )/);
    if (online) texts = texts.filter(g => header(g, 'Exemplar').toLowerCase() === match);
    else texts = texts.filter(g => !/blitz|rapid|bullet|simul|blind|exhib|armageddon|960|online|titled|odds/i.test(header(g, 'Event') + ' ' + header(g, 'Site')));
    for (let i = texts.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [texts[i], texts[j]] = [texts[j], texts[i]]; }
    const games = [];
    for (const t of texts) { if (games.length >= GAMES) break; const g = parseGame(t, match, online); if (g) games.push(g); }
    const list = [];
    for (const g of games) {
      const ch = C.load(START); const fens = [ch.fen()]; for (const u of g.moves) { C.tryMove(ch, u); fens.push(ch.fen()); }
      const evals = [];
      for (const f of fens) {
        const term = C.terminalOf(C.load(f)); if (term) { evals.push({ terminal: term }); continue; }
        const r = await e.analyse(f, { depth: DEPTH, multipv: 2 });
        const l1 = r.lines[0] || { cp: 0, pv: [r.bestmove] }, l2 = r.lines[1];
        evals.push({ cp: l1.cp, mate: l1.mate, best: l1.pv[0], pv: l1.pv.slice(0, 8), cp2: l2 ? l2.cp : null, mate2: l2 ? l2.mate : null, best2: l2 ? l2.pv[0] : null });
      }
      const recs = C.analyseGame({ moves: g.moves, clocks: g.clocks, base: g.meta.base, inc: g.meta.inc }, evals);
      list.push({ meta: g.meta, recs, evals, moves: g.moves, clocks: g.clocks });
    }
    // cache the analysed games so profiles can be recomputed without the engine (node validate.js --from-cache)
    fs.mkdirSync(process.env.CACHE_DIR || 'valcache', { recursive: true });
    fs.writeFileSync(path.join(process.env.CACHE_DIR || 'valcache', key + '.json'), JSON.stringify(list.map(g => ({ meta: g.meta, moves: g.moves, clocks: g.clocks, evals: g.evals }))));
    const A = C.aggregate(list), M = C.metrics(A), CA = C.mistakeCauses(list), SP = C.sacrificeProfile(list);
    const ST = C.styleProfile(M, A, { CA, SP });
    const ax = ST.axv, ranked = C.rankRows([ax.attacking, ax.emotional, ax.intuitive, ax.studious]);
    const row = { key, online: !!online, games: list.length, axv: Object.fromEntries(Object.entries(ax).map(([k, v]) => [k, +v.toFixed(3)])), ind: Object.fromEntries(Object.entries(ST.ind).map(([k, v]) => [k, +(+v || 0).toFixed(2)])),
      top: ranked[0].p.id, sim: ranked[0].sim, next: ranked.slice(1, 3).map(x => x.p.id), expected: uses[key] || [], why: Object.fromEntries(Object.entries(ST.axisWhy).map(([k, v]) => [k, v.map(x => x.key + ' ' + x.c.toFixed(2))])) };
    out.push(row); fs.writeFileSync(outFile, JSON.stringify(out));
    console.log(key.padEnd(16), 'games', list.length, 'top', row.top, row.sim + '%', 'expected', row.expected.join('/'), JSON.stringify(row.axv), Math.round((Date.now() - t0) / 1000) + 's');
  }
  console.log('DONE'); process.exit(0);
})();
