// Raw material for tools/minds.js: for each position (up to 140 per player per worker), what the move the player chose
// did that an alternative about as good did not, and the other way round. Usage: ROWS=rows.json OUT=dir node tools/mindsig.js part parts
// What each exemplar's choice did that a near-equal alternative did not: the raw material for a patron's reasoning.
const S0 = __dirname + '/../src/';
for (const f of ['chess.global.js', 'core.js', 'core2.js', 'core3.js', 'coaches.js', 'explain.js', 'reason.js', 'principles.js']) require(S0 + f);
const C = globalThis.Core, fs = require('fs');
// rows: the style-fit cache (tools/fitrows.js output): positions from each player's games with the engine's top lines
const rows = JSON.parse(fs.readFileSync(process.env.ROWS || '/tmp/rows.json'));
const [part, parts, lim] = [+(process.argv[2] || 0), +(process.argv[3] || 1), +(process.argv[4] || 1e9)];
const pov = (l, fen) => l.mate != null ? (l.mate > 0 ? 10000 : -10000) : l.cp;
function signals(fen, X, Y) {
  // what X has that Y does not (X treated as the better move)
  const out = new Set();
  const ch0 = C.load(fen), me0 = ch0.turn();
  const ax0 = C.load(fen); C.tryMove(ax0, X.u); const ay0 = C.load(fen); C.tryMove(ay0, Y.u);
  const SX = C.walkLine(fen, [X.u].concat(X.pv.slice(1)), me0, 8);
  const thx = C.threats(ax0.fen(), me0), thy = C.threats(ay0.fen(), me0);
  const tbest = t => t ? (t.mates.length ? 100 : t.best) : 0;
  if (tbest(thx) >= 2 && tbest(thx) > tbest(thy) && C.threatMatters(SX, me0, thx.mates[0] || thx.wins[0])) out.add('threat');
  const u = null;
  for (const c of C.principleClaims(fen, { uci: Y.u, pv: Y.pv.slice(1) }, { uci: X.u, pv: X.pv.slice(1) }, { claims: tbest(thx) >= 2 && tbest(thx) > tbest(thy) ? [{ kind: 'threat', about: 'better' }] : [] }, { max: 4 })) out.add('p:' + c.card + (c.about === 'mine' ? ':avoid' : ''));
  const ch = C.load(fen), me = ch.turn(), op = me === 'w' ? 'b' : 'w';
  const mx = C.tryMove(C.load(fen), X.u), my = C.tryMove(C.load(fen), Y.u);
  if (!mx || !my) return out;
  const forc = m => m.captured || /\+/.test(m.san);
  if (forc(mx) && !forc(my)) out.add('forcing');
  if (!mx.captured && my.captured) out.add('keeps-tension');
  const ax = C.load(fen); C.tryMove(ax, X.u); const ay = C.load(fen); C.tryMove(ay, Y.u);
  const tx = C.threats(ax.fen(), op), ty = C.threats(ay.fen(), op);
  if (tx && ty && tx.best < ty.best) out.add('prophylaxis');
  const kd = c => C.features(c.fen())[op].kingDanger;
  if (kd(ax) - kd(ay) >= 6) out.add('attack-king');
  const ks = c => C.features(c.fen())[me].kingDanger;
  if (ks(ay) - ks(ax) >= 6) out.add('safety');
  if (C.isSacrifice(fen, X.u, X.pv.slice(1)) && !C.isSacrifice(fen, Y.u, Y.pv.slice(1))) out.add("sacrifice");
  if (mx.captured && C.VAL[mx.captured] === C.VAL[mx.piece] && !my.captured) out.add('trade');
  return out;
}
const out = [];
const t0 = Date.now();
const per = {};
for (let i = part; i < rows.length && out.length < lim; i += parts) {
  const d = rows[i].d; if (!d || !d.lines) continue;
  if ((per[d.star] = (per[d.star] || 0) + 1) > 140) continue;
  const P = d.lines.find(l => l.u === d.played); if (!P) continue;
  const Q = d.lines.find(l => l.u !== d.played && Math.abs(pov(l) - pov(P)) <= 50 && l.pv && l.pv.length > 1);
  if (!Q || !P.pv || P.pv.length < 2) continue;
  const X = { u: P.u, pv: P.pv, cp: pov(P), mate: null }, Y = { u: Q.u, pv: Q.pv, cp: pov(Q), mate: null };
  let a, b; try { a = [...signals(d.fen, X, Y)]; b = [...signals(d.fen, Y, X)]; } catch (e) {  continue; }
  out.push({ i, star: d.star, gm: d.gm, year: d.year, event: d.event, move: d.move, fen: d.fen, played: P.u, alt: Q.u, p: a, q: b });
}
fs.writeFileSync((process.env.OUT || '.') + '/sig' + part + '.json', JSON.stringify(out));
console.log('rows', out.length, 'ms/row', Math.round((Date.now() - t0) / Math.max(1, out.length)));
